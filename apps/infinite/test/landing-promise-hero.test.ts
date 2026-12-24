/**
 * THE HERO AND THE REEL, RENDERED (2026-09-25 redesign: one promise, then two doors).
 *
 * `vue/server-renderer` runs `setup()` and the template in node with no DOM. What it buys is the one
 * thing reading the `.vue` file as text cannot: the component actually has to COMPILE and MOUNT to
 * produce this markup, so a template error, a missing import or a prop that does not exist fails
 * here rather than on the deployed page.
 *
 */
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { createSSRApp } from "vue";
import { renderToString } from "vue/server-renderer";
import PromiseHero from "../src/landing/PromiseHero.vue";
import Reel from "../src/landing/Reel.vue";
import { CODE_SCENES, WEB_SCENES } from "../src/landing/scenes/index.js";
import { FREE_LINE, PROMISE, PROMISE_LEAD } from "../src/landing/sections.js";
import { layerOpacities } from "../src/landing/reel.js";

async function render(component: unknown, props: Record<string, unknown> = {}): Promise<string> {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  return await renderToString(createSSRApp(component as any, props));
}

const heroSource = readFileSync(new URL("../src/landing/PromiseHero.vue", import.meta.url), "utf8");
const landingSource = readFileSync(new URL("../src/landing/LandingPage.vue", import.meta.url), "utf8");

describe("PromiseHero", () => {
  it("opens on the promise as the page's one visible h1, then the lead", async () => {
    const html = await render(PromiseHero);
    expect(PROMISE).toBe("An AI agent you don't install.");
    const h1 = /<h1[^>]*>([^<]*)<\/h1>/.exec(html);
    expect(h1?.[1]).toBe("An AI agent you don&#39;t install.");
    expect(html.match(/<h1/g) ?? []).toHaveLength(1);
    // The promise comes before either product is named.
    expect(html.indexOf("<h1")).toBeLessThan(html.indexOf("Mini Code"));
    expect(html.indexOf("<h1")).toBeLessThan(html.indexOf("for Websites"));
    expect(html).toContain(PROMISE_LEAD.replace(/'/g, "&#39;"));
  });

  it("gives each card its audience first, then its product", async () => {
    const html = await render(PromiseHero);
    const code = html.slice(html.indexOf("hero-card-code"), html.indexOf("hero-card-web"));
    const web = html.slice(html.indexOf("hero-card-web"));
    expect(code).toContain(">For builders<");
    expect(web).toContain(">For your website<");
    expect(code.indexOf("For builders")).toBeLessThan(code.indexOf("Mini Code"));
    expect(web.indexOf("For your website")).toBeLessThan(web.indexOf("for Websites"));
    // Each card is its product's frame, so its scenes read orange or coral and never name a colour.
    expect(html).toMatch(/class="hero-card hero-card-code mini-code"/);
    expect(html).toMatch(/class="hero-card hero-card-web mini-web"/);
  });

  it("leads with the Websites card on a phone (ruling D1)", () => {
    const narrow = heroSource.slice(heroSource.indexOf("@media (max-width: 899px)"));
    expect(narrow).toMatch(/\.hero-card-web\s*\{\s*order:\s*-1;/);
    // And the desktop reading order is Code, then Websites.
    expect(heroSource.indexOf("hero-card-code mini-code")).toBeLessThan(heroSource.indexOf("hero-card-web mini-web"));
  });

  it("says the Websites card's two naming words in a bubble, inline in its heading", async () => {
    const html = await render(PromiseHero);
    const head = /<h2 id="hero-web-title"[^>]*>([\s\S]*?)<\/h2>/.exec(html)?.[1] ?? "";
    const bubble = /<span class="split-bubble"[^>]*>([^<]*)<\/span>/.exec(head)?.[1] ?? "";
    expect(bubble).toBe("for Websites");
    expect(/aria-label="00"[\s\S]*?Mini[\s\S]*?class="split-bubble"/.test(head)).toBe(true);
    // One bubble, one voice: the Code card stays typographic.
    expect(html.match(/class="split-bubble"/g) ?? []).toHaveLength(1);
  });

  it("draws the 00 of both product names as the pixel face", async () => {
    const html = await render(PromiseHero);
    expect(html.match(/class="wordface[^"]*"/g) ?? []).toHaveLength(2);
  });

  it("keeps both reels, both calls to action and both secondary links", async () => {
    const html = await render(PromiseHero);
    expect(html.match(/class="reel hero-reel"/g) ?? []).toHaveLength(2);
    expect(html).toContain("Open Mini Code");
    expect(html).toContain("Try it on a demo website");
    expect(html).toContain('href="/features"');
    expect(html).toContain('href="#install"');
    expect(html).toContain("See all features");
    expect(html).toContain("Install it on yours");
  });

  it("titles the secondary links from the feature data, so the two cannot disagree", async () => {
    const html = await render(PromiseHero);
    expect(html).toContain("Files and terminal");
    expect(html).toContain("Your websites");
  });

  it("ends on the free row once, in the sentence the rest of the page uses, without 'never by us'", async () => {
    const html = await render(PromiseHero);
    expect(html.split(FREE_LINE).length - 1).toBe(1);
    expect(FREE_LINE).toBe("Free. Local brains cost nothing. A cloud brain is optional and billed by use.");
    expect(FREE_LINE).not.toContain("never by us");
  });

  it("names no colour: the cards read the system's tokens", () => {
    const style = heroSource.slice(heroSource.indexOf("<style>"));
    expect(style).not.toMatch(/#[0-9a-f]{3,8}\b/i);
  });
});

describe("the landing page around it", () => {
  it("has the site header, the hero, and no hidden stand-in h1 any more", () => {
    expect(landingSource).toContain("<SiteBar current=\"home\" />");
    expect(landingSource).toContain("<PromiseHero />");
    expect(landingSource).not.toContain("landing-sr-only\">00 Mini");
    expect(landingSource).not.toContain("SplitHero");
  });

  it("tells the Websites story in coral on the page's own ground, and closes on Mini Code's frame", () => {
    expect(landingSource).toContain('class="story mini-web mini-on-page"');
    expect(landingSource).toMatch(/class="story-band story-band-code mini-code"/);
  });
});

describe("Reel", () => {
  it("opens on the first scene, with its caption", async () => {
    const html = await render(Reel, { scenes: CODE_SCENES, label: "the Code reel" });
    expect(html).toContain(`data-scene="${CODE_SCENES[0]!.id}"`);
    expect(html).toContain(CODE_SCENES[0]!.caption);
  });

  it("names the stage with the scene's own aria sentence", async () => {
    const html = await render(Reel, { scenes: WEB_SCENES, label: "the Websites reel" });
    expect(html).toContain("the Websites reel");
    // The sentence describes the picture; the caption is already on the page as text.
    expect(html).toContain(WEB_SCENES[0]!.aria.slice(0, 24));
  });

  it("gives every scene a dot to step to, labelled", async () => {
    const html = await render(Reel, { scenes: CODE_SCENES, label: "the Code reel" });
    expect(html.match(/class="reel-dot[^"]*"/g) ?? []).toHaveLength(CODE_SCENES.length);
    expect(html).toContain('aria-current="true"');
    // The dots are real buttons for everybody, not a control that only appears for the people who
    // need it — a control that only appears under reduced motion is a control nobody tests.
    expect(html).toContain('type="button"');
  });

  it("mounts only the current scene while nothing is fading, and opens it already running", async () => {
    const html = await render(Reel, { scenes: CODE_SCENES, label: "the Code reel" });
    expect(html).not.toContain("reel-layer-next");
    // 0.150, not 0.000: a scene's own clock starts when it begins fading in, which is what makes the
    // cross-fade a dissolve rather than a cut (`reel.ts::ReelFrame.play`). The first painted frame of
    // the reel is therefore scene one 600 ms in — composed, and never an empty stage.
    expect(html).toContain('data-progress="0.150"');
  });

  it("renders a reel with no scenes rather than taking the page down", async () => {
    const html = await render(Reel, { scenes: [], label: "an empty reel" });
    expect(html).toContain("reel");
  });
});

/**
 * · the stage has `overflow: hidden`, so no scene can ever print outside the picture;
 * · the stage has a DEFINITE height on the phone — not `min-height`, which would make the card as
 *   tall as whichever of seven scenes was playing and change the document's height every five
 *   seconds under a moving thumb;
 * · and `--sc-base` is small enough that the tallest Code scene fits inside that height (243.6 px
 *   in 250 px at 11 px, measured at a 360 px viewport). The two are a pair.
 */
describe("the hero's phone heights", () => {
  const files = readFileSync(new URL("../src/landing/scenes/code/Files.vue", import.meta.url), "utf8");
  const tour = readFileSync(new URL("../src/tour/TourModal.vue", import.meta.url), "utf8");

  /** The text of one `{ … }` block, from the first `{` after `head`, brace-matched. */
  function block(source: string, head: string): string {
    const at = source.indexOf(head);
    expect(at, head).toBeGreaterThan(-1);
    const open = source.indexOf("{", at);
    let depth = 0;
    for (let i = open; i < source.length; i += 1) {
      if (source[i] === "{") depth += 1;
      else if (source[i] === "}") {
        depth -= 1;
        if (depth === 0) return source.slice(open + 1, i);
      }
    }
    throw new Error(`unclosed block after ${head}`);
  }

  const narrow = block(landingSource.slice(landingSource.indexOf("UNDER 900 px")), "@media (max-width: 899px)");

  it("clips the stage, so no scene can paint on the caption", () => {
    expect(block(landingSource, ".reel-stage {")).toContain("overflow: hidden");
  });

  it("gives the stage ONE height for all seven scenes on the phone, big enough for the tallest", () => {
    const height = /\bheight:\s*(\d+)px/.exec(block(narrow, ".reel-stage {"))?.[1];
    expect(height, "the phone stage needs a definite pixel height").toBeDefined();
    const base = /--sc-base:\s*([\d.]+)px/.exec(block(narrow, ".hero-card-code {"))?.[1];
    expect(base, "the phone Code card sets --sc-base").toBeDefined();
    expect(Number(base)).toBeLessThanOrEqual(11);
    expect(Number(height)).toBeGreaterThanOrEqual(250);
  });

  it("lets a scene ask its STAGE how wide it is, and names that container on both hosts", () => {
    expect(files).toContain("@container scene (max-width: 560px)");
    expect(/@media[^{}@]*\)\s*\{\s*\.panes/.test(files)).toBe(false);
    expect(block(landingSource, ".reel-stage {")).toContain("container-name: scene");
    expect(block(tour, ".tour-stage {")).toContain("container-name: scene");
  });
});

describe("layerOpacities", () => {
  it("never shows both layers at once", () => {
    for (let i = 0; i <= 100; i++) {
      const { current, incoming } = layerOpacities(i / 100);
      expect(current > 0 && incoming > 0).toBe(false);
    }
  });

  it("starts on the outgoing scene and ends on the incoming one", () => {
    expect(layerOpacities(0)).toEqual({ current: 1, incoming: 0 });
    expect(layerOpacities(1)).toEqual({ current: 0, incoming: 1 });
    expect(layerOpacities(0.5)).toEqual({ current: 0, incoming: 0 });
  });

  it("clamps what it is given", () => {
    expect(layerOpacities(-1)).toEqual({ current: 1, incoming: 0 });
    expect(layerOpacities(2)).toEqual({ current: 0, incoming: 1 });
    expect(layerOpacities(Number.NaN)).toEqual({ current: 1, incoming: 0 });
  });
});

/** The reel's own template reads the two numbers, and not `1 - fade` / `fade` any more. */
describe("Reel's layers", () => {
  const reel = readFileSync(new URL("../src/landing/Reel.vue", import.meta.url), "utf8");
  it("draws each layer from layerOpacities", () => {
    expect(reel).toContain(':style="{ opacity: layers.current }"');
    expect(reel).toContain(':style="{ opacity: layers.incoming }"');
    expect(reel).not.toContain("opacity: 1 - fade");
  });
});
