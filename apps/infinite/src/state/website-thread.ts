/**
 * A WEBSITE CONVERSATION AS A THREAD — the open one, the handled marks, the task hand-off, the toast.
 *
 * THE COMPOSABLE IS THE ANTI-DRIFT RULE. `useConversation(() => deviceId)` is what both surfaces read
 * (the thread, and the Inbox pane's list): the rows, the items, the contact, which item a reply
 * answers, `reply()` and `markHandled()`. Two components computing "which item does Send answer" two
 * ways is exactly how the Inbox pane and the thread would come to disagree in front of a person.
 */
import { computed, ref, watch, type ComputedRef } from "vue";
import {
  answeringItem,
  arrivalToast,
  DRAFT_PROMPT,
  draftRunContext,
  itemAnswered,
  newestElsewhere,
  openItems,
  taskRunContext,
  transcriptRows,
  type Arrival,
  type Conversation,
  type DraftKnowledge,
  type HandledMarks,
  type InboxContact,
  type TranscriptRow,
} from "../lib/inbox.js";
import { errorPrompt, errorRunContext, type ErrorAsk } from "../lib/journey.js";
import { finalAgentText } from "../lib/conversation.js";
import { INBOX_HANDLED_KEY, INBOX_TASKS_KEY, kvGet, kvSet } from "../lib/kv.js";
import type { InboxItem } from "../registry/client.js";
import {
  markConversationOpened,
  onInboxArrival,
  previewPublicBundle,
  registryConversations,
  replyToItem,
} from "./registry.js";
import { noteMood } from "./mood.js";
import { handleArrival, noteFocusedConversation, soundFor } from "./notifications.js";
import { agedItems, type AgeingItem } from "../lib/tones.js";
import {
  busy,
  currentSession,
  rows as threadRows,
  runHidden,
  send,
  setRunContext,
  startNewSession,
} from "./conversation.js";
import { brainNames } from "./model-choice.js";
import { stampedBrainName } from "../lib/model-chip.js";
import { taskRows } from "./tasks.js";

/** How long the one line at the bottom of the screen stays. Six seconds, and no sound. */
export const TOAST_MS = 6_000;

/** What became of a task the owner pressed "Do it" on. */
export interface TaskLink {
  startedAt: string;
  /** The agent thread, once the run has one. Null while the very first turn is still in flight. */
  sessionId: string | null;
  /** The answer that thread ended on, offered to the owner as the reply to send. */
  answer: string | null;
}

export type TaskLinks = Record<string, TaskLink>;

const openDevice = ref<string | null>(null);
const handled = ref<HandledMarks>({});
const tasks = ref<TaskLinks>({});
const toast = ref<Arrival | null>(null);
let marksRead = false;
let toastTimer: ReturnType<typeof setTimeout> | null = null;
/** The mids the three-minute rule has already sounded about. Per browser session; see `agedItems`. */
const announcedAged = new Set<string>();

/**
 * The task's run context, in memory and bound to ONE thread.
 *
 */
let taskContext: { text: string; session: string | null } | null = null;
/** True while the first turn of a task thread is running, when `currentSession` is briefly null. */
let taskInFlight = false;

/** Which website conversation the thread column is showing, or null for the agent's own threads. */
export const websiteDevice = computed(() => openDevice.value);
/** The open conversation itself, re-derived from the store so a drained item lands in it live. */
export const websiteConversation = computed<Conversation | null>(
  () => registryConversations.value.find((c) => c.deviceId === openDevice.value) ?? null,
);
/** mid → when the owner marked it dealt with, for every rule in `lib/inbox.ts` that takes them. */
export const inboxHandled = computed<HandledMarks>(() => handled.value);
export const inboxTasks = computed<TaskLinks>(() => tasks.value);
/** The one transient notice. Null most of the time. */
export const inboxToast = computed(() => toast.value);

/** What this origin remembers about the marks. Once, and before anything can write over it. */
export async function primeWebsiteMarks(): Promise<void> {
  if (marksRead) return;
  marksRead = true;
  handled.value = (await kvGet<HandledMarks>(INBOX_HANDLED_KEY)) ?? {};
  tasks.value = (await kvGet<TaskLinks>(INBOX_TASKS_KEY)) ?? {};
}

/**
 * A PLAIN COPY GOES TO THE STORE, for the reason `markConversationOpened` records: `.value` on a ref
 * over an object hands back Vue's reactive proxy, and IndexedDB's structured clone refuses a proxy
 * outright — and `kvSet` swallows its failures by design, so the write fails in silence.
 */
async function rememberHandled(): Promise<void> {
  await kvSet(INBOX_HANDLED_KEY, { ...handled.value });
}

/** Same rule, one level deeper: a spread would hand the NESTED links over as proxies. */
async function rememberTasks(): Promise<void> {
  await kvSet(INBOX_TASKS_KEY, JSON.parse(JSON.stringify(tasks.value)) as TaskLinks);
}

// ── The open conversation ───────────────────────────────────────────────────────────────────────

/**
 * Open one in the thread column. It is READ the moment it opens, exactly as the Inbox pane's row was:
 * the badge on Settings is that stamp and nothing else.
 */
export async function openWebsiteConversation(deviceId: string): Promise<void> {
  await primeWebsiteMarks();
  openDevice.value = deviceId;
  // The waiting face has been answered: the dot goes and the double-take takes its place for a beat
  // and a half (`avatars/mood.ts`). The same event the embed's panel fires when it is opened.
  noteMood("opened");
  // A conversation on screen is not news, so a toast about it would be a line explaining what the
  // person is already reading — and, since 2026-09-12, not a tone about it either.
  noteFocusedConversation(deviceId);
  if (toast.value?.deviceId === deviceId) dismissToast();
  const conversation = registryConversations.value.find((c) => c.deviceId === deviceId);
  if (conversation) await markConversationOpened(conversation);
}

/** Back to the agent's own threads. The thread underneath was never unloaded, so it is still there. */
export function closeWebsiteConversation(): void {
  openDevice.value = null;
  noteFocusedConversation(null);
}

// ── The composable both surfaces read ───────────────────────────────────────────────────────────

export interface ConversationView {
  conversation: ComputedRef<Conversation | null>;
  /** The visitor's own conversation with the embed, as rows this app draws. */
  rows: ComputedRef<TranscriptRow[]>;
  /** What was sent to the owner, oldest first, each with whatever answer it has. */
  items: ComputedRef<InboxItem[]>;
  contact: ComputedRef<InboxContact | null>;
  /** Which item Send answers: the newest nobody has answered (`answeringItem` says why). */
  answering: ComputedRef<InboxItem | null>;
  /** Everything still waiting on a person in this conversation. */
  open: ComputedRef<InboxItem[]>;
  reply(text: string): Promise<boolean>;
  markHandled(mid: string): Promise<void>;
}

/**
 * ONE READING OF ONE CONVERSATION, for whichever surface is drawing it.
 *
 * The argument is a GETTER rather than a string so the reading follows the surface's own state — the
 * thread passes `() => websiteDevice.value`, a list passes its own selection — and every field is a
 * `computed` over the store, so an item drained while the person is reading appears in the thread
 * under their eyes rather than on the next open.
 */
export function useConversation(deviceId: () => string | null): ConversationView {
  const conversation = computed<Conversation | null>(
    () => registryConversations.value.find((c) => c.deviceId === deviceId()) ?? null,
  );
  return {
    conversation,
    rows: computed(() => transcriptRows(conversation.value?.transcript)),
    items: computed(() => conversation.value?.items ?? []),
    contact: computed(() => conversation.value?.contact ?? null),
    answering: computed(() => answeringItem(conversation.value, handled.value)),
    open: computed(() => (conversation.value ? openItems(conversation.value, handled.value) : [])),
    reply: (text: string) => replyInConversation(conversation.value, text),
    markHandled,
  };
}

/** The thread column's own reading, so the composer can be the composer and not take six props. */
const openView = useConversation(() => openDevice.value);
export const websiteRows = openView.rows;
export const websiteItems = openView.items;
export const websiteContact = openView.contact;
export const websiteAnswering = openView.answering;

/**
 * Send the owner's answer to the newest thing this person said, and take the conversation off the
 * waiting list.
 *
 * MARKED HANDLED IS NOT MARKED ANSWERED. The reply lands on ONE item (the worker takes one per `mid`),
 * but a person who has just written to a visitor has dealt with the visitor — so the other open
 * MESSAGES and LEADS of that conversation are marked handled too and the sidebar stops asking. Tasks
 * are the exception and keep their own Done: a task is a piece of work, and a sentence to the person
 * who asked for it is not the work being done.
 */
export async function replyInConversation(conversation: Conversation | null, text: string): Promise<boolean> {
  const item = answeringItem(conversation, handled.value);
  if (!conversation || !item || !text.trim()) return false;
  const sent = await replyToItem(item.mid, text);
  if (!sent) return false;
  const now = new Date().toISOString();
  const next = { ...handled.value };
  for (const other of openItems(conversation, handled.value)) {
    if (other.mid !== item.mid && other.kind !== "task") next[other.mid] = now;
  }
  handled.value = next;
  await rememberHandled();
  return true;
}

/** Send the open conversation's reply — what the composer in its `reply` variant calls. */
export function sendWebsiteReply(text: string): Promise<boolean> {
  return replyInConversation(websiteConversation.value, text);
}

/** "I have dealt with this", for one item. The mark this browser owns; the worker has no field for it. */
export async function markHandled(mid: string): Promise<void> {
  await primeWebsiteMarks();
  if (handled.value[mid]) return;
  handled.value = { ...handled.value, [mid]: new Date().toISOString() };
  await rememberHandled();
}

// ── The task hand-off ───────────────────────────────────────────────────────────────────────────

export function taskLinkFor(mid: string): TaskLink | null {
  return tasks.value[mid] ?? null;
}

/**
 * Whether there is a thread to go back to — and NOT merely a link (found live, 2026-09-11).
 *
 * A run that never started (no brain ready, a download stopped, the tab closed mid-turn) leaves a link
 * with no session and no answer, and the card read "Working on it" for ever over a disabled button.
 * That is the one state a person must be able to leave: "Do it" comes back for it, and pressing it is
 * a retry rather than a second task.
 */
export function taskStarted(mid: string): boolean {
  const link = tasks.value[mid];
  return Boolean(link && (link.sessionId || link.answer));
}

async function noteTask(mid: string, patch: Partial<TaskLink>): Promise<void> {
  const existing = tasks.value[mid] ?? { startedAt: new Date().toISOString(), sessionId: null, answer: null };
  tasks.value = { ...tasks.value, [mid]: { ...existing, ...patch } };
  await rememberTasks();
}

/**
 * "DO IT" — a visitor's task becomes an ordinary agent thread that knows who it is for.
 *
 * Three rules, and all three are the point:
 *
 */
export async function startTaskThread(conversation: Conversation, item: InboxItem): Promise<void> {
  await primeWebsiteMarks();
  const text = taskRunContext(conversation, item);
  setRunContext(text);
  startNewSession();
  taskContext = { text, session: null };
  taskInFlight = true;
  await noteTask(item.mid, { startedAt: new Date().toISOString(), sessionId: null, answer: null });
  try {
    await send(item.text);
  } finally {
    taskInFlight = false;
    const session = currentSession.value;
    if (taskContext) taskContext = { ...taskContext, session };
    // The answer only counts when the bubble has closed (`finalAgentText`): half a sentence offered as
    // the reply to a stranger is worse than no offer at all.
    await noteTask(item.mid, { sessionId: session, answer: finalAgentText(threadRows.value) });
  }
}

/** The answer that thread ended on, for the button that fills the reply composer with it. */
export function taskAnswer(mid: string): string | null {
  const link = tasks.value[mid] ?? null;
  return link?.answer?.trim() ? link.answer : null;
}

/**
 * "DO IT" FROM THE TASKS VIEW — and it is the SAME road as the card's whenever it can be (2026-09-12).
 *
 * A real task (`workspace/tasks/{uuid}/`) that came from a website carries the `mid` it was filed from,
 * so the conversation and the item are both findable — and when they are, this delegates to
 * {@link startTaskThread} rather than starting a thread of its own. One code path is the whole point:
 * the run context is `taskRunContext` either way, the `inboxTasks` link is written either way, and so a
 * task started from the Tasks view shows "Working on it" on the card in the visitor's thread and offers
 * its answer to the reply box there. Two roads would mean a task the person started in one place
 * looking untouched in the other.
 *
 * A task the OWNER typed has no conversation, no visitor and nothing to offer anybody, so it gets the
 * plain thread it deserves: the task is the message (verbatim, so the thread is titled after it) and the
 * one thing the agent needs to know travels as run context — that this is a task from the person's own
 * list and finishing it means doing the work, not writing a reply for somebody to send.
 */
export async function startTaskWork(task: {
  id: string;
  title: string;
  description?: string | null;
  sourceMessageId?: string | null;
}): Promise<void> {
  await primeWebsiteMarks();
  if (task.sourceMessageId) {
    for (const conversation of registryConversations.value) {
      const item = conversation.items.find((i) => i.mid === task.sourceMessageId);
      if (item) {
        await startTaskThread(conversation, item);
        return;
      }
    }
  }
  const context = [
    "The person who owns this agent has asked you to do the task below, from their own task list.",
    "It is not a message to answer: doing it is the work. When you are done, say what you did in one or two lines.",
    `The task's own record is workspace/tasks/${task.id}/object.json — read it if you need its dates, its party or its files.`,
  ].join("\n");
  setRunContext(context);
  startNewSession();
  // Held the way a visitor task's context is held, so the SAME watch drops it the moment the person
  // opens another thread (`startWebsiteWatch`). A context set and never taken back would ride along on
  // every unrelated run for the life of the tab.
  taskContext = { text: context, session: null };
  taskInFlight = true;
  try {
    await send(task.description?.trim() ? `${task.title}\n\n${task.description.trim()}` : task.title);
  } finally {
    taskInFlight = false;
    if (taskContext) taskContext = { ...taskContext, session: currentSession.value };
  }
}

// ── ASK THE AGENT ABOUT AN ERROR ─────────────────────────────────────────────

/**
 * AN ERROR ON THE OWNER'S WEBSITE, HANDED TO THEIR OWN AGENT.
 *
 * IT IS A THREAD AND NOT A HIDDEN RUN, unlike a draft. A draft is one paragraph that either goes in a
 * field or does not; an error is WORK — the owner will come back to it, follow it up, and want to find
 * it in the sidebar tomorrow. That is the line the draft round drew and this stays on the same side of it.
 *
 * The context is held the way a task's is, so the SAME watch drops it the moment the person opens
 * another thread: a stranger's journey must not ride along on every unrelated run for the life of the tab.
 */
export async function startErrorThread(error: ErrorAsk, journey: string[] = [], site: string | null = null): Promise<void> {
  await primeWebsiteMarks();
  const context = errorRunContext(error, journey, site);
  setRunContext(context);
  startNewSession();
  taskContext = { text: context, session: null };
  taskInFlight = true;
  try {
    await send(errorPrompt(error));
  } finally {
    taskInFlight = false;
    if (taskContext) taskContext = { ...taskContext, session: currentSession.value };
  }
}

// ── DRAFT WITH THE AGENT (2026-09-12) ───────────────────────────────────────────────────────────

/**
 * ── WHY IT IS A HIDDEN RUN AND NOT A THREAD ────────────────────────────────────────────────────
 *
 * "Do it" on a task opens a real thread, because a task is WORK and the owner wants to watch it, follow
 * it up and find it tomorrow. A draft is not work: it is one paragraph that either goes in the field or
 * does not, and a thread per draft would fill the sidebar with a dozen rows called "Draft a reply to
 * this visitor." that nobody will ever open. So it is `runHidden` (`state/conversation.ts`), which is
 * the same road `send` takes — the same readiness gate, the same run context door, the same `busy` so
 * the face shimmers, the same Stop — minus the rows.
 *
 * ── THE DOOR DOES NOT MOVE ─────────────────────────────────────────────────────────────────────
 *
 */
const drafting = ref(false);
const draftBrain = ref<string | null>(null);
const draftError = ref<string | null>(null);
/** Bumped per draft so the composer can tell a re-draft from the same one continuing. */
let draftRunId = 0;

/** True while a draft is streaming. The Draft button becomes Stop, and the face shimmers. */
export const isDrafting = computed(() => drafting.value);
/** Which brain wrote the last draft, in the picker's own words ("Local AI"). Null before the first. */
export const draftBrainName = computed(() => draftBrain.value);
/** Why the last draft produced nothing: the readiness sentence, or the runtime's own words. */
export const draftRefusal = computed(() => draftError.value);

/**
 * Run the owner's agent ONCE over the open conversation and stream the answer into `onText`.
 *
 * The knowledge is the PUBLIC bundle preview if this app has one to hand (`registry/public-bundle.ts`
 * builds it from `workspace/public/**`, which is the same boundary the embed is given) — asked for
 * rather than required: an agent that has never published anything still drafts, on the conversation
 * alone. It is read through `previewPublicBundle` so there is one builder and one cap, not two.
 */
export async function draftReply(onText: (text: string) => void): Promise<void> {
  const conversation = websiteConversation.value;
  if (!conversation || drafting.value) return;
  const run = ++draftRunId;
  const device = conversation.deviceId;
  /**
   * A DRAFT BELONGS TO ONE VISITOR, which is the lesson the composer already learnt the hard way (its
   * `watch(websiteDevice)` says so): half a sentence written for one stranger, sitting in the box over
   * another one's thread, is one keystroke from being sent to the wrong person. So a draft that is
   * still streaming when the person walks to another conversation writes nowhere.
   */
  const mine = (): boolean => run === draftRunId && openDevice.value === device;
  drafting.value = true;
  draftError.value = null;
  try {
    const result = await runHidden({
      prompt: DRAFT_PROMPT,
      context: draftRunContext(conversation, await publicKnowledge()),
      onText: (text) => {
        if (mine()) onText(text);
      },
    });
    if (run !== draftRunId) return;
    draftError.value = result.blocked ?? result.error;
    if (result.providerId) draftBrain.value = stampedBrainName(result.providerId, brainNames.value);
  } finally {
    if (run === draftRunId) drafting.value = false;
  }
}

/** `workspace/public/**` as the draft's knowledge, or nothing at all. Never a reason to refuse a draft. */
async function publicKnowledge(): Promise<DraftKnowledge[]> {
  try {
    const built = await previewPublicBundle();
    if (!built?.ok) return [];
    return built.bundle.files.map((file) => ({ path: file.path, text: file.text }));
  } catch {
    return [];
  }
}

// ── The toast ───────────────────────────────────────────────────────────────────────────────────

export function dismissToast(): void {
  toast.value = null;
  if (toastTimer) clearTimeout(toastTimer);
  toastTimer = null;
}

/** For the arrival listener, and for a test that would rather not wait six seconds. */
export function showArrival(arrival: Arrival | null): void {
  if (!arrival) return;
  toast.value = arrival;
  if (toastTimer) clearTimeout(toastTimer);
  toastTimer = setTimeout(() => {
    toast.value = null;
    toastTimer = null;
  }, TOAST_MS);
}

/**
 * The app's own watch: the three arrival channels, and the task context dropped when the person leaves
 * the thread it belongs to.
 *
 * THE SOUND AND THE BROWSER NOTIFICATION ARRIVED ON 2026-09-12, and this paragraph used to say they
 * never would ("*NO SOUND AND NO BROWSER NOTIFICATION. Web Push is the road for an app that is
 * CLOSED*"). What was true in it is kept and is now the rule rather than the excuse: a tab somebody is
 * LOOKING at gets the line at the bottom of the screen and nothing else, because the sidebar already
 * carries the numbers. What was wrong in it is that an app whose tab is merely hidden is not an app
 * that is closed — the drain is still turning, the item is already on disk, and the person is two
 * windows away with no way of knowing. `lib/notify.ts` decides which of the three channels speaks,
 * `state/notifications.ts` carries out the two that are not the toast, and every one of them obeys the
 * per-kind checkboxes and stays silent about the conversation on screen.
 */
export function startWebsiteWatch(): () => void {
  void primeWebsiteMarks();
  const stopAgeing = startAgeingWatch();
  const stopRuns = startRunWatch();
  const stopArrivals = onInboxArrival((items) => {
    // ONE ITEM SPEAKS FOR THE PAGE, in all three channels: a held drain can hand over eleven at once,
    // and eleven notifications is what makes a person turn notifications off. The counters carry the rest.
    const newest = newestElsewhere(items, openDevice.value);
    if (!newest) return;
    const decision = handleArrival(newest, openDevice.value);
    if (decision.toast) showArrival(arrivalToast(items, openDevice.value));
    // A VISITOR IS WAITING, and the agent's own face says so until the conversation is opened
    // (2026-09-12). The `notify` mood has no clock — `markConversationOpened` is what ends it — which
    // is the same shape as the three channels above: the fact stands until the person acts on it.
    noteMood("notify");
  });
  const stopSession = watch(currentSession, (id) => {
    if (taskInFlight || !taskContext) return;
    if (id === taskContext.session) return;
    taskContext = null;
    setRunContext(null);
  });
  return () => {
    stopArrivals();
    stopSession();
    stopAgeing();
    stopRuns();
    dismissToast();
  };
}

// ── The two tones that are not about an arrival ─────────────────────────────────────────────────

/** How often the ageing rule is asked. Not a second: the threshold is three minutes. */
export const AGEING_TICK_MS = 30_000;

/** Every item, across every conversation, with whether anybody has answered it. */
function ageingItems(): AgeingItem[] {
  return registryConversations.value.flatMap((conversation) =>
    conversation.items.map((item) => ({
      mid: item.mid,
      deviceId: item.deviceId,
      createdAt: item.createdAt,
      answered: itemAnswered(item, handled.value),
    })),
  );
}

/**
 * THREE MINUTES WITH NOBODY'S ANSWER ON IT IS A DIFFERENT PIECE OF NEWS FROM ITS ARRIVAL.
 *
 * The arrival already made its sound, and it was the ordinary tick. What has changed since is that
 * somebody is still waiting — which is the one thing in this app worth a second, louder sound about
 * the same item, and the reason `needsPerson` exists as a motif rather than as a louder `arrival`.
 *
 * ONCE PER ITEM (`announced`, and `agedItems` takes it), because a watch that turns every thirty
 * seconds and a threshold an item crosses once would otherwise announce the same unanswered message
 * until somebody answered it — the shape of notification a person turns off entirely. One tone per
 * tick however many items crossed: the loudest news, not a queue.
 */
function startAgeingWatch(tick = AGEING_TICK_MS): () => void {
  if (typeof setInterval === "undefined") return () => undefined;
  const timer = setInterval(() => {
    const now = Date.now();
    const overdue = agedItems(ageingItems(), announcedAged, now);
    if (!overdue.length) return;
    for (const item of overdue) announcedAged.add(item.mid);
    soundFor("needsPerson", overdue[overdue.length - 1].deviceId, now);
  }, tick);
  return () => clearInterval(timer);
}

/**
 * A RUN THAT FINISHED, OR A TASK THAT CLOSED, WHILE THE PERSON WAS SOMEWHERE ELSE.
 *
 * IT IS WATCHED FROM HERE RATHER THAN FROM `state/tasks.ts`, and that is an import cycle and not a
 * preference: `state/registry.ts` imports the task store (a visitor's task becomes an agent task),
 * and `state/notifications.ts` imports the registry — so a task store that reached for the tone
 * would close the ring. Every tone this app plays is wired in this file or in `state/sites.ts`, and
 * both of them already sit downstream of the registry.
 *
 * `about` is null on both: neither an agent run nor a task is about a visitor's conversation.
 */
function startRunWatch(): () => void {
  const stopRuns = watch(busy, (now, before) => {
    if (before && !now) soundFor("done");
  });
  const stopTasks = watch(taskRows, (now, before) => {
    if (!before) return;
    const wasOpen = new Set(before.filter((row) => !row.closed).map((row) => row.id));
    if (now.some((row) => row.closed && wasOpen.has(row.id))) soundFor("done");
  });
  return () => {
    stopRuns();
    stopTasks();
  };
}

/** Test seam, and the day a person clears the browser. */
export function resetWebsiteThread(): void {
  openDevice.value = null;
  announcedAged.clear();
  handled.value = {};
  tasks.value = {};
  marksRead = false;
  taskContext = null;
  taskInFlight = false;
  drafting.value = false;
  draftBrain.value = null;
  draftError.value = null;
  draftRunId = 0;
  dismissToast();
}
