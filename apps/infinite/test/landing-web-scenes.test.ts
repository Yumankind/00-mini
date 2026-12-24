/**
 * THE SEVEN WEBSITES SCENES, RENDERED AT EVERY PART OF THEIR TURN.
 *
 * A scene is a pure function of `{ progress, active }` (`src/landing/reel.ts`) and it is drawn by TWO
 * drivers: the hero's clock and the story band's scroll (`split-scroll.ts::bandProgress`). So the
 * thing that has to hold is that ANY number in 0..1 renders — including the ends, which is where a
 * `slice` with a negative length or an index off the front of a list would throw, and including the
 * ones a clock never lands on exactly but a scroll does constantly.
 *
 */
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { createSSRApp } from "vue";
import { renderToString } from "vue/server-renderer";
import { AVATAR_BLOUB_SHAPES } from "../src/avatars/choice.js";
import { MOOD_EXPRESSIONS, initialMoodState, moodReducer } from "../src/avatars/mood.js";
import { PORTRAITS, portraitThumbSrc } from "../src/demo/portraits.js";
import { WEB_SCENES } from "../src/landing/scenes/index.js";
import { CROSS_MS, SCENE_MS } from "../src/landing/reel.js";
import {
  FACE_COLORS,
  FACE_COUNT,
  FACE_SHAPES,
  HALF_ACCENT_CORAL,
  PIXEL_MOODS,
  faceMoodAt,
} from "../src/landing/scenes/web/faces-moods.js";
import { at, ease, eased, pulse } from "../src/landing/scenes/web/timing.js";
import { VISITOR_COLORS, visitorIdentity } from "../src/lib/visitor.js";

async function render(component: unknown, props: Record<string, unknown>): Promise<string> {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  return await renderToString(createSSRApp(component as any, props));
}

/**
 * The ends, the middles, and a scatter in between — a scroll lands on all of them. Phase D's five
 * (0, 0.1, 0.5, 0.9, 1) are in here by name, because that is the rhythm pass's own sample.
 */
const POINTS = [0, 0.001, 0.1, 0.17, 0.25, 0.42, 0.5, 0.63, 0.75, 0.87, 0.9, 0.999, 1];

/**
 * Where the cross-fade hands a scene the stage — `CROSS_MS / SCENE_MS` of its own turn (phase D,
 * `reel.ts::ReelFrame.play`). The incoming scene has been fading in since its own `progress: 0`, so
 * by this point it has to have MOVED: a scene whose first beat opened later would arrive as a blank
 * rectangle over a finished picture, which is a cut wearing a fade.
 */
const HANDOVER = CROSS_MS / SCENE_MS;

describe("the Websites reel", () => {
  it("is the plan's seven scenes, in the plan's order", () => {
    expect(WEB_SCENES.map((s) => s.id)).toEqual([
      "corner",
      "owner",
      "journey",
      "leads",
      "faces",
      "placement",
      "install",
    ]);
  });

  it("gives every scene a caption and an aria sentence that is not the caption", () => {
    for (const scene of WEB_SCENES) {
      expect(scene.caption.length, scene.id).toBeGreaterThan(8);
      expect(scene.aria.length, scene.id).toBeGreaterThan(scene.caption.length);
      expect(scene.aria, scene.id).not.toBe(scene.caption);
    }
  });

  it("mounts at every point of its turn, active and inactive", async () => {
    for (const scene of WEB_SCENES) {
      for (const progress of POINTS) {
        for (const active of [true, false]) {
          const html = await render(scene.component, { progress, active });
          expect(html, `${scene.id} @ ${progress}`).toContain("reel-stage-inner");
          expect(html, `${scene.id} @ ${progress}`).toContain(`data-active="${active ? "yes" : "no"}"`);
        }
      }
    }
  });

  it("has begun moving by the time the dissolve hands it the stage", async () => {
    for (const scene of WEB_SCENES) {
      const opening = await render(scene.component, { progress: 0, active: false });
      const arrived = await render(scene.component, { progress: HANDOVER, active: false });
      expect(arrived, scene.id).not.toBe(opening);
    }
  });

  it("ends its turn somewhere other than where it started", async () => {
    // The cross-fade takes the LAST frame away, so a scene that decayed back to its opening frame by
    // `progress: 1` would make the reel blink once per scene. What each scene's last frame actually
    // HOLDS is pinned one scene at a time below; this is the cheap rule that covers all seven.
    for (const scene of WEB_SCENES) {
      const opening = await render(scene.component, { progress: 0, active: true });
      const end = await render(scene.component, { progress: 1, active: true });
      expect(end, scene.id).not.toBe(opening);
    }
  });

  it("survives a progress outside its own turn rather than taking the page down", async () => {
    // `bandProgress` is clamped, but a scene is a public component on a marketing page and the one
    // thing it may not do is throw: a reel that crashed would take the whole landing with it.
    for (const scene of WEB_SCENES) {
      for (const progress of [-1, 2, Number.NaN]) {
        await expect(render(scene.component, { progress, active: true })).resolves.toContain("reel-stage-inner");
      }
    }
  });
});

describe("what each scene actually shows", () => {
  const by = (id: string) => WEB_SCENES.find((s) => s.id === id)!.component;

  it("the corner: the launcher, the question, and the answer off the page", async () => {
    const html = await render(by("corner"), { progress: 0.95, active: true });
    expect(html).toContain("Ask us");
    expect(html).toContain("do you do family sessions?");
    expect(html).toContain("Family sittings run 90 minutes");
    // The line in the PAGE behind the panel is the same sentence — that is the claim of the band.
    expect(html.match(/Family sittings run 90 minutes/g) ?? []).toHaveLength(2);
  });

  it("the owner's view: the product's own handle for a stranger, not a name invented here", async () => {
    const html = await render(by("owner"), { progress: 0.9, active: true });
    const who = visitorIdentity("iad_reel_demo_visitor");
    expect(html).toContain(who.label);
    expect(html).toContain("1 talking now");
  });

  it("the owner's view: every visitor row has a face, none a grey square", async () => {
    // The two quieter rows were blank squares with typed names, and on mini.0-0.chat they read as
    // two avatar images that had failed to load. Each row now draws a bloub from `visitorIdentity`.
    const html = await render(by("owner"), { progress: 0.9, active: true });
    expect(html).not.toContain("is-blank");
    expect(html.match(/<svg class="reel-owner-face"/g) ?? []).toHaveLength(3);
    const quiet = ["iad_reel_quiet_0", "iad_reel_quiet_1"].map((id) => visitorIdentity(id));
    for (const v of quiet) expect(html).toContain(v.label);
    expect(html).not.toContain("Tomas · 4p");
    // Three rows, three different bodies — a sidebar of clones would read as one face repeated.
    const shapes = new Set([visitorIdentity("iad_reel_demo_visitor"), ...quiet].map((v) => v.avatar.shape));
    expect(shapes.size).toBe(3);
  });

  it("the journey: four steps, ending on the error", async () => {
    const html = await render(by("journey"), { progress: 1, active: true });
    expect(html).toContain("opened /sessions");
    expect(html).toContain("clicked Book now");
    expect(html).toContain("TypeError in booking.js");
    expect(html).toContain("is-bad");
  });

  it("needs a person: the ask, the form, and the owner's notice", async () => {
    const early = await render(by("leads"), { progress: 0.3, active: true });
    expect(early).toContain("can I talk to a human?");
    const late = await render(by("leads"), { progress: 0.95, active: true });
    expect(late).toContain("rafa@vela.example");
    expect(late).toContain("New lead on studiovela.com");
  });

  /**
   * The bloubs are behind a `defineAsyncComponent` for the landing's budget, and `renderToString`
   * happens to await it — so they are here. If a future Vue stops awaiting it the five slots would
   * come back empty, which is the scene's own documented fallback, so the count of `av-bloub` is
   * asserted as "no more than five and all of them bloubs" rather than as exactly five; the parts
   * that must hold either way are the six slots and the mark.
   */
  it("faces: six slots, the mark on its plate, and bloubs in the rest", async () => {
    const html = await render(by("faces"), { progress: 0.4, active: true });
    expect(html.match(/class="reel-faces-cell"/g) ?? []).toHaveLength(6);
    // The mark, drawn by `PixelFace` — its plate and its 8 × 8 viewBox, not a drawing typed here.
    expect(html).toContain("pixel-face");
    expect(html).toContain('aria-label="00 Mini"');
    const bloubs = html.match(/class="av-bloub[^"]*"/g) ?? [];
    expect(bloubs.length).toBeLessThanOrEqual(FACE_SHAPES.length);
    // No tile, no frame: the faces stand on the half's ground (`Faces.vue`, and the CSS with it).
    expect(html).not.toContain("reel-face-shot");
  });

  /**
   * THE ONE PHOTOGRAPH IN THIS REEL, AND THE ONLY ONE.
   *
   * `Corner.vue` writes its image path out as a string rather than reading `src/demo/portraits.ts`,
   * because that module is the demo's whole eight-sitter table — captions, alt lines, credits, eight
   * source URLs — and pulling it in to draw a 54 px square would move all of it into a chunk with a
   * 60 KB budget.
   *
   * A written-out path is a promise, so this is where it is kept: the path must be a real sitter's
   * real thumbnail, and no other scene may quietly acquire a raster — the reel is drawn, and a film
   * made of screenshots is a slideshow. `Faces.vue` was the second photograph until 2026-09-12, when
   * the six drawn tiles became six real renderers and the portrait tile went with them.
   */
  it("draws exactly one photograph, and it is a Studio Vela sitter's 320 px crop", async () => {
    const thumbs = new Set(PORTRAITS.map((p) => portraitThumbSrc(p)));
    const found: string[] = [];
    for (const scene of WEB_SCENES) {
      for (const progress of POINTS) {
        const html = await render(scene.component, { progress, active: true });
        for (const [, src] of html.matchAll(/<img[^>]*\bsrc="([^"]*)"/g)) {
          found.push(`${scene.id}:${src}`);
          expect(thumbs, `${scene.id} draws ${src}, which is not a sitter's thumbnail`).toContain(src);
        }
      }
    }
    // Both through `ShopFrame.vue` (2026-09-25): the page behind the widget is the demo's own home page.
    expect(new Set(found.map((f) => f.split(":")[0]))).toEqual(new Set(["corner", "placement"]));
  });

  it("placement: the settings by the names the wizard uses for them", async () => {
    const seen = new Set<string>();
    for (const progress of [0.05, 0.2, 0.4, 0.6, 0.75, 0.95]) {
      const html = await render(by("placement"), { progress, active: true });
      const label = /class="reel-mono reel-place-label">([^<]+)</.exec(html)?.[1];
      if (label) seen.add(label);
    }
    expect(seen.has("bottom-right")).toBe(true);
    expect(seen.has("bottom-left")).toBe(true);
    expect(seen.has("drawer")).toBe(true);
    expect(seen.has("dark")).toBe(true);
  });

  it("install: a tag that is visibly a stand-in, and a button that becomes a tick", async () => {
    const typing = await render(by("install"), { progress: 0.3, active: true });
    expect(typing).toContain("Copy");
    const done = await render(by("install"), { progress: 0.8, active: true });
    // Never a copyable-looking real ref: the one real tag on the page is `#install`'s.
    expect(done).toContain("ia_…");
    expect(done).toContain("Copied");
    expect(done).toContain("No account. Nothing to host. Free.");
  });
});

describe("the half's one easing", () => {
  it("ramps over a window and clamps at both ends", () => {
    expect(at(0, 0.2, 0.4)).toBe(0);
    expect(at(0.3, 0.2, 0.4)).toBeCloseTo(0.5);
    expect(at(0.9, 0.2, 0.4)).toBe(1);
    expect(at(Number.NaN, 0, 1)).toBe(0);
  });

  it("treats a window of no width as a cut rather than as a division by zero", () => {
    expect(at(0.1, 0.5, 0.5)).toBe(0);
    expect(at(0.5, 0.5, 0.5)).toBe(1);
    expect(at(0.9, 0.5, 0.5)).toBe(1);
  });

  it("eases out: fast, then settling", () => {
    expect(ease(0)).toBe(0);
    expect(ease(1)).toBe(1);
    expect(ease(0.5)).toBeGreaterThan(0.5);
    expect(ease(-3)).toBe(0);
    expect(ease(3)).toBe(1);
    expect(eased(0.3, 0.2, 0.4)).toBeCloseTo(ease(0.5));
  });

  it("pulses up, holds, and comes back down", () => {
    expect(pulse(0.1, 0.2, 0.8)).toBe(0);
    expect(pulse(0.5, 0.2, 0.8)).toBe(1);
    expect(pulse(0.9, 0.2, 0.8)).toBe(0);
    // The hold is what stops a one-frame flicker: the middle half of the window is fully on.
    expect(pulse(0.4, 0.2, 0.8)).toBe(1);
  });
});

/**
 * THE FACE ROW'S SCHEDULE — the pure half of scene 5 (`scenes/web/faces-moods.ts`).
 *
 * The scene mounts renderers now, and a renderer is a thing a test cannot read the inside of: what it
 * CAN hold is which face wears which mood when, and that the five bodies and five colours are drawn
 * from the lists the product publishes rather than typed for an advertisement. Those two claims are
 * the whole of what a later builder could quietly lose, so they are the whole of this.
 */
describe("the faces scene's mood schedule", () => {
  it("is a total function of the slot and the progress", () => {
    for (const i of [-1, 0, 1, 5, 40, Number.NaN]) {
      for (const progress of [...POINTS, -1, 2, Number.NaN]) {
        const mood = faceMoodAt(i, progress);
        expect(MOOD_EXPRESSIONS, `slot ${i} @ ${progress}`).toContain(mood.expression);
        expect(typeof mood.motion, `slot ${i} @ ${progress}`).toBe("string");
      }
    }
  });

  it("gives the mark the three moods the reducer answers with, and nothing chosen by hand", () => {
    // `curieux` → a `wink` → `heureux`: the product's own answers to *the person is typing*, *a lead
    // went out* and *the run ended well*. If that table changes its mind, this row changes with it.
    expect(PIXEL_MOODS).toEqual([
      moodReducer(initialMoodState(0), { type: "typing", atMs: 0 }).mood,
      moodReducer(initialMoodState(0), { type: "lead-sent", atMs: 0 }).mood,
      moodReducer(initialMoodState(0), { type: "run-finished", atMs: 0 }).mood,
    ]);
    expect(PIXEL_MOODS.map((m) => m.expression)).toEqual(["curieux", "neutre", "heureux"]);
    expect(PIXEL_MOODS.map((m) => m.motion)).toEqual(["idle", "wink", "idle"]);
    // Slot 0 is the mark, and it only ever wears one of those three.
    for (const progress of POINTS) expect(PIXEL_MOODS).toContainEqual(faceMoodAt(0, progress));
  });

  it("keeps every bloub at rest, because an expression is only worn while the motion is idle", () => {
    for (let i = 1; i < FACE_COUNT; i++) {
      for (const progress of POINTS) expect(faceMoodAt(i, progress).motion, `slot ${i}`).toBe("idle");
    }
  });

  it("turns the six over at different moments, so the row is never one mood shown six times", () => {
    // Somewhere in the scene's turn, four or more of the six disagree — which is what the stagger buys.
    const rows = POINTS.map((p) => Array.from({ length: FACE_COUNT }, (_, i) => faceMoodAt(i, p).expression));
    expect(rows.some((row) => new Set(row).size >= 4)).toBe(true);
    // And every face actually changes across the turn: a slot stuck on one mood is a dead slot.
    for (let i = 0; i < FACE_COUNT; i++) {
      const worn = new Set(POINTS.map((p) => JSON.stringify(faceMoodAt(i, p))));
      expect(worn.size, `slot ${i} never changes`).toBeGreaterThan(1);
    }
  });

  it("settles at the end of the turn, which is the frame reduced motion holds", () => {
    // The scene reads `progress: 1` when `prefers-reduced-motion` is set, so the answer there must be
    // the end of the row's last beat and not a frame the clock happened to be passing through.
    for (let i = 0; i < FACE_COUNT; i++) {
      expect(faceMoodAt(i, 1.5), `slot ${i}`).toEqual(faceMoodAt(i, 1));
      expect(faceMoodAt(i, 0.999), `slot ${i}`).toEqual(faceMoodAt(i, 1));
    }
  });

  it("draws its five bodies from the eight the picker offers, and no two the same", () => {
    expect(FACE_SHAPES).toHaveLength(FACE_COUNT - 1);
    expect(new Set(FACE_SHAPES).size).toBe(FACE_SHAPES.length);
    for (const shape of FACE_SHAPES) expect(AVATAR_BLOUB_SHAPES).toContain(shape);
  });

  /**
   * THE COLOURS ARE THE PUBLISHED CONTRAST-SAFE SET, not five hexes somebody liked. Twelve of the
   * eighteen fail 3 : 1 against the surface in one theme; `VISITOR_COLORS` is the six that pass in both, and it is the
   * list the product already deals strangers from.
   */
  it("draws its five colours from the six that pass contrast in both themes", () => {
    expect(FACE_COLORS).toHaveLength(FACE_COUNT - 1);
    expect(new Set(FACE_COLORS).size).toBe(FACE_COLORS.length);
    for (const color of FACE_COLORS) expect(VISITOR_COLORS).toContain(color);
    // The one left out is the half's own light-theme accent, which would read as furniture.
    expect(FACE_COLORS).not.toContain(HALF_ACCENT_CORAL);
    expect(VISITOR_COLORS).toContain(HALF_ACCENT_CORAL);
    expect(FACE_COLORS).toEqual(VISITOR_COLORS.filter((c) => c !== HALF_ACCENT_CORAL));
  });
});

describe("the shop frame is a frame of the real demo", () => {
  const by = (id: string) => WEB_SCENES.find((s) => s.id === id)!.component;
  const vela = readFileSync(new URL("../src/demo/StudioVela.vue", import.meta.url), "utf8");

  it("uses the demo's own headline, call and navigation", async () => {
    const { SHOP_CTA, SHOP_HEADLINE, SHOP_NAV } = await import("../src/landing/scenes/web/shop-frame.js");
    const { DEMO_ROUTES } = await import("../src/demo/pages.js");
    expect(vela).toContain(SHOP_HEADLINE);
    expect(vela).toContain(SHOP_CTA);
    expect([...SHOP_NAV]).toEqual(DEMO_ROUTES.filter((r) => r.id !== "home").map((r) => r.label));
  });

  it("lights a line the demo's own sessions table makes true", async () => {
    const { SHOP_SOURCE_LINE } = await import("../src/landing/scenes/web/shop-frame.js");
    const { DEMO_SESSIONS } = await import("../src/demo/pages.js");
    const family = DEMO_SESSIONS.find((s) => s.name === "Family sitting");
    expect(SHOP_SOURCE_LINE).toContain(family!.length);
  });

  it("draws no wireframe bars in either scene any more", async () => {
    for (const id of ["corner", "placement"]) {
      for (const progress of [0.1, 0.5, 0.95]) {
        const html = await render(by(id), { progress, active: true });
        expect(html, id).toContain("reel-shop");
        expect(html, id).toContain("Studio Vela");
        expect(html, id).not.toMatch(/reel-page-line|reel-place-bar|reel-place-twig|reel-page-mark/);
      }
    }
  });

  it("goes dark in Studio Vela's own dark palette on the placement scene's dark beat", async () => {
    const html = await render(by("placement"), { progress: 0.97, active: true });
    expect(html).toContain('data-dark="yes"');
  });
});
