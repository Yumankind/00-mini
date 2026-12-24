/**
 * WHY A STORE AND NOT THREE COMPONENTS' LOCALS, for the same reason `state/move.ts` is one: half of
 * this flow happens somewhere else. The ref is pasted into a website in another tab, on another
 * machine, possibly by another person; the registration happens in a stranger's browser; the claim
 * arrives back here as a query string minutes or days later. So what this browser knows — its ref,
 * its link key's public half, which app the ref became, whether it is claimed — lives here, is read
 * from IndexedDB on open, and survives every reload in between.
 *
 * THE DRAIN IS THE APP'S LIFETIME, AND THE RULE IT USED TO CARRY IS NOW SOMEWHERE ELSE (2026-09-11).
 *
 */
import { computed, ref, shallowRef, watch } from "vue";
import { encodeDataSite } from "../../embed/src/site-config.js";
import { agent } from "./agent.js";
import {
  createRegistryClient,
  type AppCard,
  type InboxItem,
  type OriginRow,
  type PushRow,
  type Refusal,
  type RegistryClient,
  type RegistryResult,
  type Retention,
  type SettableOriginStatus,
} from "../registry/client.js";
import {
  conversationsFrom,
  FREE_RETENTION_HOURS,
  openedStamp,
  unreadConversations,
  withoutReply,
  withReply,
  type Conversation,
  type OpenedStamps,
} from "../lib/inbox.js";
import type { AgentFs } from "@00/agent-fs";
import { DEFAULT_WORKSPACE } from "@00/agent-runtime";
import { createLiveDrain, createPresenceBeacon, HOLD_SECONDS, type Beacon, type LiveDrain } from "../lib/inbox-live.js";
import { INBOX_OPENED_KEY, kvGet, kvSet } from "../lib/kv.js";
import { fileEscalation, readEscalations, recordReply, recordTaskId } from "../registry/escalations.js";
import { taskFromInboxItem } from "../registry/website-tasks.js";
import { refreshTasks } from "./tasks.js";
import { LinkKeyUnavailable, linkIdentity, linkKeyPossible, signWithLinkKey } from "../registry/link-key.js";
import { buildPublicBundle, PUBLIC_BUNDLE_CONTENT_TYPE, type BuildResult } from "../registry/public-bundle.js";
import { subscribeThisBrowser } from "../registry/push.js";
import { embedSnippet, ownRef, readAppMemo, writeAppMemo, type RegistryAppMemo } from "../registry/ref.js";

// ── What this browser knows about itself ────────────────────────────────────────────────────────

const refValue = ref<string | null>(null);
const linkPub = ref<string | null>(null);
const memo = ref<RegistryAppMemo | null>(null);
const card = shallowRef<AppCard | null>(null);
const origins = ref<OriginRow[]>([]);
const inboxItems = ref<InboxItem[]>([]);
const pushRows = ref<PushRow[]>([]);
const pushSending = ref(false);
const busy = ref(false);
const failure = ref<Refusal | null>(null);
const notice = ref<string | null>(null);
const cursor = ref<string | null>(null);
const keyRefused = ref<string | null>(null);
const loaded = ref(false);
const retentionTier = ref<Retention>("free");
const retentionHoursValue = ref<number>(FREE_RETENTION_HOURS);
const opened = ref<OpenedStamps>({});
const inboxPrimed = ref(false);

export const agentRef = computed(() => refValue.value);
export const linkPublicKey = computed(() => linkPub.value);
export const registryApp = computed(() => memo.value);
export const registryCard = computed(() => card.value);
export const registryOrigins = computed(() => origins.value);
export const registryInbox = computed(() => inboxItems.value);
export const registryPush = computed(() => pushRows.value);
export const pushIsSending = computed(() => pushSending.value);
export const registryBusy = computed(() => busy.value);
export const registryError = computed(() => failure.value);
export const registryNotice = computed(() => notice.value);
export const linkKeyRefusal = computed(() => keyRefused.value);
export const registryReady = computed(() => loaded.value);
export const isClaimed = computed(() => memo.value?.status === "claimed");

/**
 * THE CONVERSATIONS — the same items, grouped by the visitor's device (`lib/inbox.ts`).
 *
 * Derived and not stored: two truths about one inbox is one too many, and every writer of
 * `inboxItems` (a drain, a reply, a read of the `escalations/` folder) would otherwise have to
 * remember to regroup.
 */
export const registryConversations = computed<Conversation[]>(() => conversationsFrom(inboxItems.value));
/** Which retention the worker says this app is on, and for how long. Free until it says otherwise. */
export const registryRetention = computed(() => retentionTier.value);
export const registryRetentionHours = computed(() => retentionHoursValue.value);
/** deviceId → the newest thing the person had seen when they last opened that conversation. */
export const inboxOpened = computed<OpenedStamps>(() => opened.value);
/** The badge on Settings: conversations this app holds that nobody has opened since they last grew. */
export const inboxUnread = computed(() => unreadConversations(registryConversations.value, opened.value));
export const inboxUnreadCount = computed(() => inboxUnread.value.length);

/**
 * The VAPID public key as the registry itself names it, for `push.ts` to prefer over the
 * build's env var. `undefined` means no card has been read or the worker predates the field — the
 * two cases that are allowed to fall back; `null` is this host saying it publishes no key.
 */
export const registryVapidKey = computed<string | null | undefined>(() => card.value?.push?.vapidPublicKey);

/** The `<script>` tag a site owner pastes, on THIS app's origin. */
export const snippet = computed(() =>
  refValue.value ? embedSnippet(refValue.value, typeof location === "undefined" ? "" : location.origin) : "",
);

export const readySnippet = computed(() => {
  if (!refValue.value) return "";
  const origin = typeof location === "undefined" ? "" : location.origin;
  if (!linkPub.value) return embedSnippet(refValue.value, origin);
  return embedSnippet(refValue.value, origin, {
    "data-site": encodeDataSite({ version: 1, ref: refValue.value, linkPub: linkPub.value }),
  });
});

function clearBanner(): void {
  failure.value = null;
  notice.value = null;
}

/**
 * Every action funnels its answer through here, so one refusal shape reaches every screen.
 *
 * AWAITED, deliberately: several of the `onOk` bodies write to the agent's filesystem or to
 * IndexedDB, and a caller that reported success before those finished would let a pane close on a
 * claim that was never remembered.
 */
async function absorb<T>(result: RegistryResult<T>, onOk?: (value: T) => void | Promise<void>): Promise<boolean> {
  if (result.ok) {
    failure.value = null;
    await onOk?.(result.value);
    return true;
  }
  failure.value = result;
  return false;
}

/**
 * THE DEMO'S CLIENT — set only by `/demo`, never persisted, and the one seam in this module.
 *
 * `/demo` draws the REAL owner components over an in-memory fake of
 * the worker (`src/demo/fake-registry.ts`). Those components read `state/sites.ts`, which reads this
 * module's client and this module's `isClaimed` — so without a seam the demo would have to fork four
 * components and a store, which is how a demo stops demonstrating the product.
 *
 * WHAT IT MAY NOT DO, and does not: it never calls `writeAppMemo`. The memo on disk is what makes
 * this browser's agent believe it has been claimed, and a demo page that wrote one would leave the
 * real Website pane claiming an app that never existed. Everything below is in memory, for this tab,
 * and `useDemoRegistry(null)` puts back exactly what was there — which `DemoPage.vue` does on the way
 * off the page, so walking from `/demo` to `/app` without a reload finds the truth.
 */
let demoClient: RegistryClient | null = null;
let memoBeforeDemo: RegistryAppMemo | null = null;

export function useDemoRegistry(next: { client: RegistryClient; appId: string; origin: string } | null): void {
  if (next) {
    if (!demoClient) memoBeforeDemo = memo.value;
    demoClient = next.client;
    memo.value = { appId: next.appId, status: "claimed", origin: next.origin, claimedAt: new Date().toISOString() };
    return;
  }
  if (!demoClient) return;
  demoClient = null;
  memo.value = memoBeforeDemo;
  memoBeforeDemo = null;
  // The lists the demo filled are this tab's memory of somebody else's website: they have no business
  // surviving into the app's own Inbox.
  inboxItems.value = [];
  cursor.value = null;
}

function client(): RegistryClient | null {
  if (demoClient) return demoClient;
  const appId = memo.value?.appId;
  if (!appId) return null;
  return createRegistryClient({ appId, sign: (message) => signWithLinkKey(message) });
}

/**
 * THE SIGNED CLIENT, for the one other store that talks to this app's own registry (`state/sites.ts`).
 *
 */
export function registryClient(): RegistryClient | null {
  return client();
}

/**
 * Read what this origin holds and mint what it does not: the ref (offline, no server call) and the
 * link keypair. Called when the website pane opens, never during boot — an agent that is never put
 * on a website should not mint a key it will never use.
 */
export async function loadRegistry(): Promise<void> {
  clearBanner();
  refValue.value = await ownRef();
  memo.value = await readAppMemo();
  // The read marks come with it, so the Inbox tab knows what has been opened before it draws a row.
  await primeRegistry();
  if (!linkKeyPossible()) {
    keyRefused.value = new LinkKeyUnavailable().message;
    loaded.value = true;
    return;
  }
  try {
    linkPub.value = (await linkIdentity()).publicKeyB64u;
    keyRefused.value = null;
  } catch (err) {
    keyRefused.value = err instanceof Error ? err.message : "This browser could not hold a link key.";
  }
  loaded.value = true;
  if (memo.value) await refreshCard();
}

/** The public card — status, whether a bundle is published, and how this origin stands. */
export async function refreshCard(): Promise<void> {
  const api = client();
  if (!api) return;
  const result = await api.getApp();
  await absorb(result, (value) => {
    card.value = value;
    // The card carries the tier too, so the retention line is right before the
    // first drain — which matters on a claimed app whose queue happens to be empty.
    if (value.retention) retentionTier.value = value.retention;
    if (typeof value.retentionHours === "number" && value.retentionHours > 0) retentionHoursValue.value = value.retentionHours;
    if (memo.value && value.status !== memo.value.status) {
      memo.value = { ...memo.value, status: value.status };
      void writeAppMemo(memo.value);
    }
  });
}


export interface ClaimRequest {
  appId: string;
  nonce: string;
  /** The site being claimed, as the admin flow named it. */
  origin: string;
}

/**
 * `/?claim=<appId>&nonce=<nonce>&origin=<origin>` — the link the site's admin flow opens.
 *
 * All three halves are required and none is guessed: the signature is over `appId‖origin‖nonce` and
 * a missing field would produce a signature the worker refuses with no clue as to why. The origin is
 * parsed rather than trusted as a string, so a link carrying `javascript:` or a bare word is dropped
 * here rather than shown to a person as the site they are about to hand an agent to.
 */
export function claimRequestFromQuery(search: string): ClaimRequest | null {
  const params = new URLSearchParams(search);
  const appId = params.get("claim");
  const nonce = params.get("nonce");
  const rawOrigin = params.get("origin");
  if (!appId || !nonce || !rawOrigin) return null;
  let origin: string;
  try {
    const u = new URL(rawOrigin);
    if (u.protocol !== "https:" && u.protocol !== "http:") return null;
    // Lower-cased and stripped to scheme://host[:port], exactly as `normaliseOrigin` stores it —
    // the signature must be over the string the worker holds, not the one the link happened to spell.
    origin = u.origin.toLowerCase();
  } catch {
    return null;
  }
  return { appId, nonce, origin };
}

/** Sign `appId‖origin‖nonce` and post it. On success this browser remembers the app it now owns. */
export async function runClaim(request: ClaimRequest): Promise<boolean> {
  clearBanner();
  busy.value = true;
  try {
    const api = createRegistryClient({ appId: request.appId, sign: (m) => signWithLinkKey(m) });
    const ref = refValue.value ?? (await ownRef());
    const result = await api.claim({ ref, origin: request.origin, nonce: request.nonce });
    return await absorb(result, async (value) => {
      memo.value = {
        appId: request.appId,
        status: value.status,
        origin: request.origin,
        claimedAt: value.claimedAt,
      };
      await writeAppMemo(memo.value);
      notice.value = value.originVerified
        ? "Claimed, and the site file proved the domain."
        : "Claimed. The domain is not proved yet — add the site file and press Verify.";
      await refreshCard();
    });
  } finally {
    busy.value = false;
  }
}


export async function refreshOrigins(): Promise<void> {
  const api = client();
  if (!api) return;
  busy.value = true;
  try {
    await absorb(await api.listOrigins(), (rows) => {
      origins.value = rows;
    });
  } finally {
    busy.value = false;
  }
}

export async function setOriginStatus(origin: string, status: SettableOriginStatus): Promise<void> {
  const api = client();
  if (!api) return;
  clearBanner();
  busy.value = true;
  try {
    await absorb(await api.setOrigin(origin, status), (rows) => {
      origins.value = rows;
    });
  } finally {
    busy.value = false;
  }
}

/** The domain proof on demand: the worker fetches `/.well-known/infinite-agent.json` and writes the verdict. */
export async function verifyOrigin(origin: string): Promise<void> {
  const api = client();
  if (!api) return;
  clearBanner();
  busy.value = true;
  try {
    const done = await absorb(await api.verifyOrigin(origin), (answer) => {
      notice.value = answer.verified
        ? `${origin} is verified.`
        : `${origin} could not be verified: ${answer.reason}.`;
    });
    if (done) await refreshOrigins();
  } finally {
    busy.value = false;
  }
}


const bundlePreview = ref<BuildResult | null>(null);
export const publicBundlePreview = computed(() => bundlePreview.value);

/** Build without sending, so the pane can show what would travel — and what is over the cap. */
export async function previewPublicBundle(): Promise<BuildResult | null> {
  const owned = agent.value;
  const ref = refValue.value;
  if (!owned || !ref) return null;
  bundlePreview.value = await buildPublicBundle(owned.fs, { ref });
  return bundlePreview.value;
}

export async function publishPublicBundle(): Promise<boolean> {
  const api = client();
  const built = (await previewPublicBundle()) ?? null;
  if (!api || !built) return false;
  clearBanner();
  if (!built.ok) {
    // Refused BY NAME and by size, never trimmed to fit: a bundle silently short of its last file is
    // a persona missing its last paragraph and nobody told the owner.
    failure.value =
      built.code === "too_large"
        ? {
            ok: false,
            code: "too_large",
            status: 0,
            maxBytes: built.maxBytes,
            message: `That is ${built.bytes} bytes and the ceiling is ${built.maxBytes}. Remove something from workspace/public/.`,
          }
        : {
            ok: false,
            code: "empty",
            status: 0,
            message: "There is nothing in workspace/public/ to publish. PERSONA.md is the usual first file.",
          };
    return false;
  }
  busy.value = true;
  try {
    const done = await absorb(await api.putPublicBundle(built.bytes, PUBLIC_BUNDLE_CONTENT_TYPE), () => {
      notice.value = `Published ${built.files.length} file${built.files.length === 1 ? "" : "s"}.`;
    });
    if (done) await refreshCard();
    return done;
  } finally {
    busy.value = false;
  }
}

export async function unpublishPublicBundle(): Promise<void> {
  const api = client();
  if (!api) return;
  clearBanner();
  busy.value = true;
  try {
    const done = await absorb(await api.deletePublicBundle(), () => {
      notice.value = "Unpublished.";
    });
    if (done) await refreshCard();
  } finally {
    busy.value = false;
  }
}


let poll: ReturnType<typeof setInterval> | null = null;

/**
 * One `task` item, filed as a real task and linked from its own escalation record.
 *
 * BEST-EFFORT, deliberately: a task that could not be written must not lose the ITEM, which is already
 * on disk and already in the list by the time this runs. The person still sees the card and can still
 * answer the visitor; what they lose is the row in the Tasks view, and losing the message would be
 * worse. The refusal is not a banner either — the drain is a background loop, and a line about a
 * filesystem hiccup over somebody's composer is noise they cannot act on.
 */
async function fileWebsiteTask(fs: AgentFs, item: InboxItem): Promise<void> {
  try {
    const { task } = await taskFromInboxItem({ fs, workspace: DEFAULT_WORKSPACE }, item);
    await recordTaskId(fs, item.mid, task.id);
    // The Tasks view and the sidebar's counters are reading the folders, not this list.
    await refreshTasks();
  } catch {
    // see above
  }
}

/**
 * One drain. Every item is filed into the agent's `escalations/` BEFORE it is shown, because the
 * worker has already marked it delivered by the time this promise resolves: if the tab closes
 * between the answer and the write, the item is gone from the queue and must still be on disk.
 *
 * `since` HERE IS A `createdAt` — the owner's route and the visitor's poll spell the parameter the
 * same way and mean different things, and this is the ordinary one: the page comes back OLDEST
 * FIRST, ≤ 100 items, and `cursor` is the `createdAt` of the last of them. So the cursor only ever
 * moves forward over items this browser has actually been handed, and a page that filled up is read
 * again on the next tick from where it stopped.
 *
 * The page is REVERSED on the way into the list, because the list reads newest first and the wire
 * does not.
 */
export async function drainInbox(wait = 0): Promise<boolean> {
  const api = client();
  // NEVER INTO THIS BROWSER'S AGENT WHILE `/demo` HOLDS THE SEAM (2026-09-25): the demo's items are a
  // fictional shop's visitors, kept in this tab's memory for its Owner view, and filing them as
  // escalations or tasks would leave them in the person's real agent after the demo is closed.
  const owned = demoClient ? null : agent.value;
  if (!api) return false;
  return await absorb(await api.drainInbox({ since: cursor.value, ...(wait ? { wait } : {}) }), async (page) => {
    for (const item of page.items) {
      if (owned) await fileEscalation(owned.fs, owned.profile.id, item);
      // A `task` ITEM BECOMES A REAL TASK, in the same folders the Mac engine keeps (2026-09-12).
      //
      // Here rather than in the pane for the reason the escalation is written here: the worker has
      // marked the item delivered by the time this promise resolves, so everything it is going to
      // become has to be on disk before it is shown. It is filed for the PERSON, never for the agent
      // (`registry/website-tasks.ts`, decision 1), and it is idempotent on the `mid` — a reload's
      // re-read hands the same item back and must not make a second task of it.
      if (owned && item.kind === "task") await fileWebsiteTask(owned.fs, item);
    }
    if (page.items.length) {
      const known = new Set(inboxItems.value.map((i) => i.mid));
      const fresh = page.items.filter((i) => !known.has(i.mid)).reverse();
      inboxItems.value = [...fresh, ...inboxItems.value];
      // TOLD, not watched: the one line at the bottom of the screen (`state/website-thread.ts`) is
      // about an ARRIVAL, and a watcher over the list could not tell one from a reload reading the
      // `escalations/` folder back — which is the same list growing and is not news.
      if (fresh.length) announceArrival(fresh);
    }
    cursor.value = page.cursor ?? cursor.value;
    // The tier travels with every page, so the retention line is the worker's answer and not a guess
    // this app makes from whether a purse id has been typed into the Website pane.
    if (page.retention) retentionTier.value = page.retention;
    if (typeof page.retentionHours === "number" && page.retentionHours > 0) retentionHoursValue.value = page.retentionHours;
  });
}

/**
 * WHO IS TOLD WHEN SOMETHING ARRIVES. One set of listeners, called with the items this drain has just
 * been handed and has already filed — never with the whole list, and never on a reload's re-read.
 */
type ArrivalListener = (items: InboxItem[]) => void;
const arrivals = new Set<ArrivalListener>();

export function onInboxArrival(listener: ArrivalListener): () => void {
  arrivals.add(listener);
  return () => arrivals.delete(listener);
}

function announceArrival(items: InboxItem[]): void {
  for (const listener of [...arrivals]) {
    try {
      listener(items);
    } catch {
      // A notice that throws is not allowed to lose the drain that carried the item.
    }
  }
}

/**
 * LIVE for the app's lifetime: one held drain at a time, 60 s of quiet after a refusal.
 *
 * `startInbox()` is the loop rather than an interval — see `lib/inbox-live.ts` for why a held request
 * cannot be put inside a `setInterval`. What changed this round is WHO calls it: App.vue's mount,
 * through `startInboxWatch()`, instead of the Inbox pane's. The rule that made it a pane's lifetime is
 * kept where it belongs — a drained item is on disk before it is shown, and it is now shown in the
 * sidebar as well — and the pane no longer touches the loop at all, because a pane that stopped it on
 * unmount would take the sidebar's live numbers with it.
 */
let live: LiveDrain | null = null;
/** A plain `let` cannot be a dependency: the dot in the sidebar reads this. */
const liveOn = ref(false);

export function startInbox(hold = HOLD_SECONDS): void {
  stopInbox();
  void primeInbox();
  // `primeRegistry` before every drain, not once: the memo is what `client()` reads the app id off,
  // and the first drain of a freshly opened tab can otherwise run before IndexedDB has answered.
  live = createLiveDrain({
    drain: async (wait) => {
      await primeRegistry();
      return await drainInbox(wait);
    },
    hold,
  });
  live.start();
  liveOn.value = true;
}

export function stopInbox(): void {
  live?.stop();
  live = null;
  liveOn.value = false;
}

/** Whether the held loop is turning — read by the sidebar's dot and by the pane. */
export const inboxLive = computed(() => liveOn.value);

/**
 * THE APP'S OWN WATCH: drain while this app is claimed, and not one second before.
 *
 * An unclaimed app has no queue at the worker, so a loop for it would be a refusal every sixty
 * seconds for the life of the tab. The claim can also LAND while the app is open, which
 * is why this is a watch and not an `if` — the sidebar's section appears and starts filling itself in
 * the same paint. Returns the teardown App.vue holds.
 */
export function startInboxWatch(): () => void {
  void primeInbox();
  const stop = watch(
    isClaimed,
    (claimed) => {
      if (claimed) startInbox();
      else stopInbox();
    },
    { immediate: true },
  );
  return () => {
    stop();
    stopInbox();
  };
}

/**
 * Started from App.vue's mount beside the other watches, because it is the APP being open that it
 * reports, not a pane. It reads the memo from IndexedDB itself (`primeRegistry`) rather than waiting
 * for the Website pane to load the registry, since an owner who never opens that pane is still online.
 */
let beacon: Beacon | null = null;

export function startPresence(): () => void {
  beacon?.stop();
  beacon = createPresenceBeacon({
    beat: async () => {
      await primeRegistry();
      const api = client();
      // Not claimed, no app, or a build with no registry: nothing to tell anybody, and no banner —
      // a beacon is the one call in this module whose refusals are nobody's business.
      if (!api || !isClaimed.value) return;
      await api.presence();
    },
  });
  beacon.start();
  return () => {
    beacon?.stop();
    beacon = null;
  };
}

/**
 * What this origin remembers, with no network call and no key minted: the ref, the app memo and the
 * read marks. `loadRegistry()` is the Website pane's fuller version (it mints the link key and reads
 * the card); this is what the beacon and the badge need, and it is three IndexedDB reads.
 */
let openedRead = false;

export async function primeRegistry(): Promise<void> {
  if (!openedRead) {
    // Read ONCE and before anything can write: a second read after a row has been opened would put
    // the stored map back over the one in memory and light the badge again.
    openedRead = true;
    opened.value = (await kvGet<OpenedStamps>(INBOX_OPENED_KEY)) ?? {};
  }
  if (memo.value && refValue.value) return;
  refValue.value ??= await ownRef();
  memo.value ??= await readAppMemo();
}

/**
 * THE BADGE'S SOURCE, and it costs no drain: every item this agent has already filed, read back out
 * of its own `escalations/` folder. Called once — by the pane, by `startInbox`, and from App.vue's
 * mount so the dot on Settings is right on the first paint after a reload.
 */
export async function primeInbox(): Promise<void> {
  if (inboxPrimed.value) return;
  inboxPrimed.value = true;
  await primeRegistry();
  const owned = agent.value;
  if (!owned) {
    // No agent yet (boot is still running): let the next caller try again rather than latching empty.
    inboxPrimed.value = false;
    return;
  }
  const filed = await readEscalations(owned.fs);
  if (!filed.length) return;
  const known = new Set(inboxItems.value.map((i) => i.mid));
  inboxItems.value = [...inboxItems.value, ...filed.filter((i) => !known.has(i.mid))];
}

/**
 * The person opened that conversation: everything in it up to now has been read.
 *
 * A PLAIN COPY GOES TO THE STORE, and that is not tidiness. `opened` is a `ref` over an object, so
 * reading `.value` hands back Vue's reactive PROXY, and IndexedDB stores by structured clone, which
 * refuses a proxy outright (`DataCloneError`). `kvSet` swallows its failures by design — a browser
 * that will not remember still runs the session — so the write failed silently and every conversation
 * was unread again after a reload. Found live, 2026-09-11.
 */
export async function markConversationOpened(conversation: Conversation): Promise<void> {
  const next = openedStamp(conversation, opened.value);
  opened.value = next;
  await kvSet(INBOX_OPENED_KEY, { ...next });
}

/**
 * The owner's answer to one item — OPTIMISTICALLY, and rolled back when the worker says no.
 *
 * The reply is in the thread before the request leaves (`withReply` with this browser's clock) and is
 * stamped again with the worker's own `repliedAt` when it answers, because a reply that takes two
 * seconds to acknowledge must not look like a reply that was never sent. A REFUSAL TAKES IT BACK
 * OFF the screen (`withoutReply`) rather than leaving it there under a banner: an owner who believes a
 * visitor has been told something nobody sent is the one failure here that costs a customer.
 */
export async function replyToItem(mid: string, reply: string): Promise<boolean> {
  const api = client();
  if (!api || !reply.trim()) return false;
  clearBanner();
  busy.value = true;
  inboxItems.value = withReply(inboxItems.value, mid, reply, new Date().toISOString());
  try {
    const ok = await absorb(await api.reply(mid, reply), async (answer) => {
      inboxItems.value = withReply(inboxItems.value, mid, reply, answer.repliedAt);
      const owned = agent.value;
      if (owned) await recordReply(owned.fs, mid, reply, answer.repliedAt);
    });
    if (!ok) inboxItems.value = withoutReply(inboxItems.value, mid);
    return ok;
  } catch (err) {
    inboxItems.value = withoutReply(inboxItems.value, mid);
    throw err;
  } finally {
    busy.value = false;
  }
}


export async function refreshPush(): Promise<void> {
  const api = client();
  if (!api) return;
  await absorb(await api.listPush(), (list) => {
    pushRows.value = list.subscriptions;
    pushSending.value = list.sending;
  });
}

export async function subscribeBrowser(): Promise<boolean> {
  const api = client();
  if (!api) return false;
  clearBanner();
  // The key the REGISTRY named, so a subscription is never minted against a key this build guessed:
  // an `applicationServerKey` that is not the sender's is a row nothing can ever push to.
  const made = await subscribeThisBrowser(registryVapidKey.value);
  if (!made.ok) {
    failure.value = { ok: false, code: made.code, message: made.message, status: 0 };
    return false;
  }
  busy.value = true;
  try {
    const done = await absorb(await api.subscribePush(made.subscription), (answer) => {
      // `sending` is the ROUTE's answer, never an assumption: the panel says what the worker says.
      pushSending.value = answer.sending;
      notice.value = answer.sending
        ? "This browser will be notified."
        : "Stored. The worker does not send notifications yet, so nothing will arrive until it does.";
    });
    if (done) await refreshPush();
    return done;
  } finally {
    busy.value = false;
  }
}

export async function removePush(endpoint: string): Promise<void> {
  const api = client();
  if (!api) return;
  clearBanner();
  busy.value = true;
  try {
    const done = await absorb(await api.deletePush(endpoint), () => {
      notice.value = "Forgotten.";
    });
    if (done) await refreshPush();
  } finally {
    busy.value = false;
  }
}


/**
 * The purse, and nothing else now. The second argument was an Overblast workspace id typed into a
 * text box, and §OB1 took that away: a link spends a workspace's credits, so it takes that
 * workspace's owner offering it and this owner accepting it (`state/workspace-link.ts`). The deployed
 * worker answers `409 link_needs_workspace` to a typed cid, so keeping the field would have been a
 * box whose only possible outcome was a refusal.
 */
export async function saveLink(stAppId: string): Promise<boolean> {
  const api = client();
  if (!api) return false;
  clearBanner();
  busy.value = true;
  try {
    return await absorb(await api.link({ stAppId: stAppId.trim() || null }), () => {
      notice.value = "Saved.";
    });
  } finally {
    busy.value = false;
  }
}

/** Everything a pane needs when it opens, once. */
export async function openOwnerPanel(): Promise<void> {
  if (!memo.value) return;
  await Promise.all([refreshCard(), refreshOrigins(), refreshPush()]);
  await previewPublicBundle();
}

/** For a test, and for the day a person clears the browser: forget what this origin remembered. */
export function resetRegistryState(): void {
  refValue.value = null;
  linkPub.value = null;
  memo.value = null;
  card.value = null;
  origins.value = [];
  inboxItems.value = [];
  pushRows.value = [];
  bundlePreview.value = null;
  cursor.value = null;
  failure.value = null;
  notice.value = null;
  keyRefused.value = null;
  loaded.value = false;
  retentionTier.value = "free";
  retentionHoursValue.value = FREE_RETENTION_HOURS;
  opened.value = {};
  openedRead = false;
  inboxPrimed.value = false;
  stopInbox();
  beacon?.stop();
  beacon = null;
}
