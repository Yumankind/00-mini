/**
 * THE SCREENS ON ONE ORIGIN — which of them a URL means, and how to move between them.
 *
 * The app lives on ONE product origin, so the
 * landing page and the full app are not two deployments; they are two readings of the same document.
 * `/` is the landing, `/app` is the app full screen — and so is any URL the app already answers,
 * because a deep link that opened the app yesterday must not land on a marketing page today.
 *
 * There are five answers now, not two: `/` the split landing, `/app` the app, `/avatars` the face
 * gallery, `/features` the feature list and `/demo` the demo website. Four of the five start nothing
 * — only `/app` boots an agent — which is why each gets its own branch in `Root.vue` rather than
 * being folded into the landing's.
 *
 * WHY `pushState` AND A SYNTHETIC `popstate`. There is no router in this app and one would be a
 * dependency for two routes. `history.pushState` does not notify anybody, so the helper dispatches
 * the event the browser would have dispatched, and the shell listens for exactly one thing.
 *
 * The decision itself is a pure function of the URL, tested in node with no history and no document.
 */

/** The app's own path. Everything else on this origin is the landing. */
export const APP_PATH = "/app";

/**
 * The avatar gallery — a review page, and the third screen this origin answers.
 *
 * It is NOT "the app" for the question above, and that is deliberate rather than an omission: the
 * app boots an agent, takes the page tools, opens the vault. The gallery draws pictures. Folding it
 * into `isAppUrl` would start a whole agent to look at a row of faces, and folding it into the
 * landing would put the marketing page's floating widget on top of the thing being reviewed. So it
 * gets its own branch, and `Root.vue` starts nothing at all for it.
 *
 * Nothing links here. It is reached by typing the URL, which is the right amount of discoverability
 * for a page whose header says nothing on it is applied yet.
 */
export const AVATARS_PATH = "/avatars";

/**
 * Is this URL the avatar gallery?
 *
 * The app's deep links win, whatever path they arrive on — that is the rule `isAppUrl` already
 * states, and a one-time claim grant or a QR move that happened to be pasted onto `/avatars` must
 * open the flow it was minted for, not a page of faces.
 */
export function isAvatarsUrl(url: string): boolean {
  return isOwnPath(url, AVATARS_PATH);
}

/**
 * The feature list — every feature the app has, grouped, one line each, with the honest footnote
 * where a road is not live (`src/landing/features.ts` is the single source both this page and the
 * landing's secondary links read).
 *
 * It is marketing, not product: it boots nothing, and it is lazy so that the chunk costs nothing to
 * the reader who never follows the link.
 */
export const FEATURES_PATH = "/features";

/** Is this URL the feature list? */
export function isFeaturesUrl(url: string): boolean {
  return isOwnPath(url, FEATURES_PATH);
}

/**
 * The demo website — a fictional shop with the REAL embed loaded from this origin's own
 * `/e/<ref>.js`, so that "try it" is the shipped widget on a page that is not the landing.
 *
 * It boots nothing of ours either, and that is the point: the embed inside it is the embed, and an
 * agent booted by the host page as well would be two of them on one screen.
 */
export const DEMO_PATH = "/demo";

/**
 * Is this URL the demo website — `/demo` OR ANY PAGE OF IT?
 *
 * The demo grew a shop, and a shop has pages: `/demo/sessions`,
 * `/demo/faq`, `/demo/contact`. They are CLIENT-ROUTED inside one screen — `DemoPage.vue` reads the
 * path itself — but they are real URLs with real history entries, because the whole point of the demo
 * is that the companion in the corner watches somebody move around a website, and a shop whose pages
 * were tabs would have no navigations for it to watch.
 *
 * So this one is a PREFIX and the other three screens stay exact. That asymmetry is the honest shape:
 * `/features` is one page and `/avatars` is one page, and a URL under either of them is a typo rather
 * than a screen. Everything else the three share — the app's deep links winning on any path — is
 * `isOwnPath`'s, which is why the prefix is a parameter there rather than a second copy of the rule.
 */
export function isDemoUrl(url: string): boolean {
  return isOwnPath(url, DEMO_PATH, true);
}

/**
 * One path, and the app's deep links still win.
 *
 * The rule the three screens share: `?claim=`, `?receive` and `#receive` are the APP's whatever path
 * they arrive on, so a one-time claim grant pasted onto `/features` opens the flow it was minted for
 * rather than a page of prose. Written once here because three copies of it would eventually differ,
 * and the copy that differed would be the one holding somebody's spent grant.
 */
function isOwnPath(url: string, path: string, withChildren = false): boolean {
  let parsed: URL;
  try {
    parsed = new URL(url, "https://0-0.chat");
  } catch {
    return false;
  }
  const here = parsed.pathname.replace(/\/+$/, "") || "/";
  // A prefix matches at a SEGMENT BOUNDARY and nowhere else: `/demo/faq` is the demo, `/demons` is not.
  // The same trap `prefixes()` sprang in the embed's crawl guard, and
  // the same fix — except that a screen has no file extensions to allow for, so this half is enough.
  const matches = withChildren ? here === path || here.startsWith(`${path}/`) : here === path;
  if (!matches) return false;
  return !isAppUrl(url);
}

/**
 * WHERE OVERBLAST SENDS THE BROWSER BACK — the one page the worker has registered for this client.
 *
 * `https://mini.0-0.chat/connect/overblast` (and the two dev ports) is matched by the worker
 * EXACTLY, string for string, so this path is a
 * contract and not a preference. The credits checkout returns here too, with `?credits=1`.
 *
 * It is THE APP rather than a sixth screen, and deliberately: what arrives is an authorization code
 * for a session that belongs to an agent's vault, and the thing that redeems it is the modal the
 * person left open on their way out. A screen of its own would be a second boot, a second vault gate
 * and a second copy of the activation. `state/activate-brain.ts::resumeOverblastConnect` reads the
 * query on mount, spends it and strips it, exactly as the claim link is read and stripped.
 *
 * The site Worker needs nothing for it: `apps/infinite-site/src/index.ts` answers every path it does
 * not recognise with the SPA shell, labelled `document`, which is what this route wants.
 */
export const CONNECT_PATH = "/connect/overblast";

/** Is this URL the Overblast return page? Exported for the shell's own reading, and for a test. */
export function isConnectUrl(url: string): boolean {
  try {
    const parsed = new URL(url, "https://0-0.chat");
    return (parsed.pathname.replace(/\/+$/, "") || "/") === CONNECT_PATH;
  } catch {
    return false;
  }
}

/**
 * WHERE SPONSOREDTOKENS SENDS THE BROWSER BACK — the page that site has registered for this app.
 *
 * `https://mini.0-0.chat/connect/sponsored` (and the two dev ports) is matched over there EXACTLY,
 * string for string, so this path is a contract and not a preference. It is a SECOND return page
 * rather than a query on the first, because the two trips end at two different sites with two
 * different pending sign-ins, and one page reading a `code` would have to guess which site issued
 * it — a guess it would make wrong exactly when somebody has both.
 *
 * It is THE APP, for `CONNECT_PATH`'s reasons: what arrives is a person's token for a vault that
 * belongs to an agent, and the thing that seals it is the app. `state/sponsored.ts::resumeSponsoredConnect`
 * reads the query on mount, spends it and strips it.
 */
export const SPONSORED_CONNECT_PATH = "/connect/sponsored";

/** Is this URL the sponsoredtokens return page? Read by the shell, and by a test. */
export function isSponsoredConnectUrl(url: string): boolean {
  try {
    const parsed = new URL(url, "https://0-0.chat");
    return (parsed.pathname.replace(/\/+$/, "") || "/") === SPONSORED_CONNECT_PATH;
  } catch {
    return false;
  }
}

/**
 * The site Worker needs nothing for it, for `CONNECT_PATH`'s reason: every unrecognised path is
 * answered with the SPA shell.
 */
export const INBOX_PATH = "/inbox";

/** Is this URL the workspace inbox? Read by `App.vue` to open the pane, and by a test. */
export function isInboxUrl(url: string): boolean {
  try {
    const parsed = new URL(url, "https://0-0.chat");
    return (parsed.pathname.replace(/\/+$/, "") || "/") === INBOX_PATH;
  } catch {
    return false;
  }
}

/**
 * The second pane with an address of its own, and it is one for `/inbox`'s reasons rather than by
 * analogy: the numbers are read either with a credential sealed in the agent's VAULT or under the
 * link key this browser holds, so the gate has to have been passed before there is anything to read
 * at all, and a screen of its own would be a second boot in order to look at a chart. It is
 * therefore a PANE of the app with a URL, which is also what makes the address worth sending from a
 * desk to a phone.
 *
 * The site Worker needs nothing for it, for `CONNECT_PATH`'s reason: every unrecognised path is
 * answered with the SPA shell.
 */
export const STATS_PATH = "/stats";

/** Is this URL the stats page? Read by `App.vue` to open the pane, and by a test. */
export function isStatsUrl(url: string): boolean {
  try {
    const parsed = new URL(url, "https://0-0.chat");
    return (parsed.pathname.replace(/\/+$/, "") || "/") === STATS_PATH;
  } catch {
    return false;
  }
}

/**
 * Is this URL the app?
 *
 */
export function isAppUrl(url: string): boolean {
  let parsed: URL;
  try {
    parsed = new URL(url, "https://0-0.chat");
  } catch {
    return false;
  }
  const path = parsed.pathname.replace(/\/+$/, "") || "/";
  if (path === APP_PATH || path === CONNECT_PATH || path === SPONSORED_CONNECT_PATH || path === INBOX_PATH || path === STATS_PATH) return true;
  if (parsed.searchParams.has("claim") || parsed.searchParams.has("receive")) return true;
  return parsed.hash.replace(/^#/, "").split("?")[0] === "receive";
}

/** The current location, or `/` in a context that has none (a test, a worker). */
export function currentUrl(): string {
  return typeof location === "undefined" ? "/" : location.pathname + location.search + location.hash;
}

/**
 * Go somewhere on this origin without a reload — and tell the shell, which the browser does not.
 *
 * A push to the path already showing is skipped: a history entry that changes nothing is a Back
 * button that appears to do nothing.
 */
export function goTo(path: string): void {
  if (typeof history === "undefined" || typeof window === "undefined") return;
  if (currentUrl() !== path) history.pushState(history.state, "", path);
  window.dispatchEvent(new PopStateEvent("popstate"));
}
