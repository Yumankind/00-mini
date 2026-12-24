/**
 * ONE ROW PER WEBSITE, AND THEN ONE ROW PER VISITOR — the pure half of the sidebar's two screens.
 *
 * ── TWO SOURCES, AND NEITHER OF THEM IS COMPLETE ───────────────────────────────────────────────
 *
 * The worker's `/sites` and `/sessions` know about TRAFFIC — who is on the site now, how many visits
 * today, which of them threw an error — and know nothing about what the owner has already dealt with.
 * The agent's own `escalations/` folder knows about CONVERSATIONS — who wrote, what they asked for,
 * which items still have nobody's answer on them — and knows nothing about anybody who never typed.
 *
 * So every row here is a merge, and each number has ONE rule about which side answers it:
 *
 * ── WHY IT IS A MERGE AND NOT "WHICHEVER WE HAVE" ──────────────────────────────────────────────
 *
 */
import {
  ACTIVE_WINDOW_MS,
  hostOf,
  isActive,
  needsPerson,
  type Conversation,
  type HandledMarks,
} from "./inbox.js";
import { visitorIdentity, type VisitorIdentity } from "./visitor.js";
import type { SiteRow, VisitorSession } from "../registry/client.js";

/** One website in the sidebar's first screen. */
export interface SiteListRow {
  /** The host, which is also the key: `shop.example`. */
  host: string;
  /** The ORIGIN to ask the wire about (`https://shop.example`), or the host when that is all we have. */
  origin: string;
  activeNow: number;
  sessionsToday: number;
  waiting: number;
  errorsToday: number;
  /** The newest thing known about this site, from either side. Null when neither said. */
  lastAt: string | null;
  /** True when `activeNow` came from the wire rather than from "wrote recently". */
  live: boolean;
}

/**
 * The sites, busiest first.
 *
 * SORTED BY WHAT IS HAPPENING rather than alphabetically: somebody on the site now beats somebody
 * waiting beats the site that was last touched most recently. An owner with nine domains opens this
 * list to find out where to look, and the answer is at the top.
 */
export function siteRows(
  sites: SiteRow[],
  conversations: Conversation[],
  handled: HandledMarks = {},
  now = Date.now(),
): SiteListRow[] {
  const rows = new Map<string, SiteListRow>();
  for (const site of sites) {
    const host = hostOf(site.origin);
    if (!host) continue;
    rows.set(host, {
      host,
      origin: site.origin,
      activeNow: whole(site.activeNow),
      sessionsToday: whole(site.sessionsToday),
      waiting: whole(site.waiting),
      errorsToday: whole(site.errorsToday),
      lastAt: site.lastAt ?? null,
      live: true,
    });
  }

  // What this app holds, per host. `Conversation.origin` is ALREADY a host (`conversationsFrom` runs
  // it through `hostOf`), which is why the wire's origin goes through the same function above: two
  // spellings of one website would be two rows, and the owner would see their shop twice.
  const local = new Map<string, { waiting: number; talking: number; lastAt: string | null }>();
  for (const conversation of conversations) {
    const host = conversation.origin;
    if (!host) continue;
    const entry = local.get(host) ?? { waiting: 0, talking: 0, lastAt: null };
    if (needsPerson(conversation, handled)) entry.waiting += 1;
    if (isActive(conversation, now)) entry.talking += 1;
    if (!entry.lastAt || entry.lastAt < conversation.updatedAt) entry.lastAt = conversation.updatedAt;
    local.set(host, entry);
  }

  for (const [host, entry] of local) {
    const row = rows.get(host);
    if (!row) {
      rows.set(host, {
        host,
        // No origin from the wire: the host IS what we know, and `openSite` asks for it as written.
        // The worker matches on its own stored origin, so a site with no telemetry simply has none.
        origin: host,
        activeNow: entry.talking,
        sessionsToday: 0,
        waiting: entry.waiting,
        errorsToday: 0,
        lastAt: entry.lastAt,
        live: false,
      });
      continue;
    }
    // The local count REPLACES the wire's: the handled marks are here (module header).
    row.waiting = entry.waiting;
    if (entry.lastAt && (!row.lastAt || row.lastAt < entry.lastAt)) row.lastAt = entry.lastAt;
  }

  return [...rows.values()].sort(
    (a, b) =>
      b.activeNow - a.activeNow ||
      b.waiting - a.waiting ||
      compareTime(b.lastAt ?? "", a.lastAt ?? "") ||
      (a.host < b.host ? -1 : a.host > b.host ? 1 : 0),
  );
}

/** A number the wire may have sent as null, a string or nothing at all. Never NaN on a screen. */
function whole(value: unknown): number {
  const n = typeof value === "number" ? value : Number(value);
  return Number.isFinite(n) && n > 0 ? Math.floor(n) : 0;
}

function compareTime(a: string, b: string): number {
  return a < b ? -1 : a > b ? 1 : 0;
}

// ── The visitors of one site ────────────────────────────────────────────────────────────────────

/** The segment over the visitor list. `all` is not a question the wire is asked; the three are local. */
export type VisitorFilter = "all" | "talked" | "person" | "errors";

export const VISITOR_FILTERS: readonly VisitorFilter[] = ["all", "talked", "person", "errors"];

/** One visitor of one website — every session they have had, and whatever they wrote. */
export interface VisitorRow {
  deviceId: string;
  identity: VisitorIdentity;
  /** Newest first, which is also the order the timeline's session segment shows them in. */
  sessions: VisitorSession[];
  /** The freshest thing known about them, from a session or from a message. */
  lastAt: string;
  lastPath: string | null;
  /** They said something to the panel, or sent the owner something. */
  hasChat: boolean;
  /** Something of theirs has nobody's answer on it — the amber dot. */
  needsPerson: boolean;
  /** Errors across all their sessions. */
  errors: number;
  /** True when this app holds a conversation for them; false for a visitor who only browsed. */
  hasConversation: boolean;
  /** The real name or email they gave, when they gave one — it beats the handle on the row. */
  contactName: string | null;
}

/**
 * Sessions + conversations → one row per VISITOR, newest activity first.
 *
 * A VISITOR WITH NO SESSION IS STILL A ROW. That is the whole no-telemetry shape: the `escalations/`
 * folder knows who wrote, and a list that showed only what the worker's sessions route returned would
 * be empty on a site whose owner never turned telemetry on. Their `lastPath` is the page the message
 * carried and their age is the message's.
 *
 */
export function visitorRows(
  sessions: VisitorSession[],
  conversations: Conversation[],
  handled: HandledMarks = {},
): VisitorRow[] {
  const byDevice = new Map<string, { sessions: VisitorSession[]; conversation: Conversation | null }>();
  const reach = (deviceId: string) => {
    const existing = byDevice.get(deviceId);
    if (existing) return existing;
    const made = { sessions: [] as VisitorSession[], conversation: null as Conversation | null };
    byDevice.set(deviceId, made);
    return made;
  };

  for (const session of sessions) {
    if (!session?.deviceId) continue;
    reach(session.deviceId).sessions.push(session);
  }
  for (const conversation of conversations) {
    reach(conversation.deviceId).conversation = conversation;
  }

  const rows: VisitorRow[] = [];
  for (const [deviceId, entry] of byDevice) {
    const ordered = [...entry.sessions].sort((a, b) => compareTime(b.lastAt ?? "", a.lastAt ?? ""));
    const newest = ordered[0] ?? null;
    const conversation = entry.conversation;
    const lastAt = laterOf(newest?.lastAt ?? null, conversation?.updatedAt ?? null) ?? "";
    rows.push({
      deviceId,
      identity: visitorIdentity(deviceId),
      sessions: ordered,
      lastAt,
      lastPath: newest?.lastPath ?? conversation?.page ?? null,
      // A CHAT IS EITHER SIDE SAYING SO. The session's flag is the panel having been used on the
      // website; a conversation in this app is a message that reached the owner, which is a stronger
      // fact about the same visitor and must not be lost when telemetry is off.
      hasChat: Boolean(ordered.some((s) => s.hasChat) || conversation),
      // NEEDS A PERSON IS THE LOCAL ANSWER where there is a conversation (the handled marks are here),
      // and the session's own flag otherwise — a visitor whose item this app has not drained yet.
      needsPerson: conversation
        ? needsPerson(conversation, handled)
        : ordered.some((s) => s.hasOpenInbox === true),
      errors: ordered.reduce((sum, s) => sum + (typeof s.errors === "number" ? s.errors : 0), 0),
      hasConversation: Boolean(conversation),
      contactName: conversation?.contact?.name ?? conversation?.contact?.email ?? null,
    });
  }

  return rows.sort((a, b) => compareTime(b.lastAt, a.lastAt) || (a.deviceId < b.deviceId ? -1 : 1));
}

function laterOf(a: string | null, b: string | null): string | null {
  if (!a) return b;
  if (!b) return a;
  return a > b ? a : b;
}

/** The segment. `all` keeps everything; the other three are the three markers on a row. */
export function filterVisitors(rows: VisitorRow[], filter: VisitorFilter): VisitorRow[] {
  if (filter === "all") return rows;
  if (filter === "talked") return rows.filter((row) => row.hasChat);
  if (filter === "person") return rows.filter((row) => row.needsPerson);
  return rows.filter((row) => row.errors > 0);
}

/**
 * Is this visitor on the site right now?
 *
 */
export function visitorActive(row: Pick<VisitorRow, "lastAt">, now = Date.now()): boolean {
  const at = Date.parse(row.lastAt);
  return Number.isFinite(at) && now - at < ACTIVE_WINDOW_MS;
}

/** One visitor's row out of a list, for the surfaces that hold a device id rather than a row. */
export function visitorRowFor(rows: VisitorRow[], deviceId: string | null): VisitorRow | null {
  if (!deviceId) return null;
  return rows.find((row) => row.deviceId === deviceId) ?? null;
}

/**
 * A page of sessions into the list the screen is holding — newest first, one row per `sessionId`.
 *
 * THE NEW COPY WINS, always: a held poll hands back a session that was already on screen because it has
 * DONE something since (another page, another click, an error), and the whole reason the request was
 * held open is that changed row. Keeping the first copy would make the list update by growing only.
 *
 * It is a merge rather than an append because the cursor is thrown away whenever the question changes
 * (`state/sites.ts`) — so the first page after a filter change is a page this screen mostly already
 * has, and appending it would show every visitor twice.
 */
export function mergeSessions(existing: VisitorSession[], incoming: VisitorSession[]): VisitorSession[] {
  const byId = new Map<string, VisitorSession>();
  for (const session of existing) if (session?.sessionId) byId.set(session.sessionId, session);
  for (const session of incoming) if (session?.sessionId) byId.set(session.sessionId, session);
  return [...byId.values()].sort(
    (a, b) => compareTime(b.lastAt ?? "", a.lastAt ?? "") || (a.sessionId < b.sessionId ? -1 : 1),
  );
}
