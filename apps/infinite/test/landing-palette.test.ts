/**
 * `src/landing/mini-site.css` is the system: one neutral base in light and dark, orange for Mini
 * Code, coral for Mini for Websites. What is pinned:
 *
 * · light is declared twice and identically (system light, and the app's explicit light toggle);
 * · the text pairs the file's header claims pass WCAG AA (4.5:1), computed here from the hex values
 *   rather than trusted from the comment;
 * · Overblast's violet is nowhere on the site (the ruling reverses the proposal's palette);
 * · the two product frames map the scenes' `--half-*` vocabulary onto the system.
 */
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const css = readFileSync(new URL("../src/landing/mini-site.css", import.meta.url), "utf8");

/** The declarations of the first block that starts at `head`, as a name → value map. */
function tokens(head: string): Record<string, string> {
  const at = css.indexOf(head);
  expect(at, head).toBeGreaterThan(-1);
  const open = css.indexOf("{", at + head.length - 1);
  let depth = 0;
  let end = open;
  for (let i = open; i < css.length; i++) {
    if (css[i] === "{") depth++;
    else if (css[i] === "}" && --depth === 0) {
      end = i;
      break;
    }
  }
  const body = css.slice(open + 1, end);
  return Object.fromEntries([...body.matchAll(/(--[\w-]+):\s*([^;]+);/g)].map((m) => [m[1]!, m[2]!.trim()]));
}

function luminance(hex: string): number {
  const c = hex.replace("#", "");
  const [r, g, b] = [0, 2, 4].map((i) => parseInt(c.slice(i, i + 2), 16) / 255).map((x) => (x <= 0.03928 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4));
  return 0.2126 * r! + 0.7152 * g! + 0.0722 * b!;
}
function contrast(a: string, b: string): number {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (hi! + 0.05) / (lo! + 0.05);
}

const dark = tokens(":root {");
const lightSystem = tokens(':root:not([data-theme="dark"]) {');
const lightToggle = tokens(':root[data-theme="light"] {');
const light = { ...dark, ...lightSystem };

describe("the site palette", () => {
  it("declares light twice, identically: the system's light and the app's light toggle", () => {
    expect(lightToggle).toEqual(lightSystem);
  });

  it("has one neutral base and exactly two product accents", () => {
    expect(dark["--mini-code"]).toBe("#ff6a2a");
    expect(dark["--mini-web"]).toBe("#f0555f");
    expect(light["--mini-bg"]).toBe("#f7f6f3");
    expect(dark["--mini-bg"]).toBe("#0f0f10");
  });

  it("passes AA for every text pair it claims, in both themes", () => {
    for (const [theme, t] of [
      ["light", light],
      ["dark", dark],
    ] as const) {
      for (const [ink, ground] of [
        ["--mini-ink", "--mini-bg"],
        ["--mini-ink-2", "--mini-bg"],
        ["--mini-muted", "--mini-bg"],
        ["--mini-muted", "--mini-surface"],
        ["--mini-code-text", "--mini-bg"],
        ["--mini-web-text", "--mini-bg"],
        ["--mini-web-text", "--mini-surface"],
      ]) {
        expect(contrast(t[ink]!, t[ground]!), `${theme}: ${ink} on ${ground}`).toBeGreaterThanOrEqual(4.5);
      }
      // The ink ON either accent fill.
      expect(contrast(t["--mini-on-accent"]!, t["--mini-code"]!), `${theme}: on orange`).toBeGreaterThanOrEqual(4.5);
      expect(contrast(t["--mini-on-accent"]!, t["--mini-web"]!), `${theme}: on coral`).toBeGreaterThanOrEqual(4.5);
    }
    // The terminal ground is dark in both themes, and its ink reads on it.
    expect(contrast(dark["--mini-code-ink"]!, dark["--mini-code-ground"]!)).toBeGreaterThanOrEqual(7);
  });

  it("maps the scenes' --half-* vocabulary onto the system in both product frames", () => {
    for (const frame of [".mini-code {", ".mini-web {"]) {
      const t = tokens(frame);
      for (const name of ["--half-ground", "--half-ink", "--half-accent", "--half-on-accent", "--half-accent-text", "--half-warm"]) {
        expect(t[name], `${frame} ${name}`).toBeTruthy();
      }
    }
    expect(tokens(".mini-code {")["--half-accent"]).toBe("var(--mini-code)");
    expect(tokens(".mini-web {")["--half-accent"]).toBe("var(--mini-web)");
  });

  it("keeps Overblast's violet off the site: this is 00 Mini's own palette", () => {
    const files = [
      "../src/landing/mini-site.css",
      "../src/landing/LandingPage.vue",
      "../src/landing/PromiseHero.vue",
      "../src/landing/FeaturesPage.vue",
      "../src/landing/SiteBar.vue",
      "../src/demo/DemoPage.vue",
    ];
    for (const f of files) {
      const text = readFileSync(new URL(f, import.meta.url), "utf8").toLowerCase();
      for (const violet of ["#6c5ce7", "#7d6ff0", "#5443d6", "#a29bfe"]) expect(text, `${f} ${violet}`).not.toContain(violet);
    }
  });
});
