/**
 * THE 00 MINI'S OWN OVERBLAST SIGN-IN, as rules with no network in them.
 *
 * ── WHAT IS SECRET HERE AND WHAT IS NOT ────────────────────────────────────────────────────────
 *
 * The `code_verifier` is written to `localStorage` for the length of one sign-in, and that is
 * deliberate rather than an oversight of the house rule that credentials never go there. The trip
 * ends in a DIFFERENT TAB (the console opens one, and its redirect lands there), so the two halves
 * of the flow share no `sessionStorage` and no memory; and a verifier is not a credential: it opens
 * nothing on its own, it is worth something only to whoever also holds the single-use authorization
 * code, and it is deleted the moment that code is redeemed or the half hour runs out. What the
 * redemption ANSWERS with, the `obs_` session, never goes near storage a script can read: it is
 * sealed in the vault beside the device token (`state/overblast-account.ts`).
 *
 * ── THE REDIRECT IS THIS APP'S OWN ORIGIN, NEVER A TYPED ONE ───────────────────────────────────
 *
 * `https://mini.0-0.chat/connect/overblast` and the two dev ports are what the worker has
 * registered, and a web redirect is matched by it EXACTLY, string for string. So the URI is built
 * from `location.origin` and the one path below: a literal here would be a second copy of an
 * address, and the copy that drifted would be the one that turns every sign-in into a 400.
 */

/** The client the worker registered for this browser. One spelling, used by both calls. */
export const CONNECT_CLIENT_ID = "00-mini";

/**
 * The page the console sends the browser back to, on this app's own origin.
 *
 * It is also where the credits checkout returns (`?credits=1`), for one reason: both are a trip out
 * that has to end with the modal picking the thread up, and one return page is one route to declare,
 * one entry in the worker's registration and one place that knows how to resume.
 */
export const CONNECT_RETURN_PATH = "/connect/overblast";

/** Where the half-finished sign-in is remembered. The `00.infinite.*` corner the progress uses. */
export const CONNECT_PENDING_KEY = "00.infinite.overblastConnect";

/** How long a started sign-in is worth resuming. The worker's code is shorter-lived than this. */
export const CONNECT_PENDING_MS = 30 * 60 * 1000;

/** This app's redirect URI, derived. `""` for a context with no origin, which cannot sign in. */
export function connectRedirectUri(origin: string): string {
  if (!origin) return "";
  try {
    return new URL(CONNECT_RETURN_PATH, origin).toString();
  } catch {
    return "";
  }
}

/** Bytes as base64url, no padding: the spelling PKCE and the worker both use. */
export function base64url(bytes: Uint8Array): string {
  let raw = "";
  for (const b of bytes) raw += String.fromCharCode(b);
  return btoa(raw).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

/**
 * A random base64url string from `size` bytes. 32 bytes is 43 characters, which is the PKCE
 * minimum for a verifier and plenty for a `state`.
 */
export function randomToken(size = 32, random: (b: Uint8Array) => Uint8Array = (b) => crypto.getRandomValues(b)): string {
  return base64url(random(new Uint8Array(size)));
}

/**
 * The S256 challenge for a verifier. `crypto.subtle` is passed in so a test can prove the shape
 * without a browser, and because a build that somehow has no subtle crypto must fail HERE, by name,
 * rather than at the console with a challenge nobody can verify.
 */
export async function challengeFor(verifier: string, subtle: SubtleCrypto = crypto.subtle): Promise<string> {
  const digest = await subtle.digest("SHA-256", new TextEncoder().encode(verifier));
  return base64url(new Uint8Array(digest));
}

/** The sign-in this browser started, waiting for the console to send it back. */
export interface PendingConnect {
  state: string;
  verifier: string;
  redirectUri: string;
  /** Epoch ms, so an abandoned attempt stops being resumable instead of waiting forever. */
  at: number;
  /**
   * WHICH SCREEN THE PERSON PRESSED SIGN IN ON, so the return can put them back on it.
   *
   * The trip ends in a tab that booted from scratch: it has no history of its own and no memory of
   * the screen that started it, so the only place that knowledge can survive is beside the verifier.
   * Optional, and a sign-in started before this field existed simply lands in the app, which is
   * where it landed before.
   */
  from?: string;
  /**
   * THE TAB WAITING FOR THE RETURN (2026-09-24), by the id that page made for itself, and only when
   * it is listening for one (`lib/connect-handoff.ts`). The window the console sends back hands its
   * code to that tab and closes, instead of booting a second app and finishing the sign-in there.
   * Absent: nobody is waiting, and the returning window finishes the sign-in itself, as it always did.
   */
  tab?: string;
}

/** A started sign-in, read back defensively: anything can write to `localStorage`. */
export function readPending(raw: string | null | undefined, now: number = Date.now()): PendingConnect | null {
  if (!raw) return null;
  try {
    const o = JSON.parse(raw) as Record<string, unknown>;
    const state = typeof o.state === "string" ? o.state : "";
    const verifier = typeof o.verifier === "string" ? o.verifier : "";
    const redirectUri = typeof o.redirectUri === "string" ? o.redirectUri : "";
    const at = typeof o.at === "number" && Number.isFinite(o.at) ? o.at : 0;
    const from = typeof o.from === "string" ? o.from : "";
    const tab = typeof o.tab === "string" && /^[A-Za-z0-9_-]{8,64}$/.test(o.tab) ? o.tab : "";
    if (!state || !verifier || !redirectUri || !at) return null;
    if (now - at > CONNECT_PENDING_MS) return null;
    return { state, verifier, redirectUri, at, ...(from ? { from } : {}), ...(tab ? { tab } : {}) };
  } catch {
    return null;
  }
}

/**
 * Is this the answer to THAT sign-in?
 *
 * A constant-time compare would be theatre: both halves are in the same browser and the attacker
 * this check exists for is a URL somebody was sent, not a timer. What it does refuse is a `code`
 * arriving with a `state` this browser never issued, which is the whole of CSRF on this flow.
 */
export function pendingMatches(pending: PendingConnect | null, state: string): boolean {
  return Boolean(pending && state && pending.state === state);
}

/** What the console's page is asked for. Every name is the contract's, spelled once. */
export interface AuthorizeRequest {
  consoleOrigin: string;
  redirectUri: string;
  challenge: string;
  state: string;
  label: string;
}

/**
 * `<console>/connect-app?…`, the page that asks the person to approve this browser.
 *
 * Null when this build has no console or no redirect of its own, and the modal then says so rather
 * than opening a tab onto nothing.
 */
export function authorizeUrl(req: AuthorizeRequest): string | null {
  if (!req.consoleOrigin || !req.redirectUri || !req.challenge || !req.state) return null;
  try {
    const url = new URL("/connect-app", req.consoleOrigin);
    url.searchParams.set("client_id", CONNECT_CLIENT_ID);
    url.searchParams.set("redirect_uri", req.redirectUri);
    url.searchParams.set("code_challenge", req.challenge);
    url.searchParams.set("code_challenge_method", "S256");
    url.searchParams.set("state", req.state);
    url.searchParams.set("platform", "web");
    if (req.label) url.searchParams.set("device_label", req.label);
    return url.toString();
  } catch {
    return null;
  }
}

/** A URL's path, trailing slashes and all, in the one spelling both returns compare against. */
function pathOf(url: URL): string {
  return url.pathname.replace(/\/+$/, "") || "/";
}

/** What landed on `/connect/overblast`. */
export type ConnectReturn =
  | { kind: "none" }
  | { kind: "signin"; code: string; state: string }
  | { kind: "credits" }
  | { kind: "refused"; reason: string };

/**
 * Which of the two trips came back, read off the URL and nothing else.
 *
 * `error` is read before `code` because the console can answer both on a refusal it wants explained,
 * and a refusal that was treated as a code would be redeemed, fail at the worker and be reported as
 * a network problem instead of as "you pressed Cancel".
 */
export function readConnectReturn(href: string): ConnectReturn {
  let url: URL;
  try {
    url = new URL(href, "https://mini.0-0.chat");
  } catch {
    return { kind: "none" };
  }
  if (pathOf(url) !== CONNECT_RETURN_PATH) return { kind: "none" };
  const q = url.searchParams;
  const error = q.get("error");
  if (error) return { kind: "refused", reason: q.get("error_description") || error };
  const code = q.get("code");
  const state = q.get("state");
  if (code && state) return { kind: "signin", code, state };
  if (q.get("credits")) return { kind: "credits" };
  return { kind: "none" };
}

/**
 * WHAT THIS BROWSER IS CALLED on the account's device list, beside a phone and a Mac.
 *
 * A label, not a fingerprint: the browser's family and the platform it is running on, both read off
 * the user agent, and nothing that narrows it to a person. It is English on purpose and is not a
 * `t()` key: it is stored on the worker and read later on another device, in another language, by
 * somebody deciding which row to revoke.
 */
export function browserLabel(userAgent: string): string {
  const ua = userAgent || "";
  const browser = /edg\//i.test(ua)
    ? "Edge"
    : /opr\/|opera/i.test(ua)
      ? "Opera"
      : /firefox\//i.test(ua)
        ? "Firefox"
        : /chrome\/|crios\//i.test(ua)
          ? "Chrome"
          : /safari\//i.test(ua)
            ? "Safari"
            : "";
  const platform = /iphone|ipad|ipod/i.test(ua)
    ? "iOS"
    : /android/i.test(ua)
      ? "Android"
      : /mac os x|macintosh/i.test(ua)
        ? "macOS"
        : /windows/i.test(ua)
          ? "Windows"
          : /linux/i.test(ua)
            ? "Linux"
            : "";
  if (browser && platform) return `00 Mini on ${browser} (${platform})`;
  if (browser) return `00 Mini on ${browser}`;
  if (platform) return `00 Mini on ${platform}`;
  return "00 Mini in a browser";
}
