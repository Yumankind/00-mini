/**
 * LIVE BILLING, THE TRANSPORT — `lib/workspace-stream.ts` against a fake socket and fake clocks.
 *
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  BACKOFF_CAP_MS,
  CLOSE_EVICTED,
  FOCUS_REFRESH_MS,
  PING_MS,
  PURCHASE_POLL_MS,
  PURCHASE_WINDOW_MS,
  REFRESH_DEBOUNCE_MS,
  REFUSED_AFTER,
  REFUSED_RETRY_MS,
  STALE_MS,
  STREAM_PROTOCOL,
  backoffDelay,
  billingMoved,
  billingSnapshot,
  createThrottle,
  createWorkspaceStream,
  streamUrl,
  watchPurchase,
  type StreamSocket,
  type WorkspaceStream,
} from "../src/lib/workspace-stream.js";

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
  send(data: string): void {
    this.sent.push(JSON.parse(data) as Record<string, unknown>);
  }
  /** The client closing: a browser reports its own close through `onclose` too. */
  close(code = 1000): void {
    if (this.closedWith !== null) return;
    this.closedWith = code;
    this.readyState = 3;
    this.onclose?.({ code });
  }
  // What the server does:
  open(): void {
    this.readyState = 1;
    this.onopen?.({});
  }
  frame(obj: Record<string, unknown>): void {
    this.onmessage?.({ data: JSON.stringify(obj) });
  }
  hello(channels?: string[]): void {
    this.frame({ t: "hello", cursor: 10, ...(channels ? { channels } : {}) });
  }
  doc(doc: Record<string, unknown>, channel = "workspace"): void {
    this.frame({ t: "event", channel, id: "ws-a", cursor: 11, op: "upsert", doc });
  }
  /** The server (or the network) ending it. 1006 before `open` is a refused upgrade. */
  drop(code: number): void {
    if (this.closedWith !== null) return;
    this.closedWith = code;
    this.readyState = 3;
    this.onclose?.({ code });
  }
}

const last = (): FakeSocket => FakeSocket.made[FakeSocket.made.length - 1] as FakeSocket;
const flush = async (): Promise<void> => void (await vi.advanceTimersByTimeAsync(0));

const WORKER = "https://brain.deployd.network";
const DOC = { id: "ws-a", creditBalanceCents: 250, planName: "overblast", subscriptionStatus: "active" };

let refreshes = 0;
let shown: number | null = 250;
let tokens: (() => Promise<string>) | null = null;

function make(): WorkspaceStream {
  return createWorkspaceStream({
    origin: () => WORKER,
    token: () => (tokens ? tokens() : Promise.resolve("eyJ.session.sig")),
    deviceId: () => "dev-1",
    refresh: () => void refreshes++,
    shownWorkspaceCents: () => shown,
    WebSocket: FakeSocket,
    random: () => 0.5,
  });
}

/** A stream that is live: opened, hello'd, subscribed. */
async function live(): Promise<WorkspaceStream> {
  const s = make();
  s.start("ws-a");
  await flush();
  last().open();
  last().hello(["workspace", "conversations"]);
  return s;
}

beforeEach(() => {
  vi.useFakeTimers();
  FakeSocket.made = [];
  refreshes = 0;
  shown = 250;
  tokens = null;
});

afterEach(() => {
  vi.useRealTimers();
});

// ── The pure rules ────────────────────────────────────────────────────────────────────────────────

describe("the door's address", () => {
  it("turns the worker origin into its socket origin, with the two non-secret headers in the query", () => {
    expect(streamUrl(WORKER, "ws-a", "dev-1")).toBe("wss://brain.deployd.network/v1/stream?computerId=ws-a&deviceId=dev-1");
    expect(streamUrl("http://127.0.0.1:8787", "ws a", "d")).toBe("ws://127.0.0.1:8787/v1/stream?computerId=ws+a&deviceId=d");
  });

  it("has no address without a worker or a workspace", () => {
    expect(streamUrl("", "ws-a", "d")).toBe("");
    expect(streamUrl(WORKER, "", "d")).toBe("");
    expect(streamUrl("not a url", "ws-a", "d")).toBe("");
  });
});

describe("what counts as the billing moving", () => {
  const base = billingSnapshot(DOC)!;

  it("reads the four fields, and an absent counter as 0", () => {
    expect(base).toEqual({ balanceCents: 250, planName: "overblast", subscriptionStatus: "active", entitlementVersion: 0 });
    expect(billingSnapshot(null)).toBeNull();
    expect(billingSnapshot([1])).toBeNull();
  });

  it("is inequality on any of the four, a LOWER counter included", () => {
    expect(billingMoved(base, billingSnapshot({ ...DOC })!)).toBe(false);
    expect(billingMoved(base, billingSnapshot({ ...DOC, entitlementVersion: 0 })!)).toBe(false);
    expect(billingMoved(base, billingSnapshot({ ...DOC, creditBalanceCents: 249 })!)).toBe(true);
    expect(billingMoved(base, billingSnapshot({ ...DOC, planName: "pro" })!)).toBe(true);
    expect(billingMoved(base, billingSnapshot({ ...DOC, subscriptionStatus: "canceled" })!)).toBe(true);
    const seven = billingSnapshot({ ...DOC, entitlementVersion: 7 })!;
    expect(billingMoved(base, seven)).toBe(true);
    expect(billingMoved(seven, billingSnapshot({ ...DOC, entitlementVersion: 2 })!)).toBe(true);
  });

  it("ignores every other field of the element", () => {
    expect(billingMoved(base, billingSnapshot({ ...DOC, status: "stopped", name: "Renamed" })!)).toBe(false);
  });
});

describe("the backoff", () => {
  it("doubles from a second, jittered into its upper half, and caps at a minute", () => {
    expect(backoffDelay(0, () => 0)).toBe(500);
    expect(backoffDelay(0, () => 1)).toBe(1000);
    expect(backoffDelay(3, () => 0.5)).toBe(6000);
    expect(backoffDelay(30, () => 1)).toBe(BACKOFF_CAP_MS);
    expect(backoffDelay(30, () => 0)).toBe(BACKOFF_CAP_MS / 2);
  });
});

// ── The socket ────────────────────────────────────────────────────────────────────────────────────

describe("the subscription", () => {
  it("knocks with the session JWT as a subprotocol, never in the URL, and subscribes after hello", async () => {
    const s = make();
    s.start("ws-a");
    await flush();
    const sock = last();
    expect(sock.url).toBe("wss://brain.deployd.network/v1/stream?computerId=ws-a&deviceId=dev-1");
    expect(sock.url).not.toContain("eyJ");
    expect(sock.protocols).toEqual([STREAM_PROTOCOL, "bearer.eyJ.session.sig"]);
    expect(s.state).toBe("connecting");
    sock.open();
    expect(sock.sent).toEqual([]); // nothing before hello
    sock.hello(["workspace"]);
    expect(sock.sent).toEqual([{ t: "sub", channels: ["workspace"], since: 0 }]);
    expect(s.state).toBe("live");
    s.stop();
  });

  it("subscribes to a worker whose hello predates the capability list", async () => {
    const s = make();
    s.start("ws-a");
    await flush();
    last().open();
    last().frame({ t: "hello", cursor: 1 });
    expect(last().sent).toEqual([{ t: "sub", channels: ["workspace"], since: 0 }]);
    s.stop();
  });

  it("starting the same workspace twice is one socket; a different workspace starts over", async () => {
    const s = await live();
    s.start("ws-a");
    await flush();
    expect(FakeSocket.made).toHaveLength(1);
    s.start("ws-b");
    await flush();
    expect(FakeSocket.made).toHaveLength(2);
    expect(FakeSocket.made[0]?.closedWith).toBe(1000);
    expect(last().url).toContain("computerId=ws-b");
    s.stop();
  });
});

describe("a document on the socket", () => {
  it("takes the first one as a baseline when it agrees with what is shown, and an unchanged one costs nothing", async () => {
    const s = await live();
    last().doc(DOC);
    last().doc({ ...DOC, status: "stopped" });
    last().doc({ ...DOC });
    await vi.advanceTimersByTimeAsync(REFRESH_DEBOUNCE_MS * 4);
    expect(refreshes).toBe(0);
    s.stop();
  });

  it("refreshes on the first one when its balance disagrees with the pool on screen", async () => {
    shown = 100;
    const s = await live();
    last().doc(DOC);
    await vi.advanceTimersByTimeAsync(REFRESH_DEBOUNCE_MS);
    expect(refreshes).toBe(1);
    s.stop();
  });

  it("does not guess when nothing has been shown yet", async () => {
    shown = null;
    const s = await live();
    last().doc(DOC);
    await vi.advanceTimersByTimeAsync(REFRESH_DEBOUNCE_MS);
    expect(refreshes).toBe(0);
    s.stop();
  });

  it("refreshes ONCE for a burst of moves, after the debounce and not before", async () => {
    const s = await live();
    last().doc(DOC);
    last().doc({ ...DOC, creditBalanceCents: 2250 });
    last().doc({ ...DOC, creditBalanceCents: 2250, entitlementVersion: 1 });
    last().doc({ ...DOC, creditBalanceCents: 2250, entitlementVersion: 2 });
    await vi.advanceTimersByTimeAsync(REFRESH_DEBOUNCE_MS - 1);
    expect(refreshes).toBe(0);
    await vi.advanceTimersByTimeAsync(1);
    expect(refreshes).toBe(1);
    await vi.advanceTimersByTimeAsync(REFRESH_DEBOUNCE_MS * 4);
    expect(refreshes).toBe(1);
    s.stop();
  });

  it.each([
    ["the plan", { planName: "pro" }],
    ["the subscription status", { subscriptionStatus: "past_due" }],
    ["the entitlement counter", { entitlementVersion: 3 }],
    ["the balance", { creditBalanceCents: 0 }],
  ])("refreshes when %s moves", async (_what, change) => {
    const s = await live();
    last().doc(DOC);
    last().doc({ ...DOC, ...change });
    await vi.advanceTimersByTimeAsync(REFRESH_DEBOUNCE_MS);
    expect(refreshes).toBe(1);
    s.stop();
  });

  it("ignores other channels, tombstones and frames it cannot read", async () => {
    const s = await live();
    last().doc(DOC);
    last().doc({ ...DOC, creditBalanceCents: 1 }, "todos");
    last().frame({ t: "event", channel: "workspace", id: "ws-a", cursor: 12, op: "delete" });
    last().onmessage?.({ data: "not json" });
    last().frame({ t: "pong" });
    await vi.advanceTimersByTimeAsync(REFRESH_DEBOUNCE_MS);
    expect(refreshes).toBe(0);
    expect(s.state).toBe("live");
    s.stop();
  });

  it("re-subscribes and re-reads on a reset", async () => {
    const s = await live();
    last().frame({ t: "reset" });
    expect(last().sent).toEqual([
      { t: "sub", channels: ["workspace"], since: 0 },
      { t: "sub", channels: ["workspace"], since: 0 },
    ]);
    await vi.advanceTimersByTimeAsync(REFRESH_DEBOUNCE_MS);
    expect(refreshes).toBe(1);
    s.stop();
  });
});

describe("the ways the worker says stop", () => {
  it("never reconnects after 4409", async () => {
    const s = await live();
    last().drop(CLOSE_EVICTED);
    expect(s.state).toBe("evicted");
    await vi.advanceTimersByTimeAsync(REFUSED_RETRY_MS * 2);
    expect(FakeSocket.made).toHaveLength(1);
  });

  it("never reconnects after an `evicted` frame, and closes its own end", async () => {
    const s = await live();
    const sock = last();
    sock.frame({ t: "evicted" });
    expect(s.state).toBe("evicted");
    expect(sock.closedWith).not.toBeNull();
    await vi.advanceTimersByTimeAsync(REFUSED_RETRY_MS * 2);
    expect(FakeSocket.made).toHaveLength(1);
  });

  it("closes for good on `forbidden_channel` (a member session): the focus refresh covers it", async () => {
    const s = await live();
    const sock = last();
    sock.frame({ t: "error", code: "forbidden_channel", message: "not for this session" });
    expect(s.state).toBe("forbidden");
    expect(sock.closedWith).not.toBeNull();
    await vi.advanceTimersByTimeAsync(REFUSED_RETRY_MS * 2);
    expect(FakeSocket.made).toHaveLength(1);
  });

  it("closes for good when the worker's hello does not offer `workspace`", async () => {
    const s = make();
    s.start("ws-a");
    await flush();
    last().open();
    last().hello(["todos"]);
    expect(s.state).toBe("unsupported");
    expect(last().sent).toEqual([]);
    await vi.advanceTimersByTimeAsync(REFUSED_RETRY_MS * 2);
    expect(FakeSocket.made).toHaveLength(1);
  });

  it("opens nothing on a build with no worker", async () => {
    const s = createWorkspaceStream({
      origin: () => "",
      token: async () => "t",
      deviceId: () => "d",
      refresh: () => undefined,
      WebSocket: FakeSocket,
    });
    s.start("ws-a");
    await flush();
    expect(s.state).toBe("unsupported");
    expect(FakeSocket.made).toHaveLength(0);
  });

  it("a stop is final until the next start, and a start after it is a fresh first connection", async () => {
    const s = await live();
    const sock = last();
    s.stop();
    expect(sock.closedWith).toBe(1000);
    expect(s.state).toBe("idle");
    await vi.advanceTimersByTimeAsync(BACKOFF_CAP_MS * 2);
    expect(FakeSocket.made).toHaveLength(1);
    s.start("ws-a");
    await flush();
    last().open();
    last().hello();
    await vi.advanceTimersByTimeAsync(REFRESH_DEBOUNCE_MS);
    expect(refreshes).toBe(0);
    s.stop();
  });
});

describe("reconnecting", () => {
  it("comes back after a deploy (1012) with jittered backoff, and re-reads once it is back", async () => {
    const s = await live();
    last().drop(1012);
    expect(s.state).toBe("waiting");
    await vi.advanceTimersByTimeAsync(backoffDelay(0, () => 0.5) - 1);
    expect(FakeSocket.made).toHaveLength(1);
    await vi.advanceTimersByTimeAsync(1);
    expect(FakeSocket.made).toHaveLength(2);
    last().open();
    last().hello();
    // Anything could have moved while it was away, and `since: 0` cannot say what.
    await vi.advanceTimersByTimeAsync(REFRESH_DEBOUNCE_MS);
    expect(refreshes).toBe(1);
    s.stop();
  });

  it("reads repeated refusals before `open` as no door here, and falls to the long interval", async () => {
    const s = make();
    s.start("ws-a");
    await flush();
    for (let i = 0; i < REFUSED_AFTER; i++) {
      last().drop(1006);
      if (i < REFUSED_AFTER - 1) {
        expect(s.state).toBe("waiting");
        await vi.advanceTimersByTimeAsync(BACKOFF_CAP_MS);
      }
    }
    expect(FakeSocket.made).toHaveLength(REFUSED_AFTER);
    expect(s.state).toBe("refused");
    // Not a minute later, not ten: the long interval.
    await vi.advanceTimersByTimeAsync(REFUSED_RETRY_MS - 1);
    expect(FakeSocket.made).toHaveLength(REFUSED_AFTER);
    await vi.advanceTimersByTimeAsync(1);
    expect(FakeSocket.made).toHaveLength(REFUSED_AFTER + 1);
    // And another refusal stays on it.
    last().drop(1006);
    expect(s.state).toBe("refused");
    // A door that opens at last is an ordinary stream again.
    await vi.advanceTimersByTimeAsync(REFUSED_RETRY_MS);
    last().open();
    last().hello();
    expect(s.state).toBe("live");
    last().drop(1012);
    expect(s.state).toBe("waiting");
    s.stop();
  });

  it("retries a token that could not be minted, with backoff", async () => {
    let fail = true;
    tokens = async () => {
      if (fail) throw new Error("offline");
      return "eyJ.later";
    };
    const s = make();
    s.start("ws-a");
    await flush();
    expect(s.state).toBe("waiting");
    expect(FakeSocket.made).toHaveLength(0);
    fail = false;
    await vi.advanceTimersByTimeAsync(BACKOFF_CAP_MS);
    expect(last().protocols).toEqual([STREAM_PROTOCOL, "bearer.eyJ.later"]);
    s.stop();
  });

  it("pings every thirty seconds and gives up on a connection that went silent", async () => {
    const s = await live();
    const sock = last();
    await vi.advanceTimersByTimeAsync(PING_MS);
    expect(sock.sent.at(-1)).toEqual({ t: "ping" });
    sock.frame({ t: "pong" });
    await vi.advanceTimersByTimeAsync(PING_MS);
    expect(sock.sent.filter((f) => f.t === "ping")).toHaveLength(2);
    // No frame from here on (the last was the pong, a ping ago): the first tick past STALE_MS of
    // silence closes it — 60 s of silence is still alive, 90 s is not.
    await vi.advanceTimersByTimeAsync(PING_MS);
    expect(sock.closedWith).toBeNull();
    await vi.advanceTimersByTimeAsync(PING_MS);
    expect(STALE_MS).toBeGreaterThan(PING_MS * 2);
    expect(STALE_MS).toBeLessThan(PING_MS * 3);
    expect(sock.closedWith).toBe(4000);
    expect(s.state).toBe("waiting");
    await vi.advanceTimersByTimeAsync(BACKOFF_CAP_MS);
    expect(FakeSocket.made).toHaveLength(2);
    s.stop();
  });

  it("lets go while paused and comes back, re-reading, on resume", async () => {
    const s = await live();
    const sock = last();
    s.pause();
    expect(s.state).toBe("paused");
    expect(sock.closedWith).toBe(1000);
    await vi.advanceTimersByTimeAsync(BACKOFF_CAP_MS * 2);
    expect(FakeSocket.made).toHaveLength(1);
    s.resume();
    await flush();
    expect(FakeSocket.made).toHaveLength(2);
    last().open();
    last().hello();
    await vi.advanceTimersByTimeAsync(REFRESH_DEBOUNCE_MS);
    expect(refreshes).toBe(1);
    s.stop();
  });

  it("does not resume a terminal state", async () => {
    const s = await live();
    last().drop(CLOSE_EVICTED);
    s.pause();
    s.resume();
    await flush();
    expect(s.state).toBe("evicted");
    expect(FakeSocket.made).toHaveLength(1);
  });
});

// ── The nets ──────────────────────────────────────────────────────────────────────────────────────

describe("the focus throttle", () => {
  it("runs the first poke, drops the ones inside the window, and runs again after it", () => {
    let t = 1_000_000;
    let runs = 0;
    const poke = createThrottle(() => void runs++, FOCUS_REFRESH_MS, () => t);
    expect(poke()).toBe(true);
    t += 1;
    expect(poke()).toBe(false);
    t += FOCUS_REFRESH_MS - 2;
    expect(poke()).toBe(false);
    t += 1;
    expect(poke()).toBe(true);
    expect(runs).toBe(2);
  });
});

describe("the post-purchase poll", () => {
  it("reads every few seconds and stops the moment the balance moves", async () => {
    const answers = [1250, 1250, 3250];
    let reads = 0;
    const landed: number[] = [];
    watchPurchase({
      before: 1250,
      read: async () => answers[reads++] ?? 9999,
      onLanded: (after) => landed.push(after),
    });
    await vi.advanceTimersByTimeAsync(PURCHASE_POLL_MS - 1);
    expect(reads).toBe(0);
    await vi.advanceTimersByTimeAsync(1);
    expect(reads).toBe(1);
    await vi.advanceTimersByTimeAsync(PURCHASE_POLL_MS * 2);
    expect(reads).toBe(3);
    expect(landed).toEqual([3250]);
    await vi.advanceTimersByTimeAsync(PURCHASE_WINDOW_MS);
    expect(reads).toBe(3);
  });

  it("keeps watching through a failed read, and gives up after its window", async () => {
    let reads = 0;
    const landed: number[] = [];
    watchPurchase({
      before: 500,
      read: async () => {
        reads++;
        if (reads === 2) throw new Error("offline");
        return 500;
      },
      onLanded: (after) => landed.push(after),
    });
    await vi.advanceTimersByTimeAsync(PURCHASE_WINDOW_MS);
    expect(reads).toBe(PURCHASE_WINDOW_MS / PURCHASE_POLL_MS);
    await vi.advanceTimersByTimeAsync(PURCHASE_WINDOW_MS);
    expect(reads).toBe(PURCHASE_WINDOW_MS / PURCHASE_POLL_MS);
    expect(landed).toEqual([]);
  });

  it("stops when told to, with nothing left in flight", async () => {
    let reads = 0;
    const stop = watchPurchase({ before: 1, read: async () => (reads++, 1), onLanded: () => undefined });
    await vi.advanceTimersByTimeAsync(PURCHASE_POLL_MS);
    stop();
    await vi.advanceTimersByTimeAsync(PURCHASE_WINDOW_MS);
    expect(reads).toBe(1);
  });
});
