/**
 * LIVE BILLING — the socket that says the money or the plan moved, and the two nets under it.
 *
 * Nothing here knows about Vue, the vault or the wallet: the store wires it (`state/workspace-stream.ts`)
 * and this file is the transport and the rules, which is what the tests drive with a fake socket.
 *
 * ── THE BROWSER DOOR ──────────────────────────────────────────────────────────────────────────
 *
 * A browser cannot set `Authorization` on a WebSocket and the protocol refuses a token in a URL, so
 * the SESSION JWT (the `/v1` one, `overblastSessionJwt`) rides as the second subprotocol,
 * `bearer.<jwt>`, beside `overblast.stream.v1`. The two non-secret headers ride the query. An older
 * worker has no such door and refuses the upgrade every time, and a browser reports a refused upgrade
 * only as a close (1006) before `open` — so repeated pre-open failures are read as "no stream here"
 * and the retry falls to a long interval rather than a loop against a host that keeps saying no.
 *
 * ── WHAT COUNTS AS "MOVED" ────────────────────────────────────────────────────────────────────
 *
 * Four fields of the element: `creditBalanceCents`, `planName`, `subscriptionStatus` and
 * `entitlementVersion` (absent reads as 0; only INEQUALITY is the signal, a lower number included).
 * The first document on a connection is a baseline, except that its balance is compared with the
 * workspace pool this browser is SHOWING, because the read that put it on screen may have raced the
 * subscribe. `sub` is sent with `since: 0`, so a reconnect cannot know what it missed while it was
 * away: every RE-connection is therefore followed by one refresh (subscribe-before-you-GET, the
 * protocol's own rule).
 *
 * The worker deliberately over-triggers, so the refresh is coalesced: the first move opens a short
 * window and everything inside it rides the one read.
 */

/** The subprotocol the worker echoes. */
export const STREAM_PROTOCOL = "overblast.stream.v1";
/** The one channel this client asks for. */
export const WORKSPACE_CHANNEL = "workspace";
/** The worker's close code for "a newer connection for this device took over": never reconnect. */
export const CLOSE_EVICTED = 4409;
/** Our own close code when the connection went silent (no frame, not even a pong). */
export const CLOSE_STALE = 4000;

/** How long a burst of moves is coalesced into one refresh. */
export const REFRESH_DEBOUNCE_MS = 500;
/** The keepalive: the protocol gives the CLIENT the ping obligation (no server heartbeat). */
export const PING_MS = 30_000;
/** No frame at all for this long (two pings unanswered, plus slack) is a dead connection. */
export const STALE_MS = 75_000;
/** Reconnect backoff: doubles from here, capped, jittered. */
export const BACKOFF_BASE_MS = 1_000;
export const BACKOFF_CAP_MS = 60_000;
/** Consecutive failures before `open` that read as "this worker has no browser door". */
export const REFUSED_AFTER = 3;
/** How long to wait between attempts once the door reads as absent. */
export const REFUSED_RETRY_MS = 15 * 60_000;

/** The focus / visibility refresh: at most once in this window. */
export const FOCUS_REFRESH_MS = 20_000;
/** The post-purchase poll: one read this often... */
export const PURCHASE_POLL_MS = 5_000;
/** ...for at most this long (a checkout is a card typed in another tab, not an instant). */
export const PURCHASE_WINDOW_MS = 5 * 60_000;

// ── Pure rules ────────────────────────────────────────────────────────────────────────────────────

/**
 * `wss://<worker>/v1/stream?computerId=<cid>&deviceId=<id>` — http becomes ws, https becomes wss.
 * Empty when there is no worker origin or no workspace, which the stream reads as "nothing to open".
 */
export function streamUrl(origin: string, cid: string, deviceId: string): string {
  if (!origin || !cid) return "";
  try {
    const url = new URL("/v1/stream", origin);
    if (url.protocol === "https:") url.protocol = "wss:";
    else if (url.protocol === "http:") url.protocol = "ws:";
    else return "";
    url.searchParams.set("computerId", cid);
    url.searchParams.set("deviceId", deviceId);
    return url.toString();
  } catch {
    return "";
  }
}

/** The four billing fields of a `workspace` element, or null for a document that is not one. */
export interface BillingSnapshot {
  balanceCents: number | null;
  planName: string | null;
  subscriptionStatus: string | null;
  /** Absent on an older worker, or before the first bump: read as 0. */
  entitlementVersion: number;
}

export function billingSnapshot(doc: unknown): BillingSnapshot | null {
  if (!doc || typeof doc !== "object" || Array.isArray(doc)) return null;
  const o = doc as Record<string, unknown>;
  const num = (v: unknown): number | null => (typeof v === "number" && Number.isFinite(v) ? v : null);
  const str = (v: unknown): string | null => (typeof v === "string" ? v : null);
  return {
    balanceCents: num(o.creditBalanceCents),
    planName: str(o.planName),
    subscriptionStatus: str(o.subscriptionStatus),
    entitlementVersion: num(o.entitlementVersion) ?? 0,
  };
}

/** Inequality on any of the four, never order: a lower `entitlementVersion` is a change too. */
export function billingMoved(before: BillingSnapshot, after: BillingSnapshot): boolean {
  return (
    before.balanceCents !== after.balanceCents ||
    before.planName !== after.planName ||
    before.subscriptionStatus !== after.subscriptionStatus ||
    before.entitlementVersion !== after.entitlementVersion
  );
}

/**
 * The wait before reconnect attempt `attempt` (0-based): `base * 2^attempt`, capped, then jittered
 * into its upper half so a fleet of tabs dropped by one deploy does not come back in one instant.
 */
export function backoffDelay(attempt: number, random: () => number = Math.random): number {
  const ceiling = Math.min(BACKOFF_CAP_MS, BACKOFF_BASE_MS * 2 ** Math.max(0, Math.min(attempt, 16)));
  return Math.round(ceiling / 2 + random() * (ceiling / 2));
}

// ── The socket ────────────────────────────────────────────────────────────────────────────────────

/** As much of the browser's WebSocket as this client touches — the seam the tests fill. */
export interface StreamSocket {
  readonly readyState: number;
  onopen: ((ev: unknown) => void) | null;
  onmessage: ((ev: { data: unknown }) => void) | null;
  onclose: ((ev: { code: number }) => void) | null;
  onerror: ((ev: unknown) => void) | null;
  send(data: string): void;
  close(code?: number, reason?: string): void;
}

export type StreamSocketCtor = new (url: string, protocols: string[]) => StreamSocket;

/**
 * Where the stream stands. The last three are TERMINAL for the workspace in hand: nothing reconnects
 * until `stop()` and a fresh `start()` (a sign-out, a different workspace, a reload).
 *
 *   idle        never started, or stopped
 *   connecting  a socket is being opened
 *   live        hello received, `workspace` subscribed
 *   waiting     between attempts (backoff)
 *   refused     the upgrade keeps failing before `open`: retrying at the long interval
 *   paused      closed on purpose while the page is hidden; `resume()` reopens it
 *   evicted     4409 / `evicted`: another connection for this device took over
 *   forbidden   `forbidden_channel`: a member session, which the focus refresh and polls cover
 *   unsupported this worker cannot deliver `workspace`, or this build has no worker to ask
 */
export type StreamState =
  | "idle"
  | "connecting"
  | "live"
  | "waiting"
  | "refused"
  | "paused"
  | "evicted"
  | "forbidden"
  | "unsupported";

const TERMINAL: ReadonlySet<StreamState> = new Set(["evicted", "forbidden", "unsupported"]);

export interface WorkspaceStreamOptions {
  /** The worker origin (`relayOrigin()`); empty means there is none. */
  origin(): string;
  /** The SESSION JWT for `/v1`. A throw is a failed attempt, retried with backoff. */
  token(): Promise<string>;
  /** A stable id for this client (one live socket per workspace per device id). */
  deviceId(): string;
  /** The billing moved: re-read the wallet and the plan. Called at most once per debounce window. */
  refresh(): void;
  /** The workspace pool this browser is showing, in cents, or null while nothing has been read. */
  shownWorkspaceCents?(): number | null;
  /** Injected by the tests; the default is the browser's own. */
  WebSocket?: StreamSocketCtor;
  random?(): number;
  now?(): number;
}

export interface WorkspaceStream {
  /** Open (or keep) the stream for `cid`. A different workspace starts over; the same one is a no-op. */
  start(cid: string): void;
  /** Close everything and forget the workspace, including a terminal state. */
  stop(): void;
  /** Close the socket but keep the workspace, for a hidden page. Terminal states are left alone. */
  pause(): void;
  /** Reopen after `pause()`; a no-op in any other state. */
  resume(): void;
  readonly state: StreamState;
  readonly workspaceId: string | null;
}

export function createWorkspaceStream(opts: WorkspaceStreamOptions): WorkspaceStream {
  const now = opts.now ?? (() => Date.now());
  const random = opts.random ?? Math.random;
  let state: StreamState = "idle";
  let cid: string | null = null;
  let socket: StreamSocket | null = null;
  /** Bumped on every open and every stop, so a late callback from an old socket changes nothing. */
  let generation = 0;
  /** Reconnect attempts since the last successful open. */
  let attempt = 0;
  /** Consecutive attempts that failed before `open`. */
  let preOpenFailures = 0;
  /** True once this workspace has had one live connection: every later one refreshes on arrival. */
  let hadConnection = false;
  let baseline: BillingSnapshot | null = null;
  let lastFrameAt = 0;
  let retryTimer: ReturnType<typeof setTimeout> | null = null;
  let pingTimer: ReturnType<typeof setInterval> | null = null;
  let refreshTimer: ReturnType<typeof setTimeout> | null = null;

  function scheduleRefresh(): void {
    if (refreshTimer) return;
    refreshTimer = setTimeout(() => {
      refreshTimer = null;
      opts.refresh();
    }, REFRESH_DEBOUNCE_MS);
  }

  function clearTimers(): void {
    if (retryTimer) clearTimeout(retryTimer);
    retryTimer = null;
    if (pingTimer) clearInterval(pingTimer);
    pingTimer = null;
  }

  /** Drop the socket without letting its own close handler schedule anything. */
  function dropSocket(code = 1000, reason = ""): void {
    const s = socket;
    socket = null;
    generation++;
    clearTimers();
    if (!s) return;
    s.onopen = s.onmessage = s.onerror = null;
    s.onclose = null;
    try {
      s.close(code, reason);
    } catch {
      /* already closed */
    }
  }

  function settle(final: StreamState): void {
    dropSocket();
    state = final;
  }

  function retryIn(ms: number, as: StreamState): void {
    state = as;
    retryTimer = setTimeout(() => {
      retryTimer = null;
      void connect();
    }, ms);
  }

  function send(frame: Record<string, unknown>): void {
    try {
      socket?.send(JSON.stringify(frame));
    } catch {
      /* a socket that will not take a frame is about to close, and the close is handled */
    }
  }

  function subscribe(): void {
    send({ t: "sub", channels: [WORKSPACE_CHANNEL], since: 0 });
  }

  function onDoc(doc: unknown): void {
    const snap = billingSnapshot(doc);
    if (!snap) return;
    const before = baseline;
    baseline = snap;
    if (before) {
      if (billingMoved(before, snap)) scheduleRefresh();
      return;
    }
    // The first document on this connection: a baseline, unless the balance on screen disagrees.
    const shown = opts.shownWorkspaceCents?.() ?? null;
    if (shown !== null && snap.balanceCents !== null && shown !== snap.balanceCents) scheduleRefresh();
  }

  function onFrame(raw: unknown): void {
    lastFrameAt = now();
    let frame: Record<string, unknown>;
    try {
      const parsed = JSON.parse(typeof raw === "string" ? raw : String(raw)) as unknown;
      if (!parsed || typeof parsed !== "object") return;
      frame = parsed as Record<string, unknown>;
    } catch {
      return;
    }
    switch (frame.t) {
      case "hello": {
        const channels = frame.channels;
        // Capability discovery: a worker that says what it delivers and leaves `workspace` out
        // would accept nothing useful from us. A worker that predates the list is simply asked.
        if (Array.isArray(channels) && !channels.includes(WORKSPACE_CHANNEL)) {
          settle("unsupported");
          return;
        }
        subscribe();
        state = "live";
        if (hadConnection) scheduleRefresh();
        hadConnection = true;
        return;
      }
      case "event":
        if (frame.channel === WORKSPACE_CHANNEL && frame.op === "upsert") onDoc(frame.doc);
        return;
      case "reset":
        // The resume window was exceeded: re-sub (staying live), then re-read.
        baseline = null;
        subscribe();
        scheduleRefresh();
        return;
      case "evicted":
        settle("evicted");
        return;
      case "error":
        if (frame.code === "forbidden_channel") settle("forbidden");
        else if (frame.code === "unknown_channel") settle("unsupported");
        else if (frame.code === "bad_since") {
          subscribe();
          scheduleRefresh();
        }
        return;
      default:
        return; // `pong`, and anything a newer worker says that this build does not read
    }
  }

  async function connect(): Promise<void> {
    if (!cid) return;
    const mine = ++generation;
    state = "connecting";
    const Ctor =
      opts.WebSocket ??
      (typeof WebSocket === "undefined" ? undefined : (WebSocket as unknown as StreamSocketCtor));
    const url = streamUrl(opts.origin(), cid, opts.deviceId());
    if (!url || !Ctor) {
      settle("unsupported");
      return;
    }
    let jwt: string;
    try {
      jwt = await opts.token();
    } catch {
      if (mine !== generation) return;
      retryIn(backoffDelay(attempt++, random), "waiting");
      return;
    }
    if (mine !== generation) return; // stopped, paused or restarted while the token was minted
    let s: StreamSocket;
    try {
      s = new Ctor(url, [STREAM_PROTOCOL, `bearer.${jwt}`]);
    } catch {
      retryIn(backoffDelay(attempt++, random), "waiting");
      return;
    }
    socket = s;
    baseline = null;
    let opened = false;
    s.onopen = () => {
      if (mine !== generation) return;
      opened = true;
      attempt = 0;
      preOpenFailures = 0;
      lastFrameAt = now();
      pingTimer = setInterval(() => {
        if (now() - lastFrameAt > STALE_MS) {
          // Silent for two pings: a half-open TCP connection the browser has not noticed.
          socket?.close(CLOSE_STALE, "stale");
          return;
        }
        send({ t: "ping" });
      }, PING_MS);
    };
    s.onmessage = (ev) => {
      if (mine !== generation) return;
      onFrame(ev.data);
    };
    s.onerror = () => {
      /* the close that follows is where this is handled */
    };
    s.onclose = (ev) => {
      if (mine !== generation) return;
      socket = null;
      clearTimers();
      if (ev.code === CLOSE_EVICTED) {
        state = "evicted";
        return;
      }
      if (!opened) {
        preOpenFailures++;
        if (preOpenFailures >= REFUSED_AFTER) {
          retryIn(REFUSED_RETRY_MS, "refused");
          return;
        }
      }
      retryIn(backoffDelay(attempt++, random), "waiting");
    };
  }

  function stop(): void {
    dropSocket();
    if (refreshTimer) clearTimeout(refreshTimer);
    refreshTimer = null;
    cid = null;
    state = "idle";
    attempt = 0;
    preOpenFailures = 0;
    hadConnection = false;
    baseline = null;
  }

  return {
    get state() {
      return state;
    },
    get workspaceId() {
      return cid;
    },
    start(next: string): void {
      if (!next) return;
      if (cid === next && state !== "idle") return;
      stop();
      cid = next;
      void connect();
    },
    stop,
    pause(): void {
      if (!cid || TERMINAL.has(state) || state === "paused") return;
      dropSocket();
      state = "paused";
    },
    resume(): void {
      if (state !== "paused" || !cid) return;
      attempt = 0;
      void connect();
    },
  };
}

// ── The nets under it ─────────────────────────────────────────────────────────────────────────────

/**
 * A LEADING-EDGE THROTTLE for the focus and visibility refresh.
 *
 * `focus` and `visibilitychange` usually fire together, and a person flicking between tabs fires
 * them a dozen times a minute; the first one inside the window reads, the rest are dropped rather than
 * queued (a queued read would land in a tab that has since gone away again).
 */
export function createThrottle(
  fn: () => void,
  gapMs: number = FOCUS_REFRESH_MS,
  now: () => number = () => Date.now(),
): () => boolean {
  let last = Number.NEGATIVE_INFINITY;
  return () => {
    const t = now();
    if (t - last < gapMs) return false;
    last = t;
    fn();
    return true;
  };
}

export interface PurchaseWatchOptions {
  /** One read of the balance the checkout will move. A throw is a missed tick, not the end. */
  read(): Promise<number>;
  /** The balance when the checkout opened. */
  before: number;
  /** The balance moved: `after` is what the read saw. The watch has already stopped. */
  onLanded(after: number): void;
  intervalMs?: number;
  windowMs?: number;
  now?(): number;
}

/**
 * THE ORIGINAL TAB, WATCHING FOR THE MONEY (`packages/web-vue/src/cloud-credits.ts::topUpCredits`).
 *
 * The checkout opens in another tab and comes back to `/connect/overblast` THERE, so the tab that
 * pressed "buy" would keep yesterday's figure until the socket said otherwise — and an older worker,
 * a member session or a refused door never says it. So this reads the balance every few seconds, one
 * read at a time (a chained timer, never an interval that could stack two), stops the moment the
 * balance is anything but what it was, and gives up after its window. Returns the stop function.
 */
export function watchPurchase(opts: PurchaseWatchOptions): () => void {
  const intervalMs = opts.intervalMs ?? PURCHASE_POLL_MS;
  const windowMs = opts.windowMs ?? PURCHASE_WINDOW_MS;
  const now = opts.now ?? (() => Date.now());
  const deadline = now() + windowMs;
  let stopped = false;
  let timer: ReturnType<typeof setTimeout> | null = null;

  function stop(): void {
    stopped = true;
    if (timer) clearTimeout(timer);
    timer = null;
  }

  function next(): void {
    if (stopped) return;
    if (now() + intervalMs > deadline) {
      stop();
      return;
    }
    timer = setTimeout(() => {
      timer = null;
      void tick();
    }, intervalMs);
  }

  async function tick(): Promise<void> {
    if (stopped) return;
    let after: number | null = null;
    try {
      after = await opts.read();
    } catch {
      after = null; // transient: keep watching until the deadline
    }
    if (stopped) return;
    if (after !== null && after !== opts.before) {
      stop();
      opts.onLanded(after);
      return;
    }
    next();
  }

  next();
  return stop;
}
