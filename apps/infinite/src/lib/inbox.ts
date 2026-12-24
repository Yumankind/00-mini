/**
 * CONVERSATIONS, NOT MESSAGES — the pure half of the owner's inbox.
 *
 * ── THE GROUPING KEY IS `deviceId`, AND IT IS THE ONLY ONE THERE IS ────────────────────────────
 *
 * A visitor's device registers a P-256 key once per site and every item it ever sends carries
 * the resulting `deviceId`; the visitor's own poll is `devices/me/messages`, which reads the device
 * off the SIGNATURE. So the device IS the conversation, on both sides of the wire, and grouping by
 * anything else (the contact's email, the page) would split one person's thread the moment they gave
 * their address halfway through it or walked to a second page.
 *
 * ── THE CONTACT IS AN OBJECT, AND WAS A STRING ─────────────────────────────────────────────────
 *
 * The first worker round sent `contact: string | null` — whatever the visitor typed, in one field.
 * The round that carries conversations sends `{ name?, email?, phone? }`. Both are read here
 * (`contactOf`), because an agent that has been running against the old worker has old items in its
 * own `escalations/` folder and a reader that only knew the new shape would show them as blank.
 */
import type { InboxItem } from "../registry/client.js";

/** What a visitor gave, in the shape the conversations round of the worker sends. */
export interface InboxContact {
  name?: string;
  email?: string;
  phone?: string;
}

/** One visitor's whole conversation with one site's agent. */
export interface Conversation {
  /** The visitor's device — the group key, and the `threadId` of every escalation filed from it. */
  deviceId: string;
  /** Oldest first, the way the wire sends them and the way a thread reads. */
  items: InboxItem[];
  /** The last item. Its `transcript`, `origin` and `page` are the freshest the worker has. */
  newest: InboxItem;
  /** `lead` beats `task` beats `message`: the strongest thing this person ever sent. */
  kind: InboxItem["kind"];
  /** The first thing they said, on one line. */
  title: string;
  /** Merged over the whole conversation — a name given in the third message belongs to the first. */
  contact: InboxContact | null;
  /** The website, as a host. Null when no item carried one (every item of an older worker). */
  origin: string | null;
  /** The page they were on when they last wrote. */
  page: string | null;
  /** The panel's own transcript, as the newest item carried it. */
  transcript: string | null;
  /** The newest item's `createdAt` — what the list is sorted on and what the unread rule compares. */
  updatedAt: string;
  /** True while any item is still unanswered. One reply per item is the worker's rule. */
  open: boolean;
}

const KIND_RANK: Record<InboxItem["kind"], number> = { lead: 3, task: 2, message: 1 };

/** The chips over the list. `all` is not a `kind` the wire knows; the other three are. */
export type InboxFilter = "all" | "lead" | "task" | "message";

// ── The contact ─────────────────────────────────────────────────────────────────────────────────

/** Trimmed, or undefined — an empty string in a contact is a field the visitor left alone. */
function some(value: unknown): string | undefined {
  return typeof value === "string" && value.trim() ? value.trim() : undefined;
}

/**
 * One item's contact, whichever shape it arrived in.
 *
 * A STRING BECOMES A NAME, not an email: the old field was free text ("Ada, 555-0100") and guessing
 * which half is which from a comma is how a phone number ends up in a mailto. It is shown as written.
 */
export function contactOf(item: Pick<InboxItem, "contact">): InboxContact | null {
  const raw = item.contact as InboxContact | string | null | undefined;
  if (!raw) return null;
  if (typeof raw === "string") {
    const name = some(raw);
    return name ? { name } : null;
  }
  const contact: InboxContact = {
    ...(some(raw.name) ? { name: some(raw.name)! } : {}),
    ...(some(raw.email) ? { email: some(raw.email)! } : {}),
    ...(some(raw.phone) ? { phone: some(raw.phone)! } : {}),
  };
  return Object.keys(contact).length ? contact : null;
}

/**
 * Everything the visitor ever gave, on one line: `Ada Lovelace · ada@example.com · +44 7700 900000`.
 *
 * The separator is the app's own middle dot, as in every other secondary line, and the empty answer
 * is the empty string rather than a placeholder — a conversation with no contact shows no line at
 * all, which is honest, where "no contact" is a label pretending to be information.
 */
export function contactLine(contact: InboxContact | null): string {
  if (!contact) return "";
  return [contact.name, contact.email, contact.phone].filter(Boolean).join(" · ");
}

/** What "Copy contact" puts on the clipboard: one field per line, so it pastes into anything. */
export function contactBlock(contact: InboxContact | null): string {
  if (!contact) return "";
  return [contact.name, contact.email, contact.phone].filter(Boolean).join("\n");
}

/** A lead is only a lead if it can be answered: an email or a phone, a name alone is not one. */
export function hasReachableContact(contact: InboxContact | null): boolean {
  return Boolean(contact?.email || contact?.phone);
}

// ── The website ─────────────────────────────────────────────────────────────────────────────────

/**
 * `https://shop.example:8443` → `shop.example:8443`. A string the worker stored that is not a URL is
 * shown as it stands: it came from an `Origin` header, and inventing a host for it would name the
 * wrong website.
 */
export function hostOf(origin: string | null | undefined): string | null {
  if (!origin) return null;
  try {
    return new URL(origin).host || origin;
  } catch {
    return origin;
  }
}

// ── The title ───────────────────────────────────────────────────────────────────────────────────

const TITLE_MAX = 72;

/**
 * A name for the conversation: the first thing the visitor said, on one line.
 *
 * NOT A SUMMARY. Asking a model to name a conversation would mean running one per row, in the
 * owner's browser, over a stranger's words — and the first sentence of a message is what a person
 * recognises anyway ("do you ship to Ireland?"). Newlines become spaces, runs of space collapse, and
 * a long one is cut on a word boundary with an ellipsis so the row is one line at any width.
 */
export function conversationTitle(text: string): string {
  const flat = text.replace(/\s+/g, " ").trim();
  if (flat.length <= TITLE_MAX) return flat;
  const cut = flat.slice(0, TITLE_MAX);
  const space = cut.lastIndexOf(" ");
  return `${(space > TITLE_MAX / 2 ? cut.slice(0, space) : cut).trimEnd()}…`;
}

// ── What the visitor pointed at (`capabilities.feedback`, 2026-09-12) ───────────────

/**
 * ONE ELEMENT ON A WEBSITE, as the owner's inbox reads it.
 *
 * The embed builds this in `embed/src/feedback/element.ts` and the worker carries it as the item's
 * `element`. It is re-declared here rather than imported for the same reason `InboxContact` is: this is
 * the shape the APP reads off a wire and off its own `escalations/*.json`, and one shared type would
 * make the two sides one thing that has to ship together. Every field is optional at the reader and
 * none is optional at the writer, which is the difference between writing a record and reading one.
 */
export interface InboxElement {
  /** The CSS path the owner can paste into their own console. Never carries text content. */
  selector: string;
  tag: string;
  /** `button` | `link` | `heading` | `image` | `input` | `text` — the embed's six, or "". */
  role: string;
  text: string;
}

/** The six the embed sends. A seventh would render as a raw wire word inside a translated line. */
const ELEMENT_ROLES = new Set(["button", "link", "heading", "image", "input", "text"]);

/**
 * One item's element, whichever shape it arrived in — and `null` for the many items that have none.
 *
 * A STRING IS PARSED, because the field crosses a worker this app does not build: a route that stores
 * the descriptor as JSON text and hands it back as text is a route whose items would otherwise all read
 * as "no element". The same tolerance `contactOf` has, for the same reason and with the same limit —
 * anything that is neither shape is `null` rather than half a card.
 *
 * A record with no selector AND no words is nothing to show, so that is `null` too: a card headed
 * "Text" with nothing in it tells the owner less than no card does.
 */
export function elementOf(item: Pick<InboxItem, "element">): InboxElement | null {
  let raw: unknown = item.element;
  if (typeof raw === "string") {
    try {
      raw = JSON.parse(raw) as unknown;
    } catch {
      return null;
    }
  }
  if (typeof raw !== "object" || raw === null || Array.isArray(raw)) return null;
  const v = raw as Record<string, unknown>;
  const selector = some(v.selector) ?? "";
  const text = some(v.text) ?? "";
  const role = some(v.role) ?? "";
  if (!selector && !text) return null;
  return {
    selector,
    tag: some(v.tag) ?? "",
    role: ELEMENT_ROLES.has(role) ? role : "",
    text,
  };
}

/**
 * The role, in the owner's own language — the same six words the visitor's bubble was headed with.
 *
 * A `switch` and six literal keys, not a table: `test/i18n-files.test.ts` refuses a key built at
 * runtime, and translating a lookup into a ROLE_WORDS table is exactly that — a key no reader can see
 * in the source is a key no translator is ever given. `translate` is injected the way
 * `retentionSentence`'s is, so this file stays the pure half and the extractor still reads the keys
 * where a translator can see them.
 */
export function roleWord(role: string, t: (text: string) => string): string {
  switch (role) {
    case "button":
      return t("Button");
    case "link":
      return t("Link");
    case "heading":
      return t("Heading");
    case "image":
      return t("Image");
    case "input":
      return t("Field");
    default:
      return t("Text");
  }
}

/**
 * "Button · Buy now" — the line the quoted card is headed with, and the same pattern the visitor read
 * above their own bubble on the website. `null` when the item carries no element, which is what the
 * three views hang the whole card on.
 */
export function elementLine(
  item: Pick<InboxItem, "element">,
  t: (text: string, vars?: Record<string, string | number>) => string,
): string | null {
  const element = elementOf(item);
  if (!element) return null;
  const role = roleWord(element.role, t);
  return element.text ? t("{role} · {text}", { role, text: element.text }) : role;
}

/**
 * WHAT A FEEDBACK CONVERSATION IS CALLED — "Feedback on /pricing" rather than the visitor's own words.
 *
 * A visitor who pressed the pointer produced a row that already reads "About Button · Buy now: it does
 * not work on my phone", and `conversationTitle` would put that whole sentence in the row. It is not
 * wrong, but it is not what the owner is scanning for: feedback arrives in runs, all of it about one
 * page they just changed, and the page is the thing that groups it on sight.
 *
 * WHY IT IS NOT INSIDE `conversationTitle` or `conversationsFrom`. Those two are pure and take no `t`,
 * and they are what the STORE calls — `Conversation.title` is read off disk, cached, and compared. A
 * title that changed with the owner's language would be a stored field that moves under a reload. So
 * the choice is made where the words are drawn, with `t` injected exactly as `retentionSentence` takes
 * it, and `Conversation.title` stays the visitor's own first line for every conversation that has one.
 *
 * THE FIRST ITEM DECIDES, because it is what the title has always been made of: a visitor who pointed
 * at a button and then typed three ordinary questions started a feedback conversation, and one who
 * asked about delivery and pointed at something on their way out did not.
 */
export function conversationHeading(
  conversation: Pick<Conversation, "items" | "title" | "page">,
  t: (text: string, vars?: Record<string, string | number>) => string,
): string {
  const first = conversation.items[0];
  if (!first || !elementOf(first)) return conversation.title;
  const path = first.page ?? conversation.page ?? "";
  return path ? t("Feedback on {path}", { path }) : conversation.title;
}

// ── The grouping ────────────────────────────────────────────────────────────────────────────────

function byTime(a: string, b: string): number {
  return a < b ? -1 : a > b ? 1 : 0;
}

/**
 * Items → conversations, newest first.
 *
 * The items may arrive in any order (the wire sends a page oldest first, the store keeps its list
 * newest first, and a reload rebuilds both from the `escalations/` folder), so every group is sorted
 * by `createdAt` here rather than trusted. A duplicate `mid` is dropped: the same item is read again
 * whenever the owner asks for `includeDrained`, and one message twice in a thread is a bug a person
 * reads as a visitor repeating themselves.
 */
export function conversationsFrom(items: InboxItem[]): Conversation[] {
  const groups = new Map<string, InboxItem[]>();
  const seen = new Set<string>();
  for (const item of items) {
    if (seen.has(item.mid)) continue;
    seen.add(item.mid);
    const list = groups.get(item.deviceId);
    if (list) list.push(item);
    else groups.set(item.deviceId, [item]);
  }
  const conversations: Conversation[] = [];
  for (const [deviceId, unsorted] of groups) {
    const sorted = [...unsorted].sort((a, b) => byTime(a.createdAt, b.createdAt) || byTime(a.mid, b.mid));
    const newest = sorted[sorted.length - 1];
    // Merged forward: a visitor who says "hello", is asked for an address and gives it in the third
    // message has one contact, and it belongs to the conversation rather than to that one item.
    let contact: InboxContact | null = null;
    for (const item of sorted) {
      const one = contactOf(item);
      if (one) contact = { ...(contact ?? {}), ...one };
    }
    conversations.push({
      deviceId,
      items: sorted,
      newest,
      kind: sorted.reduce<InboxItem["kind"]>((best, i) => (KIND_RANK[i.kind] > KIND_RANK[best] ? i.kind : best), "message"),
      title: conversationTitle(sorted[0].text),
      contact,
      // The freshest answer wins, and an item that carried none does not erase one that did.
      origin: hostOf([...sorted].reverse().find((i) => i.origin)?.origin ?? null),
      page: [...sorted].reverse().find((i) => i.page)?.page ?? null,
      transcript: [...sorted].reverse().find((i) => i.transcript)?.transcript ?? null,
      updatedAt: newest.createdAt,
      open: sorted.some((i) => !i.repliedAt),
    });
  }
  return conversations.sort((a, b) => byTime(b.updatedAt, a.updatedAt) || byTime(a.deviceId, b.deviceId));
}

/** The chips. `all` keeps everything; a kind keeps the conversations whose STRONGEST kind it is. */
export function filterConversations(list: Conversation[], filter: InboxFilter): Conversation[] {
  return filter === "all" ? list : list.filter((c) => c.kind === filter);
}

// ── Unread ──────────────────────────────────────────────────────────────────────────────────────

/** deviceId → the `updatedAt` the person had seen when they last opened that conversation. */
export type OpenedStamps = Record<string, string>;

/**
 * UNREAD IS "NEWER THAN WHAT YOU LAST OPENED", AND IT IS ABOUT WHAT THIS APP ALREADY HOLDS.
 *
 * A conversation with no stamp at all has never been opened, so it is unread.
 */
export function conversationUnread(conversation: Conversation, opened: OpenedStamps): boolean {
  const stamp = opened[conversation.deviceId];
  return !stamp || stamp < conversation.updatedAt;
}

export function unreadConversations(list: Conversation[], opened: OpenedStamps): Conversation[] {
  return list.filter((c) => conversationUnread(c, opened));
}

/** What the stamp becomes when a row is opened: the newest thing on screen at that moment. */
export function openedStamp(conversation: Conversation, opened: OpenedStamps): OpenedStamps {
  return { ...opened, [conversation.deviceId]: conversation.updatedAt };
}

// ── The transcript ──────────────────────────────────────────────────────────────────────────────

export interface TranscriptRow {
  who: "visitor" | "agent" | "status";
  text: string;
}

/** The labels the panel could plausibly have written, mapped onto the two sides of a thread. */
const WHO: Record<string, TranscriptRow["who"]> = {
  me: "visitor",
  visitor: "visitor",
  you: "visitor",
  them: "agent",
  agent: "agent",
  assistant: "agent",
  "00 mini": "agent",
  status: "status",
  system: "status",
};

/**
 * The visitor's own conversation, as rows this app can draw.
 *
 * READ TOLERANTLY, ON PURPOSE. The worker stores whatever the embed sent it, and the embed's panel
 * keeps its transcript as `{ who: "me" | "them" | "status", text }` (embed/src/panel/panel.ts). So
 * the JSON form is read first and is the one to send; a plain-text form with `Visitor:` / `Agent:`
 * labels is read second, because a transcript that arrives in a shape this parser does not know must
 * still be READABLE — showing a stranger's words as one unbroken blob is worse than mislabelling who
 * said which, and throwing would lose the lead entirely.
 *
 * A line with no label continues the previous speaker, which is what a wrapped paragraph is.
 */
export function transcriptRows(transcript: string | null | undefined): TranscriptRow[] {
  if (!transcript || !transcript.trim()) return [];
  const parsed = parseJsonRows(transcript);
  if (parsed) return parsed;
  const rows: TranscriptRow[] = [];
  for (const raw of transcript.split(/\r?\n/)) {
    const line = raw.trim();
    if (!line) continue;
    const labelled = /^([A-Za-z0-9 ]{1,12}):\s*(.*)$/.exec(line);
    const who = labelled ? WHO[labelled[1].trim().toLowerCase()] : undefined;
    if (who) {
      rows.push({ who, text: labelled![2] });
      continue;
    }
    const last = rows[rows.length - 1];
    if (last) last.text = `${last.text}\n${line}`.trim();
    else rows.push({ who: "visitor", text: line });
  }
  return rows.filter((row) => row.text.length > 0);
}

function parseJsonRows(transcript: string): TranscriptRow[] | null {
  const text = transcript.trim();
  if (!text.startsWith("[")) return null;
  let value: unknown;
  try {
    value = JSON.parse(text);
  } catch {
    return null;
  }
  if (!Array.isArray(value)) return null;
  const rows: TranscriptRow[] = [];
  for (const entry of value) {
    if (!entry || typeof entry !== "object") continue;
    const row = entry as { who?: unknown; text?: unknown };
    const text = typeof row.text === "string" ? row.text : "";
    if (!text.trim()) continue;
    rows.push({ who: WHO[String(row.who ?? "").toLowerCase()] ?? "visitor", text });
  }
  return rows.length ? rows : null;
}

// ── Retention ───────────────────────────────────────────────────────────────────────────────────

/** The wire's two tiers. `paid` is a linked purse or an Overblast plan; there is no third. */
export type Retention = "free" | "paid";

/** 48 hours free, 30 days paid — the worker's own numbers, and the default while nothing has answered. */
export const FREE_RETENTION_HOURS = 48;
export const PAID_RETENTION_HOURS = 720;

/**
 * "Conversations are kept for 48 hours." / "…for 30 days."
 *
 * TWO WHOLE SENTENCES, ONE PLACEHOLDER EACH, because a sentence assembled from a number and a unit is
 * the trap the Languages section names: a translator handed "{hours} {unit}" cannot decline the unit,
 * and 720 hours is not a sentence anybody says. The cut is at a month: anything at or above 30 days
 * reads as 30 days, anything under it is said in hours.
 *
 * `translate` is passed in rather than imported so this stays the pure half — and it is named `t` at
 * the call site, which is what `scripts/i18n-keys.mjs` reads the two keys out of.
 */
export function retentionSentence(hours: number, t: (text: string, vars?: Record<string, string | number>) => string): string {
  const whole = Math.max(1, Math.round(hours));
  return whole >= PAID_RETENTION_HOURS
    ? t("Conversations are kept for 30 days.")
    : t("Conversations are kept for {hours} hours.", { hours: whole });
}

// ── THE LIVE NUMBERS, AND WHO IS STILL WAITING (2026-09-11) ─────────────────────────────────────

/**
 * "TALKING NOW" IS TEN MINUTES, and the window is a constant because it is a promise.
 *
 */
export const ACTIVE_WINDOW_MS = 10 * 60_000;

/** Eight rows: as many as fit above the Workspace block without the sidebar becoming the inbox. */
export const SIDEBAR_ROWS = 8;

/** Whether the visitor wrote inside the window. A clock ahead of ours counts as now, never as never. */
export function isActive(conversation: Conversation, now = Date.now()): boolean {
  const at = Date.parse(conversation.newest.createdAt);
  return Number.isFinite(at) && now - at < ACTIVE_WINDOW_MS;
}

/** The conversations somebody is in right now. Newest first, as the list already is. */
export function activeConversations(list: Conversation[], now = Date.now()): Conversation[] {
  return list.filter((c) => isActive(c, now));
}

/**
 * A second mark beside `repliedAt`, not a replacement for it: the worker owns "this message has an
 * answer" (one reply per `mid`, a 409 for the second) and this browser owns "I have dealt with this" —
 * pressing **Done** on a task, or answering a person in one message that cannot be attached to the
 * four items they sent. Stored beside the read marks (`lib/kv.ts`, `INBOX_HANDLED_KEY`).
 */
export type HandledMarks = Record<string, string>;

/** Answered by the owner, one way or the other. */
export function itemAnswered(item: InboxItem, handled: HandledMarks = {}): boolean {
  return Boolean(item.repliedAt || handled[item.mid]);
}

/** Everything in this conversation with nobody's answer on it, oldest first. */
export function openItems(conversation: Conversation, handled: HandledMarks = {}): InboxItem[] {
  return conversation.items.filter((item) => !itemAnswered(item, handled));
}

/**
 * NEEDS A PERSON — and every unanswered item does.
 *
 * A `lead` and a `task` are self-evidently for a person. So is a `message`: the panel on the website
 * answers the visitor's questions itself and only sends the owner an item when the visitor asked for
 * somebody, so a message in this inbox IS a request for a person and there is nothing else it could
 * be. That is why there is no fourth rule here, and why the row shows the KIND rather than the
 * reason — the reason is the same for all three.
 */
export function needsPerson(conversation: Conversation, handled: HandledMarks = {}): boolean {
  return openItems(conversation, handled).length > 0;
}

/** The "{n} waiting for you" set. */
export function waitingConversations(list: Conversation[], handled: HandledMarks = {}): Conversation[] {
  return list.filter((c) => needsPerson(c, handled));
}

/** The strongest kind among what is still open — the badge on a sidebar row. Null when nothing is. */
export function openKind(conversation: Conversation, handled: HandledMarks = {}): InboxItem["kind"] | null {
  const open = openItems(conversation, handled);
  if (!open.length) return null;
  return open.reduce<InboxItem["kind"]>((best, i) => (KIND_RANK[i.kind] > KIND_RANK[best] ? i.kind : best), "message");
}

/** What the sidebar draws: the waiting ones, newest first, capped — the rest are behind one link. */
export function needingPerson(list: Conversation[], handled: HandledMarks = {}, limit = SIDEBAR_ROWS): Conversation[] {
  return waitingConversations(list, handled).slice(0, limit);
}

/**
 * WHICH ITEM A REPLY ANSWERS: the NEWEST one nobody has answered.
 *
 * It was the OLDEST until this round (the handoff's "Two things the live check found"), and it becomes
 * the newest now that a conversation is a THREAD: the composer sits directly under the newest message
 * and that is the one a person is answering. Nothing becomes unanswerable either way — each reply
 * takes the newest open item out of the set, so the one below it is next — and the line above the
 * field still says which item it is, which is what that live check was actually about.
 */
export function answeringItem(conversation: Conversation | null, handled: HandledMarks = {}): InboxItem | null {
  if (!conversation) return null;
  const open = openItems(conversation, handled);
  return open.length ? open[open.length - 1] : null;
}

// ── The age of a thing, as a sidebar row can carry it ───────────────────────────────────────────

export interface Age {
  unit: "now" | "minutes" | "hours" | "days";
  value: number;
}

/**
 * "now", "4m", "3h", "2d" — the compact form, because the row already carries a host, a kind and a
 * title, and "twenty-three minutes ago" is the half of it that would be cut.
 *
 * THE UNIT IS RETURNED, NOT A STRING: the words are `t()`'d at the call site, which is the only place
 * `scripts/i18n-keys.mjs` can see them. A stamp in the future reads as `now` — a visitor's clock being
 * a minute ahead of the owner's is not worth a negative number on a screen.
 */
export function ageOf(iso: string, now = Date.now()): Age {
  const at = Date.parse(iso);
  const ms = Number.isFinite(at) ? Math.max(0, now - at) : 0;
  const minutes = Math.floor(ms / 60_000);
  if (minutes < 1) return { unit: "now", value: 0 };
  if (minutes < 60) return { unit: "minutes", value: minutes };
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return { unit: "hours", value: hours };
  return { unit: "days", value: Math.floor(hours / 24) };
}

// ── The optimistic reply ────────────────────────────────────────────────────────────────────────

/**
 * One item with an answer on it, everything else untouched.
 *
 * Used TWICE per reply, and that is the point: once with this browser's clock the moment Send is
 * pressed, so the answer is in the thread while the request is still in the air, and once with the
 * worker's own `repliedAt` when it answers. A reply that takes two seconds to acknowledge must not
 * look like a reply that was never sent.
 */
export function withReply(items: InboxItem[], mid: string, reply: string, repliedAt: string): InboxItem[] {
  return items.map((item) => (item.mid === mid ? { ...item, reply, repliedAt } : item));
}

/**
 * The way back, for a reply the worker refused.
 *
 * It CLEARS rather than restores, and that is exact: the only item this app ever replies to is one
 * with no answer on it (`answeringItem` reads from `openItems`), so "before" is always `null`/`null`.
 * A refusal that left the optimistic answer on screen would be an owner believing a visitor had been
 * told something nobody sent.
 */
export function withoutReply(items: InboxItem[], mid: string): InboxItem[] {
  return items.map((item) => (item.mid === mid ? { ...item, reply: null, repliedAt: null } : item));
}

// ── The one toast ───────────────────────────────────────────────────────────────────────────────

/** What arrived, as one line at the bottom of the screen can say it. */
export interface Arrival {
  deviceId: string;
  host: string | null;
  kind: InboxItem["kind"];
}

/**
 * ONE LINE FOR A WHOLE PAGE OF ITEMS, AND NONE FOR THE CONVERSATION ALREADY ON SCREEN.
 *
 * A held drain can hand over several items at once (a visitor typing three times, or a backlog after
 * a laptop was shut), and three toasts stacked over a composer is a notification centre nobody asked
 * for — so the newest one speaks for the page and the sidebar's counters carry the rest, which is what
 * they are for. An item belonging to the conversation the person is READING is not news: it is
 * already in the thread under their eyes.
 */
export function arrivalToast(items: InboxItem[], openDeviceId: string | null): Arrival | null {
  const newest = newestElsewhere(items, openDeviceId);
  return newest ? { deviceId: newest.deviceId, host: hostOf(newest.origin), kind: newest.kind } : null;
}

/**
 * The one item of a drained page that speaks for it — the ITEM, not the line about it.
 *
 * Split out of `arrivalToast` for the notification round of 2026-09-12: a browser notification carries
 * the message's own text in its body, and a sound and a toast have to agree with it about WHICH item
 * arrived. One reading, three channels (`lib/notify.ts`).
 */
export function newestElsewhere(items: InboxItem[], openDeviceId: string | null): InboxItem | null {
  const elsewhere = items.filter((item) => item.deviceId !== openDeviceId);
  if (!elsewhere.length) return null;
  return elsewhere.reduce((best, item) => (byTime(item.createdAt, best.createdAt) > 0 ? item : best), elsewhere[0]);
}

/**
 * THE ONE SENTENCE ABOUT AN ARRIVAL, wherever it is said — the toast, and now a browser notification
 * (2026-09-12).
 *
 * THREE WHOLE SENTENCES, one per kind, rather than one with the kind substituted in: a translator
 * handed "A visitor on {host} left a {kind}" cannot decline the noun, which is the trap the Languages
 * section names. The host is `your website` when the worker stored no origin — an honest fallback,
 * where naming a site we do not know would be a lie in a notification.
 *
 * `t` is passed in rather than imported, the way `retentionSentence` takes it, so this stays the pure
 * half — and it is named `t` at the call site, which is what `scripts/i18n-keys.mjs` reads the four
 * keys out of. It moved here FROM `WebsiteToast.vue` unchanged, because the notification's title has
 * to be the same words the toast would have said; two copies would have drifted the first time one
 * was reworded.
 */
export function arrivalSentence(
  arrival: Arrival | null,
  t: (text: string, vars?: Record<string, string | number>) => string,
): string {
  if (!arrival) return "";
  const host = arrival.host ?? t("your website");
  if (arrival.kind === "task") return t("A visitor on {host} left a task", { host });
  if (arrival.kind === "lead") return t("A visitor on {host} left their details", { host });
  return t("A visitor on {host} left a message", { host });
}

// ── What the agent is told when it is asked to do a visitor's task ──────────────────────────────

/**
 * THE TASK'S CONTEXT — the transcript, the contact, and who the agent is working for.
 *
 * NOT KEYED, and never part of the person's message. It is model-facing text, like everything in
 * `embed/src/tools/*` (the Languages section says why translating a model's own context makes it
 * worse), and it travels through `setRunContext` — the road the handoff's own contract note names:
 * *"a surface's context is run context, never the person's words"*. The person's words are the task,
 * verbatim, which is also what the new thread is then titled after.
 *
 * The last paragraph is the one that changes what the agent writes: its answer is going to be OFFERED
 * to the owner as the reply to a stranger, so it has to read as something a business would send — and
 * the agent has to know that the owner is the one who presses Send. Nothing here sends anything.
 */
export function taskRunContext(conversation: Conversation, item: InboxItem): string {
  const lines: string[] = [
    "You are working for the owner of this website, not for the visitor.",
    "The owner has asked you to do the task below, which a visitor sent them through the 00 Mini panel on their site.",
  ];
  if (conversation.origin) {
    lines.push(`The website: ${conversation.origin}${conversation.page ? ` (page ${conversation.page})` : ""}`);
  }
  const contact = contactLine(conversation.contact);
  if (contact) lines.push(`The visitor's contact, as they gave it: ${contact}`);
  const rows = transcriptRows(conversation.transcript);
  if (rows.length) {
    lines.push("", "What the visitor and the agent on the site said to each other before the task was sent:");
    for (const row of rows) {
      lines.push(`${row.who === "visitor" ? "Visitor" : row.who === "agent" ? "Site agent" : "Note"}: ${row.text}`);
    }
  }
  const others = conversation.items.filter((i) => i.mid !== item.mid);
  if (others.length) {
    lines.push("", "Everything else this visitor has sent the owner:");
    for (const other of others) {
      lines.push(`- (${other.kind}) ${other.text}${other.reply ? ` — answered: ${other.reply}` : ""}`);
    }
  }
  lines.push(
    "",
    "When you are done, your final message will be offered to the owner as the reply to send to this visitor:",
    "write it as an answer they could send as it stands. The owner presses Send — you never send anything to the visitor.",
  );
  return lines.join("\n");
}

// ── DRAFTING A REPLY WITH THE AGENT (2026-09-12) ────────────────────────────────────────────────

/**
 * THE PERSON'S MESSAGE FOR A DRAFT RUN, and it is this string and nothing else.
 *
 */
export const DRAFT_PROMPT = "Draft a reply to this visitor.";

/** One published knowledge file, as `draftRunContext` takes them (`registry/public-bundle.ts`). */
export interface DraftKnowledge {
  path: string;
  text: string;
}

/** How much published knowledge a draft carries. A small local brain has a small context. */
export const DRAFT_KNOWLEDGE_MAX_CHARS = 6_000;

/**
 * WHAT THE AGENT IS TOLD IN ORDER TO DRAFT ONE REPLY.
 *
 * NOT KEYED, like every other piece of model-facing text (`taskRunContext` above says why). Four facts
 * and one instruction:
 *
 *  · the website and the page the visitor was on — a reply that names the wrong shop is worse than none;
 *  · the contact as they gave it, so the draft can use their name if they gave one;
 *  · the whole conversation: what the panel on the site already said (so the draft does not repeat it
 *    or contradict it) and every item the visitor has sent, with whatever answer it has already had;
 *  · the owner's PUBLIC knowledge — `workspace/public/**`, the same bytes the embed is given,
 *    because the answer to "do you ship to Ireland?" is in the owner's own FAQ and nowhere else. It is
 *    the public half only: the boundary `public/` has on the Mac is the boundary here, and a draft is
 *    not a reason to move it. Truncated rather than refused, and the truncation is announced in the
 *    text so the model knows it is not reading everything.
 *
 * The last paragraph is the one that changes what comes back: brief, in the VISITOR'S language, and no
 * promise it cannot know. And the door does not move — nothing here sends anything, the draft lands in
 * an editable field, and the owner presses Send.
 */
export function draftRunContext(conversation: Conversation, knowledge: DraftKnowledge[] = []): string {
  const lines: string[] = [
    "You are drafting a reply on behalf of the owner of this website, to a visitor who wrote to them.",
  ];
  if (conversation.origin) {
    lines.push(`The website: ${conversation.origin}${conversation.page ? ` (page ${conversation.page})` : ""}`);
  }
  const contact = contactLine(conversation.contact);
  if (contact) lines.push(`The visitor's contact, as they gave it: ${contact}`);
  const rows = transcriptRows(conversation.transcript);
  if (rows.length) {
    lines.push("", "What the visitor and the agent on the site said to each other:");
    for (const row of rows) {
      lines.push(`${row.who === "visitor" ? "Visitor" : row.who === "agent" ? "Site agent" : "Note"}: ${row.text}`);
    }
  }
  if (conversation.items.length) {
    lines.push("", "What the visitor has sent the owner, oldest first:");
    for (const item of conversation.items) {
      lines.push(`- (${item.kind}) ${item.text}${item.reply ? ` — already answered: ${item.reply}` : ""}`);
    }
  }
  const published = publishedKnowledge(knowledge);
  if (published) lines.push("", "The owner's published knowledge for this site:", published);
  lines.push(
    "",
    "You are drafting on behalf of the site owner; answer in the visitor's language; be brief; do not promise what you cannot know.",
    "Write only the reply itself — no greeting about being an assistant, no explanation of what you are doing.",
    "The owner reads your draft in an editable field and presses Send. You never send anything.",
  );
  return lines.join("\n");
}

/**
 * The published files as one block, capped.
 *
 * CUT AT A FILE BOUNDARY where it can be, because half a FAQ answer is the half that says "we do not"
 * without the sentence that says what happens instead. A single file bigger than the cap is cut inside
 * it — there is nothing else to do — and either way the block says out loud that it was cut.
 */
function publishedKnowledge(files: DraftKnowledge[], max = DRAFT_KNOWLEDGE_MAX_CHARS): string {
  const parts: string[] = [];
  let used = 0;
  let dropped = 0;
  for (const file of files) {
    const text = file.text.trim();
    if (!text) continue;
    const block = `--- ${file.path} ---\n${text}`;
    if (used + block.length > max) {
      if (!parts.length) {
        parts.push(`${block.slice(0, max)}…`);
        used = max;
      }
      dropped += 1;
      continue;
    }
    parts.push(block);
    used += block.length + 1;
  }
  if (!parts.length) return "";
  if (dropped) parts.push(`(${dropped} more published file(s) not shown here.)`);
  return parts.join("\n");
}
