/**
 * LIVE BILLING, WIRED — the socket, the focus refresh and the post-purchase poll against the stores.
 *
 * `test/workspace-stream.test.ts` pins the transport's rules; this pins what they are wired to: that
 * the socket opens on the workspace the activation chose, only while this browser is signed in, with
 * the `/v1` SESSION JWT (not the internal one) as its bearer subprotocol; that a move on it re-reads
 * the wallet and the plan through the same quiet read as everything else; that a focus or a return
 * to the tab re-reads at most once every twenty seconds; and that the tab which opened a checkout
 * watches for the money itself, one cheap read at a time, stopping the moment it lands.
 *
 * The fake worker is `activate-brain.test.ts`'s, trimmed to the routes these paths touch.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { shallowRef } from "vue";
import {
  FOCUS_REFRESH_MS,
  PURCHASE_POLL_MS,
  PURCHASE_WINDOW_MS,
  REFRESH_DEBOUNCE_MS,
  STREAM_PROTOCOL,
  type StreamSocket,
} from "../src/lib/workspace-stream.js";

const fake = {
  sealed: new Map<string, string>(),
  vault: {
    unlocked: true,
    async get(name: string) {
      return fake.sealed.get(name) ?? "";
    },
    async set(name: string, value: string) {
      fake.sealed.set(name, value);
    },
    async remove(name: string) {
      fake.sealed.delete(name);
    },
  },
  settings: () => ({ selected: "auto" }),
  async saveSettings() {},
  async providers() {
    return [];
  },
  async refreshBrains() {
    return [];
  },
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

const { activateBalance, buyCredits, disconnectOverblast, refreshFacts, resetActivateBrain } = await import(
  "../src/state/activate-brain.js"
);
const { OVERBLAST_SESSION_SECRET, resetOverblastAccount } = await import("../src/state/overblast-account.js");
const { HIDDEN_CLOSE_MS, STREAM_DEVICE_KEY, startWorkspaceLive, streamDeviceId, workspaceStream } = await import(
  "../src/state/workspace-stream.js"
);

// ── The fake socket ───────────────────────────────────────────────────────────────────────────────

class FakeSocket implements StreamSocket {
  static made: FakeSocket[] = [];
  readyState = 0;
  sent: Record<string, unknown>[] = [];
  closedWith: number | null = null;
  onopen: ((ev: unknown) => void) | null = null;
  onmessage: ((ev: { data: unknown }) => void) | null = null;
  onclose: ((ev: { code: number }) => void) | null = null;
  onerror: ((ev: unknown) => void) | null = null;
  constructor(
    public url: string,
    public protocols: string[],
  ) {
    FakeSocket.made.push(this);
  }
  /** A worker that answers its pings, as the real one does. */
  send(data: string): void {
    const frame = JSON.parse(data) as Record<string, unknown>;
    this.sent.push(frame);
    if (frame.t === "ping") this.onmessage?.({ data: JSON.stringify({ t: "pong" }) });
  }
  close(code = 1000): void {
    if (this.closedWith !== null) return;
    this.closedWith = code;
    this.onclose?.({ code });
  }
  live(): void {
    this.onopen?.({});
    this.onmessage?.({ data: JSON.stringify({ t: "hello", cursor: 1, channels: ["workspace"] }) });
  }
  doc(doc: Record<string, unknown>): void {
    this.onmessage?.({ data: JSON.stringify({ t: "event", channel: "workspace", id: CID, cursor: 2, op: "upsert", doc }) });
  }
}
const last = (): FakeSocket | undefined => FakeSocket.made[FakeSocket.made.length - 1];

/** A document target with a `hidden` flag, for `visibilitychange`. */
class FakeDoc extends EventTarget {
  hidden = false;
}

// ── The fake worker ───────────────────────────────────────────────────────────────────────────────

const SESSION = "obs_abcdefgh.0123456789";
const JWT = "eyJ.header.signature";
const SESSION_JWT = "eyJ.session.signature";
const CID = "ws-a";

let seen: string[] = [];

function wallet(workspace: number, account = 1000) {
  return {
    computerId: CID,
    aiCreditsBalanceCents: { workspace, account, total: workspace + account },
    aiCreditPacks: [{ pack: "small", priceCents: 2000, currency: "usd" }],
    currency: "usd",
  };
}

function worker(over: Record<string, unknown> = {}): typeof globalThis.fetch {
  const routes: Record<string, unknown> = {
    "POST /auth/access-token": { token: JWT, expiresIn: 3600 },
    "POST /v1/session-token": { token: SESSION_JWT, expiresAt: Math.floor(Date.now() / 1000) + 3600, computers: {} },
    "POST /auth/app-logout": { ok: true },
    "GET /api/account/workspaces": { workspaces: [{ id: CID, name: "My agents", role: "owner", status: "active" }] },
    [`GET /api/computers/${CID}/ai-credits`]: wallet(250),
    [`GET /api/computers/${CID}/compute-usage`]: { plan: "overblast", creditsIncludedCents: 1000, creditsRemainingCents: 640 },
    "GET /v1/addons/allowance": { features: [] },
    [`POST /api/computers/${CID}/ai-credits-checkout`]: { url: "https://checkout.stripe.com/c/pay/cs_test" },
    ...over,
  };
  return vi.fn(async (url: string, init?: RequestInit) => {
    const key = `${(init?.method ?? "GET").toUpperCase()} ${new URL(url).pathname}`;
    seen.push(key);
    const body = routes[key];
    const status = body === undefined ? 404 : 200;
    return { ok: status < 400, status, json: async () => body ?? {}, text: async () => JSON.stringify(body ?? {}) };
  }) as unknown as typeof globalThis.fetch;
}

const reads = (suffix: string): number => seen.filter((k) => k.endsWith(suffix)).length;
const tick = async (ms = 0): Promise<void> => void (await vi.advanceTimersByTimeAsync(ms));

let stopLive: (() => void) | null = null;

beforeEach(() => {
  vi.useFakeTimers();
  store.clear();
  seen = [];
  FakeSocket.made = [];
  fake.sealed.clear();
  fake.vault.unlocked = true;
  resetActivateBrain();
  resetOverblastAccount();
});

afterEach(() => {
  stopLive?.();
  stopLive = null;
  resetActivateBrain();
  resetOverblastAccount();
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

function signedIn(): void {
  fake.sealed.set(OVERBLAST_SESSION_SECRET, SESSION);
}

// ── The socket, wired ─────────────────────────────────────────────────────────────────────────────

describe("the workspace socket", () => {
  it("opens nothing until a signed-in browser has a workspace, then one socket with the SESSION JWT", async () => {
    vi.stubGlobal("fetch", worker());
    stopLive = startWorkspaceLive({ WebSocket: FakeSocket, win: null, doc: null });
    await tick();
    expect(FakeSocket.made).toHaveLength(0);

    signedIn();
    await refreshFacts();
    await tick();
    expect(FakeSocket.made).toHaveLength(1);
    const sock = last()!;
    expect(sock.url).toMatch(/^wss:\/\/brain\.deployd\.network\/v1\/stream\?computerId=ws-a&deviceId=[\w-]+$/);
    // The `/v1` token, not the internal one: the stream verifies like every `/v1` route.
    expect(sock.protocols).toEqual([STREAM_PROTOCOL, `bearer.${SESSION_JWT}`]);
    expect(workspaceStream()?.workspaceId).toBe(CID);
  });

  it("re-reads the wallet and the plan once for a moved document, and not for an unchanged one", async () => {
    signedIn();
    vi.stubGlobal("fetch", worker());
    stopLive = startWorkspaceLive({ WebSocket: FakeSocket, win: null, doc: null });
    await refreshFacts();
    await tick();
    const sock = last()!;
    sock.live();
    seen = [];

    // The first document agrees with the workspace pool on screen (250): a baseline, nothing read.
    sock.doc({ id: CID, creditBalanceCents: 250, planName: "overblast", subscriptionStatus: "active" });
    sock.doc({ id: CID, creditBalanceCents: 250, planName: "overblast", subscriptionStatus: "active", status: "stopped" });
    await tick(REFRESH_DEBOUNCE_MS * 2);
    expect(seen).toEqual([]);

    // A top-up somewhere else: the worker over-triggers, the app reads once.
    vi.stubGlobal("fetch", worker({ [`GET /api/computers/${CID}/ai-credits`]: wallet(2250) }));
    sock.doc({ id: CID, creditBalanceCents: 2250, planName: "overblast", subscriptionStatus: "active" });
    sock.doc({ id: CID, creditBalanceCents: 2250, planName: "overblast", subscriptionStatus: "active", entitlementVersion: 1 });
    await tick(REFRESH_DEBOUNCE_MS);
    await tick();
    expect(reads("/ai-credits")).toBe(1);
    expect(reads("/compute-usage")).toBe(1);
    expect(activateBalance.value).toBe("$32.50");
  });

  it("closes when this browser disconnects, and does not come back", async () => {
    signedIn();
    vi.stubGlobal("fetch", worker());
    stopLive = startWorkspaceLive({ WebSocket: FakeSocket, win: null, doc: null });
    await refreshFacts();
    await tick();
    const sock = last()!;
    sock.live();
    await disconnectOverblast();
    await tick();
    expect(sock.closedWith).toBe(1000);
    expect(workspaceStream()?.state).toBe("idle");
    await tick(120_000);
    expect(FakeSocket.made).toHaveLength(1);
  });

  it("lets a hidden page's socket go after five minutes and reopens it when the page is looked at", async () => {
    signedIn();
    vi.stubGlobal("fetch", worker());
    const doc = new FakeDoc();
    stopLive = startWorkspaceLive({ WebSocket: FakeSocket, win: null, doc });
    await refreshFacts();
    await tick();
    const sock = last()!;
    sock.live();

    doc.hidden = true;
    doc.dispatchEvent(new Event("visibilitychange"));
    await tick(HIDDEN_CLOSE_MS - 1);
    expect(sock.closedWith).toBeNull();
    await tick(1);
    expect(sock.closedWith).toBe(1000);
    expect(workspaceStream()?.state).toBe("paused");

    doc.hidden = false;
    doc.dispatchEvent(new Event("visibilitychange"));
    await tick();
    expect(FakeSocket.made).toHaveLength(2);
  });
});

// ── The focus refresh ─────────────────────────────────────────────────────────────────────────────

describe("the refresh on focus and on return", () => {
  it("re-reads at most once every twenty seconds, and not while the page is hidden", async () => {
    signedIn();
    vi.stubGlobal("fetch", worker());
    const win = new EventTarget();
    const doc = new FakeDoc();
    // No socket door on this worker: the focus refresh is what covers it.
    stopLive = startWorkspaceLive({ WebSocket: FakeSocket, win, doc });
    await refreshFacts();
    await tick();
    seen = [];

    win.dispatchEvent(new Event("focus"));
    doc.dispatchEvent(new Event("visibilitychange"));
    win.dispatchEvent(new Event("focus"));
    await tick();
    expect(reads("/ai-credits")).toBe(1);

    await tick(FOCUS_REFRESH_MS - 10);
    win.dispatchEvent(new Event("focus"));
    await tick();
    expect(reads("/ai-credits")).toBe(1);

    await tick(10);
    doc.hidden = true;
    doc.dispatchEvent(new Event("visibilitychange"));
    await tick();
    expect(reads("/ai-credits")).toBe(1);

    doc.hidden = false;
    doc.dispatchEvent(new Event("visibilitychange"));
    await tick();
    expect(reads("/ai-credits")).toBe(2);
  });

  it("reads nothing for a browser with no workspace", async () => {
    vi.stubGlobal("fetch", worker());
    const win = new EventTarget();
    stopLive = startWorkspaceLive({ WebSocket: FakeSocket, win, doc: null });
    win.dispatchEvent(new Event("focus"));
    await tick();
    expect(seen).toEqual([]);
  });

  it("stops listening when the app tears it down", async () => {
    signedIn();
    vi.stubGlobal("fetch", worker());
    const win = new EventTarget();
    const stop = startWorkspaceLive({ WebSocket: FakeSocket, win, doc: null });
    await refreshFacts();
    await tick();
    stop();
    seen = [];
    win.dispatchEvent(new Event("focus"));
    await tick();
    expect(seen).toEqual([]);
    expect(last()?.closedWith).toBe(1000);
  });
});

// ── The post-purchase poll ────────────────────────────────────────────────────────────────────────

describe("the tab that opened the checkout", () => {
  beforeEach(() => {
    vi.stubGlobal("location", { origin: "https://mini.0-0.chat", href: "https://mini.0-0.chat/app" });
  });

  it("reads the credits alone every few seconds, then the whole wallet once the money lands, then stops", async () => {
    signedIn();
    vi.stubGlobal("fetch", worker());
    await refreshFacts();
    expect(await buyCredits("small")).toBe("https://checkout.stripe.com/c/pay/cs_test");
    seen = [];

    await tick(PURCHASE_POLL_MS);
    expect(seen).toEqual([`GET /api/computers/${CID}/ai-credits`]);

    vi.stubGlobal("fetch", worker({ [`GET /api/computers/${CID}/ai-credits`]: wallet(2250) }));
    await tick(PURCHASE_POLL_MS);
    await tick();
    expect(activateBalance.value).toBe("$32.50");
    expect(reads("/compute-usage")).toBe(1);

    const settled = seen.length;
    await tick(PURCHASE_WINDOW_MS);
    expect(seen.length).toBe(settled);
  });

  it("gives up after its window when the money never lands", async () => {
    signedIn();
    vi.stubGlobal("fetch", worker());
    await refreshFacts();
    await buyCredits("small");
    seen = [];
    await tick(PURCHASE_WINDOW_MS);
    expect(reads("/ai-credits")).toBe(PURCHASE_WINDOW_MS / PURCHASE_POLL_MS);
    await tick(PURCHASE_WINDOW_MS);
    expect(reads("/ai-credits")).toBe(PURCHASE_WINDOW_MS / PURCHASE_POLL_MS);
    expect(reads("/compute-usage")).toBe(0);
  });

  it("stops watching when this browser disconnects", async () => {
    signedIn();
    vi.stubGlobal("fetch", worker());
    await refreshFacts();
    await buyCredits("small");
    await disconnectOverblast();
    seen = [];
    await tick(PURCHASE_WINDOW_MS);
    expect(seen).toEqual([]);
  });
});

// ── The device id ─────────────────────────────────────────────────────────────────────────────────

describe("this tab's stream id", () => {
  it("is kept per tab, so a reload supersedes its own dead socket and two tabs do not evict each other", () => {
    const tab = new Map<string, string>();
    vi.stubGlobal("sessionStorage", {
      getItem: (k: string) => tab.get(k) ?? null,
      setItem: (k: string, v: string) => void tab.set(k, v),
    });
    const id = streamDeviceId();
    expect(id).toMatch(/^[\w-]{8,}$/);
    expect(tab.get(STREAM_DEVICE_KEY)).toBe(id);
    expect(streamDeviceId()).toBe(id);
    expect(store.has(STREAM_DEVICE_KEY)).toBe(false);
  });

  it("still has one, stable for the page, where sessionStorage will not keep it", () => {
    vi.stubGlobal("sessionStorage", {
      getItem: () => {
        throw new Error("denied");
      },
      setItem: () => {
        throw new Error("denied");
      },
    });
    const id = streamDeviceId();
    expect(id).toBeTruthy();
    expect(streamDeviceId()).toBe(id);
  });
});
