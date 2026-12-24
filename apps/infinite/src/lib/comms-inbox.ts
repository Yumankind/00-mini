/**
 * THE WORKSPACE'S COMMS INBOX — the pure half. No fetch, no Vue, no clock it did not ask for.
 *
 * ── THIS IS NOT `lib/inbox.ts`, AND THE NAMES ARE A TRAP WORTH WRITING DOWN ─────────────────────
 *
 * `lib/inbox.ts` is the OWNER'S OWN inbox: strangers who wrote to this agent through the embed on
 * the owner's websites, grouped by the visitor's device, drained from the registry worker, filed
 * into `escalations/`. It is the Mini's own product and it needs no account anywhere.
 *
 * This file is the CONNECTED WORKSPACE'S inbox: an Overblast workspace's real channels — the social
 * DMs its accounts receive, the email its address receives, the calls its number takes — read over
 * the account's own credential and shown in the Mini because the person is already here. Nothing
 * about it is the agent's; the agent is only offered as a way to draft a reply.
 *
 * Two inboxes, one word, no shared code. The file names are the only place they are told apart, so
 * neither may borrow the other's: `comms-` is this one, always.
 *
 * ── WHY THE ROWS ARE PARSED HERE AND NOT WHERE THEY LAND ───────────────────────────────────────
 *
 */
import { t } from "../i18n/i18n.js";
// The one table of addresses (`lib/comms-api.ts`). The web chat transcript's path is built there,
// with the route's own limits on it, so this file has one door picker and not a second spelling.
import { WEBCHAT_ID_PREFIX, webchatThreadPath } from "./comms-api.js";

// ── The channel ─────────────────────────────────────────────────────────────────────────────────

/**
 * The four buckets, spelled exactly as the worker spells them.
 *
 */
export type CommsChannel = "email" | "social" | "phone" | "webchat";

/** The chip row, in the order it is drawn. `null` is "All", which is a filter and not a channel. */
export const COMMS_FILTERS: readonly (CommsChannel | null)[] = [null, "email", "social", "phone", "webchat"];

/**
 * The channel a row belongs to, from its `platform` — the client's copy of `conversationKindOf`.
 *
 * A COPY, deliberately, and not a value trusted off the wire alone. The stored document carries
 * `channel` since the round that added it, and `enrichConversationRows` stamps it on two of the
 * three feeds — but the worker's own comment says a *"document hydrated before this change has no
 * `channel`"*, and the feed this screen reads most (`GET /conversations`) does not stamp it. A row
 * with no channel would land in no chip and open with no door, which is a row that has quietly
 * disappeared. So `channel` is preferred when it is there and derived when it is not, and the
 * derivation is the same three comparisons the worker makes.
 */
export function channelOf(platform: unknown, stated?: unknown): CommsChannel {
  if (stated === "email" || stated === "webchat" || stated === "phone" || stated === "social") return stated;
  const name = typeof platform === "string" ? platform.toLowerCase() : "";
  if (name === "email") return "email";
  if (name === "website") return "webchat";
  if (name === "phone") return "phone";
  return "social";
}

/**
 * What a channel is CALLED, in the person's words.
 *
 * Four literal `t()` calls and not a table, the rule `lib/workspace-comms.ts::commsLabel` states:
 * `scripts/i18n-keys.mjs` reads literals out of the source, so a key built from a channel name is a
 * key no translator is ever handed.
 */
export function channelLabel(channel: CommsChannel): string {
  if (channel === "email") return t("Email");
  if (channel === "phone") return t("Phone");
  if (channel === "webchat") return t("Web chat");
  return t("Social");
}

/** "All", for the first chip. Its own function so the chip row is one map over `COMMS_FILTERS`. */
export function allChannelsLabel(): string {
  return t("All");
}

// ── One row ─────────────────────────────────────────────────────────────────────────────────────

/** One conversation, as a list row reads it. Everything optional on the wire is nullable here. */
export interface CommsRow {
  /** The conversation id every door below is addressed by. A row without one is not a row. */
  id: string;
  channel: CommsChannel;
  /** The platform as the worker spells it (`instagram`, `whatsapp`, `email`, …), or null. */
  platform: string | null;
  /** Who it is with, best effort: a name, else a handle, else an address, else a number. */
  name: string;
  /** The second line's identity, when it is not already the name. */
  handle: string | null;
  /** Email only: the thread's subject. */
  subject: string | null;
  /** Email only: the thread the row's last message belongs to, which is what the reply door takes. */
  threadId: string | null;
  /** The last thing said, flattened by the worker to about 180 characters. */
  preview: string;
  /** Epoch ms, or null when the row carried no usable clock. Null sorts last. */
  at: number | null;
  /** Always a number. `enrichConversationRows` promises it on two feeds; this promises it on all. */
  unread: number;
}

function text(value: unknown): string {
  return typeof value === "string" ? value.trim() : "";
}

/** Epoch ms from whatever the wire spelled the time as: an ISO string, or already a number. */
export function timeOf(value: unknown): number | null {
  if (typeof value === "number" && Number.isFinite(value)) return value;
  if (typeof value !== "string" || !value) return null;
  const parsed = Date.parse(value);
  return Number.isFinite(parsed) ? parsed : null;
}

/**
 * One wire element, read into a row — or null when there is nothing to draw.
 *
 * THE ONLY REASON TO DROP A ROW IS A MISSING ID. Everything else has a fallback: no name reads as
 * the channel's own word, no preview reads as an empty line, no clock sorts last. An id is
 * different, because it is not a thing the screen shows — it is the address of the thread, the read
 * receipt and the reply, and a row that cannot be opened is a row that only wastes a press.
 *
 * `contactName` before `username` before `email` before `phoneNumber` is the order the console's own
 * list uses, and it is the order of how much a person asked to be called that: a name they gave
 * beats a handle they were assigned beats an address they wrote from.
 */
export function readCommsRow(raw: unknown): CommsRow | null {
  if (!raw || typeof raw !== "object") return null;
  const row = raw as Record<string, unknown>;
  const id = text(row.id) || text(row.conversationId);
  if (!id) return null;
  const channel = channelOf(row.platform, row.channel);
  const contact = text(row.contactName);
  const username = text(row.username);
  const email = text(row.email) || text(row.fromEmail);
  const phone = text(row.phoneNumber);
  const name = contact || username || email || phone || channelLabel(channel);
  const handle = [username, email, phone].find((value) => value && value !== name) ?? null;
  const unread = typeof row.unreadCount === "number" && Number.isFinite(row.unreadCount) ? Math.max(0, Math.round(row.unreadCount)) : 0;
  return {
    id,
    channel,
    platform: text(row.platform) || null,
    name,
    handle,
    subject: text(row.subject) || null,
    threadId: text(row.threadId) || null,
    preview: text(row.lastMessage) || text(row.lastMessageText) || text(row.lastSnippet),
    at: timeOf(row.lastMessageAt) ?? timeOf(row.lastSeenAt) ?? timeOf(row.updatedAt),
    unread,
  };
}

/**
 * The whole answer, read into rows, newest first.
 *
 * SORTED HERE RATHER THAN TRUSTED. `GET /conversations` promises newest first and `/unread` openly
 * does not — the worker's own comment calls its order *"Firestore's fewest-unread-first and not the
 * recency the rows are then PRESENTED in"* — and this screen merges the two feeds into one list. A
 * list whose order depends on which read last answered is a list that reshuffles under a cursor.
 */
export function readCommsRows(body: unknown): CommsRow[] {
  const o = (body ?? {}) as Record<string, unknown>;
  const raw = Array.isArray(o.conversations) ? o.conversations : Array.isArray(body) ? body : [];
  const rows: CommsRow[] = [];
  for (const element of raw) {
    const row = readCommsRow(element);
    if (row) rows.push(row);
  }
  return sortCommsRows(rows);
}

/** Newest first, with "no clock at all" sorting last rather than first. */
export function sortCommsRows(rows: CommsRow[]): CommsRow[] {
  return [...rows].sort((a, b) => (b.at ?? -Infinity) - (a.at ?? -Infinity));
}

/**
 * What `/changed?since=` handed back, folded into what was already on screen.
 *
 * BY ID, AND THE INCOMING COPY WINS. A changed row is the same conversation with a new last message
 * and a new count, so replacing it is the whole point; keeping the older copy because it was there
 * first is how a poll produces a list that never changes. A conversation this browser has never
 * seen is appended, because `/changed` is also how the first message from a new correspondent
 * arrives.
 */
export function mergeCommsRows(existing: CommsRow[], incoming: CommsRow[]): CommsRow[] {
  if (!incoming.length) return existing;
  const byId = new Map(existing.map((row) => [row.id, row]));
  for (const row of incoming) byId.set(row.id, row);
  return sortCommsRows([...byId.values()]);
}

/**
 * The watermark for the next `/changed?since=`: the newest thing this browser has seen, as an ISO
 * string, or null when it has seen nothing with a clock on it.
 *
 * NULL IS A REAL ANSWER and the caller must not invent one. The route refuses a missing `since` by
 * name rather than defaulting it, and its comment says why: *"Every candidate default is a lie a
 * client would act on"*. A browser with no watermark has no catch-up question to ask — it wants the
 * whole list, which is the read it has just made.
 */
export function cursorFor(rows: CommsRow[]): string | null {
  let newest = 0;
  for (const row of rows) if (row.at && row.at > newest) newest = row.at;
  return newest ? new Date(newest).toISOString() : null;
}

// ── The badge ───────────────────────────────────────────────────────────────────────────────────

/**
 * The words on a row's badge: the channel, and the platform when the channel does not already say
 * it.
 *
 * "Social · instagram" carries a fact; "Email · email" and "Phone · phone" carry the same word
 * twice, because those two platforms ARE their channel on the wire. So the platform is shown only
 * when it adds something, which in practice means social and the occasional webchat site.
 */
export function rowBadge(row: CommsRow): string {
  const label = channelLabel(row.channel);
  if (!row.platform) return label;
  const platform = row.platform.toLowerCase();
  if (platform === "email" || platform === "phone" || platform === "website") return label;
  return `${label} · ${row.platform}`;
}

// ── Filtering and searching ─────────────────────────────────────────────────────────────────────

/** What the three controls above the list are set to. All three are client-side over loaded rows. */
export interface CommsFilters {
  /** The chip. Null is "All". */
  channel: CommsChannel | null;
  /** The search box, as typed. Folded and trimmed here rather than by the caller. */
  query: string;
  unreadOnly: boolean;
}

/**
 * Does this row match what was typed? Name, handle, subject and preview, case-insensitively.
 *
 */
export function matchesQuery(row: CommsRow, query: string): boolean {
  const words = query.toLowerCase().split(/\s+/).filter(Boolean);
  if (!words.length) return true;
  const haystack = [row.name, row.handle, row.subject, row.preview, row.platform]
    .filter((value): value is string => typeof value === "string" && value.length > 0)
    .join(" ")
    .toLowerCase();
  return words.every((word) => haystack.includes(word));
}

/** The three controls, applied in the order that costs least: the chip, the toggle, then the text. */
export function filterCommsRows(rows: CommsRow[], filters: CommsFilters): CommsRow[] {
  const query = filters.query.trim();
  return rows.filter((row) => {
    if (filters.channel && row.channel !== filters.channel) return false;
    if (filters.unreadOnly && row.unread <= 0) return false;
    return matchesQuery(row, query);
  });
}

/** How many of the loaded rows have something unread. The number beside the toggle. */
export function unreadTotal(rows: CommsRow[]): number {
  return rows.reduce((sum, row) => sum + (row.unread > 0 ? 1 : 0), 0);
}

// ── The doors ───────────────────────────────────────────────────────────────────────────────────

/**
 * WHICH WORKER PATH OPENS THIS ROW'S MESSAGES, and which one sends a reply into it.
 *
 *   social, webchat   GET  /v1/w/conversations/:id/messages?computerId=   the computer-scoped proxy,
 *                     POST /v1/w/dm/:id?computerId=                       which resolves the
 *                                                                         workspace from the query
 *                                                                         for exactly this caller
 *                                                                         (`resolveWorkspaceProfileSet`)
 *   webchat (read)    GET  /v1/w/webchat/conversations/:id/messages?computerId=
 *                                                                         the workspace's OWN
 *                                                                         transcript, newest first
 *                                                                         (`lib/comms-api.ts`)
 *   email             GET  /v1/email/threads/:threadId/messages?computerId=
 *                     POST /v1/email/threads/:threadId/reply
 *   phone             GET  /v1/calls/conversations/:id                    read only, with transcript
 *
 * WEB CHAT READS AND REPLIES THROUGH DIFFERENT DOORS, and that is not an oversight. The conversation
 * happened on the workspace's own website, so there is no provider holding it and the social proxy
 * has nothing to forward: the transcript is the worker's. The REPLY still goes out through the DM
 * door, which is the road the visitor's widget is served from, so the composer is untouched.
 *
 * NOT `/v1/conversations/:id/messages` and NOT `POST /v1/conversations/:id/messages`, which are the
 * obvious spellings and are the two that refuse us. They are written down here as the trap they are,
 * because the next person to read the route list will reach for them first.
 *
 * EMAIL IS ADDRESSED BY THREAD AND NOT BY CONVERSATION. An email conversation is keyed per SENDER,
 * so everything one person ever wrote is one row with many subjects under it; the per-thread truth
 * arrives on the row as `threadId` (the worker joins it on at hydration). A row with no `threadId`
 * therefore has no door at all, which is a real state and is said rather than guessed at.
 */
export type CommsDoor =
  | { kind: "social"; path: string }
  | { kind: "webchat"; path: string }
  | { kind: "email"; path: string }
  | { kind: "phone"; path: string }
  | { kind: "none"; why: string };

/** Where this row's messages are read from. */
export function threadDoor(row: CommsRow, cid: string): CommsDoor {
  const query = `?computerId=${encodeURIComponent(cid)}`;
  if (row.channel === "email") {
    if (!row.threadId) return { kind: "none", why: t("This email has no thread to open yet.") };
    return { kind: "email", path: `/v1/email/threads/${encodeURIComponent(row.threadId)}/messages${query}` };
  }
  if (row.channel === "phone") {
    return { kind: "phone", path: `/v1/calls/conversations/${encodeURIComponent(row.id)}` };
  }
  // ONLY A `webchat_…` ID GOES THROUGH THE TRANSCRIPT DOOR. The route answers `400 not_webchat` to
  // anything else, and the channel is DERIVED (`channelOf` calls the `website` platform webchat), so
  // a row whose id was minted by something else keeps the door it has always had rather than earning
  // a refusal. That is a real state: a workspace hydrated before the prefix existed has such rows.
  if (row.channel === "webchat" && row.id.startsWith(WEBCHAT_ID_PREFIX)) {
    return { kind: "webchat", path: webchatThreadPath(cid, row.id) };
  }
  return { kind: "social", path: `/v1/w/conversations/${encodeURIComponent(row.id)}/messages${query}` };
}

/**
 * Where a reply goes, or why there is nowhere for one to go.
 *
 * PHONE IS THE HONEST "no". A call is not a thread somebody types into, and a composer that looked
 * like one would be a box a person writes an answer in and presses Send on, to nothing. The console
 * is where a number is dialled, and the panel says so and links there.
 */
export function replyDoor(row: CommsRow, cid: string): CommsDoor {
  const query = `?computerId=${encodeURIComponent(cid)}`;
  if (row.channel === "phone") return { kind: "none", why: t("Calls cannot be answered here.") };
  if (row.channel === "email") {
    if (!row.threadId) return { kind: "none", why: t("This email has no thread to reply in yet.") };
    return { kind: "email", path: `/v1/email/threads/${encodeURIComponent(row.threadId)}/reply` };
  }
  return { kind: "social", path: `/v1/w/dm/${encodeURIComponent(row.id)}${query}` };
}

/** The read receipt. One path for every channel: the unified store is what holds the count. */
export function readReceiptPath(row: CommsRow, cid: string): string {
  return `/v1/conversations/${encodeURIComponent(row.id)}/read?computerId=${encodeURIComponent(cid)}`;
}

/** The body each reply door takes. Two shapes, because two routes were written by different hands. */
export function replyBody(door: CommsDoor, text_: string): Record<string, unknown> {
  return door.kind === "email" ? { body: text_ } : { message: text_ };
}

// ── The thread ──────────────────────────────────────────────────────────────────────────────────

/** One message in an open thread. `who` is whose side of the conversation it is, never a name. */
export interface CommsMessage {
  id: string;
  who: "them" | "us";
  text: string;
  at: number | null;
  /** The sender as the wire named them, when it named them. Drawn beside the side, never instead. */
  from: string | null;
}

/**
 * WHOSE MESSAGE IS THIS? Four spellings, because three routes and two providers disagree.
 *
 * `direction: 'out'` is the email store's, `isOutgoing`/`fromMe` are the provider's on social, and
 * `role: 'assistant'` is what a webchat transcript carries. None of them is present on all of them,
 * so every one is read and the default is `them` — an inbound message shown as outbound reads as
 * the workspace talking to itself, which is confusing; an outbound one shown as inbound reads as a
 * message that needs answering, which is merely wrong. The safer error is the one that does not
 * invent an obligation, so the default is the side that has already been dealt with. In practice
 * every route sends one of the four.
 */
function sideOf(row: Record<string, unknown>): "them" | "us" {
  if (row.direction === "out" || row.isOutgoing === true || row.fromMe === true) return "us";
  if (row.role === "assistant" || row.role === "agent" || row.sender === "agent") return "us";
  return "them";
}

/**
 * A channel's messages answer, read into a thread, OLDEST FIRST.
 *
 * The three routes nest their list under three different keys and this reads all of them, plus a
 * bare array, because the shape a provider forwards through `/v1/w/*` is the provider's own and this
 * side does not get to insist on it.
 *
 * PHONE IS THE ODD ONE and is handled here rather than by a second function: its answer is
 * `{conversation, calls}` where each call carries a TRANSCRIPT, so one "message" is one call and its
 * text is that transcript. Rendering a call as a row with a time and a body is the honest shape —
 * it is what happened, in order, which is what a thread is.
 *
 * WEB CHAT ARRIVES NEWEST FIRST and is turned round here. `oldestFirst` below sorts by the clock and
 * would fix it anyway for rows that carry one, but a transcript whose rows have no timestamp keeps
 * the order it arrived in, and for this one route that order is backwards. Reversing the raw list
 * before the parse is what makes the fallback right as well as the sort.
 */
export function readThreadMessages(channel: CommsChannel, body: unknown): CommsMessage[] {
  const o = (body ?? {}) as Record<string, unknown>;
  if (channel === "phone") return readCalls(o);
  const found = [o.messages, o.data, o.items, body].find((value) => Array.isArray(value)) as unknown[] | undefined;
  const raw = channel === "webchat" && found ? [...found].reverse() : found;
  const out: CommsMessage[] = [];
  for (const element of raw ?? []) {
    if (!element || typeof element !== "object") continue;
    const row = element as Record<string, unknown>;
    const text_ = text(row.text) || text(row.body) || text(row.message) || text(row.content) || text(row.snippet);
    const id = text(row.id) || text(row.messageId) || `${out.length}`;
    if (!text_) continue;
    out.push({
      id,
      who: sideOf(row),
      text: text_,
      at: timeOf(row.createdAt) ?? timeOf(row.timestamp) ?? timeOf(row.sentAt) ?? timeOf(row.at),
      from: text(row.from) || text(row.fromEmail) || text(row.senderName) || null,
    });
  }
  return oldestFirst(out);
}

/** `GET /v1/calls/conversations/:id` — one row per call, its transcript as the body. */
function readCalls(body: Record<string, unknown>): CommsMessage[] {
  const calls = Array.isArray(body.calls) ? body.calls : [];
  const out: CommsMessage[] = [];
  for (const element of calls) {
    if (!element || typeof element !== "object") continue;
    const row = element as Record<string, unknown>;
    const transcript = text(row.transcript) || text(row.summary) || text(row.status);
    out.push({
      id: text(row.id) || `${out.length}`,
      // A call has two ends and no side: it is shown as the correspondent's, because the row exists
      // because they were on the phone. `direction` is read anyway for an outbound one.
      who: row.direction === "outbound" ? "us" : "them",
      text: transcript,
      at: timeOf(row.queued_at) ?? timeOf(row.queuedAt) ?? timeOf(row.created_at) ?? timeOf(row.createdAt),
      from: text(row.to_number) || text(row.from_number) || null,
    });
  }
  return oldestFirst(out);
}

/**
 * Oldest first, which is what a thread reads as — and the one order none of the three routes agrees
 * on (the calls list is newest first by SQL, the email one is oldest first, the provider's is its
 * own). Rows with no clock keep the order they arrived in, behind the ones that have one.
 */
function oldestFirst(rows: CommsMessage[]): CommsMessage[] {
  return [...rows].sort((a, b) => (a.at ?? Infinity) - (b.at ?? Infinity));
}

// ── Asking the agent for a draft ────────────────────────────────────────────────────────────────

/**
 * The person's own sentence for a draft. NOT KEYED, like every other piece of model-facing text
 * (`lib/inbox.ts::DRAFT_PROMPT` states the rule): the model is not a reader whose language this app
 * chooses, and a prompt that moved with the interface language would change what comes back.
 */
export const COMMS_DRAFT_PROMPT = "Draft a reply to this conversation.";

/** How many messages of the thread the draft carries. A small local brain has a small context. */
export const COMMS_DRAFT_MESSAGES = 12;

/**
 * WHAT THE AGENT IS TOLD IN ORDER TO DRAFT ONE REPLY, as RUN CONTEXT and never as the person's
 * words — the rule the handoff states and `draftRunContext` keeps: a prompt carrying a stranger's
 * address would put it in the title of a thread nobody asked for.
 *
 * The channel is named because it changes the answer: an email may be a paragraph with a greeting,
 * an Instagram DM may not, and a model told only "reply to this" writes the same shape for both.
 * The last N messages and nothing older, oldest first, so the thing being answered is last.
 *
 * AND THE DOOR DOES NOT MOVE. The draft lands in an editable field. Nothing here sends anything,
 * and the last line says so to the model as well as to the reader of this file.
 */
export function commsDraftContext(row: CommsRow, messages: CommsMessage[]): string {
  const lines: string[] = [
    "You are drafting a reply on behalf of the owner of this workspace, to somebody who wrote to them.",
    `The channel: ${channelName(row.channel)}${row.platform ? ` (${row.platform})` : ""}`,
    `Who wrote: ${row.name}${row.handle ? ` (${row.handle})` : ""}`,
  ];
  if (row.subject) lines.push(`The subject: ${row.subject}`);
  const recent = messages.slice(-COMMS_DRAFT_MESSAGES);
  if (recent.length) {
    lines.push("", "The conversation so far, oldest last message last:");
    for (const message of recent) {
      lines.push(`${message.who === "us" ? "The workspace" : "Them"}: ${message.text}`);
    }
  } else if (row.preview) {
    lines.push("", `The last thing they said: ${row.preview}`);
  }
  lines.push(
    "",
    "Answer in the language they wrote in; be brief; do not promise what you cannot know.",
    "Write only the reply itself — no greeting about being an assistant, no explanation of what you are doing.",
    "The owner reads your draft in an editable field and presses Send. You never send anything.",
  );
  return lines.join("\n");
}

/** The channel, in English, for the model. Never `channelLabel`, which is the reader's language. */
function channelName(channel: CommsChannel): string {
  if (channel === "email") return "email";
  if (channel === "phone") return "a phone call";
  if (channel === "webchat") return "a web chat on the workspace's website";
  return "a social media direct message";
}
