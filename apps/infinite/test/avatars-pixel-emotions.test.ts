/**
 * THE THIRTY DRAWINGS — `src/avatars/pixel-emotions.ts`.
 *
 * A table of pictures cannot be tested for whether it is any good; it can be tested for whether it is
 * a table of pictures. That is what this file does, and the rules it checks are the ones the module's
 * own header states as the idiom — because an 8 × 8 face that quietly lost its mouth is a face nobody
 * notices is broken until it is on somebody's website.
 *
 *   · every entry exists (sixteen expressions, fourteen motions — no hole in the union)
 *   · every frame is eight rows of eight, `#` or `.`, and nothing else
 *   · every frame keeps the mark — eyes up top, a mouth below — except the three that say they do not
 *   · every clip has a duration a player can use, and a first frame that reads on its own
 */
import { describe, expect, it } from "vitest";
import {
  EXPRESSION_CLIPS,
  MOTION_CLIPS,
  NOISE_MOTIONS,
  SILHOUETTE_MOTIONS,
  moodAnimates,
  moodClip,
  moodFrameAt,
  moodFrameLookup,
  type PixelClip,
} from "../src/avatars/pixel-emotions.js";
import { MOOD_EXPRESSIONS, MOOD_MOTIONS, RESTING_MOOD, type Mood } from "../src/avatars/mood.js";
import { IDLE_00 } from "../src/avatars/pixel.js";

/** Every clip in the module, under the name a failure should print. */
const everyClip = (): [string, PixelClip][] => [
  ...MOOD_EXPRESSIONS.map((id) => [`expression ${id}`, EXPRESSION_CLIPS[id]] as [string, PixelClip]),
  ...MOOD_MOTIONS.map((id) => [`motion ${id}`, MOTION_CLIPS[id]] as [string, PixelClip]),
];

/** Which cells of a row are lit. */
const lit = (row: string): number[] => [...row].flatMap((ch, i) => (ch === "#" ? [i] : []));

describe("the table is complete", () => {
  it("has one entry for each of the sixteen expressions", () => {
    expect(Object.keys(EXPRESSION_CLIPS).sort()).toEqual([...MOOD_EXPRESSIONS].sort());
  });

  it("has one entry for each of the fourteen motions", () => {
    expect(Object.keys(MOTION_CLIPS).sort()).toEqual([...MOOD_MOTIONS].sort());
  });

  it("is thirty entries and no more", () => {
    expect(everyClip()).toHaveLength(30);
  });
});

describe("every frame is a legal 8 × 8 grid", () => {
  it("is eight rows of eight, and only # and .", () => {
    for (const [name, clip] of everyClip()) {
      expect(clip.frames.length, `${name} has no frames`).toBeGreaterThan(0);
      for (const [i, frame] of clip.frames.entries()) {
        expect(frame.rows, `${name} frame ${i}`).toHaveLength(8);
        for (const row of frame.rows) {
          expect(row, `${name} frame ${i}`).toMatch(/^[#.]{8}$/);
        }
      }
    }
  });

  it("gives every frame of a clip that moves a duration a player can wait on", () => {
    for (const [name, clip] of everyClip()) {
      if (clip.frames.length < 2) continue;
      for (const [i, frame] of clip.frames.entries()) {
        // 60 ms is faster than a person can read a change; 4 s is a frame that has stopped being one.
        expect(frame.ms, `${name} frame ${i}`).toBeGreaterThanOrEqual(60);
        expect(frame.ms, `${name} frame ${i}`).toBeLessThanOrEqual(4_000);
      }
    }
  });

  it("lights something in every frame — an all-dark face is a face that is off", () => {
    for (const [name, clip] of everyClip()) {
      for (const [i, frame] of clip.frames.entries()) {
        expect(frame.rows.join("").includes("#"), `${name} frame ${i}`).toBe(true);
      }
    }
  });
});

/**
 * THE MARK RULE, which is the one that matters.
 *
 * The 00 face is features on a dark screen: eyes in rows 1–2, a mouth in rows 5–6 (a chin-up pose
 * borrows row 7). Every drawing keeps both, so an agent wearing a mood is still recognisably the same
 * agent. Three entries are exempt and NAME THEMSELVES exempt in the module — the noise, and the two
 * silhouettes — which is why this reads the exemption lists rather than a hard-coded set of ids.
 */
describe("the mark survives every mood", () => {
  const exempt = new Set<string>([...SILHOUETTE_MOTIONS, ...NOISE_MOTIONS].map((id) => `motion ${id}`));

  it("keeps two eyes up top and a mouth below", () => {
    for (const [name, clip] of everyClip()) {
      if (exempt.has(name)) continue;
      for (const [i, frame] of clip.frames.entries()) {
        const eyes = frame.rows.slice(1, 4).join("");
        const mouth = frame.rows.slice(4, 8).join("");
        expect(eyes.includes("#"), `${name} frame ${i} has no eyes`).toBe(true);
        expect(mouth.includes("#"), `${name} frame ${i} has no mouth`).toBe(true);
      }
    }
  });

  it("keeps an eye on each side of the face", () => {
    for (const [name, clip] of everyClip()) {
      if (exempt.has(name)) continue;
      for (const [i, frame] of clip.frames.entries()) {
        const band = frame.rows.slice(1, 4);
        const left = band.some((row) => lit(row).some((c) => c < 4));
        const right = band.some((row) => lit(row).some((c) => c >= 4));
        expect(left && right, `${name} frame ${i} is one-eyed`).toBe(true);
      }
    }
  });

  it("is exempt for exactly three entries, and they say so themselves", () => {
    expect([...SILHOUETTE_MOTIONS]).toEqual(["egg", "hexagon"]);
    expect([...NOISE_MOTIONS]).toEqual(["thinking"]);
    // The silhouettes ARE a filled block: that is what makes them a silhouette rather than a face.
    for (const id of SILHOUETTE_MOTIONS) {
      const first = MOTION_CLIPS[id].frames[0].rows.join("");
      expect([...first].filter((ch) => ch === "#").length, id).toBeGreaterThan(24);
    }
  });

  it("opens the resting face on the mark itself, unchanged since the first build", () => {
    expect(moodFrameAt(RESTING_MOOD, 0).rows).toEqual(IDLE_00);
    expect(EXPRESSION_CLIPS.neutre.frames[0].rows).toEqual(IDLE_00);
  });
});

describe("no two moods are the same drawing", () => {
  it("gives each of the sixteen expressions a first frame of its own", () => {
    const seen = new Map<string, string>();
    for (const id of MOOD_EXPRESSIONS) {
      const key = EXPRESSION_CLIPS[id].frames[0].rows.join("|");
      expect(seen.has(key) ? `${id} is the same drawing as ${seen.get(key)}` : id).toBe(id);
      seen.set(key, id);
    }
  });
});

describe("which clip a mood plays", () => {
  it("wears the expression only while the motion is idle — the engine's own rule", () => {
    expect(moodClip({ expression: "triste", motion: "idle" })).toBe(EXPRESSION_CLIPS.triste);
    // A face mid-orbit is doing something, not feeling something: the expression is not consulted.
    expect(moodClip({ expression: "triste", motion: "orbit" })).toBe(MOTION_CLIPS.orbit);
    expect(moodClip({ expression: "heureux", motion: "orbit" })).toBe(MOTION_CLIPS.orbit);
  });
});

describe("stepping through a clip", () => {
  const looping: Mood = { expression: "neutre", motion: "orbit" };
  const oneShot: Mood = { expression: "neutre", motion: "wink" };

  it("wraps a loop and clamps a one-shot, so a caller keeps one integer", () => {
    const frames = MOTION_CLIPS.orbit.frames.length;
    expect(moodFrameAt(looping, frames).rows).toEqual(moodFrameAt(looping, 0).rows);
    const last = MOTION_CLIPS.wink.frames.at(-1)!.rows;
    expect(moodFrameAt(oneShot, 99).rows).toEqual(last);
  });

  it("normalises a step from anywhere — negative, fractional, not a number", () => {
    for (const step of [-4, 2.7, Number.NaN, Number.POSITIVE_INFINITY]) {
      expect(moodFrameAt(looping, step).rows, String(step)).toHaveLength(8);
    }
  });

  it("rolls fresh dice for the shimmer only when it is given some", () => {
    const busy: Mood = { expression: "neutre", motion: "thinking" };
    // No randomness in: the seeded still, which is what reduced motion and a test both want.
    expect(moodFrameAt(busy, 0).rows).toEqual(moodFrameAt(busy, 0).rows);
    expect(moodFrameAt(busy, 0).rows).toEqual(MOTION_CLIPS.thinking.frames[0].rows);
    // Randomness in: a grid built from it. A counter makes every cell lit, which no still is.
    const rolled = moodFrameAt(busy, 0, () => 0);
    expect(rolled.rows.every((row) => row === "########")).toBe(true);
  });

  it("says whether a mood has anywhere to go, which is what reduced motion asks", () => {
    expect(moodAnimates({ expression: "neutre", motion: "orbit" })).toBe(true);
    expect(moodAnimates({ expression: "neutre", motion: "thinking" })).toBe(true);
    expect(moodAnimates(RESTING_MOOD)).toBe(true);
    // A pose is a pose: sixteen moods are not sixteen dances.
    expect(moodAnimates({ expression: "blase", motion: "idle" })).toBe(false);
  });
});

describe("the lookup the embed's brand module is handed", () => {
  it("answers cells, a duration, the clip's length and whether it rounds", () => {
    const answer = moodFrameLookup({ expression: "neutre", motion: "orbit" }, 2);
    expect(answer.cells).toEqual(MOTION_CLIPS.orbit.frames[2].rows);
    expect(answer.ms).toBe(MOTION_CLIPS.orbit.frames[2].ms);
    expect(answer.frames).toBe(MOTION_CLIPS.orbit.frames.length);
    expect(answer.loop).toBe(true);
  });

  it("says a one-shot does not round, which is what stops the player rescheduling for ever", () => {
    const answer = moodFrameLookup({ expression: "neutre", motion: "wink" }, 0);
    expect(answer.loop).toBe(false);
  });

  it("falls back to the resting face for a mood this build does not know", () => {
    const answer = moodFrameLookup({ expression: "not-a-mood", motion: "idle" }, 0);
    expect(answer.cells).toEqual(IDLE_00);
  });
});
