/**
 * THE WORKSPACE'S BRAND ON THE EMBED.
 *
 * A linked site's panel paints the workspace's own colour and light/dark pin, read from the visitor
 * door's `/info` (`business.branding.primaryColor`, `business.branding.appearance`), exactly as the chat
 * links paint them (`overblast-site/public/js/chat-brand.js`):
 *
 *  · THE THEME. The site's own `appearance.theme` wins when it pins one; `auto` is no choice, and then
 *    the workspace's pin (`light` / `dark`) applies; with neither, the visitor's system, as always.
 *  · THE COLOUR. The site's own `appearance.accent` wins when it sets one; otherwise the workspace's
 *    `primaryColor`; with neither, the stylesheet's own mint accent and ink fills stand, untouched.
 *  · THE RULE (`brand-contrast.ts`): the fill carries `#fff` or `#111` by the higher ratio (a `tight`
 *    colour is filled with its own light ink instead, carrying white); the ink is walked to 4.5:1
 *    against the panel's LEAST favourable text surface (`--mini-panel-2`) and against the brand's own
 *    soft wash, not against pure white or `#121212`; the edge is judged against the panel's ground.
 *
 * NEVER A FONT: the chat is Inter; the branding's fonts are for generated assets.
 *
 * All of it becomes ONE `<style data-mini-brand>` in the shadow root, per theme, so the answer follows
 * the system's light/dark without a listener, and a panel with no brand carries no such style at all.
 */

import { brandKey, brandSite, type WornBrand } from "../panel/brand-wear.js";
import { contrastRatio, inkOn, mixHex, normalizeHex, rgbOf, BRAND_EDGE_MIN, BRAND_TEXT_LIGHT, BRAND_TEXT_MIN, brandContrast } from "./brand-contrast.js";

export type BrandTheme = "light" | "dark";

/**
 * The embed's own surfaces (`src/mini/mini-css.ts`): `ground` is the panel (`--mini-void`), `worst` the
 * darkest (light) or lightest (dark) surface text sits on (`--mini-panel-2`), `soft` the wash's alpha.
 */
export const EMBED_SURFACES: Record<BrandTheme, { ground: string; worst: string; toward: string; soft: number }> = {
  light: { ground: "#ffffff", worst: "#ececee", toward: "#000000", soft: 0.12 },
  dark: { ground: "#0f0f10", worst: "#212124", toward: "#ffffff", soft: 0.18 },
};

export interface BrandTokens {
  "--mini-accent": string;
  /** Text in the brand's colour (links, prices, a done chip): the ink itself, never a mix of it. */
  "--mini-accent-ink": string;
  "--mini-brand": string;
  "--mini-on-brand": string;
  "--mini-brand-hover": string;
  "--mini-brand-soft": string;
  "--mini-brand-edge": string;
}

/** The embed's tokens for one colour in one theme, or null for something that is not a colour. */
export function embedBrandTokens(input: unknown, theme: BrandTheme): BrandTokens | null {
  const rule = brandContrast(input);
  if (!rule) return null;
  const p = EMBED_SURFACES[theme];
  const fill = rule.tight ? rule.light.ink : rule.color;
  const on = rule.tight ? BRAND_TEXT_LIGHT : rule.onColor;
  const ink = inkOn(inkOn(rule.color, p.worst, p.toward), mixHex(p.ground, fill, p.soft), p.toward);
  let hover = mixHex(fill, "#000000", on === BRAND_TEXT_LIGHT ? 0.1 : 0.08);
  if (contrastRatio(hover, on) < BRAND_TEXT_MIN) hover = mixHex(fill, "#ffffff", 0.08);
  if (contrastRatio(hover, on) < BRAND_TEXT_MIN) hover = fill;
  const line = `rgb(${rgbOf(ink).join(" ")} / 0.4)`;
  return {
    "--mini-accent": ink,
    "--mini-accent-ink": ink,
    "--mini-brand": fill,
    "--mini-on-brand": on,
    "--mini-brand-hover": hover,
    "--mini-brand-soft": `rgb(${rgbOf(fill).join(" ")} / ${p.soft})`,
    "--mini-brand-edge": contrastRatio(fill, p.ground) < BRAND_EDGE_MIN ? line : "transparent",
  };
}

/** The colour the embed paints: the site's own accent first, the workspace's primary colour second. */
export function brandColor(siteAccent: unknown, primaryColor: unknown): string | null {
  return normalizeHex(siteAccent) ?? normalizeHex(primaryColor);
}

/** The theme to pin, or null to follow the system: the site's own choice, then the workspace's. */
export function brandTheme(siteTheme: unknown, workspaceAppearance: unknown): BrandTheme | null {
  const pick = (v: unknown): BrandTheme | null => (v === "light" || v === "dark" ? v : null);
  return pick(siteTheme) ?? pick(workspaceAppearance);
}

/** Everything the panel paints from `/info` and the site's settings. */
export interface EmbedBrand {
  /** `data-theme` to write on `.mini`, or null (the site pinned one already, or follow the system). */
  theme: BrandTheme | null;
  tokens: { light: BrandTokens; dark: BrandTokens } | null;
}

export function embedBrand(input: {
  siteTheme: unknown;
  siteAccent: unknown;
  branding: unknown;
}): EmbedBrand {
  const b = input.branding && typeof input.branding === "object" ? (input.branding as Record<string, unknown>) : {};
  const color = brandColor(input.siteAccent, b.primaryColor);
  const light = color ? embedBrandTokens(color, "light") : null;
  const dark = color ? embedBrandTokens(color, "dark") : null;
  return { theme: brandTheme(input.siteTheme, b.appearance), tokens: light && dark ? { light, dark } : null };
}

/**
 * The stylesheet for a brand: the tokens per theme, and the rules that put the FILL where the chat links
 * put it (the visitor's own bubble, Send, a primary button, a selected chip). Specificity is chosen
 * against `mini-css.ts`: every theme block is `.mini` plus an attribute, and the sheet comes after the
 * panel's, so it wins where it must and a site's pinned `data-theme` still decides.
 */
export function brandCss(tokens: { light: BrandTokens; dark: BrandTokens }): string {
  const block = (t: BrandTokens): string =>
    Object.entries(t)
      .map(([k, v]) => `${k}:${v}`)
      .join(";");
  const L = block(tokens.light);
  const D = block(tokens.dark);
  return [
    `.mini{${L}}`,
    `@media (prefers-color-scheme: dark){.mini:not([data-theme="light"]){${D}}}`,
    `.mini[data-theme="dark"]{${D}}`,
    `.mini[data-theme="light"]{${L}}`,
    `.mini .mini-send,.mini .mv-btn.mv-primary,.mini .mini-ask button.yes,.mini .mv-pay{background:var(--mini-brand);color:var(--mini-on-brand);border-color:var(--mini-brand);box-shadow:inset 0 0 0 1px var(--mini-brand-edge)}`,
    `.mini .mini-send:hover,.mini .mv-btn.mv-primary:hover,.mini .mv-pay:hover{background:var(--mini-brand-hover)}`,
    `.mini .mini-row.me{background:var(--mini-brand);color:var(--mini-on-brand);box-shadow:inset 0 0 0 1px var(--mini-brand-edge)}`,
    `.mini .mini-row.me a{color:inherit}`,
  ].join("\n");
}

/**
 * THE BRAND AS THE PANEL WEARS IT AND THE BROWSER KEEPS IT (2026-10-15, `panel/brand-wear.ts`): the theme, the
 * stylesheet, and the two keys that say what it was computed from. One function for the two callers, so the copy
 * kept from `/info` and the one made from the worker's site-config are the same bytes for the same inputs.
 */
export function brandFor(appearance: { theme: string; accent?: string | null | undefined }, branding: unknown): WornBrand {
  const brand = embedBrand({ siteTheme: appearance.theme, siteAccent: appearance.accent, branding });
  const s = brandSite(appearance);
  return { theme: brand.theme, css: brand.tokens ? brandCss(brand.tokens) : "", s, k: brandKey(s, branding) };
}
