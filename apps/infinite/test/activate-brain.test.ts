/**
 * TURNING ON AN OVERBLAST BRAIN FROM THE BANNER.
 *
 * Four layers, in the order they decide anything: the pure rules (`lib/activate-brain.ts` and
 * `lib/overblast-connect.ts`) over plain values with no network at all; the readers of
 * `lib/overblast-api.ts` over bodies the worker could really answer with; the store
 * (`state/activate-brain.ts`) driven by a fake worker and an owned agent this file stands up exactly
 * as `brain-banner.test.ts` does; and the components, rendered through `vue/server-renderer` so a
 * missing import or a module that touches `window` at load time fails here rather than on a
 * deployed page.
 *
 * THE FAKE WORKER is a routing table keyed `"<METHOD> <path>"`, which is how the contract's own
 * table reads. Every call the app makes is
 * recorded, so a test can pin the ORDER and the HEADERS as well as the answer: the whole point of
 * this sequence is that the `obs_` session opens two doors and the internal JWT opens the rest.
 */
import { readFileSync } from "node:fs";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createSSRApp, shallowRef } from "vue";
import { renderToString } from "vue/server-renderer";
import { CLOUD_CREDIT_DEFAULT_MODEL, CLOUD_CREDIT_MODELS } from "@00/shared";
import type { Readiness } from "../src/lib/readiness.js";
import {
  ACTIVATE_STEPS,
  FILTER_THRESHOLD,
  activateModels,
  filterModels,
  floorModels,
  hasCreditsFrom,
  mayBuyCredits,
  nextStep,
  noFacts,
  providerOf,
  readChosenModel,
  recommendedModelId,
  stepIndex,
  usdPerMillion,
  type ActivateFacts,
  type CloudModelRow,
} from "../src/lib/activate-brain.js";
import {
  CONNECT_CLIENT_ID,
  CONNECT_PENDING_KEY,
  CONNECT_RETURN_PATH,
  authorizeUrl,
  base64url,
  browserLabel,
  challengeFor,
  connectRedirectUri,
  pendingMatches,
  randomToken,
  readConnectReturn,
  readPending,
} from "../src/lib/overblast-connect.js";
import {
  OWNER_ONLY_CREDITS,
  OWNER_ONLY_CREDITS_LINE,
  OverblastApiError,
  creditsCheckout,
  isOwnerOnlyCredits,
  money,
  readAccessToken,
  readCheckoutUrl,
  readCreatedWorkspace,
  readCredits,
  readDeviceToken,
  readEntitlement,
  readSession,
  readWorkspaces,
} from "../src/lib/overblast-api.js";
import { runErrorLine } from "../src/lib/brains.js";
import { wrongPasswordLine } from "../src/lib/vault-policy.js";
import { CONNECT_PATH, isAppUrl, isConnectUrl } from "../src/mini/nav.js";

interface Handle {
  id: string;
  peer: "local" | "sponsored" | "overblast" | "byok" | "remote";
  provider: unknown;
  readiness: Readiness;
}

/** The password this fake browser's vault was made with, for the unlock half of the last step. */
const VAULT_PASSWORD = "correct-horse-battery";

/** The owned agent, as much of it as a brain choice touches: settings, providers and the vault. */
const fake = {
  settingsValue: { selected: "auto" } as Record<string, unknown>,
  handles: [] as Handle[],
  sealed: new Map<string, string>(),
  /** What `vaultKind()` answers. Null is a browser that has never made one: `exists` is false. */
  kind: "password" as "password" | "passkey" | null,
  settings: () => fake.settingsValue,
  async saveSettings(next: Record<string, unknown>) {
    fake.settingsValue = next;
  },
  async providers() {
    return fake.handles;
  },
  async refreshBrains() {
    return fake.handles;
  },
  // The vault half of the owned agent (`src/runtime/bootstrap.ts`), as much of it as the inline
  // form on the last step touches. NO PASSKEY: the WebAuthn ceremony cannot run in node, so the
  // capability answers false and these tests walk the password road every browser has.
  async vaultKind() {
    return fake.kind;
  },
  passkeyPossible: () => false,
  async createVaultWithPassword(password: string) {
    if (password.length < 8) throw new Error("At least 8 characters.");
    fake.kind = "password";
    fake.vault.unlocked = true;
  },
  async createVaultWithPasskey() {
    fake.kind = "passkey";
    fake.vault.unlocked = true;
  },
  async unlockVault(password?: string) {
    fake.vault.unlocked = password === VAULT_PASSWORD;
    return fake.vault.unlocked;
  },
  vault: {
    unlocked: true,
    async list() {
      return [...fake.sealed.keys()];
    },
    lock() {
      fake.vault.unlocked = false;
    },
    async set(name: string, value: string) {
      fake.sealed.set(name, value);
    },
    async get(name: string) {
      return fake.sealed.get(name) ?? "";
    },
    async remove(name: string) {
      fake.sealed.delete(name);
    },
  },
  localBrain: () => ({ choice: null, picker: true, base: "https://dl.0-0.chat/litert", available: true }),
};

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

const { askForBrainCard, refreshBrains, resetConnections, selectedBrain, settings } = await import(
  "../src/state/connections.js"
);
const {
  activateAllModels,
  activateBalance,
  activateBuyRefusal,
  activateCanBuyCredits,
  activateChosen,
  activateComms,
  activateError,
  activateFacts,
  activateHasConsole,
  activateListIsFloor,
  activateOpen,
  activatePacks,
  activatePlan,
  activateShownModels,
  activateStep,
  activateWorkspaceName,
  activateWorkspaces,
  brainBaseUrl,
  buyCredits,
  chooseActivateWorkspace,
  chooseModel,
  chooseOverblastModel,
  closeActivateBrain,
  continueAfterVault,
  createActivateWorkspace,
  disconnectOverblast,
  finishActivation,
  finishWithPastedToken,
  loadCloudModels,
  noteOverblastAnswer,
  normalizeRows,
  openActivateBrain,
  redeemConnectCode,
  refreshFacts,
  resetActivateBrain,
  resumeOverblastConnect,
  setActivateFilter,
  setActivatePasting,
  setActivateToken,
  startOverblastSignIn,
} = await import("../src/state/activate-brain.js");
const { OVERBLAST_SESSION_SECRET, overblastSignedIn, resetOverblastAccount, sealHeldSession, signOutOverblast } =
  await import("../src/state/overblast-account.js");
// The vault is part of the last step now (2026-09-18): it is made or opened INSIDE the modal, so
// the store that knows which of those two it is has to be driven here like any other fact.
const { createVaultWith, refreshVault, resetVaultState, unlock, vaultError } = await import("../src/state/vault.js");
const ActivateBrainModal = (await import("../src/components/ActivateBrainModal.vue")).default;
const BrainBanner = (await import("../src/components/BrainBanner.vue")).default;
const BrainCards = (await import("../src/components/BrainCards.vue")).default;

const OPUS = CLOUD_CREDIT_DEFAULT_MODEL;
const WORKER = "https://brain.deployd.network";
const ORIGIN = "https://mini.0-0.chat";
const REDIRECT = `${ORIGIN}${CONNECT_RETURN_PATH}`;
const SESSION = "obs_abcdefgh.0123456789";
const JWT = "eyJ.header.signature";
/**
 * THE SECOND TOKEN, and why the fake worker answers two mints.
 *
 * `/api/*` takes the ES256 internal JWT above; `/v1` and `/social` take an HS256 SESSION JWT minted
 * at `POST /v1/session-token`, and the worker has no verifier for the other one on either wall
 * (`lib/overblast-api.ts::mintSessionJwt` writes the two walls out). The round that added the
 * channel read sent the internal token to a `/v1` path and was answered 401 every time, silently —
 * which is exactly the shape of bug a route table keyed on the PATH cannot catch on its own, so the
 * tests below assert the AUTH HEADER per call and not only the sequence.
 */
const SESSION_JWT = "eyJ.session.signature";
const CID = "ws-a";

function wireRow(id: string, input: number, output: number, extra: Record<string, unknown> = {}) {
  return { id, name: id, promptUsdPerM: input, completionUsdPerM: output, ...extra };
}

function fetchAnswering(body: unknown, ok = true): typeof globalThis.fetch {
  return vi.fn(async () => ({
    ok,
    status: ok ? 200 : 502,
    json: async () => body,
    text: async () => JSON.stringify(body),
  })) as unknown as typeof globalThis.fetch;
}

// ── The fake worker ───────────────────────────────────────────────────────────────────────────────

interface Seen {
  key: string;
  /** The whole address, because one call says which workspace it is about in the QUERY. */
  url: string;
  body: Record<string, unknown> | null;
  auth: string | null;
}

let seen: Seen[] = [];

type Route = unknown;

/**
 * A worker that answers the contract's table and records what was asked.
 *
 * A path nobody wrote a route for is a 404 with a readable body, on purpose: a test that forgot a
 * call should fail saying which call, rather than somewhere three awaits later.
 */
function server(routes: Record<string, Route>): typeof globalThis.fetch {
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
    return {
      ok: status < 400,
      status,
      json: async () => body,
      text: async () => JSON.stringify(body),
    };
  }) as unknown as typeof globalThis.fetch;
}

/** Every route of the happy path, with the pieces a test wants to vary passed in. */
function worker(over: Record<string, Route> = {}): Record<string, Route> {
  return {
    "GET /openrouter-proxy/models": { models: [wireRow(OPUS, 15, 75), wireRow("openai/gpt-6", 2, 8)] },
    "POST /v1/app-connect/token": {
      sessionToken: SESSION,
      sessionId: "s1",
      uid: "u1",
      email: "sam@example.com",
      name: "Sam",
    },
    "POST /auth/access-token": { token: JWT, expiresIn: 3600 },
    // Absolute epoch SECONDS here, where `/auth/access-token` reports a relative `expiresIn` — two
    // routes, two spellings, and `readSessionJwt` is what keeps them apart.
    "POST /v1/session-token": { token: SESSION_JWT, expiresAt: Math.floor(Date.now() / 1000) + 3600, computers: {} },
    "POST /auth/app-logout": { ok: true },
    "GET /api/account/workspaces": { workspaces: [{ id: CID, name: "My agents", role: "owner", status: "active" }] },
    "POST /api/computers": [201, { computerId: CID, name: "My agents" }],
    [`GET /api/computers/${CID}/ai-credits`]: {
      computerId: CID,
      aiCreditsBalanceCents: { workspace: 250, account: 1000, total: 1250 },
      aiCreditPacks: [
        { pack: "small", priceCents: 2000, currency: "usd" },
        { pack: "medium", priceCents: 5000, currency: "usd" },
      ],
      currency: "usd",
    },
    [`GET /api/computers/${CID}/compute-usage`]: {
      plan: "overblast",
      creditsIncludedCents: 1000,
      creditsRemainingCents: 640,
    },
    // The channel read (2026-09-18). The fake server keys on the PATH, so the `?computerId=` this
    // call carries is checked by the test that cares about it rather than by the route table.
    "GET /v1/addons/allowance": {
      features: [
        { feature: "social", active: true, status: "active", planExpiresAt: null },
        { feature: "phone", active: false, status: "none", planExpiresAt: null },
      ],
    },
    [`POST /api/computers/${CID}/cloud-brain/devices`]: [
      201,
      {
        token: "sk-obd-abcdefgh.0123456789",
        proxyUrl: `${WORKER}/openrouter-proxy/${CID}/v1`,
        models: [OPUS],
        defaultModel: OPUS,
      },
    ],
    [`POST /api/computers/${CID}/ai-credits-checkout`]: { url: "https://checkout.stripe.com/c/pay/cs_test" },
    ...over,
  };
}

/** A browser that has already signed in: the session is sealed where the vault keeps it. */
function alreadySignedIn(): void {
  fake.sealed.set(OVERBLAST_SESSION_SECRET, SESSION);
}

/** A sign-in this browser started, as `startOverblastSignIn` would have left it. */
function pendingSignIn(state = "st-1", verifier = "v".repeat(43)): void {
  store.set(CONNECT_PENDING_KEY, JSON.stringify({ state, verifier, redirectUri: REDIRECT, at: Date.now() }));
}

beforeEach(async () => {
  store.clear();
  seen = [];
  resetActivateBrain();
  resetConnections();
  resetOverblastAccount();
  resetVaultState();
  fake.handles = [];
  fake.sealed.clear();
  fake.kind = "password";
  fake.vault.unlocked = true;
  fake.settingsValue = { selected: "auto" };
  // The ordinary browser these tests are about: a vault that exists and is open. The three that are
  // about a shut one say so themselves, and read it back through `refreshVault`.
  await refreshVault();
});

afterEach(() => {
  resetActivateBrain();
  resetConnections();
  resetOverblastAccount();
  vi.unstubAllGlobals();
});

// ── The list ──────────────────────────────────────────────────────────────────────────────────────

describe("the models the credits brain offers", () => {
  it("names the supplier from the id, and never shows the catalogue's tilde", () => {
    expect(providerOf("anthropic/claude-opus-5")).toBe("anthropic");
    expect(providerOf("~anthropic/claude-opus-latest")).toBe("anthropic");
    expect(providerOf("a-bare-id")).toBe("");
  });

  it("prices a row from the row, in as few digits as say it", () => {
    expect(usdPerMillion(15)).toBe("$15");
    expect(usdPerMillion(1.5)).toBe("$1.5");
    expect(usdPerMillion(0.075)).toBe("$0.075");
    // An explicit zero is a price. The proxy's free rows are real.
    expect(usdPerMillion(0)).toBe("$0");
    expect(usdPerMillion(undefined)).toBeNull();
    expect(usdPerMillion(-1)).toBeNull();
    expect(usdPerMillion(Number.NaN)).toBeNull();
  });

  it("shows a price only when the catalogue priced both halves", () => {
    const [half] = activateModels([{ id: "a/b", cost: { input: 3 } }]);
    expect(half!.price).toBeNull();
    const [whole] = activateModels([{ id: "a/b", cost: { input: 3, output: 15 } }]);
    expect(whole!.price).toEqual({ input: "$3", output: "$15" });
  });

  it("drops a model that cannot emit text, because a brain that answers nothing is not a brain", () => {
    const rows: CloudModelRow[] = [
      { id: "a/chat", output: ["text"] },
      { id: "a/picture", output: ["image"] },
      { id: "a/unsaid" },
    ];
    expect(activateModels(rows).map((m) => m.id)).toEqual(["a/chat", "a/unsaid"]);
  });

  it("keeps the first of a repeated id and no second row for it", () => {
    expect(activateModels([{ id: "a/b", name: "One" }, { id: "a/b", name: "Two" }]).map((m) => m.name)).toEqual(["One"]);
  });
});

describe("which row wears the mark", () => {
  it("marks the row the catalogue marks", () => {
    const rows: CloudModelRow[] = [{ id: "x/one" }, { id: "x/two", recommended: true }, { id: OPUS }];
    expect(recommendedModelId(rows)).toBe("x/two");
  });

  it("falls back to Opus 5 when nothing is marked", () => {
    expect(recommendedModelId([{ id: "x/one" }, { id: OPUS }])).toBe(OPUS);
  });

  it("marks nothing when nothing is marked and that model is not on the menu", () => {
    expect(recommendedModelId([{ id: "x/one" }, { id: "x/two" }])).toBeNull();
    expect(recommendedModelId([])).toBeNull();
  });

  it("puts the marked row first, then the menu's own order, then the rest by name", () => {
    const rows: CloudModelRow[] = [
      { id: "z/zebra", name: "Zebra" },
      { id: CLOUD_CREDIT_MODELS[2]!.id, name: CLOUD_CREDIT_MODELS[2]!.label },
      { id: "a/apple", name: "Apple" },
      { id: OPUS, name: "Claude Opus 5" },
    ];
    expect(activateModels(rows).map((m) => m.id)).toEqual([OPUS, CLOUD_CREDIT_MODELS[2]!.id, "a/apple", "z/zebra"]);
    expect(activateModels(rows)[0]!.recommended).toBe(true);
    expect(activateModels(rows).filter((m) => m.recommended)).toHaveLength(1);
  });

  it("has a floor that is the menu the credits brain always serves", () => {
    expect(floorModels().map((r) => r.id)).toEqual(CLOUD_CREDIT_MODELS.map((m) => m.id));
    expect(floorModels().every((r) => !("cost" in r))).toBe(true);
  });
});

describe("the filter box", () => {
  const models = activateModels([
    { id: "anthropic/claude-opus-5", name: "Claude Opus 5" },
    { id: "openai/gpt-6", name: "GPT-6" },
  ]);

  it("grows past twelve rows and not before", () => {
    expect(FILTER_THRESHOLD).toBe(12);
  });

  it("matches a name, an id or a supplier, and is not case-sensitive", () => {
    expect(filterModels(models, "OPUS").map((m) => m.id)).toEqual(["anthropic/claude-opus-5"]);
    expect(filterModels(models, "openai").map((m) => m.id)).toEqual(["openai/gpt-6"]);
    expect(filterModels(models, "gpt-6").map((m) => m.id)).toEqual(["openai/gpt-6"]);
    expect(filterModels(models, "nothing at all")).toEqual([]);
  });

  it("is not a filter when it is empty", () => {
    expect(filterModels(models, "   ")).toHaveLength(2);
  });
});

// ── The steps ─────────────────────────────────────────────────────────────────────────────────────

describe("the step machine", () => {
  const base: ActivateFacts = { model: OPUS, signedIn: false, workspaceId: null, hasCredits: false, connected: false };

  it("asks for a model while none is chosen", () => {
    expect(nextStep(noFacts())).toBe("model");
  });

  it("asks a signed-out person to sign in", () => {
    expect(nextStep(base)).toBe("signin");
  });

  it("asks a signed-in person with no workspace to make one", () => {
    expect(nextStep({ ...base, signedIn: true })).toBe("workspace");
  });

  it("asks a workspace with no credits for credits", () => {
    expect(nextStep({ ...base, signedIn: true, workspaceId: CID })).toBe("credits");
  });

  it("asks an account that is all set for the token, and then is done", () => {
    const set = { ...base, signedIn: true, workspaceId: CID, hasCredits: true };
    expect(nextStep(set)).toBe("connect");
    expect(nextStep({ ...set, connected: true })).toBe("done");
  });

  it("never skips a step, whatever the facts around it claim", () => {
    // Credits inside a workspace that does not exist is not a state anybody can be in.
    expect(nextStep({ ...base, signedIn: true, hasCredits: true })).toBe("workspace");
  });

  it("puts the five on the rail in order, and the finish past the end", () => {
    expect(ACTIVATE_STEPS).toEqual(["model", "signin", "workspace", "credits", "connect"]);
    expect(stepIndex("signin")).toBe(1);
    expect(stepIndex("done")).toBe(ACTIVATE_STEPS.length);
  });

  it("counts the plan's own allowance as money to spend, and a flat zero as none", () => {
    expect(hasCreditsFrom(0, null)).toBe(false);
    expect(hasCreditsFrom(0, 0)).toBe(false);
    expect(hasCreditsFrom(250, null)).toBe(true);
    expect(hasCreditsFrom(0, 640)).toBe(true);
  });
});

describe("the model this browser remembers", () => {
  it("reads nothing back as nothing", () => {
    expect(readChosenModel(null)).toBeNull();
    expect(readChosenModel("not json at all")).toBeNull();
    expect(readChosenModel(JSON.stringify({ model: "  " }))).toBeNull();
  });

  it("reads back a model and nothing else, whatever else a note claims", () => {
    // The four facts around it are READ from the worker now, so a note claiming any of them is
    // simply not consulted: there is nothing in the shape to consult.
    expect(readChosenModel(JSON.stringify({ model: OPUS, signedIn: true, credits: true }))).toBe(OPUS);
  });
});

// ── The PKCE sign-in ──────────────────────────────────────────────────────────────────────────────

describe("the sign-in this browser starts", () => {
  it("mints a verifier of the length PKCE asks for, in base64url and nothing else", () => {
    const verifier = randomToken(32);
    expect(verifier).toHaveLength(43);
    expect(verifier).toMatch(/^[A-Za-z0-9_-]+$/);
    expect(randomToken(32)).not.toBe(verifier);
    expect(base64url(new Uint8Array([251, 255, 190]))).toBe("-_--");
  });

  it("challenges with the S256 digest of the verifier, base64url and unpadded", async () => {
    // RFC 7636's own worked example: this verifier has this challenge in every correct client.
    const challenge = await challengeFor("dBjftJeZ4CVP-mB92K27uhbUJU1p1r_wW1gFWFOEjXk");
    expect(challenge).toBe("E9Melhoa2OwvFrEMTJguCHaoeK1t8URWbuGJSstw-cM");
    expect(challenge).not.toContain("=");
  });

  it("builds the console URL out of this origin, never a typed one", () => {
    expect(connectRedirectUri(ORIGIN)).toBe(REDIRECT);
    expect(connectRedirectUri("http://localhost:5199")).toBe("http://localhost:5199/connect/overblast");
    expect(connectRedirectUri("")).toBe("");
    const url = new URL(
      authorizeUrl({
        consoleOrigin: "https://console.overblast.app",
        redirectUri: REDIRECT,
        challenge: "chal",
        state: "st",
        label: "00 Mini on Chrome (macOS)",
      })!,
    );
    expect(url.origin + url.pathname).toBe("https://console.overblast.app/connect-app");
    expect(Object.fromEntries(url.searchParams)).toEqual({
      client_id: CONNECT_CLIENT_ID,
      redirect_uri: REDIRECT,
      code_challenge: "chal",
      code_challenge_method: "S256",
      state: "st",
      platform: "web",
      device_label: "00 Mini on Chrome (macOS)",
    });
  });

  it("has no URL at all on a build with no console or no origin of its own", () => {
    const req = { consoleOrigin: "", redirectUri: REDIRECT, challenge: "c", state: "s", label: "" };
    expect(authorizeUrl(req)).toBeNull();
    expect(authorizeUrl({ ...req, consoleOrigin: "https://console.overblast.app", redirectUri: "" })).toBeNull();
  });

  it("names this browser without narrowing it to a person", () => {
    expect(browserLabel("Mozilla/5.0 (Macintosh) AppleWebKit Chrome/140 Safari/537")).toBe("00 Mini on Chrome (macOS)");
    expect(browserLabel("Mozilla/5.0 (iPhone; CPU iPhone OS 26_0) Version/26 Safari/605")).toBe(
      "00 Mini on Safari (iOS)",
    );
    expect(browserLabel("")).toBe("00 Mini in a browser");
  });

  it("refuses a `state` it did not issue, and an attempt that has gone stale", () => {
    const at = Date.now();
    const raw = JSON.stringify({ state: "st-1", verifier: "v", redirectUri: REDIRECT, at });
    expect(readPending(raw, at)).toMatchObject({ state: "st-1", verifier: "v" });
    expect(readPending(raw, at + 31 * 60 * 1000)).toBeNull();
    expect(readPending("{}", at)).toBeNull();
    expect(readPending(null)).toBeNull();
    expect(pendingMatches(readPending(raw, at), "st-1")).toBe(true);
    expect(pendingMatches(readPending(raw, at), "another")).toBe(false);
    expect(pendingMatches(null, "st-1")).toBe(false);
    expect(pendingMatches(readPending(raw, at), "")).toBe(false);
  });

  it("reads which trip came back off the URL, and a refusal before a code", () => {
    expect(readConnectReturn(`${REDIRECT}?code=c1&state=st-1`)).toEqual({ kind: "signin", code: "c1", state: "st-1" });
    expect(readConnectReturn(`${REDIRECT}?credits=1`)).toEqual({ kind: "credits" });
    expect(readConnectReturn(`${REDIRECT}?error=access_denied&code=c1&state=s`)).toEqual({
      kind: "refused",
      reason: "access_denied",
    });
    expect(readConnectReturn(`${REDIRECT}?error=access_denied&error_description=You+said+no`)).toEqual({
      kind: "refused",
      reason: "You said no",
    });
    expect(readConnectReturn(`${ORIGIN}/app`)).toEqual({ kind: "none" });
    expect(readConnectReturn(`${REDIRECT}?code=c1`)).toEqual({ kind: "none" });
  });

  /**
   * THE PATH IS PART OF THE READING. The sponsored return lands on this same
   * origin with a `code` and a `state` of the same shape, and a reader that looked only at the query
   * answered `signin` to it - which opened this modal over somebody else's sign-in and stripped the
   * query before its own resume could read it.
   */
  it("answers none to a code that came back to somebody else's return page", () => {
    expect(readConnectReturn(`${ORIGIN}/connect/sponsored?code=c1&state=st-1`)).toEqual({ kind: "none" });
    expect(readConnectReturn(`${ORIGIN}/connect/sponsored?error=access_denied`)).toEqual({ kind: "none" });
    expect(readConnectReturn(`${ORIGIN}/app?code=c1&state=st-1`)).toEqual({ kind: "none" });
    expect(readConnectReturn(`${ORIGIN}/app?credits=1`)).toEqual({ kind: "none" });
    // Its own page still reads, trailing slash and all.
    expect(readConnectReturn(`${REDIRECT}/?code=c1&state=st-1`)).toEqual({ kind: "signin", code: "c1", state: "st-1" });
  });

  it("is the app's own URL, so the return boots the app and not a marketing page", () => {
    expect(CONNECT_PATH).toBe(CONNECT_RETURN_PATH);
    expect(isConnectUrl(`${REDIRECT}?code=c1&state=s`)).toBe(true);
    expect(isConnectUrl(`${ORIGIN}/connect/something-else`)).toBe(false);
    expect(isAppUrl(`${REDIRECT}?code=c1&state=s`)).toBe(true);
  });

  it("opens the console with a verifier remembered for the tab that comes back", async () => {
    vi.stubGlobal("location", { origin: ORIGIN, href: `${ORIGIN}/app` });
    const url = await startOverblastSignIn();
    expect(url).toContain("https://console.overblast.app/connect-app?");
    const pending = readPending(store.get(CONNECT_PENDING_KEY));
    expect(pending?.redirectUri).toBe(REDIRECT);
    expect(pending?.verifier).toHaveLength(43);
    // The challenge on the wire is the digest of the verifier that was kept, and never the verifier.
    expect(url).toContain(`code_challenge=${encodeURIComponent(await challengeFor(pending!.verifier))}`);
    expect(url).not.toContain(pending!.verifier);
  });

  it("says so rather than opening a tab to nowhere on a build with no origin", async () => {
    expect(await startOverblastSignIn()).toBeNull();
    expect(activateError.value).toContain("no Overblast console");
  });
});

// ── What the worker answers ───────────────────────────────────────────────────────────────────────

describe("the answers, read defensively", () => {
  it("takes an `obs_` session and refuses anything else", () => {
    expect(readSession({ sessionToken: SESSION, sessionId: "s1", uid: "u1", email: "b@e.com", name: "B" })).toEqual({
      sessionToken: SESSION,
      sessionId: "s1",
      expiresAt: null,
      uid: "u1",
      email: "b@e.com",
      name: "B",
    });
    expect(() => readSession({ sessionToken: "sk-obd-nope" })).toThrow(OverblastApiError);
    expect(() => readSession({})).toThrow(OverblastApiError);
  });

  it("turns the JWT's `expiresIn` seconds into a moment, and assumes an hour when it says nothing", () => {
    expect(readAccessToken({ token: JWT, expiresIn: 60 }, 1_000)).toEqual({ token: JWT, expiresAt: 61_000 });
    expect(readAccessToken({ token: JWT }, 0).expiresAt).toBe(3_600_000);
    expect(() => readAccessToken({}, 0)).toThrow(OverblastApiError);
  });

  it("reads the workspaces, dropping a row with no id at all", () => {
    expect(
      readWorkspaces({
        workspaces: [{ id: "a", name: "A", role: "owner", status: "active" }, { name: "no id" }, null],
      }),
    ).toEqual([{ id: "a", name: "A", role: "owner", status: "active" }]);
    expect(readWorkspaces({})).toEqual([]);
    expect(readCreatedWorkspace({ computerId: CID })).toBe(CID);
    expect(readCreatedWorkspace({ id: CID })).toBe(CID);
    expect(() => readCreatedWorkspace({})).toThrow(OverblastApiError);
  });

  it("totals both pools and keeps a pack the worker could not price", () => {
    const wallet = readCredits({
      aiCreditsBalanceCents: { workspace: 250, account: 1000, total: 1250 },
      aiCreditPacks: [{ pack: "small", priceCents: 2000, currency: "usd" }, { pack: "large" }],
      currency: "usd",
    });
    expect(wallet).toMatchObject({ workspaceCents: 250, accountCents: 1000, totalCents: 1250, currency: "usd" });
    expect(wallet.packs).toEqual([
      { pack: "small", priceCents: 2000, currency: "usd" },
      { pack: "large", priceCents: null, currency: null },
    ]);
    // An empty body is an empty wallet, not a crash and not a guess.
    expect(readCredits({})).toMatchObject({ totalCents: 0, packs: [], currency: null });
  });

  it("reads an entitlement whose optional halves are ABSENT rather than zero", () => {
    expect(readEntitlement({ plan: "overblast", creditsIncludedCents: 1000, creditsRemainingCents: 640 })).toEqual({
      plan: "overblast",
      creditsIncludedCents: 1000,
      creditsRemainingCents: 640,
      trialEndsAt: null,
      // The two verdicts (2026-09-24) are null from a worker that sent neither: "not told", never "no".
      paid: null,
      holdsPlan: null,
    });
    expect(readEntitlement({ plan: "cloud" })).toMatchObject({
      creditsIncludedCents: null,
      creditsRemainingCents: null,
    });
    expect(readEntitlement({})).toMatchObject({ plan: "none" });
  });

  it("reads the minted token and the bases that came with it", () => {
    const device = readDeviceToken({
      token: "sk-obd-a.b",
      proxyUrl: `${WORKER}/openrouter-proxy/${CID}/v1`,
      models: [OPUS, 7],
      defaultModel: OPUS,
    });
    expect(device).toEqual({
      token: "sk-obd-a.b",
      proxyUrl: `${WORKER}/openrouter-proxy/${CID}/v1`,
      models: [OPUS],
      defaultModel: OPUS,
    });
    // The token appears once and never again, so an answer without one is an error and not a retry.
    expect(() => readDeviceToken({ proxyUrl: "x" })).toThrow(OverblastApiError);
    expect(readCheckoutUrl({ url: "https://checkout" })).toBe("https://checkout");
    expect(() => readCheckoutUrl({})).toThrow(OverblastApiError);
  });

  it("draws money in the currency the worker named, and nothing at all without one", () => {
    expect(money(2000, "usd", "en-US")).toBe("$20.00");
    expect(money(2499, "eur", "en-IE")).toBe("€24.99");
    expect(money(null, "usd")).toBeNull();
    expect(money(2000, null)).toBeNull();
  });
});

// ── The store ─────────────────────────────────────────────────────────────────────────────────────

describe("the list the modal is given", () => {
  it("reads the proxy's published price list, in any of the three envelopes", () => {
    const row = wireRow(OPUS, 15, 75);
    for (const body of [{ models: [row] }, { data: [row] }, [row]]) {
      expect(normalizeRows(body)).toEqual([{ id: OPUS, name: OPUS, cost: { input: 15, output: 75 } }]);
    }
  });

  it("multiplies OpenRouter's per-token strings up to per-million", () => {
    const [row] = normalizeRows({ data: [{ id: "a/b", pricing: { prompt: "0.000003", completion: "0.000015" } }] });
    expect(row!.cost).toEqual({ input: 3, output: 15 });
  });

  it("fetches it from the worker, with no credential on the request", async () => {
    const fetched = fetchAnswering({ models: [wireRow(OPUS, 15, 75), wireRow("openai/gpt-6", 2, 8)] });
    vi.stubGlobal("fetch", fetched);
    await loadCloudModels(WORKER);
    expect(fetched).toHaveBeenCalledWith(`${WORKER}/openrouter-proxy/models`, {
      headers: { accept: "application/json" },
    });
    expect(activateAllModels.value.map((m) => m.id)).toEqual([OPUS, "openai/gpt-6"]);
    expect(activateListIsFloor.value).toBe(false);
    expect(activateAllModels.value[0]!.price).toEqual({ input: "$15", output: "$75" });
  });

  it("falls to the menu the brain always serves when the list will not answer", async () => {
    vi.stubGlobal("fetch", fetchAnswering({}, false));
    await loadCloudModels(WORKER);
    expect(activateAllModels.value.map((m) => m.id)).toEqual(CLOUD_CREDIT_MODELS.map((m) => m.id));
    expect(activateListIsFloor.value).toBe(true);
  });

  it("falls to the same menu on a build with no worker origin, and makes no request", async () => {
    const fetched = fetchAnswering({ models: [] });
    vi.stubGlobal("fetch", fetched);
    await loadCloudModels("");
    expect(fetched).not.toHaveBeenCalled();
    expect(activateListIsFloor.value).toBe(true);
  });

  it("preselects the recommended row and starts on sign-in", async () => {
    vi.stubGlobal("fetch", fetchAnswering({ models: [wireRow("openai/gpt-6", 2, 8), wireRow(OPUS, 15, 75)] }));
    await loadCloudModels(WORKER);
    expect(activateFacts.value.model).toBe(OPUS);
    expect(activateChosen.value?.recommended).toBe(true);
    expect(activateStep.value).toBe("signin");
  });

  it("filters the rows the modal draws and leaves the whole list alone", async () => {
    vi.stubGlobal("fetch", fetchAnswering({ models: [wireRow(OPUS, 15, 75), wireRow("openai/gpt-6", 2, 8)] }));
    await loadCloudModels(WORKER);
    setActivateFilter("gpt");
    expect(activateShownModels.value.map((m) => m.id)).toEqual(["openai/gpt-6"]);
    expect(activateAllModels.value).toHaveLength(2);
  });

  it("derives the brain's own base from the worker origin rather than asking for it", () => {
    expect(brainBaseUrl()).toBe(`${WORKER}/ai/v1`);
    expect(brainBaseUrl("")).toBe("");
    expect(activateHasConsole.value).toBe(true);
  });

  it("remembers the model that was chosen, and only that", async () => {
    vi.stubGlobal("fetch", fetchAnswering({ models: [wireRow(OPUS, 15, 75), wireRow("openai/gpt-6", 2, 8)] }));
    await loadCloudModels(WORKER);
    chooseModel("openai/gpt-6");
    expect(JSON.parse(store.get("00.infinite.activateBrain")!)).toEqual({ model: "openai/gpt-6" });
    resetActivateBrain();
    openActivateBrain();
    expect(activateFacts.value.model).toBe("openai/gpt-6");
  });
});

describe("the facts the modal stands on", () => {
  it("asks a browser with no session to sign in, and asks the worker nothing at all", async () => {
    vi.stubGlobal("fetch", server(worker()));
    await refreshFacts();
    expect(activateFacts.value).toMatchObject({ signedIn: false, workspaceId: null, hasCredits: false });
    expect(seen).toEqual([]);
  });

  it("trades the session for the JWT once, and carries each on the call the contract gives it", async () => {
    alreadySignedIn();
    vi.stubGlobal("fetch", server(worker()));
    await refreshFacts();
    await refreshFacts();
    expect(seen.map((c) => c.key)).toEqual([
      "POST /auth/access-token",
      "GET /api/account/workspaces",
      `GET /api/computers/${CID}/ai-credits`,
      `GET /api/computers/${CID}/compute-usage`,
      // The channels are read last and are the only optional one (2026-09-18) — and they are on the
      // OTHER wall, so the session buys a second token on the way there.
      "POST /v1/session-token",
      "GET /v1/addons/allowance",
      // The second read re-uses both cached tokens: an hour-long token is not re-minted every open.
      "GET /api/account/workspaces",
      `GET /api/computers/${CID}/ai-credits`,
      `GET /api/computers/${CID}/compute-usage`,
      "GET /v1/addons/allowance",
    ]);
    // THE THREE CREDENTIALS, each on the calls that verify it: the `obs_` session buys both tokens,
    // `/api/*` carries the internal one, `/v1` carries the session one. A test that only pinned the
    // sequence would have passed all through the round where the last line was wrong.
    const auth = (key: string): (string | null)[] => seen.filter((c) => c.key === key).map((c) => c.auth);
    expect(auth("POST /auth/access-token")).toEqual([`Bearer ${SESSION}`]);
    expect(auth("POST /v1/session-token")).toEqual([`Bearer ${SESSION}`]);
    expect(auth("GET /api/account/workspaces")).toEqual([`Bearer ${JWT}`, `Bearer ${JWT}`]);
    expect(auth("GET /v1/addons/allowance")).toEqual([`Bearer ${SESSION_JWT}`, `Bearer ${SESSION_JWT}`]);
  });

  it("takes one workspace as THE workspace and reads its wallet", async () => {
    alreadySignedIn();
    vi.stubGlobal("fetch", server(worker()));
    chooseModel(OPUS);
    await refreshFacts();
    expect(activateFacts.value).toMatchObject({ signedIn: true, workspaceId: CID, hasCredits: true });
    expect(activateStep.value).toBe("connect");
    expect(activateBalance.value).toBe("$12.50");
    expect(activatePacks.value).toEqual([
      { pack: "small", price: "$20.00" },
      { pack: "medium", price: "$50.00" },
    ]);
    expect(activatePlan.value).toMatchObject({ plan: "overblast", creditsRemainingCents: 640 });
  });

  /**
   * THE WALLET AFTER AN ANSWER: a turn on the workspace's credits spends money,
   * so the figure under the brain is re-read, at most once every ten seconds, because a person
   * firing off four quick messages must not cost the worker four reads of the same number.
   */
  it("re-reads the credits after an answer, at most once every ten seconds", async () => {
    alreadySignedIn();
    const spent = {
      computerId: CID,
      aiCreditsBalanceCents: { workspace: 100, account: 1000, total: 1100 },
      aiCreditPacks: [],
      currency: "usd",
    };
    vi.stubGlobal("fetch", server(worker()));
    await refreshFacts();
    expect(activateBalance.value).toBe("$12.50");

    // The answer arrives against a worker whose wallet has gone down: the read is the point.
    vi.stubGlobal("fetch", server(worker({ [`GET /api/computers/${CID}/ai-credits`]: spent })));
    seen = [];
    noteOverblastAnswer(1_000_000);
    await vi.waitFor(() => expect(activateBalance.value).toBe("$11.00"));

    // Three more answers inside the window read nothing at all.
    seen = [];
    noteOverblastAnswer(1_001_000);
    noteOverblastAnswer(1_005_000);
    noteOverblastAnswer(1_009_999);
    expect(seen).toEqual([]);

    // And the first one past it reads again.
    noteOverblastAnswer(1_010_000);
    await vi.waitFor(() => expect(seen.some((c) => c.key.endsWith("/ai-credits"))).toBe(true));
  });

  it("keeps the last number and says nothing when that read cannot be made", async () => {
    alreadySignedIn();
    vi.stubGlobal("fetch", server(worker()));
    await refreshFacts();
    expect(activateBalance.value).toBe("$12.50");

    vi.stubGlobal("fetch", server(worker({ [`GET /api/computers/${CID}/ai-credits`]: [503, { error: "no binding" }] })));
    noteOverblastAnswer(2_000_000);
    await vi.waitFor(() => expect(seen.some((c) => c.key.endsWith("/ai-credits"))).toBe(true));
    // Nobody asked for this read, so nobody is told it failed, and the figure that was true a
    // minute ago is still the best one there is.
    expect(activateBalance.value).toBe("$12.50");
    expect(activateError.value).toBeNull();
  });

  it("reads nothing at all for an answer from a browser with no workspace", async () => {
    seen = [];
    noteOverblastAnswer(3_000_000);
    expect(seen).toEqual([]);
  });

  /**
   * AND THE ONE PLACE THAT CALLS IT: the thread's own event bus. `model_completed` is the contract's
   * "that turn is over, and this peer answered it", which is exactly when the credits are one answer
   * old, and a turn on any other brain must not send anybody to the worker.
   */
  it("is what an Overblast answer in the thread asks for, and no other brain's answer", async () => {
    const { apply, resetConversation } = await import("../src/state/conversation.js");
    resetConversation();
    alreadySignedIn();
    vi.stubGlobal("fetch", server(worker()));
    await refreshFacts();
    seen = [];

    apply({ type: "model_completed", providerId: "local" });
    apply({ type: "model_completed", providerId: "sponsored" });
    expect(seen).toEqual([]);

    apply({ type: "model_completed", providerId: "overblast" });
    await vi.waitFor(() => expect(seen.some((c) => c.key.endsWith("/ai-credits"))).toBe(true));
  });

  it("asks which one when the account reaches several, and reads the wallet of the one chosen", async () => {
    alreadySignedIn();
    const two = {
      workspaces: [
        { id: "ws-a", name: "Mine", role: "owner", status: "active" },
        { id: "ws-b", name: "Theirs", role: "member", status: "active" },
      ],
    };
    vi.stubGlobal("fetch", server(worker({ "GET /api/account/workspaces": two })));
    chooseModel(OPUS);
    await refreshFacts();
    expect(activateWorkspaces.value.map((w) => w.name)).toEqual(["Mine", "Theirs"]);
    expect(activateFacts.value.workspaceId).toBeNull();
    expect(activateStep.value).toBe("workspace");
    await chooseActivateWorkspace(CID);
    expect(activateFacts.value).toMatchObject({ workspaceId: CID, hasCredits: true });
  });

  it("asks for a workspace when the account reaches none, and makes the one it is given", async () => {
    alreadySignedIn();
    vi.stubGlobal("fetch", server(worker({ "GET /api/account/workspaces": { workspaces: [] } })));
    chooseModel(OPUS);
    await refreshFacts();
    expect(activateStep.value).toBe("workspace");
    expect(await createActivateWorkspace("Everything")).toBe(true);
    expect(seen.find((c) => c.key === "POST /api/computers")?.body).toEqual({ name: "Everything" });
    expect(activateFacts.value.workspaceId).toBe(CID);
  });

  it("names the workspace itself when the person typed nothing", async () => {
    alreadySignedIn();
    vi.stubGlobal("fetch", server(worker({ "GET /api/account/workspaces": { workspaces: [] } })));
    await refreshFacts();
    await createActivateWorkspace("   ");
    expect(seen.find((c) => c.key === "POST /api/computers")?.body).toEqual({ name: "My agents" });
  });

  it("asks for credits when both pools and the plan's allowance are empty", async () => {
    alreadySignedIn();
    vi.stubGlobal(
      "fetch",
      server(
        worker({
          [`GET /api/computers/${CID}/ai-credits`]: {
            aiCreditsBalanceCents: { workspace: 0, account: 0, total: 0 },
            aiCreditPacks: [{ pack: "small", priceCents: 2000, currency: "usd" }],
            currency: "usd",
          },
          [`GET /api/computers/${CID}/compute-usage`]: { plan: "none" },
        }),
      ),
    );
    chooseModel(OPUS);
    await refreshFacts();
    expect(activateFacts.value.hasCredits).toBe(false);
    expect(activateStep.value).toBe("credits");
  });

  it("buys a pack against the workspace, returning to this app's own page", async () => {
    alreadySignedIn();
    vi.stubGlobal("location", { origin: ORIGIN, href: `${ORIGIN}/app` });
    vi.stubGlobal("fetch", server(worker()));
    await refreshFacts();
    expect(await buyCredits("small")).toBe("https://checkout.stripe.com/c/pay/cs_test");
    expect(seen.find((c) => c.key === `POST /api/computers/${CID}/ai-credits-checkout`)?.body).toEqual({
      pack: "small",
      returnUrl: `${REDIRECT}?credits=1`,
    });
  });

  it("keeps a refusal from the worker and says what it said", async () => {
    alreadySignedIn();
    vi.stubGlobal(
      "fetch",
      server(worker({ "GET /api/account/workspaces": [503, { error: "D1 is not bound", variable: "DB" }] })),
    );
    await refreshFacts();
    expect(activateError.value).toBe("D1 is not bound");
    // The fact below the refusal is untouched: nothing was learned about a workspace, so nothing is
    // claimed about one.
    expect(activateFacts.value).toMatchObject({ signedIn: true, workspaceId: null });
  });
});

// ── The way back ──────────────────────────────────────────────────────────────────────────────────

describe("the tab that comes back from the console", () => {
  it("checks the state, redeems the code and seals the session, then reads the facts", async () => {
    pendingSignIn();
    vi.stubGlobal("fetch", server(worker()));
    chooseModel(OPUS);
    await resumeOverblastConnect(`${REDIRECT}?code=c1&state=st-1`);
    const redeem = seen.find((c) => c.key === "POST /v1/app-connect/token");
    expect(redeem?.body).toEqual({
      clientId: "00-mini",
      code: "c1",
      codeVerifier: "v".repeat(43),
      redirectUri: REDIRECT,
    });
    expect(redeem?.auth).toBeNull();
    expect(fake.sealed.get(OVERBLAST_SESSION_SECRET)).toBe(SESSION);
    expect(overblastSignedIn.value).toBe(true);
    expect(activateOpen.value).toBe(true);
    expect(activateStep.value).toBe("connect");
  });

  it("spends the verifier once, whatever happens next", async () => {
    pendingSignIn();
    vi.stubGlobal("fetch", server(worker()));
    await redeemConnectCode("c1", "st-1");
    expect(store.get(CONNECT_PENDING_KEY)).toBeUndefined();
    expect(await redeemConnectCode("c1", "st-1")).toBe(false);
  });

  it("refuses a code whose state this browser never issued", async () => {
    pendingSignIn("st-1");
    vi.stubGlobal("fetch", server(worker()));
    expect(await redeemConnectCode("c1", "st-elsewhere")).toBe(false);
    expect(seen).toEqual([]);
    expect(activateError.value).toContain("did not start in this browser");
    // And the pending sign-in survives a mismatched answer: the real one may still be on its way.
    expect(store.get(CONNECT_PENDING_KEY)).toBeDefined();
  });

  it("holds a session it cannot seal yet, and seals it when the vault opens", async () => {
    pendingSignIn();
    fake.vault.unlocked = false;
    vi.stubGlobal("fetch", server(worker()));
    await redeemConnectCode("c1", "st-1");
    expect(overblastSignedIn.value).toBe(true);
    expect(fake.sealed.has(OVERBLAST_SESSION_SECRET)).toBe(false);
    fake.vault.unlocked = true;
    await sealHeldSession();
    expect(fake.sealed.get(OVERBLAST_SESSION_SECRET)).toBe(SESSION);
  });

  it("re-reads the balance when the checkout sends the tab back, and redeems nothing", async () => {
    alreadySignedIn();
    vi.stubGlobal("fetch", server(worker()));
    await resumeOverblastConnect(`${REDIRECT}?credits=1`);
    expect(seen.some((c) => c.key === "POST /v1/app-connect/token")).toBe(false);
    expect(seen.some((c) => c.key === `GET /api/computers/${CID}/ai-credits`)).toBe(true);
    expect(activateOpen.value).toBe(true);
  });

  it("says what the console refused with, and opens nothing else", async () => {
    vi.stubGlobal("fetch", server(worker()));
    await resumeOverblastConnect(`${REDIRECT}?error=access_denied&error_description=You+said+no`);
    expect(activateError.value).toBe("You said no");
    expect(seen.some((c) => c.key === "POST /v1/app-connect/token")).toBe(false);
  });

  it("does nothing at all on a URL that is not a return", async () => {
    vi.stubGlobal("fetch", server(worker()));
    await resumeOverblastConnect(`${ORIGIN}/app`);
    expect(activateOpen.value).toBe(false);
    expect(seen).toEqual([]);
  });
});

// ── The finish ────────────────────────────────────────────────────────────────────────────────────

describe("the finish", () => {
  beforeEach(async () => {
    alreadySignedIn();
    vi.stubGlobal("fetch", server(worker()));
    await loadCloudModels(WORKER);
    openActivateBrain();
    await refreshFacts();
  });

  it("mints this browser its own token, seals it and makes the brain answer", async () => {
    expect(await finishActivation()).toBe(true);
    const mint = seen.find((c) => c.key === `POST /api/computers/${CID}/cloud-brain/devices`);
    expect(mint?.auth).toBe(`Bearer ${JWT}`);
    expect(String(mint?.body?.label)).toContain("00 Mini");
    expect(fake.sealed.get("overblast.deviceToken")).toBe("sk-obd-abcdefgh.0123456789");
    expect(settings.value.overblast).toEqual({ baseUrl: `${WORKER}/ai/v1`, model: OPUS });
    expect(selectedBrain.value).toBe("overblast");
    expect(activateOpen.value).toBe(false);
  });

  it("finishes on whichever model was chosen, not on the recommended one", async () => {
    chooseModel("openai/gpt-6");
    await finishActivation();
    expect(settings.value.overblast?.model).toBe("openai/gpt-6");
  });

  it("keeps a refusal and shows it rather than throwing it at a button", async () => {
    fake.vault.unlocked = false;
    expect(await finishActivation()).toBe(false);
    expect(activateOpen.value).toBe(true);
    expect(activateError.value).toContain("Unlock your vault");
  });

  it("says which limit was hit when the workspace has no device left to mint", async () => {
    vi.stubGlobal(
      "fetch",
      server(
        worker({
          [`POST /api/computers/${CID}/cloud-brain/devices`]: [
            409,
            { error: "too many devices", code: "device_limit_reached", limit: 20 },
          ],
        }),
      ),
    );
    expect(await finishActivation()).toBe(false);
    expect(activateError.value).toBe("too many devices");
    expect(fake.sealed.has("overblast.deviceToken")).toBe(false);
  });

  it("still takes a token from somewhere else, pasted", async () => {
    setActivatePasting(true);
    setActivateToken("sk-obd-elsewhere.0123456789");
    expect(await finishWithPastedToken()).toBe(true);
    expect(fake.sealed.get("overblast.deviceToken")).toBe("sk-obd-elsewhere.0123456789");
    expect(seen.some((c) => c.key === `POST /api/computers/${CID}/cloud-brain/devices`)).toBe(false);
  });

  it("refuses a pasted secret that is not a device token", async () => {
    setActivatePasting(true);
    setActivateToken("sk-ant-not-this-one");
    expect(await finishWithPastedToken()).toBe(false);
    expect(fake.sealed.has("overblast.deviceToken")).toBe(false);
  });

  it("forgets the chosen model once the brain is on", async () => {
    chooseModel(OPUS);
    await finishActivation();
    closeActivateBrain();
    expect(store.get("00.infinite.activateBrain")).toBeUndefined();
  });
});

describe("signing this browser out", () => {
  it("revokes the session at the worker and unseals it here", async () => {
    alreadySignedIn();
    fake.sealed.set("overblast.deviceToken", "sk-obd-abcdefgh.0123456789");
    vi.stubGlobal("fetch", server(worker()));
    await refreshFacts();
    await signOutOverblast();
    const out = seen.find((c) => c.key === "POST /auth/app-logout");
    expect(out?.auth).toBe(`Bearer ${SESSION}`);
    expect(fake.sealed.has(OVERBLAST_SESSION_SECRET)).toBe(false);
    expect(overblastSignedIn.value).toBe(false);
    // The brain keeps its own token: a device is revoked per device, from the console.
    expect(fake.sealed.get("overblast.deviceToken")).toBe("sk-obd-abcdefgh.0123456789");
  });

  it("forgets the session even when the worker will not answer", async () => {
    alreadySignedIn();
    vi.stubGlobal("fetch", server({ "POST /auth/app-logout": [500, { error: "nope" }] }));
    await signOutOverblast();
    expect(overblastSignedIn.value).toBe(false);
    expect(fake.sealed.has(OVERBLAST_SESSION_SECRET)).toBe(false);
  });

  it("asks the worker nothing when there was no session to end", async () => {
    vi.stubGlobal("fetch", server(worker()));
    await signOutOverblast();
    expect(seen).toEqual([]);
  });
});

describe("an answer the browser was never allowed to ask for", () => {
  it("says the brain is on and that this build's proxy does not answer browsers yet", () => {
    const line = runErrorLine("TypeError: Failed to fetch", "overblast");
    expect(line).toContain("does not answer browsers yet");
    expect(runErrorLine("Load failed", "overblast")).toBe(line);
    expect(runErrorLine("NetworkError when attempting to fetch resource.", "overblast")).toBe(line);
  });

  it("passes every other failure through, and never rewrites another brain's", () => {
    expect(runErrorLine("Failed to fetch", "local")).toBe("Failed to fetch");
    expect(runErrorLine("402 insufficient_credits", "overblast")).toBe("402 insufficient_credits");
  });
});

// ── The two components ────────────────────────────────────────────────────────────────────────────

async function render(component: unknown): Promise<string> {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  return await renderToString(createSSRApp(component as any));
}

describe("the modal on screen", () => {
  it("draws nothing at all while it is closed", async () => {
    expect(await render(ActivateBrainModal)).toBe("<!---->");
  });

  it("opens on the model list, with the recommended row marked and priced", async () => {
    vi.stubGlobal("fetch", server(worker()));
    await loadCloudModels(WORKER);
    openActivateBrain();
    const html = await render(ActivateBrainModal);
    expect(html).toContain("Activate an Overblast brain");
    expect(html).toContain("Choose the model your workspace credits will run.");
    expect(html).toContain("Recommended");
    expect(html).toContain("$15 in / $75 out per million tokens");
    expect(html).toContain(">Continue<");
  });

  it("offers the sign-in as a button of its own rather than a link to a console page", async () => {
    vi.stubGlobal("fetch", server(worker()));
    await loadCloudModels(WORKER);
    // A model is remembered, so this opens on the step it is actually on rather than on the list.
    chooseModel(OPUS);
    openActivateBrain();
    await refreshFacts();
    expect(activateStep.value).toBe("signin");
    const html = await render(ActivateBrainModal);
    expect(html).toContain("Sign in to Overblast");
    expect(html).toContain("Continue with Overblast");
    // The console is reached by a call this app makes, so there is no link out to press any more.
    expect(html).not.toContain("<a ");
  });

  it("asks for a workspace once there is a session and no workspace", async () => {
    pendingSignIn();
    vi.stubGlobal("fetch", server(worker({ "GET /api/account/workspaces": { workspaces: [] } })));
    await loadCloudModels(WORKER);
    chooseModel(OPUS);
    await resumeOverblastConnect(`${REDIRECT}?code=c1&state=st-1`);
    const html = await render(ActivateBrainModal);
    expect(html).toContain("Credits belong to a workspace. Make one to hold them.");
    expect(html).toContain("Signed in as sam@example.com.");
    expect(html).toContain('placeholder="Workspace name"');
  });

  it("lists the workspaces to choose between when there are several", async () => {
    alreadySignedIn();
    vi.stubGlobal(
      "fetch",
      server(
        worker({
          "GET /api/account/workspaces": {
            workspaces: [
              { id: "ws-a", name: "Mine", role: "owner" },
              { id: "ws-b", name: "Theirs", role: "member" },
            ],
          },
        }),
      ),
    );
    await loadCloudModels(WORKER);
    chooseModel(OPUS);
    openActivateBrain();
    await refreshFacts();
    const html = await render(ActivateBrainModal);
    expect(html).toContain("Which workspace should pay for this browser");
    expect(html).toContain("Mine");
    expect(html).toContain("Theirs");
  });

  it("prices the packs from the worker and names no pack of its own", async () => {
    alreadySignedIn();
    vi.stubGlobal(
      "fetch",
      server(
        worker({
          [`GET /api/computers/${CID}/ai-credits`]: {
            aiCreditsBalanceCents: { workspace: 0, account: 0, total: 0 },
            aiCreditPacks: [{ pack: "small", priceCents: 2000, currency: "usd" }],
            currency: "usd",
          },
          [`GET /api/computers/${CID}/compute-usage`]: { plan: "none" },
        }),
      ),
    );
    await loadCloudModels(WORKER);
    chooseModel(OPUS);
    openActivateBrain();
    await refreshFacts();
    const html = await render(ActivateBrainModal);
    expect(html).toContain("Add AI credits to that workspace.");
    expect(html).toContain("Buy the small pack for $20.00");
  });

  it("offers the mint on the last step, with the paste behind a link", async () => {
    alreadySignedIn();
    vi.stubGlobal("fetch", server(worker()));
    await loadCloudModels(WORKER);
    chooseModel(OPUS);
    openActivateBrain();
    await refreshFacts();
    expect(activateStep.value).toBe("connect");
    const html = await render(ActivateBrainModal);
    expect(html).toContain("It is minted now and sealed in your vault.");
    expect(html).toContain("Paste a token instead");
    expect(html).toContain("will answer your next message");
    expect(html).toContain(">Connect this browser<");
    expect(html).not.toContain('placeholder="sk-obd-…"');
  });

  it("shows the paste box once it is asked for", async () => {
    alreadySignedIn();
    vi.stubGlobal("fetch", server(worker()));
    await loadCloudModels(WORKER);
    chooseModel(OPUS);
    openActivateBrain();
    await refreshFacts();
    setActivatePasting(true);
    const html = await render(ActivateBrainModal);
    expect(html).toContain('placeholder="sk-obd-…"');
    expect(html).toContain("Mint a token for this browser instead");
  });
});

// ── The vault, made or opened where the flow needs it ────────────────────────────────────────────
//
// THE PASSWORD ROAD, NOT THE PASSKEY: WebAuthn cannot be performed in node, so the fake agent's
// `passkeyPossible()` answers false and the form these render is the one every browser can use.

describe("the vault, on the last step", () => {
  /** A browser standing on step 5 with its vault shut. `kind: null` has never made one at all. */
  async function atTheLastStep(kind: "password" | null): Promise<void> {
    fake.kind = kind;
    fake.vault.unlocked = false;
    await refreshVault();
    pendingSignIn();
    vi.stubGlobal("fetch", server(worker()));
    await loadCloudModels(WORKER);
    chooseModel(OPUS);
    await resumeOverblastConnect(`${REDIRECT}?code=c1&state=st-1`);
    expect(activateStep.value).toBe("connect");
  }

  it("offers to MAKE one when there is none, instead of a sentence about not having one", async () => {
    await atTheLastStep(null);
    const html = await render(ActivateBrainModal);
    expect(html).toContain("Create your vault");
    expect(html).toContain("The token is only ever stored sealed, so this browser needs a vault to hold it.");
    // The confirmation field and the create button: this is the gate's create form, inline.
    expect(html).toContain('placeholder="Again"');
    expect(html).toContain(">Create the vault<");
    // And never the old dead end, which asked a browser with no vault to unlock one.
    expect(html).not.toContain("Unlock your vault first");
  });

  it("carries straight on into the mint once the vault is made, keeping what the flow learned", async () => {
    await atTheLastStep(null);
    expect(await createVaultWith("password", VAULT_PASSWORD)).toBe(true);
    // NOTHING THE FIRST FOUR STEPS ESTABLISHED IS DISTURBED by making a vault in the middle of them.
    expect(activateFacts.value.model).toBe(OPUS);
    expect(activateFacts.value.signedIn).toBe(true);
    expect(activateFacts.value.workspaceId).toBe(CID);
    expect(activateFacts.value.hasCredits).toBe(true);

    expect(await continueAfterVault()).toBe(true);
    expect(fake.sealed.get("overblast.deviceToken")).toBe("sk-obd-abcdefgh.0123456789");
    // The session that was held in memory is sealed by the same finish, now that there is a vault.
    expect(fake.sealed.get(OVERBLAST_SESSION_SECRET)).toBe(SESSION);
    expect(settings.value.overblast).toEqual({ baseUrl: `${WORKER}/ai/v1`, model: OPUS });
    expect(selectedBrain.value).toBe("overblast");
    expect(activateOpen.value).toBe(false);
  });

  it("offers to OPEN one when it exists and is shut", async () => {
    await atTheLastStep("password");
    const html = await render(ActivateBrainModal);
    expect(html).toContain("Unlock your vault first: the token is only ever stored sealed.");
    expect(html).toContain(">Unlock<");
    // An unlock asks for one password, never a second one, and never offers to make a second vault.
    expect(html).not.toContain('placeholder="Again"');
    expect(html).not.toContain("Create your vault");
  });

  it("mints the moment it opens, without a second press", async () => {
    await atTheLastStep("password");
    expect(await unlock(VAULT_PASSWORD)).toBe(true);
    expect(await continueAfterVault()).toBe(true);
    expect(fake.sealed.get("overblast.deviceToken")).toBe("sk-obd-abcdefgh.0123456789");
    expect(activateOpen.value).toBe(false);
  });

  it("keeps the person on the last step when the password is wrong, and says which it was", async () => {
    await atTheLastStep("password");
    expect(await unlock("nope")).toBe(false);
    expect(vaultError.value).toBe(wrongPasswordLine(1));
    // Still standing on the same step, with the modal open and nothing sealed.
    expect(activateStep.value).toBe("connect");
    expect(activateOpen.value).toBe(true);
    expect(fake.sealed.has("overblast.deviceToken")).toBe(false);
    const html = await render(ActivateBrainModal);
    expect(html).toContain("That did not open it.");
    expect(html).toContain(">Unlock<");
  });

  it("waits for a pasted token rather than minting one behind the paste box", async () => {
    await atTheLastStep("password");
    setActivatePasting(true);
    expect(await unlock(VAULT_PASSWORD)).toBe(true);
    // The paste box is empty, so the vault opening is not an answer to it: nothing is minted.
    expect(await continueAfterVault()).toBe(false);
    expect(seen.some((c) => c.key === `POST /api/computers/${CID}/cloud-brain/devices`)).toBe(false);
    setActivateToken("sk-obd-elsewhere.0123456789");
    expect(await continueAfterVault()).toBe(true);
    expect(fake.sealed.get("overblast.deviceToken")).toBe("sk-obd-elsewhere.0123456789");
  });

  it("is the gate's own form in all three places, and not a fourth copy of it", () => {
    const modal = readFileSync(new URL("../src/components/ActivateBrainModal.vue", import.meta.url), "utf8");
    const cards = readFileSync(new URL("../src/components/BrainCards.vue", import.meta.url), "utf8");
    const gate = readFileSync(new URL("../src/components/VaultGate.vue", import.meta.url), "utf8");
    const panel = readFileSync(new URL("../src/components/VaultPanel.vue", import.meta.url), "utf8");
    expect(modal).toContain('import VaultInline from "./VaultInline.vue";');
    expect(modal).toContain('<VaultInline @done="continueAfterVault()" />');
    expect(cards).toContain('<VaultInline @done="savePastedToken()" />');
    expect(gate).toContain("<VaultInline />");
    expect(panel).toContain("<VaultInline");
    // The two calls that make and open a vault are made in ONE component, so a screen cannot grow
    // its own rules about the password floor or its own words for a refusal.
    for (const source of [modal, cards, gate, panel]) {
      expect(source).not.toContain("createVaultWith(");
      expect(source).not.toContain("unlock(");
    }
  });
});

describe("the banner that opens it", () => {
  const banner = readFileSync(new URL("../src/components/BrainBanner.vue", import.meta.url), "utf8");
  const app = readFileSync(new URL("../src/App.vue", import.meta.url), "utf8");

  it("opens the modal instead of jumping to Connections", () => {
    expect(banner).toContain('import { openActivateBrain } from "../state/activate-brain.js";');
    expect(banner).toContain('@click="openActivateBrain()"');
    expect(banner).not.toContain("emit('connections')");
  });

  it("is mounted from App.vue beside the other modals, and picks the return up there", () => {
    expect(app).toContain('import ActivateBrainModal from "./components/ActivateBrainModal.vue";');
    expect(app).toContain("<ActivateBrainModal />");
    expect(app).toContain("<BrainBanner />");
    expect(app).toContain("void resumeOverblastConnect();");
  });

  it("still draws its own line, and the button that now opens the modal", async () => {
    fake.handles = [{ id: "local", peer: "local", provider: {}, readiness: { ready: true } }];
    fake.settingsValue = { selected: "local" };
    const { refreshBrains } = await import("../src/state/connections.js");
    const { resetBrainBanner } = await import("../src/state/brain-banner.js");
    resetBrainBanner();
    await refreshBrains();
    const html = await render(BrainBanner);
    expect(html).toContain("A stronger brain unlocks tools, memory and longer work. Choose one.");
    expect(html).toContain(">Choose a brain<");
  });

  it("spells no console URL of its own, in either component", () => {
    const modal = readFileSync(new URL("../src/components/ActivateBrainModal.vue", import.meta.url), "utf8");
    expect(banner).not.toContain("https://");
    expect(modal).not.toContain("https://");
  });
});

// ── The channels, and the card that shows them ────────────────────────────────────────────────────

describe("the channels that workspace may use", () => {
  it("reads the allowance for the workspace it just read the wallet for", async () => {
    alreadySignedIn();
    vi.stubGlobal("fetch", server(worker()));
    await refreshFacts();
    const read = seen.find((c) => c.key === "GET /v1/addons/allowance");
    // The SESSION token, not the internal one: this is a `/v1` path and `/v1` cannot verify the other.
    expect(read?.auth).toBe(`Bearer ${SESSION_JWT}`);
    expect(read?.url).toContain(`computerId=${CID}`);
    expect(activateComms.value).toEqual({ social: true, phone: false });
  });

  it("shows no channels rather than wrong ones when the SESSION MINT is refused, and signs in anyway", async () => {
    alreadySignedIn();
    // A worker with no `/v1/session-token` route at all — an older build, or one whose
    // `FUNCTIONS_SECRET` is unset. The mint is inside the same `.catch` as the read it is for,
    // because a browser that cannot mint the second token has learnt nothing about the channels
    // either and must not lose its sign-in over it.
    vi.stubGlobal("fetch", server(worker({ "POST /v1/session-token": [503, { error: "no secret" }] })));
    await refreshFacts();
    expect(activateComms.value).toBeNull();
    expect(activateError.value).toBeNull();
    expect(activateFacts.value).toMatchObject({ signedIn: true, workspaceId: CID, hasCredits: true });
    // And the wallet, which is on the other wall, was read perfectly well.
    expect(activateBalance.value).toBe("$12.50");
  });

  it("shows no channels rather than wrong ones when the read is refused, and signs in anyway", async () => {
    alreadySignedIn();
    vi.stubGlobal("fetch", server(worker({ "GET /v1/addons/allowance": [403, { error: "not yours" }] })));
    await refreshFacts();
    expect(activateComms.value).toBeNull();
    // The refusal is swallowed whole: the sequence is not about channels and must not stop for them.
    expect(activateError.value).toBeNull();
    expect(activateFacts.value).toMatchObject({ signedIn: true, workspaceId: CID, hasCredits: true });
  });

  it("forgets one workspace's channels the moment another is chosen", async () => {
    alreadySignedIn();
    vi.stubGlobal(
      "fetch",
      server(
        worker({
          "GET /api/account/workspaces": {
            workspaces: [
              { id: CID, name: "My agents", role: "owner", status: "active" },
              { id: "ws-b", name: "Other", role: "owner", status: "active" },
            ],
          },
        }),
      ),
    );
    await refreshFacts();
    // Two workspaces means none is chosen for the person, so nothing has been read about either.
    expect(activateComms.value).toBeNull();
    await chooseActivateWorkspace(CID);
    expect(activateComms.value).toEqual({ social: true, phone: false });
    // `ws-b` has no routes at all in this table, so its reads refuse: the chips go rather than lie.
    await chooseActivateWorkspace("ws-b");
    expect(activateComms.value).toBeNull();
  });
});

describe("disconnecting this browser from the workspace", () => {
  it("revokes the session, unseals the token and gives the brain's settings row back", async () => {
    alreadySignedIn();
    vi.stubGlobal("fetch", server(worker()));
    await loadCloudModels(WORKER);
    openActivateBrain();
    await refreshFacts();
    expect(await finishActivation()).toBe(true);
    expect(selectedBrain.value).toBe("overblast");

    await disconnectOverblast();
    expect(seen.some((c) => c.key === "POST /auth/app-logout")).toBe(true);
    expect(overblastSignedIn.value).toBe(false);
    expect(fake.sealed.has("overblast.deviceToken")).toBe(false);
    expect(fake.sealed.has(OVERBLAST_SESSION_SECRET)).toBe(false);
    expect(settings.value.overblast).toBeUndefined();
    // A brain with no token must not stay the chosen one: the router falls back to whoever can answer.
    expect(selectedBrain.value).toBe("auto");
    expect(activateWorkspaceName.value).toBeNull();
    expect(activateComms.value).toBeNull();
    expect(activatePlan.value).toBeNull();
  });

  it("keeps the model it remembered, because a preference is not a credential", async () => {
    alreadySignedIn();
    vi.stubGlobal("fetch", server(worker()));
    await loadCloudModels(WORKER);
    chooseModel("openai/gpt-6");
    openActivateBrain();
    await refreshFacts();
    await disconnectOverblast();
    expect(activateFacts.value.model).toBe("openai/gpt-6");
    expect(activateFacts.value.signedIn).toBe(false);
  });

  it("forgets this browser's half even when the worker will not answer the revoke", async () => {
    alreadySignedIn();
    fake.sealed.set("overblast.deviceToken", "sk-obd-abcdefgh.0123456789");
    fake.settingsValue = { selected: "overblast", overblast: { baseUrl: `${WORKER}/ai/v1`, model: OPUS } };
    vi.stubGlobal("fetch", server({ "POST /auth/app-logout": [500, { error: "nope" }] }));
    await disconnectOverblast();
    expect(fake.sealed.has("overblast.deviceToken")).toBe(false);
    expect(settings.value.overblast).toBeUndefined();
    expect(selectedBrain.value).toBe("auto");
  });
});

describe("the Overblast card on screen", () => {
  /** The pane opens on the card somebody asked for, which is how a test reaches its body. */
  async function card(): Promise<string> {
    askForBrainCard("overblast");
    return await render(BrainCards);
  }

  it("leads with one sign-in button and none of the three boxes it used to ask for", async () => {
    vi.stubGlobal("fetch", server(worker()));
    await refreshBrains();
    const html = await card();
    expect(html).toContain("Connect to your 00 workspace");
    expect(html).toContain("Paste a device token instead");
    // The base URL and the model id are derived by the flow, so neither is typed here any more.
    expect(html).not.toContain("https://&lt;worker&gt;/ai/v1");
    expect(html).not.toContain('placeholder="Model id"');
    // The paste box is behind the link, not in front of it.
    expect(html).not.toContain('placeholder="sk-obd-…"');
  });

  it("shows the workspace, the plan, the credits, the model and the channels once it is connected", async () => {
    alreadySignedIn();
    vi.stubGlobal("fetch", server(worker()));
    await loadCloudModels(WORKER);
    openActivateBrain();
    await refreshFacts();
    await finishActivation();
    await refreshBrains();
    const html = await card();
    expect(html).toContain("My agents");
    expect(html).toContain("overblast");
    expect(html).toContain("$12.50");
    expect(html).toContain(OPUS);
    expect(html).toContain("Messaging and posting");
    expect(html).toContain("Phone calls");
    expect(html).toContain("Disconnect");
    expect(html).toContain(`href="https://console.overblast.app/social?workspace=${CID}"`);
    expect(html).toContain(`href="https://console.overblast.app/features?workspace=${CID}"`);
    // A connected card does not ask to be connected again.
    expect(html).not.toContain("Connect to your 00 workspace");
  });

  it("shows the workspace's id under its name, with a way to copy it", async () => {
    alreadySignedIn();
    vi.stubGlobal("fetch", server(worker()));
    await loadCloudModels(WORKER);
    openActivateBrain();
    await refreshFacts();
    await finishActivation();
    await refreshBrains();
    const html = await card();
    expect(html).toContain("My agents");
    expect(html).toContain(CID);
    expect(html).toContain("Copy the workspace id");
  });

  /**
   * The card printed the connected model's id and offered no way to change it, so the list the modal
   * shows at step 1 was reachable only by disconnecting and walking the whole flow again.
   *
   */
  it("offers the whole catalogue on the card, with the recommended mark and the prices", async () => {
    alreadySignedIn();
    vi.stubGlobal("fetch", server(worker()));
    await loadCloudModels(WORKER);
    openActivateBrain();
    await refreshFacts();
    await finishActivation();
    await refreshBrains();
    const html = await card();
    // Both rows the fake proxy serves, and the mark on the one the catalogue recommends.
    expect(html).toContain(OPUS);
    expect(html).toContain("openai/gpt-6");
    expect(html).toContain("Recommended");
    // The prices, which are the reason the select had to go.
    expect(html).toContain("per million tokens");
  });

  it("writes the chosen model without touching the token that is already sealed", async () => {
    alreadySignedIn();
    vi.stubGlobal("fetch", server(worker()));
    await loadCloudModels(WORKER);
    openActivateBrain();
    await refreshFacts();
    await finishActivation();
    const sealed = fake.sealed.get("overblast.deviceToken");
    expect(sealed).toBeTruthy();
    expect(settings.value.overblast?.model).toBe(OPUS);

    expect(await chooseOverblastModel("openai/gpt-6")).toBe(true);
    expect(settings.value.overblast?.model).toBe("openai/gpt-6");
    // The base URL the mint derived is kept, and the token is the same sealed value it was: changing
    // a model is not a re-mint and must not become one.
    expect(settings.value.overblast?.baseUrl).toBe(brainBaseUrl(WORKER));
    expect(fake.sealed.get("overblast.deviceToken")).toBe(sealed);
    expect(activateError.value).toBeNull();
  });

  it("refuses to write a model on a browser that is connected to nothing, and says so", async () => {
    expect(await chooseOverblastModel("openai/gpt-6")).toBe(false);
    expect(activateError.value).toBe("This browser is not connected to a workspace.");
    expect(settings.value.overblast).toBeUndefined();
  });

  it("falls back to the rows this brain always serves when the catalogue cannot be read", async () => {
    alreadySignedIn();
    vi.stubGlobal("fetch", server(worker({ "GET /openrouter-proxy/models": [502, { error: "upstream" }] })));
    await loadCloudModels(WORKER);
    openActivateBrain();
    await refreshFacts();
    await finishActivation();
    await refreshBrains();
    expect(activateListIsFloor.value).toBe(true);
    const html = await card();
    // Never an empty control: the floor is three models this brain really does serve, under the
    // modal's own amber sentence about why the list is short.
    expect(html).toContain("The full model list could not be read, so these are the ones this brain always serves.");
    expect(html).toContain(OPUS);
  });

  it("names no workspace, and puts no workspace on any link, while none is connected", async () => {
    vi.stubGlobal("fetch", server(worker()));
    await refreshBrains();
    const html = await card();
    expect(html).not.toContain("Copy the workspace id");
    expect(html).not.toContain("workspace=");
  });

  it("offers to make a vault under the paste box rather than refusing the paste", async () => {
    fake.kind = null;
    fake.vault.unlocked = false;
    await refreshVault();
    vi.stubGlobal("fetch", server(worker()));
    await refreshBrains();
    setActivatePasting(true);
    const html = await card();
    expect(html).toContain("Create your vault");
    expect(html).toContain("The token is only ever stored sealed, so this browser needs a vault to hold it.");
    expect(html).toContain(">Create the vault<");
  });
});

// ── Only the owner buys ───────────────────────────────────────────────────────────────────────────

describe("only the owner buys credits", () => {
  const MEMBER = { workspaces: [{ id: CID, name: "Theirs", role: "member", status: "active" }] };
  const EMPTY = {
    aiCreditsBalanceCents: { workspace: 0, account: 0, total: 0 },
    aiCreditPacks: [{ pack: "small", priceCents: 2000, currency: "usd" }],
    currency: "usd",
  };
  const REFUSED_WALLET = {
    ...EMPTY,
    canBuyCredits: false,
    buyRefusal: { code: OWNER_ONLY_CREDITS, message: OWNER_ONLY_CREDITS_LINE },
  };
  const NO_PLAN = { plan: "none" };
  // Worded differently from the sentence on purpose: the reader replaces it with the one line.
  const REFUSAL_403: Route = [403, { error: "Only owners can top up.", code: OWNER_ONLY_CREDITS }];
  const CHECKOUT = `POST /api/computers/${CID}/ai-credits-checkout`;

  it("reads the worker's answer to whether this caller may buy", () => {
    expect(readCredits({ ...EMPTY, canBuyCredits: true })).toMatchObject({ canBuyCredits: true, buyRefusal: null });
    expect(readCredits(REFUSED_WALLET)).toMatchObject({
      canBuyCredits: false,
      buyRefusal: { code: OWNER_ONLY_CREDITS, message: OWNER_ONLY_CREDITS_LINE },
    });
    // A refusal with no message still carries the sentence when it is the owner-only one.
    expect(readCredits({ ...EMPTY, canBuyCredits: false, buyRefusal: { code: OWNER_ONLY_CREDITS } }).buyRefusal).toEqual({
      code: OWNER_ONLY_CREDITS,
      message: OWNER_ONLY_CREDITS_LINE,
    });
    // A reason beside a YES is not a refusal.
    expect(readCredits({ ...REFUSED_WALLET, canBuyCredits: true }).buyRefusal).toBeNull();
    // An older worker says nothing, and nothing is not a yes.
    expect(readCredits(EMPTY)).toMatchObject({ canBuyCredits: null, buyRefusal: null });
    expect(readCredits({ ...EMPTY, canBuyCredits: "yes" }).canBuyCredits).toBeNull();
  });

  it("lets the worker's no win, otherwise asks the role, and treats anything unknown as no", () => {
    expect(mayBuyCredits("owner", null)).toBe(true);
    expect(mayBuyCredits("owner", true)).toBe(true);
    expect(mayBuyCredits("owner", false)).toBe(false);
    expect(mayBuyCredits("member", null)).toBe(false);
    expect(mayBuyCredits("member", true)).toBe(false);
    expect(mayBuyCredits("manager", null)).toBe(false);
    // A workspace missing from the list this browser holds: only the worker's explicit yes buys.
    expect(mayBuyCredits(null, true)).toBe(true);
    expect(mayBuyCredits(null, null)).toBe(false);
    expect(mayBuyCredits(null, false)).toBe(false);
  });

  it("rethrows the worker's owner-only refusal of a checkout with its code and the one sentence", async () => {
    vi.stubGlobal("fetch", server(worker({ [CHECKOUT]: REFUSAL_403 })));
    const err = await creditsCheckout(WORKER, JWT, CID, { pack: "small", returnUrl: REDIRECT }).catch((e: unknown) => e);
    expect(err).toBeInstanceOf(OverblastApiError);
    expect(err).toMatchObject({ status: 403, code: OWNER_ONLY_CREDITS, message: OWNER_ONLY_CREDITS_LINE });
    expect(isOwnerOnlyCredits(err)).toBe(true);
    expect(isOwnerOnlyCredits(new OverblastApiError("Forbidden", 403, "forbidden"))).toBe(false);
    expect(isOwnerOnlyCredits(new Error(OWNER_ONLY_CREDITS))).toBe(false);

    // Any other refusal passes through exactly as the worker worded it.
    vi.stubGlobal("fetch", server(worker({ [CHECKOUT]: [500, { error: "Stripe is down", code: "stripe" }] })));
    const other = await creditsCheckout(WORKER, JWT, CID, { pack: "small", returnUrl: REDIRECT }).catch((e: unknown) => e);
    expect(other).toMatchObject({ status: 500, code: "stripe", message: "Stripe is down" });
  });

  for (const [label, over] of [
    ["the wallet read says no", { [`GET /api/computers/${CID}/ai-credits`]: REFUSED_WALLET }],
    ["only the role says member", { "GET /api/account/workspaces": MEMBER }],
  ] as const) {
    it(`ends a non-owner's flow on the credits step with the sentence, when ${label}`, async () => {
      alreadySignedIn();
      vi.stubGlobal("location", { origin: ORIGIN, href: `${ORIGIN}/app` });
      // An empty wallet and no plan, so the flow stops on the credits step; `over` then says who.
      const routes: Record<string, Route> = {
        [`GET /api/computers/${CID}/ai-credits`]: EMPTY,
        [`GET /api/computers/${CID}/compute-usage`]: NO_PLAN,
      };
      vi.stubGlobal("fetch", server(worker({ ...routes, ...over })));
      await loadCloudModels(WORKER);
      chooseModel(OPUS);
      openActivateBrain();
      await refreshFacts();
      expect(activateStep.value).toBe("credits");
      expect(activateCanBuyCredits.value).toBe(false);
      expect(activateBuyRefusal.value).toBe(OWNER_ONLY_CREDITS_LINE);

      // The guard behind the hidden packs: no checkout is ever started for a non-owner.
      expect(await buyCredits("small")).toBeNull();
      expect(seen.some((c) => c.key === CHECKOUT)).toBe(false);
      expect(activateError.value).toBeNull();

      const html = await render(ActivateBrainModal);
      expect(html).toContain(OWNER_ONLY_CREDITS_LINE);
      expect(html).not.toContain("Buy the");
      expect(html).not.toContain("Add AI credits to that workspace.");
      expect(html).not.toContain("Overblast is not offering any credit packs right now.");
      expect(html).not.toContain("Opens Overblast");
    });
  }

  it("turns an owner's refused checkout into the same sentence, not an error line", async () => {
    alreadySignedIn();
    vi.stubGlobal("location", { origin: ORIGIN, href: `${ORIGIN}/app` });
    vi.stubGlobal(
      "fetch",
      server(
        worker({
          [`GET /api/computers/${CID}/ai-credits`]: EMPTY,
          [`GET /api/computers/${CID}/compute-usage`]: NO_PLAN,
          [CHECKOUT]: REFUSAL_403,
        }),
      ),
    );
    await loadCloudModels(WORKER);
    chooseModel(OPUS);
    openActivateBrain();
    await refreshFacts();
    expect(activateCanBuyCredits.value).toBe(true);
    expect(activateBuyRefusal.value).toBeNull();
    expect(await render(ActivateBrainModal)).toContain("Buy the small pack for $20.00");

    expect(await buyCredits("small")).toBeNull();
    expect(seen.filter((c) => c.key === CHECKOUT)).toHaveLength(1);
    expect(activateError.value).toBeNull();
    expect(activateCanBuyCredits.value).toBe(false);
    expect(activateBuyRefusal.value).toBe(OWNER_ONLY_CREDITS_LINE);
    const html = await render(ActivateBrainModal);
    expect(html).toContain(OWNER_ONLY_CREDITS_LINE);
    expect(html).not.toContain("Buy the");
  });

  it("claims nothing before a wallet is read, and clears the refusal on a workspace the person owns", async () => {
    alreadySignedIn();
    const two = {
      workspaces: [
        { id: CID, name: "Theirs", role: "member", status: "active" },
        { id: "ws-b", name: "Mine", role: "owner", status: "active" },
      ],
    };
    vi.stubGlobal(
      "fetch",
      server(
        worker({
          "GET /api/account/workspaces": two,
          "GET /api/computers/ws-b/ai-credits": {
            aiCreditsBalanceCents: { workspace: 250, account: 0, total: 250 },
            aiCreditPacks: [{ pack: "small", priceCents: 2000, currency: "usd" }],
            currency: "usd",
          },
          "GET /api/computers/ws-b/compute-usage": NO_PLAN,
        }),
      ),
    );
    chooseModel(OPUS);
    await refreshFacts();
    expect(activateFacts.value.workspaceId).toBeNull();
    expect(activateBuyRefusal.value).toBeNull();

    await chooseActivateWorkspace(CID);
    expect(activateBuyRefusal.value).toBe(OWNER_ONLY_CREDITS_LINE);

    await chooseActivateWorkspace("ws-b");
    expect(activateCanBuyCredits.value).toBe(true);
    expect(activateBuyRefusal.value).toBeNull();
  });

  it("forgets a refused checkout when the workspace changes", async () => {
    alreadySignedIn();
    vi.stubGlobal("location", { origin: ORIGIN, href: `${ORIGIN}/app` });
    const two = {
      workspaces: [
        { id: CID, name: "Mine", role: "owner", status: "active" },
        { id: "ws-b", name: "Also mine", role: "owner", status: "active" },
      ],
    };
    vi.stubGlobal(
      "fetch",
      server(
        worker({
          "GET /api/account/workspaces": two,
          [CHECKOUT]: REFUSAL_403,
          "GET /api/computers/ws-b/ai-credits": EMPTY,
          "GET /api/computers/ws-b/compute-usage": NO_PLAN,
        }),
      ),
    );
    chooseModel(OPUS);
    await refreshFacts();
    await chooseActivateWorkspace(CID);
    expect(await buyCredits("small")).toBeNull();
    expect(activateBuyRefusal.value).toBe(OWNER_ONLY_CREDITS_LINE);

    await chooseActivateWorkspace("ws-b");
    expect(activateCanBuyCredits.value).toBe(true);
    expect(activateBuyRefusal.value).toBeNull();
  });

  it("shows a connected member the sentence on the Overblast card, and no Top up", async () => {
    alreadySignedIn();
    vi.stubGlobal("fetch", server(worker({ "GET /api/account/workspaces": MEMBER })));
    await loadCloudModels(WORKER);
    openActivateBrain();
    await refreshFacts();
    await finishActivation();
    await refreshBrains();
    askForBrainCard("overblast");
    const html = await render(BrainCards);
    expect(html).toContain("$12.50");
    expect(html).toContain(OWNER_ONLY_CREDITS_LINE);
    expect(html).not.toContain("Top up");
  });

  it("shows a connected owner Top up on the Overblast card, and no sentence", async () => {
    alreadySignedIn();
    vi.stubGlobal("fetch", server(worker()));
    await loadCloudModels(WORKER);
    openActivateBrain();
    await refreshFacts();
    await finishActivation();
    await refreshBrains();
    askForBrainCard("overblast");
    const html = await render(BrainCards);
    expect(html).toContain("Top up");
    expect(html).not.toContain(OWNER_ONLY_CREDITS_LINE);
  });
});

// ── The balance beside the composer and in the picker's tile ─────────────────
//
// *"show the current available credits on the overblast workspace in 00 mini"*, then *"show the
// credits next to the model picker, on the message composer"*. Pinned: the figure is the worker's, in
// its currency; it is re-read after a generation (no throttle) and after a refusal; a refusal makes
// it low until the balance goes up; a wallet under the contract's spend floor is low unless the plan
// still has included credits; the way out is the console's credits page, or the owner.

const credits = await import("../src/state/activate-brain.js");
const { creditsPageUrl } = await import("../src/registry/overblast-link.js");
const { MEDIA_DECLINED } = await import("@00/agent-runtime");
const OverblastCreditsLine = (await import("../src/components/OverblastCreditsLine.vue")).default;

describe("the workspace's AI credits, where the person is typing", () => {
  const conversation = () => import("../src/state/conversation.js");
  const walletOf = (total: number, currency = "usd") => ({
    computerId: CID,
    aiCreditsBalanceCents: { workspace: total, account: 0, total },
    aiCreditPacks: [],
    currency,
  });
  const NO_INCLUDED = { plan: "overblast", creditsIncludedCents: 1000, creditsRemainingCents: 0 };

  it("is the wallet's own total, in its own currency, and nothing before a read", async () => {
    expect(credits.overblastCredits.value).toBeNull();
    alreadySignedIn();
    vi.stubGlobal("fetch", server(worker({ [`GET /api/computers/${CID}/ai-credits`]: walletOf(1234, "eur") })));
    await refreshFacts();
    expect(credits.overblastCredits.value).toEqual({
      amount: new Intl.NumberFormat(undefined, { style: "currency", currency: "EUR" }).format(12.34),
      low: false,
    });
  });

  it("is low under the spend floor, unless the plan still has included credits to spend first", async () => {
    alreadySignedIn();
    vi.stubGlobal("fetch", server(worker({ [`GET /api/computers/${CID}/ai-credits`]: walletOf(32) })));
    await refreshFacts();
    // The worker's plan still has 640¢ included, which is spent before bought credits.
    expect(credits.overblastCredits.value).toEqual({ amount: "$0.32", low: false });
    vi.stubGlobal(
      "fetch",
      server(worker({ [`GET /api/computers/${CID}/ai-credits`]: walletOf(32), [`GET /api/computers/${CID}/compute-usage`]: NO_INCLUDED })),
    );
    await refreshFacts();
    expect(credits.overblastCredits.value).toEqual({ amount: "$0.32", low: true });
  });

  it("goes low on a refusal, is re-read at once, and lifts only when the balance goes up", async () => {
    alreadySignedIn();
    vi.stubGlobal("fetch", server(worker({ [`GET /api/computers/${CID}/ai-credits`]: walletOf(900) })));
    await refreshFacts();
    expect(credits.overblastCredits.value?.low).toBe(false);

    // A render larger than what is left: the balance is above the floor and still not enough.
    seen = [];
    credits.noteOverblastOutcome(true);
    expect(credits.overblastCredits.value?.low).toBe(true);
    await vi.waitFor(() => expect(seen.some((c) => c.key.endsWith("/ai-credits"))).toBe(true));
    // The same figure read again is the same wallet: still low.
    await credits.refreshWorkspaceWallet();
    expect(credits.overblastCredits.value?.low).toBe(true);
    // A top-up landed.
    vi.stubGlobal("fetch", server(worker({ [`GET /api/computers/${CID}/ai-credits`]: walletOf(5900) })));
    await credits.refreshWorkspaceWallet();
    expect(credits.overblastCredits.value).toEqual({ amount: "$59.00", low: false });
  });

  it("lifts a refusal when an Overblast answer goes through", async () => {
    alreadySignedIn();
    vi.stubGlobal("fetch", server(worker()));
    await refreshFacts();
    credits.noteOverblastOutcome(true);
    expect(credits.overblastCredits.value?.low).toBe(true);
    credits.noteOverblastOutcome(false);
    expect(credits.overblastCredits.value?.low).toBe(false);
  });

  it("is re-read after each generation, not on the ten-second answer throttle, and not after a no", async () => {
    const { apply, resetConversation } = await conversation();
    resetConversation();
    alreadySignedIn();
    vi.stubGlobal("fetch", server(worker()));
    await refreshFacts();
    // An answer a moment ago used the throttle's window.
    credits.noteOverblastAnswer(Date.now());
    await vi.waitFor(() => expect(seen.some((c) => c.key.endsWith("/ai-credits"))).toBe(true));
    await credits.refreshWorkspaceWallet();

    seen = [];
    apply({ type: "tool_completed", callId: "c1", name: "image_generate", output: "Saved kinds/logo.png (m).", ms: 5 });
    await vi.waitFor(() => expect(seen.some((c) => c.key.endsWith("/ai-credits"))).toBe(true));

    await credits.refreshWorkspaceWallet();
    seen = [];
    apply({ type: "tool_completed", callId: "c2", name: "image_generate", output: MEDIA_DECLINED, ms: 5 });
    apply({ type: "tool_completed", callId: "c3", name: "read", output: "x", ms: 5 });
    expect(seen).toEqual([]);
  });

  it("reads a refusal wherever it arrives: the assistant's turn, a runtime error, a generation's answer", async () => {
    const { apply, resetConversation } = await conversation();
    resetConversation();
    alreadySignedIn();
    vi.stubGlobal("fetch", server(worker()));
    await refreshFacts();
    const OUT = "Out of AI credits for this workspace — top up in the app to keep this agent thinking.";

    apply({ type: "model_started", providerId: "overblast" });
    apply({ type: "agent_message", text: OUT, final: true });
    expect(credits.overblastCredits.value?.low).toBe(true);
    apply({ type: "agent_message", text: "Here is your logo.", final: true });
    expect(credits.overblastCredits.value?.low).toBe(false);

    apply({ type: "error", message: "insufficient_credits: This request would exceed your available credits." });
    expect(credits.overblastCredits.value?.low).toBe(true);
    credits.noteOverblastOutcome(false);

    apply({ type: "tool_completed", callId: "c4", name: "video_generate", output: OUT, ms: 5 });
    expect(credits.overblastCredits.value?.low).toBe(true);

    // Another brain's words are not about the workspace's credits.
    credits.noteOverblastOutcome(false);
    apply({ type: "model_started", providerId: "sponsored" });
    apply({ type: "agent_message", text: OUT, final: true });
    expect(credits.overblastCredits.value?.low).toBe(false);
  });

  it("offers the owner the console's credits page, and tells anybody else to ask the owner", async () => {
    alreadySignedIn();
    vi.stubGlobal(
      "fetch",
      server(worker({ [`GET /api/computers/${CID}/ai-credits`]: walletOf(0), [`GET /api/computers/${CID}/compute-usage`]: NO_INCLUDED })),
    );
    await refreshFacts();
    expect(credits.overblastCredits.value?.low).toBe(true);
    const href = creditsPageUrl(CID);
    expect(href).toContain(`workspace=${CID}`);
    expect(credits.overblastCreditsAction.value).toEqual({ kind: "add", href });
    let html = await render(OverblastCreditsLine);
    expect(html).toContain("$0.00 of AI credits");
    expect(html).toContain("Too few AI credits left to keep going.");
    expect(html).toContain("Add credits");
    expect(html).not.toContain("Ask the workspace owner to add credits");

    resetActivateBrain();
    vi.stubGlobal(
      "fetch",
      server(
        worker({
          "GET /api/account/workspaces": { workspaces: [{ id: CID, name: "Theirs", role: "member", status: "active" }] },
          [`GET /api/computers/${CID}/ai-credits`]: walletOf(0),
          [`GET /api/computers/${CID}/compute-usage`]: NO_INCLUDED,
        }),
      ),
    );
    await refreshFacts();
    expect(credits.overblastCreditsAction.value).toEqual({ kind: "ask" });
    html = await render(OverblastCreditsLine);
    expect(html).toContain("Ask the workspace owner to add credits");
    expect(html).not.toContain("Add credits<");
  });

  it("says the full line and no warning while there is enough", async () => {
    alreadySignedIn();
    vi.stubGlobal("fetch", server(worker()));
    await refreshFacts();
    const html = await render(OverblastCreditsLine);
    expect(html).toContain("$12.50 of AI credits");
    expect(html).not.toContain("Too few");
  });
});
