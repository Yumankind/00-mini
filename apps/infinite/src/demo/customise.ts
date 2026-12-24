/**
 * WHAT THE VISITOR CHANGED ABOUT THE COMPANION ON `/demo` — the Customise slide-over's whole state.
 *
 * The plan asks for the wizard's Looks block and its "Where it sits" block, *live on the demo's
 * own embed*, kept in `sessionStorage` **for the demo only**. Three decisions follow from that
 * sentence and all three are the point:
 *
 *  · **It is the SITE FILE that changes, not a widget prop.** The appearance in force comes from the
 *    carrier the loader resolved (`embed/src/site-config.ts::resolveSiteConfig`), and on `/demo` that
 *    carrier is the site file. So "apply" means: write the new document here, tear the embed down,
 *    and start it again — which is the same road a real owner's change takes, one deploy later. A
 *    demo that reached into the widget and moved the pill would be demonstrating an API that is not
 *    there.
 *  · **`sessionStorage`, not `localStorage`.** A person who tried the demo last month and comes back
 *    to read the landing page must not find a lime-green square in the corner they do not remember
 *    choosing. The visit is the right lifetime for a thing tried on a demo.
 *  · **It is validated on the way out**, by `validateSiteConfig`, exactly as a file fetched off a
 *    stranger's server would be. Anything stored here came from this app's own controls, so nothing
 *    should ever be clamped — which is precisely why it is worth running: if it ever IS clamped, the
 *    controls and the validator have disagreed and the demo is showing something the product would
 *    refuse.
 */
import { defaultAppearance, validateSiteConfig, type SiteAppearance, type SiteConfig } from "../../embed/src/site-config.js";
import { demoSiteConfig } from "./site-config.js";

/** One key, in this tab's own storage. Namespaced so nothing else on the origin can collide with it. */
export const DEMO_LOOK_KEY = "00mini.demo.appearance";

/** Read what was chosen this visit, or null. A storage that throws (private mode) is "nothing chosen". */
export function storedAppearance(store: Storage | null = safeSession()): Partial<SiteAppearance> | null {
  try {
    const raw = store?.getItem(DEMO_LOOK_KEY);
    if (!raw) return null;
    const parsed: unknown = JSON.parse(raw);
    return parsed && typeof parsed === "object" ? (parsed as Partial<SiteAppearance>) : null;
  } catch {
    return null;
  }
}

export function storeAppearance(appearance: Partial<SiteAppearance> | null, store: Storage | null = safeSession()): void {
  try {
    if (appearance) store?.setItem(DEMO_LOOK_KEY, JSON.stringify(appearance));
    else store?.removeItem(DEMO_LOOK_KEY);
  } catch {
    // A browser that will not remember still runs the demo — it simply forgets on the next navigation.
  }
}

/**
 * THE DOCUMENT THE SITE FILE SERVES RIGHT NOW: Studio Vela's own, with this visit's choices over it.
 *
 * Merged FIELD BY FIELD rather than object-over-object, because `appearance` is complete in the
 * document and partial in storage: spreading a `{ position }` over the whole block would erase the
 * avatar, the label and the accent that nobody touched.
 */
export function demoSiteConfigWith(appearance: Partial<SiteAppearance> | null, base: SiteConfig = demoSiteConfig()): SiteConfig {
  const document_ = base;
  if (!appearance) return document_;
  const merged: SiteAppearance = {
    ...defaultAppearance(),
    ...document_.appearance,
    ...appearance,
    offset: { ...document_.appearance.offset, ...(appearance.offset ?? {}) },
  };
  // Through the validator, for the reason in the header: this is the one place a control and the
  // document's own rules could quietly disagree.
  return validateSiteConfig({ ...document_, appearance: merged }).config;
}

function safeSession(): Storage | null {
  try {
    return typeof sessionStorage === "undefined" ? null : sessionStorage;
  } catch {
    return null;
  }
}
