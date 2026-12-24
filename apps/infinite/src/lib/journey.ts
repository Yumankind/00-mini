/**
 * ONE LIST, THREE SOURCES — the consolidated timeline, and the rules that decide its order.
 *
 * ── WHY A MERGE AND NOT THREE SECTIONS ─────────────────────────────────────────────────────────
 *
 * The three sources answer one question between them and none of them answers it alone: the journey
 * says the visitor read `/pricing` for four minutes, the chat says they asked whether there is a
 * monthly plan, and the inbox says they then asked for a person. Shown as three lists the owner has to
 * do the join in their head with three clocks; shown as one list ordered by time it reads as what it
 * is, which is a story with a question at the end of it.
 *
 * ── THE SOURCES, AND WHAT EACH CONTRIBUTES ─────────────────────────────────────────────────────
 *
 *  1. **The session's events** (`GET …/sessions/:sid`) — pages, clicks, scrolls, resizes, errors and
 *     the tab going away and coming back. Every one carries its own `t`.
 *  2. **The session's `chat` events** — the same stream, split out here because they are drawn in the
 *     THREAD's own two looks (`TranscriptRows.vue`) rather than as journey lines. Same clock.
 *  3. **The inbox items** this app holds for the device, and their replies. `createdAt` and `repliedAt`
 *     are two different moments and get two different rows: a reply sent an hour later belongs where it
 *     happened, which is the only reason a consolidated timeline is worth building.
 *
 * ── AND THE FOURTH, WHICH IS A FALLBACK AND NOT A SOURCE ───────────────────────────────────────
 *
 * `Conversation.transcript` is the panel's own rendering of the chat, and it carries NO timestamps —
 * it is one blob the embed sent alongside an item. Where the session has `chat` events it is the same
 * conversation said twice, so it is DROPPED; where there are none (telemetry off, the module dark, a
 * session the worker has already let go) it is the whole chat there is, and it is anchored at the first
 * item's own time. That single rule is what makes this component degrade to exactly what the website
 * thread showed before this round, with no second component and no branch in the view.
 *
 * ── TIES ───────────────────────────────────────────────────────────────────────────────────────
 *
 * Three sources with second-resolution stamps collide constantly — a visitor's message and the page
 * they were on are written in the same second — so the order inside one instant is FIXED rather than
 * whatever `sort` does with it: what the person was doing first, then what was said, then what was sent
 * to the owner, then the answer. Within one rank the input order is kept (the sort is stable in every
 * runtime this ships to, and the comparator never returns 0 for different ranks anyway).
 */
import { itemAnswered, transcriptRows, elementOf, type Conversation, type HandledMarks, type InboxElement, type TranscriptRow } from "./inbox.js";
import type { InboxItem, SessionEvent } from "../registry/client.js";

/** What the visitor was doing: one event of the journey, drawn as its own quiet row. */
export interface JourneyRow {
  kind: "journey";
  id: string;
  at: string;
  event: SessionEvent;
}

/** One line of the conversation, in the thread's own two looks. */
export interface ChatRow {
  kind: "chat";
  id: string;
  at: string;
  who: "visitor" | "agent";
  text: string;
}

/** The panel's own transcript, whole — the no-telemetry shape (module header). */
export interface TranscriptBlockRow {
  kind: "transcript";
  id: string;
  at: string;
  rows: TranscriptRow[];
  element: InboxElement | null;
}

/** Something that reached the owner: a message, a lead, a task, a piece of feedback. */
export interface ItemRow {
  kind: "item";
  id: string;
  at: string;
  item: InboxItem;
  /** Nobody has answered it — the "needs a person" marker hangs on this. */
  open: boolean;
}

/** The owner's answer, at the moment it was sent rather than under the thing it answers. */
export interface ReplyRow {
  kind: "reply";
  id: string;
  at: string;
  item: InboxItem;
  text: string;
}

export type TimelineRow = JourneyRow | ChatRow | TranscriptBlockRow | ItemRow | ReplyRow;

/**
 * The order inside one instant. Lower goes first.
 *
 * A page view and the message typed on it share a second; so do a lead and the reply a test sends back
 * immediately. Without this the list would shuffle between paints, because the only thing separating
 * the rows would be the order two `Array.prototype.push` calls happened to run in.
 */
const RANK: Record<TimelineRow["kind"], number> = { journey: 0, transcript: 1, chat: 2, item: 3, reply: 4 };

export interface TimelineInput {
  /** One session's events, already fetched. Empty or absent is the degrade path. */
  events?: SessionEvent[];
  /** Which session they came from, so a row can say so and a key can be unique across sessions. */
  sessionId?: string | null;
  /** What this app holds for the device: the items, their replies and the panel's transcript. */
  conversation?: Conversation | null;
  handled?: HandledMarks;
}

/**
 * The whole timeline, oldest first — which is the direction a thread reads and the direction the
 * composer at the bottom is answering into.
 */
export function mergeTimeline(input: TimelineInput): TimelineRow[] {
  const events = input.events ?? [];
  const sessionId = input.sessionId ?? "s";
  const conversation = input.conversation ?? null;
  const handled = input.handled ?? {};

  const rows: TimelineRow[] = [];
  let chatEvents = 0;

  events.forEach((event, index) => {
    if (!event || typeof event.t !== "string") return;
    if (event.k === "chat") {
      const text = (event.text ?? "").trim();
      if (!text) return;
      chatEvents += 1;
      rows.push({
        kind: "chat",
        id: `${sessionId}:c${index}`,
        at: event.t,
        who: event.who === "agent" ? "agent" : "visitor",
        text,
      });
      return;
    }
    rows.push({ kind: "journey", id: `${sessionId}:j${index}`, at: event.t, event });
  });

  if (conversation) {
    // THE TRANSCRIPT ONLY WHERE THERE IS NO CHAT IN THE JOURNEY (module header): the same words twice,
    // once as a blob and once as rows, is the failure this rule exists to prevent.
    if (!chatEvents) {
      const block = transcriptRows(conversation.transcript);
      const first = conversation.items[0];
      if (block.length && first) {
        rows.push({
          kind: "transcript",
          id: `${conversation.deviceId}:transcript`,
          at: first.createdAt,
          rows: block,
          element: elementOf(first),
        });
      }
    }
    for (const item of conversation.items) {
      rows.push({
        kind: "item",
        id: `${item.mid}:item`,
        at: item.createdAt,
        item,
        open: !itemAnswered(item, handled),
      });
      if (item.reply && item.repliedAt) {
        rows.push({ kind: "reply", id: `${item.mid}:reply`, at: item.repliedAt, item, text: item.reply });
      }
    }
  }

  return rows.sort((a, b) => (a.at < b.at ? -1 : a.at > b.at ? 1 : RANK[a.kind] - RANK[b.kind]));
}

// ── What an error says, once the tokens are out of it ───────────────────────────────────────────

const SCRUB_MAX = 300;

/**
 * AN ERROR MESSAGE, SCRUBBED — because it came off somebody else's page and it is about to be shown,
 * copied and given to a model.
 *
 * A browser's `onerror` message is written by whatever threw, which on a real website means a URL with
 * a session token in its query, an email address in a validation message, or a bearer token a library
 * put in its own text. None of that is the owner's to read, none of it helps anybody fix the bug, and
 * a model asked about the error would be handed it as context. So:
 *
 *  · whitespace collapses (a stack trace pasted into a message is a message with newlines in it);
 *  · a URL keeps its origin and path and loses its query and fragment — `?token=…` is the whole point;
 *  · an email address becomes `…@…`, because the DOMAIN is sometimes the clue and the local part never is;
 *  · a run of 24+ hex or base64url characters becomes `…`, which is every token anybody has ever leaked;
 *  · and the whole thing is cut at 300 characters, on a word boundary where there is one.
 *
 * It is deliberately not clever: an over-eager scrubber that ate the message would leave an owner with
 * "…" where their bug was. Anything it does not recognise it leaves exactly as it stands.
 */
export function scrubErrorMessage(message: string | null | undefined): string {
  if (!message) return "";
  let text = String(message).replace(/\s+/g, " ").trim();
  text = text.replace(/([a-z][a-z0-9+.-]*:\/\/[^\s]*?)[?#][^\s]*/gi, "$1");
  text = text.replace(/[^\s@]+@[^\s@]+\.[^\s@]+/g, "…@…");
  text = text.replace(/[A-Za-z0-9_-]{24,}/g, "…");
  if (text.length <= SCRUB_MAX) return text;
  const cut = text.slice(0, SCRUB_MAX);
  const space = cut.lastIndexOf(" ");
  return `${(space > SCRUB_MAX / 2 ? cut.slice(0, space) : cut).trimEnd()}…`;
}

// ── The journey, as the agent is told it ────────────────────────────────────────────────────────

/**
 * One event as one English line, for a RUN CONTEXT.
 *
 * NOT KEYED, and it must not be: this is model-facing text, exactly like `taskRunContext` and
 * `draftRunContext` (the Languages section says why translating a model's own context makes it worse).
 * The lines a PERSON reads are built in `VisitorTimeline.vue` with `t()` at the call site, one literal
 * key per event kind, which is the only place `scripts/i18n-keys.mjs` can see them.
 */
export function journeyLine(event: SessionEvent): string {
  switch (event.k) {
    case "page":
      return `opened ${event.path ?? "a page"}`;
    case "click":
      return `clicked ${[event.role, event.text].filter(Boolean).join(" ") || event.sel || "something"}`;
    case "scroll":
      return `scrolled ${Math.round(event.depth ?? 0)}% down`;
    case "resize":
      return `window ${event.w ?? "?"}×${event.h ?? "?"}`;
    case "error":
      return `an error: ${scrubErrorMessage(event.msg)}${event.src ? ` (${event.src}${event.line ? `:${event.line}` : ""})` : ""}`;
    case "warn":
      return `a warning: ${scrubErrorMessage(event.msg)}`;
    case "hidden":
      return "left the tab";
    case "visible":
      return "came back to the tab";
    default:
      return "";
  }
}

/** The journey as lines, oldest first, chat included as who said what. Capped so a context stays small. */
export function journeyLines(events: SessionEvent[], limit = 60): string[] {
  const lines: string[] = [];
  for (const event of events) {
    const text =
      event.k === "chat"
        ? `${event.who === "agent" ? "Site agent" : "Visitor"}: ${(event.text ?? "").trim()}`
        : journeyLine(event);
    if (text.trim()) lines.push(`${event.t} ${text}`);
  }
  return lines.length > limit ? lines.slice(lines.length - limit) : lines;
}

/** What the agent is asked about, when somebody presses "Ask the agent" on an error. */
export interface ErrorAsk {
  message: string;
  source?: string | null;
  line?: number | null;
  path?: string | null;
  count?: number | null;
  firstAt?: string | null;
  lastAt?: string | null;
}

/**
 * THE PERSON'S MESSAGE for an error thread — the scrubbed message, alone.
 *
 * The same rule "Do it" takes with a task (`startTaskThread`): the person's message is the thing
 * itself, verbatim and alone, so the thread is TITLED after the error and no paragraph of ours ends up
 * inside somebody's own bubble. Everything else travels as run context below.
 */
export function errorPrompt(error: ErrorAsk): string {
  return scrubErrorMessage(error.message) || "An error on the website";
}

/**
 * WHAT THE AGENT IS TOLD ABOUT AN ERROR ON THE OWNER'S WEBSITE.
 *
 * NOT KEYED (see `journeyLine`). Four facts and one instruction, in the shape the two run contexts this
 * app already builds have: what broke, where, how often, what the visitor was doing when it happened,
 * and — the paragraph that changes what comes back — that the agent cannot see the site's source from
 * here and should say what it would look at rather than inventing a fix for code it has not read.
 *
 * THE DOOR DOES NOT MOVE. This opens an ordinary thread on the owner's own agent; nothing is sent
 * anywhere and no visitor is answered by it.
 */
export function errorRunContext(error: ErrorAsk, journey: string[] = [], site: string | null = null): string {
  const lines: string[] = [
    "You are helping the owner of a website understand an error their visitors are hitting.",
  ];
  if (site) lines.push(`The website: ${site}`);
  if (error.path) lines.push(`The page: ${error.path}`);
  if (error.source) lines.push(`Reported from: ${error.source}${error.line ? ` line ${error.line}` : ""}`);
  if (error.count && error.count > 1) lines.push(`It has happened ${error.count} times.`);
  if (error.firstAt) lines.push(`First seen: ${error.firstAt}${error.lastAt ? `, last seen: ${error.lastAt}` : ""}`);
  lines.push("", "The message, with anything token-shaped removed before it reached you:", scrubErrorMessage(error.message));
  if (journey.length) {
    lines.push("", "What the visitor was doing, oldest first:", ...journey);
  }
  lines.push(
    "",
    "You cannot see this website's source from here, and the owner may not have it in this workspace.",
    "Say what the message most likely means and what you would look at first; ask for the file rather than inventing its contents.",
  );
  return lines.join("\n");
}
