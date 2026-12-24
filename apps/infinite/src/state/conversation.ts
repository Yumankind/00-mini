/**
 * The conversation pane's state — one run at a time, fed by the contract's event bus.
 *
 * The interesting logic is in `lib/conversation.ts`, which is pure and tested. What lives here is the
 * part that cannot be: the subscription to the runtime, the in-flight flag the composer disables
 * itself on, and the rule that a run's end SETTLES any bubble left streaming — because a stream that
 * ends with an error never sends the `final` the reducer is waiting for, and a caret blinking forever
 * is a UI claiming the agent is still thinking.
 */
import { computed, ref, watch } from "vue";
import { MEDIA_DECLINED, SESSIONS_DIR, type AgentEvent } from "@00/agent-runtime";
import {
  emptyConversation,
  pushError,
  pushUser,
  reduceEvent,
  setStatus,
  settle,
  type ConversationState,
  type RowImage,
} from "../lib/conversation.js";
import { UPLOAD_DIR, attachmentPath, withAttachments, type Attachment } from "../lib/attachments.js";
import { takeSponsorLinks } from "../lib/sponsored-balance.js";
import { withFileContext, withSelection } from "../power/inspector-context.js";
import { runErrorDetails, runErrorLine } from "../lib/brains.js";
import { isCreditsRefusal } from "../lib/credits-balance.js";
import { noteOverblastAnswer, noteOverblastOutcome, noteOverblastSpend } from "./activate-brain.js";
import { agent } from "./agent.js";
import { selectedBrain } from "./connections.js";
import { sponsoredShortage, sponsoredTopUpOffered } from "./sponsored.js";
import { showThread } from "./destination.js";
import { noteMood } from "./mood.js";
import { selection, takeSelection } from "./preview.js";
import { takeFileContext, viewerOpen } from "./viewer.js";
import {
  brainPreference,
  noteDownloadStopped,
  primeBrains,
  runBlockedReason,
  runStatus,
  startDownloadWatch,
} from "./model-choice.js";

/**
 * WHAT THE SURFACE WANTS THE AGENT TO KNOW, for the next run and the ones after it.
 *
 * The floating widget on the landing page is standing on a document with named sections, and it has
 * to say so. It used to say so by PREPENDING the section map to the person's first message, which
 * put a paragraph of ours inside their bubble and made it the thread's title — two threads in the
 * sidebar both called "[You are the 00 Mini widget on the 00 Mini landing page. Its sections: …]"
 * and indistinguishable (QA pass, 2026-09-11).
 *
 * `RunOptions` has no context field — the contract is frozen at `prompt`, `workspace`, `model`,
 * `brain`, `tools`, `maxSteps`, `sessionId`, `signal` — but `AgentRuntime` re-reads its
 * `context` options object on every run, so `OwnedAgent.setRunContext` writes into that, and this is
 * the store's door onto it. Set it once per surface; it is spent by nothing and replaced by the
 * next call. `null` takes it away, which is what a surface does when it goes off screen.
 */
let runContext: string | null = null;

export function setRunContext(text: string | null): void {
  runContext = text?.trim() ? text.trim() : null;
}

/** What the next run will be told. For a test, and for a surface asking what it already said. */
export function currentRunContext(): string | null {
  return runContext;
}

const state = ref<ConversationState>(emptyConversation());
const running = ref(false);
const sessionId = ref<string | null>(null);
const lastError = ref<string | null>(null);
let detach: (() => void) | null = null;
/** True once this run has produced text — see `apply` and the status watch in `send`. */
let answering = false;
/** True while a run's answer belongs somewhere other than the thread. See `runHidden` and `apply`. */
let hiddenRun = false;
/** Which brain the model call in flight is on — so an answer can be told apart as Overblast's. */
let answeringProvider: string | null = null;
/** The two tools that spend the workspace's AI credits on a generation (`runtime/media-bridge.ts`). */
const MEDIA_SPENDERS = new Set(["image_generate", "video_generate"]);

export const rows = computed(() => state.value.rows);
export const busy = computed(() => running.value);
export const currentSession = computed(() => sessionId.value);
export const composerError = computed(() => lastError.value);

export function apply(event: AgentEvent): void {
  // WHAT THAT ANSWER COST, BEFORE ANYTHING ABOUT THIS THREAD (2026-09-18). A turn on the workspace's
  // credits spends money, and the figure in the picker and on the Settings card is now one answer
  // old; `noteOverblastAnswer` re-reads the wallet at most once every ten seconds and says nothing
  // when it cannot. It is ABOVE the hidden-run guard on purpose: a draft run spends exactly as much
  // as a message does, and the only thing hidden about it is where its words go. The sponsored
  // brain's own balance does not come this way, it rides on the answer's headers, which the
  // contract's event does not carry (`lib/sponsored-balance.ts`).
  if (event.type === "model_completed" && event.providerId === "overblast") noteOverblastAnswer();
  // THE BALANCE BESIDE THE COMPOSER (2026-09-24). A refusal for want of credits turns it to the
  // warning colour at once — whether it came as a runtime error, as the assistant's whole turn (the
  // contract streams the 402's sentence as content) or as a generation tool's answer — and anything
  // else Overblast answers lifts it. A generation re-reads the wallet now: a picture moves it more
  // than a chat turn, and the answer throttle would leave the old figure up for ten seconds.
  if (event.type === "model_started") answeringProvider = event.providerId;
  if (event.type === "agent_message" && answeringProvider === "overblast") noteOverblastOutcome(isCreditsRefusal(event.text));
  if (event.type === "error" && answeringProvider === "overblast" && isCreditsRefusal(event.message)) noteOverblastOutcome(true);
  if (event.type === "tool_completed" && MEDIA_SPENDERS.has(event.name)) {
    if (isCreditsRefusal(event.output)) noteOverblastOutcome(true);
    else if (event.output !== MEDIA_DECLINED) noteOverblastSpend();
  }
  // A HIDDEN RUN'S EVENTS ARE NOT THIS THREAD'S. `AgentRuntime.on` is one bus for the whole runtime —
  // there is no per-run subscription in the frozen contract — so a draft run's deltas would otherwise
  // stream a reply to a stranger into the person's own thread, and a stray bubble would be waiting
  // behind Back. See `runHidden`: one run at a time is already the rule, so a flag is enough.
  if (hiddenRun) return;
  // The first word of the answer ends the wait: the status row is retired by the reducer, and the
  // poll behind it is told to stop writing a new one over the top of a bubble that is streaming.
  if (event.type === "agent_delta" || event.type === "agent_message") answering = true;
  // THE FACE FOLLOWS THE RUN (2026-09-12). The three phases a person can see from outside: a tool is
  // work, the first token is the answer arriving, and a runtime error is the one thing that outranks
  // both. Everything else about the run is `state`'s business and none of it is a mood.
  if (event.type === "tool_started") noteMood("tool-running");
  else if (event.type === "agent_delta" || event.type === "agent_message") noteMood("answering");
  else if (event.type === "error") noteMood("error");
  if (event.type === "error" && sponsoredShortage.value) {
    // THE POOL'S REFUSAL, SAID ONCE AND OFFERED A WAY ON. `pushError` rather than the reducer's own
    // error case because the row carries a second fact the event has no field for: whether this
    // person may pay for the answer themself, which is the difference between news and an action.
    state.value = pushError(state.value, sponsoredShortage.value, false, sponsoredTopUpOffered.value);
    return;
  }
  // WHO PAID, WORDED BY THE FOOTER AND POINTED BY THE HEADERS (2026-09-19). The credit line under an
  // answer is prose the pool wrote; where its name and its handle POINT is on the headers of the same
  // answer, which the frozen event has no field for and which got here the way the balance does
  // (`lib/sponsored-balance.ts`). Taken only for the event that draws the line, so an answer with no
  // credit of its own never spends the one before it.
  // TAKEN FOR EVERY COMPLETION AND NOT ONLY A CREDITED ONE (2026-09-19). It used to be read only
  // where a footer was about to be drawn, because the addresses were all it carried; it now also
  // carries WHICH MODEL wrote the answer, and an answer with no credit under it still has a receipt
  // above it. Spending it here is still "this answer's own headers, once": every model call ends in
  // exactly one `model_completed`, so nothing inherits the answer before it either way.
  const links = event.type === "model_completed" ? takeSponsorLinks() : null;
  state.value = reduceEvent(state.value, event, links);
}

/**
 * THE POOL'S PARAGRAPH, SAID AS ONE SENTENCE, for the road that THROWS.
 *
 * What the runtime emits for a refused turn is `model failed: <whatever the provider said>`, and
 * what the sponsored pool says is a paragraph about connected apps, public pools and API keys -
 * true, addressed to a developer, and shown to a person mid-sentence. `state/sponsored.ts` has
 * already been told the pool's own CODE by then (the transport's `onRefusal` fires while the request
 * is still a response, before the runtime words anything), so when there is a shortage sentence in
 * hand it replaces the line.
 *
 * IT REPLACES AND DOES NOT ACCOMPANY, because the two say the same thing and only one of them says
 * it in the reader's language. Everything else passes through untouched: this is the sponsored
 * brain's refusal and no other provider's failure, and `sponsoredShortage` is null for all of them.
 * `apply` above says the same thing in the same words, and adds the press that goes with it.
 */
function failureLine(message: string): string {
  return sponsoredShortage.value ?? message;
}

/** Subscribes once. The returned teardown is only for a test; the app lives as long as the tab. */
export function listen(): () => void {
  const owned = agent.value;
  if (!owned || detach) return () => undefined;
  detach = owned.runtime.on(apply);
  return () => {
    detach?.();
    detach = null;
  };
}

/**
 * `showThread()` is the second half of both of these calls, and it is HERE rather than in the four
 * components that press them. The sidebar's tile is three emits away from the thing that knew what a
 * pane was, so it set the session and left Settings on screen — a press that appears to do nothing.
 * Every road in — the tile, New thread, ⌘K, a visitor's task becoming an agent thread — now lands on
 * the thread without knowing a pane exists (`state/destination.ts` says why it is a store).
 */
export function startNewSession(): void {
  state.value = emptyConversation();
  sessionId.value = null;
  lastError.value = null;
  showThread();
}

export function openSession(id: string, history: { role: string; content: string }[]): void {
  let next = emptyConversation();
  for (const message of history) {
    if (message.role === "user") next = pushUser(next, message.content);
    else if (message.role === "assistant" && message.content.trim()) {
      next = reduceEvent(next, { type: "agent_message", text: message.content, final: true });
    }
  }
  state.value = next;
  sessionId.value = id;
  lastError.value = null;
  showThread();
}

/**
 * A message, plus whatever was picked in the preview.
 *
 * WHY THE FULL TEXT GOES INTO THE ROW. The selected element becomes a fenced block at the top of the
 * prompt (`power/inspector-context.ts` says why it cannot be a side channel), and the transcript
 * shows exactly that — not the typed words with the block hidden behind them. Two reasons: a person
 * can see what their agent was actually told, and a session REOPENED later replays the stored message,
 * which is the full text; a row that showed less live than it shows after a reload would be a lie in
 * one of the two.
 *
 * The selection is SPENT here, not read: `takeSelection()` clears it, so a pick never rides along on
 * the message after the one it was made for.
 */
export async function send(prompt: string, attachments: Attachment[] = []): Promise<void> {
  const owned = agent.value;
  const text = prompt.trim();
  if (!owned || running.value) return;
  if (!text && !selection.value && !viewerOpen.value && !attachments.length) return;

  // PICTURES TAKE THE ROAD THAT EXISTS (lib/attachments.ts says why): they are written into the
  // workspace and the message names the paths, because `RunOptions` is `prompt: string` and the
  // frozen contract has no field for them on a person's turn. A write that fails is reported and
  // the message still goes — an agent that refuses to answer because a thumbnail would not save is
  // worse than one that answers without the picture.
  const written: RowImage[] = [];
  for (const picture of attachments) {
    const path = attachmentPath(picture.name);
    try {
      await owned.fs.mkdir(UPLOAD_DIR);
      await owned.fs.writeFile(path, picture.bytes);
      written.push({ url: picture.url, path });
    } catch (err) {
      lastError.value = `${picture.name} could not be saved: ${err instanceof Error ? err.message : String(err)}`;
    }
  }

  // Two context roads, both the same shape and both spent here rather than read: the element picked
  // in the preview pane, and the file (plus the text selected in it) the full-screen viewer has open.
  // `takeFileContext()` answers `null` unless the viewer is open, so an ordinary message from the
  // thread's composer carries nothing it was not given — see `state/viewer.ts`.
  const message = withFileContext(
    withSelection(withAttachments(text, written.map((p) => p.path)), takeSelection()),
    takeFileContext(),
  );
  listen();
  state.value = pushUser(state.value, message, written);

  // A6's second half: a run that CANNOT start says which brain refused and why, with a button to the
  // chip, instead of a bare failure a minute later. Readiness is asked for first, because a composer
  // that has never opened Connections has never asked for it.
  await primeBrains();
  const blocked = runBlockedReason.value;
  if (blocked) {
    lastError.value = null;
    state.value = pushError(state.value, blocked, true);
    // A run that could not start is not a run that failed. Four seconds of "!" and back to work.
    noteMood("blocked");
    return;
  }

  running.value = true;
  lastError.value = null;
  answering = false;
  noteMood("run-started");
  // The surface's context reaches the model as CONTEXT and never as the person's words. Applied per
  // run rather than once at mount, because a surface can change under a single agent (the landing
  // widget, then `/app`), and the last thing said is what the next turn should carry.
  owned.setRunContext?.(runContext);
  // A6's first half: while the run waits on a model download, the conversation says so and the line
  // moves. It stops the moment the answer starts — the reducer takes the row away and this stops
  // writing a new one.
  const stopWatch = startDownloadWatch();
  const stopStatus = watch(
    runStatus,
    (d) => {
      if (answering) return;
      state.value = setStatus(state.value, d);
    },
    { immediate: true },
  );
  try {
    const result = await owned.runtime.run({
      prompt: message,
      sessionId: sessionId.value ?? undefined,
      // B20's other half: the segmented control in the chip's picker sets the class of brain the
      // next turns ask for. `auto` is the contract's own default and is passed all the same, so the
      // run says out loud what it wants.
      brain: brainPreference.value,
    });
    sessionId.value = result.sessionId;
  } catch (err) {
    // `runErrorLine` rewrites exactly one failure and passes everything else through: an Overblast
    // brain refused by the browser before the request left (`lib/brains.ts` says why that happens
    // and why the browser will not say so).
    // The same sentence for the same shortage, on the road where the run THROWS rather than emitting:
    // `runErrorLine` rewrites a dead sign-in and passes everything else through, and a pool that
    // could not pay is news `failureLine` already has in one sentence.
    lastError.value = failureLine(
      runErrorLine(err instanceof Error ? err.message : String(err), selectedBrain.value, runErrorDetails(err)),
    );
    state.value = reduceEvent(state.value, { type: "error", message: lastError.value });
    noteMood("error");
  } finally {
    stopStatus();
    stopWatch();
    running.value = false;
    state.value = settle(state.value);
    // The content beat, two seconds of it — but only for a run that ENDED WELL. `lastError` is set
    // by the catch above and by nothing else in this function, so it is the honest reading of "did
    // this work", and an agent that looks pleased about a failure is worse than one that looks blank.
    if (!lastError.value) noteMood("run-finished");
  }
}

// ── A RUN WHOSE ANSWER IS NOT A MESSAGE (2026-09-12) ────────────────────────────────────────────

/**
 * THE PREFIX A HIDDEN RUN'S SESSION ID CARRIES, and why there is one at all.
 *
 * Every run writes `sessions/<ts>_<id>.jsonl` (the engine's own format — `@00/agent-runtime`'s
 * `SessionManager`), and `listSessions()` reads that folder, so a draft run would put a thread called
 * "Draft a reply to this visitor." in the sidebar. The frozen `RunOptions` has no "do not persist"
 * field and inventing one would be a contract change for a UI decision.
 *
 * So: the id is PREFIXED, `state/sessions.ts` drops such rows from the list, and `runHidden` removes
 * the file when the run is over. Two halves on purpose — the delete is what keeps the folder clean,
 * and the prefix is what keeps the sidebar honest when the delete never happens (a tab closed
 * mid-draft, a storage error). A `.` is legal in a session id (pi's `assertValidSessionId`).
 */
export const HIDDEN_SESSION_PREFIX = "hidden.";

/** Whether a session id belongs to a run whose answer was never a message in a thread. */
export function isHiddenSession(id: string): boolean {
  return id.startsWith(HIDDEN_SESSION_PREFIX);
}

export interface HiddenRunResult {
  /** The text the run ended on. Empty when it was blocked, refused or aborted with nothing said. */
  text: string;
  /** Which brain answered, for the line under the field. Null when none did. */
  providerId: string | null;
  /** `runBlockedReason`: no brain could start. The caller shows it as it stands. */
  blocked: string | null;
  /** Anything the run threw, in the runtime's words. Null on an ordinary answer or an abort. */
  error: string | null;
}

/**
 * ONE RUN WHOSE ANSWER GOES SOMEWHERE THAT IS NOT THE THREAD (the reply composer's Draft button).
 *
 * It is the SAME ROAD as `send`: `primeBrains` then `runBlockedReason` (so a blocked draft says which
 * brain refused and why, in the app's own readiness words), `owned.setRunContext` for the surface's
 * context, `brainPreference` for the class, `running` so the face shimmers and the composer knows
 * something is in flight, and `stop()` for the same abort. What it does NOT do is touch `state`: not a
 * user row, not a status row, not an error row. `apply` drops every event for the duration.
 *
 * ONE RUN AT A TIME IS ALREADY THE RULE — the runtime keeps one abort controller and one
 * `SessionManager` — so this refuses while `running`, and `send` refuses while this is running, which
 * is the same guard read from both ends.
 *
 * THE PREVIOUS RUN CONTEXT IS PUT BACK. A task thread's context (`startTaskThread`) is live for as long
 * as the person stays in that thread, and a draft taken from the website column in between must not
 * take it away — `setRunContext` is a single module variable, so it is saved and restored.
 */
export async function runHidden(options: {
  prompt: string;
  context: string | null;
  /** Every increment, as one whole draft so far. Called on the delta AND on the whole message. */
  onText?: (text: string) => void;
}): Promise<HiddenRunResult> {
  const owned = agent.value;
  if (!owned || running.value) return { text: "", providerId: null, blocked: null, error: null };
  await primeBrains();
  const blocked = runBlockedReason.value;
  if (blocked) return { text: "", providerId: null, blocked, error: null };

  const previous = runContext;
  running.value = true;
  hiddenRun = true;
  setRunContext(options.context);
  owned.setRunContext?.(runContext);

  let text = "";
  // A delta ADDS, a whole message REPLACES and closes (contract revision (b), 2026-09-10). An empty
  // final message means "the whole of that turn was a tool call", and it takes nothing away here: the
  // draft keeps whatever was said before it, because a field emptied mid-draft reads as a failure.
  const off = owned.runtime.on((event) => {
    if (event.type === "agent_delta") text += event.text;
    else if (event.type === "agent_message" && event.text) text = event.text;
    else return;
    options.onText?.(text);
  });
  const id = `${HIDDEN_SESSION_PREFIX}${crypto.randomUUID()}`;
  try {
    const result = await owned.runtime.run({ prompt: options.prompt, sessionId: id, brain: brainPreference.value });
    if (result.text.trim()) {
      text = result.text;
      options.onText?.(text);
    }
    return { text, providerId: result.providerId ?? null, blocked: null, error: null };
  } catch (err) {
    // An abort is not an error to report: the person pressed Stop, and whatever streamed before it is
    // theirs to keep and edit. Anything else is the runtime's own words.
    const raw = err instanceof Error ? err.message : String(err);
    const aborted = /abort/i.test(raw);
    return {
      text,
      providerId: null,
      blocked: null,
      error: aborted ? null : runErrorLine(raw, selectedBrain.value, runErrorDetails(err)),
    };
  } finally {
    off();
    hiddenRun = false;
    running.value = false;
    setRunContext(previous);
    // Best effort, and deliberately not awaited by the caller's UI: the sidebar already ignores the
    // row (`isHiddenSession`), so a file that survives is tidiness, not correctness.
    try {
      await forgetHiddenSession(owned.fs, id);
    } catch {
      /* a browser that will not delete a file is not a reason to lose the draft */
    }
  }
}

/** Remove the `sessions/` file a hidden run wrote. Matched by its id, the way `SessionManager` does. */
async function forgetHiddenSession(fs: { readdir: (p: string) => Promise<{ name: string; kind: string }[]>; remove: (p: string) => Promise<void> }, id: string): Promise<void> {
  const entries = await fs.readdir(SESSIONS_DIR);
  for (const entry of entries) {
    if (entry.kind === "file" && entry.name.endsWith(`_${id}.jsonl`)) await fs.remove(`${SESSIONS_DIR}/${entry.name}`);
  }
}

/**
 * Stop EVERYTHING the composer's button can be looking at: the run, and the model download or
 * compile the run — or the picker — started. Aborting only the run left a
 * two-gigabyte download running behind a button that said it had stopped.
 */
export function stop(): void {
  const owned = agent.value;
  owned?.runtime.abort();
  owned?.stopLocalLoads();
  noteDownloadStopped();
}

/** Test seam. */
export function resetConversation(): void {
  state.value = emptyConversation();
  running.value = false;
  sessionId.value = null;
  lastError.value = null;
  detach = null;
  answering = false;
  hiddenRun = false;
  answeringProvider = null;
  runContext = null;
}
