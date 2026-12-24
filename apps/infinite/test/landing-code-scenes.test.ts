/**
 * THE SEVEN CODE SCENES, RENDERED — and the arithmetic underneath them.
 *
 * `vue/server-renderer` runs `setup()` and the template in node with no DOM, the way the phase A
 * tests render `SplitHero` and `Reel`. What that buys is the one thing reading a `.vue` file as text
 * cannot: the component has to COMPILE and MOUNT, so a template error, a missing import or a prop
 * that does not exist fails here rather than on the deployed page.
 *
 * WHAT IS PINNED, AND WHY IT IS THE WHOLE MATRIX. A scene is handed `{ progress, active }` by TWO
 * surfaces — the landing's reel and the tour's modal — and the reel hands `active: false` and a
 * RUNNING clock to the scene fading in behind the current one (phase D: `reel.ts::ReelFrame.play`,
 * which is what turned the cross-fade into a dissolve). So every scene is rendered at the five points
 * of phase D's rhythm pass — 0, 0.1, 0.5, 0.9 and 1 — active and not: ten renders each, which covers
 * every part of a turn either surface reaches. A scene that divided by `progress`, indexed an array
 * by it, or read something that only exists while it is on screen would throw in one of them.
 *
 */
import { describe, expect, it } from "vitest";
import { createSSRApp } from "vue";
import { renderToString } from "vue/server-renderer";
import { CODE_SCENES } from "../src/landing/scenes/code/scenes.js";
import { CROSS_MS, SCENE_MS } from "../src/landing/reel.js";
import { beat, ease, easeOut, entrance, stagger, stepAt, typed } from "../src/landing/scenes/code/beats.js";

async function render(component: unknown, props: Record<string, unknown>): Promise<string> {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  return await renderToString(createSSRApp(component as any, props));
}

/** Phase D's rhythm pass, in as many words: every scene at the ends, the quarters and the middle. */
const POINTS = [0, 0.1, 0.5, 0.9, 1];

/**
 * Where the cross-fade hands a scene the stage — `CROSS_MS / SCENE_MS` of its own turn.
 *
 * The scene has been mounted and fading in since its own `progress: 0`, so by this point it must
 * have MOVED: a scene whose first beat opened later than this would arrive as a blank rectangle over
 * a finished picture, which is the cut phase D went looking for.
 */
const HANDOVER = CROSS_MS / SCENE_MS;

describe("every Code scene", () => {
  it("is the seven the plan names, in order", () => {
    expect(CODE_SCENES.map((s) => s.id)).toEqual(["terminal", "files", "git", "phone", "move", "brains", "face"]);
  });

  it("carries a caption and an aria sentence, and they are not the same sentence", () => {
    for (const scene of CODE_SCENES) {
      expect(scene.caption.length).toBeGreaterThan(8);
      // The caption is on the page as text already; the aria sentence says what the PICTURE shows.
      expect(scene.aria.length).toBeGreaterThan(20);
      expect(scene.aria).not.toBe(scene.caption);
    }
  });

  it.each(CODE_SCENES.map((s) => [s.id, s] as const))("renders %s at every progress, active and not", async (_id, scene) => {
    for (const progress of POINTS) {
      for (const active of [true, false]) {
        const html = await render(scene.component, { progress, active });
        expect(html).toContain("class=");
        expect(html).not.toContain("NaN");
        expect(html).not.toContain("undefined");
      }
    }
  });

  it("says which scene is fading in behind, so its CSS animations can stop", async () => {
    const html = await render(CODE_SCENES[0]!.component, { progress: 0.2, active: false });
    expect(html).toContain('data-active="no"');
  });

  it("has begun moving by the time the dissolve hands it the stage", async () => {
    for (const scene of CODE_SCENES) {
      const opening = await render(scene.component, { progress: 0, active: false });
      const arrived = await render(scene.component, { progress: HANDOVER, active: false });
      expect(arrived, scene.id).not.toBe(opening);
    }
  });

  it("ends its turn on a full frame rather than an empty one", async () => {
    // The cross-fade takes the LAST frame away, so a reveal that decayed back to nothing by
    // `progress: 1` would make the reel blink once per scene. Every scene's headline is at full
    // opacity at the end of its turn.
    for (const scene of CODE_SCENES) {
      const html = await render(scene.component, { progress: 1, active: true });
      expect(html).toContain("opacity:1");
    }
  });
});

describe("the beats", () => {
  it("clamps at both ends rather than wrapping", () => {
    expect(beat(0, 0.2, 0.6)).toBe(0);
    expect(beat(0.4, 0.2, 0.6)).toBeCloseTo(0.5, 5);
    expect(beat(1, 0.2, 0.6)).toBe(1);
    // A window that has closed answers 1 for ever: that is what keeps the last frame full.
    expect(beat(5, 0.2, 0.6)).toBe(1);
  });

  it("treats a window with no width as a switch, and nonsense as nothing", () => {
    expect(beat(0.4, 0.5, 0.5)).toBe(0);
    expect(beat(0.5, 0.5, 0.5)).toBe(1);
    expect(beat(Number.NaN, 0, 1)).toBe(0);
  });

  it("eases out — fast in, settling", () => {
    expect(easeOut(0)).toBe(0);
    expect(easeOut(1)).toBe(1);
    expect(easeOut(0.5)).toBeGreaterThan(0.5);
    expect(easeOut(-3)).toBe(0);
    expect(easeOut(Number.NaN)).toBe(0);
    expect(ease(0.5, 0, 1)).toBe(easeOut(0.5));
  });

  it("gives every entrance the same 160 ms of a four-second turn", () => {
    expect(entrance(0)).toBe(0);
    expect(entrance(0.04)).toBe(1);
    expect(entrance(1)).toBe(1);
  });

  it("holds the last step rather than wrapping to the first", () => {
    expect(stepAt(0, 4)).toBe(0);
    expect(stepAt(0.5, 4)).toBe(2);
    expect(stepAt(1, 4)).toBe(3);
    expect(stepAt(0.5, 0)).toBe(0);
    expect(stepAt(0, 4, 0.5, 1)).toBe(0);
    expect(stepAt(0.75, 4, 0.5, 1)).toBe(2);
  });

  it("types a prefix, never a slice from the middle", () => {
    expect(typed("ls -l", 0, 0, 1)).toBe("");
    expect(typed("ls -l", 1, 0, 1)).toBe("ls -l");
    expect("ls -l".startsWith(typed("ls -l", 0.5, 0, 1))).toBe(true);
  });

  it("staggers a list so it reads as growing rather than appearing", () => {
    const first = stagger(0.2, 0, 0.1, 0.05);
    const third = stagger(0.2, 2, 0.1, 0.05);
    expect(first).toBeGreaterThan(third);
    expect(stagger(1, 4, 0.1, 0.05)).toBe(1);
  });
});
