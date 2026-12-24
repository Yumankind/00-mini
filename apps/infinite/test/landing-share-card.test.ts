/**
 * A link to mini.0-0.chat unfurled with no picture: `index.html` carried a title and a description
 * and nothing for Open Graph or X. Now it names `public/og.png`, rendered from `scripts/og-card.html`.
 * What is pinned: the tags, that each URL is absolute on the product origin, and that the file is the
 * PNG the tags say it is — 1200 × 630, and small enough that an unfurler fetches it.
 *
 */
import { readFileSync, statSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

const APP = join(dirname(fileURLToPath(import.meta.url)), "..");
const INDEX = readFileSync(join(APP, "index.html"), "utf8");
const CARD = join(APP, "public/og.png");

/** The content of `<meta property|name="key" content="…">` in the shell. */
function meta(key: string): string | null {
  const m = new RegExp(`<meta\\s+(?:property|name)="${key.replace(/[:.]/g, "\\$&")}"\\s+content="([^"]*)"`).exec(INDEX);
  return m ? m[1]! : null;
}

/** Width and height out of a PNG's IHDR chunk, with the signature checked first. */
function pngSize(file: string): { width: number; height: number } {
  const bytes = readFileSync(file);
  expect([...bytes.subarray(0, 8)]).toEqual([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
  expect(bytes.subarray(12, 16).toString("ascii")).toBe("IHDR");
  return { width: bytes.readUInt32BE(16), height: bytes.readUInt32BE(20) };
}

describe("the share card", () => {
  it("is named by Open Graph and by X, as an absolute URL on the product origin", () => {
    expect(meta("og:image")).toBe("https://mini.0-0.chat/og.png");
    expect(meta("twitter:image")).toBe("https://mini.0-0.chat/og.png");
    expect(meta("twitter:card")).toBe("summary_large_image");
    expect(meta("og:url")).toBe("https://mini.0-0.chat/");
    expect(meta("og:type")).toBe("website");
    for (const key of ["og:title", "og:description", "og:site_name", "og:image:alt", "twitter:title", "twitter:description"]) {
      expect(meta(key)?.length ?? 0, key).toBeGreaterThan(5);
    }
  });

  it("is a 1200 × 630 PNG, the size its own tags declare", () => {
    const { width, height } = pngSize(CARD);
    expect({ width, height }).toEqual({ width: 1200, height: 630 });
    expect(meta("og:image:width")).toBe(String(width));
    expect(meta("og:image:height")).toBe(String(height));
    expect(meta("og:image:type")).toBe("image/png");
  });

  it("stays small enough for every unfurler to fetch (under 200 KB)", () => {
    expect(statSync(CARD).size).toBeLessThan(200 * 1024);
  });

  it("keeps its source beside the script that renders it", () => {
    const source = readFileSync(join(APP, "scripts/og-card.html"), "utf8");
    expect(source).toContain("An AI agent you don't install.");
    expect(source).toContain("width: 1200px; height: 630px;");
    const render = readFileSync(join(APP, "scripts/render-og.mjs"), "utf8");
    expect(render).toContain("og-card.html");
    expect(render).toContain('"public", "og.png"');
  });
});

describe("the landing page's shape", () => {
  const landing = readFileSync(join(APP, "src/landing/LandingPage.vue"), "utf8");
  const template = landing.slice(landing.indexOf("<template>"), landing.lastIndexOf("</template>"));

  it("has exactly one <h1>, the hero's visible promise, and no hidden stand-in", () => {
    expect(template.match(/<h1\b/g) ?? []).toHaveLength(0);
    const hero = readFileSync(join(APP, "src/landing/PromiseHero.vue"), "utf8");
    const heroTemplate = hero.slice(hero.indexOf("<template>"), hero.lastIndexOf("</template>"));
    expect(heroTemplate.match(/<h1\b/g) ?? []).toHaveLength(1);
    expect(heroTemplate).toMatch(/<h1 id="hero-promise" class="hero-promise">\{\{ PROMISE \}\}<\/h1>/);
    // The two cards stay <h2>s under it.
    expect(heroTemplate.match(/<h2\b/g) ?? []).toHaveLength(2);
  });

  it("keeps the #install band's side gutter: .landing-section only zeroes the block axis", () => {
    const rule = /\.landing-section\s*\{([^}]*)\}/.exec(landing);
    expect(rule).not.toBeNull();
    expect(rule![1]).toMatch(/padding-block:\s*0/);
    expect(rule![1]).not.toMatch(/(^|[\s;])padding:\s*0/);
    // …and the gutter it keeps is `.story-inner`'s.
    expect(landing).toMatch(/\.story-inner\s*\{[^}]*padding:\s*0 24px/);
    const embed = readFileSync(join(APP, "src/landing/EmbedSection.vue"), "utf8");
    expect(embed).toMatch(/<section id="install"[^>]*class="landing-section story-inner"/);
  });
});
