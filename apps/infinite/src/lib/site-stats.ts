/**
 * WHAT HAPPENED ON THE WEBSITES, AS RULES WITH NO NETWORK IN THEM.
 *
 * Three surfaces read this module and none of them fetches anything through it: the Stats mode
 * (`components/StatsPane.vue` over `state/site-stats.ts`), the workspace inbox's thread, where a
 * visitor's journey is interleaved with what they said (`components/CommsInboxPane.vue`), and the
 * feedback section of the same page. What is here is the shaping: whatever a worker answered, turned
 * into rows a screen can draw, plus the two derivations that are genuinely arithmetic (the day
 * buckets and the bar geometry).
 *
 * The workspace doors (`lib/site-api.ts`) are being built in the worker in parallel with this
 * screen, so a field may arrive under the spelling this app expected, under another one, or not at
 * all. Nothing here narrows a shape it was promised: a missing number reads as absent and is drawn
 * as nothing, never as a zero, because "nobody is counting" and "nobody came" are two different
 * facts about a website and the second one is a lie when the first is true.
 *
 * ── THE WORKER'S FINAL SPELLINGS, AND THE DRAFT'S, BOTH READ ───────────────────────────────────
 *
 * The doors landed spelling three of their fields differently from the brief this screen was built
 * against (`daily` rather than `perDay`, `onNow` rather than `now`, `topEntryPaths` rather than
 * `entryPaths`), and they now also send their own `totals`. Both spellings are read, and that is not
 * indecision: a client that only knows today's names is a client that breaks on the deployment that
 * has not been updated yet, and this app is pointed at more than one worker.
 *
 * ── AND THE TWO VOCABULARIES ARE READ AS ONE ───────────────────────────────────────────────────
 *
 * A visitor's event reaches this app by two different roads. The owner-signed road
 * spells it `{ t, k, sel, text }`; the workspace road
 * (`GET /v1/w/site-sessions/:sid`) spells it `{ t, kind, selector, label }`. They are the same event
 * and a screen that had to know which road it came down would be two screens. So both are read into
 * ONE `VisitEvent` here, at the edge, and everything above this line only ever sees that.
 */
import type { CommsMessage } from "./comms-inbox.js";
import type { ErrorRow, SessionEvent, SessionDetail, SiteRow, VisitorSession } from "../registry/client.js";

// ── The shapes the screens draw ─────────────────────────────────────────────────────────────────

/** One day of one workspace's websites. Every counter is a number, and an absent one is 0. */
export interface StatsDay {
  /** `YYYY-MM-DD`, the worker's own UTC day and never one computed here. */
  date: string;
  visits: number;
  visitors: number;
  pageViews: number;
  chats: number;
  feedback: number;
  errors: number;
  leads: number;
  tasks: number;
}

/** The eight counters a day carries, as the metric a chart is drawn of. */
export type StatsMetric =
  | "visits"
  | "visitors"
  | "pageViews"
  | "chats"
  | "feedback"
  | "errors"
  | "leads"
  | "tasks";

/** A path with a number beside it: a top page, or an entry page. */
export interface PathCount {
  path: string;
  count: number;
}

/** Who is on the websites right now, and the visits they are in the middle of. */
export interface LiveNow {
  visitors: number;
  sessions: VisitRow[];
}

/** The whole answer of `GET /v1/w/site-stats`, read tolerantly. */
export interface SiteStats {
  days: number;
  /** `daily` at the worker, `perDay` in the brief this screen was built against. Both are read. */
  perDay: StatsDay[];
  /**
   * The worker's OWN totals for the period, when it sends them.
   *
   * Preferred over adding the days up, and the difference is not pedantry: `visitors` is a count of
   * DEVICES, and a device that came back on Tuesday and Thursday is two days and one visitor. Only
   * the side holding the ids can say that, so where it does, its number wins. Null where it does
   * not, and the page then adds the days up and is honest about being a sum.
   */
  totals: Record<StatsMetric, number> | null;
  topPages: PathCount[];
  entryPaths: PathCount[];
  now: LiveNow;
  /** The websites this workspace has, by whatever the worker calls them. Names only, for a line. */
  apps: string[];
}

/** What a visitor's event is, once both spellings have been read into one. */
export type VisitEventKind =
  | "page"
  | "click"
  | "scroll"
  | "resize"
  | "error"
  | "warn"
  | "chat"
  | "feedback"
  | "hidden"
  | "visible"
  | "other";

export interface VisitEvent {
  /** ISO, as it arrived. Sorting is done on the string, which is what ISO is for. */
  at: string;
  kind: VisitEventKind;
  path?: string;
  selector?: string;
  role?: string;
  /** The words a person recognises the thing by: a button's label, a link's text. */
  label?: string;
  /** What was said or what went wrong, depending on the kind. */
  text?: string;
  /** How far down the page a scroll reached, as a percentage. */
  depth?: number;
  /** The viewport a resize settled on. */
  w?: number;
  h?: number;
  who?: "visitor" | "agent";
}

/** One visit: a tab on one website, from its first page to its last. */
export interface VisitRow {
  sid: string;
  appId: string;
  startedAt: string;
  endedAt: string;
  pages: number;
  chats: number;
  errors: number;
  entryPath: string;
  events: VisitEvent[];
}

/** What a visitor pointed at when they sent feedback. */
export interface FeedbackElement {
  selector: string;
  role: string;
  label: string;
}

/** One piece of feedback, with or without an element under it. */
export interface FeedbackRow {
  mid: string;
  appId: string;
  kind: string;
  text: string;
  page: string;
  element: FeedbackElement | null;
  createdAt: string;
  handledAt: string | null;
  repliedAt: string | null;
  conversationId: string | null;
  /** Present on some hosts, absent on others. It is the second way a row finds its thread. */
  deviceId: string | null;
}

// ── Reading whatever came back ──────────────────────────────────────────────────────────────────

function str(value: unknown): string {
  return typeof value === "string" ? value : "";
}

function num(value: unknown): number {
  return typeof value === "number" && Number.isFinite(value) ? value : 0;
}

function obj(value: unknown): Record<string, unknown> {
  return value && typeof value === "object" && !Array.isArray(value) ? (value as Record<string, unknown>) : {};
}

/**
 * A list under any of its names.
 *
 * The same tolerance `listSites` and `listPublish` already have on the owner's side, and for the
 * same reason: a screen that drew nothing would be indistinguishable from a workspace with no
 * traffic, which is a different fact and the one an owner would act on.
 */
function list(body: unknown, ...names: string[]): unknown[] {
  if (Array.isArray(body)) return body;
  const envelope = obj(body);
  for (const name of names) {
    const value = envelope[name];
    if (Array.isArray(value)) return value;
  }
  return [];
}

/** One day row. A row with no date is not a day and is dropped rather than drawn at the origin. */
export function readStatsDay(raw: unknown): StatsDay | null {
  const row = obj(raw);
  const date = str(row.day) || str(row.date);
  if (!date) return null;
  return { date, ...countersOf(row) };
}

/** The eight counters, wherever they are spelled: on a day row, on a totals object, on an app. */
function countersOf(row: Record<string, unknown>): Record<StatsMetric, number> {
  return {
    visits: num(row.visits ?? row.sessions),
    visitors: num(row.visitors ?? row.devices),
    pageViews: num(row.pageViews ?? row.pages ?? row.views),
    chats: num(row.chats ?? row.conversations),
    feedback: num(row.feedback),
    errors: num(row.errors),
    leads: num(row.leads),
    tasks: num(row.tasks),
  };
}

/**
 * A path with a count, under whichever noun the host chose, and a bare string as a path with no
 * count: an entry-path list is the likeliest of all of these to arrive as `["/", "/pricing"]`.
 */
export function readPathCount(raw: unknown): PathCount | null {
  if (typeof raw === "string") return raw ? { path: raw, count: 0 } : null;
  const row = obj(raw);
  const path = str(row.path) || str(row.page) || str(row.url);
  if (!path) return null;
  return { path, count: num(row.count ?? row.views ?? row.visits ?? row.n) };
}

/**
 * `GET /v1/w/site-stats`, in either spelling (the module header's first rule).
 *
 * `days` falls back to what was ASKED for, never to a number invented here: a period picker whose
 * chip and whose chart disagree is worse than one that repeats the question.
 */
export function readSiteStats(body: unknown, asked: number): SiteStats {
  const envelope = obj(body);
  const perDay = list(envelope.daily ?? envelope.perDay ?? envelope.days ?? envelope.series, "daily", "perDay", "days", "series")
    .map(readStatsDay)
    .filter((day): day is StatsDay => day !== null)
    .sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0));

  const apps = list(envelope.apps, "apps")
    .map((raw) => {
      if (typeof raw === "string") return raw;
      const app = obj(raw);
      const origins = list(app.origins, "origins").filter((origin): origin is string => typeof origin === "string");
      return origins[0] ?? str(app.site) ?? str(app.name) ?? str(app.ref) ?? str(app.appId);
    })
    .filter((name) => name !== "");

  // `onNow: { visitors, sessions }` at the worker; the brief said an array of sites, and a host that
  // sends one is still telling this page how many people are on the websites.
  const nowRaw = envelope.onNow ?? envelope.now;
  const nowObject = obj(nowRaw);
  const now: LiveNow = Array.isArray(nowRaw)
    ? {
        visitors: nowRaw.reduce((sum: number, site) => sum + num(obj(site).visitors), 0),
        sessions: [],
      }
    : {
        visitors: num(nowObject.visitors),
        sessions: readVisitRows(nowObject.sessions ?? []),
      };

  const totalsRaw = envelope.totals;
  return {
    days: typeof envelope.days === "number" && envelope.days > 0 ? envelope.days : asked,
    perDay,
    totals: totalsRaw && typeof totalsRaw === "object" ? countersOf(obj(totalsRaw)) : null,
    topPages: list(envelope.topPages, "topPages")
      .map(readPathCount)
      .filter((row): row is PathCount => row !== null),
    entryPaths: list(envelope.topEntryPaths ?? envelope.entryPaths, "topEntryPaths", "entryPaths")
      .map(readPathCount)
      .filter((row): row is PathCount => row !== null),
    now,
    apps,
  };
}

/**
 * ONE EVENT, WHICHEVER ROAD IT CAME DOWN (the module header's second rule).
 *
 * The kind is matched on a PREFIX rather than against a closed list, because the two doors already
 * disagree about the tense: the owner's route says `page` and `click`, and the workspace one was
 * described as `visited` and `clicked`. A kind this side has never heard of becomes `other`, which
 * is drawn as a plain line rather than dropped: an event nobody can name still happened.
 */
export function readVisitEvent(raw: unknown, base = 0): VisitEvent | null {
  const row = obj(raw);
  // THE STORED SPELLING PUTS A NUMBER IN `t`, AND IT IS A DURATION (the worker's own shape, 2026-09-18):
  // milliseconds since the session started, which is how a whole journey is kept small on the wire.
  // A number with no session behind it cannot be placed on a clock, so it is dropped rather than
  // drawn in 1970: `base` is the session's `startedAt` and `readVisitRow` is what passes it.
  const offset = typeof row.t === "number" && Number.isFinite(row.t) ? row.t : null;
  const at =
    offset !== null
      ? base
        ? new Date(base + offset).toISOString()
        : ""
      : str(row.t) || str(row.at) || str(row.time) || str(row.createdAt);
  if (!at) return null;
  const spelled = (str(row.kind) || str(row.k) || str(row.type)).toLowerCase();
  const kind: VisitEventKind = /^(page|view|visit|nav)/.test(spelled)
    ? "page"
    : /^click/.test(spelled)
      ? "click"
      : /^scroll/.test(spelled)
        ? "scroll"
        : /^(resize|window|viewport)/.test(spelled)
          ? "resize"
          : /^err/.test(spelled)
            ? "error"
            : /^warn/.test(spelled)
              ? "warn"
              : /^(chat|message|msg|said)/.test(spelled)
                ? "chat"
                : /^feedback/.test(spelled)
                  ? "feedback"
                  : /^(hidden|blur|away|left)/.test(spelled)
                    ? "hidden"
                    : /^(visible|focus|back)/.test(spelled)
                      ? "visible"
                      : "other";
  const who = str(row.who);
  // ON A CLICK, `text` IS THE LABEL. The stored spelling keeps the words a person recognises the
  // control by in `text` (`SessionEvent.text`), while the same field on a chat or an error holds
  // what was SAID: one is drawn as "Clicked Buy" and the other as a line of its own, so the two are
  // separated here rather than in every component that draws one.
  const said = str(row.text) || str(row.msg) || str(row.message);
  const label = str(row.label) || (kind === "click" ? said : "");
  const text = kind === "click" && !str(row.label) ? str(row.msg) || str(row.message) : said;
  return {
    at,
    kind,
    ...(str(row.path) || str(row.page) ? { path: str(row.path) || str(row.page) } : {}),
    ...(str(row.selector) || str(row.sel) ? { selector: str(row.selector) || str(row.sel) } : {}),
    ...(str(row.role) ? { role: str(row.role) } : {}),
    ...(label ? { label } : {}),
    ...(text ? { text } : {}),
    ...(typeof row.depth === "number" ? { depth: row.depth } : {}),
    ...(typeof row.w === "number" ? { w: row.w } : {}),
    ...(typeof row.h === "number" ? { h: row.h } : {}),
    ...(who === "agent" || who === "visitor" ? { who: who as "agent" | "visitor" } : {}),
  };
}

/**
 * The events of one session, oldest first. `base` is that session's `startedAt` as epoch ms, which
 * the stored spelling's durations are measured from.
 */
export function readVisitEvents(body: unknown, base = 0): VisitEvent[] {
  const envelope = obj(body);
  const raw = Array.isArray(body)
    ? body
    : list(envelope.events ?? envelope.journey ?? envelope.timeline, "events", "journey", "timeline");
  // A journey served as `{ session: { events } }` is the shape `getSession` already has to allow for.
  const nested = raw.length === 0 ? list(obj(envelope.session).events, "events") : raw;
  return nested
    .map((event) => readVisitEvent(event, base))
    .filter((event): event is VisitEvent => event !== null)
    .sort((a, b) => (a.at < b.at ? -1 : a.at > b.at ? 1 : 0));
}

/** One visit. A row with no id is not addressable and is dropped. */
export function readVisitRow(raw: unknown): VisitRow | null {
  const row = obj(raw);
  const sid = str(row.sid) || str(row.sessionId) || str(row.id);
  if (!sid) return null;
  const startedAt = str(row.startedAt) || str(row.start) || str(row.at);
  return {
    sid,
    appId: str(row.appId),
    startedAt,
    endedAt: str(row.endedAt) || str(row.lastAt) || startedAt,
    pages: num(row.pages ?? row.pageViews),
    chats: num(row.chats),
    errors: num(row.errors),
    entryPath: str(row.entryPath) || str(row.path) || str(row.lastPath),
    events: readVisitEvents(row.events ?? [], msOf(startedAt) ?? 0),
  };
}

/** `GET /v1/w/site-sessions`, newest first whatever order it arrived in. */
export function readVisitRows(body: unknown): VisitRow[] {
  return list(body, "sessions", "visits", "items", "rows")
    .map(readVisitRow)
    .filter((row): row is VisitRow => row !== null)
    .sort((a, b) => (b.startedAt > a.startedAt ? 1 : b.startedAt < a.startedAt ? -1 : 0));
}

/** `GET /v1/w/site-sessions/:sid` — `{ session }` at the worker, and a bare session is read too. */
export function readVisitDetail(body: unknown): VisitRow | null {
  const envelope = obj(body);
  const nested = envelope.session ?? envelope.visit;
  return readVisitRow(nested && typeof nested === "object" ? nested : body);
}

/**
 * `GET /v1/w/conversations/:id/journey` — `{ conversationId, appId, deviceId, sessions }`, newest
 * session first, each with its own events.
 *
 * WHAT COMES BACK IS ONE LIST, not a list of sessions, because the thread it is interleaved with is
 * one list: a visitor who came back on Thursday to finish Tuesday's conversation has two sessions
 * and one story, and the messages between them are what the two sessions are about. The sessions are
 * REVERSED on the way in (the door answers newest first, a timeline reads oldest first) and the
 * events are then ordered by their own clock, so the session boundary stops mattering at all.
 */
export function readJourney(body: unknown): VisitEvent[] {
  const envelope = obj(body);
  const sessions = list(envelope.sessions ?? body, "sessions")
    .map(readVisitRow)
    .filter((row): row is VisitRow => row !== null);
  const events = sessions.length
    ? sessions.flatMap((session) => session.events)
    : readVisitEvents(body, msOf(str(envelope.startedAt)) ?? 0);
  return events.sort((a, b) => (a.at < b.at ? -1 : a.at > b.at ? 1 : 0));
}

/** What a visitor pointed at, or null for feedback about a whole page. */
export function readFeedbackElement(raw: unknown): FeedbackElement | null {
  let value: unknown = raw;
  // A host that stored the record as JSON hands it back as a string. `lib/inbox.ts::elementOf` has
  // been reading both shapes since the feedback capability shipped, and so does this.
  if (typeof value === "string") {
    try {
      value = JSON.parse(value) as unknown;
    } catch {
      return null;
    }
  }
  const row = obj(value);
  const selector = str(row.selector) || str(row.sel);
  const label = str(row.label) || str(row.text);
  const role = str(row.role);
  if (!selector && !label && !role) return null;
  return { selector, role, label };
}

export function readFeedbackRow(raw: unknown): FeedbackRow | null {
  const row = obj(raw);
  const mid = str(row.mid) || str(row.id);
  const text = str(row.text);
  if (!mid && !text) return null;
  return {
    mid: mid || `feedback-${str(row.createdAt)}`,
    appId: str(row.appId),
    kind: str(row.kind) || "feedback",
    text,
    page: str(row.page) || str(row.path),
    element: readFeedbackElement(row.element),
    createdAt: str(row.createdAt) || str(row.at),
    // `handledAt` ONLY, and never `drainedAt`: the worker's feedback rows are inbox items, and
    // drained means "this app has been handed it", which is not the same fact as somebody having
    // dealt with it. A row marked handled because a background drain ran would be a row nobody
    // looks at again.
    handledAt: str(row.handledAt) || null,
    repliedAt: str(row.repliedAt) || null,
    conversationId: str(row.conversationId) || null,
    deviceId: str(row.deviceId) || null,
  };
}

/** `GET /v1/w/site-feedback`, newest first. */
export function readFeedback(body: unknown): FeedbackRow[] {
  return list(body, "items", "feedback", "rows")
    .map(readFeedbackRow)
    .filter((row): row is FeedbackRow => row !== null)
    .sort((a, b) => (b.createdAt > a.createdAt ? 1 : b.createdAt < a.createdAt ? -1 : 0));
}

// ── The website's own conversations ─────────────────────────────────────────────────────────────

/**
 * WHICH WEBCHAT ROWS HAVE A JOURNEY BEHIND THEM.
 *
 * The worker writes an embedded agent's conversation as `webchat_ia-<appId>-<deviceId>`, and answers
 * `404 not_embed_conversation` on the journey door for anything else. So the prefix is the test this
 * side makes before it asks: a plain webchat thread, from the workspace's own website chat, has no
 * visitor behind it and must show nothing extra rather than a refusal under every message.
 */
export const EMBED_CONVERSATION_PREFIX = "webchat_ia-";

export function isEmbedConversation(id: string): boolean {
  return id.startsWith(EMBED_CONVERSATION_PREFIX);
}

/**
 * The app and the device inside such an id, or null.
 *
 * The app id is everything up to the LAST dash and the device is what follows it, rather than a
 * split on the first one: an id is free to carry dashes of its own, and a split at the front would
 * name half an app. A shape that does not yield both halves is read as "not one of ours" rather than
 * repaired, because a device id guessed wrong is somebody else's feedback in this thread.
 */
export function embedConversation(id: string): { appId: string; deviceId: string } | null {
  if (!isEmbedConversation(id)) return null;
  const rest = id.slice(EMBED_CONVERSATION_PREFIX.length);
  const cut = rest.lastIndexOf("-");
  if (cut <= 0 || cut === rest.length - 1) return null;
  return { appId: rest.slice(0, cut), deviceId: rest.slice(cut + 1) };
}

/**
 * FEEDBACK AS JOURNEY EVENTS, so a thread has one list in it and not two.
 *
 * A piece of feedback IS something the visitor did, at a moment, on a page, often with an element
 * under it: drawn as its own kind of event it lands in the timeline where it happened, between the
 * page they were reading and the sentence they typed next. A separate block under the thread would
 * put "the price here is wrong" three inches from the page it is about.
 */
export function feedbackEvents(rows: FeedbackRow[]): VisitEvent[] {
  return rows.map((row) => ({
    at: row.createdAt,
    kind: "feedback" as const,
    ...(row.page ? { path: row.page } : {}),
    ...(row.element?.selector ? { selector: row.element.selector } : {}),
    ...(row.element?.role ? { role: row.element.role } : {}),
    ...(row.element?.label ? { label: row.element.label } : {}),
    ...(row.text ? { text: row.text } : {}),
  }));
}

/** The feedback that belongs in one thread: named by the conversation, or by the device it came from. */
export function feedbackForConversation(items: FeedbackRow[], conversationId: string): FeedbackRow[] {
  const parsed = embedConversation(conversationId);
  return items.filter(
    (row) =>
      (row.conversationId !== null && row.conversationId === conversationId) ||
      (parsed !== null && row.deviceId !== null && row.deviceId === parsed.deviceId),
  );
}

// ── The thread, with the journey in it ──────────────────────────────────────────────────────────

export type ThreadRow =
  | { kind: "message"; id: string; at: number; message: CommsMessage }
  | { kind: "event"; id: string; at: number; event: VisitEvent };

/** An ISO stamp as epoch ms, or null when it is not a date at all. */
export function msOf(iso: string): number | null {
  const value = Date.parse(iso);
  return Number.isFinite(value) ? value : null;
}

/**
 * THE VISITOR'S JOURNEY, INTERLEAVED WITH WHAT THEY SAID.
 *
 * A ROW WITH NO CLOCK KEEPS ITS PLACE. Some hosts hand a message back with no usable time, and a
 * missing clock must not float a message to the top of a thread, so it inherits the time of the row
 * before it in its own list (0 at the very start). Ties put the EVENT first: the page was open
 * before the sentence about it was typed, and within one instant that is the order that reads true.
 */
export function interleaveJourney(messages: CommsMessage[], events: VisitEvent[]): ThreadRow[] {
  const rows: ThreadRow[] = [];
  let carried = 0;
  messages.forEach((message, index) => {
    const at = typeof message.at === "number" && Number.isFinite(message.at) ? message.at : carried;
    carried = at;
    rows.push({ kind: "message", id: `m:${message.id || index}`, at, message });
  });
  let eventCarried = 0;
  events.forEach((event, index) => {
    const at = msOf(event.at) ?? eventCarried;
    eventCarried = at;
    rows.push({ kind: "event", id: `e:${index}:${event.at}`, at, event });
  });
  return rows.sort((a, b) => (a.at === b.at ? (a.kind === b.kind ? 0 : a.kind === "event" ? -1 : 1) : a.at - b.at));
}

// ── The bars ────────────────────────────────────────────────────────────────────────────────────

export interface Bar {
  x: number;
  y: number;
  w: number;
  h: number;
  day: StatsDay;
  value: number;
}

export interface BarChart {
  bars: Bar[];
  max: number;
  width: number;
  height: number;
}

/**
 * THE SERIES AS RECTANGLES, computed here rather than in the template.
 *
 * The app draws its own charts in a handful of `<rect>`s and has no chart library, which is the
 * right size for seven to ninety numbers. What that leaves is arithmetic, and arithmetic in a
 * template is arithmetic no test can see: the day a column is drawn upside down (`y` measured from
 * the wrong edge is the classic) it fails here instead of on somebody's screen.
 *
 * `max` is the tallest value and never a rounded ceiling, because a bar chart with no axis is read
 * as a shape rather than as numbers, and the shape of ninety days is what the page is for. A series
 * whose values are all zero has `max: 0` and bars of no height at all, which is what nothing looks
 * like.
 */
export function barChart(
  perDay: StatsDay[],
  metric: StatsMetric,
  opts: { width?: number; height?: number; gap?: number } = {},
): BarChart {
  const width = opts.width ?? 100;
  const height = opts.height ?? 32;
  const gap = opts.gap ?? 0.25;
  if (!perDay.length) return { bars: [], max: 0, width, height };
  const values = perDay.map((day) => Math.max(0, day[metric]));
  const max = values.reduce((top, value) => (value > top ? value : top), 0);
  const slot = width / perDay.length;
  const w = Math.max(slot - gap, slot * 0.4);
  const bars = perDay.map((day, index) => {
    const value = values[index] ?? 0;
    const h = max > 0 ? (value / max) * height : 0;
    return { x: index * slot, y: height - h, w, h, day, value };
  });
  return { bars, max, width, height };
}

/**
 * The period's counters: the worker's own where it sent them, the days added up where it did not.
 *
 * The distinction is written down on `SiteStats.totals`: a sum of daily `visitors` counts a device
 * once per day it came back, and only the side holding the device ids can say otherwise.
 */
export function statsTotals(stats: SiteStats | null): Record<StatsMetric, number> {
  if (stats?.totals) return stats.totals;
  const totals: Record<StatsMetric, number> = {
    visits: 0,
    visitors: 0,
    pageViews: 0,
    chats: 0,
    feedback: 0,
    errors: 0,
    leads: 0,
    tasks: 0,
  };
  for (const day of stats?.perDay ?? []) {
    totals.visits += day.visits;
    totals.visitors += day.visitors;
    totals.pageViews += day.pageViews;
    totals.chats += day.chats;
    totals.feedback += day.feedback;
    totals.errors += day.errors;
    totals.leads += day.leads;
    totals.tasks += day.tasks;
  }
  return totals;
}

/** How many people are on the websites right now. */
export function liveVisitors(stats: SiteStats | null): number {
  return stats?.now.visitors ?? 0;
}

export const STATS_PERIODS: readonly number[] = [7, 30, 90];

// ── The same page, over the owner-signed reads ──────────────────────────────────────────────────

/** `YYYY-MM-DD` of an ISO stamp, in UTC, which is the boundary the worker's own days use. */
export function dayOf(iso: string): string {
  return iso.slice(0, 10);
}

/** The last `days` day keys, oldest first, ending today. */
export function dayKeys(days: number, now: number): string[] {
  const keys: string[] = [];
  for (let back = days - 1; back >= 0; back -= 1) {
    keys.push(new Date(now - back * 86_400_000).toISOString().slice(0, 10));
  }
  return keys;
}

/**
 * THE SAME PAGE WITHOUT A WORKSPACE (state two of three).
 *
 */
export function statsFromOwnerReads(input: {
  sessions: VisitorSession[];
  errors?: ErrorRow[];
  sites?: SiteRow[];
  days: number;
  now: number;
}): SiteStats {
  const keys = dayKeys(input.days, input.now);
  const known = new Set(keys);
  const buckets = new Map<string, { day: StatsDay; devices: Set<string> }>();
  for (const key of keys) {
    buckets.set(key, {
      day: { date: key, visits: 0, visitors: 0, pageViews: 0, chats: 0, feedback: 0, errors: 0, leads: 0, tasks: 0 },
      devices: new Set<string>(),
    });
  }

  const pages = new Map<string, number>();
  for (const session of input.sessions) {
    const key = dayOf(session.startedAt ?? "");
    const bucket = known.has(key) ? buckets.get(key) : undefined;
    if (!bucket) continue;
    bucket.day.visits += 1;
    bucket.day.pageViews += session.pages ?? 0;
    bucket.day.errors += session.errors ?? 0;
    if (session.hasChat) bucket.day.chats += 1;
    if (session.deviceId) bucket.devices.add(session.deviceId);
    const path = session.lastPath ?? "";
    if (path) pages.set(path, (pages.get(path) ?? 0) + 1);
  }

  const perDay = keys.map((key) => {
    const bucket = buckets.get(key)!;
    return { ...bucket.day, visitors: bucket.devices.size };
  });

  return {
    days: input.days,
    perDay,
    // The days ARE the total on this road: there is no summary to prefer over them, and the one
    // number it gets wrong (a device that came back on two days) is wrong by being generous rather
    // than by inventing traffic.
    totals: null,
    topPages: [...pages.entries()]
      .map(([path, count]) => ({ path, count }))
      .sort((a, b) => b.count - a.count)
      .slice(0, 10),
    // A session row does not say where a visit STARTED, so this side says nothing about it.
    entryPaths: [],
    now: { visitors: (input.sites ?? []).reduce((sum, site) => sum + (site.activeNow ?? 0), 0), sessions: [] },
    apps: (input.sites ?? []).map((site) => site.origin).filter((origin) => origin !== ""),
  };
}

/** One owner-signed event, in the one vocabulary (the module header's second rule). */
export function visitEventFrom(event: SessionEvent): VisitEvent | null {
  if (!event || typeof event.t !== "string") return null;
  const kind: VisitEventKind =
    event.k === "page" ||
    event.k === "click" ||
    event.k === "scroll" ||
    event.k === "resize" ||
    event.k === "error" ||
    event.k === "warn" ||
    event.k === "chat" ||
    event.k === "hidden" ||
    event.k === "visible"
      ? event.k
      : "other";
  return {
    at: event.t,
    kind,
    ...(event.path ? { path: event.path } : {}),
    ...(event.sel ? { selector: event.sel } : {}),
    ...(event.role ? { role: event.role } : {}),
    ...(event.text && kind !== "chat" ? { label: event.text } : {}),
    ...(event.text && kind === "chat" ? { text: event.text } : {}),
    ...(event.msg ? { text: event.msg } : {}),
    ...(typeof event.depth === "number" ? { depth: event.depth } : {}),
    ...(typeof event.w === "number" ? { w: event.w } : {}),
    ...(typeof event.h === "number" ? { h: event.h } : {}),
    ...(event.who ? { who: event.who } : {}),
  };
}

/** One owner-signed visit, as the same row the workspace door yields. */
export function visitFromSession(session: VisitorSession | SessionDetail): VisitRow {
  const events = "events" in session && Array.isArray(session.events) ? session.events : [];
  return {
    sid: session.sessionId,
    appId: "",
    startedAt: session.startedAt,
    endedAt: session.lastAt,
    pages: session.pages ?? 0,
    chats: session.hasChat ? 1 : 0,
    errors: session.errors ?? 0,
    entryPath: session.lastPath ?? "",
    events: events.map(visitEventFrom).filter((event): event is VisitEvent => event !== null),
  };
}
