/**
 * THE STATS MODE AS STATE — which road the numbers come down, and what is on screen while they do.
 *
 * ── ONE PAGE, THREE ROADS, AND THE GATE IS NEVER A GUESS ───────────────────────────────────────
 *
 * The two facts it decides on are read from the stores that already own them (`activateWorkspaceId`
 * and `isClaimed`) rather than fetched again, for the reason `commsGate` gives: two readings of one
 * entitlement is how a card and a pane come to disagree in front of somebody.
 *
 * THE WORKSPACE WINS WHERE BOTH ARE TRUE. It is the wider answer (every site of the workspace, not
 * only the one this browser claimed) and it is the one carrying feedback and entry paths, so an
 * owner who connects a workspace should see MORE rather than the same page with a different shape.
 *
 * ── NOTHING HERE POLLS ─────────────────────────────────────────────────────────────────────────
 *
 * Unlike the sites sidebar (a held request while a list is open) and the comms inbox (a tick while
 * the mode is open), this page is read when it is opened and when the person presses refresh or
 * changes the period, and never on its own. A chart of the last thirty days does not change while
 * somebody reads it, and a request a minute for one that does not is a request nobody asked for.
 */
import { computed, ref } from "vue";
import { t } from "../i18n/i18n.js";
import {
  fetchConversationJourney,
  fetchSiteFeedback,
  fetchSiteSession,
  fetchSiteSessions,
  fetchSiteStats,
} from "../lib/site-api.js";
import { OverblastApiError } from "../lib/overblast-api.js";
import {
  readFeedback,
  readJourney,
  readSiteStats,
  readVisitDetail,
  readVisitRows,
  statsFromOwnerReads,
  visitFromSession,
  type FeedbackRow,
  type SiteStats,
  type VisitEvent,
  type VisitRow,
} from "../lib/site-stats.js";
import { relayOrigin } from "../mac/config.js";
import { activateWorkspaceId, refreshFacts } from "./activate-brain.js";
import { overblastSessionJwt } from "./overblast-account.js";
import { isClaimed, registryClient } from "./registry.js";

/** How many visits one page of the list asks for. `state/sites.ts`'s own number, for its reasons. */
export const VISITS_PAGE = 60;

/** The period the page opens on. Seven days is a week, which is the question people actually ask. */
export const DEFAULT_STATS_DAYS = 7;

export type StatsSource = "workspace" | "owner" | "none";

const days = ref(DEFAULT_STATS_DAYS);
const stats = ref<SiteStats | null>(null);
const visits = ref<VisitRow[]>([]);
const feedback = ref<FeedbackRow[]>([]);
const loading = ref(false);
const failure = ref<string | null>(null);
const openSid = ref<string | null>(null);
const detail = ref<VisitRow | null>(null);
const detailLoading = ref(false);
/** When the feedback was last read, so a thread opening in the inbox does not re-read it every time. */
let feedbackAt = 0;

export const statsDays = computed(() => days.value);
export const siteStats = computed(() => stats.value);
export const siteVisits = computed(() => visits.value);
export const siteFeedback = computed(() => feedback.value);
export const statsLoading = computed(() => loading.value);
export const statsError = computed(() => failure.value);
export const openVisitId = computed(() => openSid.value);
export const openVisitDetail = computed(() => detail.value);
export const openVisitLoading = computed(() => detailLoading.value);

/** Which of the three roads this browser is on. See the module header. */
export const statsSource = computed<StatsSource>(() =>
  activateWorkspaceId.value ? "workspace" : isClaimed.value ? "owner" : "none",
);

/** How long the feedback stays good enough not to be asked for again. */
export const FEEDBACK_FRESH_MS = 60_000;

// ── Opening the mode ────────────────────────────────────────────────────────────────────────────

/**
 * The mode was opened: make sure the facts are current, then read whichever road applies.
 *
 * THE FACTS ARE REFRESHED FIRST, for `openCommsInbox`'s reason: a person can reach `/stats` on a
 * fresh tab, from a bookmark, before anything has opened the activation modal, and the gate would
 * then read facts that are all false and draw the paywall over a connected workspace.
 */
export async function openSiteStats(): Promise<void> {
  await refreshFacts().catch(() => {
    /* a facts read that failed leaves the gate where it was; the panel says what is missing */
  });
  await loadSiteStats();
}

export function setStatsDays(next: number): void {
  if (days.value === next) return;
  days.value = next;
  // The visits are NOT thrown away: they are the last true answer this browser had and the list
  // under the chart would otherwise blink empty for as long as the read takes.
  void loadSiteStats();
}

/** Read everything the open road can answer. A refusal replaces nothing that is already on screen. */
export async function loadSiteStats(): Promise<void> {
  const source = statsSource.value;
  if (source === "none" || loading.value) return;
  loading.value = true;
  failure.value = null;
  try {
    if (source === "workspace") await loadFromWorkspace();
    else await loadFromOwner();
  } catch (err) {
    failure.value = sentence(err);
  } finally {
    loading.value = false;
  }
}

async function loadFromWorkspace(): Promise<void> {
  const cid = activateWorkspaceId.value;
  if (!cid) return;
  const jwt = await overblastSessionJwt();
  const origin = relayOrigin();
  stats.value = readSiteStats(await fetchSiteStats(origin, jwt, cid, days.value), days.value);
  // THE THREE READS ARE SEPARATE AWAITS AND THE LAST TWO ARE ALLOWED TO FAIL ALONE. A worker that
  // serves the summary and not yet the visits is a worker being built in parallel with this screen,
  // and a page that showed nothing because one of three doors is not up yet would be wrong about the
  // two that are.
  try {
    visits.value = readVisitRows(await fetchSiteSessions(origin, jwt, cid, VISITS_PAGE));
  } catch {
    /* the chart above it is still true */
  }
  await ensureSiteFeedback(true).catch(() => {
    /* same */
  });
}

async function loadFromOwner(): Promise<void> {
  const api = registryClient();
  if (!api) return;
  const [sites, sessions] = await Promise.all([api.listSites(), api.listSessions({ limit: VISITS_PAGE })]);
  if (!sites.ok && !sessions.ok) {
    failure.value = sessions.message;
    return;
  }
  const rows = sessions.ok ? sessions.value.sessions : [];
  visits.value = rows.map((session) => visitFromSession(session));
  stats.value = statsFromOwnerReads({
    sessions: rows,
    ...(sites.ok ? { sites: sites.value.sites } : {}),
    days: days.value,
    now: Date.now(),
  });
  // The owner-signed road has no feedback door of its own: what a visitor pointed at arrives in this
  // agent's own inbox (`lib/inbox.ts::elementOf`), which is the Inbox tab's list and not this page's.
  feedback.value = [];
}

/**
 * THE FEEDBACK, READ ONCE AND SHARED.
 *
 * Two screens want it: the Stats page's own section, and the workspace inbox, where a visitor's
 * feedback is shown inside the thread it belongs to. So it is read here rather than in either of
 * them, and a thread being opened does not re-read a list that came back a moment ago.
 */
export async function ensureSiteFeedback(force = false): Promise<FeedbackRow[]> {
  const cid = activateWorkspaceId.value;
  if (!cid) return [];
  if (!force && feedback.value.length && Date.now() - feedbackAt < FEEDBACK_FRESH_MS) return feedback.value;
  const jwt = await overblastSessionJwt();
  feedback.value = readFeedback(await fetchSiteFeedback(relayOrigin(), jwt, cid));
  feedbackAt = Date.now();
  return feedback.value;
}

// ── One visit ───────────────────────────────────────────────────────────────────────────────────

/**
 * Open a visit's timeline. The row already on screen is shown while its events are on their way, so
 * the drawer opens with the visit's own header rather than with a spinner where a header goes.
 */
export async function openVisit(sid: string): Promise<void> {
  if (openSid.value === sid) {
    closeVisit();
    return;
  }
  openSid.value = sid;
  detail.value = visits.value.find((visit) => visit.sid === sid) ?? null;
  detailLoading.value = true;
  try {
    if (statsSource.value === "workspace") {
      const cid = activateWorkspaceId.value;
      if (!cid) return;
      const jwt = await overblastSessionJwt();
      const read = readVisitDetail(await fetchSiteSession(relayOrigin(), jwt, cid, sid));
      if (read && openSid.value === sid) detail.value = read;
      return;
    }
    const api = registryClient();
    if (!api) return;
    const read = await api.getSession(sid);
    if (read.ok && openSid.value === sid) detail.value = visitFromSession(read.value);
  } catch (err) {
    // The drawer keeps the row it opened with; the sentence goes where the page's own errors go.
    failure.value = sentence(err);
  } finally {
    detailLoading.value = false;
  }
}

export function closeVisit(): void {
  openSid.value = null;
  detail.value = null;
  detailLoading.value = false;
}

// ── One conversation's journey, for the inbox ───────────────────────────────────────────────────

/**
 * The visitor's timeline behind one webchat thread.
 *
 * It lives here rather than in `state/comms-inbox.ts` because it is a WEBSITE door like the other
 * five, read with the same credential against the same worker. The inbox asks for it and decides
 * what to do with a refusal; this only fetches and shapes.
 */
export async function fetchJourneyFor(conversationId: string): Promise<VisitEvent[]> {
  const cid = activateWorkspaceId.value;
  if (!cid) return [];
  const jwt = await overblastSessionJwt();
  return readJourney(await fetchConversationJourney(relayOrigin(), jwt, cid, conversationId));
}

// ── Saying why ──────────────────────────────────────────────────────────────────────────────────

function sentence(err: unknown): string {
  if (err instanceof OverblastApiError) return err.message;
  if (err instanceof Error && /not signed in/i.test(err.message)) return err.message;
  return t("That could not be read. Your workspace may be unreachable from here.");
}

/** Test seam: the module as a browser that has never opened the mode. */
export function resetSiteStats(): void {
  days.value = DEFAULT_STATS_DAYS;
  stats.value = null;
  visits.value = [];
  feedback.value = [];
  loading.value = false;
  failure.value = null;
  openSid.value = null;
  detail.value = null;
  detailLoading.value = false;
  feedbackAt = 0;
}
