/**
 * THE LAZY MODULES, AND THE ONE WAY THEY ARE FETCHED.
 *
 * `e.js` is the whole product at level 0: a visitor searches the site, opens a page and has a
 * control outlined for them without a second request and without a backend of ours. Six
 * things are NOT level 0, and each of them is a person having decided something first:
 *
 *   · `m/brain.js`    — somebody pressed "Load local AI" (or the site has a brain configured).
 *                       Carries @00/agent-runtime, @00/agent-fs and @00/agent-models' local pair.
 *   · `m/setup.js`    — the OWNER pressed the gear on their own site. Carries the wizard.
 *   · `m/registry.js` — a registered site needs the registry: the first `send_to_owner`, the reply
 *                       poll, the public bundle, the admin Register card. A site whose owner never
 *                       registered never fetches it.
 *   · `m/avatar.js`   — the site's settings say the widget wears a BLOUB. The vendored engine is
 *                       ~50 KB; the default pixel face is a handful of `<rect>`s already in `e.js`,
 *                       so the majority of sites never ask for this one.
 *   · `m/feedback.js` — a visitor pressed the POINTER (`capabilities.feedback`, off by default, so
 *                       most sites never fetch it). Carries the pick overlay, the anchored bubble and
 *                       the record of what was pointed at.
 *   · `m/telemetry.js`— the owner turned JOURNEYS on (`capabilities.telemetry`, off by default) AND
 *                       the visitor's browser has not said no. Carries the batching loop; the journey
 *                       buffer, the console hook and the trigger evaluator stay in `e.js`, because
 *                       they run at level 0 with no network at all.
 *
 * WHY A URL AND NOT AN IMPORT. `vite.embed.config.ts` inlines dynamic imports — it has to, because
 * the Worker serves the same built file for EVERY `/e/<ref>.js` and a sibling chunk beside a
 * ref-shaped URL would never resolve. So a static import of any of the six would land it in
 * `e.js`, which is exactly what this file exists to prevent. The specifier is COMPUTED, `@vite-ignore`
 * keeps the bundler's hands off it, and the URL is resolved against the PRODUCT HOST — the origin of
 * the loader's own `<script src>` — never against the site the embed is sitting on.
 *
 * WHY THE SAME MECHANISM AS THE MODEL MODULE HAD. `m/m.js` was already loaded this way and the site
 * Worker already serves `/m/*` with `Cross-Origin-Resource-Policy: cross-origin`
 * (apps/infinite-site/src/headers.ts, `kindFor`), which is the header that says "yes, a third-party
 * page may load me". Nothing here changes that contract; it only puts six files behind it instead
 * of one.
 *
 * WHAT HAPPENS WHEN ONE DOES NOT LOAD. A site owner opening the gear on a plane, a network that
 * blocks our host, a deploy mid-flight: every caller gets `null` and a sentence, never an exception
 * on somebody else's page. The panel says the sentence and stays a working site search.
 */

/** The brain: the agent loop and the local model pair. Was `m/m.js` until it grew the loop too. */
export const BRAIN_MODULE = "/m/brain.js";
/** The owner's setup wizard. */
export const SETUP_MODULE = "/m/setup.js";
/** The registry client, the device key, the bundle reader. */
export const REGISTRY_MODULE = "/m/registry.js";
/** The bloub face's renderer and the vendored engine behind it. */
export const AVATAR_MODULE = "/m/avatar.js";
/** The feedback pointer: the pick overlay, the bubble, and the descriptor builders behind them. */
export const FEEDBACK_MODULE = "/m/feedback.js";
/** The telemetry batcher: the only part of the journey feature that ever makes a call. */
export const TELEMETRY_MODULE = "/m/telemetry.js";
/**
 * The thirty pixel-emotion clips (2026-09-12): the sixteen expressions and the fourteen motions, each
 * drawn by hand as 8 × 8 frames.
 *
 * `e.js` keeps the mark's three frames and its blink, which is what a resting face needs and what has
 * been in there since the first build. Everything else — the fifteen other moods and the thirteen
 * other animations — is ~6 KB of drawing that a widget nobody has spoken to never shows, so it is
 * fetched on the FIRST NON-IDLE MOOD (`panel/avatar-seam.ts`) and registered into `mini/brand.ts`.
 * A page whose visitor never opens the panel and whose owner wrote no mood rule never asks for it.
 */
export const FACES_MODULE = "/m/faces.js";
/**
 * THE LINKED WORKSPACE (2026-09-17; §OB2, §OB3, §OB3b, §OB4 of the Overblast contract).
 *
 * The workspace brain provider, the two knowledge tools, the five visitor task tools and the
 * transcript poster. Every one of them is useless on an app with no ACTIVE link, and whether there
 * is one is the app card's answer, which is read on the first open of the panel and never on a page
 * load. So a site with no workspace never fetches a byte of this, and a site with one fetches
 * it once, after somebody has reached for the agent.
 */
export const OVERBLAST_MODULE = "/m/overblast.js";
/**
 * THE WEBSITE CHAT'S VISITOR SIDE: the card and the hours, the
 * history, the menu and the basket, the forms, the pinned task strip and the human check. Fetched only
 * when the card says the site is linked AND its worker serves the visitor door.
 */
export const VISITOR_MODULE = "/m/visitor.js";
/**
 * MORE LOGS, THE LATE HALF: failed requests (resource timing, or a call-through wrap
 * of `fetch`/XHR where the status is not exposed) and security-policy blocks. Fetched in idle time on a
 * site that turned on `telemetry` or `errorsToAgent`; resource timing is read buffered, so it still sees
 * what failed before it arrived.
 */
export const FAILURES_MODULE = "/m/failures.js";
/**
 * MONITORING WITHOUT THE CHAT, for a copy of `e.js` whose settings say chat off. The
 * site Worker serves `w.js` to those sites; this is the same runner for the case it could not.
 */
export const MONITOR_MODULE = "/m/monitor.js";

/**
 * PAGE PROMPTS (2026-09-27): the line the chat says by itself on this page, and its 1-to-5 question.
 * Fetched only when this page's address carries `?obp=` or the registry stamped `pagePrompts: true` into
 * the app's settings; a site with neither never asks for it (`prompts/start.ts`).
 */
export const PROMPTS_MODULE = "/m/prompts.js";

/**
 * THE CHAT'S EXTRAS (2026-09-27): the page guide (a face and a cursor that fly to what the agent is
 * showing), cards for what a tool answered, human words for a tool at work, and the phone sheet's scroll
 * lock. Fetched on the FIRST OPEN of the panel, so a visitor who never opens it never fetches it, and
 * everything it adds has a plainer version in `e.js` for the moment before it lands (`panel/chat-seam.ts`).
 */
export const CHAT_MODULE = "/m/chat.js";

/**
 * THE REASSURANCE AFTER A SERVER ERROR (2026-09-28, `tools.reassure`): the bubble by the launcher's face,
 * the card with what happened and what the site's team received, and the note the visitor may add. Fetched
 * only after the telemetry door has ACCEPTED a request to this site that answered 5xx
 * (`journey/reassure-rule.ts`), so a site whose pages never fail, or whose monitoring is off, never asks.
 */
export const REASSURE_MODULE = "/m/reassure.js";

/**
 * PROBLEM REPORTS IN THE CHAT: the page API the
 * feedback library borrows this embed's device through (`window.InfiniteAgent.feedback`), the capabilities and
 * the `report_problem` tool. Fetched in idle time on a site whose app this browser already knows, and never
 * on one with no app: there is no device to lend there, and no door to file to.
 */
export const REPORT_MODULE = "/m/report.js";

/**
 * THE WORKSPACE'S BRAND, COMPUTED BEFORE THE FIRST OPEN (2026-10-15, `panel/brand-wear.ts`): fetched on load only
 * when the worker's site-config names a brand this browser has not computed yet, so the panel wears it the first
 * time it opens rather than flipping after `/info`.
 */
export const BRAND_MODULE = "/m/brand.js";

export type ModuleImporter = (url: string) => Promise<unknown>;

const nativeImport: ModuleImporter = (url) =>
  // A computed specifier ON PURPOSE: the bundler must NOT resolve this, or `e.js` inherits the very
  // thing the split exists to keep out of it.
  import(/* @vite-ignore */ url) as Promise<unknown>;

let importer: ModuleImporter = nativeImport;

/**
 * Hand in a loader (a test, or a host that has the module already). `null` restores the real one.
 * This is the single seam every lazy module goes through, so one fake covers all six.
 */
export function useModuleImporter(fn: ModuleImporter | null): void {
  importer = fn ?? nativeImport;
}

/** One in-flight promise per URL: pressing the gear twice fetches the wizard once. */
const cache = new Map<string, Promise<unknown>>();
/** What is done with a module when it lands, once per module (`module-language.ts`). Set by the chat's own
 *  entry, never imported here: the monitoring runner uses this file too and carries no words. */
let greet: ((mod: unknown) => void) | null = null;
const greeted = new Set<string>();

export function greetModules(fn: ((mod: unknown) => void) | null): void {
  greet = fn;
}

/** Forget what has been loaded — for tests, which swap the importer between cases. */
export function resetModuleCache(): void {
  cache.clear();
  greeted.clear();
}

/**
 * Fetch one module from the product host, once. Returns `null` rather than throwing: every caller
 * here is running inside somebody else's page.
 */
export async function loadModule<T>(
  productHost: string,
  path: string,
  onError?: (message: string) => void,
): Promise<T | null> {
  const url = new URL(path, productHost).toString();
  let pending = cache.get(url);
  if (!pending) {
    pending = importer(url);
    cache.set(url, pending);
  }
  try {
    const mod = (await pending) as T;
    if (greet && !greeted.has(url)) {
      greeted.add(url);
      greet(mod);
    }
    return mod;
  } catch (err) {
    // A failed load is not remembered: the owner who opens the gear again after the network came
    // back gets a second attempt rather than the first failure for ever.
    cache.delete(url);
    onError?.(`That part did not load (${String(err)}). Check the connection and try again.`);
    return null;
  }
}
