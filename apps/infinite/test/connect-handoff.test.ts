/**
 * THE OVERBLAST SIGN-IN COMES HOME TO THE TAB THAT STARTED IT.
 *
 * The console's window returned to `/connect/overblast`, booted a whole second 00 Mini and finished
 * the sign-in THERE, while the tab the person pressed "Sign in" in kept saying "Overblast needs a
 * sign-in". Now the returning window hands what it carries to the waiting tab over a same-origin
 * `BroadcastChannel` and closes; with nobody waiting it does what it always did.
 *
 * Three layers: the protocol (`lib/connect-handoff.ts`) over a fake bus, the origin check and the
 * shape check included; the two halves wired into the real store (`state/activate-brain.ts`) with a
 * fake worker, for both paths — a waiting tab, and none; and a source pin on the two places they are
 * called from, because a hand-off nobody installs is a fix that ships dark.
 */
import { readFileSync } from "node:fs";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { shallowRef } from "vue";
import {
  HANDOFF_CHANNEL,
  fromOwnOrigin,
  handOff,
  isTakenFor,
  listenForHandoff,
  readHandoffReturn,
  withoutReturn,
  type HandoffChannel,
} from "../src/lib/connect-handoff.js";
import { CONNECT_PENDING_KEY, CONNECT_RETURN_PATH, readPending } from "../src/lib/overblast-connect.js";

const ORIGIN = "https://mini.0-0.chat";
const ELSEWHERE = "https://evil.example";
const REDIRECT = `${ORIGIN}${CONNECT_RETURN_PATH}`;
const SESSION = "obs_abcdefgh.0123456789";

// ── A bus, standing in for BroadcastChannel ──────────────────────────────────────────────────────

interface FakeChannel extends HandoffChannel {
  closed: boolean;
  sent: unknown[];
}

/**
 * Every channel opened on one bus hears every OTHER channel's posts, asynchronously, with the
 * SENDER's origin on the event — which is how a foreign origin is simulated: a channel opened
 * `open(ELSEWHERE)` is a page this origin must not believe.
 */
function bus() {
  const members = new Set<FakeChannel>();
  function open(origin: string = ORIGIN): FakeChannel {
    const listeners = new Set<(event: MessageEvent) => void>();
    const channel: FakeChannel = {
      closed: false,
      sent: [],
      postMessage(data: unknown) {
        channel.sent.push(data);
        for (const other of members) {
          if (other === channel || other.closed) continue;
          queueMicrotask(() => (other as unknown as { deliver(e: MessageEvent): void }).deliver({ data, origin } as MessageEvent));
        }
      },
      addEventListener(_type, listener) {
        listeners.add(listener);
      },
      removeEventListener(_type, listener) {
        listeners.delete(listener);
      },
      close() {
        channel.closed = true;
        members.delete(channel);
      },
    };
    (channel as unknown as { deliver(e: MessageEvent): void }).deliver = (event) => {
      if (!channel.closed) for (const l of [...listeners]) l(event);
    };
    members.add(channel);
    return channel;
  }
  return { open };
}

const SIGNIN = { kind: "signin", code: "c1", state: "st-1" } as const;

describe("the hand-off protocol", () => {
  it("is one channel name, spelled once", () => {
    expect(HANDOFF_CHANNEL).toBe("00.infinite.overblast-return");
  });

  it("accepts this origin, and an event that carries none; refuses any other", () => {
    expect(fromOwnOrigin(ORIGIN, ORIGIN)).toBe(true);
    expect(fromOwnOrigin("", ORIGIN)).toBe(true);
    expect(fromOwnOrigin(undefined, ORIGIN)).toBe(true);
    expect(fromOwnOrigin(ELSEWHERE, ORIGIN)).toBe(false);
    expect(fromOwnOrigin("https://mini.0-0.chat.evil.example", ORIGIN)).toBe(false);
    // A page with no origin of its own believes nobody who says one.
    expect(fromOwnOrigin(ORIGIN, "")).toBe(false);
  });

  it("reads a return defensively: the type, the id and every field of the three kinds", () => {
    expect(readHandoffReturn({ type: "overblast-return", id: "abcdefgh", back: SIGNIN })).toEqual({ id: "abcdefgh", back: SIGNIN });
    expect(readHandoffReturn({ type: "overblast-return", id: "abcdefgh", back: { kind: "credits" } })?.back).toEqual({ kind: "credits" });
    expect(readHandoffReturn({ type: "overblast-return", id: "abcdefgh", back: { kind: "refused", reason: "No" } })?.back).toEqual({
      kind: "refused",
      reason: "No",
    });
    for (const bad of [
      null,
      "overblast-return",
      { type: "something-else", id: "abcdefgh", back: SIGNIN },
      { type: "overblast-return", id: "short", back: SIGNIN },
      { type: "overblast-return", id: "has spaces in it", back: SIGNIN },
      { type: "overblast-return", id: "abcdefgh", back: { kind: "signin", code: "c1" } },
      { type: "overblast-return", id: "abcdefgh", back: { kind: "signin", code: 7, state: "s" } },
      { type: "overblast-return", id: "abcdefgh", back: { kind: "refused", reason: "" } },
      { type: "overblast-return", id: "abcdefgh", back: { kind: "none" } },
      { type: "overblast-return", id: "abcdefgh", back: { kind: "signin", code: "x".repeat(5000), state: "s" } },
    ]) {
      expect(readHandoffReturn(bad), JSON.stringify(bad)).toBeNull();
    }
  });

  it("recognises a tab's answer only for its own id", () => {
    expect(isTakenFor({ type: "overblast-return-taken", id: "abcdefgh" }, "abcdefgh")).toBe(true);
    expect(isTakenFor({ type: "overblast-return-taken", id: "zzzzzzzz" }, "abcdefgh")).toBe(false);
    expect(isTakenFor({ type: "overblast-return", id: "abcdefgh" }, "abcdefgh")).toBe(false);
    expect(isTakenFor(null, "abcdefgh")).toBe(false);
  });

  it("takes the return off the address and keeps the path", () => {
    expect(withoutReturn(`${REDIRECT}?code=c1&state=st-1`)).toBe(REDIRECT);
    expect(withoutReturn(`${REDIRECT}?credits=1&keep=me`)).toBe(`${REDIRECT}?keep=me`);
    expect(withoutReturn(`${REDIRECT}?error=access_denied&error_description=No`)).toBe(REDIRECT);
  });

  it("closes the returning window's side as soon as a waiting tab takes it", async () => {
    const b = bus();
    const tab = b.open();
    const taken: unknown[] = [];
    listenForHandoff({ channel: tab, ownOrigin: ORIGIN, take: (back) => (taken.push(back), true) });
    const popup = b.open();
    expect(await handOff(SIGNIN, { channel: popup, id: "popup-id-1", ownOrigin: ORIGIN, waitMs: 5000 })).toBe(true);
    expect(taken).toEqual([SIGNIN]);
    expect(popup.closed).toBe(true);
    expect(tab.sent).toEqual([{ type: "overblast-return-taken", id: "popup-id-1" }]);
  });

  it("carries on by itself when no tab takes it", async () => {
    const b = bus();
    listenForHandoff({ channel: b.open(), ownOrigin: ORIGIN, take: () => false });
    const popup = b.open();
    const started = Date.now();
    expect(await handOff(SIGNIN, { channel: popup, id: "popup-id-2", ownOrigin: ORIGIN, waitMs: 30 })).toBe(false);
    expect(Date.now() - started).toBeGreaterThanOrEqual(25);
    expect(popup.closed).toBe(true);
  });

  it("a tab ignores a return posted from another origin, and never answers it", async () => {
    const b = bus();
    const tab = b.open();
    const take = vi.fn(() => true);
    listenForHandoff({ channel: tab, ownOrigin: ORIGIN, take });
    const foreign = b.open(ELSEWHERE);
    expect(await handOff(SIGNIN, { channel: foreign, id: "foreign-id-1", ownOrigin: ELSEWHERE, waitMs: 30 })).toBe(false);
    expect(take).not.toHaveBeenCalled();
    expect(tab.sent).toEqual([]);
  });

  it("the returning window ignores an answer from another origin, or for another id", async () => {
    const b = bus();
    const popup = b.open();
    const impostor = b.open(ELSEWHERE);
    const stray = b.open();
    const waiting = handOff(SIGNIN, { channel: popup, id: "popup-id-3", ownOrigin: ORIGIN, waitMs: 40 });
    impostor.postMessage({ type: "overblast-return-taken", id: "popup-id-3" });
    stray.postMessage({ type: "overblast-return-taken", id: "someone-else" });
    expect(await waiting).toBe(false);
  });

  it("a stopped listener hears nothing more", async () => {
    const b = bus();
    const tab = b.open();
    const take = vi.fn(() => true);
    const stop = listenForHandoff({ channel: tab, ownOrigin: ORIGIN, take });
    stop();
    expect(tab.closed).toBe(true);
    expect(await handOff(SIGNIN, { channel: b.open(), id: "popup-id-4", ownOrigin: ORIGIN, waitMs: 20 })).toBe(false);
    expect(take).not.toHaveBeenCalled();
  });
});

// ── The two halves, in the real store ────────────────────────────────────────────────────────────

const fake = {
  settingsValue: { selected: "auto" } as Record<string, unknown>,
  handles: [] as unknown[],
  sealed: new Map<string, string>(),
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
    return "password";
  },
  passkeyPossible: () => false,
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

const {
  activateError,
  activateFacts,
  activateOpen,
  handOffOverblastReturn,
  listenForOverblastReturns,
  resetActivateBrain,
  resumeOverblastConnect,
  startOverblastSignIn,
} = await import("../src/state/activate-brain.js");
const { OVERBLAST_SESSION_SECRET, overblastSignedIn, resetOverblastAccount } = await import(
  "../src/state/overblast-account.js"
);

let seen: string[] = [];

function worker(): typeof globalThis.fetch {
  const routes: Record<string, unknown> = {
    "POST /v1/app-connect/token": { sessionToken: SESSION, sessionId: "s1", uid: "u1", email: "b@example.com", name: "B" },
    "POST /auth/access-token": { token: "eyJ.header.signature", expiresIn: 3600 },
    "POST /v1/session-token": { token: "eyJ.session.signature", expiresAt: Math.floor(Date.now() / 1000) + 3600, computers: {} },
    "GET /api/account/workspaces": { workspaces: [{ id: "ws-a", name: "My agents", role: "owner", status: "active" }] },
    "GET /api/computers/ws-a/ai-credits": { computerId: "ws-a", aiCreditsBalanceCents: { workspace: 0, account: 0, total: 0 }, aiCreditPacks: [], currency: "eur" },
    "GET /api/computers/ws-a/compute-usage": { plan: "overblast", paid: true },
    "GET /v1/addons/allowance": { features: [] },
  };
  return vi.fn(async (url: string, init?: RequestInit) => {
    const key = `${(init?.method ?? "GET").toUpperCase()} ${new URL(url).pathname}`;
    seen.push(key);
    const body = routes[key];
    if (body === undefined) return { ok: false, status: 404, text: async () => JSON.stringify({ error: `no route for ${key}` }) };
    return { ok: true, status: 200, json: async () => body, text: async () => JSON.stringify(body) };
  }) as unknown as typeof globalThis.fetch;
}

/** Start a sign-in the way the button does, and answer the `state` it issued. */
async function signInStarted(): Promise<string> {
  expect(await startOverblastSignIn()).toContain("/connect-app?");
  const pending = readPending(store.get(CONNECT_PENDING_KEY));
  expect(pending).not.toBeNull();
  return pending!.state;
}

beforeEach(() => {
  store.clear();
  seen = [];
  resetActivateBrain();
  resetOverblastAccount();
  fake.sealed.clear();
  fake.vault.unlocked = true;
  vi.stubGlobal("location", { origin: ORIGIN, href: `${ORIGIN}/app` });
  vi.stubGlobal("fetch", worker());
});

afterEach(() => {
  resetActivateBrain();
  resetOverblastAccount();
  vi.unstubAllGlobals();
});

describe("a tab is waiting: the returning window hands over and closes", () => {
  it("names the waiting tab on the pending sign-in only while it listens", async () => {
    await signInStarted();
    expect(readPending(store.get(CONNECT_PENDING_KEY))?.tab).toBeUndefined();
    const b = bus();
    listenForOverblastReturns(b.open());
    await signInStarted();
    expect(readPending(store.get(CONNECT_PENDING_KEY))?.tab).toMatch(/^[A-Za-z0-9_-]{8,64}$/);
  });

  it("the code is redeemed in the WAITING tab, which opens on the next step; the window closes", async () => {
    const b = bus();
    listenForOverblastReturns(b.open());
    const state = await signInStarted();
    const popup = b.open();

    const handed = await handOffOverblastReturn(`${REDIRECT}?code=c1&state=${state}`, popup, 1000);
    expect(handed).toBe(true);
    expect(popup.closed).toBe(true);

    // The waiting tab took it: the modal is open there and the code was spent there, once.
    expect(activateOpen.value).toBe(true);
    await vi.waitFor(() => expect(overblastSignedIn.value).toBe(true));
    expect(seen.filter((k) => k === "POST /v1/app-connect/token")).toHaveLength(1);
    await vi.waitFor(() => expect(activateFacts.value.workspaceId).toBe("ws-a"));
    // The session went into this tab's vault, and the verifier is spent.
    expect(fake.sealed.get(OVERBLAST_SESSION_SECRET)).toBe(SESSION);
    expect(store.has(CONNECT_PENDING_KEY)).toBe(false);
  });

  it("the code crosses the channel and nothing else: no session, no token, no URL", async () => {
    const b = bus();
    listenForOverblastReturns(b.open());
    const state = await signInStarted();
    const popup = b.open();
    await handOffOverblastReturn(`${REDIRECT}?code=c1&state=${state}`, popup, 1000);
    expect(popup.sent).toHaveLength(1);
    const message = popup.sent[0] as { type: string; id: string; back: unknown };
    expect(message.type).toBe("overblast-return");
    expect(message.back).toEqual({ kind: "signin", code: "c1", state });
    expect(JSON.stringify(message)).not.toContain("obs_");
    expect(JSON.stringify(message)).not.toContain("http");
    // Let the waiting tab finish, so nothing of this sign-in is still in flight for the next test.
    await vi.waitFor(() => expect(activateFacts.value.workspaceId).toBe("ws-a"));
  });

  it("a refusal is shown in the waiting tab, and the window closes", async () => {
    const b = bus();
    listenForOverblastReturns(b.open());
    await signInStarted();
    const handed = await handOffOverblastReturn(
      `${REDIRECT}?error=access_denied&error_description=You+said+no`,
      b.open(),
      1000,
    );
    expect(handed).toBe(true);
    expect(activateOpen.value).toBe(true);
    expect(activateError.value).toBe("You said no");
    expect(seen).not.toContain("POST /v1/app-connect/token");
  });

  it("a checkout's return is taken by a signed-in tab, which re-reads the wallet", async () => {
    fake.sealed.set(OVERBLAST_SESSION_SECRET, SESSION);
    const b = bus();
    listenForOverblastReturns(b.open());
    // Signed in (the session is read out of the open vault), and never having started a sign-in.
    const { loadOverblastSession } = await import("../src/state/overblast-account.js");
    await loadOverblastSession();
    expect(await handOffOverblastReturn(`${REDIRECT}?credits=1`, b.open(), 1000)).toBe(true);
    await vi.waitFor(() => expect(seen).toContain("GET /api/computers/ws-a/ai-credits"));
  });
});

describe("nobody is waiting: the window finishes the sign-in itself, as before", () => {
  it("does not even wait when no tab was named (a phone's full-page redirect, the landing)", async () => {
    // Started by a tab that was not listening.
    const state = await signInStarted();
    const popup = bus().open();
    const started = Date.now();
    expect(await handOffOverblastReturn(`${REDIRECT}?code=c1&state=${state}`, popup, 5000)).toBe(false);
    expect(Date.now() - started).toBeLessThan(1000);
    expect(popup.sent).toEqual([]);
    // And the current behaviour stands: this window redeems it.
    await resumeOverblastConnect(`${REDIRECT}?code=c1&state=${state}`);
    expect(overblastSignedIn.value).toBe(true);
    expect(seen.filter((k) => k === "POST /v1/app-connect/token")).toHaveLength(1);
  });

  it("carries on when the named tab is gone (closed, or reloaded under a new id)", async () => {
    const b = bus();
    const stop = listenForOverblastReturns(b.open());
    const state = await signInStarted();
    stop();
    expect(await handOffOverblastReturn(`${REDIRECT}?code=c1&state=${state}`, b.open(), 40)).toBe(false);
    expect(seen).not.toContain("POST /v1/app-connect/token");
  });

  it("a tab never takes a sign-in it did not start, even while listening", async () => {
    const b = bus();
    listenForOverblastReturns(b.open());
    const state = await signInStarted();
    // Another tab of this browser started a sign-in since, and the pending record is now ITS.
    const pending = readPending(store.get(CONNECT_PENDING_KEY))!;
    store.set(CONNECT_PENDING_KEY, JSON.stringify({ ...pending, tab: "another-tab-id" }));
    expect(await handOffOverblastReturn(`${REDIRECT}?code=c1&state=${state}`, b.open(), 40)).toBe(false);
    expect(activateOpen.value).toBe(false);
    expect(seen).not.toContain("POST /v1/app-connect/token");
  });

  it("does not offer a code whose state this browser never issued", async () => {
    const b = bus();
    listenForOverblastReturns(b.open());
    await signInStarted();
    const popup = b.open();
    expect(await handOffOverblastReturn(`${REDIRECT}?code=c1&state=not-ours`, popup, 1000)).toBe(false);
    expect(popup.sent).toEqual([]);
  });

  it("a tab of another origin cannot take the return", async () => {
    const b = bus();
    listenForOverblastReturns(b.open());
    const state = await signInStarted();
    const popup = b.open();
    // An impostor answers "mine" for every return it sees, from its own origin.
    const impostor = b.open(ELSEWHERE);
    impostor.addEventListener("message", (event) => {
      const id = (event.data as { id?: string }).id;
      impostor.postMessage({ type: "overblast-return-taken", id });
    });
    // The real tab has gone, so only the impostor could answer.
    resetActivateBrain();
    expect(await handOffOverblastReturn(`${REDIRECT}?code=c1&state=${state}`, popup, 40)).toBe(false);
  });

  it("is nothing at all on any other address, and without a channel", async () => {
    expect(await handOffOverblastReturn(`${ORIGIN}/app?code=c1&state=s`, bus().open(), 40)).toBe(false);
    expect(await handOffOverblastReturn(REDIRECT, bus().open(), 40)).toBe(false);
    const b = bus();
    listenForOverblastReturns(b.open());
    const state = await signInStarted();
    expect(await handOffOverblastReturn(`${REDIRECT}?code=c1&state=${state}`, null, 40)).toBe(false);
    // A browser with no BroadcastChannel listens to nothing and names no tab.
    vi.stubGlobal("BroadcastChannel", undefined);
    resetActivateBrain();
    listenForOverblastReturns();
    await signInStarted();
    expect(readPending(store.get(CONNECT_PENDING_KEY))?.tab).toBeUndefined();
  });
});

describe("where the two halves are called from", () => {
  const main = readFileSync(new URL("../src/main.ts", import.meta.url), "utf8");
  const app = readFileSync(new URL("../src/App.vue", import.meta.url), "utf8");

  it("main.ts offers the return BEFORE mounting anything, and closes the window when it was taken", () => {
    const offer = main.indexOf("await handOffOverblastReturn()");
    const mount = main.indexOf('createApp(Root).mount("#app")');
    expect(offer).toBeGreaterThan(-1);
    expect(mount).toBeGreaterThan(offer);
    expect(main).toContain("window.close()");
    expect(main).toContain("closeHandedOff();\n    return;");
  });

  it("App.vue listens for the return from its mount", () => {
    expect(app).toContain("teardown.push(listenForOverblastReturns());");
  });

  it("the sign-in window is still opened without an opener", () => {
    const state = readFileSync(new URL("../src/state/activate-brain.ts", import.meta.url), "utf8");
    expect(state).toContain('window.open(target, "_blank", "noopener,noreferrer")');
  });
});
