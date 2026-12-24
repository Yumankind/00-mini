/**
 * THE ACTIVATION, GATHERED — the refs `ActivateBrainModal.vue` draws and the calls it makes.
 *
 * The rules are pure and live in `lib/activate-brain.ts`; the calls are `lib/overblast-api.ts`; the
 * session behind them is `state/overblast-account.ts`. What is here is the sequence: open, read what
 * is true, do the one thing the step asks for, read again.
 *
 * ── THE MODEL LIST IS ONE PUBLIC GET ───────────────────────────────────────────────────────────
 *
 * ── WHAT THIS BROWSER NOW KNOWS INSTEAD OF GUESSING (2026-09-17) ───────────────────────────────
 *
 * It used to know nothing. Whether the person had signed in, whether their account reached a
 * workspace, whether that workspace had credits: all three were the console's to know, this app held
 * no Overblast session, and each step was a trip out and a note made on the way back, with a "Not
 * yet" beside it to un-make.
 *
 * The worker registered `00-mini` as an app-connect client, so the sequence is the contract's, call for call:
 *
 *   1. PKCE sign-in at `<console>/connect-app`, back to this origin's `/connect/overblast`.
 *   2. `POST /v1/app-connect/token` redeems the code for the `obs_` session, sealed in the vault.
 *   3. `POST /auth/access-token` trades it for the internal JWT, in memory, for an hour.
 *   4. `GET /api/account/workspaces`, and `POST /api/computers` when there is none.
 *   5. `GET …/ai-credits` and `GET …/compute-usage`: the balance, the packs and the entitlement.
 *   6. `POST …/ai-credits-checkout` when the wallet is empty, returning to `/connect/overblast`.
 *      THE OWNER'S ALONE: a member or manager is never sent to a checkout and is
 *      shown `OWNER_ONLY_CREDITS_LINE` on the credits step instead (`activateBuyRefusal`).
 *   7. `POST …/cloud-brain/devices` mints this browser its own token, and it is sealed and chosen.
 *
 * The self-attestation is gone with the flow that needed it, and so is "Not yet": there is nothing
 * left to un-mark, because nothing is marked by this browser any more.
 */
import { computed, ref } from "vue";
import {
  activateModels,
  filterModels,
  floorModels,
  hasCreditsFrom,
  mayBuyCredits,
  nextStep,
  noFacts,
  readChosenModel,
  type ActivateFacts,
  type ActivateStep,
  type CloudModelRow,
} from "../lib/activate-brain.js";
import { overblastTokenProblem } from "../lib/brains.js";
import {
  CONNECT_CLIENT_ID,
  CONNECT_PENDING_KEY,
  authorizeUrl,
  browserLabel,
  challengeFor,
  connectRedirectUri,
  pendingMatches,
  randomToken,
  readConnectReturn,
  readPending,
  type PendingConnect,
} from "../lib/overblast-connect.js";
import {
  OWNER_ONLY_CREDITS_LINE,
  createWorkspace,
  creditsCheckout,
  isOwnerOnlyCredits,
  listWorkspaces,
  mintDeviceToken,
  money,
  readAllowanceFor,
  readCreditsFor,
  readEntitlementFor,
  redeemCode,
  type CreditPack,
  type Entitlement,
  type Workspace,
} from "../lib/overblast-api.js";
import {
  HANDOFF_CHANNEL,
  handOff,
  listenForHandoff,
  withoutReturn,
  type HandoffChannel,
  type HandoffReturn,
} from "../lib/connect-handoff.js";
import { readComms, type WorkspaceComms } from "../lib/workspace-comms.js";
import { watchPurchase } from "../lib/workspace-stream.js";
import { relayOrigin } from "../mac/config.js";
import { isConnectUrl } from "../mini/nav.js";
import { consoleOrigin, creditsPageUrl } from "../registry/overblast-link.js";
import { creditsState, lowCreditsAction } from "../lib/credits-balance.js";
import { chooseBrain, forgetOverblast, saveOverblast, saveOverblastModel } from "./connections.js";
import {
  loadOverblastSession,
  overblastAccount,
  overblastJwt,
  overblastSessionJwt,
  overblastSignedIn,
  rememberOverblastSession,
  sealHeldSession,
  signOutOverblast,
} from "./overblast-account.js";

/** The same `00.infinite.*` corner the banner's dismissals and the theme live in. */
const PROGRESS_KEY = "00.infinite.activateBrain";
/**
 * THE WORKSPACE THIS BROWSER WORKS IN, remembered across a reload (2026-09-24).
 *
 * The id lived only in memory, and only the activation modal read it back — so after a reload every
 * workspace feature keyed on `activateWorkspaceId` (comms, the public agent's knowledge, cloud
 * sessions, shared artifacts, the workspace stream) went dark until the person happened to open the
 * modal, and an account with several workspaces came back with none chosen at all. A workspace id is
 * not a credential (the session that can act on it stays sealed in the vault), so it may sit here.
 */
export const WORKSPACE_CHOICE_KEY = "00.infinite.workspace";

export function rememberWorkspaceChoice(id: string | null): void {
  try {
    if (id) localStorage.setItem(WORKSPACE_CHOICE_KEY, id);
    else localStorage.removeItem(WORKSPACE_CHOICE_KEY);
  } catch {
    /* a browser that will not remember it re-derives it (one workspace) or asks (several) */
  }
}

export function recallWorkspaceChoice(): string | null {
  try {
    const v = localStorage.getItem(WORKSPACE_CHOICE_KEY);
    return v && /^[A-Za-z0-9_-]{1,80}$/.test(v) ? v : null;
  } catch {
    return null;
  }
}

/** The name a first workspace is offered, when the person types nothing over it. */
export const DEFAULT_WORKSPACE_NAME = "My agents";

const open = ref(false);
const facts = ref<ActivateFacts>(noFacts());
const rows = ref<CloudModelRow[]>([]);
const loadingModels = ref(false);
const listIsFloor = ref(false);
const query = ref("");
const token = ref("");
const saving = ref(false);
const reading = ref(false);
const failure = ref<string | null>(null);
const spaces = ref<Workspace[]>([]);
const packs = ref<CreditPack[]>([]);
const balanceCents = ref(0);
/**
 * THE WORKSPACE POOL ALONE, beside the total above (live billing, 2026-09-23).
 *
 * The socket's `workspace` element carries `creditBalanceCents`, which is the workspace pool and not
 * the total this app draws, so the stream compares ITS first document with this figure to tell whether
 * the read that put the balance on screen raced the subscribe. Null until a wallet has been read.
 */
const workspaceCents = ref<number | null>(null);
const currency = ref<string | null>(null);
const plan = ref<Entitlement | null>(null);
/**
 * THE WALLET READ'S OWN ANSWER TO "MAY THIS PERSON BUY?" (2026-09-23), null until read or from a
 * worker that predates it. `refused` is the other half: a checkout the worker answered
 * `owner_only_credits`, which is the same fact learnt the hard way (an older wallet read said
 * nothing, the role list was stale) and must hide the packs just as well.
 */
const canBuy = ref<boolean | null>(null);
const refused = ref(false);
/**
 * THE WORKER REFUSED AN OVERBLAST REQUEST FOR WANT OF CREDITS (2026-09-24), and the total it was
 * refused against — so the low state lifts the moment a read shows MORE than that (a top-up landed),
 * and not merely because a read came back. `lib/credits-balance.ts` has the rule.
 */
const creditsRefused = ref(false);
let refusedAtCents: number | null = null;
/**
 * WHAT THAT WORKSPACE'S CHANNELS CAN DO, read beside the balance and the plan.
 *
 * Null until an allowance has actually been read, and null again the moment a read fails: both
 * false is a workspace with no channels on, and a card that showed that after a 403 would be
 * inventing a fact. It lives here rather than in `state/overblast-account.ts` because it is a
 * property of the WORKSPACE, like the wallet and the entitlement next to it, and it is refreshed by
 * the same call that refreshes those.
 */
const comms = ref<WorkspaceComms | null>(null);
/** True while the paste box is being offered instead of the mint. */
const pasting = ref(false);
/** Did this browser already have a model chosen when the modal opened? The modal draws on it. */
const remembered = ref(false);

export const activateOpen = computed(() => open.value);
export const activateBusy = computed(() => saving.value);
export const activateReading = computed(() => reading.value);
export const activateError = computed(() => failure.value);
export const activateLoadingModels = computed(() => loadingModels.value);
/** True when the list on screen is the shared floor rather than the proxy's own catalogue. */
export const activateListIsFloor = computed(() => listIsFloor.value);
export const activateFilter = computed(() => query.value);
export const activateToken = computed(() => token.value);
export const activateFacts = computed<ActivateFacts>(() => facts.value);
export const activateStep = computed<ActivateStep>(() => nextStep(facts.value));
/** Who this browser is signed in as, for the one line under the step. */
export const activateAccount = overblastAccount;
/** The workspaces the account reaches, and the one the sequence is about. */
export const activateWorkspaces = computed(() => spaces.value);
export const activateWorkspaceId = computed(() => facts.value.workspaceId);
/**
 * WHAT THE WORKSPACE IS CALLED: the one line the Overblast card leads with once it is connected.
 *
 * The id is never shown: it is a `ws_…` nobody recognises, and the name is the whole reason the
 * workspace list is read at all (`registry/overblast-link.ts` carries the same argument about the
 * link offer). Null while nothing has been read, or when the chosen workspace is not in the list
 * this browser holds, which is a list one refresh old at worst.
 */
export const activateWorkspaceName = computed(
  () => spaces.value.find((w) => w.id === facts.value.workspaceId)?.name ?? null,
);
/** True while the paste box has been asked for instead of the mint. */
export const activatePasting = computed(() => pasting.value);
/**
 * Was a model already chosen when this opened?
 *
 * The modal opens its list on the answer, and it is a different question from "is a model set": the
 * recommended row is PRESELECTED the moment the catalogue lands, so a first visit has a model within
 * a tick and would never be shown the list it is there to show.
 */
export const activateRemembersModel = computed(() => remembered.value);

/** Every row the proxy serves, in the order the modal draws them. */
export const activateAllModels = computed(() => activateModels(rows.value));
/** Those rows through the filter box. */
export const activateShownModels = computed(() => filterModels(activateAllModels.value, query.value));
/** The row chosen, or null. */
export const activateChosen = computed(() => activateAllModels.value.find((m) => m.id === facts.value.model) ?? null);
/**
 * What to CALL the chosen model — its catalogue name, and its bare id when the list has not arrived.
 *
 * The id is always the honest fallback: a modal reopened straight onto the last step has a model
 * remembered and a catalogue still in flight, and "this model" would say less than the id does.
 */
export const activateChosenName = computed(() => activateChosen.value?.name ?? facts.value.model);

/** The wallet, in the workspace's own currency, or null while nothing has been read. */
export const activateBalance = computed(() => money(balanceCents.value, currency.value));
/**
 * THE BALANCE THE COMPOSER AND THE PICKER SHOW, and whether it is too little to run (2026-09-24).
 * Null until a wallet has been read — nothing is invented for the first paint.
 */
export const overblastCredits = computed(() =>
  creditsState({
    totalCents: currency.value ? balanceCents.value : null,
    currency: currency.value,
    includedRemainingCents: plan.value?.creditsRemainingCents ?? null,
    refused: creditsRefused.value,
  }),
);
/**
 * WHAT A LOW WALLET OFFERS: the console's credits page for THIS workspace, or — when this browser
 * knows the person is not its owner — the sentence that sends them to the owner instead.
 */
export const overblastCreditsAction = computed(() =>
  lowCreditsAction({
    knownNotOwner: activateBuyRefusal.value !== null,
    creditsHref: creditsPageUrl(facts.value.workspaceId),
  }),
);
/** The packs the worker prices, each with its own formatted price or none at all. */
export const activatePacks = computed(() =>
  packs.value.map((p) => ({ pack: p.pack, price: money(p.priceCents, p.currency ?? currency.value) })),
);
/** The plan this workspace holds, as the entitlement reported it. Null until it is read. */
export const activatePlan = computed(() => plan.value);
/** The channels that workspace may use, or null while none have been read. */
export const activateComms = computed(() => comms.value);
/** The workspace pool in cents, as last read, or null. What `state/workspace-stream.ts` compares against. */
export const activateWorkspaceCents = computed(() => workspaceCents.value);
export const activateCanBuyCredits = computed(() => {
  const cid = facts.value.workspaceId;
  if (!cid || refused.value) return false;
  const role = spaces.value.find((w) => w.id === cid)?.role ?? null;
  return mayBuyCredits(role, canBuy.value);
});
/**
 * THE SENTENCE A NON-OWNER IS SHOWN IN PLACE OF THE PACKS, or null. Only once a wallet has actually
 * been read for a chosen workspace: before that nothing is known, and a refusal would be a guess.
 * The components draw it through `t()` with the same literal, so it is translated there.
 */
export const activateBuyRefusal = computed(() =>
  facts.value.workspaceId && (workspaceCents.value !== null || refused.value) && !activateCanBuyCredits.value
    ? OWNER_ONLY_CREDITS_LINE
    : null,
);
/** The workspace's billing currency, as the balance read reported it. Null until it is read. */
export const activateCurrency = computed(() => currency.value);
/** True while there is a console to send somebody to for the sign-in. */
export const activateHasConsole = computed(() => consoleOrigin() !== "");

/** What is wrong with what is in the token box, or null. The Overblast card's own rule. */
export const activateTokenProblem = computed(() => (token.value ? overblastTokenProblem(token.value) : null));

/** The OpenAI-compatible base the Overblast peer is built with: `<worker>/ai/v1`, derived not typed. */
export function brainBaseUrl(origin: string = relayOrigin()): string {
  return origin ? `${origin}/ai/v1` : "";
}

/** This app's own origin, or `""` in a context that has none (a test, a worker). */
function ownOrigin(): string {
  return typeof location === "undefined" ? "" : location.origin;
}

function remember(): void {
  try {
    localStorage.setItem(PROGRESS_KEY, JSON.stringify({ model: facts.value.model }));
  } catch {
    /* a browser that will not remember the choice still activates; it just re-asks for a model */
  }
}

function recallModel(): string | null {
  try {
    return readChosenModel(localStorage.getItem(PROGRESS_KEY));
  } catch {
    return null;
  }
}

function forget(): void {
  try {
    localStorage.removeItem(PROGRESS_KEY);
  } catch {
    /* nothing to do, and nothing depends on it */
  }
}

function say(err: unknown): void {
  failure.value = err instanceof Error ? err.message : String(err);
}

/**
 * The proxy's published catalogue, or the floor.
 *
 * Exported so a test can drive it with its own fetch, and so the modal can retry without knowing
 * where the list comes from.
 */
export async function loadCloudModels(origin: string = relayOrigin()): Promise<void> {
  if (loadingModels.value) return;
  loadingModels.value = true;
  try {
    if (!origin) {
      rows.value = floorModels();
      listIsFloor.value = true;
      return;
    }
    const res = await fetch(`${origin}/openrouter-proxy/models`, { headers: { accept: "application/json" } });
    if (!res.ok) throw new Error(`the cloud's model list answered ${res.status}`);
    const parsed = normalizeRows(await res.json());
    rows.value = parsed.length ? parsed : floorModels();
    listIsFloor.value = parsed.length === 0;
  } catch {
    // A list beats no list, and the floor is three models this brain really does serve.
    rows.value = floorModels();
    listIsFloor.value = true;
  } finally {
    loadingModels.value = false;
    if (!facts.value.model) preselect();
  }
}

/**
 * The list was read by the activation modal and by the Overblast card, and both of those are places
 * somebody GOES. The composer's picker is not: it is opened mid-sentence, several times an hour, and
 * a fetch on every open would be a request a minute for a price list that changes about as often as
 * the product does. So the picker asks for THIS, which reads the catalogue when this session has not
 * read one yet and otherwise answers the rows already in state. The card's own open still calls
 * `loadCloudModels` outright, because opening a card is the refresh.
 */
export async function ensureCloudModels(origin: string = relayOrigin()): Promise<void> {
  if (rows.value.length) return;
  await loadCloudModels(origin);
}

/**
 * CHANGE THE MODEL ON A BRAIN THAT IS ALREADY CONNECTED — the card's select and the picker's rows.
 *
 * It goes through `state/connections.ts::saveOverblastModel`, which writes the same settings row the
 * activation writes and leaves the sealed token exactly where it is: nothing here re-mints, re-seals
 * or re-derives anything. The choice is remembered where the modal remembers it, so a disconnect and
 * a reconnect an hour later come back to the model that was actually being used.
 *
 * It answers false rather than throwing, like `finishWithPastedToken`, because the card draws
 * `activateError` and a "saved" line over a write that failed is the one outcome worth a branch.
 */
export async function chooseOverblastModel(id: string): Promise<boolean> {
  const next = id.trim();
  if (saving.value || !next) return false;
  saving.value = true;
  failure.value = null;
  try {
    await saveOverblastModel(next);
    facts.value = { ...facts.value, model: next };
    remember();
    return true;
  } catch (err) {
    say(err);
    return false;
  } finally {
    saving.value = false;
  }
}

/**
 * The PLATFORM'S per-million figures are taken as they are, and OpenRouter's per-token strings are
 * multiplied up. Both are read here rather than shared with the engine's copy because that copy is
 * node-side and carries eight fields this modal never draws.
 */
export function normalizeRows(body: unknown): CloudModelRow[] {
  const list = Array.isArray(body)
    ? body
    : Array.isArray((body as { models?: unknown })?.models)
      ? (body as { models: unknown[] }).models
      : Array.isArray((body as { data?: unknown })?.data)
        ? (body as { data: unknown[] }).data
        : [];
  const perMillion = (v: unknown): number | undefined => {
    const n = typeof v === "number" ? v : typeof v === "string" ? Number(v) : Number.NaN;
    return Number.isFinite(n) && n >= 0 ? +(n * 1_000_000).toFixed(6) : undefined;
  };
  const asIs = (v: unknown): number | undefined =>
    typeof v === "number" && Number.isFinite(v) && v >= 0 ? v : undefined;
  const out: CloudModelRow[] = [];
  for (const raw of list) {
    if (!raw || typeof raw !== "object") continue;
    const o = raw as Record<string, unknown>;
    const id = typeof o.id === "string" ? o.id : "";
    if (!id) continue;
    const pricing = (o.pricing ?? {}) as Record<string, unknown>;
    const arch = (o.architecture ?? {}) as Record<string, unknown>;
    const input = asIs(o.promptUsdPerM) ?? perMillion(pricing.prompt ?? pricing.input);
    const output = asIs(o.completionUsdPerM) ?? perMillion(pricing.completion ?? pricing.output);
    const emits = Array.isArray(arch.output_modalities)
      ? arch.output_modalities.filter((m): m is string => typeof m === "string")
      : undefined;
    // The window, in whichever of the two spellings this row arrived with: OpenRouter's rows carry
    // `context_length`, the platform's own carry `contextTokens`. A row with neither says nothing.
    const window = [o.contextTokens, o.context_length, o.context].map(asIs).find((n) => n != null);
    out.push({
      id,
      ...(typeof o.name === "string" && o.name ? { name: o.name } : {}),
      ...(emits?.length ? { output: emits } : {}),
      ...(input != null || output != null ? { cost: { input, output } } : {}),
      ...(window != null ? { context: window } : {}),
      // The editorial mark, when a list ever carries one. Read from the data, never from an id here.
      ...(o.recommended === true ? { recommended: true } : {}),
      // The regions that serve it, as the proxy said (`[]` global only); absent stays absent (unknown).
      ...(Array.isArray(o.regions) ? { regions: o.regions.filter((r): r is string => typeof r === "string") } : {}),
    });
  }
  return out;
}

/** The recommended row, chosen for somebody who has not chosen. Nothing happens when nothing is marked. */
function preselect(): void {
  const mark = activateAllModels.value.find((m) => m.recommended);
  if (mark) facts.value = { ...facts.value, model: mark.id };
}

// ── Opening, and reading what is true ─────────────────────────────────────────────────────────────

export function openActivateBrain(): void {
  open.value = true;
  failure.value = null;
  const model = recallModel();
  remembered.value = Boolean(model);
  facts.value = { ...noFacts(), model };
  query.value = "";
  token.value = "";
  pasting.value = false;
  if (!rows.value.length) void loadCloudModels();
  else if (!facts.value.model) preselect();
  void refreshFacts();
}

export function closeActivateBrain(): void {
  open.value = false;
}

export function chooseModel(id: string): void {
  facts.value = { ...facts.value, model: id };
  remember();
}

export function setActivateFilter(text: string): void {
  query.value = text;
}

export function setActivateToken(value: string): void {
  token.value = value;
}

/** Offer the paste box instead of the mint, or take it away again. */
export function setActivatePasting(on: boolean): void {
  pasting.value = on;
  if (!on) token.value = "";
}

/** Which workspace the rest of the sequence is about. The credits and the token follow it. */
export async function chooseActivateWorkspace(id: string): Promise<void> {
  facts.value = { ...facts.value, workspaceId: id, hasCredits: false };
  rememberWorkspaceChoice(id);
  workspaceCents.value = null;
  // The entitlement is the workspace being left's, like its wallet: the banner's "is it paying"
  // (`state/brain-banner.ts`) must not answer for the new one from the old one's plan.
  plan.value = null;
  // Who may buy is a fact about THAT workspace, so it goes with the one being left.
  canBuy.value = null;
  refused.value = false;
  // And so is a refusal for want of ITS credits.
  creditsRefused.value = false;
  refusedAtCents = null;
  stopPurchaseWatch();
  // The channels belong to the workspace that was being looked at a second ago, so they go with it:
  // a chip that said "on" while the new workspace's allowance was still in flight would be a fact
  // about somebody else's workspace.
  comms.value = null;
  try {
    await refreshWallet(id);
  } catch (err) {
    say(err);
  }
}

/**
 * READ EVERY FACT THE STEP MACHINE STANDS ON, in the contract's own order.
 *
 * Signed in? Then the workspaces. One workspace is the workspace; several are a question for the
 * person, and none is a workspace to make. Then the wallet, which is what decides whether the last
 * step is reachable.
 *
 * A refusal anywhere leaves the facts BELOW it untouched and says why: a browser that could not read
 * the balance has not learned that the balance is zero.
 */
export function refreshFacts(): Promise<void> {
  // A SECOND CALLER WAITS rather than being dropped. `openActivateBrain` starts a read and the
  // return from the console asks for one a tick later; a guard that answered "already reading" would
  // hand the second caller a resolved promise and let it carry on with facts that are not there yet.
  if (!inFlight) inFlight = readFacts().finally(() => (inFlight = null));
  return inFlight;
}

let inFlight: Promise<void> | null = null;

async function readFacts(): Promise<void> {
  reading.value = true;
  try {
    const session = await loadOverblastSession();
    if (!session) {
      facts.value = { ...facts.value, signedIn: false, workspaceId: null, hasCredits: false };
      plan.value = null;
      return;
    }
    facts.value = { ...facts.value, signedIn: true };
    const jwt = await overblastJwt();
    const list = await listWorkspaces(relayOrigin(), jwt);
    spaces.value = list;
    const known = facts.value.workspaceId ?? recallWorkspaceChoice();
    const chosen =
      known && list.some((w) => w.id === known) ? known : list.length === 1 ? (list[0] as Workspace).id : null;
    // A DIFFERENT workspace (or none) drops what was read about the old one before anything else is.
    if (chosen !== facts.value.workspaceId) plan.value = null;
    facts.value = { ...facts.value, workspaceId: chosen };
    rememberWorkspaceChoice(chosen);
    if (chosen) await refreshWallet(chosen);
  } catch (err) {
    say(err);
  } finally {
    reading.value = false;
  }
}

/** The balance, the packs and the entitlement for one workspace. Both reads, because both are facts. */
async function refreshWallet(cid: string): Promise<void> {
  const jwt = await overblastJwt();
  const origin = relayOrigin();
  const wallet = await readCreditsFor(origin, jwt, cid);
  // A refusal stands until the total goes UP from where it was refused (a top-up landed); a read of
  // the same or a lower figure is the same empty wallet, read again.
  if (creditsRefused.value) {
    if (refusedAtCents === null) refusedAtCents = wallet.totalCents;
    else if (wallet.totalCents > refusedAtCents) {
      creditsRefused.value = false;
      refusedAtCents = null;
    }
  }
  balanceCents.value = wallet.totalCents;
  workspaceCents.value = wallet.workspaceCents;
  currency.value = wallet.currency;
  packs.value = wallet.packs;
  canBuy.value = wallet.canBuyCredits;
  // A worker that now says YES outranks an earlier refusal (ownership can move); anything else
  // leaves a refusal the checkout already answered exactly where it is.
  if (wallet.canBuyCredits === true) refused.value = false;
  // The entitlement is the second half of "can this workspace pay", and a workspace whose plan read
  // degrades is not a workspace with no plan: the balance still answers, and the line is left off.
  const entitlement = await readEntitlementFor(origin, jwt, cid).catch(() => null);
  // Only while it is still the workspace being looked at: a read that raced a switch is the old
  // workspace's plan, and the banner would answer for the new one with it.
  if (facts.value.workspaceId === cid) plan.value = entitlement;
  facts.value = {
    ...facts.value,
    hasCredits: hasCreditsFrom(wallet.totalCents, entitlement?.creditsRemainingCents ?? null),
  };
    // AND IT TAKES THE OTHER TOKEN. This is a `/v1` path, so the credential is the SESSION JWT and not
  // the internal one every line above it carries — the round that added this call sent the internal
  // one and was answered 401 every time, silently, which read on screen as a workspace with no
  // channels at all (`lib/overblast-api.ts::mintSessionJwt` has the two walls). The mint is inside
  // the same `.catch` as the read, because a browser that cannot mint it has not learnt anything
  // about the channels either and must not lose its sign-in over it.
  const allowance = await overblastSessionJwt()
    .then((sessionJwt) => readAllowanceFor(origin, sessionJwt, cid))
    .catch(() => null);
  comms.value = allowance === null ? null : readComms(allowance);
}

// ── When the billing moved somewhere else ─────────────────────────────────────────────────────────

let walletInFlight: Promise<void> | null = null;
let walletAgain = false;

/**
 * RE-READ THE WALLET AND THE PLAN OF THE CHOSEN WORKSPACE, quietly — the one entry point the live
 * billing paths share (`state/workspace-stream.ts`: the socket, the focus refresh; the purchase watch
 * below).
 *
 * COALESCED, AND NEVER STALE. A second call while a read is in flight does not start a second read
 * and is not dropped either: it marks the read to run once more when the first lands, because the
 * change that prompted it may have been committed after the first read left. A failure changes
 * nothing and says nothing, `noteOverblastAnswer`'s rule: nobody pressed anything.
 */
export function refreshWorkspaceWallet(): Promise<void> {
  if (walletInFlight) {
    walletAgain = true;
    return walletInFlight;
  }
  walletInFlight = (async () => {
    try {
      do {
        walletAgain = false;
        const cid = facts.value.workspaceId;
        if (!cid) return;
        await refreshWallet(cid).catch(() => {
          /* the last number stands */
        });
      } while (walletAgain);
    } finally {
      walletInFlight = null;
    }
  })();
  return walletInFlight;
}

/** The post-purchase poll in flight, if any. One at a time: a second checkout replaces the first. */
let purchaseStop: (() => void) | null = null;

function stopPurchaseWatch(): void {
  purchaseStop?.();
  purchaseStop = null;
}

/**
 * WATCH FOR THE MONEY THE CHECKOUT TAB IS ABOUT TO LAND, from the tab that opened it.
 *
 * The checkout returns to `/connect/overblast` in ITS tab, so this one would sit on the old figure
 * until the socket spoke, and an older worker, a member session or a refused door never does. It
 * reads the credits alone (one GET a tick, not the three a full wallet read costs) and, the moment
 * the total is anything but what it was, does the full read so the plan and the packs move with it.
 */
function startPurchaseWatch(cid: string, before: number): void {
  stopPurchaseWatch();
  purchaseStop = watchPurchase({
    before,
    read: async () => (await readCreditsFor(relayOrigin(), await overblastJwt(), cid)).totalCents,
    onLanded: () => {
      purchaseStop = null;
      if (facts.value.workspaceId === cid) void refreshWorkspaceWallet();
    },
  });
}

// ── After an Overblast answer ─────────────────────────────────────────────────────────────────────

/**
 * HOW OFTEN THE WALLET IS RE-READ WHILE SOMEBODY IS TALKING.
 *
 */
export const WALLET_REFRESH_MS = 10_000;

/** When the wallet was last read because of an answer. Never a timer: see `noteOverblastAnswer`. */
let lastWalletRead = 0;

/**
 * AN OVERBLAST ANSWER JUST ARRIVED, so the credits on screen are one answer old.
 *
 * It is a LEADING-EDGE throttle and not a trailing one: the read happens on the first answer after
 * the window and the ones inside it are skipped rather than queued. A trailing timer would fire into
 * a tab that has since been closed or a workspace that has since been changed, and the figure it
 * would have written lands on the next answer anyway.
 *
 * A FAILED READ CHANGES NOTHING AND SAYS NOTHING. `refreshWallet` writes the balance only once the
 * worker has answered, so a network that dropped leaves the last number where it was, and it is not
 * reported, because nobody asked for this read: it is a number being kept fresh underneath a
 * conversation, and an error line about it would be the app interrupting to complain about itself.
 * The stamp is moved BEFORE the read for the same reason a queue is not kept: a worker that is down
 * must not be dialled once per answer.
 */
export function noteOverblastAnswer(now: number = Date.now()): void {
  const cid = facts.value.workspaceId;
  if (!cid) return;
  if (now - lastWalletRead < WALLET_REFRESH_MS) return;
  lastWalletRead = now;
  void refreshWallet(cid).catch(() => {
    /* the last number stands; nobody asked for this read and nobody is told it failed */
  });
}

/**
 * WHAT AN OVERBLAST REQUEST ENDED IN, as far as the wallet is concerned (2026-09-24).
 *
 * `refused`: the worker said there are not enough credits for it (`isCreditsRefusal`). The composer's
 * amount turns to the warning colour and the picker's card says so with its way out; the wallet is
 * re-read at once (not throttled: somebody is looking at the refusal right now) so the figure beside
 * it is the true remainder. Otherwise an answer that is not a refusal lifts a standing one — the
 * request went through, so there was enough.
 */
export function noteOverblastOutcome(refusedForCredits: boolean): void {
  if (refusedForCredits) {
    if (!creditsRefused.value) refusedAtCents = currency.value ? balanceCents.value : null;
    creditsRefused.value = true;
    void refreshWorkspaceWallet();
    return;
  }
  if (!creditsRefused.value) return;
  creditsRefused.value = false;
  refusedAtCents = null;
}

/**
 * A GENERATION WAS JUST PAID FOR (`image_generate`, `video_generate`): the balance moved by the price
 * of a picture or a clip, which is more than a chat turn, so it is re-read now rather than on the ten-
 * second answer throttle. Coalesced with any read already in flight (`refreshWorkspaceWallet`), and
 * never a timer: one read per generation.
 */
export function noteOverblastSpend(): void {
  if (!facts.value.workspaceId) return;
  void refreshWorkspaceWallet();
}

// ── Step 2: the sign-in ───────────────────────────────────────────────────────────────────────────

/**
 * START THE SIGN-IN: mint a verifier, remember it, and open the console's approval page.
 *
 * Returns the URL it opened, which is also how the test with no window reads it. The tab is opened
 * with `noopener` because the console has no business reaching back into this page, and because the
 * way home is the registered redirect rather than an opener handle: the shell is served
 * `Cross-Origin-Opener-Policy: same-origin` (apps/infinite-site/src/headers.ts), which severs that
 * handle anyway.
 *
 * AND IT SAYS WHICH TAB IS WAITING (2026-09-24), when this one is listening for the return
 * (`listenForOverblastReturns`): the window the console sends back hands the code to this tab and
 * closes (`lib/connect-handoff.ts`), rather than becoming a second 00 Mini that finishes the sign-in
 * on its own while this one still says "Overblast needs a sign-in".
 */
export async function startOverblastSignIn(): Promise<string | null> {
  failure.value = null;
  const redirectUri = connectRedirectUri(ownOrigin());
  const where = consoleOrigin();
  if (!redirectUri || !where) {
    failure.value = "This build has no Overblast console to sign in to.";
    return null;
  }
  try {
    const verifier = randomToken(32);
    const state = randomToken(16);
    const challenge = await challengeFor(verifier);
    const label = browserLabel(typeof navigator === "undefined" ? "" : navigator.userAgent);
    const target = authorizeUrl({ consoleOrigin: where, redirectUri, challenge, state, label });
    if (!target) {
      failure.value = "This build has no Overblast console to sign in to.";
      return null;
    }
    localStorage.setItem(
      CONNECT_PENDING_KEY,
      JSON.stringify({ state, verifier, redirectUri, at: Date.now(), ...(stopListening ? { tab: thisTab() } : {}) }),
    );
    if (typeof window !== "undefined") window.open(target, "_blank", "noopener,noreferrer");
    return target;
  } catch (err) {
    say(err);
    return null;
  }
}

/**
 * THE RETURN, whichever trip it ended.
 *
 * Called by `App.vue` on mount, because `/connect/overblast` is one of the app's own URLs (see
 * `mini/nav.ts`): the console's tab lands there, the app boots as it always does, and this picks the
 * thread up. The query is stripped the moment it is read, the rule the claim link keeps: an
 * authorization code is single use, and a URL that survived its own answer would be redeemed again
 * on the next reload and reported as a refusal.
 *
 * IT ACTS ON ITS OWN PATH AND ON NOTHING ELSE. `App.vue` asks this AND `resumeSponsoredConnect` on
 * every mount, and the sponsored return carries a `code` and a `state` of exactly the same shape -
 * so before the path check below (and its twin inside `readConnectReturn`) a trip home from
 * sponsoredtokens opened this modal, failed the `state` check against a sign-in it never started,
 * and stripped the query the other resume was about to read. The guard is spelled in both places on
 * purpose: `isConnectUrl` is the shell's own reading of an address, and a reader of a credential
 * should not depend on its caller having asked the right question first.
 */
export async function resumeOverblastConnect(href?: string): Promise<void> {
  const url = href ?? (typeof location === "undefined" ? "" : location.href);
  if (!isConnectUrl(url)) return;
  const back = readConnectReturn(url);
  if (back.kind === "none") return;
  stripReturn();
  openActivateBrain();
  if (back.kind === "refused") {
    failure.value = back.reason;
    return;
  }
  if (back.kind === "credits") {
    // The checkout's own page said what was bought; the balance is what this side re-reads.
    await refreshFacts();
    return;
  }
  await redeemConnectCode(back.code, back.state);
}

/**
 * THE FRONT DOOR, AS ONE CALL — two screens press it now (2026-09-18).
 *
 * A browser with no session goes out to the console's approval page; one that is already signed in
 * has the rest of the sequence left to walk (which workspace, has it credits, mint the token) and
 * that is the modal's rail. The Overblast card in Settings made this decision in its own script, and
 * the picker's Overblast tile now offers the same door — so the decision is here, once, rather than
 * in two components that can drift about what "connect" means.
 */
export async function openOverblastDoor(): Promise<void> {
  failure.value = null;
  if (overblastSignedIn.value) {
    openActivateBrain();
    return;
  }
  // A sign-in that could not start says so in `activateError`, which both screens draw.
  await startOverblastSignIn();
}

/**
 * The code, checked against the `state` this browser issued, and traded for the session.
 *
 * Exported for the test, and for one honest reason beyond it: this is the only place a credential
 * enters the app from a URL, and a function with a name is a thing a reader can find.
 */
export async function redeemConnectCode(code: string, state: string): Promise<boolean> {
  let pending: PendingConnect | null = null;
  try {
    pending = readPending(localStorage.getItem(CONNECT_PENDING_KEY));
  } catch {
    pending = null;
  }
  if (!pendingMatches(pending, state) || !pending) {
    failure.value = "That sign-in did not start in this browser, so it was not finished.";
    return false;
  }
  // The verifier is spent whatever happens next: the code is single use at the worker too, and a
  // verifier kept past its code is a secret with nothing left to open.
  try {
    localStorage.removeItem(CONNECT_PENDING_KEY);
  } catch {
    /* a browser that will not forget it still signs in */
  }
  saving.value = true;
  failure.value = null;
  try {
    const session = await redeemCode(relayOrigin(), {
      clientId: CONNECT_CLIENT_ID,
      code,
      codeVerifier: pending.verifier,
      redirectUri: pending.redirectUri,
    });
    await rememberOverblastSession(session);
    await refreshFacts();
    return true;
  } catch (err) {
    say(err);
    return false;
  } finally {
    saving.value = false;
  }
}

/** Take the `code`, `state` and `credits` out of the address bar, leaving the app's own path. */
function stripReturn(): void {
  if (typeof window === "undefined" || typeof location === "undefined") return;
  try {
    const clean = new URL(window.location.href);
    for (const key of ["code", "state", "credits", "error", "error_description"]) clean.searchParams.delete(key);
    clean.pathname = "/app";
    window.history.replaceState(window.history.state, "", clean);
  } catch {
    /* an address bar that will not be rewritten is cosmetic; the code is already spent */
  }
}

// ── The return, handed back to the tab that is waiting for it ─────────────────────────────────────

/**
 * THIS PAGE'S OWN ID, made the first time it is asked for and never written anywhere but the pending
 * sign-in. A reload is a new page and a new id, which is the point: a tab that was reloaded is no
 * longer the one holding the modal the person pressed Sign in on.
 */
let tabId: string | null = null;

function thisTab(): string {
  if (!tabId) tabId = randomToken(12);
  return tabId;
}

/** Set while this tab listens for returns; `startOverblastSignIn` names the tab only then. */
let stopListening: (() => void) | null = null;

function openChannel(): HandoffChannel | null {
  if (typeof BroadcastChannel === "undefined") return null;
  try {
    return new BroadcastChannel(HANDOFF_CHANNEL) as unknown as HandoffChannel;
  } catch {
    return null;
  }
}

function readPendingNow(): PendingConnect | null {
  try {
    return readPending(localStorage.getItem(CONNECT_PENDING_KEY));
  } catch {
    return null;
  }
}

/**
 * WILL THIS TAB TAKE THAT RETURN? Answered synchronously (the window that brought it is waiting to
 * know whether to close), and the work is started here and not awaited.
 *
 *   · A sign-in or a refusal is taken by the ONE tab the pending sign-in names, for the `state` it
 *     issued. The code is redeemed here, exactly as the return page would have redeemed it
 *     (`redeemConnectCode`: the verifier, the session into this tab's vault or held in memory until
 *     the vault opens), and the activation opens on the step that comes next — the workspace, the
 *     credits, or the last step, which makes or opens the vault in place before it mints.
 *   · A checkout's return is taken by every signed-in tab, which re-reads the wallet: they all show
 *     the same balance, and whichever answers first lets the checkout's window close.
 */
function takeReturn(back: HandoffReturn["back"]): boolean {
  if (back.kind === "credits") {
    if (!overblastSignedIn.value) return false;
    void refreshFacts().catch(() => undefined);
    return true;
  }
  const pending = readPendingNow();
  if (!pending?.tab || pending.tab !== thisTab()) return false;
  if (back.kind === "refused") {
    openActivateBrain();
    failure.value = back.reason;
    return true;
  }
  if (!pendingMatches(pending, back.state)) return false;
  openActivateBrain();
  void redeemConnectCode(back.code, back.state);
  return true;
}

/**
 * LISTEN FOR THE RETURN, for as long as the app is mounted (`App.vue`). Answers the stop. A browser
 * with no `BroadcastChannel` listens to nothing and names no tab, so its returns finish in their own
 * window as they always did.
 */
export function listenForOverblastReturns(channel: HandoffChannel | null = openChannel()): () => void {
  stopListening?.();
  if (!channel) return () => undefined;
  const stop = listenForHandoff({ channel, ownOrigin: ownOrigin(), take: takeReturn });
  const current = () => {
    stop();
    if (stopListening === current) stopListening = null;
  };
  stopListening = current;
  return current;
}

/**
 * THE RETURNING WINDOW'S HALF, asked by `main.ts` BEFORE anything is mounted: is there a tab waiting
 * for what this address carries? `true` when one took it — the address has been cleaned and the
 * caller closes the window without booting an app in it. `false` in every other case, and the app
 * boots exactly as before and `resumeOverblastConnect` finishes the trip here: no return on this
 * address, a sign-in no tab is named for (a full-page redirect on a phone, the landing, a tab closed
 * since), or a wait that ran out.
 */
export async function handOffOverblastReturn(
  href?: string,
  channel: HandoffChannel | null | undefined = undefined,
  waitMs?: number,
): Promise<boolean> {
  const url = href ?? (typeof location === "undefined" ? "" : location.href);
  if (!isConnectUrl(url)) return false;
  const back = readConnectReturn(url);
  if (back.kind === "none") return false;
  // A sign-in (or its refusal) goes home only to a tab that said it was waiting, and only with the
  // `state` it issued: a mismatch is reported by this window's own resume, as it always was.
  if (back.kind !== "credits") {
    const pending = readPendingNow();
    if (!pending?.tab) return false;
    if (back.kind === "signin" && !pendingMatches(pending, back.state)) return false;
  }
  const open = channel === undefined ? openChannel() : channel;
  if (!open) return false;
  const taken = await handOff(back, { channel: open, id: randomToken(12), ownOrigin: ownOrigin(), waitMs });
  if (taken && typeof window !== "undefined") {
    try {
      window.history.replaceState(window.history.state, "", withoutReturn(url));
    } catch {
      /* cosmetic: the code is the other tab's now, and single use */
    }
  }
  return taken;
}

// ── Step 3: the workspace ─────────────────────────────────────────────────────────────────────────

/** Make the account's first workspace and carry on with it. */
export async function createActivateWorkspace(name: string): Promise<boolean> {
  if (saving.value) return false;
  saving.value = true;
  failure.value = null;
  try {
    const jwt = await overblastJwt();
    const id = await createWorkspace(relayOrigin(), jwt, name.trim() || DEFAULT_WORKSPACE_NAME);
    spaces.value = await listWorkspaces(relayOrigin(), jwt).catch(() => spaces.value);
    await chooseActivateWorkspace(id);
    return true;
  } catch (err) {
    say(err);
    return false;
  } finally {
    saving.value = false;
  }
}

// ── Step 4: the credits ───────────────────────────────────────────────────────────────────────────

/**
 * Buy a pack: ask the worker for a checkout page and open it.
 *
 * The `returnUrl` is this app's own return page with `?credits=1`, which is inside the origins the
 * worker holds this client to (the contract's `returnUrl` rule), so the tab that finishes paying
 * comes back to the modal rather than to a landing page on somebody else's brand.
 */
export async function buyCredits(pack: string): Promise<string | null> {
  const cid = facts.value.workspaceId;
  if (!cid || saving.value) return null;
  // ONLY THE OWNER BUYS. A non-owner never reaches the worker's checkout: the
  // surfaces hide the packs, and this is the guard behind them for any press that got through.
  if (!activateCanBuyCredits.value) {
    refused.value = true;
    return null;
  }
  saving.value = true;
  failure.value = null;
  try {
    const jwt = await overblastJwt();
    const returnUrl = `${connectRedirectUri(ownOrigin())}?credits=1`;
    const url = await creditsCheckout(relayOrigin(), jwt, cid, { pack, returnUrl });
    if (typeof window !== "undefined") window.open(url, "_blank", "noopener,noreferrer");
    startPurchaseWatch(cid, balanceCents.value);
    return url;
  } catch (err) {
    // The worker's owner-only refusal is not an error line: it is the same state a non-owner is
    // shown up front, the packs gone and the one sentence in their place (`activateBuyRefusal`).
    if (isOwnerOnlyCredits(err)) refused.value = true;
    else say(err);
    return null;
  } finally {
    saving.value = false;
  }
}

// ── Step 5: this browser's own token ──────────────────────────────────────────────────────────────

/**
 * MINT, SEAL, CHOOSE — the last mile, and the one the Mini could not walk this morning.
 *
 * `POST /api/computers/:cid/cloud-brain/devices` answers the token once and never again, so it goes
 * straight into the vault through `saveOverblast`, which is the Overblast card's own write: a brain
 * turned on here and one turned on there are the same brain in the same settings document.
 *
 */
export async function finishActivation(): Promise<boolean> {
  const model = facts.value.model;
  const cid = facts.value.workspaceId;
  if (saving.value || !model || !cid) return false;
  saving.value = true;
  failure.value = null;
  try {
    // The vault has to be open for the token anyway, so this is the moment a session held only in
    // memory (a sign-in that landed in a freshly booted tab) gets sealed too.
    await sealHeldSession();
    const jwt = await overblastJwt();
    const label = browserLabel(typeof navigator === "undefined" ? "" : navigator.userAgent);
    const device = await mintDeviceToken(relayOrigin(), jwt, cid, label);
    const base = brainBaseUrl() || device.proxyUrl || "";
    if (!base) throw new Error("This build has no Overblast worker to point the brain at.");
    await saveOverblast(base, model, device.token);
    await chooseBrain("overblast");
    facts.value = { ...facts.value, connected: true };
    token.value = "";
    forget();
    open.value = false;
    return true;
  } catch (err) {
    say(err);
    return false;
  } finally {
    saving.value = false;
  }
}

/**
 * The fallback: a token somebody already holds, pasted.
 *
 * It is the whole of what this modal used to do, kept behind a link because it is still the only
 * road for a token minted on another machine or handed over by a workspace's owner.
 */
export async function finishWithPastedToken(): Promise<boolean> {
  const model = facts.value.model;
  const base = brainBaseUrl();
  if (saving.value || !model || !base || activateTokenProblem.value || !token.value.trim()) return false;
  saving.value = true;
  failure.value = null;
  try {
    await saveOverblast(base, model, token.value);
    await chooseBrain("overblast");
    facts.value = { ...facts.value, connected: true };
    token.value = "";
    forget();
    open.value = false;
    return true;
  } catch (err) {
    say(err);
    return false;
  } finally {
    saving.value = false;
  }
}

/**
 * THE VAULT JUST OPENED ON THE LAST STEP, so carry on with what it was in the way of.
 *
 * IT DECIDES NOTHING OF ITS OWN. Which finish is the one the step is already offering — the mint, or
 * the paste when the paste box is the thing on screen — and a paste box that is empty or holds
 * something that is not a device token simply waits, because its own button is what judges that and
 * a vault opening is not an answer to it.
 */
export async function continueAfterVault(): Promise<boolean> {
  if (pasting.value) {
    if (!token.value.trim() || activateTokenProblem.value) return false;
    return await finishWithPastedToken();
  }
  return await finishActivation();
}

// ── The way back out ──────────────────────────────────────────────────────────────────────────────

/**
 * DISCONNECT, the one button that undoes all of it.
 *
 * The card used to offer "Sign out of Overblast", which ended the `obs_` session and deliberately
 * left the brain running on its device token. That was two ideas in one card and only ever half an
 * answer to somebody who wanted this browser to stop being connected to their workspace. So this
 * does both halves, in the order that cannot strand a credential: the session is revoked at the
 * worker and unsealed here (`signOutOverblast`), then the device token is unsealed and the brain
 * gives up its settings row (`forgetOverblast`), and everything this browser had READ about the
 * workspace goes with them.
 *
 * WHAT IT DOES NOT DO IS REVOKE THE DEVICE at the console. The mint is per browser and the console
 * lists them; this browser throwing its own token away is the part it can do by itself, and it is
 * the part that matters here, because a token nobody holds cannot spend anything.
 *
 * The model stays remembered. It is a preference, not a credential, and somebody reconnecting the
 * same workspace an hour later should not have to choose it again.
 */
export async function disconnectOverblast(): Promise<void> {
  failure.value = null;
  try {
    await signOutOverblast();
    await forgetOverblast();
    rememberWorkspaceChoice(null);
  } catch (err) {
    say(err);
  } finally {
    // Whatever the calls answered, this browser is no longer holding what these facts described.
    facts.value = { ...noFacts(), model: facts.value.model };
    spaces.value = [];
    packs.value = [];
    balanceCents.value = 0;
    workspaceCents.value = null;
    currency.value = null;
    plan.value = null;
    comms.value = null;
    canBuy.value = null;
    refused.value = false;
    stopPurchaseWatch();
  }
}

/** Test seam: the module as a browser that has never opened it. */
export function resetActivateBrain(): void {
  open.value = false;
  facts.value = noFacts();
  rows.value = [];
  loadingModels.value = false;
  listIsFloor.value = false;
  query.value = "";
  token.value = "";
  saving.value = false;
  reading.value = false;
  failure.value = null;
  spaces.value = [];
  packs.value = [];
  balanceCents.value = 0;
  workspaceCents.value = null;
  currency.value = null;
  plan.value = null;
  comms.value = null;
  canBuy.value = null;
  refused.value = false;
  creditsRefused.value = false;
  refusedAtCents = null;
  pasting.value = false;
  remembered.value = false;
  lastWalletRead = 0;
  stopPurchaseWatch();
  walletInFlight = null;
  walletAgain = false;
  inFlight = null;
  stopListening?.();
  stopListening = null;
  tabId = null;
}
