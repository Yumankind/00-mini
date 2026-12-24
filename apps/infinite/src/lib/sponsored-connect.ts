/**
 * THE 00 MINI'S SPONSOREDTOKENS SIGN-IN, as rules with no network in them.
 *
 * ── WHAT IS SHARED WITH THE OVERBLAST FLOW, AND WHAT IS NOT ────────────────────────────────────
 *
 * The PKCE PRIMITIVES are shared outright — `randomToken`, `challengeFor`, `readPending`,
 * `pendingMatches` in `lib/overblast-connect.ts` — because a verifier, a challenge and a state are
 * the same three things whoever is being signed in to, and two copies of an S256 challenge is one
 * copy that eventually differs. What is NOT shared is every address and every storage key: a
 * different site, a different authorize page, a different redirect the site matches EXACTLY, and a
 * pending sign-in of its own, so that starting one trip cannot cancel the other. Somebody with an
 * Overblast workspace and a sponsored allowance is an ordinary person, not a contradiction.
 *
 * ── THE REDIRECT IS THIS APP'S OWN ORIGIN, NEVER A TYPED ONE ───────────────────────────────────
 *
 * `https://mini.0-0.chat/connect/sponsored` and the two dev ports are what the site has registered,
 * and a web redirect is matched string for string. So the URI is built from `location.origin` and
 * the one path below, for `connectRedirectUri`'s reason: a literal here would be a second copy of an
 * address, and the copy that drifted would be the one turning every sign-in into a 400.
 */

/**
 * THE CLIENT ID THE PEOPLE DOORS RESOLVE, which is the APP's id and not a client name.
 *
 * `app_00mini` — the Mini is seeded there as a first-party app, and every people door keys on that
 * id: the authorize page, the token exchange and the client door all answer
 * `400 unknown_client` to anything else, `00-mini` included. It is one id in one constant for the
 * usual reason, and the usual reason is sharper here than most: a second spelling would be a sign-in
 * that fails at the far end of a redirect, where the person is on somebody else's page reading
 * somebody else's error.
 *
 * Confirmed against the live door on 2026-09-18:
 *     GET /api/people/connect/client?client_id=app_00mini&redirect_uri=<exact>
 *     → { client: { id: "app_00mini", name: "00 Mini", origin: "https://mini.0-0.chat",
 *         firstParty: true, … }, consent: "…" }
 */
export const SPONSORED_CLIENT_ID = "app_00mini";

/** The page on the pool that asks the person to sign in and approve this app. */
export const SPONSORED_AUTHORIZE_PATH = "/connect";

/** Where the site sends the browser back, on this app's own origin. Matched exactly, over there. */
export const SPONSORED_RETURN_PATH = "/connect/sponsored";

/**
 * THE PERSON'S OWN PAGE ON THE POOL, which is where tokens are bought and nowhere else.
 *
 * Buying is a purchase on somebody else's site, so it is a LINK OUT and never a form here: this app
 * has no checkout, asks for no card and holds nothing of anybody's payment details. The fragment is
 * the credits section of that page, which is what the site links its own visitors to.
 */
export const SPONSORED_ACCOUNT_PATH = "/account#credits";

/** Where the half-finished sign-in is remembered — its own key, beside Overblast's and never it. */
export const SPONSORED_PENDING_KEY = "00.infinite.sponsoredConnect";

export const SPONSORED_TOPUP_PATH = "/topup";

/**
 * Where a started top-up's `state` is kept, for the half-hour it is worth anything.
 *
 * `sessionStorage` AND NOT `localStorage`, which is the one place this differs from the sign-in's
 * pending record, and the difference is the trip: a sign-in ends in a TAB OF ITS OWN, a fresh boot
 * with no memory, so its verifier has to survive in storage every tab can read. A top-up stays in
 * THIS tab (`location.assign`, and Stripe returns to the same one), so the narrower store is the
 * honest one, and a state left behind by a tab somebody closed mid-payment is cleaned up by the
 * browser rather than sitting in `localStorage` until the next top-up overwrites it.
 *
 * THERE IS NO VERIFIER AND NO SECRET IN IT. A top-up comes back with `topup=done` and nothing else:
 * no code, no token, and the person token this browser already holds is unchanged by a payment. The
 * `state` is here to answer one question, *did this tab start the trip that just came back*, and a
 * `state` that opens nothing is not a credential.
 */
export const SPONSORED_TOPUP_KEY = "00.infinite.sponsoredTopUp";

/**
 * THE POOL'S OWN ORIGIN, read through a function so a build can point somewhere else.
 *
 * `consoleOrigin()` in `registry/overblast-link.ts` is the shape this copies, down to the two
 * escapes: `off` and an `.invalid` host both answer `""`, and the card then says this build has
 * nowhere to sign in rather than opening a tab onto nothing. `VITE_SPONSOREDTOKENS` is the override
 * a dev build sets; the default is the real site, which is where every shipped build goes.
 */
export const SPONSOREDTOKENS_SITE = "https://sponsoredtokens.com";

function envSite(): string | undefined {
  const raw = (import.meta as { env?: Record<string, string | undefined> }).env?.VITE_SPONSOREDTOKENS;
  const trimmed = raw?.trim();
  return trimmed && trimmed.length > 0 ? trimmed : undefined;
}

/** The pool's origin, or `""` when this build has none. */
export function sponsoredOrigin(raw: string = envSite() ?? SPONSOREDTOKENS_SITE): string {
  if (raw === "off") return "";
  try {
    const { origin, hostname } = new URL(raw);
    if (hostname.endsWith(".invalid")) return "";
    return origin;
  } catch {
    return "";
  }
}

/**
 * The person's account page on the pool, or `""` when this build has no pool to send them to.
 *
 * Derived from the origin rather than written out, for `sponsoredRedirectUri`'s reason: a literal
 * address here is a second copy of one, and the copy that drifts is the link that goes nowhere.
 */
export function sponsoredAccountUrl(origin: string = sponsoredOrigin()): string {
  if (!origin) return "";
  try {
    return new URL(SPONSORED_ACCOUNT_PATH, origin).toString();
  } catch {
    return "";
  }
}

/** This app's sponsored redirect URI, derived. `""` for a context with no origin, which cannot sign in. */
export function sponsoredRedirectUri(origin: string): string {
  if (!origin) return "";
  try {
    return new URL(SPONSORED_RETURN_PATH, origin).toString();
  } catch {
    return "";
  }
}

/** What the pool's page is asked for. Every name is the contract's, spelled once. */
export interface SponsoredAuthorizeRequest {
  siteOrigin: string;
  redirectUri: string;
  challenge: string;
  state: string;
}

/**
 * `<site>/connect?…`, the page that signs the person in and approves this browser.
 *
 * Null when this build has no site or no redirect of its own, and the tile then says so rather than
 * opening a tab onto nothing. No `platform` and no device label: what is being signed in here is a
 * PERSON with an allowance, not a device on somebody's revocation list.
 */
export function sponsoredAuthorizeUrl(req: SponsoredAuthorizeRequest): string | null {
  if (!req.siteOrigin || !req.redirectUri || !req.challenge || !req.state) return null;
  try {
    const url = new URL(SPONSORED_AUTHORIZE_PATH, req.siteOrigin);
    url.searchParams.set("client_id", SPONSORED_CLIENT_ID);
    url.searchParams.set("redirect_uri", req.redirectUri);
    url.searchParams.set("state", req.state);
    url.searchParams.set("code_challenge", req.challenge);
    url.searchParams.set("code_challenge_method", "S256");
    return url.toString();
  } catch {
    return null;
  }
}

/**
 * `<site>/topup?…`, the page that takes the payment and sends the browser back here.
 *
 * THE REDIRECT IS THE SIGN-IN'S, exactly as `sponsoredRedirectUri` spells it, and that is the
 * contract rather than an economy: a web redirect is matched string for string over there, and a
 * second registered path would be a second thing to keep in step with the site. What tells the two
 * returns apart is the QUERY, which is `readSponsoredReturn`'s job below.
 *
 * Null when this build has no site or no redirect of its own, and the tile then draws the plain
 * account link rather than a button onto nothing.
 */
export function sponsoredTopUpUrl(req: { siteOrigin: string; redirectUri: string; state: string }): string | null {
  if (!req.siteOrigin || !req.redirectUri || !req.state) return null;
  try {
    const url = new URL(SPONSORED_TOPUP_PATH, req.siteOrigin);
    url.searchParams.set("client_id", SPONSORED_CLIENT_ID);
    url.searchParams.set("redirect_uri", req.redirectUri);
    url.searchParams.set("state", req.state);
    return url.toString();
  } catch {
    return null;
  }
}

/** What landed on `/connect/sponsored`. */
export type SponsoredReturn =
  | { kind: "none" }
  | { kind: "signin"; code: string; state: string }
  /**
   * A TOP-UP CAME BACK, WITH NO CREDENTIAL ON IT (2026-09-19).
   *
   * Stripe returns to `…?topup=done&state=…` after a payment and `…?topup=cancelled&state=…` on a
   * cancel, and the page's own "Back to 00 Mini" link uses the cancelled form, so a person who
   * changed their mind and a person who pressed the browser's back button arrive the same way. The
   * MONEY lands by webhook a moment later, which is why `done` is a reason to re-read the balance
   * rather than a number to believe.
   */
  | { kind: "topup"; outcome: "done" | "cancelled"; state: string }
  | { kind: "refused"; reason: string };

/**
 * Which trip came back, read off the URL and nothing else.
 *
 * THE PATH IS PART OF THE READING, for the reason written over `readConnectReturn`: two sites send a
 * `code` and a `state` back to this one origin, and a reader that looks only at the query cannot
 * tell whose credential it is holding. `SPONSORED_RETURN_PATH` is the address this site is
 * registered against, so a `code` on any other path is not this flow's and the honest answer to it
 * is `none`.
 *
 * `error` is read before `code` for `readConnectReturn`'s reason: a site can answer both on a
 * refusal it wants explained, and a refusal treated as a code would be redeemed, fail at the site
 * and be reported as a network problem instead of as "you pressed Cancel".
 */
export function readSponsoredReturn(href: string): SponsoredReturn {
  let url: URL;
  try {
    url = new URL(href, "https://mini.0-0.chat");
  } catch {
    return { kind: "none" };
  }
  if ((url.pathname.replace(/\/+$/, "") || "/") !== SPONSORED_RETURN_PATH) return { kind: "none" };
  const q = url.searchParams;
  const error = q.get("error");
  if (error) return { kind: "refused", reason: q.get("error_description") || error };
  const state = q.get("state");
  // THE TOP-UP IS READ BEFORE THE SIGN-IN, and it can be: the two trips share a path and a `state`
  // and NOTHING else, because a payment brings no `code` back. An outcome this build does not know
  // is not a third thing to guess at, it is `none`, and the app simply carries on.
  const topup = q.get("topup");
  if (topup && state) {
    if (topup === "done" || topup === "cancelled") return { kind: "topup", outcome: topup, state };
    return { kind: "none" };
  }
  const code = q.get("code");
  if (code && state) return { kind: "signin", code, state };
  return { kind: "none" };
}
