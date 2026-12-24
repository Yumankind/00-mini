/**
 * "THIS COMPUTER" — the companion's state, polled like a brain's readiness.
 *
 * The card in Connections, the Git pane's remote buttons and the network policy's second road all
 * ask the same question ("is the engine on this machine there, and does it know this browser?"), and
 * they must never answer it differently. So it is asked HERE, on one timer, and everything else
 * reads the refs.
 *
 * THE FIVE STATES ARE NOT A GRADIENT, they are five different sentences:
 *   · `not-a-desktop` — a phone. There is no `00d` to find and the card is not shown at all.
 *   · `idle` — nothing has been asked yet (the boot, before the first probe).
 *   · `unreachable` — asked, and nothing useful answered. `error` carries WHY, and the why decides
 *     what the card offers: install it, run it, or (Safari) a road that does not go through
 *     localhost at all.
 *   · `found` — an engine with the companion routes is there, and it does not know this browser.
 *     The card asks for the six words.
 *   · `paired` — it knows this browser, and `scopes` says what that is worth.
 *
 * WHY IT POLLS, AND ONLY WHILE THE TAB IS VISIBLE. The companion is a process someone starts and
 * stops in a terminal; nothing tells a page that it died. Twenty seconds is the same bargain the
 * brain cards make — cheap enough to be invisible, fast enough that "it is gone" appears before the
 * person has tried to use it twice. A hidden tab polls nothing: a background tab pinging localhost
 * forever is exactly the behaviour that makes someone uninstall a thing.
 *
 * AND WHY IT STOPS. Nobody's browser has a
 * companion until they start one, so for almost every tab that twenty-second poll was a refused
 * connection three times a minute for as long as the tab lived — and `net::ERR_CONNECTION_REFUSED`
 * is written by the browser's own network stack, which no page can silence. The probe now climbs
 * `companion/schedule.ts`'s ladder (2 s, 5 s, 15 s, 60 s) and GIVES UP after the fifth refusal:
 * five console lines instead of an endless column. Nothing here logs a refusal of its own — the
 * browser has already said it once, and a second line saying the same thing is what turns a console
 * into noise. `gaveUp` is not a failure, it is the state the picker's Retry button acts on.
 *
 * WHAT IS REMEMBERED between reloads is three strings (`base`, `engineFp`, `fingerprint`) and never
 * a secret — the key itself lives in IndexedDB as a non-extractable `CryptoKey` and cannot be read
 * by this module or any other.
 */
import { computed, ref } from "vue";
import { COMPANION_KEY, kvDelete, kvGet, kvSet } from "../lib/kv.js";
import {
  DEFAULT_COMPANION_BASE,
  probeCompanion,
  type CompanionProbe,
  type ProbeEnv,
} from "../companion/probe.js";
import {
  CompanionError,
  fetchUrl,
  gitHttp,
  gitProxyBase,
  me,
  pair,
  revoke,
  runOnCompanion,
  type CompanionEnv,
  type CompanionRun,
  type CompanionRunInput,
} from "../companion/client.js";
import { forgetCompanionKey } from "../companion/key.js";
import {
  COMPANION_STEADY_MS,
  companionAnswered,
  companionGaveUp as ladderRanOut,
  nextProbeDelay,
  type CompanionStatus,
} from "../companion/schedule.js";
import { companionLine } from "../lib/companion-line.js";

export type { CompanionStatus };

/** What survives a reload. Three strings, no secret. */
export interface CompanionRecord {
  base: string;
  engineFp: string;
  /** THIS browser's fingerprint, as the engine filed it. Shown so two browsers can be told apart. */
  fingerprint: string;
}

const status = ref<CompanionStatus>("idle");
const engineName = ref("");
const engineFp = ref("");
const scopes = ref<string[]>([]);
/** The Mac-side agents a command may run in. Empty until the `terminal` grant says otherwise. */
const agents = ref<{ id: string; name: string }[]>([]);
const problem = ref<string | null>(null);
const base = ref(DEFAULT_COMPANION_BASE);
const deviceFp = ref("");
const busy = ref(false);
/** The ladder has run out: nothing more will be asked until somebody asks for it. */
const gaveUp = ref(false);
/** Refusals in a row. Zero the moment anything answers, and zero on every user-driven restart. */
let attempts = 0;

export const companionStatus = computed(() => status.value);
export const companionName = computed(() => engineName.value || "This computer");
export const companionScopes = computed(() => scopes.value);
export const companionProblem = computed(() => problem.value);
export const companionBase = computed(() => base.value);
export const companionDeviceFp = computed(() => deviceFp.value);
export const companionBusy = computed(() => busy.value);
export const companionPaired = computed(() => status.value === "paired");
/** The card is not drawn at all on a surface that cannot have an engine. */
export const companionHidden = computed(() => status.value === "not-a-desktop");
/** Nothing more is being asked. The one thing the Retry button is rendered from. */
export const companionGaveUp = computed(() => gaveUp.value);
/** The line the card and the picker both show, from one rule (`lib/companion-line.ts`). */
export const companionLineState = computed(() => companionLine({ status: status.value, gaveUp: gaveUp.value }));

export interface CompanionDeps extends CompanionEnv, ProbeEnv {
  /** Is the tab in front? A hidden tab polls nothing. */
  visible?: () => boolean;
}

let deps: CompanionDeps = {};

/**
 * What this session knows about the grant, beside what IndexedDB remembers.
 *
 * The kv store is best-effort by design (`lib/kv.ts`: every failure means "not remembered"), and a
 * browser that refuses to write must not lose a pairing it just made twenty seconds later on the
 * next poll. So the record lives here for the session and in kv for the next one.
 */
let live: CompanionRecord | null = null;

export function configureCompanion(next: CompanionDeps): void {
  deps = next;
}

function visible(): boolean {
  if (deps.visible) return deps.visible();
  if (typeof document === "undefined") return true;
  return document.visibilityState !== "hidden";
}

/** For tests, and for the "forget everything" path a cleared browser takes. */
export function resetCompanion(): void {
  live = null;
  status.value = "idle";
  engineName.value = "";
  engineFp.value = "";
  scopes.value = [];
  agents.value = [];
  problem.value = null;
  base.value = DEFAULT_COMPANION_BASE;
  deviceFp.value = "";
  busy.value = false;
  gaveUp.value = false;
  attempts = 0;
}

function applyProbe(result: CompanionProbe): void {
  if (result.state === "not-a-desktop") {
    status.value = "not-a-desktop";
    problem.value = null;
    return;
  }
  if (result.state === "unreachable") {
    status.value = "unreachable";
    problem.value = result.reason;
    scopes.value = [];
    agents.value = [];
    return;
  }
  engineName.value = result.name;
  engineFp.value = result.engineFp;
  problem.value = null;
  status.value = "found";
}

/**
 * The `me` call is what makes a REVOKED grant visible — the key is still in this browser, the probe
 * still finds the engine, and only the signed call can say that the grant behind it is gone. When it
 * says so the record is dropped, because a card offering "Disconnect" for a grant that does not
 * exist is a lie a person cannot act on.
 */
export async function probeCompanionNow(): Promise<CompanionStatus> {
  const wasPaired = status.value === "paired";
  if (!wasPaired) status.value = "probing";
  const record = live ?? (await kvGet<CompanionRecord>(COMPANION_KEY));
  if (record?.base) base.value = record.base;
  applyProbe(await probeCompanion(base.value, deps));
  // The ladder's counter, kept HERE rather than in the watch: the card's own probe on open and the
  // Retry button go through this function too, and a counter the watch owned would let those two
  // walk past the give-up without ever reaching it.
  attempts = companionAnswered(status.value) ? 0 : attempts + 1;
  gaveUp.value = ladderRanOut(attempts, status.value);
  if (status.value !== "found") return status.value;
  if (!record || record.engineFp !== engineFp.value) return status.value;
  try {
    const identity = await me(base.value, engineFp.value, deps);
    engineName.value = identity.engineName || engineName.value;
    scopes.value = identity.scopes;
    agents.value = identity.agents;
    deviceFp.value = identity.fingerprint;
    status.value = "paired";
  } catch (err) {
    // The engine is there and says this browser is not paired (or not paired any more). Keep the
    // card in `found` so the person can enter a new code, and drop what we remembered.
    if (err instanceof CompanionError) {
      live = null;
      await kvDelete(COMPANION_KEY);
    }
    scopes.value = [];
    agents.value = [];
    deviceFp.value = "";
  }
  return status.value;
}

/**
 * The running watch's "start over, from the first rung, now". Module-level because the thing that
 * wants the ladder restarted is never the watch — it is a button, a pairing, or a git push — and
 * none of those hold the stopper the watch handed back to `App.vue`.
 */
let kick: (() => void) | null = null;

/**
 * A CHAIN OF TIMEOUTS AND NOT AN INTERVAL, because the whole point is that the gap grows and then
 * ends. The first probe is immediate and happens even in a hidden tab (that one is the answer the
 * whole app is waiting for); every one after it is skipped while the tab is hidden, and a skip costs
 * no rung — a person who came back to the tab after an hour has not used up their five tries.
 */
export function startCompanionWatch(everyMs = COMPANION_STEADY_MS): () => void {
  let timer: ReturnType<typeof setTimeout> | null = null;
  let stopped = false;

  const arm = (delay: number | null): void => {
    if (stopped || delay === null) return;
    timer = setTimeout(() => void round(), delay);
  };

  /**
   * One probe, then the next gap — and `attempts` is READ AFTER the await, deliberately.
   *
   * Written as `nextProbeDelay(attempts, await probeCompanionNow())` it is a real bug and an
   * invisible one: JavaScript evaluates arguments left to right, so `attempts` would be the count
   * from BEFORE this probe, the ladder would be one rung behind itself all the way down, and it
   * would take SIX requests to stop rather than five. Found live on 2026-09-12 by counting the
   * console lines, which is the only place it shows.
   */
  const probeThenSchedule = async (): Promise<void> => {
    const state = await probeCompanionNow();
    arm(nextProbeDelay(attempts, state, everyMs));
  };

  const round = async (): Promise<void> => {
    if (stopped) return;
    // A hidden tab asks nothing and spends nothing: it comes back at the steady interval to see
    // whether it is in front again.
    if (!visible()) return arm(everyMs);
    await probeThenSchedule();
  };

  kick = () => {
    if (stopped) return;
    if (timer) clearTimeout(timer);
    void probeThenSchedule();
  };

  void probeThenSchedule();

  return () => {
    stopped = true;
    kick = null;
    if (timer) clearTimeout(timer);
  };
}

/**
 * PUT THE LADDER BACK ON ITS FIRST RUNG — the Retry button, and every action that needs the
 * companion enough to be evidence that it might be there now.
 *
 * Pressing Retry is a person saying "I have just started it". Pairing, cloning and pushing are the
 * same claim made by doing something. So all of them land here, the counter goes to zero, and the
 * next refusal starts a fresh two seconds rather than the sixth line in a console.
 */
export function retryCompanion(): void {
  attempts = 0;
  gaveUp.value = false;
  if (kick) kick();
  else void probeCompanionNow();
}

/** The six words from the terminal. On success the grant is remembered and the card flips. */
export async function connect(code: string, opts: { name?: string; agentId?: string } = {}): Promise<boolean> {
  if (!engineFp.value) {
    problem.value = "There is no companion to pair with yet.";
    return false;
  }
  busy.value = true;
  problem.value = null;
  try {
    const identity = await pair(
      {
        base: base.value,
        engineFp: engineFp.value,
        code,
        name: opts.name ?? "00 Mini in this browser",
        agentId: opts.agentId ?? "",
      },
      deps,
    );
    scopes.value = identity.scopes;
    agents.value = identity.agents;
    deviceFp.value = identity.fingerprint;
    engineName.value = identity.engineName || engineName.value;
    status.value = "paired";
    live = { base: base.value, engineFp: engineFp.value, fingerprint: identity.fingerprint };
    await kvSet(COMPANION_KEY, live);
    return true;
  } catch (err) {
    problem.value = err instanceof Error ? err.message : String(err);
    return false;
  } finally {
    busy.value = false;
  }
}

/**
 * Hand the grant back and forget the key.
 *
 * The local half happens whatever the engine says (see `revoke`): a person who pressed Disconnect
 * has disconnected, and a key this browser has thrown away cannot sign anything even if the engine
 * still lists it.
 */
export async function disconnect(): Promise<void> {
  busy.value = true;
  try {
    const fp = engineFp.value;
    if (fp) {
      await revoke(base.value, fp, deps);
      await forgetCompanionKey(fp, deps);
    }
    live = null;
    await kvDelete(COMPANION_KEY);
    scopes.value = [];
    agents.value = [];
    deviceFp.value = "";
    status.value = fp ? "found" : "idle";
  } finally {
    busy.value = false;
  }
}

// ── What the runtime and the panes read ──────────────────────────────────────────────────────────

/**
 * True when the companion is paired AND that grant carries this scope.
 *
 * A `false` here is the moment somebody tried to USE the companion — a clone, a push, an `http_get`
 * that wanted this network — so if the ladder had given up, this is the evidence that says try
 * again. It costs one request and it is the difference between "push failed" and "push failed, and
 * the app noticed you had started the companion in between".
 */
export function companionHasScope(scope: string): boolean {
  if (status.value === "paired" && scopes.value.includes(scope)) return true;
  if (gaveUp.value) retryCompanion();
  return false;
}

/**
 * The git road, or `null`. Read at CALL time by the delegating ops in `src/companion/git.ts`, so a
 * companion that appears or goes away mid-session needs nothing rebuilt.
 */
export function companionGitRemote(): { http: ReturnType<typeof gitHttp>; corsProxy: string } | null {
  if (!companionHasScope("git")) return null;
  return { http: gitHttp(base.value, engineFp.value, deps), corsProxy: gitProxyBase(base.value) };
}

/**
 * THE `terminal` GRANT, as the one question every caller asks: may a command go to that computer?
 *
 * It is `companionHasScope("terminal")` and nothing else, which is the point: the engine composes
 * the effective scope list on the same `/me` poll that answers `git` and `fetch`, so the tool table,
 * the shell builtin and anything else read one fact with one age. A grant turned off on the Mac
 * takes the tool away on the next poll without this app knowing what a device permission is.
 */
export const companionCanRun = computed(() => status.value === "paired" && scopes.value.includes("terminal"));

/** The Mac-side agents a command may run in, in the engine's order. */
export const companionAgents = computed(() => agents.value);

/**
 * Run ONE command on the paired computer, and nothing else.
 *
 * NOBODY IS ASKED HERE. The approval belongs to the two places a command is composed: `mac_run`
 * (`runtime/mac-run.ts`) and the shell's `mac` builtin, because those are the only two that can show
 * the person what they are approving. A store function that asked would be a third dialog nobody
 * could find the source of; a store function that ran without one would be the road somebody reaches
 * by accident. So this signs and posts, and its caller has already got the yes.
 */
export async function companionRun(input: CompanionRunInput): Promise<CompanionRun> {
  if (!companionHasScope("terminal")) {
    throw new CompanionError("this computer has not granted this browser the terminal grant", "grant_refused");
  }
  // The agent is named when the Mac offered one, so a computer with several agents does not have to
  // ask a question the person has already answered by connecting this browser.
  const agentId = agents.value[0]?.id;
  return runOnCompanion(base.value, engineFp.value, { ...input, ...(agentId ? { agentId } : {}) }, deps);
}

/** `NetworkPolicy.proxy`'s answer when the companion can fetch for us, else `null`. */
export async function companionProxyTarget(url: URL): Promise<{ url: string; headers: Record<string, string> } | null> {
  if (!companionHasScope("fetch")) return null;
  return fetchUrl(base.value, engineFp.value, url.href, deps);
}

/** Why a remote git action is not available, or `null` when it is. One sentence, said everywhere. */
export function companionGitBlocked(): string | null {
  if (status.value === "paired") return companionHasScope("git") ? null : "this computer did not grant git.";
  if (status.value === "not-a-desktop") return "Clone, push and pull need a computer running 00.";
  if (status.value === "found") return "Connect this computer in Connections → This computer.";
  return "Connect this computer (Connections → This computer) — nothing leaves this browser until you do.";
}
