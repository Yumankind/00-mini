/**
 * THE COMMS INBOX, GATHERED — the refs `CommsInboxPane.vue` draws and the calls it makes.
 *
 * The rules are pure and live in `lib/comms-inbox.ts`; the addresses are `lib/comms-api.ts`; the
 * credential is `state/overblast-account.ts`. What is here is the sequence: decide what the person
 * may see, read it, keep it current while they are looking, and stop the moment they leave.
 *
 * ── THE GATE IS THREE ANSWERS AND IS NEVER A GUESS ─────────────────────────────────────────────
 *
 *   no workspace   `activateWorkspaceId` is null — no sign-in, or a sign-in that reaches none.
 *   no channels    a workspace, but `activateComms` says neither `social` nor `phone` is active.
 *   ready          a workspace with at least one channel live.
 *
 * `activateComms` being NULL is read as "no channels" rather than as a fourth state, and that is a
 * deliberate collapse: null means the allowance could not be read, and the only honest thing to do
 * with an uncertain entitlement is to fail to advertise it (`lib/workspace-comms.ts` states the
 * rule). The panel a person then sees offers the console, which is where the truth is.
 *
 * ── THE EMPTY LIST IS NOT A FOURTH GATE EITHER ─────────────────────────────────────────────────
 *
 * A workspace can have a channel switched on and no account connected to it, and the list then comes
 * back empty and correct. That is a line under an otherwise working screen with a quiet link to the
 * console's `/social`, not a wall: the person is entitled to the inbox and the inbox is empty.
 *
 * ── WHY THE POLL IS AN INTERVAL AND NOT A HELD REQUEST ─────────────────────────────────────────
 *
 * `lib/inbox-live.ts` drains the registry with a held loop because that worker takes `wait=` and
 * holds the request open. `/v1/conversations/changed` does not: it answers immediately with whatever
 * moved since a watermark. So the shape that fits it is a plain thirty-second tick with the cursor
 * carried between them, and the guard that matters is a different one — a tick that fires while the
 * previous read is still in flight is skipped, because two cursors moving over one list is how a row
 * is merged twice and a watermark goes backwards.
 *
 * It STOPS WHEN THE MODE IS LEFT, unlike the registry drain which runs for the life of the app. The
 * difference is what the numbers are for: the registry's feed the sidebar, which is on screen
 * whatever pane is open, and this one feeds a list nobody is looking at.
 */
import { computed, ref } from "vue";
import {
  COMMS_DRAFT_PROMPT,
  commsDraftContext,
  cursorFor,
  filterCommsRows,
  mergeCommsRows,
  readCommsRows,
  readReceiptPath,
  readThreadMessages,
  replyBody,
  replyDoor,
  threadDoor,
  unreadTotal,
  type CommsChannel,
  type CommsMessage,
  type CommsRow,
} from "../lib/comms-inbox.js";
import {
  changedConversations,
  commsGet,
  commsPost,
  listConversations,
  listUnreadConversations,
  readAutoReplyOff,
  readPublicAgent,
  startEmailThread,
  writeAutoReplyOff,
} from "../lib/comms-api.js";
import { channelSwitchFor, readAutoReplyOffBody, readPublicAgentChannels, type PublicAgentChannel } from "../lib/auto-reply.js";
import { AUTO_REPLY_SWITCH_SCOPE } from "../lib/session-scopes.js";
import {
  feedbackEvents,
  feedbackForConversation,
  interleaveJourney,
  isEmbedConversation,
  type FeedbackRow,
  type ThreadRow,
  type VisitEvent,
} from "../lib/site-stats.js";
import { ensureSiteFeedback, fetchJourneyFor } from "./site-stats.js";
import { OverblastApiError } from "../lib/overblast-api.js";
import { t } from "../i18n/i18n.js";
import { relayOrigin } from "../mac/config.js";
import { activateComms, activateWorkspaceId, refreshFacts } from "./activate-brain.js";
import { setDestination } from "./destination.js";
import { overblastScopeCovers, overblastSessionJwt } from "./overblast-account.js";
import { runHidden } from "./conversation.js";

export const COMMS_POLL_MS = 30_000;

// ── What the screen is made of ──────────────────────────────────────────────────────────────────

const rows = ref<CommsRow[]>([]);
const loading = ref(false);
const failure = ref<string | null>(null);
/** True when the whole list was refused and only the unread rows could be read. Said on screen. */
const partial = ref(false);
const channel = ref<CommsChannel | null>(null);
const query = ref("");
const unreadOnly = ref(false);
const openId = ref<string | null>(null);
const thread = ref<CommsMessage[]>([]);
const threadLoading = ref(false);
const threadFailure = ref<string | null>(null);
/** The worker's own sentence when a reply was refused. Shown verbatim under the composer. */
const sendFailure = ref<string | null>(null);
const sending = ref(false);
const drafting = ref(false);
/**
 * WHAT IS IN THE COMPOSER, held HERE rather than in the pane (2026-09-18).
 *
 * It was a `ref` inside `CommsInboxPane.vue` for as long as the only two things that wrote to it
 * were a keyboard and the draft button, both of which live in that component. `inbox_draft` is a
 * third writer and it is not a component: the agent puts words in the box for a conversation the
 * person may not even be looking at. A field only a component can fill is a field every other road
 * has to be taught about one at a time, which is the lesson `state/destination.ts` already wrote
 * down about panes.
 */
const composer = ref("");
/**
 * ── THE VISITOR'S JOURNEY, IN THE THREAD ───────────────────────────────────
 *
 * *"user journey in each webchat conversation (inline with the conversation, for the
 * managers/owners of the workspace)"*.
 *
 * ONLY FOR A THREAD THAT HAS ONE. A conversation an embedded agent opened is
 * `webchat_ia-<appId>-<deviceId>` and the worker answers `404 not_embed_conversation` for anything
 * else, so the id is read before the door is knocked on: a plain webchat thread shows nothing extra
 * rather than a refusal under every message.
 *
 * THE TOGGLE IS THE MODE'S AND NOT THE THREAD'S. Somebody who does not want the journey does not
 * want it on the next conversation either, so it is remembered for as long as the mode is open. It
 * defaults ON, because the journey is the thing that was asked for.
 */
const journey = ref<VisitEvent[]>([]);
const journeyShown = ref(true);
const journeyLoading = ref(false);
/** The feedback this device sent, drawn in the thread as events of their own (`feedbackEvents`). */
const threadFeedback = ref<FeedbackRow[]>([]);
/**
 * WHO ANSWERS THE OPEN CONVERSATION: the workspace's
 * public agent, or a person. Read when a row opens; null fields are "not read", never "off".
 */
export interface CommsAutoReply {
  channelOn: boolean | null;
  conversationOff: boolean | null;
  canToggle: boolean;
  busy: boolean;
  error: string | null;
}
const EMPTY_AUTO_REPLY: CommsAutoReply = { channelOn: null, conversationOff: null, canToggle: false, busy: false, error: null };
const autoReply = ref<CommsAutoReply>({ ...EMPTY_AUTO_REPLY });
/** The channels' switches, read once per mode opening and reused for every row. */
let publicChannels: { cid: string; at: number; channels: PublicAgentChannel[] } | null = null;
/** How long a channel read is reused for. The switches change rarely and a row opens often. */
export const PUBLIC_CHANNELS_FRESH_MS = 60_000;
/** The watermark for the next `/changed`. Null until something with a clock on it has been read. */
let cursor: string | null = null;
let timer: ReturnType<typeof setInterval> | null = null;
/** One read at a time. A tick during a read is dropped, never queued. */
let reading = false;
/** When the whole list last came back. The agent's `inbox_list` reads the cache while it is warm. */
let loadedAt = 0;

export const commsRows = computed(() => rows.value);
export const commsAutoReply = computed(() => autoReply.value);
export const commsLoading = computed(() => loading.value);
export const commsError = computed(() => failure.value);
export const commsPartial = computed(() => partial.value);
export const commsChannel = computed(() => channel.value);
export const commsQuery = computed(() => query.value);
export const commsUnreadOnly = computed(() => unreadOnly.value);
export const commsThread = computed(() => thread.value);
export const commsThreadLoading = computed(() => threadLoading.value);
export const commsThreadError = computed(() => threadFailure.value);
export const commsSendError = computed(() => sendFailure.value);
export const commsSending = computed(() => sending.value);
export const commsDrafting = computed(() => drafting.value);
export const commsComposer = computed(() => composer.value);
export const commsJourney = computed(() => journey.value);
export const commsJourneyShown = computed(() => journeyShown.value);
export const commsJourneyLoading = computed(() => journeyLoading.value);
export const commsThreadFeedback = computed(() => threadFeedback.value);

/** Is there a journey to show or hide at all? The toggle is drawn only where there is. */
export const commsHasJourney = computed(() => journey.value.length > 0 || threadFeedback.value.length > 0);

/**
 * THE THREAD AS ONE LIST: what was said, with what the visitor was doing between the sentences.
 *
 * Derived rather than stored, for the reason the conversations are in `state/registry.ts`: two
 * truths about one thread is one too many, and every writer of either half would otherwise have to
 * remember to rebuild the merge. With the journey hidden this is the messages and nothing else,
 * which is exactly what the pane drew before this round.
 */
export const commsThreadRows = computed<ThreadRow[]>(() =>
  interleaveJourney(
    thread.value,
    journeyShown.value ? [...journey.value, ...feedbackEvents(threadFeedback.value)] : [],
  ),
);

/** Show or hide the journey, for this mode rather than for this conversation. */
export function toggleCommsJourney(): void {
  journeyShown.value = !journeyShown.value;
}

/** What the person is typing, or what was put there for them. The pane reads and writes this. */
export function setCommsComposer(text: string): void {
  composer.value = text;
}

/** The rows after the chip, the toggle and the search box. What the list actually draws. */
export const commsShownRows = computed(() =>
  filterCommsRows(rows.value, { channel: channel.value, query: query.value, unreadOnly: unreadOnly.value }),
);

/** How many loaded conversations have something unread. The number beside the toggle. */
export const commsUnreadCount = computed(() => unreadTotal(rows.value));

/** The open conversation, or null. Derived, so a row updated by a poll updates the header too. */
export const commsOpenRow = computed(() => rows.value.find((row) => row.id === openId.value) ?? null);

/** Whether this row can be replied to at all, and the sentence when it cannot. */
export const commsReplyDoor = computed(() => {
  const row = commsOpenRow.value;
  const cid = activateWorkspaceId.value;
  if (!row || !cid) return null;
  return replyDoor(row, cid);
});

// ── The gate ────────────────────────────────────────────────────────────────────────────────────

export type CommsGate = "no-workspace" | "no-channels" | "ready";

/**
 * Which of the three this person is in.
 *
 * Read from the activation's own facts rather than from anything this module fetched, because they
 * are the same facts the Overblast card draws and two readings of one entitlement is how a card and
 * a pane come to disagree in front of somebody.
 */
export const commsGate = computed<CommsGate>(() => {
  if (!activateWorkspaceId.value) return "no-workspace";
  const comms = activateComms.value;
  if (!comms || (!comms.social && !comms.phone)) return "no-channels";
  return "ready";
});

// ── The controls ────────────────────────────────────────────────────────────────────────────────

export function setCommsChannel(next: CommsChannel | null): void {
  channel.value = next;
}

export function setCommsQuery(next: string): void {
  query.value = next;
}

export function toggleCommsUnreadOnly(): void {
  unreadOnly.value = !unreadOnly.value;
}

// ── Opening and closing the mode ────────────────────────────────────────────────────────────────

/**
 * The mode was opened: make sure the facts are current, read the list, and start the tick.
 *
 * THE FACTS ARE REFRESHED FIRST, and that is not a formality. A person can reach `/inbox` on a fresh
 * tab, from a bookmark, before anything has opened the activation modal — and the gate reads facts
 * that would all be false. `refreshFacts` is the same call the modal makes, it coalesces its own
 * callers, and a browser with no session answers it in one tick with no request at all.
 */
export async function openCommsInbox(): Promise<void> {
  await refreshFacts().catch(() => {
    /* a facts read that failed leaves the gate where it was; the panel below says what is missing */
  });
  if (commsGate.value !== "ready") return;
  await loadComms();
  startCommsPoll();
}

/** The mode was left: stop the tick. The rows are kept, so coming back is instant and then fresh. */
export function closeCommsInbox(): void {
  stopCommsPoll();
}

export function startCommsPoll(): void {
  if (timer || typeof setInterval === "undefined") return;
  timer = setInterval(() => void pollComms(), COMMS_POLL_MS);
}

export function stopCommsPoll(): void {
  if (!timer) return;
  clearInterval(timer);
  timer = null;
}

// ── The list ────────────────────────────────────────────────────────────────────────────────────

/**
 * The whole list, from scratch.
 *
 * A REFUSAL REPLACES NOTHING. Rows already on screen are the last true answer this browser had, and
 * emptying the list because one read failed would turn a dropped wifi connection into "everything
 * you had is gone". The sentence goes in `failure` and the rows stay.
 */
export async function loadComms(): Promise<void> {
  const cid = activateWorkspaceId.value;
  if (!cid || reading) return;
  reading = true;
  loading.value = true;
  failure.value = null;
  try {
    const jwt = await overblastSessionJwt();
    const origin = relayOrigin();
    let body: unknown;
    try {
      body = await listConversations(origin, jwt, cid);
      partial.value = false;
    } catch (err) {
      // The one refusal worth a second question: a workspace the worker cannot serve a whole list
      // for can still be asked what is unread. See `listUnreadConversations` for why a labelled
      // partial list beats a blank screen for a person.
      if (!(err instanceof OverblastApiError) || err.status !== 503) throw err;
      body = await listUnreadConversations(origin, jwt, cid);
      partial.value = true;
    }
    rows.value = readCommsRows(body);
    cursor = cursorFor(rows.value) ?? cursor;
    loadedAt = Date.now();
  } catch (err) {
    failure.value = sentence(err);
  } finally {
    loading.value = false;
    reading = false;
  }
}

/** How long a list the agent asked for stays good enough to answer a second question from. */
export const COMMS_FRESH_MS = 30_000;

/**
 * THE LIST, FOR THE AGENT: the cache while it is warm, a read when it is not, and a THROW when the
 * read was refused.
 *
 * The screen and the agent want opposite things from a failure. A person reading the pane keeps the
 * rows they had and reads a red line under them, because a dropped connection must not look like an
 * emptied inbox. A model is not looking at a screen: rows it silently gets a stale copy of are rows
 * it will quote as today's, so the worker's sentence is raised as an error and the tool answers with
 * it (`packages/agent-runtime/src/tools-comms.ts`).
 */
export async function commsRowsForAgent(): Promise<CommsRow[]> {
  if (!rows.value.length || Date.now() - loadedAt > COMMS_FRESH_MS) {
    await loadComms();
    if (failure.value) throw new Error(failure.value);
  }
  return rows.value;
}

/** One loaded row by id, without a reactive read. Null when the list has never seen it. */
export function commsRowById(id: string): CommsRow | null {
  return rows.value.find((row) => row.id === id) ?? null;
}

/**
 * One tick: what moved since the watermark, merged in.
 *
 * A tick with NO CURSOR asks for the whole list instead, because `/changed` refuses a missing
 * `since` by name and a browser with no watermark has no catch-up question to ask. A tick whose
 * read is refused says nothing on screen at all: a poll is not something the person started, and a
 * red line appearing under a list they are reading, because one background request timed out, is
 * noise. The next tick either works or the list simply stops moving.
 */
export async function pollComms(): Promise<void> {
  const cid = activateWorkspaceId.value;
  if (!cid || reading || commsGate.value !== "ready") return;
  if (!cursor) {
    await loadComms();
    return;
  }
  reading = true;
  try {
    const jwt = await overblastSessionJwt();
    const body = await changedConversations(relayOrigin(), jwt, cid, cursor);
    const moved = readCommsRows(body);
    if (moved.length) {
      rows.value = mergeCommsRows(rows.value, moved);
      cursor = cursorFor(rows.value) ?? cursor;
    }
  } catch {
    /* a tick that failed is not an error a person asked for; the next one tries again */
  } finally {
    reading = false;
  }
}

// ── One conversation ────────────────────────────────────────────────────────────────────────────

/**
 * Open a row: read its messages through the door its channel points at, and mark it read.
 *
 * THE READ RECEIPT IS FIRE AND FORGET, and it is sent whether or not the messages came back. What it
 * says is "a person looked at this", which is true the moment the row was pressed; making it wait on
 * a thread read that may be refused would leave a count sitting on a conversation the owner has in
 * fact just opened. It is also the one write on this screen that cannot be undone from here, which
 * is why nothing else rides on it.
 */
export async function openCommsConversation(id: string): Promise<void> {
  openId.value = id;
  thread.value = [];
  threadFailure.value = null;
  sendFailure.value = null;
  // Another visitor's journey under this visitor's messages is the one thing worse than no journey.
  journey.value = [];
  threadFeedback.value = [];
  // A NEW CONVERSATION IS A NEW BLANK FIELD: half a sentence written for somebody else, sitting over
  // another person's thread, is one press from going to the wrong person. Cleared HERE rather than by
  // a watcher in the pane, which is where it lived until the composer moved into this module: that
  // watcher fired whenever a poll rebuilt the row objects, and wiped what was being typed.
  composer.value = "";
  autoReply.value = { ...EMPTY_AUTO_REPLY };
  const row = rows.value.find((candidate) => candidate.id === id);
  const cid = activateWorkspaceId.value;
  if (!row || !cid) return;
  void loadAutoReply(id);
  const door = threadDoor(row, cid);
  if (door.kind === "none") {
    threadFailure.value = door.why;
    return;
  }
  threadLoading.value = true;
  try {
    const jwt = await overblastSessionJwt();
    const origin = relayOrigin();
    // Both calls, in this order, and the receipt's failure is nobody's business but the log's.
    void commsPost(origin, jwt, readReceiptPath(row, cid), {})
      .then(() => markReadLocally(id))
      .catch(() => {
        /* a count that stayed is a count the next poll will correct or the console will */
      });
    thread.value = readThreadMessages(row.channel, await commsGet(origin, jwt, door.path));
  } catch (err) {
    threadFailure.value = sentence(err);
  } finally {
    threadLoading.value = false;
  }
  await loadJourney(id);
}

/**
 * The journey and the feedback behind one thread, both best effort.
 *
 */
async function loadJourney(id: string): Promise<void> {
  if (!isEmbedConversation(id)) return;
  journeyLoading.value = true;
  try {
    const events = await fetchJourneyFor(id);
    // The person may have walked to another row while this was in flight.
    if (openId.value === id) journey.value = events;
  } catch {
    /* see above */
  } finally {
    journeyLoading.value = false;
  }
  try {
    const all = await ensureSiteFeedback();
    if (openId.value === id) threadFeedback.value = feedbackForConversation(all, id);
  } catch {
    /* see above */
  }
}

/** Back to the list. The thread is dropped, because it is cheap to read and stale the moment it is. */
export function closeCommsConversation(): void {
  openId.value = null;
  autoReply.value = { ...EMPTY_AUTO_REPLY };
  thread.value = [];
  threadFailure.value = null;
  sendFailure.value = null;
  composer.value = "";
  journey.value = [];
  threadFeedback.value = [];
}

/**
 * ONE CONVERSATION, FOR THE AGENT: the same doors, the same receipt, and NOT the pane's state.
 *
 * `inbox_read` must not move the screen. The person may be reading their own thread, or another
 * pane entirely, and a tool that walked them to whatever the model was curious about would make the
 * inbox unusable while an agent is working. So this reads and marks read without touching `openId`,
 * `thread` or the composer, and raises what it cannot do rather than writing it onto a screen
 * nobody asked to change.
 */
export async function fetchCommsThread(id: string): Promise<{ row: CommsRow; messages: CommsMessage[] }> {
  const cid = activateWorkspaceId.value;
  if (!cid) throw new Error(t("That could not be read. Your workspace may be unreachable from here."));
  const rowsNow = await commsRowsForAgent();
  const row = rowsNow.find((candidate) => candidate.id === id);
  if (!row) throw new Error(`No conversation ${id} in this workspace's inbox.`);
  const door = threadDoor(row, cid);
  if (door.kind === "none") throw new Error(door.why);
  const jwt = await overblastSessionJwt();
  const origin = relayOrigin();
  void commsPost(origin, jwt, readReceiptPath(row, cid), {})
    .then(() => markReadLocally(id))
    .catch(() => {
      /* a count that stayed is a count the next poll will correct or the console will */
    });
  let body: unknown;
  try {
    body = await commsGet(origin, jwt, door.path);
  } catch (err) {
    throw new Error(sentence(err));
  }
  const messages = readThreadMessages(row.channel, body);
  // The pane is showing this very row: keep it in step rather than leaving the person looking at a
  // thread the agent has just read past.
  if (openId.value === id) thread.value = messages;
  return { row, messages };
}

/**
 * THE SEND THE AGENT PROPOSED, once the person has said yes.
 *
 * It is the second caller of the reply door and the only one that is not a button; the rule the door
 * lives under does not change, and is the reason this function is not called anywhere else in this
 * module: a person pressed something before it ran (`state/approvals.ts::askOnce`, the modal).
 * A refusal is RAISED rather than written to `sendFailure`, because the agent is the one waiting for
 * an answer and the worker's sentence is what it must repeat.
 */
export async function postCommsReply(id: string, text_: string): Promise<void> {
  const cid = activateWorkspaceId.value;
  const body = text_.trim();
  if (!cid) throw new Error(t("That could not be read. Your workspace may be unreachable from here."));
  const row = commsRowById(id);
  if (!row) throw new Error(`No conversation ${id} in this workspace's inbox.`);
  const door = replyDoor(row, cid);
  if (door.kind === "none") throw new Error(door.why);
  try {
    const jwt = await overblastSessionJwt();
    await commsPost(relayOrigin(), jwt, door.path, replyBody(door, body));
  } catch (err) {
    throw new Error(sentence(err));
  }
  if (openId.value === id) {
    thread.value = [...thread.value, { id: `sent-${Date.now()}`, who: "us", text: body, at: Date.now(), from: null }];
  }
}

/**
 * THE AGENT'S DRAFT, IN THE PERSON'S COMPOSER, over the conversation it was written for.
 *
 * This one DOES move the screen, and that is the whole request: a draft the person cannot see is a
 * draft nobody can edit or send. It opens the inbox, opens the row and fills the field, in that
 * order, so the field is not filled over somebody else's thread for a frame.
 */
export async function proposeCommsDraft(id: string, text_: string): Promise<void> {
  setDestination("comms");
  if (openId.value !== id) await openCommsConversation(id);
  composer.value = text_;
}

/** Zero this row's count here, once the worker has agreed to zero it there. */
function markReadLocally(id: string): void {
  rows.value = rows.value.map((row) => (row.id === id ? { ...row, unread: 0 } : row));
}

// ── Replying ────────────────────────────────────────────────────────────────────────────────────

/**
 * Send what is in the composer.
 *
 * A refusal is shown VERBATIM. The worker's 402, 403 and 409 on these paths carry a sentence written
 * for a person — "Active subscription required", "This endpoint requires a workspace-scoped API
 * key", a channel the member was not granted — and translating them into a house phrase would throw
 * away the only accurate thing on the screen.
 */
export async function sendCommsReply(text_: string): Promise<boolean> {
  const row = commsOpenRow.value;
  const cid = activateWorkspaceId.value;
  const body = text_.trim();
  if (!row || !cid || !body || sending.value) return false;
  const door = replyDoor(row, cid);
  if (door.kind === "none") {
    sendFailure.value = door.why;
    return false;
  }
  sending.value = true;
  sendFailure.value = null;
  try {
    const jwt = await overblastSessionJwt();
    await commsPost(relayOrigin(), jwt, door.path, replyBody(door, body));
    // Shown immediately rather than re-read: the provider takes a moment to echo a sent message back
    // and a thread that swallowed what was just sent reads as a send that failed.
    thread.value = [...thread.value, { id: `sent-${Date.now()}`, who: "us", text: body, at: Date.now(), from: null }];
    return true;
  } catch (err) {
    sendFailure.value = sentence(err);
    return false;
  } finally {
    sending.value = false;
  }
}

/**
 * ASK YOUR AGENT — one hidden run over the open thread, streamed into the composer.
 *
 * `runHidden` for the reason `state/website-thread.ts::draftReply` uses it: a draft is not work
 * somebody follows up tomorrow, it is a paragraph that either goes in the field or does not, and a
 * thread per draft would fill the sidebar with rows nobody opens. Same readiness gate, same run
 * context door, same `busy` so the face shimmers, same Stop — minus the rows.
 *
 * A DRAFT BELONGS TO ONE CONVERSATION. Half a sentence written for one correspondent, sitting in the
 * box over another one's thread, is one keystroke from being sent to the wrong person — so a draft
 * still streaming when the person walks to another row writes nowhere.
 */
export async function draftCommsReply(onText: (text: string) => void): Promise<void> {
  const row = commsOpenRow.value;
  if (!row || drafting.value) return;
  const mine = (): boolean => openId.value === row.id;
  drafting.value = true;
  sendFailure.value = null;
  try {
    const result = await runHidden({
      prompt: COMMS_DRAFT_PROMPT,
      context: commsDraftContext(row, thread.value),
      onText: (written) => {
        if (mine()) onText(written);
      },
    });
    if (!mine()) return;
    // The readiness sentence, or the runtime's own words. Shown where a refusal is shown, because
    // "no brain could start" is the same kind of fact to somebody waiting for a draft.
    sendFailure.value = result.blocked ?? result.error;
  } finally {
    drafting.value = false;
  }
}

// ── Who answers: the public agent's switches (2026-09-23) ─────────────────────────────────────

/** The channels' switches for the workspace, from the cache while it is fresh. Throws the worker's sentence. */
async function publicChannelsFor(cid: string): Promise<PublicAgentChannel[]> {
  if (publicChannels && publicChannels.cid === cid && Date.now() - publicChannels.at < PUBLIC_CHANNELS_FRESH_MS) {
    return publicChannels.channels;
  }
  const jwt = await overblastSessionJwt();
  const channels = readPublicAgentChannels(await readPublicAgent(relayOrigin(), jwt, cid));
  publicChannels = { cid, at: Date.now(), channels };
  return channels;
}

/**
 * THE TWO SWITCHES FOR ONE CONVERSATION, for the pane and for `auto_reply_status`.
 *
 * Each read is its own: a member without `auto-reply:read` is refused both, and a refusal of one
 * leaves the other's answer standing. `canToggle` is the session token's own `auto-reply:manage`,
 * which today only an owner holds.
 */
export async function autoReplyStatusFor(id: string): Promise<{ channelOn: boolean | null; conversationOff: boolean | null; canToggle: boolean; errors: string[] }> {
  const cid = activateWorkspaceId.value;
  if (!cid) throw new Error("No workspace is connected here.");
  const rowsNow = rows.value.length ? rows.value : await commsRowsForAgent();
  const row = rowsNow.find((candidate) => candidate.id === id);
  if (!row) throw new Error(`No conversation ${id} in this workspace's inbox.`);
  const errors: string[] = [];
  let channelOn: boolean | null = null;
  let conversationOff: boolean | null = null;
  try {
    channelOn = channelSwitchFor(await publicChannelsFor(cid), row);
  } catch (err) {
    errors.push(sentence(err));
  }
  try {
    const jwt = await overblastSessionJwt();
    conversationOff = readAutoReplyOffBody(await readAutoReplyOff(relayOrigin(), jwt, cid, id));
  } catch (err) {
    errors.push(sentence(err));
  }
  return { channelOn, conversationOff, canToggle: overblastScopeCovers(cid, AUTO_REPLY_SWITCH_SCOPE), errors };
}

async function loadAutoReply(id: string): Promise<void> {
  try {
    const status = await autoReplyStatusFor(id);
    if (openId.value !== id) return;
    autoReply.value = {
      channelOn: status.channelOn,
      conversationOff: status.conversationOff,
      canToggle: status.canToggle,
      busy: false,
      // Only when NOTHING could be read: one refused half is not worth a red line under a thread.
      error: status.channelOn === null && status.conversationOff === null ? (status.errors[0] ?? null) : null,
    };
  } catch {
    /* the row vanished, or no workspace: the line simply is not drawn */
  }
}

/**
 * THE OWNER'S SWITCH, FOR THIS ONE CONVERSATION: stop (or restart) the public agent here.
 *
 */
export async function setCommsAutoReplyOff(off: boolean): Promise<boolean> {
  const id = openId.value;
  const cid = activateWorkspaceId.value;
  if (!id || !cid || autoReply.value.busy) return false;
  if (!overblastScopeCovers(cid, AUTO_REPLY_SWITCH_SCOPE)) return false;
  autoReply.value = { ...autoReply.value, busy: true, error: null };
  try {
    const jwt = await overblastSessionJwt();
    await writeAutoReplyOff(relayOrigin(), jwt, cid, id, off);
    if (openId.value === id) autoReply.value = { ...autoReply.value, conversationOff: off, busy: false };
    return true;
  } catch (err) {
    if (openId.value === id) autoReply.value = { ...autoReply.value, busy: false, error: sentence(err) };
    return false;
  }
}

// ── Starting a conversation (2026-09-23) ─────────────────────────────────────────────────────

/**
 * A NEW EMAIL THREAD, once the person said yes (`outgoing_message`, asked about through
 * `state/approvals.ts::askOnce`). A refusal is raised in the worker's words. `held` is a member's
 * mail the workspace parks for approval (`awaitingApproval` on the answer): it has NOT gone.
 */
export async function startCommsEmail(input: { to: string; toName?: string; subject: string; text: string }): Promise<{ threadId: string | null; held: boolean }> {
  const cid = activateWorkspaceId.value;
  if (!cid) throw new Error("No workspace is connected here.");
  let answer: unknown;
  try {
    const jwt = await overblastSessionJwt();
    answer = await startEmailThread(relayOrigin(), jwt, {
      computerId: cid,
      toAddr: input.to,
      ...(input.toName ? { toName: input.toName } : {}),
      subject: input.subject,
      body: input.text,
    });
  } catch (err) {
    throw new Error(sentence(err));
  }
  const o = (answer ?? {}) as Record<string, unknown>;
  // The list learns about the new thread on its next read; the agent may be asked about it at once.
  loadedAt = 0;
  return { threadId: typeof o.threadId === "string" ? o.threadId : null, held: o.awaitingApproval === true };
}

// ── Saying why ──────────────────────────────────────────────────────────────────────────────────

/**
 * The worker's own sentence when it wrote one, and a plain one when it did not.
 *
 * `OverblastApiError` carries the body's `error` verbatim, which is the sentence to show. Anything
 * else — a network that dropped, a body that was not JSON — has no sentence of its own worth
 * showing, so it gets one that says what is true and no more.
 */
function sentence(err: unknown): string {
  if (err instanceof OverblastApiError) return err.message;
  if (err instanceof Error && /not signed in/i.test(err.message)) return err.message;
  return t("That could not be read. Your workspace may be unreachable from here.");
}

// ── Test seam ───────────────────────────────────────────────────────────────────────────────────

/** The module as a browser that has never opened the mode. */
export function resetCommsInbox(): void {
  stopCommsPoll();
  rows.value = [];
  loading.value = false;
  failure.value = null;
  partial.value = false;
  channel.value = null;
  query.value = "";
  unreadOnly.value = false;
  openId.value = null;
  thread.value = [];
  threadLoading.value = false;
  threadFailure.value = null;
  sendFailure.value = null;
  sending.value = false;
  drafting.value = false;
  composer.value = "";
  journey.value = [];
  journeyShown.value = true;
  journeyLoading.value = false;
  threadFeedback.value = [];
  autoReply.value = { ...EMPTY_AUTO_REPLY };
  publicChannels = null;
  cursor = null;
  reading = false;
  loadedAt = 0;
}
