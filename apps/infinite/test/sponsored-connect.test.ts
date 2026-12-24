/**
 * SIGNING A PERSON IN TO SPONSOREDTOKENS, AND SPENDING THE PUBLIC POOL.
 *
 * Four layers, in the order they decide anything, exactly as `activate-brain.test.ts` walks the
 * Overblast trip: the pure rules (`lib/sponsored-connect.ts`) over plain values with no network; the
 * readers of `lib/sponsored-api.ts` over bodies the site could really answer with; the store
 * (`state/sponsored.ts`) driven by a fake site and an owned agent; and the two surfaces — the tile,
 * rendered through `vue/server-renderer`, and the thread's own reducer, which is where the sponsor
 * of an answer ends up.
 *
 * THE FAKE SITE is a routing table keyed `"<METHOD> <path>"` and records every call, so a test can
 * pin the BEARER as well as the answer: the whole point of this road is that a person's own token
 * travels as a plain bearer and nothing is signed.
 */
import { readFileSync } from "node:fs";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createSSRApp, shallowRef } from "vue";
import { renderToString } from "vue/server-renderer";
import { parseSponsorFooter, type Sponsor, type SponsoredBalance } from "@00/agent-models";
import type { AgentEvent } from "@00/agent-runtime";
import {
  emptyConversation,
  linkSponsor,
  reduceEvent,
  type ConversationState,
  type SponsorLinks,
} from "../src/lib/conversation.js";
import SponsorLine from "../src/components/SponsorLine.vue";
import { tileModelLine } from "../src/lib/brain-tile.js";
import { challengeFor, readPending } from "../src/lib/overblast-connect.js";
import {
  SPONSORED_CLIENT_ID,
  SPONSORED_PENDING_KEY,
  SPONSORED_RETURN_PATH,
  SPONSORED_TOPUP_KEY,
  readSponsoredReturn,
  sponsoredAuthorizeUrl,
  sponsoredOrigin,
  sponsoredRedirectUri,
  sponsoredTopUpUrl,
} from "../src/lib/sponsored-connect.js";
import { MODEL_NOT_ALLOWED_CODE, NO_MODEL_POLICY_CODE, POOL_ONLY_CODE, runErrorDetails, runErrorLine } from "../src/lib/brains.js";
import { isSponsoredShortage } from "../src/lib/sponsored-refusal.js";
import { SPONSOR_HOLD_MS, sponsorRotator } from "../src/lib/sponsored-impressions.js";
import {
  SPONSORED_MODELS_PATH,
  SPONSORED_PREFERRED_MODEL,
  SPONSORED_PREFIX,
  SPONSORED_REGIONS_PATH,
  fetchSponsoredModels,
  isSponsoredAutoRow,
  pickSponsoredModel,
  poolRowsOnly,
  sponsoredAutoRow,
  readRegionModels,
  readSponsoredModels,
  resetSponsoredCatalog,
  sponsoredCatalog,
  sponsoredDefaultModel,
  stripSponsoredPrefix,
  withSponsoredPrefix,
} from "../src/lib/sponsored-models.js";
import {
  SponsoredApiError,
  allowanceCurrency,
  allowanceLine,
  allowanceResetLine,
  paidBalanceLine,
  paidByLine,
  readApp,
  readPaid,
  readAllowance,
  readPerson,
  readSponsor,
  readSponsoredMe,
  readSponsoredSession,
} from "../src/lib/sponsored-api.js";
import { answeredByLine, type BrainStamp } from "../src/lib/model-chip.js";
import { SPONSORED_CONNECT_PATH, isAppUrl, isSponsoredConnectUrl } from "../src/mini/nav.js";
import { fake, resetFake, PASSWORD } from "./brain-helpers.js";

vi.mock("../src/state/agent.js", () => ({ agent: shallowRef(fake) }));

const store = new Map<string, string>();
Object.defineProperty(globalThis, "localStorage", {
  configurable: true,
  value: {
    getItem: (key: string) => store.get(key) ?? null,
    setItem: (key: string, value: string) => void store.set(key, value),
    removeItem: (key: string) => void store.delete(key),
  },
});

/**
 * A TOP-UP'S STATE LIVES IN `sessionStorage`, NOT `localStorage`, see `SPONSORED_TOPUP_KEY`. Two
 * stores, two shims, because a test that shared one would pass over a store the app does not use.
 */
const sessionStore = new Map<string, string>();
Object.defineProperty(globalThis, "sessionStorage", {
  configurable: true,
  value: {
    getItem: (key: string) => sessionStore.get(key) ?? null,
    setItem: (key: string, value: string) => void sessionStore.set(key, value),
    removeItem: (key: string) => void sessionStore.delete(key),
  },
});

const { brainCardWanted, resetConnections, selectedBrain, settings } = await import("../src/state/connections.js");
const {
  SPONSORED_TOKEN_SECRET,
  chooseSponsoredModel,
  chooseSponsoredRotate,
  noteSponsoredAnswer,
  sponsoredNeedsVault,
  continueSponsoredAfterVault,
  disconnectSponsored,
  loadSponsoredToken,
  redeemSponsoredConnectCode,
  refreshSponsoredMe,
  refreshSponsoredModels,
  resetSponsoredAccount,
  resumeSponsoredConnect,
  sponsoredAllowance,
  sponsoredError,
  sponsoredLastSponsor,
  sponsoredLastModel,
  sponsoredModel,
  sponsoredModelLabel,
  sponsoredModels,
  sponsoredPaid,
  sponsoredPaidBy,
  sponsoredPerson,
  sponsoredNotice,
  sponsoredRotate,
  sponsoredShortage,
  sponsoredSignedIn,
  sponsoredTopUpOffered,
  startSponsoredSignIn,
  startSponsoredTopUp,
} = await import("../src/state/sponsored.js");
const { SPONSORED_TOPUP_READS_MS, resumeSponsoredTopUp } = await import("../src/state/sponsored.js");
const { noteSponsoredRefusal } = await import("../src/state/sponsored.js");
/**
 * The names bag the thread draws its receipts with, and the sponsored half of it, which is the pool's
 * own catalogue read through the store. Imported here rather than stubbed: the point of the round is
 * that the list the tile shows and the name under an answer are the same list.
 */
const { brainNames } = await import("../src/state/model-choice.js");
const { forgetSponsorLinks, noteSponsoredBalance } = await import("../src/lib/sponsored-balance.js");
/**
 * THE THREAD'S OWN REDUCER, over the runtime's real event, because the sentence a person reads for
 * a refused turn is decided in `apply`, and a test of the store alone would not catch the day that
 * wiring is lost.
 */
const { apply, rows, startNewSession } = await import("../src/state/conversation.js");
const { refreshVault, resetVaultState, unlock } = await import("../src/state/vault.js");
/**
 * THE OTHER RETURN PAGE, imported here on purpose: this file is where the two trips meet, and the
 * bug they produced together (the Overblast modal opening over a sponsored sign-in) can only be
 * pinned by a test that has both stores in it.
 */
const { activateError, activateOpen, resetActivateBrain, resumeOverblastConnect } = await import(
  "../src/state/activate-brain.js"
);
const { CONNECT_PENDING_KEY, CONNECT_RETURN_PATH } = await import("../src/lib/overblast-connect.js");
const SponsoredSetup = (await import("../src/components/SponsoredSetup.vue")).default;

const ORIGIN = "https://mini.0-0.chat";
const SITE = "https://sponsoredtokens.com";
const REDIRECT = `${ORIGIN}${SPONSORED_RETURN_PATH}`;
/** The shape the site mints: `sk-st-p-<12>.<43>`. Pinned nowhere in the app, quoted here once. */
const TOKEN = `sk-st-p-${"a".repeat(12)}.${"b".repeat(43)}`;
/** The preferred model as the pool's door spells it for a person: the purse, then the model. */
const POOL_PREFERRED = `${SPONSORED_PREFIX}${SPONSORED_PREFERRED_MODEL}`;

interface Seen {
  key: string;
  url: string;
  body: Record<string, unknown> | null;
  auth: string | null;
}

let seen: Seen[] = [];

function site(routes: Record<string, unknown>): typeof globalThis.fetch {
  return vi.fn(async (url: string, init?: RequestInit) => {
    const method = (init?.method ?? "GET").toUpperCase();
    const key = `${method} ${new URL(url).pathname}`;
    const headers = (init?.headers ?? {}) as Record<string, string>;
    seen.push({
      key,
      url: String(url),
      body: init?.body ? (JSON.parse(String(init.body)) as Record<string, unknown>) : null,
      auth: headers.authorization ?? null,
    });
    const route = routes[key];
    if (route === undefined) {
      return { ok: false, status: 404, text: async () => JSON.stringify({ error: `no route for ${key}` }) };
    }
    const pair = Array.isArray(route) && typeof route[0] === "number" ? (route as [number, unknown]) : null;
    const status = pair ? pair[0] : 200;
    const body = pair ? pair[1] : route;
    return { ok: status < 400, status, json: async () => body, text: async () => JSON.stringify(body) };
  }) as unknown as typeof globalThis.fetch;
}

/** The allowance the worker really answers with: a weekly budget counted in `usd_cents`. */
const ALLOWANCE = {
  unit: "usd_cents",
  budgetCents: 500,
  usedCents: 160,
  remainingCents: 340,
  week: "2026-W38",
  weekStart: "2026-09-14",
  resetsAt: "2026-09-21T00:00:00.000Z",
  day: "2026-09-18",
};

/** What `GET /api/people/me` answers, with the halves a test wants to vary put over it. */
function me(over: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    person: { id: "per_1", displayName: "Sam" },
    allowance: ALLOWANCE,
    lastSponsor: { name: "Acme", url: "https://acme.example" },
    pool: { remainingCents: 120_000 },
    device: { id: "dev_1", clientName: "00 Mini", appId: "app_00mini", expiresAt: "2026-10-18", ttlDays: 30 },
    ...over,
  };
}

/**
 * What an ANSWER said is left, as the pool's `x-sponsored-*` headers were read into it
 * (`@00/agent-models::readSponsoredBalance`). The store is driven with this and never with a fetch,
 * which is the whole point of the round: a balance after every sentence costs no request.
 */
function balance(over: Partial<SponsoredBalance> = {}): SponsoredBalance {
  return {
    remainingCents: 280,
    budgetCents: 500,
    resetsAt: "2026-09-28T00:00:00.000Z",
    paidCents: null,
    paidBy: "pool",
    sponsor: { name: "Acme", url: "https://acme.example" },
    ...over,
  };
}

function people(over: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    "POST /api/people/connect/token": {
      personToken: TOKEN,
      expiresAt: "2026-10-18T00:00:00.000Z",
      person: { id: "per_1", displayName: "Sam" },
      allowance: ALLOWANCE,
    },
    "GET /api/people/me": me(),
    "DELETE /api/people/token": { revoked: true },
    // The pool's own catalogue for this caller, in OpenAI's shape, and the public region list under
    // it. Both are what the live site answers, and the catalogue's rows carry the `sponsored/`
    // prefix, because a person token may spend nothing else.
    "GET /api/v1/models": {
      data: [{ id: "sponsored/openai/gpt-6" }, { id: POOL_PREFERRED, name: "Claude Opus 5" }],
    },
    "GET /api/models/regions": { regions: { eu: ["anthropic/claude-opus-5", "mistral/large"], us: ["openai/gpt-6"] } },
    ...over,
  };
}

/** A sign-in this browser started, as `startSponsoredSignIn` would have left it. */
function pendingSignIn(state = "st-1", verifier = "v".repeat(43)): void {
  store.set(SPONSORED_PENDING_KEY, JSON.stringify({ state, verifier, redirectUri: REDIRECT, at: Date.now() }));
}

beforeEach(async () => {
  store.clear();
  sessionStore.clear();
  seen = [];
  startNewSession();
  resetFake();
  resetConnections();
  resetSponsoredAccount();
  resetSponsoredCatalog();
  resetVaultState();
  fake.vault.unlocked = true;
  await refreshVault();
});

afterEach(() => {
  resetSponsoredAccount();
  resetConnections();
  vi.unstubAllGlobals();
});

// ── The rules, with no network in them ────────────────────────────────────────────────────────────

describe("the sponsored sign-in's addresses", () => {
  it("builds the authorize URL the site registered, with an S256 challenge", () => {
    const url = sponsoredAuthorizeUrl({
      siteOrigin: SITE,
      redirectUri: REDIRECT,
      challenge: "chal",
      state: "st-1",
    });
    expect(url).toBe(
      `${SITE}/connect?client_id=app_00mini&redirect_uri=${encodeURIComponent(REDIRECT)}` +
        "&state=st-1&code_challenge=chal&code_challenge_method=S256",
    );
    // THE APP'S ID, not a client name: every people door answers `unknown_client` to `00-mini`,
    // confirmed against the live client door on 2026-09-18.
    expect(SPONSORED_CLIENT_ID).toBe("app_00mini");
  });

  it("answers null rather than half a URL when a piece is missing", () => {
    const base = { siteOrigin: SITE, redirectUri: REDIRECT, challenge: "c", state: "s" };
    expect(sponsoredAuthorizeUrl({ ...base, siteOrigin: "" })).toBeNull();
    expect(sponsoredAuthorizeUrl({ ...base, redirectUri: "" })).toBeNull();
    expect(sponsoredAuthorizeUrl({ ...base, challenge: "" })).toBeNull();
    expect(sponsoredAuthorizeUrl({ ...base, state: "" })).toBeNull();
  });

  it("derives the redirect from this app's own origin, and the dev ports with it", () => {
    expect(sponsoredRedirectUri(ORIGIN)).toBe(REDIRECT);
    expect(sponsoredRedirectUri("http://localhost:5199")).toBe("http://localhost:5199/connect/sponsored");
    expect(sponsoredRedirectUri("")).toBe("");
  });

  it("has a site by default, and none at all when a build turns it off", () => {
    expect(sponsoredOrigin()).toBe(SITE);
    expect(sponsoredOrigin("off")).toBe("");
    expect(sponsoredOrigin("https://nothing.invalid")).toBe("");
    expect(sponsoredOrigin("not a url")).toBe("");
  });

  it("reads the return, refusal first", () => {
    expect(readSponsoredReturn(`${REDIRECT}?code=c1&state=s1`)).toEqual({ kind: "signin", code: "c1", state: "s1" });
    expect(readSponsoredReturn(`${REDIRECT}?error=access_denied&error_description=You+said+no`)).toEqual({
      kind: "refused",
      reason: "You said no",
    });
    // A refusal that also carries a code is a refusal: redeeming it would fail at the site and be
    // reported as a network problem instead of as "you pressed Cancel".
    expect(readSponsoredReturn(`${REDIRECT}?code=c1&state=s1&error=access_denied`).kind).toBe("refused");
    expect(readSponsoredReturn(`${ORIGIN}/app`)).toEqual({ kind: "none" });
    expect(readSponsoredReturn(`${REDIRECT}?code=c1`)).toEqual({ kind: "none" });
  });

  /** The same rule as `readConnectReturn`'s, and for the same bug: whose `code` is this? */
  it("answers none to a code that came back to the Overblast return page", () => {
    expect(readSponsoredReturn(`${ORIGIN}/connect/overblast?code=c1&state=s1`)).toEqual({ kind: "none" });
    expect(readSponsoredReturn(`${ORIGIN}/connect/overblast?error=access_denied`)).toEqual({ kind: "none" });
    expect(readSponsoredReturn(`${ORIGIN}/app?code=c1&state=s1`)).toEqual({ kind: "none" });
    expect(readSponsoredReturn(`${REDIRECT}/?code=c1&state=s1`)).toEqual({ kind: "signin", code: "c1", state: "s1" });
  });

  it("is the app's own URL, so the return boots the app and not a marketing page", () => {
    expect(SPONSORED_CONNECT_PATH).toBe(SPONSORED_RETURN_PATH);
    expect(isSponsoredConnectUrl(`${REDIRECT}?code=c1&state=s`)).toBe(true);
    expect(isSponsoredConnectUrl(`${ORIGIN}/connect/overblast`)).toBe(false);
    expect(isAppUrl(`${REDIRECT}?code=c1&state=s`)).toBe(true);
  });

  it("opens the site with a verifier remembered for the tab that comes back", async () => {
    vi.stubGlobal("location", { origin: ORIGIN, href: `${ORIGIN}/app` });
    const url = await startSponsoredSignIn();
    expect(url).toContain(`${SITE}/connect?`);
    const pending = readPending(store.get(SPONSORED_PENDING_KEY));
    expect(pending?.redirectUri).toBe(REDIRECT);
    expect(pending?.verifier).toHaveLength(43);
    // The challenge on the wire is the digest of the verifier that was kept, and never the verifier.
    expect(url).toContain(`code_challenge=${encodeURIComponent(await challengeFor(pending!.verifier))}`);
    expect(url).not.toContain(pending!.verifier);
  });

  it("keeps its pending sign-in apart from the Overblast one", async () => {
    vi.stubGlobal("location", { origin: ORIGIN, href: `${ORIGIN}/app` });
    await startSponsoredSignIn();
    expect(store.has(SPONSORED_PENDING_KEY)).toBe(true);
    expect(store.has("00.infinite.overblastConnect")).toBe(false);
  });

  it("says so rather than opening a tab to nowhere on a build with no origin", async () => {
    expect(await startSponsoredSignIn()).toBeNull();
    expect(sponsoredError.value).toContain("no sponsored tokens site");
  });
});

// ── What the site answers ─────────────────────────────────────────────────────────────────────────

describe("the answers, read defensively", () => {
  it("takes a token and refuses a body with none", () => {
    const session = readSponsoredSession({
      personToken: TOKEN,
      expiresAt: "2026-10-18T00:00:00.000Z",
      person: { id: "per_1", displayName: "Sam" },
      allowance: ALLOWANCE,
    });
    expect(session.personToken).toBe(TOKEN);
    expect(session.person).toEqual({ id: "per_1", displayName: "Sam" });
    expect(session.allowance?.remainingCents).toBe(340);
    expect(() => readSponsoredSession({})).toThrow(SponsoredApiError);
  });

  it("reads a person with no display name, and nobody at all as null", () => {
    expect(readPerson({ id: "per_1" })).toEqual({ id: "per_1", displayName: null });
    expect(readPerson({ id: "per_1", displayName: "  " })).toEqual({ id: "per_1", displayName: null });
    expect(readPerson({})).toBeNull();
    expect(readPerson(null)).toBeNull();
  });

  it("reads the weekly budget, and both spellings of what is left", () => {
    expect(readAllowance(ALLOWANCE)).toEqual({
      unit: "usd_cents",
      budgetCents: 500,
      usedCents: 160,
      remainingCents: 340,
      resetsAt: "2026-09-21T00:00:00.000Z",
      week: "2026-W38",
    });
    // A pool that counted something other than money would spell the same two facts this way.
    expect(readAllowance({ unit: "answers", remaining: 12, limit: 20 })).toMatchObject({
      unit: "answers",
      remainingCents: 12,
      budgetCents: 20,
    });
    expect(readAllowance({ resetsAt: "2026-09-21T00:00:00.000Z" })?.resetsAt).toBeTruthy();
    expect(readAllowance({})).toBeNull();
    expect(readAllowance(null)).toBeNull();
  });

  it("reads a sponsor, and drops a link a browser would refuse", () => {
    expect(readSponsor({ name: "Acme", url: "https://acme.example" })).toEqual({
      name: "Acme",
      url: "https://acme.example",
    });
    expect(readSponsor({ name: "Acme", url: "javascript:alert(1)" })).toEqual({ name: "Acme", url: null });
    expect(readSponsor({ url: "https://acme.example" })).toBeNull();
    expect(readSponsor(null)).toBeNull();
  });

  it("reads `/me` with every half missing, because the site is being built beside this", () => {
    expect(readSponsoredMe({})).toEqual({
      person: null,
      allowance: null,
      lastSponsor: null,
      pool: null,
      paid: null,
      app: null,
    });
    expect(readSponsoredMe({ pool: { remainingCents: 100 } }).pool).toEqual({ remainingCents: 100 });
  });
});

describe("what the card says about an allowance", () => {
  it("counts cents as money, and nothing else as money", () => {
    expect(allowanceCurrency("usd_cents")).toBe("usd");
    expect(allowanceCurrency("EUR_CENTS")).toBe("eur");
    expect(allowanceCurrency("answers")).toBeNull();
    expect(allowanceCurrency(null)).toBeNull();
  });

  it("says what is left of this week's budget, in dollars", () => {
    const line = allowanceLine(readAllowance(ALLOWANCE));
    expect(line).toContain("3.40");
    expect(line).toContain("5.00");
  });

  it("says only what is left when the pool named no budget, in the pool's own word", () => {
    expect(allowanceLine(readAllowance({ unit: "answers", remaining: 12 }))).toBe("12 answers left");
  });

  it("says nothing at all about an amount nobody reported", () => {
    expect(allowanceLine(readAllowance({ resetsAt: "2026-09-21T00:00:00.000Z" }))).toBeNull();
    expect(allowanceLine(null)).toBeNull();
  });

  it("names the reset only when the stamp is one", () => {
    expect(allowanceResetLine(readAllowance(ALLOWANCE))).toMatch(/2026/);
    expect(allowanceResetLine(readAllowance({ resetsAt: "the day after tomorrow" }))).toBeNull();
    expect(allowanceResetLine(null)).toBeNull();
  });
});

// ── The trip, end to end ──────────────────────────────────────────────────────────────────────────

describe("the return from sponsoredtokens", () => {
  it("redeems the code, seals the token and selects the brain", async () => {
    vi.stubGlobal("fetch", site(people()));
    pendingSignIn();

    expect(await redeemSponsoredConnectCode("c1", "st-1")).toBe(true);

    const exchange = seen.find((s) => s.key === "POST /api/people/connect/token");
    expect(exchange?.body).toEqual({
      code: "c1",
      code_verifier: "v".repeat(43),
      client_id: "app_00mini",
      redirect_uri: REDIRECT,
    });
    // The exchange carries no bearer — there is nothing to carry one with yet — and `/me` carries
    // the token it just answered with.
    expect(exchange?.auth).toBeNull();
    expect(seen.find((s) => s.key === "GET /api/people/me")?.auth).toBe(`Bearer ${TOKEN}`);

    expect(fake.sealed.get(SPONSORED_TOKEN_SECRET)).toBe(TOKEN);
    expect(settings.value.sponsored?.person).toEqual({ id: "per_1", name: "Sam" });
    expect(selectedBrain.value).toBe("sponsored");
    expect(sponsoredSignedIn.value).toBe(true);
    expect(sponsoredPerson.value?.displayName).toBe("Sam");
    expect(sponsoredLastSponsor.value).toEqual({ name: "Acme", url: "https://acme.example" });
    // And the verifier is spent, whatever happens next.
    expect(store.has(SPONSORED_PENDING_KEY)).toBe(false);
  });

  it("refuses a code whose state this browser never issued, and spends nothing", async () => {
    vi.stubGlobal("fetch", site(people()));
    pendingSignIn("st-1");
    expect(await redeemSponsoredConnectCode("c1", "somebody-elses-state")).toBe(false);
    expect(sponsoredError.value).toContain("did not start in this browser");
    expect(seen).toHaveLength(0);
    expect(sponsoredSignedIn.value).toBe(false);
  });

  it("refuses a return with no sign-in started at all", async () => {
    vi.stubGlobal("fetch", site(people()));
    expect(await redeemSponsoredConnectCode("c1", "st-1")).toBe(false);
    expect(seen).toHaveLength(0);
  });

  it("reports the site's own refusal and holds no token", async () => {
    vi.stubGlobal("fetch", site({ "POST /api/people/connect/token": [400, { error: "invalid_grant" }] }));
    pendingSignIn();
    expect(await redeemSponsoredConnectCode("c1", "st-1")).toBe(false);
    expect(sponsoredError.value).toContain("invalid_grant");
    expect(sponsoredSignedIn.value).toBe(false);
    expect(fake.sealed.has(SPONSORED_TOKEN_SECRET)).toBe(false);
  });

  it("reads the code off the URL, and answers instantly to a URL that is not its own", async () => {
    vi.stubGlobal("fetch", site(people()));
    await resumeSponsoredConnect(`${ORIGIN}/app`);
    expect(seen).toHaveLength(0);
    pendingSignIn();
    await resumeSponsoredConnect(`${REDIRECT}?code=c1&state=st-1`);
    expect(sponsoredSignedIn.value).toBe(true);
  });

  it("says the site's refusal without calling anything", async () => {
    vi.stubGlobal("fetch", site(people()));
    await resumeSponsoredConnect(`${REDIRECT}?error=access_denied&error_description=Not+today`);
    expect(sponsoredError.value).toBe("Not today");
    expect(seen).toHaveLength(0);
  });
});

describe("the vault, which is shut in the tab the site sends back", () => {
  it("holds the token in memory, seals nothing, and leaves the brain unchosen", async () => {
    fake.vault.unlocked = false;
    await refreshVault();
    vi.stubGlobal("fetch", site(people()));
    pendingSignIn();

    expect(await redeemSponsoredConnectCode("c1", "st-1")).toBe(true);
    expect(sponsoredSignedIn.value).toBe(true);
    expect(fake.sealed.has(SPONSORED_TOKEN_SECRET)).toBe(false);
    expect(settings.value.sponsored).toBeUndefined();
    expect(selectedBrain.value).toBe("auto");
  });

  it("seals it and chooses the brain the moment the vault opens", async () => {
    fake.vault.unlocked = false;
    await refreshVault();
    vi.stubGlobal("fetch", site(people()));
    pendingSignIn();
    await redeemSponsoredConnectCode("c1", "st-1");

    // The form is on screen for exactly as long as the token has nowhere to go.
    expect(sponsoredNeedsVault.value).toBe(true);
    expect(await unlock(PASSWORD)).toBe(true);
    expect(sponsoredNeedsVault.value).toBe(false);
    expect(fake.sealed.get(SPONSORED_TOKEN_SECRET)).toBe(TOKEN);
    expect(await continueSponsoredAfterVault()).toBe(true);
    expect(selectedBrain.value).toBe("sponsored");
    expect(settings.value.sponsored?.person).toEqual({ id: "per_1", name: "Sam" });
  });

  it("finds a sealed token again in a fresh tab, once the vault is open", async () => {
    fake.sealed.set(SPONSORED_TOKEN_SECRET, TOKEN);
    fake.vault.unlocked = false;
    await refreshVault();
    expect(await loadSponsoredToken()).toBeNull();
    fake.vault.unlocked = true;
    expect(await loadSponsoredToken()).toBe(TOKEN);
  });
});

describe("a token the site no longer honours", () => {
  it("is forgotten on a 401, so the tile offers the sign-in again", async () => {
    fake.sealed.set(SPONSORED_TOKEN_SECRET, TOKEN);
    fake.settingsValue = { selected: "sponsored", sponsored: { person: { id: "per_1", name: "Sam" } } };
    vi.stubGlobal("fetch", site({ "GET /api/people/me": [401, { error: "token_expired" }] }));

    await refreshSponsoredMe();

    expect(sponsoredSignedIn.value).toBe(false);
    expect(fake.sealed.has(SPONSORED_TOKEN_SECRET)).toBe(false);
    expect(settings.value.sponsored).toBeUndefined();
    expect(selectedBrain.value).toBe("auto");
    // Forgetting is not revoking: there is nothing left to revoke, and the call would be refused too.
    expect(seen.some((s) => s.key === "DELETE /api/people/token")).toBe(false);
  });

  it("keeps what it read when the site merely failed", async () => {
    vi.stubGlobal("fetch", site(people()));
    pendingSignIn();
    await redeemSponsoredConnectCode("c1", "st-1");

    seen = [];
    vi.stubGlobal("fetch", site({ "GET /api/people/me": [503, { error: "no binding" }] }));
    await refreshSponsoredMe();
    expect(sponsoredSignedIn.value).toBe(true);
    expect(sponsoredAllowance.value?.remainingCents).toBe(340);
  });
});

describe("disconnecting", () => {
  it("gives the token back, unseals it and drops the row", async () => {
    vi.stubGlobal("fetch", site(people()));
    pendingSignIn();
    await redeemSponsoredConnectCode("c1", "st-1");

    seen = [];
    await disconnectSponsored();

    expect(seen[0]?.key).toBe("DELETE /api/people/token");
    expect(seen[0]?.auth).toBe(`Bearer ${TOKEN}`);
    expect(fake.sealed.has(SPONSORED_TOKEN_SECRET)).toBe(false);
    expect(settings.value.sponsored).toBeUndefined();
    expect(selectedBrain.value).toBe("auto");
    expect(sponsoredSignedIn.value).toBe(false);
  });

  it("forgets it here even when the site cannot be reached", async () => {
    vi.stubGlobal("fetch", site(people()));
    pendingSignIn();
    await redeemSponsoredConnectCode("c1", "st-1");
    vi.stubGlobal("fetch", site({}));

    await disconnectSponsored();
    expect(fake.sealed.has(SPONSORED_TOKEN_SECRET)).toBe(false);
    expect(sponsoredSignedIn.value).toBe(false);
  });

  it("leaves a developer's app registration alone", async () => {
    vi.stubGlobal("fetch", site(people()));
    fake.settingsValue = { selected: "auto", sponsored: { appId: "app_dev", deviceId: "dev_1" } };
    pendingSignIn();
    await redeemSponsoredConnectCode("c1", "st-1");
    expect(settings.value.sponsored?.appId).toBe("app_dev");

    await disconnectSponsored();
    expect(settings.value.sponsored).toEqual({ appId: "app_dev", deviceId: "dev_1" });
  });
});

// ── What an answer says is left ───────────────────────────────────────────────────────────────────

describe("the balance after an answer", () => {
  /** Signed in, with the site's own `/me` behind it. Every test below starts here. */
  async function signedIn(over: Record<string, unknown> = {}): Promise<void> {
    vi.stubGlobal("fetch", site(people(over)));
    pendingSignIn();
    await redeemSponsoredConnectCode("c1", "st-1");
    seen = [];
  }

  it("writes what the answer said WITHOUT asking the site anything", async () => {
    await signedIn();
    expect(sponsoredAllowance.value?.remainingCents).toBe(340);

    noteSponsoredAnswer(balance({ paidCents: 900, paidBy: "person" }));

    // The numbers moved, the unit the pool named is kept, and nothing was fetched: the whole point
    // of the pool publishing the figures on the spend.
    expect(seen).toEqual([]);
    expect(sponsoredAllowance.value).toMatchObject({
      unit: "usd_cents",
      remainingCents: 280,
      budgetCents: 500,
      resetsAt: "2026-09-28T00:00:00.000Z",
    });
    expect(sponsoredPaid.value).toEqual({ allowed: true, balanceCents: 900 });
    expect(sponsoredPaidBy.value).toBe("person");
    expect(allowanceLine(sponsoredAllowance.value)).toBe("$2.80 of $5.00 left this week");
  });

  it("asks `/me` when the answer carried no balance at all", async () => {
    await signedIn();
    noteSponsoredAnswer(null);
    await vi.waitFor(() => expect(seen.map((c) => c.key)).toEqual(["GET /api/people/me"]));
    expect(seen[0]?.auth).toBe(`Bearer ${TOKEN}`);
  });

  it("asks `/me` for the figure the headers left out, and not for the ones they carried", async () => {
    await signedIn();
    // No remaining: the one number the line is built on, so the site is asked for it.
    noteSponsoredAnswer(balance({ remainingCents: null }));
    await vi.waitFor(() => expect(seen.map((c) => c.key)).toEqual(["GET /api/people/me"]));

    // And a complete one asks nothing, however many times it arrives.
    seen = [];
    noteSponsoredAnswer(balance());
    noteSponsoredAnswer(balance({ remainingCents: 120 }));
    expect(seen).toEqual([]);
    expect(sponsoredAllowance.value?.remainingCents).toBe(120);
  });

  it("asks `/me` for the pool's own word for its money, which no header carries", async () => {
    // A tab whose `/me` answered no allowance has no unit to draw cents in, so the first answer
    // reads one rather than deciding for the pool that cents means dollars.
    await signedIn({
      "POST /api/people/connect/token": { personToken: TOKEN, person: { id: "per_1", displayName: "Sam" } },
      "GET /api/people/me": me({ allowance: null }),
    });
    expect(sponsoredAllowance.value).toBeNull();
    noteSponsoredAnswer(balance());
    await vi.waitFor(() => expect(seen.map((c) => c.key)).toEqual(["GET /api/people/me"]));
  });

  it("writes nothing for a browser that is not signed in", async () => {
    noteSponsoredAnswer(balance());
    expect(sponsoredAllowance.value).toBeNull();
    expect(seen).toEqual([]);
  });

  it("is what the transport's own seam hands over", async () => {
    // `lib/sponsored-balance.ts` is the wire between the provider and this store, and the store
    // registers on it at import: a balance posted there lands in the refs with nothing in between.
    await signedIn();
    const { noteSponsoredBalance } = await import("../src/lib/sponsored-balance.js");
    noteSponsoredBalance(balance({ remainingCents: 55, paidBy: "app" }));
    expect(sponsoredAllowance.value?.remainingCents).toBe(55);
    expect(sponsoredPaidBy.value).toBe("app");
  });

  /**
   * THE SECOND THING THAT SEAM CARRIES (2026-09-19): where this answer's sponsor points. It is taken
   * once, by the event that words the credit line, and a second take without a new answer in between
   * is no longer `sole`, which is exactly the state in which `linkSponsor` insists on the name.
   */
  it("keeps the sponsor the headers named, for the footer that is about to be worded", async () => {
    const { forgetSponsorLinks, noteSponsoredBalance, takeSponsorLinks } = await import(
      "../src/lib/sponsored-balance.js"
    );
    forgetSponsorLinks();
    expect(takeSponsorLinks()).toEqual({ sponsor: null, sole: false, model: null });
    noteSponsoredBalance(balance({ sponsor: { name: "Sam ✌️", profileUrl: "https://x.com/samexample" } }));
    expect(takeSponsorLinks()).toEqual({
      sponsor: { name: "Sam ✌️", profileUrl: "https://x.com/samexample" },
      sole: true,
      model: null,
    });
    // Nothing new has answered, so the name is still known and the claim of being the only one is not.
    expect(takeSponsorLinks()).toEqual({
      sponsor: { name: "Sam ✌️", profileUrl: "https://x.com/samexample" },
      sole: false,
      model: null,
    });
    // An answer with no sponsor on its headers takes nothing away and adds nothing.
    noteSponsoredBalance(null);
    expect(takeSponsorLinks().sole).toBe(false);
    forgetSponsorLinks();
  });

  it("forgets the paid balance and the purse with the sign-in", async () => {
    await signedIn();
    noteSponsoredAnswer(balance({ paidCents: 900, paidBy: "person" }));
    await disconnectSponsored();
    expect(sponsoredPaid.value).toBeNull();
    expect(sponsoredPaidBy.value).toBeNull();
  });
});

describe("what the card says about the person's own tokens", () => {
  it("reads the two halves the site sends, strictly", () => {
    expect(readPaid({ allowed: true, balanceCents: 1200 })).toEqual({ allowed: true, balanceCents: 1200 });
    expect(readPaid({ allowed: false })).toBeNull();
    // A door onto somebody's money is not opened by a truthy string.
    expect(readPaid({ allowed: "yes", balanceCents: 10 })).toEqual({ allowed: false, balanceCents: 10 });
    expect(readPaid(null)).toBeNull();
    expect(readApp({ id: "app_00mini", name: "00 Mini", paysExtras: true })).toEqual({
      id: "app_00mini",
      name: "00 Mini",
      paysExtras: true,
    });
    expect(readApp({})).toBeNull();
  });

  it("names the balance in the pool's own money, and nothing where nothing is allowed", () => {
    const allowance = readAllowance(ALLOWANCE);
    expect(paidBalanceLine({ allowed: true, balanceCents: 1200 }, allowance)).toBe("Your own tokens: $12.00");
    expect(paidBalanceLine({ allowed: false, balanceCents: 1200 }, allowance)).toBeNull();
    expect(paidBalanceLine({ allowed: true, balanceCents: null }, allowance)).toBeNull();
    expect(paidBalanceLine(null, allowance)).toBeNull();
    // A pool whose money has not been named prints the number rather than an invented currency.
    expect(paidBalanceLine({ allowed: true, balanceCents: 1200 }, null)).toBe("Your own tokens: 1200");
  });

  it("says which purse paid, in the sentence that is true of it", () => {
    const names = { sponsor: "Acme", app: "00 Mini" };
    expect(paidByLine("pool", names)).toBe("sponsored by Acme");
    expect(paidByLine("app", names)).toBe("this answer was paid by 00 Mini");
    expect(paidByLine("person", names)).toBe("paid from your own tokens");
    // A purse nobody named is the credit line every sponsored answer had before this existed.
    expect(paidByLine(null, names)).toBe("sponsored by Acme");
    // An app turn whose app nobody named falls back to the sponsor, and a pool turn with no
    // sponsor at all is no line rather than a sentence with a hole in it.
    expect(paidByLine("app", { sponsor: "Acme" })).toBe("this answer was paid by Acme");
    expect(paidByLine("pool", {})).toBeNull();
    expect(paidByLine("app", {})).toBeNull();
  });
});

// ── The tile ──────────────────────────────────────────────────────────────────────────────────────

describe("what the sponsored tile names", () => {
  it("names nobody before a sign-in", () => {
    expect(tileModelLine("sponsored", {})).toBeNull();
  });

  it("names the person and what is left, and either of them alone", () => {
    expect(tileModelLine("sponsored", { sponsoredPerson: "Sam", sponsoredAllowance: "$3.40 left" })).toBe(
      "Sam · $3.40 left",
    );
    expect(tileModelLine("sponsored", { sponsoredPerson: "Sam" })).toBe("Sam");
    expect(tileModelLine("sponsored", { sponsoredAllowance: "$3.40 left" })).toBe("$3.40 left");
  });

  it("names the person's own tokens beside the allowance, where the app allows them", () => {
    expect(
      tileModelLine("sponsored", {
        sponsoredPerson: "Sam",
        sponsoredAllowance: "$3.40 of $5.00 left this week",
        sponsoredPaid: "Your own tokens: $12.00",
      }),
    ).toBe("Sam · $3.40 of $5.00 left this week · Your own tokens: $12.00");
    // It stands alone too: an allowance spent to nothing is exactly when the other purse matters.
    expect(tileModelLine("sponsored", { sponsoredPaid: "Your own tokens: $12.00" })).toBe("Your own tokens: $12.00");
  });
});

async function render(component: unknown): Promise<string> {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  return await renderToString(createSSRApp(component as any));
}

describe("the tile on screen", () => {
  it("leads with one button and one sentence, and promises no number", async () => {
    const html = await render(SponsoredSetup);
    expect(html).toContain("Sign in with sponsored tokens");
    expect(html).toContain("Free answers paid for by sponsors");
    // The developer road is folded away, named as what it is.
    expect(html).toContain("Register this browser for an app");
    expect(html).not.toContain("App id");
    expect(html).not.toMatch(/\$\d/);
  });

  it("shows the person, the allowance and the last sponsor once signed in", async () => {
    vi.stubGlobal("fetch", site(people()));
    pendingSignIn();
    await redeemSponsoredConnectCode("c1", "st-1");

    const html = await render(SponsoredSetup);
    expect(html).toContain("Sam");
    expect(html).toContain("3.40");
    expect(html).toContain("5.00");
    expect(html).toContain("sponsored by Acme");
    expect(html).toContain('href="https://acme.example"');
    expect(html).toContain("Disconnect");
    expect(html).not.toContain("Sign in with sponsored tokens");
  });

  it("draws the vault form when the token has nowhere to go", async () => {
    fake.vault.unlocked = false;
    await refreshVault();
    vi.stubGlobal("fetch", site(people()));
    pendingSignIn();
    await redeemSponsoredConnectCode("c1", "st-1");

    const html = await render(SponsoredSetup);
    expect(html).toContain("only ever stored sealed");
    expect(html).toMatch(/Unlock|Create the vault/);
  });

  it("offers the person's own tokens and the one place they are bought, where the app allows it", async () => {
    vi.stubGlobal("fetch", site(people({ "GET /api/people/me": me({ paid: { allowed: true, balanceCents: 1200 } }) })));
    pendingSignIn();
    await redeemSponsoredConnectCode("c1", "st-1");

    const html = await render(SponsoredSetup);
    expect(html).toContain("Your own tokens: $12.00");
    // A TRIP AND NOT A LINK OUT since 2026-09-19: the press starts a top-up that comes back HERE
    // with a `topup=done`, which is how the balance in the composer is updated at all.
    expect(html).toContain("Top up on sponsoredtokens.com");
    expect(html).not.toContain('href="https://sponsoredtokens.com/account#credits"');
  });

  it("offers no shop at all to an app that does not allow one", async () => {
    vi.stubGlobal("fetch", site(people({ "GET /api/people/me": me({ paid: { allowed: false, balanceCents: 1200 } }) })));
    pendingSignIn();
    await redeemSponsoredConnectCode("c1", "st-1");

    const html = await render(SponsoredSetup);
    expect(html).not.toContain("Your own tokens");
    expect(html).not.toContain("Top up on sponsoredtokens.com");
  });

  it("says which of the three purses paid for the last answer", async () => {
    vi.stubGlobal("fetch", site(people({ "GET /api/people/me": me({ app: { id: "app_00mini", name: "00 Mini", paysExtras: true } }) })));
    pendingSignIn();
    await redeemSponsoredConnectCode("c1", "st-1");

    // The pool: the credit line, linked to the sponsor, exactly as before this existed.
    noteSponsoredAnswer(balance({ paidBy: "pool" }));
    let html = await render(SponsoredSetup);
    expect(html).toContain("sponsored by Acme");
    expect(html).toContain('href="https://acme.example"');

    // The app, by the name the site gave it, and no link, because an app paying for its people is
    // not a credit line somebody clicks through to.
    noteSponsoredAnswer(balance({ paidBy: "app" }));
    html = await render(SponsoredSetup);
    expect(html).toContain("this answer was paid by 00 Mini");
    expect(html).not.toContain("sponsored by Acme");

    // The person themself.
    noteSponsoredAnswer(balance({ paidBy: "person" }));
    html = await render(SponsoredSetup);
    expect(html).toContain("paid from your own tokens");
  });
});

// ── The sponsor, under the answer it paid for ─────────────────────────────────────────────────────

function run(events: AgentEvent[]): ConversationState {
  return events.reduce((state, event) => reduceEvent(state, event), emptyConversation());
}

/** The same, for a turn whose headers named a sponsor: every event is given the same addresses. */
function linked(events: AgentEvent[], links: SponsorLinks): ConversationState {
  return events.reduce((state, event) => reduceEvent(state, event, links), emptyConversation());
}

/** One sponsor line, as the thread and the widget both draw it, rendered with no DOM at all. */
async function renderSponsor(sponsor: Sponsor): Promise<string> {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  return await renderToString(createSSRApp(SponsorLine as any, { sponsor }));
}

describe("the sponsor line in a conversation", () => {
  it("lands on the answer it paid for, read out of the footer", () => {
    const state = run([
      { type: "model_started", providerId: "sponsored", model: "sponsored/small" },
      { type: "agent_delta", text: "Here it is." },
      { type: "model_completed", providerId: "sponsored", footer: "— sponsored by [Acme](https://acme.example)" },
    ] as AgentEvent[]);
    const answer = state.rows.find((r) => r.kind === "agent");
    expect(answer).toMatchObject({ sponsor: { name: "Acme", url: "https://acme.example" } });
    // And no second row: the credit is drawn under the answer, not beside it.
    expect(state.rows.some((r) => r.kind === "footer")).toBe(false);
  });

  it("leaves a footer that names nobody exactly where it was", () => {
    const state = run([
      { type: "agent_delta", text: "Here it is." },
      { type: "model_completed", providerId: "local", footer: "Answered with the tools of this browser." },
    ] as AgentEvent[]);
    expect(state.rows.find((r) => r.kind === "footer")).toMatchObject({
      text: "Answered with the tools of this browser.",
    });
    expect(state.rows.find((r) => r.kind === "agent")).not.toHaveProperty("sponsor");
  });

  it("shows nothing at all when the answer came with no footer", () => {
    const state = run([
      { type: "agent_delta", text: "Here it is." },
      { type: "model_completed", providerId: "sponsored" },
    ] as AgentEvent[]);
    expect(state.rows).toHaveLength(1);
    expect(state.rows[0]).not.toHaveProperty("sponsor");
  });

  it("uses the same rule the transport publishes, and not a second copy of it", () => {
    expect(parseSponsorFooter("— sponsored by Acme · $0.42")).toEqual({ name: "Acme", cost: "$0.42" });
  });

  /**
   * WHERE THE HANDLE GETS ITS ADDRESS (2026-09-19). The footer WORDS the line and the headers POINT
   * it, and the two reach the reducer by different roads, so this is the seam that has to be right: a
   * name that matches is merged, a name that does not is not, unless the headers named only one
   * sponsor for this answer, and there is nothing to confuse it with.
   */
  it("gives the footer's name and handle the addresses the headers carried", () => {
    const state = linked(
      [
        { type: "agent_delta", text: "Here it is." },
        { type: "model_completed", providerId: "sponsored", footer: "— sponsored by Sam ✌️ · X @samexample · $0.02" },
      ] as AgentEvent[],
      {
        sponsor: {
          name: "Sam ✌️",
          url: "https://sponsoredtokens.com/s/spn_42",
          profileUrl: "https://x.com/samexample",
        },
        sole: true,
      },
    );
    expect(state.rows.find((r) => r.kind === "agent")).toMatchObject({
      sponsor: {
        name: "Sam ✌️",
        url: "https://sponsoredtokens.com/s/spn_42",
        handle: "X @samexample",
        profileUrl: "https://x.com/samexample",
        cost: "$0.02",
      },
    });
  });

  it("refuses to point one sponsor's name at another sponsor's page", () => {
    const other: SponsorLinks = { sponsor: { name: "Acme", url: "https://acme.example" }, sole: false };
    expect(linkSponsor({ name: "Sam ✌️", handle: "X @samexample" }, other)).toEqual({
      name: "Sam ✌️",
      handle: "X @samexample",
    });
    // Nothing known at all is the ordinary case, and it leaves the footer's own reading untouched.
    expect(linkSponsor({ name: "Sam ✌️" }, { sponsor: null, sole: false })).toEqual({ name: "Sam ✌️" });
    expect(linkSponsor(null, other)).toBeNull();
    // A handle the footer did not word is taken from the headers rather than left out.
    expect(linkSponsor({ name: "Acme" }, { sponsor: { name: "acme", handle: "X @acme" }, sole: false })).toEqual({
      name: "Acme",
      handle: "X @acme",
    });
  });

  /**
   * THE ROW ID TRAVELS THE SAME ROAD AS THE ADDRESSES (2026-09-19), which is the only road it has:
   * the footer is prose and says no ids, so an impression counted against a name would be counted
   * against the wrong sponsor the day two of them are called the same thing.
   */
  it("carries the sponsor's own id off the headers onto the answer's line", () => {
    expect(linkSponsor({ name: "Acme" }, { sponsor: { name: "Acme", id: "sp_123" }, sole: false })).toEqual({
      name: "Acme",
      id: "sp_123",
    });
    // And by the same rule as everything else here: not from a sponsor these headers were not about.
    expect(linkSponsor({ name: "Sam" }, { sponsor: { name: "Acme", id: "sp_123" }, sole: false })).toEqual({
      name: "Sam",
    });
  });

  /**
   * THE LINE ITSELF, RENDERED (`components/SponsorLine.vue`). `vue/server-renderer` runs the setup
   * and the template in node with no DOM, which is the one thing reading the `.vue` file as text
   * cannot do: the anchors, their targets and their `rel` are asserted on markup the component
   * actually produced. The pane and the widget are pinned to that component by the check below.
   */
  it("draws one link per address a sponsor has, and plain text where there is none", async () => {
    const profile = await renderSponsor({
      name: "Sam ✌️",
      url: "https://sponsoredtokens.com/s/spn_42",
      handle: "X @samexample",
      profileUrl: "https://x.com/samexample",
      cost: "$0.02",
    });
    expect(profile.match(/<a /g) ?? []).toHaveLength(2);
    expect(profile.match(/target="_blank"/g) ?? []).toHaveLength(2);
    expect(profile.match(/rel="noopener noreferrer"/g) ?? []).toHaveLength(2);
    expect(profile).toContain('href="https://sponsoredtokens.com/s/spn_42"');
    expect(profile).toContain('href="https://x.com/samexample"');
    expect(profile).toContain("Sam ✌️");
    expect(profile).toContain("X @samexample");
    // The price has nowhere to point, so it is text beside the links and never one of them.
    expect(profile).toContain("$0.02");

    const website = await renderSponsor({ name: "Acme", url: "https://acme.example", cost: "$0.42" });
    expect(website.match(/<a /g) ?? []).toHaveLength(1);
    expect(website).toContain('href="https://acme.example"');
    expect(website).toContain("sponsored by ");
    expect(website).toContain("$0.42");

    const anonymous = await renderSponsor({ name: "an anonymous sponsor", cost: "$0.02" });
    expect(anonymous).not.toContain("<a ");
    expect(anonymous).toContain("an anonymous sponsor");

    // A handle with no profile url is the honest half-case: the name links and the handle is text.
    const halved = await renderSponsor({ name: "Sam ✌️", url: "https://acme.example", handle: "X @samexample" });
    expect(halved.match(/<a /g) ?? []).toHaveLength(1);
    expect(halved).toContain("X @samexample");
  });

  /**
   * Both surfaces draw the SAME line. Read off the source rather than rendered, for
   * `landing-sections.test.ts`'s reason: mounting the whole thread pane to assert one anchor would
   * stand up a composer, a vault and an agent to look at two lines of markup.
   */
  it("is that same line under the brain chip, in the pane and in the embed's widget", () => {
    const pane = readFileSync(new URL("../src/components/ThreadPane.vue", import.meta.url), "utf8");
    expect(pane).toContain('v-if="row.sponsor"');
    expect(pane).toContain(':sponsor="row.sponsor"');
    const widget = readFileSync(new URL("../src/components/MiniWidget.vue", import.meta.url), "utf8");
    expect(widget).toContain('v-if="row.sponsor"');
    expect(widget).toContain(':sponsor="row.sponsor"');
    // ONLY THE LAST ONE TURNS, on both surfaces, and only while the switch is on: a thread of ten
    // answers all cycling names would be a wall of advertising rather than ten receipts.
    for (const source of [pane, widget]) {
      expect(source).toContain(':rotate="sponsoredRotate && row.id === lastSponsored"');
      expect(source).toContain(':row-id="row.id"');
    }
  });

  it("says 'also sponsored by' for a sponsor the wheel put up, and links them the same way", async () => {
    const paid: Sponsor = { name: "Acme", id: "sp_1", url: "https://acme.example", cost: "$0.02" };
    const run = sponsorRotator.start(paid);
    sponsorRotator.offer([{ name: "Other Co", id: "sp_9", url: "https://other.example", handle: "X @other", profileUrl: "https://x.com/other" }], run);
    try {
      // Before the five seconds are up the paid line is exactly what it always was.
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const first = await renderToString(createSSRApp(SponsorLine as any, { sponsor: paid, rotate: true }));
      expect(first).toContain("sponsored by ");
      expect(first).not.toContain("also sponsored by ");
      expect(first).toContain("Acme");
      expect(first).toContain("$0.02");

      vi.useFakeTimers();
      try {
        vi.advanceTimersByTime(SPONSOR_HOLD_MS);
        sponsorRotator.tick(run);
      } finally {
        vi.useRealTimers();
      }
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const turned = await renderToString(createSSRApp(SponsorLine as any, { sponsor: paid, rotate: true }));
      expect(turned).toContain("also sponsored by ");
      expect(turned).toContain("Other Co");
      expect(turned).toContain('href="https://other.example"');
      expect(turned).toContain('href="https://x.com/other"');
      expect(turned).not.toContain("Acme");
      // The price is the paid answer's and travels with its payer: a rotated sponsor carries none.
      expect(turned).not.toContain("$0.02");

      // A line that is NOT the last answer's is never told about the wheel at all.
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const older = await renderToString(createSSRApp(SponsorLine as any, { sponsor: paid }));
      expect(older).toContain("Acme");
      expect(older).not.toContain("also sponsored by ");
    } finally {
      sponsorRotator.stop(run);
    }
  });

  /**
   * THE SWITCH in the sponsored brain's card, and the one thing it does not govern.
   *
   * Read off the source for the reason above: the tile stands up a vault, an agent and a picker, and
   * what is being pinned is the wiring: the checkbox is bound to the store's own preference, and
   * the thread asks that preference before it lets a line turn. The `line` impression is not behind
   * it anywhere, because that is what pays for the tokens.
   */
  it("puts the rotation switch in the sponsored card, defaulting to on", () => {
    const tile = readFileSync(new URL("../src/components/SponsoredSetup.vue", import.meta.url), "utf8");
    expect(tile).toContain('t("Rotate sponsors under answers")');
    expect(tile).toContain(':checked="sponsoredRotate"');
    expect(tile).toContain("chooseSponsoredRotate(");
    const line = readFileSync(new URL("../src/components/SponsorLine.vue", import.meta.url), "utf8");
    expect(line).toContain('noteSponsorImpression({ kind: "line"');
    expect(line).toContain('t("also sponsored by {name}")');
  });
});


// ── The pool's catalogue, without which the door refuses every sentence ───────────────────────────

describe("which models the pool serves", () => {
  it("reads OpenAI's shape, and the two others this endpoint's lineage answers in", () => {
    expect(readSponsoredModels({ data: [{ id: "a", name: "A", context_length: 200_000 }] })).toEqual([
      { id: "a", label: "A", class: "strong", local: false, supportsTools: true, contextTokens: 200_000 },
    ]);
    expect(readSponsoredModels({ models: [{ id: "b" }] })[0]?.id).toBe("b");
    expect(readSponsoredModels([{ id: "c" }])[0]?.id).toBe("c");
    // A row with no id is not a model, and neither is a body that is not a list.
    expect(readSponsoredModels({ data: [{ name: "nameless" }, null, "x"] })).toEqual([]);
    expect(readSponsoredModels(null)).toEqual([]);
  });

  it("reads the public region list, and never a region that was not asked for", () => {
    const body = { regions: { eu: ["anthropic/claude-opus-5", "mistral/large"], us: ["openai/gpt-6"] } };
    expect(readRegionModels(body).map((r) => r.id)).toEqual(["sponsored/anthropic/claude-opus-5", "sponsored/mistral/large"]);
    // And what a person READS is still the model, never the purse in front of it.
    expect(readRegionModels(body).map((r) => r.label)).toEqual(["anthropic/claude-opus-5", "mistral/large"]);
    expect(readRegionModels(body, "ap")).toEqual([]);
    expect(readRegionModels({})).toEqual([]);
  });

  it("puts the prefix on exactly once, takes it off exactly once, and invents no id", () => {
    expect(withSponsoredPrefix("anthropic/claude-opus-5")).toBe("sponsored/anthropic/claude-opus-5");
    // Idempotent in both directions: a row that arrived prefixed is kept as it came.
    expect(withSponsoredPrefix("sponsored/anthropic/claude-opus-5")).toBe("sponsored/anthropic/claude-opus-5");
    expect(stripSponsoredPrefix("sponsored/anthropic/claude-opus-5")).toBe("anthropic/claude-opus-5");
    expect(stripSponsoredPrefix("anthropic/claude-opus-5")).toBe("anthropic/claude-opus-5");
    // One prefix off, not every one: an id that really is called that keeps its own name.
    expect(stripSponsoredPrefix("sponsored/sponsored/x")).toBe("sponsored/x");
    expect(withSponsoredPrefix("")).toBe("");
    expect(withSponsoredPrefix("   ")).toBe("");
  });

  it("offers a person only the rows the pool answers on, never a key holder's paid ones", () => {
    const rows = readSponsoredModels({ data: [{ id: "sponsored/openai/gpt-6" }, { id: "openai/gpt-6" }] });
    // Read whole, the same body read for a key holder is a list of two, and filtered by CALLER.
    expect(rows.map((r) => r.id)).toEqual(["sponsored/openai/gpt-6", "openai/gpt-6"]);
    expect(poolRowsOnly(rows).map((r) => r.id)).toEqual(["sponsored/openai/gpt-6"]);
  });

  it("writes with the preferred row when the pool serves it, and the first one when it does not", () => {
    // The preference names a MODEL and the rows name a purse and a model, so the match strips and
    // the answer is the ROW's own id: it is what goes on the wire.
    expect(sponsoredDefaultModel(readSponsoredModels({ data: [{ id: "sponsored/x" }, { id: POOL_PREFERRED }] }))).toBe(
      POOL_PREFERRED,
    );
    expect(sponsoredDefaultModel(readSponsoredModels({ data: [{ id: "sponsored/x" }, { id: "sponsored/y" }] }))).toBe("sponsored/x");
    // A pool that named nothing gets no id invented for it.
    expect(sponsoredDefaultModel([])).toBe("");
  });

  /**
   * ── THE APP'S OWN MODEL POLICY (2026-09-19) ──────────────────────────────────────────────────
   *
   * An app on the pool may approve a list of models and an auto rule over them, and the door then
   * answers the approved ids with one row in front of them that is not a model at all. These three
   * tests are what the Mini promises about that row: it is recognised by either spelling the door
   * may use, it is first, it is worded by us, and it is what everything downstream falls back to.
   */
  it("reads the auto row by either spelling, once, first, and in the person's own words", () => {
    const rows = readSponsoredModels({
      data: [
        { id: POOL_PREFERRED, name: "Claude Opus 5" },
        { id: "sponsored/auto", auto: true, name: "Auto (the app chooses)" },
      ],
    });
    // Pinned to the front wherever it arrived: "let the app choose" is not one of the models it
    // chooses between, and a picker drawing it among them would say that it was.
    expect(rows.map((r) => r.id)).toEqual(["sponsored/auto", POOL_PREFERRED]);
    expect(rows[0]?.label).toBe("Auto (the app chooses)");
    expect(isSponsoredAutoRow(rows[0]!)).toBe(true);
    expect(isSponsoredAutoRow(rows[1]!)).toBe(false);
    // THE FLAG ALONE IS ENOUGH, and so is the id alone: two ways of saying one thing, and what comes
    // out is always the id the door documents for asking auto.
    expect(readSponsoredModels({ data: [{ id: "sponsored/rotate", auto: true }] }).map((r) => r.id)).toEqual(["sponsored/auto"]);
    expect(readSponsoredModels({ data: [{ id: "sponsored/auto" }] }).map((r) => r.id)).toEqual(["sponsored/auto"]);
    // Both spellings on one answer is still one row: two rows with one id is a picker that repeats.
    expect(readSponsoredModels({ data: [{ id: "sponsored/auto", auto: true }, { id: "auto" }] })).toHaveLength(1);
    // And an app with NO policy is today's list, with no row of this kind anywhere in it.
    expect(sponsoredAutoRow(readSponsoredModels({ data: [{ id: POOL_PREFERRED }] }))).toBeNull();
  });

  it("lets the app's rule answer rather than this app's favourite, and keeps it through the pool filter", () => {
    const rows = readSponsoredModels({ data: [{ id: POOL_PREFERRED }, { id: "sponsored/auto", auto: true }] });
    // The app published a rule over models it approved; reaching past it to our own preference would
    // be the Mini overruling the app that is paying.
    expect(sponsoredDefaultModel(rows)).toBe("sponsored/auto");
    // It carries the purse like every other row, so the person-road filter keeps it by the rule.
    expect(poolRowsOnly(rows).map((r) => r.id)).toEqual(["sponsored/auto", POOL_PREFERRED]);
    // With no auto row the older order stands, unchanged.
    expect(sponsoredDefaultModel(readSponsoredModels({ data: [{ id: "sponsored/x" }, { id: POOL_PREFERRED }] }))).toBe(POOL_PREFERRED);
  });

  it("keeps an auto choice, and falls back to auto when the app drops the model somebody picked", () => {
    const rows = readSponsoredModels({ data: [{ id: "sponsored/auto", auto: true }, { id: POOL_PREFERRED }] });
    expect(pickSponsoredModel("sponsored/auto", rows)).toBe("sponsored/auto");
    // A saved `auto` with no purse in front of it is the same request, by the prefix rule's reason.
    expect(pickSponsoredModel("auto", rows)).toBe("sponsored/auto");
    // The app tightened its policy: the model this browser remembers is not approved any more, and
    // what answers instead is the app's own rule rather than a model this app chose for it.
    expect(pickSponsoredModel("sponsored/mistral/large", rows)).toBe("sponsored/auto");
  });

  it("does not strand a choice this browser saved in the older bare spelling", () => {
    const rows = readSponsoredModels({ data: [{ id: POOL_PREFERRED }, { id: "sponsored/openai/gpt-6" }] });
    // Saved before 2026-09-19, when the region fallback's bare ids were what a person picked.
    expect(pickSponsoredModel("openai/gpt-6", rows)).toBe("sponsored/openai/gpt-6");
    // And saved after it, which is the same row by the same rule.
    expect(pickSponsoredModel("sponsored/openai/gpt-6", rows)).toBe("sponsored/openai/gpt-6");
    // A row the pool has stopped serving falls back rather than being sent into a refusal.
    expect(pickSponsoredModel("mistral/large", rows)).toBe(POOL_PREFERRED);
    expect(pickSponsoredModel(undefined, rows)).toBe(POOL_PREFERRED);
  });

  it("asks the door that resolves the caller, with the person's bearer on it", async () => {
    vi.stubGlobal("fetch", site(people()));
    const rows = await fetchSponsoredModels(SITE, TOKEN);
    expect(rows.map((r) => r.id)).toEqual(["sponsored/openai/gpt-6", POOL_PREFERRED]);
    const call = seen.find((s) => s.key === `GET ${SPONSORED_MODELS_PATH}`);
    expect(call?.auth).toBe(`Bearer ${TOKEN}`);
    // The public list is not asked for when the caller's own answered.
    expect(seen.some((s) => s.key === `GET ${SPONSORED_REGIONS_PATH}`)).toBe(false);
  });

  it("falls back to the public region list when that door cannot be reached", async () => {
    vi.stubGlobal("fetch", site({ ...people(), "GET /api/v1/models": [503, { error: "no binding" }] }));
    const rows = await fetchSponsoredModels(SITE, TOKEN);
    // Prefixed, because the fallback's own ids are bare and a bare id is a 403 on this road.
    expect(rows.map((r) => r.id)).toEqual(["sponsored/anthropic/claude-opus-5", "sponsored/mistral/large"]);
    expect(seen.some((s) => s.key === `GET ${SPONSORED_REGIONS_PATH}`)).toBe(true);
  });

  it("falls back to the public list when the door answers a key holder's bare paid rows", async () => {
    vi.stubGlobal("fetch", site({ ...people(), "GET /api/v1/models": { data: [{ id: "openai/gpt-6" }] } }));
    const rows = await fetchSponsoredModels(SITE, TOKEN);
    // Not one bare row is offered on the person road: the public list, prefixed, is the better answer.
    expect(rows.map((r) => r.id)).toEqual(["sponsored/anthropic/claude-opus-5", "sponsored/mistral/large"]);
  });

  it("answers no rows at all rather than an id of its own when both doors fail", async () => {
    vi.stubGlobal("fetch", site({}));
    expect(await fetchSponsoredModels(SITE, TOKEN)).toEqual([]);
  });

  it("reads the list once per token, and retries a read that answered nothing", async () => {
    vi.stubGlobal("fetch", site(people()));
    await Promise.all([sponsoredCatalog(SITE, TOKEN), sponsoredCatalog(SITE, TOKEN)]);
    await sponsoredCatalog(SITE, TOKEN);
    expect(seen.filter((s) => s.key === `GET ${SPONSORED_MODELS_PATH}`)).toHaveLength(1);

    resetSponsoredCatalog();
    seen = [];
    vi.stubGlobal("fetch", site({}));
    await sponsoredCatalog(SITE, TOKEN);
    await sponsoredCatalog(SITE, TOKEN);
    // Nothing was remembered, so the second ask really asked: an empty answer is a read that failed.
    expect(seen.filter((s) => s.key === `GET ${SPONSORED_MODELS_PATH}`).length).toBeGreaterThan(1);
  });

  it("is read at the sign-in, and the preferred row is what will answer", async () => {
    vi.stubGlobal("fetch", site(people()));
    pendingSignIn();
    await redeemSponsoredConnectCode("c1", "st-1");
    expect(sponsoredModels.value.map((r) => r.id)).toEqual(["sponsored/openai/gpt-6", POOL_PREFERRED]);
    expect(sponsoredModel.value).toBe(POOL_PREFERRED);
    // What the brain SENDS carries the purse; what the tile SAYS is the model.
    expect(sponsoredModelLabel.value).toBe("Claude Opus 5");
  });

  it("remembers a row the person picked, and drops one the pool stopped serving", async () => {
    vi.stubGlobal("fetch", site(people()));
    pendingSignIn();
    await redeemSponsoredConnectCode("c1", "st-1");

    expect(await chooseSponsoredModel("sponsored/openai/gpt-6")).toBe(true);
    expect(settings.value.sponsored?.model).toBe("sponsored/openai/gpt-6");
    expect(sponsoredModel.value).toBe("sponsored/openai/gpt-6");

    // The same pool a week later, without that row: the choice is stale and the default answers.
    resetSponsoredCatalog();
    vi.stubGlobal("fetch", site({ ...people(), "GET /api/v1/models": { data: [{ id: POOL_PREFERRED }] } }));
    await refreshSponsoredModels();
    expect(sponsoredModel.value).toBe(POOL_PREFERRED);
  });

  /**
   * THE ROTATION SWITCH (2026-09-19). It lives in the sponsored row because that is where everything
   * about this brain lives, and ABSENT MEANS ON: a browser that has never been shown the switch has
   * not asked for the wheel to be stopped.
   */
  it("remembers whether the line may turn, and reads a browser that never said as yes", async () => {
    vi.stubGlobal("fetch", site(people()));
    pendingSignIn();
    await redeemSponsoredConnectCode("c1", "st-1");
    expect(settings.value.sponsored?.rotate).toBeUndefined();
    expect(sponsoredRotate.value).toBe(true);

    expect(await chooseSponsoredRotate(false)).toBe(true);
    expect(settings.value.sponsored?.rotate).toBe(false);
    expect(sponsoredRotate.value).toBe(false);
    // Writing what is already stored is not a write, and says so.
    expect(await chooseSponsoredRotate(false)).toBe(false);

    expect(await chooseSponsoredRotate(true)).toBe(true);
    expect(sponsoredRotate.value).toBe(true);
    // It is a preference and not a credential: the person signed in is untouched by it.
    expect(settings.value.sponsored?.person).toBeTruthy();
  });

  it("keeps the rows it had when a later read answers nothing", async () => {
    vi.stubGlobal("fetch", site(people()));
    pendingSignIn();
    await redeemSponsoredConnectCode("c1", "st-1");

    resetSponsoredCatalog();
    vi.stubGlobal("fetch", site({}));
    await refreshSponsoredModels();
    expect(sponsoredModels.value).toHaveLength(2);
  });

  it("names them on the tile, marking the one that will answer", async () => {
    vi.stubGlobal("fetch", site(people()));
    pendingSignIn();
    await redeemSponsoredConnectCode("c1", "st-1");
    const html = await render(SponsoredSetup);
    expect(html).toContain("models the pool serves");
    expect(html).toContain("Claude Opus 5");
    expect(html).toContain("openai/gpt-6");
    // NOT ONE PREFIX ON SCREEN. It is a routing instruction, and nobody should meet it in a picker.
    expect(html).not.toContain("sponsored/");
  });

  it("names none of them before a sign-in", async () => {
    const html = await render(SponsoredSetup);
    expect(html).not.toContain("models the pool serves");
  });
});

// ── The ask when the tokens are gone ──────────────────────────────────────────────────────────────

describe("what a person is told when the free road cannot pay", () => {
  /** Signed in, with `/me` answering whatever this case is about. */
  async function signedIn(over: Record<string, unknown> = {}): Promise<void> {
    vi.stubGlobal("fetch", site({ ...people(), "GET /api/people/me": me(over) }));
    pendingSignIn();
    await redeemSponsoredConnectCode("c1", "st-1");
  }

  const SPENT = { status: 402, code: "weekly_budget", message: "This person's weekly allowance is spent." };

  it("knows a shortage from every other refusal", () => {
    for (const code of ["weekly_budget", "daily_cap", "global_cap", "pool_empty"]) {
      expect(isSponsoredShortage({ status: 402, code, message: "" })).toBe(true);
    }
    // The 403 that the prefix rule should have made impossible still reads as what it is.
    expect(isSponsoredShortage({ status: 403, code: POOL_ONLY_CODE, message: "" })).toBe(true);
    // A dead token is a sign-in and not a shop; a bad request is neither.
    expect(isSponsoredShortage({ status: 401, code: "invalid_token", message: "" })).toBe(false);
    expect(isSponsoredShortage({ status: 400, code: "bad_model", message: "" })).toBe(false);
    // A 402 naming something nobody here has heard of is left in the pool's own words.
    expect(isSponsoredShortage({ status: 402, code: "moon_phase", message: "" })).toBe(false);
    expect(isSponsoredShortage(null)).toBe(false);
  });

  it("sends somebody to the shop when this app lets them spend their own balance", async () => {
    await signedIn({ paid: { allowed: true, balanceCents: 0 }, app: { id: "app_00mini", name: "00 Mini", paysExtras: false } });
    noteSponsoredRefusal(SPENT);
    expect(sponsoredShortage.value).toBe(
      "Your free allowance is used up. Add credits to your own balance on sponsoredtokens.com and the next answer is paid from it.",
    );
  });

  it("says to send it again when they already hold tokens of their own", async () => {
    await signedIn({ paid: { allowed: true, balanceCents: 1200 } });
    noteSponsoredRefusal(SPENT);
    expect(sponsoredShortage.value).toBe(
      "Your free allowance is used up. The next answer is paid from your own tokens, so send it again.",
    );
  });

  it("names the reset, and no shop at all, when the app does not allow a person's own balance", async () => {
    await signedIn({ paid: null, app: { id: "app_00mini", name: "00 Mini", paysExtras: false } });
    noteSponsoredRefusal(SPENT);
    const line = sponsoredShortage.value ?? "";
    expect(line).toContain("Your free allowance is used up. It resets ");
    // NO LINK, because money bought under one could not be spent here.
    expect(line).not.toContain("sponsoredtokens.com");
    expect(line).not.toContain("purse");
  });

  it("adds the app's purse to that sentence when the app was meant to pay for extras", async () => {
    await signedIn({ paid: null, app: { id: "app_00mini", name: "00 Mini", paysExtras: true } });
    noteSponsoredRefusal(SPENT);
    expect(sponsoredShortage.value).toContain("The app's purse could not pay either.");
  });

  it("re-reads /me once after a shortage, so the tile's numbers are the ones that were true", async () => {
    await signedIn({ paid: { allowed: true, balanceCents: 0 } });
    seen = [];
    noteSponsoredRefusal(SPENT);
    await Promise.resolve();
    await Promise.resolve();
    expect(seen.filter((c) => c.key === "GET /api/people/me")).toHaveLength(1);
  });

  it("clears the shortage on the next answer the pool paid for", async () => {
    await signedIn({ paid: { allowed: true, balanceCents: 0 } });
    noteSponsoredRefusal(SPENT);
    expect(sponsoredShortage.value).not.toBeNull();
    noteSponsoredRefusal(null);
    expect(sponsoredShortage.value).toBeNull();
  });

  it("draws the sentence on the tile, beside the link it means", async () => {
    await signedIn({ paid: { allowed: true, balanceCents: 0 } });
    noteSponsoredRefusal(SPENT);
    const html = await render(SponsoredSetup);
    expect(html).toContain("Your free allowance is used up.");
    expect(html).toContain("Top up on sponsoredtokens.com");
  });

  it("is what the failed turn in the thread says, instead of the pool's paragraph", async () => {
    await signedIn({ paid: { allowed: true, balanceCents: 0 } });
    noteSponsoredRefusal(SPENT);
    // What the runtime emits for a refused turn, word for word (`@00/agent-runtime`).
    apply({
      type: "error",
      message:
        "model failed: A connected app spends the public pool, never your own credit balance. Ask for a \"sponsored/\" model.",
    } as AgentEvent);
    const row = rows.value.at(-1) as { kind: string; text: string };
    expect(row.kind).toBe("error");
    expect(row.text).toBe(
      "Your free allowance is used up. Add credits to your own balance on sponsoredtokens.com and the next answer is paid from it.",
    );
  });

  it("leaves every other provider's failure exactly as the runtime worded it", () => {
    apply({ type: "error", message: "model failed: the local engine ran out of memory" } as AgentEvent);
    const row = rows.value.at(-1) as { kind: string; text: string };
    expect(row.text).toBe("model failed: the local engine ran out of memory");
  });
});

// ── The app's own model policy ────────────────────────────────────────────────────────────────────

/**
 * An app on the pool may approve a list of models and a rule over them, and the three things that
 * follow for the Mini are all here: the row that means "you choose" is offered and explained, the
 * tile says what auto actually became, and a model the app has stopped approving is answered by
 * moving the choice rather than by re-sending the sentence somebody already paid attention to.
 *
 * A POOL WITHOUT ANY OF THIS is the rest of this file: `people()` answers no auto row anywhere, and
 * every test above it still passes unchanged, which is the promise about today's worker.
 */
describe("an app that says which models it approves", () => {
  const REFUSED = {
    status: 403,
    code: MODEL_NOT_ALLOWED_CODE,
    message: "The model sponsored/openai/gpt-6 is not approved for app_00mini.",
  };

  /** The door of an app that published a policy: its rule first, then the models it approved. */
  function policy(rows: unknown[] = [{ id: POOL_PREFERRED, name: "Claude Opus 5" }, { id: "sponsored/openai/gpt-6" }]) {
    return { data: [{ id: "sponsored/auto", object: "model", auto: true, name: "Auto (the app chooses)" }, ...rows] };
  }

  /** Signed in against an app whose door answers `models`. */
  async function signedIn(models: unknown = policy()): Promise<void> {
    vi.stubGlobal("fetch", site({ ...people(), "GET /api/v1/models": models }));
    pendingSignIn();
    await redeemSponsoredConnectCode("c1", "st-1");
  }

  it("writes with the app's rule out of the box, and says Auto until an answer names a model", async () => {
    await signedIn();
    expect(sponsoredModels.value[0]?.id).toBe("sponsored/auto");
    expect(sponsoredModel.value).toBe("sponsored/auto");
    // NOT the picker's label, which is a sentence: the tile line already carries a person and an
    // allowance, and until an answer has come back there is nothing truthful to add.
    expect(sponsoredModelLabel.value).toBe("Auto");

    // The answer said what the rule chose, on its own headers and at no extra request.
    noteSponsoredAnswer(balance({ model: "anthropic/claude-opus-5" }));
    expect(sponsoredLastModel.value).toBe("anthropic/claude-opus-5");
    expect(sponsoredModelLabel.value).toBe("Auto · Claude Opus 5");
    // A model the list has no row for is named by the pool's own id rather than by a name we invent.
    noteSponsoredAnswer(balance({ model: "mistral/large" }));
    expect(sponsoredModelLabel.value).toBe("Auto · mistral/large");
    // An answer carrying no such header has not said that the rule stopped choosing.
    noteSponsoredAnswer(balance());
    expect(sponsoredModelLabel.value).toBe("Auto · mistral/large");
  });

  it("goes back to naming the model itself the moment somebody picks one", async () => {
    await signedIn();
    noteSponsoredAnswer(balance({ model: "anthropic/claude-opus-5" }));
    expect(await chooseSponsoredModel("sponsored/openai/gpt-6")).toBe(true);
    // The old answer's model says nothing about this row, and crediting the rule with a choice
    // somebody has just taken away from it would be the one misleading line on this tile.
    expect(sponsoredLastModel.value).toBeNull();
    expect(sponsoredModelLabel.value).toBe("openai/gpt-6");
  });

  it("offers the rule first on the card, with one line saying what it is", async () => {
    await signedIn();
    const html = await render(SponsoredSetup);
    expect(html).toContain("Auto (the app chooses)");
    expect(html).toContain("The app picks the best model for each message");
    // Drawn before the models it chooses between, and still not one routing prefix on screen.
    expect(html.indexOf("Auto (the app chooses)")).toBeLessThan(html.indexOf("Claude Opus 5"));
    expect(html).not.toContain("sponsored/");
  });

  it("says none of it for an app with no policy, which is every app today", async () => {
    await signedIn(people()["GET /api/v1/models"]);
    expect(sponsoredModel.value).toBe(POOL_PREFERRED);
    expect(sponsoredModelLabel.value).toBe("Claude Opus 5");
    const html = await render(SponsoredSetup);
    expect(html).not.toContain("The app picks the best model for each message");
  });

  it("moves off a model the app has dropped, says so once, and sends nothing again", async () => {
    await signedIn();
    expect(await chooseSponsoredModel("sponsored/openai/gpt-6")).toBe(true);

    // The app's policy is edited on the site, and the first news of it is a refused sentence.
    vi.stubGlobal("fetch", site({ ...people(), "GET /api/v1/models": policy([{ id: POOL_PREFERRED, name: "Claude Opus 5" }]) }));
    seen = [];
    noteSponsoredRefusal(REFUSED);
    // The sentence is written last, so waiting for it is waiting for the whole move to have landed.
    await vi.waitFor(() => expect(sponsoredNotice.value).not.toBeNull());
    expect(sponsoredModel.value).toBe("sponsored/auto");

    // The list was re-read PAST THE CACHE, which the sign-in had already filled for this token.
    expect(seen.filter((c) => c.key === `GET ${SPONSORED_MODELS_PATH}`)).toHaveLength(1);
    expect(settings.value.sponsored?.model).toBe("sponsored/auto");
    // One sentence of news, and it is a notice: nothing ran out, so this is not the shortage line.
    expect(sponsoredNotice.value).toBe("openai/gpt-6 is not on this app's list any more, switched to Auto.");
    expect(sponsoredShortage.value).toBeNull();
    // AND THE TURN IS NOT RE-SENT. Spending somebody's allowance on a message twice is not a repair.
    expect(seen.some((c) => c.key.includes("chat/completions"))).toBe(false);
  });

  it("falls to the first row the app still lists when it published no rule to fall to", async () => {
    await signedIn(policy());
    expect(await chooseSponsoredModel("sponsored/openai/gpt-6")).toBe(true);
    vi.stubGlobal("fetch", site({ ...people(), "GET /api/v1/models": { data: [{ id: "sponsored/mistral/large" }] } }));
    noteSponsoredRefusal(REFUSED);
    await vi.waitFor(() => expect(sponsoredNotice.value).not.toBeNull());
    expect(sponsoredModel.value).toBe("sponsored/mistral/large");
    expect(sponsoredNotice.value).toBe("openai/gpt-6 is not on this app's list any more, switched to mistral/large.");
  });

  it("claims nothing when the pool still lists the row it just refused", async () => {
    await signedIn();
    expect(await chooseSponsoredModel(POOL_PREFERRED)).toBe(true);
    // The same list back: this browser has learned nothing it can act on, so it moves nothing and
    // the turn's own sentence is the only news.
    vi.stubGlobal("fetch", site({ ...people(), "GET /api/v1/models": { data: [{ id: POOL_PREFERRED, name: "Claude Opus 5" }] } }));
    seen = [];
    noteSponsoredRefusal({ ...REFUSED, message: "Not approved." });
    await vi.waitFor(() => expect(seen.some((c) => c.key === `GET ${SPONSORED_MODELS_PATH}`)).toBe(true));
    await Promise.resolve();
    await Promise.resolve();
    expect(sponsoredModel.value).toBe(POOL_PREFERRED);
    expect(sponsoredNotice.value).toBeNull();
  });

  it("leaves both of the pool's model refusals in the pool's own words on the failed turn", async () => {
    await signedIn();
    // The app has no policy and auto was asked of it anyway: a client and a configuration that
    // disagree, which the person cannot fix and only the worker can describe.
    const nopolicy = "app_00mini has no model policy, so sponsored/auto cannot be resolved.";
    expect(runErrorLine(nopolicy, "sponsored", { status: 400, vendorCode: NO_MODEL_POLICY_CODE })).toBe(nopolicy);
    expect(runErrorLine(REFUSED.message, "sponsored", { status: 403, vendorCode: MODEL_NOT_ALLOWED_CODE })).toBe(REFUSED.message);
    // Neither is a shortage: there is money, and what was wrong was the id.
    expect(isSponsoredShortage(REFUSED)).toBe(false);
    expect(isSponsoredShortage({ status: 400, code: NO_MODEL_POLICY_CODE, message: "" })).toBe(false);
    // And it is what the thread shows, rather than a sentence of ours over a fact of theirs.
    apply({ type: "error", message: `model failed: ${nopolicy}` } as AgentEvent);
    expect((rows.value.at(-1) as { text: string }).text).toBe(`model failed: ${nopolicy}`);
  });
});

// ── The model on a sponsored answer's receipt ─────────────────────────────────────────────────────

/**
 * WHAT THE LINE UNDER A SPONSORED ANSWER MAY SAY, and the one word it may never say.
 *
 * The stamp comes from `model_started`, which carries the id this app ASKED THE DOOR FOR, and on
 * this road that id is a routing instruction: it always carries the `sponsored/` prefix, and under
 * an app's model policy it can be `sponsored/auto`, which names a rule rather than a model. The id
 * that names something a person can read is on the ANSWER (`x-sponsored-model`), and it reaches the
 * reducer beside the contract exactly as the sponsor's addresses do.
 *
 * Three lines come out of that, and they are the first three tests here. Every other provider keeps
 * the id it always had, which the fourth pins.
 */
describe("which model a sponsored answer says wrote it", () => {
  const AUTO_LIST = {
    data: [
      { id: "sponsored/auto", auto: true, name: "Auto (the app chooses)" },
      { id: POOL_PREFERRED, name: "Claude Opus 5" },
      { id: "sponsored/openai/gpt-6" },
    ],
  };

  async function signedIn(models: unknown = AUTO_LIST): Promise<void> {
    vi.stubGlobal("fetch", site({ ...people(), "GET /api/v1/models": models }));
    pendingSignIn();
    await redeemSponsoredConnectCode("c1", "st-1");
    forgetSponsorLinks();
    startNewSession();
  }

  /** The receipt under the answer, worded as `ThreadPane.vue` words it. */
  function receipt(): string {
    const answer = rows.value.find((r) => r.kind === "agent") as { by?: BrainStamp } | undefined;
    return answer?.by ? answeredByLine(answer.by, brainNames.value) : "";
  }

  /** One sponsored turn: asked for `requested`, answered by `wrote` where the pool said so. */
  function turn(requested: string, wrote?: string): void {
    apply({ type: "model_started", providerId: "sponsored", model: requested } as AgentEvent);
    apply({ type: "agent_delta", text: "Here it is." } as AgentEvent);
    // The whole message closes the bubble, which is what lets a second turn open one of its own.
    apply({ type: "agent_message", text: "Here it is.", final: true } as AgentEvent);
    // The headers are read while the response is still a response, before the runtime words the
    // completion, and that ordering is the whole of why this seam works.
    if (wrote) noteSponsoredBalance(balance({ model: wrote }));
    apply({ type: "model_completed", providerId: "sponsored" } as AgentEvent);
  }

  it("names what the app's rule actually chose, under the pool's own name for it", async () => {
    await signedIn();
    apply({ type: "model_started", providerId: "sponsored", model: "sponsored/auto" } as AgentEvent);
    apply({ type: "agent_delta", text: "Here it is." } as AgentEvent);
    // WHILE IT STREAMS nobody has said yet, and `auto` is this app's own request read back at it.
    expect(receipt()).toBe("Sponsored");
    noteSponsoredBalance(balance({ model: "anthropic/claude-opus-5" }));
    apply({ type: "model_completed", providerId: "sponsored" } as AgentEvent);
    expect(receipt()).toBe("Sponsored · Claude Opus 5");
  });

  it("names the model it asked for, with no purse in front of it, when the pool said nothing", async () => {
    await signedIn();
    turn("sponsored/openai/gpt-6");
    // Today's pool sends no such header at all, and the requested id is still true of the answer.
    expect(receipt()).toBe("Sponsored · openai/gpt-6");
  });

  it("says the brain and nothing else for a rule that never named what it chose", async () => {
    await signedIn();
    turn("sponsored/auto");
    // `Sponsored · auto` would be this app reporting its own request back as though it were news.
    expect(receipt()).toBe("Sponsored");
  });

  it("keeps the pool's own id where the catalogue has no name for it, and leaves other brains alone", async () => {
    await signedIn();
    turn("sponsored/auto", "mistral/large");
    expect(receipt()).toBe("Sponsored · mistral/large");
    // A cloud model's id is what that model is called everywhere, including on its invoice.
    expect(answeredByLine({ providerId: "byok:openai", model: "gpt-4o-mini" }, brainNames.value)).toBe("OpenAI · gpt-4o-mini");
    expect(answeredByLine({ providerId: "overblast", model: "claude-opus-5" }, brainNames.value)).toBe("Overblast · claude-opus-5");
  });

  it("corrects the answer being finalised and no other row", async () => {
    await signedIn();
    turn("sponsored/auto", "anthropic/claude-opus-5");
    // A second turn on the same thread, whose pool said nothing: the answer before it is not its own
    // to borrow, which is why the seam SPENDS the model rather than keeping it.
    turn("sponsored/auto");
    const answers = rows.value.filter((r) => r.kind === "agent") as { by?: BrainStamp }[];
    expect(answers).toHaveLength(2);
    expect(answers[0]?.by?.model).toBe("anthropic/claude-opus-5");
    expect(answers[1]?.by?.model).toBe("sponsored/auto");
    expect(answeredByLine(answers[1]!.by!, brainNames.value)).toBe("Sponsored");
  });
});

// ── Topping the person's own balance up ───────────────────────────────────────────────────────────

/**
 * Four things are pinned here, and the last two are the ones that made the round worth building: the
 * link the site registered, the third `readSponsoredReturn` kind that shares the SIGN-IN's path, the
 * re-read schedule (the credit lands by Stripe webhook and the redirect can beat it home), and the
 * one sentence a person is told about their own money.
 */
describe("topping up the person's own balance", () => {
  /** Signed in, at a browser that knows where it is. */
  async function signedIn(over: Record<string, unknown> = {}): Promise<void> {
    vi.stubGlobal("location", { origin: ORIGIN, href: `${ORIGIN}/app`, assign: vi.fn() });
    vi.stubGlobal("fetch", site({ ...people(), "GET /api/people/me": me(over) }));
    pendingSignIn();
    await redeemSponsoredConnectCode("c1", "st-1");
  }

  it("builds the link the site registered, on the sign-in's own redirect", () => {
    const url = sponsoredTopUpUrl({ siteOrigin: SITE, redirectUri: REDIRECT, state: "tu-1" });
    expect(url).toBe(
      `${SITE}/topup?client_id=${SPONSORED_CLIENT_ID}&redirect_uri=${encodeURIComponent(REDIRECT)}&state=tu-1`,
    );
    // No site, no redirect, no state: no link, and the tile then says so rather than opening nothing.
    expect(sponsoredTopUpUrl({ siteOrigin: "", redirectUri: REDIRECT, state: "tu-1" })).toBeNull();
    expect(sponsoredTopUpUrl({ siteOrigin: SITE, redirectUri: "", state: "tu-1" })).toBeNull();
    expect(sponsoredTopUpUrl({ siteOrigin: SITE, redirectUri: REDIRECT, state: "" })).toBeNull();
  });

  it("reads the two outcomes off the sign-in's own path, and nothing else as one", () => {
    expect(readSponsoredReturn(`${REDIRECT}?topup=done&state=tu-1`)).toEqual({
      kind: "topup",
      outcome: "done",
      state: "tu-1",
    });
    expect(readSponsoredReturn(`${REDIRECT}?topup=cancelled&state=tu-1`)).toEqual({
      kind: "topup",
      outcome: "cancelled",
      state: "tu-1",
    });
    // An outcome this build does not know is not a third thing to guess at.
    expect(readSponsoredReturn(`${REDIRECT}?topup=refunded&state=tu-1`)).toEqual({ kind: "none" });
    expect(readSponsoredReturn(`${REDIRECT}?topup=done`)).toEqual({ kind: "none" });
    // The path gate stands: the same query on any other path is not this flow's.
    expect(readSponsoredReturn(`${ORIGIN}/connect/overblast?topup=done&state=tu-1`)).toEqual({ kind: "none" });
    // And the sign-in still reads as a sign-in.
    expect(readSponsoredReturn(`${REDIRECT}?code=c1&state=st-1`)).toEqual({ kind: "signin", code: "c1", state: "st-1" });
  });

  it("leaves this tab for the site, remembering the balance it is leaving with", async () => {
    await signedIn({ paid: { allowed: true, balanceCents: 0 } });
    const url = await startSponsoredTopUp();
    expect(url).toContain(`${SITE}/topup?`);
    expect(location.assign).toHaveBeenCalledWith(url);
    const pending = JSON.parse(sessionStore.get(SPONSORED_TOPUP_KEY) ?? "{}") as Record<string, unknown>;
    expect(pending.beforeCents).toBe(0);
    expect(url).toContain(`state=${pending.state as string}`);
    // sessionStorage and not localStorage: the trip stays in this tab. See `SPONSORED_TOPUP_KEY`.
    expect(store.has(SPONSORED_TOPUP_KEY)).toBe(false);
  });

  it("says so rather than leaving for nowhere on a build with no site", async () => {
    vi.stubGlobal("location", { origin: "", href: "", assign: vi.fn() });
    expect(await startSponsoredTopUp()).toBeNull();
    expect(sponsoredError.value).toContain("no sponsored tokens site");
  });

  it("ignores a return this tab did not start, and changes nothing", async () => {
    await signedIn({ paid: { allowed: true, balanceCents: 0 } });
    const warn = vi.spyOn(console, "warn").mockImplementation(() => undefined);
    seen = [];
    await resumeSponsoredTopUp(`${REDIRECT}?topup=done&state=somebody-elses`);
    expect(seen).toEqual([]);
    expect(sponsoredNotice.value).toBeNull();
    warn.mockRestore();
  });

  it("re-reads the balance on the way in, and says what it is now", async () => {
    await signedIn({ paid: { allowed: true, balanceCents: 0 } });
    await startSponsoredTopUp();
    const state = (JSON.parse(sessionStore.get(SPONSORED_TOPUP_KEY) ?? "{}") as { state: string }).state;
    // The webhook beat the redirect home, which is the ordinary case: one read answers it.
    vi.stubGlobal("fetch", site({ ...people(), "GET /api/people/me": me({ paid: { allowed: true, balanceCents: 2000 } }) }));
    seen = [];
    await resumeSponsoredTopUp(`${REDIRECT}?topup=done&state=${state}`);
    expect(seen.filter((c) => c.key === "GET /api/people/me")).toHaveLength(1);
    expect(sponsoredPaid.value?.balanceCents).toBe(2000);
    expect(sponsoredNotice.value).toBe("Your balance is updated: $20.00");
    // The state is spent: a reload cannot re-run the trip.
    expect(sessionStore.has(SPONSORED_TOPUP_KEY)).toBe(false);
  });

  it("asks again on the schedule while the webhook is still in flight, and stops when it lands", async () => {
    vi.useFakeTimers();
    try {
      await signedIn({ paid: { allowed: true, balanceCents: 0 } });
      await startSponsoredTopUp();
      const state = (JSON.parse(sessionStore.get(SPONSORED_TOPUP_KEY) ?? "{}") as { state: string }).state;
      // The routing table cannot vary its answer per call, so the webhook's lag is a counting stub:
      // nothing on the first two reads, the credit on the third.
      let reads = 0;
      vi.stubGlobal("fetch", async (url: string) => {
        const path = new URL(String(url)).pathname;
        if (path !== "/api/people/me") return { ok: true, status: 200, json: async () => ({}), text: async () => "{}" };
        reads += 1;
        const body = me({ paid: { allowed: true, balanceCents: reads >= 3 ? 2000 : 0 } });
        return { ok: true, status: 200, json: async () => body, text: async () => JSON.stringify(body) };
      });
      const trip = resumeSponsoredTopUp(`${REDIRECT}?topup=done&state=${state}`);
      await vi.advanceTimersByTimeAsync(SPONSORED_TOPUP_READS_MS.at(-1)! + 1_000);
      await trip;
      // 0 ms, 3 s and 8 s: the third read found the money, and the 15 s read never happened.
      expect(reads).toBe(3);
      expect(sponsoredNotice.value).toBe("Your balance is updated: $20.00");
    } finally {
      vi.useRealTimers();
    }
  });

  it("says the tokens are on their way when the webhook has not landed by the last read", async () => {
    vi.useFakeTimers();
    try {
      await signedIn({ paid: { allowed: true, balanceCents: 0 } });
      await startSponsoredTopUp();
      const state = (JSON.parse(sessionStore.get(SPONSORED_TOPUP_KEY) ?? "{}") as { state: string }).state;
      seen = [];
      const trip = resumeSponsoredTopUp(`${REDIRECT}?topup=done&state=${state}`);
      // Past the last read on the schedule, which is fifteen seconds FROM the return.
      await vi.advanceTimersByTimeAsync(SPONSORED_TOPUP_READS_MS.at(-1)! + 1_000);
      await trip;
      expect(seen.filter((c) => c.key === "GET /api/people/me")).toHaveLength(SPONSORED_TOPUP_READS_MS.length);
      // NO NUMBER IS INVENTED for money that has not arrived.
      expect(sponsoredNotice.value).toBe("Your tokens are on their way.");
    } finally {
      vi.useRealTimers();
    }
  });

  it("reads once and says nothing at all when the person cancelled", async () => {
    await signedIn({ paid: { allowed: true, balanceCents: 0 } });
    await startSponsoredTopUp();
    const state = (JSON.parse(sessionStore.get(SPONSORED_TOPUP_KEY) ?? "{}") as { state: string }).state;
    seen = [];
    await resumeSponsoredTopUp(`${REDIRECT}?topup=cancelled&state=${state}`);
    expect(seen.filter((c) => c.key === "GET /api/people/me")).toHaveLength(1);
    expect(sponsoredNotice.value).toBeNull();
  });

  it("takes the shortage line away once the money is in", async () => {
    await signedIn({ paid: { allowed: true, balanceCents: 0 } });
    noteSponsoredRefusal({ status: 402, code: "weekly_budget", message: "spent" });
    expect(sponsoredShortage.value).not.toBeNull();
    expect(sponsoredTopUpOffered.value).toBe(true);
    await startSponsoredTopUp();
    const state = (JSON.parse(sessionStore.get(SPONSORED_TOPUP_KEY) ?? "{}") as { state: string }).state;
    vi.stubGlobal("fetch", site({ ...people(), "GET /api/people/me": me({ paid: { allowed: true, balanceCents: 2000 } }) }));
    await resumeSponsoredTopUp(`${REDIRECT}?topup=done&state=${state}`);
    expect(sponsoredShortage.value).toBeNull();
    expect(sponsoredTopUpOffered.value).toBe(false);
  });

  it("offers the press on the failed turn itself, and only where a person may pay", async () => {
    await signedIn({ paid: { allowed: true, balanceCents: 0 } });
    noteSponsoredRefusal({ status: 402, code: "weekly_budget", message: "spent" });
    apply({ type: "error", message: "model failed: A connected app spends the public pool." } as AgentEvent);
    expect(rows.value.at(-1)).toMatchObject({ kind: "error", topUp: true });

    // The same refusal at an app that does not let people spend their own balance: news, no press.
    // A fresh browser, because `/me` never UNSETS a fact it once read (`refreshSponsoredMe`).
    startNewSession();
    resetSponsoredAccount();
    resetSponsoredCatalog();
    await signedIn({ paid: null });
    noteSponsoredRefusal({ status: 402, code: "weekly_budget", message: "spent" });
    apply({ type: "error", message: "model failed: A connected app spends the public pool." } as AgentEvent);
    expect(rows.value.at(-1)).toMatchObject({ kind: "error", topUp: false });
  });
});

// ── The two refusals the spending door answers with ───────────────────────────────────────────────

describe("what a refused sponsored turn says", () => {
  it("turns a 401 into the one thing a person can do about it", () => {
    const line = runErrorLine("sponsored refused the request (HTTP 401).", "sponsored", { status: 401 });
    expect(line).toContain("Sign in again");
    // And on a thrown error that carried no status, the words are enough.
    expect(runErrorLine("Unauthorized: token_expired", "sponsored")).toBe(line);
  });

  it("leaves the pool-only refusal in the door's own words", () => {
    const sentence = "That model is not in the pool this token spends. Pick a sponsored model.";
    expect(runErrorLine(sentence, "sponsored", { status: 403, vendorCode: POOL_ONLY_CODE })).toBe(sentence);
    // Even when it arrives as a 401-shaped sentence, the code wins: a sign-in is not the fix.
    expect(runErrorLine(`401 ${POOL_ONLY_CODE}`, "sponsored", { vendorCode: POOL_ONLY_CODE })).toContain(
      POOL_ONLY_CODE,
    );
  });

  it("passes every other sponsored failure through untouched", () => {
    expect(runErrorLine("The pool is empty today.", "sponsored", { status: 402 })).toBe("The pool is empty today.");
    // And says nothing at all about a brain that is not the sponsored one.
    expect(runErrorLine("Unauthorized", "byok:openai", { status: 401 })).toBe("Unauthorized");
  });

  it("reads the status and the vendor code off whatever was thrown, or neither", () => {
    expect(runErrorDetails(Object.assign(new Error("x"), { status: 403, vendorCode: POOL_ONLY_CODE }))).toEqual({
      status: 403,
      vendorCode: POOL_ONLY_CODE,
    });
    expect(runErrorDetails(new Error("plain"))).toEqual({});
    expect(runErrorDetails("a string")).toEqual({});
    expect(runErrorDetails(null)).toEqual({});
  });
});

// ── Two sites, one origin, two returns ────────────────────────────────────────
//
// *"when I return from sponsored tokens login, I got this Activate overblast brain... which is not
// correct"*. `App.vue` asks BOTH returns to read the address on every mount, and until the path
// checks below the Overblast one read `code` and `state` off any URL at all: it opened its modal
// over the sponsored return, failed the `state` against a sign-in this browser never started with
// IT, and stripped the query before the sponsored resume could read it. So the sponsored sign-in
// never completed and the person was left looking at the wrong flow's error.
//
// The order here is `App.vue`'s order, deliberately: the Overblast resume runs first there, and a
// test that called only the sponsored one would pass over the broken code.

describe("the two returns on this one origin", () => {
  const OVERBLAST_RETURN = `${ORIGIN}${CONNECT_RETURN_PATH}`;

  beforeEach(async () => {
    store.clear();
    seen = [];
    resetFake();
    resetConnections();
    resetSponsoredAccount();
    resetActivateBrain();
    resetVaultState();
    fake.vault.unlocked = true;
    await refreshVault();
  });

  /** An Overblast sign-in this browser started and has not finished, to prove nothing touches it. */
  function overblastPending(): void {
    store.set(
      CONNECT_PENDING_KEY,
      JSON.stringify({ state: "ob-state", verifier: "o".repeat(43), redirectUri: OVERBLAST_RETURN, at: Date.now() }),
    );
  }

  it("lets a sponsored return finish without opening the Overblast modal", async () => {
    vi.stubGlobal("fetch", site(people()));
    overblastPending();
    pendingSignIn();
    const url = `${REDIRECT}?code=c1&state=st-1`;
    await resumeOverblastConnect(url);
    await resumeSponsoredConnect(url);
    // The wrong flow stayed shut and said nothing.
    expect(activateOpen.value).toBe(false);
    expect(activateError.value).toBeNull();
    // The right one completed, and the tile is the signed-in one.
    expect(sponsoredSignedIn.value).toBe(true);
    expect(sponsoredPerson.value?.displayName).toBe("Sam");
    // And the half-finished Overblast sign-in is exactly where its own return will look for it.
    expect(store.get(CONNECT_PENDING_KEY)).toContain("ob-state");
  });

  it("puts somebody who pressed Sign in on the Connections card back on that card", async () => {
    vi.stubGlobal("fetch", site(people()));
    // The card's copy of the tile says where it is drawn, and the trip out writes that down.
    vi.stubGlobal("location", { origin: ORIGIN, href: `${ORIGIN}/app` });
    await startSponsoredSignIn("settings");
    const pending = JSON.parse(store.get(SPONSORED_PENDING_KEY)!) as { state: string; from: string };
    expect(pending.from).toBe("settings");
    await resumeSponsoredConnect(`${REDIRECT}?code=c1&state=${pending.state}`);
    expect(sponsoredSignedIn.value).toBe(true);
    // `App.vue` watches this and shows Settings; `BrainCards.vue` opens the card and scrolls to it.
    expect(brainCardWanted.value).toBe("sponsored");
  });

  it("leaves the sponsored sign-in alone when the Overblast return comes home", async () => {
    vi.stubGlobal("fetch", site(people()));
    pendingSignIn();
    await resumeSponsoredConnect(`${OVERBLAST_RETURN}?code=ob-code&state=ob-state`);
    expect(seen).toHaveLength(0);
    expect(sponsoredSignedIn.value).toBe(false);
    expect(sponsoredError.value).toBeNull();
    // The verifier is still there for the trip it belongs to.
    expect(store.get(SPONSORED_PENDING_KEY)).toContain("st-1");
  });

  it("opens nothing at all for a code on a path that is neither return page", async () => {
    vi.stubGlobal("fetch", site(people()));
    overblastPending();
    pendingSignIn();
    const url = `${ORIGIN}/app?code=x&state=y`;
    await resumeOverblastConnect(url);
    await resumeSponsoredConnect(url);
    expect(activateOpen.value).toBe(false);
    expect(activateError.value).toBeNull();
    expect(sponsoredSignedIn.value).toBe(false);
    expect(sponsoredError.value).toBeNull();
    expect(seen).toHaveLength(0);
    // Neither pending sign-in was spent by an address that was not either flow's.
    expect(store.get(CONNECT_PENDING_KEY)).toContain("ob-state");
    expect(store.get(SPONSORED_PENDING_KEY)).toContain("st-1");
  });
});
