/**
 * A linked site's panel is painted in the workspace's colour and light/dark pin (`visitor/brand.ts` holds the
 * rule). Until today that answer existed only in the signed `/overblast/visitor/info`, read after the first
 * open, so on a dark system the launcher was dark, the panel opened dark and then flipped to white two to five
 * seconds later, and the launcher came back white after the close. Now the answer is known before the launcher
 * is drawn, from one of two places:
 *
 *   · THE WORKER'S, in the site-config envelope (`branding`, beside `header`): the theme is read here at once,
 *     and the colour's tokens come from the small `m/brand.js` a moment later. The launcher only wears the
 *     theme (its accent is the reply dot alone), so the colour arriving after it changes nothing on screen.
 *   · THIS BROWSER'S, the last brand the visitor module computed for this app, kept in the embed's IndexedDB
 *     store under `brand:<appId>`: what a returning visitor's launcher and panel wear before anything has been
 *     read, worker or not.
 *
 * `/info` still reconciles when it lands, and `wearBrand` writes nothing when the answer is the same.
 *
 * In `e.js`: the record's shape, its two keys and the one function that puts it on `.mini`. The rule that
 * computes it (the contrast walk) is `visitor/brand.ts`, in the lazy modules.
 */

/** What is kept and worn: the theme to pin (or null to follow the system) and the brand's stylesheet. */
export interface WornBrand {
  theme: "light" | "dark" | null;
  /** `visitor/brand.ts::brandCss`, or "" for a brand with no colour (the stylesheet's mint stands). */
  css: string;
  /** The site's half of the inputs (`brandSite`): a copy computed for another theme or accent is not worn. */
  s: string;
  /** Both halves (`brandKey`): the copy is current when the worker's branding gives the same key. */
  k: string;
}

/** The site's own half of what the brand was computed from: its theme and its accent. */
export const brandSite = (a: { theme: string; accent?: string | null | undefined }): string => JSON.stringify([a.theme, a.accent ?? null]);

/** Both halves: the site's, and the two fields of the workspace's branding the rule reads. */
export function brandKey(site: string, branding: unknown): string {
  const b = (branding && typeof branding === "object" ? branding : {}) as Record<string, unknown>;
  return site + JSON.stringify([b.primaryColor ?? null, b.appearance ?? null]);
}

/** The theme alone, which `e.js` can decide without the contrast rule: the site's pin, then the workspace's. */
export function brandTheme(siteTheme: unknown, branding: unknown): "light" | "dark" | null {
  const pin = (v: unknown): "light" | "dark" | null => (v === "light" || v === "dark" ? v : null);
  return pin(siteTheme) ?? pin((branding as { appearance?: unknown } | null)?.appearance);
}

/**
 * Put a brand on the panel's `.mini` (the launcher's parent too), or take it off. Idempotent: an answer equal to
 * the one already worn writes nothing, which is what lets `/info` reconcile without a flash.
 */
export function wearBrand(shadow: ShadowRoot, b: Pick<WornBrand, "theme" | "css"> | null, siteTheme: string): void {
  const wrap = shadow.querySelector<HTMLElement>(".mini");
  if (!wrap || !b) return;
  // The site's own pin is already on `.mini` (`chrome.ts`) and is what `b.theme` says too; `auto` follows the brand.
  if (b.theme) wrap.getAttribute("data-theme") !== b.theme && wrap.setAttribute("data-theme", b.theme);
  else if (siteTheme === "auto") wrap.removeAttribute("data-theme");
  let style = shadow.querySelector("style[data-mini-brand]");
  if (!b.css) return void style?.remove();
  // The brand's ink replaces the raw accent `chrome.ts` wrote inline (an inline style beats any sheet).
  wrap.style.removeProperty("--mini-accent");
  if (!style) {
    style = document.createElement("style");
    style.setAttribute("data-mini-brand", "1");
    shadow.append(style);
  }
  if (style.textContent !== b.css) style.textContent = b.css;
}
