/**
 * STUDIO VELA'S EIGHT SITTERS — the index's shape, the files it names, and the credits it owes.
 *
 * The eight used to be eight `.vue` files of flat SVG, and the thing this test held was that none of
 * them had a photograph in it. They ARE photographs now (`src/demo/portraits.ts` explains why), so
 * what needs holding has inverted: the index no longer carries its own pictures, it carries two
 * PATHS per sitter, and a path is a promise a test can check and a template cannot. A typo in a slug
 * used to be a compile error; it is now a broken image on the demo's home page that nothing else in
 * the build would notice.
 *
 * The second half is the credit. The Unsplash License requires no attribution, which is exactly the
 * reason to gate it: a field nobody can enforce is a field that quietly empties. So every sitter must
 * name a photographer, a source URL that goes somewhere a licence can be READ, and the licence by
 * name — never blank, never "free".
 *
 * `Portrait.vue` is mounted here too, through `vue/server-renderer`, which runs `setup()` and the
 * template in node with no DOM (the rule `test/landing-split-hero.test.ts` states). One component now
 * draws all eight, so the things worth pinning are the ones that are easy to lose in a refactor and
 * invisible until a reader is on a phone on a slow connection: the `srcset`, the lazy/eager split,
 * and the width/height that stop the portfolio reflowing under a thumb.
 */
import { existsSync, statSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { createSSRApp } from "vue";
import { renderToString } from "vue/server-renderer";
import Portrait from "../src/demo/Portrait.vue";
import {
  HERO_PORTRAIT_SLUG,
  PORTRAITS,
  type Portrait as PortraitData,
  portraitBySlug,
  portraitFullSrc,
  portraitThumbSrc,
} from "../src/demo/portraits.js";

const HERE = dirname(fileURLToPath(import.meta.url));
const PUBLIC = resolve(HERE, "../public");

/** A `/…` src as `portraits.ts` writes it, resolved to the file `vite` would actually serve. */
function onDisk(src: string): string {
  return resolve(PUBLIC, src.replace(/^\//, ""));
}

async function render(props: Record<string, unknown>): Promise<string> {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  return await renderToString(createSSRApp(Portrait as any, props));
}

const FIRST = PORTRAITS[0]!;

describe("the portrait index", () => {
  it("has eight sitters, each with a slug, a first name, a caption and an alt", () => {
    expect(PORTRAITS).toHaveLength(8);
    for (const p of PORTRAITS) {
      expect(p.slug, p.slug).toMatch(/^[a-z]+$/);
      expect(p.name.length, p.slug).toBeGreaterThan(1);
      expect(p.caption.length, p.slug).toBeGreaterThan(10);
      expect(p.alt.length, p.slug).toBeGreaterThan(20);
    }
  });

  it("gives every sitter a different slug, name and photograph", () => {
    expect(new Set(PORTRAITS.map((p) => p.slug)).size).toBe(8);
    expect(new Set(PORTRAITS.map((p) => p.name)).size).toBe(8);
    expect(new Set(PORTRAITS.map((p) => p.credit.source)).size).toBe(8);
  });

  it("keeps the fictional name OUT of the alt, which describes the photograph", () => {
    // The people in these frames are real and did not agree to be called Mariana. See portraits.ts.
    for (const p of PORTRAITS) {
      expect(p.alt.toLowerCase(), p.slug).not.toContain(p.name.toLowerCase());
    }
  });

  it("names a hero that is actually in the list", () => {
    expect(portraitBySlug(HERO_PORTRAIT_SLUG)).not.toBeNull();
    expect(portraitBySlug("nobody")).toBeNull();
  });
});

describe("every sitter's two files", () => {
  it("exists on disk under public/demo/portraits/, at both sizes", () => {
    for (const p of PORTRAITS) {
      for (const src of [portraitFullSrc(p), portraitThumbSrc(p)]) {
        expect(src, p.slug).toMatch(/^\/demo\/portraits\/[a-z-0-9]+\.jpg$/);
        expect(existsSync(onDisk(src)), `${p.slug}: ${src} is named but not in public/`).toBe(true);
      }
    }
  });

  it("stays inside the budget the plan set: 120 KB for the big one, 25 KB for the thumbnail", () => {
    // Eight of these load on one page. A portfolio that is a megabyte of JPEG is not a demo of a
    // widget, it is a demo of a slow website.
    for (const p of PORTRAITS) {
      expect(statSync(onDisk(portraitFullSrc(p))).size, p.slug).toBeLessThanOrEqual(122_880);
      expect(statSync(onDisk(portraitThumbSrc(p))).size, `${p.slug}-320`).toBeLessThanOrEqual(25_600);
    }
  });
});

describe("every sitter's credit", () => {
  it("names a photographer, a source URL and a licence", () => {
    for (const p of PORTRAITS) {
      expect(p.credit.photographer.length, p.slug).toBeGreaterThan(1);
      expect(p.credit.source, p.slug).toMatch(/^https:\/\/(unsplash\.com|www\.pexels\.com)\//);
      expect(p.credit.licence, p.slug).toMatch(/Unsplash License|Pexels License/);
    }
  });

  it("is visible to a reader, not only to a grep — CREDITS.md ships beside the files", () => {
    const credits = onDisk("/demo/portraits/CREDITS.md");
    expect(existsSync(credits)).toBe(true);
  });
});

describe("the Portrait component", () => {
  it("draws an img with the alt from the data, and both sizes in a srcset", async () => {
    const html = await render({ portrait: FIRST });
    expect(html).toContain("<img");
    expect(html).toContain(`alt="${FIRST.alt}"`);
    expect(html).toContain(`${portraitThumbSrc(FIRST)} 320w`);
    expect(html).toContain(`${portraitFullSrc(FIRST)} 720w`);
    expect(html).toContain('decoding="async"');
  });

  it("reserves its box with width and height, so eight of them cannot reflow the page", async () => {
    const html = await render({ portrait: FIRST, size: 220 });
    expect(html).toContain('width="220"');
    // 220 at the files' own 720 × 900 ratio.
    expect(html).toContain('height="275"');
    expect(html).toContain("aspect-ratio:720 / 900");
  });

  it("is lazy everywhere except the hero, which is eager and takes priority", async () => {
    expect(await render({ portrait: FIRST })).toContain('loading="lazy"');
    const hero = await render({ portrait: FIRST, eager: true });
    expect(hero).toContain('loading="eager"');
    expect(hero).toContain('fetchpriority="high"');
  });

  it("offers only the sips-made crop in a square frame, never a re-crop of the tall file", async () => {
    // The 320 is a centre crop `sips` chose; letting the browser cover-crop the 4:5 file instead
    // would move the face as the viewport or the pixel ratio changed.
    const html = await render({ portrait: FIRST, square: true });
    expect(html).toContain(portraitThumbSrc(FIRST));
    expect(html).not.toContain("srcset");
    expect(html).toContain("aspect-ratio:1 / 1");
  });

  it("wears the ivory mount by default and drops it when the dark reel asks", async () => {
    expect(await render({ portrait: FIRST })).toContain("is-matte");
    expect(await render({ portrait: FIRST, matte: false })).not.toContain("is-matte");
  });

  it("fills its column when fluid, and still knows its own shape", async () => {
    const html = await render({ portrait: FIRST, fluid: true, size: 220 });
    expect(html).toContain("width:100%");
    expect(html).toContain("aspect-ratio:720 / 900");
  });
});

describe("the demo's own copy", () => {
  it("never tells a reader the pictures are drawings any more", () => {
    // The claim used to be true and is the sort that outlives its truth in a footer.
    const stale = PORTRAITS.filter((p: PortraitData) => /drawn|drawing|illustrat/i.test(p.caption + p.alt));
    expect(stale.map((p) => p.slug)).toEqual([]);
  });
});
