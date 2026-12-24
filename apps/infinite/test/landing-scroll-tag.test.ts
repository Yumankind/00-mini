/**
 * `vue/server-renderer` in node: the component has to COMPILE and MOUNT to produce this markup.
 */
import { describe, expect, it } from "vitest";
import { createSSRApp } from "vue";
import { renderToString } from "vue/server-renderer";
import ScrollTag from "../src/landing/ScrollTag.vue";
import { TAG_OFF_PX, TAG_ON_PX, bandProgress, tagShown } from "../src/landing/hero-scroll.js";

async function render(props: Record<string, unknown> = {}): Promise<string> {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  return await renderToString(createSSRApp(ScrollTag as any, props));
}

describe("ScrollTag", () => {
  it("reads as the plain mark while the hero is still the page", async () => {
    const html = await render({ shown: false });
    expect(html).toContain('aria-label="00"');
    expect(html).toContain("Mini");
    expect(html).not.toContain("split-bubble");
    expect(html).toContain('data-shown="no"');
  });

  it("puts the bubble on once the hero has gone", async () => {
    const html = await render({ shown: true });
    expect(html).toContain('data-shown="yes"');
    const bubble = /<span class="split-bubble split-bubble-sm">([^<]*)<\/span>/.exec(html)?.[1] ?? "";
    expect(bubble).toBe("for Websites");
    expect(/aria-label="00"[\s\S]*?Mini[\s\S]*?class="split-bubble/.test(html)).toBe(true);
  });

  it("wears the Websites product's frame, since the story below is that product's", async () => {
    expect(await render({ shown: true })).toContain('class="landing-tag mini-web"');
  });

  it("takes no pointer and no reading order while it is down", async () => {
    const down = /<button[^>]*>/.exec(await render({ shown: false }))?.[0] ?? "";
    expect(down).toContain("inert");
    expect(down).toContain('aria-hidden="true"');
    const up = /<button[^>]*>/.exec(await render({ shown: true }))?.[0] ?? "";
    expect(up).not.toContain("inert");
    expect(up).not.toContain("aria-hidden");
  });

  it("is a button whose name says where it goes", async () => {
    const html = await render({ shown: true });
    expect(html).toContain('type="button"');
    expect(html).toContain('aria-label="00 Mini for Websites — back to the top"');
  });

  it("renders with no props at all rather than taking the page down", async () => {
    expect(await render()).toContain("landing-tag");
  });
});

describe("tagShown", () => {
  it("is down while the hero's bottom is still well inside the screen", () => {
    expect(tagShown(800)).toBe(false);
    expect(tagShown(TAG_ON_PX + 1)).toBe(false);
  });

  it("comes up once the hero's bottom passes the top band, and stays up until it comes back", () => {
    expect(tagShown(TAG_ON_PX - 1, false)).toBe(true);
    expect(tagShown(TAG_OFF_PX - 1, true)).toBe(true);
    expect(tagShown(TAG_OFF_PX + 1, true)).toBe(false);
  });

  it("flips once in each direction over a jog across the boundary", () => {
    let was = false;
    let flips = 0;
    for (let i = 0; i <= 40; i++) {
      const px = i <= 20 ? 140 - i * 5 : 40 + (i - 20) * 5;
      const now = tagShown(px, was);
      if (now !== was) flips++;
      was = now;
    }
    expect(flips).toBe(2);
    expect(was).toBe(false);
  });

  it("keeps its previous answer for a measurement taken before layout", () => {
    expect(tagShown(Number.NaN, true)).toBe(true);
    expect(tagShown(Number.NaN, false)).toBe(false);
  });
});

describe("bandProgress", () => {
  it("is 0 below 82 % of the screen, 1 above 18 %, and linear between", () => {
    expect(bandProgress(900, 1000)).toBe(0);
    expect(bandProgress(100, 1000)).toBe(1);
    expect(bandProgress(500, 1000)).toBeCloseTo(0.5, 5);
  });

  it("answers 0 rather than NaN before layout", () => {
    expect(bandProgress(0, 0)).toBe(0);
    expect(bandProgress(Number.NaN, 800)).toBe(0);
  });
});
