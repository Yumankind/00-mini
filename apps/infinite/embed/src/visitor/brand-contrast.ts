/**
 * THE BRAND CONTRAST RULE, for the embed.
 *
 *  · AS A FILL (the visitor's own bubble, Send, a primary button): the text on it is `#FFFFFF` or
 *    `#111111`, whichever has the higher WCAG ratio (a tie is white); under 4.5:1 even then, `tight`.
 *  · AS INK ON A PAGE (a link, a price, a chip): 4.5:1 on the surface, or the colour mixed toward black
 *    (light) or white (dark) in 5% sRGB steps until it is.
 *  · AN EDGE: a fill under 1.5:1 against its surface draws a hairline.
 *
 * Pure and dependency-free. It lives in `m/visitor.js` (the brand comes from the visitor door's `/info`),
 * never in `e.js`, whose byte budget is spoken for.
 */

export const BRAND_TEXT_LIGHT = "#ffffff";
export const BRAND_TEXT_DARK = "#111111";
export const BRAND_SURFACE_LIGHT = "#ffffff";
export const BRAND_SURFACE_DARK = "#121212";
export const BRAND_TEXT_MIN = 4.5;
export const BRAND_EDGE_MIN = 1.5;
export const BRAND_INK_STEP = 0.05;

/** `#abc`, `abc`, `#aabbcc` or `aabbcc` (any case) → `#aabbcc`, or null. */
export function normalizeHex(input: unknown): string | null {
  if (typeof input !== "string") return null;
  let s = input.trim().toLowerCase();
  if (s.startsWith("#")) s = s.slice(1);
  if (/^[0-9a-f]{3}$/.test(s)) s = s.split("").map((ch) => ch + ch).join("");
  return /^[0-9a-f]{6}$/.test(s) ? `#${s}` : null;
}

export function rgbOf(hex: string): [number, number, number] {
  const n = parseInt(hex.slice(1), 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

function hexOf([r, g, b]: [number, number, number]): string {
  return `#${[r, g, b].map((v) => Math.round(Math.min(255, Math.max(0, v))).toString(16).padStart(2, "0")).join("")}`;
}

/** WCAG 2.x relative luminance of a `#rrggbb` colour, 0 (black) to 1 (white). */
export function relativeLuminance(hex: string): number {
  const [r, g, b] = rgbOf(hex).map((v) => {
    const c = v / 255;
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  }) as [number, number, number];
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

/** WCAG contrast ratio between two `#rrggbb` colours, 1 to 21. */
export function contrastRatio(a: string, b: string): number {
  const la = relativeLuminance(a);
  const lb = relativeLuminance(b);
  const [hi, lo] = la >= lb ? [la, lb] : [lb, la];
  return (hi + 0.05) / (lo + 0.05);
}

/** `color` mixed toward `toward` by `t` (0..1), in sRGB. */
export function mixHex(color: string, toward: string, t: number): string {
  const a = rgbOf(color);
  const b = rgbOf(toward);
  return hexOf([a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t]);
}

/** The colour itself when it already reads at 4.5:1 on `surface`, else the first 5% step toward `toward` that does. */
export function inkOn(color: string, surface: string, toward: string): string {
  for (let i = 0; i <= Math.round(1 / BRAND_INK_STEP); i++) {
    const c = i === 0 ? color : mixHex(color, toward, i * BRAND_INK_STEP);
    if (contrastRatio(c, surface) >= BRAND_TEXT_MIN) return c;
  }
  return toward;
}

export interface BrandSurfaceJudgement {
  surface: string;
  ratio: number;
  readable: boolean;
  ink: string;
  edge: boolean;
}

export interface BrandContrast {
  color: string;
  onColor: string;
  onColorRatio: number;
  tight: boolean;
  light: BrandSurfaceJudgement;
  dark: BrandSurfaceJudgement;
}

function judge(color: string, surface: string, toward: string): BrandSurfaceJudgement {
  const ratio = contrastRatio(color, surface);
  return { surface, ratio, readable: ratio >= BRAND_TEXT_MIN, ink: inkOn(color, surface, toward), edge: ratio < BRAND_EDGE_MIN };
}

/** The whole rule for one brand colour, or null for something that is not a colour. */
export function brandContrast(input: unknown): BrandContrast | null {
  const color = normalizeHex(input);
  if (!color) return null;
  const onWhite = contrastRatio(color, BRAND_TEXT_LIGHT);
  const onDark = contrastRatio(color, BRAND_TEXT_DARK);
  const white = onWhite >= onDark;
  const onColorRatio = white ? onWhite : onDark;
  return {
    color,
    onColor: white ? BRAND_TEXT_LIGHT : BRAND_TEXT_DARK,
    onColorRatio,
    tight: onColorRatio < BRAND_TEXT_MIN,
    light: judge(color, BRAND_SURFACE_LIGHT, "#000000"),
    dark: judge(color, BRAND_SURFACE_DARK, "#ffffff"),
  };
}
