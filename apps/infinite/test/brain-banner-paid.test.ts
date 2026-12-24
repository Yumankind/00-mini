/**
 * The banner's "is the workspace paying" used to be a ref nothing wrote, so every Overblast brain was
 * offered an upgrade. It is now the workspace's own entitlement (`GET …/compute-usage`, the read the
 * wallet already makes) through `entitlementPaid`: the worker's `paid` verdict, `holdsPlan: true` from
 * an older worker, and "not told" otherwise — which keeps the old rule (the banner shows).
 *
 * Driven end to end: an owned agent with a vault, a fake worker keyed `"<METHOD> <path>"` as
 * `activate-brain.test.ts` keys it, the real composer chip, and the component rendered to a string.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createSSRApp, shallowRef } from "vue";
import { renderToString } from "vue/server-renderer";
import type { Readiness } from "../src/lib/readiness.js";
import { readEntitlement } from "../src/lib/overblast-api.js";

interface Handle {
  id: string;
  peer: "local" | "sponsored" | "overblast" | "byok" | "remote";
  provider: unknown;
  readiness: Readiness;
}

const VAULT_PASSWORD = "correct-horse-battery";

const fake = {
  settingsValue: { selected: "auto" } as Record<string, unknown>,
  handles: [] as Handle[],
  sealed: new Map<string, string>(),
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
  async vaultKind() {
    return fake.kind;
  },
  passkeyPossible: () => false,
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

const { refreshBrains, resetConnections } = await import("../src/state/connections.js");
const { brainBanner, resetBrainBanner, workspacePaid } = await import("../src/state/brain-banner.js");
const { activatePlan, chooseActivateWorkspace, refreshFacts, resetActivateBrain } = await import(
  "../src/state/activate-brain.js"
);
const { OVERBLAST_SESSION_SECRET, resetOverblastAccount } = await import("../src/state/overblast-account.js");
const { refreshVault, resetVaultState, unlock } = await import("../src/state/vault.js");
const BrainBanner = (await import("../src/components/BrainBanner.vue")).default;

const SESSION = "obs_abcdefgh.0123456789";
const A = "ws-a";
const B = "ws-b";
const LINE = "Unlock AI communications in your organization: upgrade your workspace.";

type Route = unknown;

/** A worker that answers the route table by path; anything unrouted is a readable 404. */
function server(routes: Record<string, Route>): typeof globalThis.fetch {
  return vi.fn(async (url: string, init?: RequestInit) => {
    const key = `${(init?.method ?? "GET").toUpperCase()} ${new URL(url).pathname}`;
    const route = routes[key];
    if (route === undefined) {
      return { ok: false, status: 404, text: async () => JSON.stringify({ error: `no route for ${key}` }) };
    }
    // A function is an answer that arrives when the test says so.
    const body = typeof route === "function" ? await (route as () => Promise<unknown>)() : route;
    return { ok: true, status: 200, json: async () => body, text: async () => JSON.stringify(body) };
  }) as unknown as typeof globalThis.fetch;
}

const wallet = (cid: string) => ({
  computerId: cid,
  aiCreditsBalanceCents: { workspace: 250, account: 0, total: 250 },
  aiCreditPacks: [],
  currency: "eur",
});

/** The sign-in half of the worker, one or two workspaces, and each workspace's `compute-usage`. */
function worker(usage: Record<string, Route | undefined>, spaces: string[] = [A]): Record<string, Route> {
  const routes: Record<string, Route> = {
    "POST /auth/access-token": { token: "eyJ.header.signature", expiresIn: 3600 },
    "POST /v1/session-token": { token: "eyJ.session.signature", expiresAt: Math.floor(Date.now() / 1000) + 3600, computers: {} },
    "GET /api/account/workspaces": { workspaces: spaces.map((id) => ({ id, name: id, role: "owner", status: "active" })) },
    "GET /v1/addons/allowance": { features: [] },
  };
  for (const cid of spaces) {
    routes[`GET /api/computers/${cid}/ai-credits`] = wallet(cid);
    if (usage[cid] !== undefined) routes[`GET /api/computers/${cid}/compute-usage`] = usage[cid];
  }
  return routes;
}

/** The Overblast brain answers the next message, so the tier is `credits`. */
async function overblastAnswers(): Promise<void> {
  fake.handles = [{ id: "overblast", peer: "overblast", provider: {}, readiness: { ready: true } }];
  fake.settingsValue = { selected: "overblast" };
  await refreshBrains();
}

async function render(): Promise<string> {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  return await renderToString(createSSRApp(BrainBanner as any));
}

beforeEach(async () => {
  store.clear();
  resetActivateBrain();
  resetConnections();
  resetOverblastAccount();
  resetVaultState();
  resetBrainBanner();
  fake.sealed.clear();
  fake.sealed.set(OVERBLAST_SESSION_SECRET, SESSION);
  fake.vault.unlocked = true;
  await refreshVault();
  await overblastAnswers();
});

afterEach(() => {
  resetActivateBrain();
  resetConnections();
  resetOverblastAccount();
  resetBrainBanner();
  vi.unstubAllGlobals();
});

describe("what the entitlement says about paying", () => {
  it("reads `paid` and `holdsPlan` only when they are booleans", () => {
    expect(readEntitlement({ plan: "overblast", paid: true, holdsPlan: true })).toMatchObject({ paid: true, holdsPlan: true });
    expect(readEntitlement({ plan: "none", paid: false, holdsPlan: false })).toMatchObject({ paid: false, holdsPlan: false });
    // A worker that could not read the plan answers `paid: null`; an older one sends neither field.
    expect(readEntitlement({ plan: "none", paid: null })).toMatchObject({ paid: null, holdsPlan: null });
    expect(readEntitlement({ plan: "overblast" })).toMatchObject({ paid: null, holdsPlan: null });
    expect(readEntitlement({ paid: "yes", holdsPlan: 1 })).toMatchObject({ paid: null, holdsPlan: null });
  });
});

describe("the banner over the workspace's own entitlement", () => {
  it("is HIDDEN for a paid workspace, the moment the read at boot lands", async () => {
    vi.stubGlobal("fetch", server(worker({ [A]: { plan: "overblast", holdsPlan: true, paid: true } })));
    await refreshFacts();
    expect(workspacePaid.value).toBe(true);
    expect(brainBanner.value).toBeNull();
    expect(await render()).toBe("<!---->");
  });

  it("is SHOWN for a workspace the worker says is not paid", async () => {
    vi.stubGlobal("fetch", server(worker({ [A]: { plan: "none", holdsPlan: false, paid: false } })));
    await refreshFacts();
    expect(workspacePaid.value).toBe(false);
    expect(brainBanner.value).toBe("workspace");
    expect(await render()).toContain(LINE);
  });

  it("is UNCHANGED when nothing was said: an older worker, or a plan the worker could not read", async () => {
    vi.stubGlobal("fetch", server(worker({ [A]: { plan: "overblast" } })));
    await refreshFacts();
    expect(activatePlan.value).not.toBeNull();
    expect(workspacePaid.value).toBeNull();
    expect(brainBanner.value).toBe("workspace");

    vi.stubGlobal("fetch", server(worker({ [A]: { plan: "none", paid: null } })));
    await refreshFacts();
    expect(workspacePaid.value).toBeNull();
    expect(brainBanner.value).toBe("workspace");
  });

  it("is unchanged when the entitlement read itself fails", async () => {
    vi.stubGlobal("fetch", server(worker({})));
    await refreshFacts();
    expect(activatePlan.value).toBeNull();
    expect(workspacePaid.value).toBeNull();
    expect(brainBanner.value).toBe("workspace");
  });

  it("hides for `holdsPlan: true` from a worker that predates `paid`", async () => {
    vi.stubGlobal("fetch", server(worker({ [A]: { plan: "overblast", holdsPlan: true } })));
    await refreshFacts();
    expect(workspacePaid.value).toBe(true);
    expect(brainBanner.value).toBeNull();
  });

  it("is about the workspace chosen NOW: switching drops the old one's verdict", async () => {
    // A is paid, B's plan cannot be read. Were A's entitlement kept across the switch, B would be
    // declared paid on A's plan.
    vi.stubGlobal("fetch", server(worker({ [A]: { plan: "overblast", paid: true } }, [A, B])));
    await chooseActivateWorkspace(A);
    expect(brainBanner.value).toBeNull();
    const switching = chooseActivateWorkspace(B);
    // Dropped at once, before B's own read has even left.
    expect(workspacePaid.value).toBeNull();
    await switching;
    expect(workspacePaid.value).toBeNull();
    expect(brainBanner.value).toBe("workspace");
    // And back, which reads A again.
    await chooseActivateWorkspace(A);
    expect(workspacePaid.value).toBe(true);
  });

  it("never lets a read that raced a switch answer for the workspace switched to", async () => {
    const gate: { release?: () => void } = {};
    const slowA = () => new Promise((resolve) => (gate.release = () => resolve({ plan: "overblast", paid: true })));
    vi.stubGlobal("fetch", server(worker({ [A]: slowA, [B]: { plan: "none", paid: false } }, [A, B])));
    const toA = chooseActivateWorkspace(A);
    // A's entitlement read is in flight, and held.
    await vi.waitFor(() => expect(gate.release).toBeTypeOf("function"));
    await chooseActivateWorkspace(B);
    expect(workspacePaid.value).toBe(false);
    gate.release?.();
    await toA;
    // A's "paid" landed after B was chosen, and is not B's.
    expect(workspacePaid.value).toBe(false);
    expect(brainBanner.value).toBe("workspace");
  });

  it("forgets the verdict when the browser turns out to be signed out", async () => {
    vi.stubGlobal("fetch", server(worker({ [A]: { plan: "overblast", paid: true } })));
    await refreshFacts();
    expect(workspacePaid.value).toBe(true);
    fake.sealed.clear();
    resetOverblastAccount();
    await refreshFacts();
    expect(workspacePaid.value).toBeNull();
  });

  it("reads again when the vault opens, so a vault shut at boot does not leave it unread", async () => {
    vi.stubGlobal("fetch", server(worker({ [A]: { plan: "overblast", paid: true } })));
    fake.vault.unlocked = false;
    await refreshVault();
    await refreshFacts();
    // The boot's read: the session is sealed in a shut vault, so this browser reads as signed out.
    expect(workspacePaid.value).toBeNull();
    expect(brainBanner.value).toBe("workspace");
    expect(await unlock(VAULT_PASSWORD)).toBe(true);
    await vi.waitFor(() => expect(workspacePaid.value).toBe(true));
    expect(brainBanner.value).toBeNull();
  });
});
