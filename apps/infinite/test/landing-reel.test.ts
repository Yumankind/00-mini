/**
 * THE REEL'S CLOCK. Two halves of the landing each loop seven scenes for about half a minute, and
 * the whole of that rhythm is one pure function of elapsed milliseconds — which is the only reason a
 * test can ask what the thirty-first second looks like without waiting thirty-one seconds for it.
 *
 * What would break quietly: the wrap. A reel is a RING, so the last scene cross-fades into the first
 * one and a clock that went backwards (which happens — a paused tab, a `performance.now()` baseline
 * reset) must land inside the ring rather than one turn behind it or off the front of the list.
 */
import { describe, expect, it } from "vitest";
import { CROSS_MS, SCENE_MS, crossFade, reelRunning, sceneAt, stepScene } from "../src/landing/reel.js";
import { CODE_SCENES, WEB_SCENES } from "../src/landing/scenes/index.js";

const SEVEN = [0, 1, 2, 3, 4, 5, 6];

describe("sceneAt", () => {
  it("starts on the first scene", () => {
    expect(sceneAt(0, SEVEN)).toEqual({ index: 0, progress: 0, next: null, play: CROSS_MS / SCENE_MS, nextPlay: 0 });
  });

  it("advances one scene per turn, and reports how far through it is", () => {
    expect(sceneAt(SCENE_MS * 0 + 1000, SEVEN).index).toBe(0);
    expect(sceneAt(SCENE_MS * 1 + 1000, SEVEN).index).toBe(1);
    expect(sceneAt(SCENE_MS * 6 + 1000, SEVEN).index).toBe(6);
    expect(sceneAt(SCENE_MS / 2, SEVEN).progress).toBeCloseTo(0.5, 5);
    expect(sceneAt(SCENE_MS * 3 + SCENE_MS / 4, SEVEN).progress).toBeCloseTo(0.25, 5);
  });

  it("loops: the seventh scene is followed by the first, not by nothing", () => {
    const loop = SCENE_MS * SEVEN.length;
    expect(sceneAt(loop, SEVEN).index).toBe(0);
    expect(sceneAt(loop + SCENE_MS + 10, SEVEN).index).toBe(1);
    // Thirty-one seconds in, which is past one whole loop of seven four-second scenes.
    expect(sceneAt(31_000, SEVEN).index).toBe(sceneAt(31_000 + loop, SEVEN).index);
  });

  it("cross-fades into the NEXT scene only in the tail of a turn", () => {
    expect(sceneAt(SCENE_MS - CROSS_MS - 1, SEVEN).next).toBeNull();
    expect(sceneAt(SCENE_MS - CROSS_MS + 1, SEVEN).next).toBe(1);
    expect(sceneAt(SCENE_MS - 1, SEVEN).next).toBe(1);
    // The ring closes: the last scene fades into the first, never into a hard cut once per loop.
    expect(sceneAt(SCENE_MS * 7 - 1, SEVEN).next).toBe(0);
  });

  it("wraps a clock that went backwards instead of indexing off the front of the list", () => {
    const frame = sceneAt(-1000, SEVEN);
    expect(frame.index).toBe(6);
    expect(frame.index).toBeGreaterThanOrEqual(0);
    expect(frame.index).toBeLessThan(SEVEN.length);
    expect(sceneAt(-SCENE_MS * 9, SEVEN).index).toBe(5);
  });

  it("survives a list with no scenes and a clock that is not a number", () => {
    expect(sceneAt(1234, [])).toEqual({ index: 0, progress: 0, next: null, play: 0, nextPlay: 0 });
    expect(sceneAt(Number.NaN, SEVEN).index).toBe(0);
    expect(sceneAt(Number.POSITIVE_INFINITY, SEVEN).index).toBe(0);
  });

  it("never cross-fades a reel of one: there is nothing to fade to", () => {
    expect(sceneAt(SCENE_MS - 1, [0]).next).toBeNull();
  });

  it("clamps a cross-fade longer than the scene it is the tail of", () => {
    // Otherwise every scene is always fading into the next one, which is a blur and not a reel.
    const frame = sceneAt(10, SEVEN, 1000, 4000);
    expect(frame.index).toBe(0);
    expect(crossFade(frame, 1000, 4000)).toBeLessThanOrEqual(1);
  });
});

/**
 * THE DISSOLVE (phase D's rhythm pass). The incoming scene used to be mounted at `progress: 0` for
 * the whole 600 ms cross-fade — a stage on which nothing had happened yet, arriving over a finished
 * picture, which read as a cut. The rule below is what replaced it, and it is pinned here rather
 * than in the component because it is arithmetic and because it has to hold ACROSS the boundary: a
 * head-start that did not meet the next turn's first frame exactly would jump backwards, which is
 * worse than the cut it was fixing.
 */
describe("the playhead: a scene's clock starts when it starts fading in", () => {
  it("hands the incoming scene a clock that is already running", () => {
    // Halfway through the dissolve: the scene arriving is 300 ms into its own four seconds.
    const mid = sceneAt(SCENE_MS - CROSS_MS / 2, SEVEN);
    expect(mid.next).toBe(1);
    expect(mid.nextPlay).toBeCloseTo(CROSS_MS / 2 / SCENE_MS, 5);
    expect(mid.nextPlay).toBeGreaterThan(0);
  });

  it("is continuous across the turn boundary: no jump backwards", () => {
    const last = sceneAt(SCENE_MS - 1, SEVEN);
    const first = sceneAt(SCENE_MS + 1, SEVEN);
    expect(last.next).toBe(1);
    expect(first.index).toBe(1);
    // What scene 1 was playing at the end of the fade, and what it plays on its first frame on the
    // stage, are the same number to within the two milliseconds between the samples.
    expect(first.play - last.nextPlay).toBeGreaterThan(0);
    expect(first.play - last.nextPlay).toBeLessThan(0.002);
  });

  it("holds the finished frame through its own fade-out rather than decaying", () => {
    // A scene reaches `play: 1` exactly when the next one starts arriving, and stays there while it
    // fades — which is the frame a dissolve should be leaving on.
    expect(sceneAt(SCENE_MS - CROSS_MS, SEVEN).play).toBeCloseTo(1, 5);
    expect(sceneAt(SCENE_MS - 1, SEVEN).play).toBe(1);
  });

  it("gives no head-start to a reel of one, which has no dissolve to cover it", () => {
    // One scene loops 0 → 1 → 0 and a shifted clock would make it skip its own opening every turn.
    expect(sceneAt(0, [0]).play).toBe(0);
    expect(sceneAt(SCENE_MS / 2, [0]).play).toBeCloseTo(0.5, 5);
  });

  it("reports no incoming playhead outside the cross-fade", () => {
    expect(sceneAt(0, SEVEN).nextPlay).toBe(0);
    expect(sceneAt(SCENE_MS / 2, SEVEN).nextPlay).toBe(0);
  });

  it("stays inside 0..1 for both layers, everywhere in the loop", () => {
    for (let t = 0; t < SCENE_MS * SEVEN.length; t += 37) {
      const frame = sceneAt(t, SEVEN);
      expect(frame.play).toBeGreaterThanOrEqual(0);
      expect(frame.play).toBeLessThanOrEqual(1);
      expect(frame.nextPlay).toBeGreaterThanOrEqual(0);
      expect(frame.nextPlay).toBeLessThanOrEqual(1);
    }
  });
});

describe("crossFade", () => {
  it("is zero while the outgoing scene still owns the stage", () => {
    expect(crossFade(sceneAt(0, SEVEN))).toBe(0);
    expect(crossFade(sceneAt(SCENE_MS / 2, SEVEN))).toBe(0);
  });

  it("runs 0 to 1 across the tail", () => {
    expect(crossFade(sceneAt(SCENE_MS - CROSS_MS + 1, SEVEN))).toBeCloseTo(0, 2);
    expect(crossFade(sceneAt(SCENE_MS - CROSS_MS / 2, SEVEN))).toBeCloseTo(0.5, 2);
    expect(crossFade(sceneAt(SCENE_MS - 1, SEVEN))).toBeGreaterThan(0.99);
  });
});

describe("reelRunning", () => {
  it("runs only when all three reasons to stop are absent", () => {
    expect(reelRunning({ hidden: false, hovered: false, reduced: false })).toBe(true);
  });

  it("stops for a hidden tab, a hovering pointer, or reduced motion — each on its own", () => {
    expect(reelRunning({ hidden: true, hovered: false, reduced: false })).toBe(false);
    expect(reelRunning({ hidden: false, hovered: true, reduced: false })).toBe(false);
    expect(reelRunning({ hidden: false, hovered: false, reduced: true })).toBe(false);
  });

  it("does not resume on one reason while another still holds", () => {
    // The bug this exists to prevent: a pointer leaving a hidden tab's half must not restart it.
    expect(reelRunning({ hidden: true, hovered: false, reduced: true })).toBe(false);
    expect(reelRunning({ hidden: true, hovered: true, reduced: false })).toBe(false);
  });
});

describe("stepScene", () => {
  it("wraps in both directions, because the reel is a ring however it is turned", () => {
    expect(stepScene(0, 1, 7)).toBe(1);
    expect(stepScene(6, 1, 7)).toBe(0);
    expect(stepScene(0, -1, 7)).toBe(6);
    expect(stepScene(3, -1, 7)).toBe(2);
  });

  it("answers 0 for a reel with no scenes rather than dividing by it", () => {
    expect(stepScene(0, 1, 0)).toBe(0);
  });
});

/**
 * THE SCENE CONTRACT, which phase B and phase C build against. Their job is to replace every
 * `component` in these two lists; what they may not do is drop a caption, reuse an id, or leave the
 * aria sentence as a copy of the caption — a reader using a screen reader already has the caption as
 * text, and what they cannot get is what the picture shows.
 */
describe("the two reels", () => {
  for (const [name, scenes] of [
    ["the Code reel", CODE_SCENES],
    ["the Websites reel", WEB_SCENES],
  ] as const) {
    it(`${name} is the plan's seven scenes, each whole`, () => {
      expect(scenes).toHaveLength(7);
      expect(new Set(scenes.map((s) => s.id)).size).toBe(7);
      for (const scene of scenes) {
        expect(scene.id, scene.id).toMatch(/^[a-z]+$/);
        expect(scene.caption.length, scene.id).toBeGreaterThan(10);
        expect(scene.aria.length, scene.id).toBeGreaterThan(24);
        expect(scene.aria, scene.id).not.toBe(scene.caption);
        expect(scene.component, scene.id).toBeTruthy();
      }
    });

    it(`${name} keeps the voice: no exclamation marks`, () => {
      for (const scene of scenes) {
        expect(scene.caption, scene.caption).not.toContain("!");
        expect(scene.aria, scene.aria).not.toContain("!");
      }
    });
  }

  it("loops in about half a minute, as the plan's rhythm says", () => {
    const loop = (SCENE_MS * CODE_SCENES.length) / 1000;
    expect(loop).toBeGreaterThanOrEqual(24);
    expect(loop).toBeLessThanOrEqual(32);
  });
});
