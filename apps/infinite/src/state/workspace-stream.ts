/**
 * LIVE BILLING, WIRED — the workspace socket and the focus refresh, for the life of the app.
 *
 * The transport and its rules are `lib/workspace-stream.ts`; this is where they meet the stores. The
 * stream runs while this browser is SIGNED IN to Overblast AND a workspace is chosen
 * (`activateWorkspaceId`, which whichever pane read the facts set), and it follows both: a sign-out
 * closes it, a different workspace starts it over. A move on the socket re-reads the wallet and the
 * plan through `refreshWorkspaceWallet`, the same quiet read the answers and the purchase watch use.
 *
 * THE NETS, because the socket is not always there to catch anything: an older worker has no browser
 * door, a member session is refused the `workspace` channel, and a laptop lid closes. So:
 *
 *   - a refresh when the tab is FOCUSED or comes back VISIBLE, at most once every twenty seconds,
 *     whatever the socket is doing (the contract's "refresh-on-focus/resume");
 *   - a page hidden for five minutes lets the socket go and reopens it when it is looked at again
 *     (the protocol's "backgrounded app: the socket dies"), which is also a reconnect and therefore a
 *     refresh of its own;
 *   - the post-purchase poll, which lives beside `buyCredits` in `state/activate-brain.ts`.
 *
 * THE DEVICE ID IS PER TAB (sessionStorage). The worker keeps one live socket per workspace per
 * device id and evicts the older one, so two tabs sharing a localStorage id would take turns evicting
 * each other, and an evicted tab (correctly) never reconnects. A per-tab id survives a reload, which
 * is the case the cap-and-evict rule is for: a reloaded tab supersedes its own dead socket.
 */
import { watch } from "vue";
import { relayOrigin } from "../mac/config.js";
import {
  FOCUS_REFRESH_MS,
  createThrottle,
  createWorkspaceStream,
  type StreamSocketCtor,
  type WorkspaceStream,
} from "../lib/workspace-stream.js";
import { activateWorkspaceCents, activateWorkspaceId, refreshWorkspaceWallet } from "./activate-brain.js";
import { overblastSessionJwt, overblastSignedIn } from "./overblast-account.js";

/** Where this tab's stream id is kept. Not a secret: it names a connection, not a person. */
export const STREAM_DEVICE_KEY = "00.infinite.streamDevice";
/** How long a hidden page keeps its socket before letting it go. */
export const HIDDEN_CLOSE_MS = 5 * 60_000;

let memoryDevice: string | null = null;

/** This tab's stable stream id: sessionStorage when it will keep one, memory otherwise. */
export function streamDeviceId(): string {
  try {
    const kept = sessionStorage.getItem(STREAM_DEVICE_KEY);
    if (kept) return kept;
    const fresh = memoryDevice ?? newId();
    sessionStorage.setItem(STREAM_DEVICE_KEY, fresh);
    memoryDevice = fresh;
    return fresh;
  } catch {
    memoryDevice ??= newId();
    return memoryDevice;
  }
}

function newId(): string {
  if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") return crypto.randomUUID();
  return `mini-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
}

let stream: WorkspaceStream | null = null;

/** The stream this app holds, for the test and for a debugging console. Null before the watch starts. */
export function workspaceStream(): WorkspaceStream | null {
  return stream;
}

export interface WorkspaceLiveOptions {
  /** Injected by the tests; the default is the browser's own. */
  WebSocket?: StreamSocketCtor;
  /** The event targets the focus refresh listens on. Default: `window` and `document`. */
  win?: Pick<Window, "addEventListener" | "removeEventListener"> | null;
  doc?: (Pick<Document, "addEventListener" | "removeEventListener"> & { readonly hidden: boolean }) | null;
  now?(): number;
}

/**
 * Start the live billing for the life of the app. Returns the teardown, which App.vue keeps with the
 * others. Calling it twice replaces the first.
 */
export function startWorkspaceLive(opts: WorkspaceLiveOptions = {}): () => void {
  stream?.stop();
  const live = createWorkspaceStream({
    origin: () => relayOrigin(),
    token: () => overblastSessionJwt(),
    deviceId: streamDeviceId,
    refresh: () => void refreshWorkspaceWallet(),
    shownWorkspaceCents: () => activateWorkspaceCents.value,
    ...(opts.WebSocket ? { WebSocket: opts.WebSocket } : {}),
    ...(opts.now ? { now: opts.now } : {}),
  });
  stream = live;

  const stopWatch = watch(
    [overblastSignedIn, activateWorkspaceId] as const,
    ([signedIn, cid]) => {
      if (signedIn && cid) live.start(cid);
      else live.stop();
    },
    { immediate: true },
  );

  // THE FOCUS REFRESH: independent of the socket, throttled, and only about a workspace in hand.
  const poke = createThrottle(
    () => {
      if (overblastSignedIn.value && activateWorkspaceId.value) void refreshWorkspaceWallet();
    },
    FOCUS_REFRESH_MS,
    opts.now,
  );
  const win = opts.win === undefined ? (typeof window === "undefined" ? null : window) : opts.win;
  const doc = opts.doc === undefined ? (typeof document === "undefined" ? null : document) : opts.doc;
  let hiddenTimer: ReturnType<typeof setTimeout> | null = null;

  const onFocus = (): void => {
    poke();
  };
  const onVisibility = (): void => {
    if (doc?.hidden) {
      if (!hiddenTimer) hiddenTimer = setTimeout(() => ((hiddenTimer = null), live.pause()), HIDDEN_CLOSE_MS);
      return;
    }
    if (hiddenTimer) clearTimeout(hiddenTimer);
    hiddenTimer = null;
    live.resume();
    poke();
  };
  win?.addEventListener("focus", onFocus);
  doc?.addEventListener("visibilitychange", onVisibility);

  return () => {
    stopWatch();
    win?.removeEventListener("focus", onFocus);
    doc?.removeEventListener("visibilitychange", onVisibility);
    if (hiddenTimer) clearTimeout(hiddenTimer);
    hiddenTimer = null;
    live.stop();
    if (stream === live) stream = null;
  };
}
