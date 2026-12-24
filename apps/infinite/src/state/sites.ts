/**
 * ── THE POLL TURNS ONLY WHILE A SITE'S LIST IS ON SCREEN ───────────────────────────────────────
 *
 * Unlike the inbox drain — which is the APP's lifetime because a drained item must never be lost — this
 * one is a VIEW's lifetime, and that is not an inconsistency: `/sessions` delivers nothing. Nothing is
 * marked, nothing is consumed, and a page nobody asked for is a page nobody misses. So it starts when a
 * site is opened, stops when the sidebar goes back, and holds exactly one request at a time through the
 * same `createLiveDrain` the drain uses — one held request is one held connection, and a screen that
 * stacked them would keep four open against a worker that answers in 25 seconds.
 *
 * ── THE CURSOR BELONGS TO THE QUESTION ─────────────────────────────────────────────────────────
 *
 * `since` means "what is new since the page I already have", so it is thrown away whenever the QUESTION
 * changes — another site, or another segment. The segment is applied here in the browser, but the wire
 * has a `limit`: a first page assembled for "all" can be sixty visitors who never typed, and applying
 * "Talked" to it would show an empty list for a site with plenty. Asking again from the beginning is
 * the correct answer to a different question. The rows already on screen are KEPT and merged
 * (`mergeSessions`), so the reset is not a flash of nothing.
 */
import { computed, ref, watch } from "vue";
import { createLiveDrain, HOLD_SECONDS, type LiveDrain } from "../lib/inbox-live.js";
import {
  filterVisitors,
  mergeSessions,
  siteRows,
  visitorRowFor,
  visitorRows,
  type SiteListRow,
  type VisitorFilter,
  type VisitorRow,
} from "../lib/sites.js";
import { hostOf } from "../lib/inbox.js";
import type { ErrorRow, SessionDetail, SiteRow, VisitorSession } from "../registry/client.js";
import { isClaimed, registryClient, registryConversations } from "./registry.js";
import { inboxHandled } from "./website-thread.js";
import { soundFor } from "./notifications.js";

/** How many visits one page of the list asks for. Enough for a busy morning, small enough to hold. */
export const SESSIONS_PAGE = 60;

const sitesValue = ref<SiteRow[]>([]);
const sitesAsked = ref(false);
const openOrigin = ref<string | null>(null);
const filterValue = ref<VisitorFilter>("all");
const sessionsValue = ref<VisitorSession[]>([]);
const sessionsCursor = ref<string | null>(null);
const sessionBodies = ref<Record<string, SessionDetail>>({});
const errorsValue = ref<ErrorRow[]>([]);
const errorsBusy = ref(false);
/** Every signature this browser has been handed. The first page fills it and makes no sound. */
const knownSignatures = new Set<string>();
let signaturesSeen = false;
const telemetryOff = ref(false);
const listening = ref(false);
/** Device ids whose sessions have already been asked for out of band (⌘K, a toast, a task card). */
const fetchedForDevice = new Set<string>();

let live: LiveDrain | null = null;

// ── What the screens read ───────────────────────────────────────────────────────────────────────

/** Which website the sidebar is showing the visitors of. Null is the list of websites. */
export const siteOpen = computed(() => openOrigin.value);
export const siteOpenHost = computed(() => (openOrigin.value ? hostOf(openOrigin.value) : null));

/**
 * THE FULL ORIGIN FOR A WEBSITE, WHICH IS NOT ALWAYS WHAT THE SIDEBAR HAD (found live, 2026-09-12).
 *
 * A site row is a MERGE, and its two halves spell a website differently: the wire sends
 * `https://shop.example`, while the agent's own `escalations/` folder only ever knew the HOST
 *. So a row drawn before `/sites` has
 * answered — the first second after a reload, or for ever with the module dark — carries `shop.example`,
 * and `?origin=shop.example` matches nothing at a worker that stored an origin.
 *
 * On screen that was a site with five visitors opening as a site with three, silently: the three were
 * the conversations, the two missing ones had only ever browsed, and nothing said anything was wrong.
 *
 * So the open site is remembered as whatever the row had, and the ORIGIN THE WIRE IS ASKED FOR is
 * resolved against the sites table on every request. A row that was a bare host becomes a full origin
 * the moment `/sites` answers, and the watch below notices and asks again from the beginning.
 */
export function originForSite(value: string | null): string | null {
  if (!value) return null;
  const host = hostOf(value);
  const known = sitesValue.value.find((site) => hostOf(site.origin) === host);
  return known?.origin ?? value;
}
export const visitorFilter = computed(() => filterValue.value);
export const siteErrors = computed(() => errorsValue.value);
export const siteErrorsBusy = computed(() => errorsBusy.value);
export const sitesTelemetryOff = computed(() => telemetryOff.value);
/** True while the held poll for the open site is turning — the pulsing dot on the list's heading. */
export const sitesListening = computed(() => listening.value);

/**
 * The websites, merged from the wire and from what this agent holds on its own disk.
 *
 * `Date.now()` is read INSIDE the computed for the reason `WebsiteSection.vue` records: a sidebar on a
 * timer of its own would repaint every second to age a row by a minute, and every drain, reply and open
 * repaints it anyway — which are the moments the numbers actually change.
 */
export const siteList = computed<SiteListRow[]>(() =>
  siteRows(sitesValue.value, registryConversations.value, inboxHandled.value, Date.now()),
);

/** Every visitor of the open site, newest activity first, before the segment is applied. */
export const siteVisitors = computed<VisitorRow[]>(() => {
  const host = siteOpenHost.value;
  const sessions = host ? sessionsValue.value.filter((s) => hostOf(s.origin) === host) : [];
  const conversations = host ? registryConversations.value.filter((c) => c.origin === host) : [];
  return visitorRows(sessions, conversations, inboxHandled.value);
});

/** What the list draws: the segment applied. */
export const siteVisitorsFiltered = computed<VisitorRow[]>(() => filterVisitors(siteVisitors.value, filterValue.value));

/** How many of each the segment would keep, so a chip can be disabled rather than lead nowhere. */
export const visitorCounts = computed(() => {
  const rows = siteVisitors.value;
  return {
    all: rows.length,
    talked: rows.filter((r) => r.hasChat).length,
    person: rows.filter((r) => r.needsPerson).length,
    errors: rows.filter((r) => r.errors > 0).length,
  };
});

/**
 * One visitor's sessions, wherever the timeline was opened from.
 *
 * It reads the WHOLE session list rather than the open site's, because a conversation opened from ⌘K,
 * from a toast or from a task card has no site open behind it — and a timeline that showed no journey
 * in those three places while showing one in the sidebar would be a different component depending on
 * how you got to it.
 */
export function sessionsForDevice(deviceId: string | null): VisitorSession[] {
  if (!deviceId) return [];
  return sessionsValue.value
    .filter((session) => session.deviceId === deviceId)
    .sort((a, b) => ((b.lastAt ?? "") > (a.lastAt ?? "") ? 1 : -1));
}

/** One fetched session body, or null while it is on its way (or for ever, with the module off). */
export function sessionBody(sessionId: string | null): SessionDetail | null {
  if (!sessionId) return null;
  return sessionBodies.value[sessionId] ?? null;
}

export function visitorRowOf(deviceId: string | null): VisitorRow | null {
  return visitorRowFor(siteVisitors.value, deviceId);
}

// ── The sites ───────────────────────────────────────────────────────────────────────────────────

/**
 * Ask the worker which websites this app has been seen on.
 *
 */
export async function refreshSites(): Promise<void> {
  const api = registryClient();
  if (!api || !isClaimed.value) return;
  sitesAsked.value = true;
  const result = await api.listSites();
  if (!result.ok) {
    telemetryOff.value = true;
    return;
  }
  telemetryOff.value = false;
  sitesValue.value = result.value.sites;
}

/** Whether the sites have been asked for at all, for a screen that would rather not say "none" first. */
export const sitesAskedOnce = computed(() => sitesAsked.value);

/**
 * ASK WHEN THE APP IS CLAIMED, AND NOT ONE SECOND BEFORE — a watch and not an `if`.
 *
 * The same shape `startInboxWatch` has, for the same reason and after the same live finding: App.vue's
 * mount runs before the claim, so a bare `refreshSites()` at mount asks while `isClaimed` is still
 * false, returns having asked nothing, and is never asked again. The sidebar then draws its rows off
 * the `escalations/` folder alone — which LOOKS right (it is the honest no-telemetry shape) and is
 * quietly wrong: "1 person on the site now" where the worker said two, and no visits or errors at all.
 * Found live, 2026-09-12. The claim can also land while the app is open, which is
 * exactly the case this watch covers.
 *
 * It is a watch and NOT a loop: the numbers on those rows are "today", the rows repaint on every drain
 * anyway because `siteList` is a computed over the conversations, and a held request for the life of
 * the app would be a connection held open for a number that changes by the hour.
 */
export function startSitesWatch(): () => void {
  const stop = watch(
    isClaimed,
    (claimed) => {
      if (claimed) void refreshSites();
    },
    { immediate: true },
  );
  /**
   * A SITE OPENED UNDER A BARE HOST BECOMES A SITE OPENED UNDER ITS ORIGIN (`originForSite` says why).
   *
   * The cursor goes with it: a cursor answers "what is new since the page I already have", and the page
   * this one came from was a page for a question the worker did not understand — which is to say, no
   * page at all. Same rule as the segment's.
   */
  const stopUpgrade = watch(
    () => originForSite(openOrigin.value),
    (now, before) => {
      if (!openOrigin.value || !now || now === before) return;
      sessionsCursor.value = null;
      startSessionsPoll();
    },
  );
  return () => {
    stop();
    stopUpgrade();
    stopSessionsPoll();
  };
}

// ── Opening one ─────────────────────────────────────────────────────────────────────────────────

/**
 * Show one website's visitors, and start listening for changes to them.
 *
 * Idempotent on the origin: pressing the row that is already open must not throw the list away and ask
 * again, because the commonest way to press it twice is a phone drawer closing over a finger.
 */
export function openSite(origin: string): void {
  if (openOrigin.value === origin) return;
  openOrigin.value = origin;
  filterValue.value = "all";
  sessionsCursor.value = null;
  startSessionsPoll();
}

/** Back to the list of websites. The poll stops with the view it belongs to. */
export function closeSite(): void {
  openOrigin.value = null;
  stopSessionsPoll();
}

/**
 * The segment, and the cursor it invalidates (module header).
 *
 * The rows already on screen are kept — `mergeSessions` puts the re-read page over them rather than
 * beside them — so what a person sees is the list they were looking at, filtered, filling in.
 */
export function setVisitorFilter(filter: VisitorFilter): void {
  if (filterValue.value === filter) return;
  filterValue.value = filter;
  sessionsCursor.value = null;
  if (openOrigin.value) startSessionsPoll();
}

// ── The held poll ───────────────────────────────────────────────────────────────────────────────

/**
 * One page of the open site's visits. `false` for any refusal, which is all the loop needs to know.
 *
 * A REFUSAL IS NOT AN EMPTY LIST: the rows stay exactly as they are and the loop backs off to its quiet
 * minute (`createLiveDrain`). A website whose owner walked into a lift must not appear to have lost
 * every visitor it had.
 */
async function pullSessions(wait: number): Promise<boolean> {
  const api = registryClient();
  const origin = openOrigin.value;
  const ask = originForSite(origin);
  if (!api || !origin || !ask) return false;
  const result = await api.listSessions({
    origin: ask,
    since: sessionsCursor.value,
    limit: SESSIONS_PAGE,
    ...(wait ? { wait } : {}),
  });
  if (!result.ok) {
    telemetryOff.value = true;
    return false;
  }
  telemetryOff.value = false;
  // The origin may have changed while the request was held open — a person pressing Back and then
  // another site inside twenty-five seconds is ordinary. The page belongs to the question that was
  // asked, so it is dropped rather than merged into somebody else's list.
  if (openOrigin.value !== origin) return true;
  if (result.value.sessions.length) {
    sessionsValue.value = mergeSessions(sessionsValue.value, result.value.sessions);
  }
  sessionsCursor.value = result.value.cursor ?? sessionsCursor.value;
  return true;
}

export function startSessionsPoll(hold = HOLD_SECONDS): void {
  stopSessionsPoll();
  live = createLiveDrain({ drain: (wait) => pullSessions(wait), hold });
  live.start();
  listening.value = true;
}

export function stopSessionsPoll(): void {
  live?.stop();
  live = null;
  listening.value = false;
}

/**
 * One visitor's sessions, asked for ONCE, for a timeline opened from somewhere with no site behind it.
 *
 * The wire has no "sessions for this device" route, so this is the site's own page — which is the page
 * the sidebar would have fetched anyway, and which the store then holds for every other visitor of that
 * site as well. Marked per device rather than per site so a visitor whose site genuinely has nothing
 * costs exactly one request for the life of the tab.
 */
export async function ensureSessionsFor(deviceId: string, origin: string | null): Promise<void> {
  if (!deviceId || fetchedForDevice.has(deviceId)) return;
  if (sessionsForDevice(deviceId).length) return;
  const api = registryClient();
  // Resolved the same way the poll's is: the caller usually has a `Conversation.origin`, which is a
  // HOST and not what the worker stored (`originForSite`).
  const ask = originForSite(origin);
  if (!api || !ask) return;
  fetchedForDevice.add(deviceId);
  const result = await api.listSessions({ origin: ask, limit: SESSIONS_PAGE });
  if (!result.ok) {
    telemetryOff.value = true;
    return;
  }
  telemetryOff.value = false;
  if (result.value.sessions.length) sessionsValue.value = mergeSessions(sessionsValue.value, result.value.sessions);
}

/**
 * One session's whole journey, fetched once and then held.
 *
 * CACHED FOR THE LIFE OF THE TAB and never re-read: a session's events are a record of something that
 * already happened, and the only part of it that can still change is the tail of a visit that is still
 * turning — which the list's own `lastAt` already reports. Re-reading it every time somebody switched
 * segments would be a request per press for a list that cannot have changed.
 */
export async function loadSession(sessionId: string): Promise<SessionDetail | null> {
  if (!sessionId) return null;
  const held = sessionBodies.value[sessionId];
  if (held) return held;
  const api = registryClient();
  if (!api) return null;
  const result = await api.getSession(sessionId);
  if (!result.ok) {
    telemetryOff.value = true;
    return null;
  }
  telemetryOff.value = false;
  sessionBodies.value = { ...sessionBodies.value, [sessionId]: result.value };
  return result.value;
}

// ── The errors ──────────────────────────────────────────────────────────────────────────────────

/**
 * The error signatures, newest first. Asked for by the Errors pane when it opens, and by its Refresh.
 *
 * A SIGNATURE NOBODY HAS SEEN BEFORE MAKES A SOUND (2026-09-12). Not every answer, and not the first
 * one: the first page is a catalogue of everything that has ever broken on the owner's sites, and a
 * tone for it would fire the moment somebody opened the pane. `knownSignatures` is filled from that
 * first page in silence, and from then on a hash that is not in it is something that started
 * breaking WHILE the person had the app open — which is the whole of what `error` is for.
 *
 * `soundFor` still decides whether it is heard: `error` is one of the two that may speak into a tab
 * somebody is looking at, and still nothing while they are typing.
 */
export async function refreshErrors(): Promise<void> {
  const api = registryClient();
  if (!api) return;
  errorsBusy.value = true;
  try {
    const result = await api.listErrors({ limit: 100 });
    if (!result.ok) {
      telemetryOff.value = true;
      return;
    }
    telemetryOff.value = false;
    errorsValue.value = [...result.value].sort((a, b) => ((b.lastAt ?? "") > (a.lastAt ?? "") ? 1 : -1));
    const fresh = result.value.filter((row) => !knownSignatures.has(row.hash));
    for (const row of result.value) knownSignatures.add(row.hash);
    if (fresh.length && signaturesSeen) soundFor("error");
    signaturesSeen = true;
  } finally {
    errorsBusy.value = false;
  }
}

/**
 * NOT SPLIT BY SITE, and the pane says so rather than pretending.
 *
 * `GET /errors` is per APP and its rows carry no origin of their own — `lastPath` is a path, and two
 * sites both have a `/pricing`. So the Errors pane opened from one site's list shows the app's errors
 * whole, and its heading names the app. Splitting them would mean guessing, and a signature filed under
 * the wrong website is worse than one filed under all of them.
 */

/** Test seam, and the day a person clears the browser. */
export function resetSitesState(): void {
  sitesValue.value = [];
  sitesAsked.value = false;
  openOrigin.value = null;
  filterValue.value = "all";
  sessionsValue.value = [];
  sessionsCursor.value = null;
  sessionBodies.value = {};
  errorsValue.value = [];
  errorsBusy.value = false;
  knownSignatures.clear();
  signaturesSeen = false;
  telemetryOff.value = false;
  fetchedForDevice.clear();
  stopSessionsPoll();
}
