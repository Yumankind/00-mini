/**
 * THE BRAND ON THE EMBED.
 *
 *   · The rule is the worker's: `embed/src/visitor/brand-contrast.ts` answers every case of the SHARED
 *     fixture the worker's and the chat links' suites assert, and
 *     equals the worker's own module over a sweep whenever the sibling checkout is on this machine.
 *   · The embed applies it to ITS surfaces: every fill carries text at 4.5:1 (or is `tight` and filled with
 *     its own ink), every ink reads at 4.5:1 on the panel's least favourable surface, in both themes.
 *   · The theme: the site's pin first, then the workspace's, then the system. The colour: the site's
 *     accent first, then the workspace's. Never a font.
 */
import { existsSync, readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import {
  BRAND_TEXT_MIN,
  brandContrast,
  contrastRatio,
  inkOn,
  mixHex,
  normalizeHex,
  relativeLuminance,
} from "../../embed/src/visitor/brand-contrast.js";
import { EMBED_SURFACES, brandColor, brandCss, brandTheme, embedBrand, embedBrandTokens } from "../../embed/src/visitor/brand.js";

const FIXTURE = new URL("./fixtures/brand-guard.json", import.meta.url);
const SIBLING_RULE = new URL("../../../../../server/worker/src/social/brand-contrast.ts", import.meta.url);

const round4 = (n: number): number => Math.round(n * 10_000) / 10_000;
function rounded<T>(value: T): T {
  if (typeof value === "number") return round4(value) as T;
  if (value && typeof value === "object") return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, rounded(v)])) as T;
  return value;
}

describe("the rule is the worker's rule", () => {
  it("answers every case of the shared fixture", () => {
    const fixture = JSON.parse(readFileSync(FIXTURE, "utf8")) as { cases: Array<{ name: string; input: unknown; rule: unknown }> };
    expect(fixture.cases.length).toBeGreaterThanOrEqual(15);
    for (const c of fixture.cases) expect(rounded(brandContrast(c.input)), c.name).toEqual(c.rule);
  });

  it("is WCAG 2.x arithmetic", () => {
    expect(relativeLuminance("#000000")).toBe(0);
    expect(contrastRatio("#000000", "#ffffff")).toBeCloseTo(21, 6);
    expect(contrastRatio("#767676", "#ffffff")).toBeCloseTo(4.54, 2);
    expect(mixHex("#000000", "#ffffff", 0.5)).toBe("#808080");
    expect(normalizeHex(" #ABC ")).toBe("#aabbcc");
    for (const bad of ["red", "#12345", "", null, 7]) expect(normalizeHex(bad)).toBeNull();
    expect(inkOn("#f4d35e", "#ffffff", "#000000")).toBe("#867434");
  });

  it("equals the worker's own module over a sweep, when the sibling checkout is here", async () => {
    if (!existsSync(SIBLING_RULE)) return; // CI has no sibling: the fixture above is the contract then
    const worker = (await import(/* @vite-ignore */ SIBLING_RULE.href)) as { brandContrast: (x: unknown) => unknown };
    for (let i = 0; i < 400; i++) {
      const hex = `#${((i * 2654435761) >>> 8).toString(16).padStart(6, "0").slice(-6)}`;
      expect(brandContrast(hex), hex).toEqual(worker.brandContrast(hex));
    }
  });
});

describe("the embed paints by it", () => {
  const sweep = Array.from({ length: 160 }, (_, i) => `#${((i * 40503 + 12345) * 977 % 0xffffff).toString(16).padStart(6, "0")}`);

  it("carries text at 4.5:1 on every fill, and ink at 4.5:1 on the panel's worst surface, in both themes", () => {
    for (const color of [...sweep, "#6c5ce7", "#f4d35e", "#1b2a41", "#7a7a7a", "#ffffff", "#000000"]) {
      for (const theme of ["light", "dark"] as const) {
        const tok = embedBrandTokens(color, theme)!;
        expect(contrastRatio(tok["--mini-brand"], tok["--mini-on-brand"]), `${color} ${theme} fill`).toBeGreaterThanOrEqual(BRAND_TEXT_MIN);
        expect(contrastRatio(tok["--mini-accent"], EMBED_SURFACES[theme].worst), `${color} ${theme} ink`).toBeGreaterThanOrEqual(BRAND_TEXT_MIN);
        expect(contrastRatio(tok["--mini-brand-hover"], tok["--mini-on-brand"]), `${color} ${theme} hover`).toBeGreaterThanOrEqual(BRAND_TEXT_MIN);
        expect(tok["--mini-accent-ink"]).toBe(tok["--mini-accent"]);
      }
    }
  });

  it("fills a tight colour with its own ink, carrying white, and edges a fill that melts into the page", () => {
    const tight = embedBrandTokens("#7a7a7a", "light")!;
    expect(tight["--mini-on-brand"]).toBe("#ffffff");
    expect(tight["--mini-brand"]).toBe(brandContrast("#7a7a7a")!.light.ink);
    expect(embedBrandTokens("#f4d35e", "light")!["--mini-brand-edge"]).not.toBe("transparent");
    expect(embedBrandTokens("#f4d35e", "dark")!["--mini-brand-edge"]).toBe("transparent");
    expect(embedBrandTokens("#1b2a41", "dark")!["--mini-brand-edge"]).not.toBe("transparent");
    expect(embedBrandTokens("nope", "light")).toBeNull();
  });

  it("takes the site's own choices first and the workspace's after", () => {
    expect(brandTheme("dark", "light")).toBe("dark");
    expect(brandTheme("auto", "light")).toBe("light");
    expect(brandTheme("auto", "auto")).toBeNull();
    expect(brandTheme(undefined, undefined)).toBeNull();
    expect(brandColor("#5CC8E8", "#6c5ce7")).toBe("#5cc8e8");
    expect(brandColor(undefined, "#6C5CE7")).toBe("#6c5ce7");
    expect(brandColor(undefined, "violet")).toBeNull();
    const brand = embedBrand({ siteTheme: "auto", siteAccent: undefined, branding: { primaryColor: "#6c5ce7", appearance: "dark", fontFamily: "Comic Sans MS" } });
    expect(brand.theme).toBe("dark");
    expect(brand.tokens?.light["--mini-brand"]).toBe("#6c5ce7");
    // No colour anywhere: the stylesheet's own mint and ink stand, untouched.
    expect(embedBrand({ siteTheme: "auto", siteAccent: undefined, branding: {} })).toEqual({ theme: null, tokens: null });
  });

  it("writes one sheet that follows the system and yields to a pinned theme, and never a font", () => {
    const css = brandCss(embedBrand({ siteTheme: "auto", siteAccent: undefined, branding: { primaryColor: "#6c5ce7" } }).tokens!);
    expect(css).toContain('@media (prefers-color-scheme: dark){.mini:not([data-theme="light"]){');
    expect(css).toContain('.mini[data-theme="dark"]{');
    expect(css).toContain('.mini[data-theme="light"]{');
    expect(css).toContain(".mini .mini-row.me{background:var(--mini-brand);color:var(--mini-on-brand)");
    expect(css).toContain(".mini .mini-send,");
    expect(css).not.toMatch(/font-family|--mini-font/);
  });

  it("is reconciled by the visitor module from /info through the one function the panel wears it with", () => {
    const ui = readFileSync(new URL("../../embed/src/visitor/ui.ts", import.meta.url), "utf8");
    const paint = ui.slice(ui.indexOf("const paintBrand = (): void => {"), ui.indexOf("// ── documents to sign"));
    // 2026-10-15: the panel wears the brand from its first frame (`panel/brand-wear.ts`); `/info` only reconciles.
    expect(paint).toContain("const brand = brandFor(o.config.appearance, business.branding);");
    expect(paint).toContain("wearBrand(surface.shadow, brand, o.config.appearance.theme);");
    expect(paint).toContain("o.keepBrand?.(brand);");
    expect(ui).toMatch(/surface\.identity\([^\n]+\n[^\n]*surface\.business\(business\.name\);\n\s+paintBrand\(\);/);
    const panel = readFileSync(new URL("../../embed/src/panel/panel.ts", import.meta.url), "utf8");
    expect(ui.match(/fontFamily/g)?.length).toBe(2);
    expect(ui).toContain("wordmarkFont(business.branding?.fontFamily)"); // checked here, in the lazy module
    expect(panel).toContain('wordmark.style.setProperty("--mini-wordmark-font", font ? `"${font}",var(--mini-font)` : "");');
    for (const src of [ui, panel]) expect(src).not.toMatch(/@font-face|FontFace\(|fonts\.googleapis/);
  });
});
