/**
 * THE EMOTION VOCABULARY AND ITS REDUCER — `src/avatars/mood.ts`.
 *
 * Four surfaces drive faces and none of them share a framework: the app's stores (Vue refs), the
 * embed's panel (plain DOM), the journey's trigger evaluator and a gallery playing a demo. The rules
 * about which event wins therefore live in one pure function, and this is where they are pinned —
 * AS A TABLE, because "error beats busy" and "sleep yields to anything" are a ladder and a ladder is
 * something you read in one place or not at all.
 *
 * The two id lists are checked against the vendored engine's own, the same way
 * `avatars-choice.test.ts` pins the literals it duplicates: the vocabulary IS upstream's, and a
 * future bump that renamed a state must fail here rather than quietly stop drawing one.
 */
import { describe, expect, it } from "vitest";
import {
  BLOCKED_MS,
  CONTENT_EXPRESSION,
  ERROR_MS,
  HAPPY_MS,
  MOOD_EXPRESSIONS,
  MOOD_MOTIONS,
  MOOD_PRIORITY,
  RESTING_MOOD,
  SLEEP_AFTER_MS,
  TRIGGER_MAX_MS,
  TRIGGER_MS,
  WIDE_MS,
  initialMoodState,
  isExpression,
  isMotion,
  moodBadge,
  moodNeedsFrames,
  moodReducer,
  reduceMoods,
  sameMood,
  type Mood,
  type MoodEvent,
  type MoodEventType,
} from "../src/avatars/mood.js";
import { EXPRESSIONS, SEQUENCE } from "../src/avatars/bloub/engine/index.js";
import { AVATAR_EXPRESSIONS } from "../src/avatars/choice.js";

/** One event at a moment. Every case below is a list of these, replayed from the resting face. */
const at = (type: MoodEventType, atMs: number, extra: Omit<MoodEvent, "type" | "atMs"> = {}): MoodEvent => ({
  type,
  atMs,
  ...extra,
});

const play = (...events: MoodEvent[]): Mood => reduceMoods(events).mood;

describe("the words are the engine's own", () => {
  it("is the sixteen rest expressions, ids verbatim", () => {
    expect([...MOOD_EXPRESSIONS]).toEqual(EXPRESSIONS.map((e) => e.id));
    // …and therefore the same sixteen `choice.ts` already writes out for the embed's validator.
    expect([...MOOD_EXPRESSIONS]).toEqual([...AVATAR_EXPRESSIONS]);
  });

  it("is the fourteen states of the catalogue, and not the interface transition", () => {
    expect([...MOOD_MOTIONS]).toEqual([...SEQUENCE]);
    // `swirl` is upstream's own "transition d'interface, pas une animation du catalogue". A face
    // never wears a transition as a mood, so it is not a word here.
    expect(MOOD_MOTIONS).not.toContain("swirl");
  });

  it("answers whether a string is one of them, and refuses anything else", () => {
    expect(isExpression("heureux")).toBe(true);
    expect(isExpression("happy")).toBe(false);
    expect(isMotion("orbit")).toBe(true);
    expect(isMotion("swirl")).toBe(false);
    expect(isMotion(undefined)).toBe(false);
  });

  it("compares two moods by what they draw", () => {
    expect(sameMood({ expression: "neutre", motion: "idle" }, RESTING_MOOD)).toBe(true);
    expect(sameMood({ expression: "triste", motion: "idle" }, RESTING_MOOD)).toBe(false);
  });
});

describe("the table — one event in, one face out", () => {
  const cases: [string, MoodEvent[], Mood][] = [
    ["nothing at all is the mark, resting", [], RESTING_MOOD],
    ["a run starts and the face thinks", [at("run-started", 0)], { expression: "neutre", motion: "thinking" }],
    ["a tool runs and it plays", [at("run-started", 0), at("tool-running", 10)], { expression: "neutre", motion: "play" }],
    [
      "the answer begins and the face gets out of the way",
      [at("run-started", 0), at("tool-running", 10), at("answering", 20)],
      RESTING_MOOD,
    ],
    [
      "the run ends well and it looks pleased",
      [at("run-started", 0), at("answering", 20), at("run-finished", 30)],
      { expression: CONTENT_EXPRESSION, motion: "idle" },
    ],
    ["an error and it is sorry", [at("run-started", 0), at("error", 5)], { expression: "triste", motion: "idle" }],
    ["a refusal raises the bar above the face", [at("blocked", 0)], { expression: "neutre", motion: "alert" }],
    ["the person writing makes it curious", [at("typing", 0)], { expression: "curieux", motion: "idle" }],
    ["a reply arrives and the corner blinks", [at("notify", 0)], { expression: "neutre", motion: "notify" }],
    ["opening it is the double-take", [at("notify", 0), at("opened", 100)], { expression: "neutre", motion: "wide" }],
    ["a lead going out is one wink", [at("lead-sent", 0)], { expression: "neutre", motion: "wink" }],
    [
      "a rule asking for a motion outright",
      [at("trigger", 0, { motion: "comet" })],
      { expression: "neutre", motion: "comet" },
    ],
  ];

  for (const [name, events, expected] of cases) {
    it(name, () => {
      expect(play(...events)).toEqual(expected);
    });
  }
});

describe("the ladder", () => {
  it("error beats busy, and busy does not take it back", () => {
    const errored = reduceMoods([at("run-started", 0), at("error", 100)]);
    expect(errored.mood.expression).toBe("triste");
    // A tool that was already running reports itself a tick later. The face stays sorry.
    const after = moodReducer(errored, at("tool-running", 200));
    expect(after.mood).toEqual({ expression: "triste", motion: "idle" });
  });

  it("a refusal outranks busy and yields to an error", () => {
    expect(play(at("run-started", 0), at("blocked", 10)).motion).toBe("alert");
    expect(play(at("blocked", 0), at("error", 10)).expression).toBe("triste");
    expect(play(at("error", 0), at("blocked", 10)).expression).toBe("triste");
  });

  it("an explicit trigger mood beats everything, including a decay in flight", () => {
    const sorry = reduceMoods([at("error", 0)]);
    expect(sorry.priority).toBe(MOOD_PRIORITY.error);
    const asked = moodReducer(sorry, at("trigger", 1_000, { motion: "wink" }));
    expect(asked.mood.motion).toBe("wink");
    expect(asked.priority).toBe(MOOD_PRIORITY.trigger);
  });

  it("leaves the half of a trigger mood that was not named alone", () => {
    const curious = reduceMoods([at("typing", 0)]);
    // Only a motion: the expression underneath survives, which is what lets a rule say "wink".
    expect(moodReducer(curious, at("trigger", 10, { motion: "wink" })).mood).toEqual({
      expression: "curieux",
      motion: "wink",
    });
    // Only an expression: the motion survives.
    expect(moodReducer(curious, at("trigger", 10, { expression: "fier" })).mood).toEqual({
      expression: "fier",
      motion: "idle",
    });
  });
});

describe("the decays", () => {
  it("holds the content beat for two seconds and then rests", () => {
    const pleased = reduceMoods([at("run-started", 0), at("run-finished", 1_000)]);
    expect(moodReducer(pleased, at("tick", 1_000 + HAPPY_MS - 1)).mood.expression).toBe(CONTENT_EXPRESSION);
    expect(moodReducer(pleased, at("tick", 1_000 + HAPPY_MS)).mood).toEqual(RESTING_MOOD);
  });

  it("stays sorry for six seconds, and stays busy-proof for all of them", () => {
    const sorry = reduceMoods([at("error", 0)]);
    expect(moodReducer(sorry, at("tick", ERROR_MS - 1)).mood.expression).toBe("triste");
    expect(moodReducer(sorry, at("tick", ERROR_MS)).mood).toEqual(RESTING_MOOD);
  });

  it("gives a refusal four seconds and the double-take a beat and a half", () => {
    expect(moodReducer(reduceMoods([at("blocked", 0)]), at("tick", BLOCKED_MS)).mood).toEqual(RESTING_MOOD);
    expect(moodReducer(reduceMoods([at("opened", 0)]), at("tick", WIDE_MS)).mood).toEqual(RESTING_MOOD);
  });

  it("clamps a trigger's own duration, and defaults it when the rule gave none", () => {
    const asked = reduceMoods([at("trigger", 0, { motion: "wink" })]);
    expect(moodReducer(asked, at("tick", TRIGGER_MS - 1)).mood.motion).toBe("wink");
    expect(moodReducer(asked, at("tick", TRIGGER_MS)).mood).toEqual(RESTING_MOOD);
    // An hour is not a mood, it is a stuck face.
    const forever = reduceMoods([at("trigger", 0, { motion: "wink", forMs: 60 * 60 * 1000 })]);
    expect(moodReducer(forever, at("tick", TRIGGER_MAX_MS)).mood).toEqual(RESTING_MOOD);
  });

  it("waits for a person rather than a clock when a reply is in", () => {
    const waiting = reduceMoods([at("notify", 0)]);
    expect(waiting.until).toBeNull();
    // Ten minutes of ticks change nothing: the thing it is about has not happened.
    expect(moodReducer(waiting, at("tick", 600_000)).mood.motion).toBe("notify");
    expect(moodReducer(waiting, at("opened", 600_000)).mood.motion).toBe("wide");
  });
});

describe("sleep", () => {
  it("falls asleep after ninety idle seconds and not a tick before", () => {
    const fresh = initialMoodState(0);
    expect(moodReducer(fresh, at("tick", SLEEP_AFTER_MS - 1)).mood).toEqual(RESTING_MOOD);
    const asleep = moodReducer(fresh, at("tick", SLEEP_AFTER_MS));
    expect(asleep.mood).toEqual({ expression: "somnolent", motion: "sleep" });
    expect(asleep.priority).toBe(MOOD_PRIORITY.sleep);
  });

  it("yields to anything at all, including a bare input", () => {
    const asleep = moodReducer(initialMoodState(0), at("tick", SLEEP_AFTER_MS));
    expect(moodReducer(asleep, at("input", SLEEP_AFTER_MS + 1)).mood).toEqual(RESTING_MOOD);
    expect(moodReducer(asleep, at("typing", SLEEP_AFTER_MS + 1)).mood.expression).toBe("curieux");
    expect(moodReducer(asleep, at("run-started", SLEEP_AFTER_MS + 1)).mood.motion).toBe("thinking");
  });

  it("does not fall asleep while something is holding the face", () => {
    const waiting = reduceMoods([at("notify", 0)]);
    expect(moodReducer(waiting, at("tick", SLEEP_AFTER_MS * 2)).mood.motion).toBe("notify");
  });

  it("counts from the last thing that happened, not from the start of the session", () => {
    const busy = reduceMoods([at("run-started", 0), at("run-finished", SLEEP_AFTER_MS - 1_000)]);
    // Seventy seconds after the answer is not ninety seconds of nothing.
    expect(moodReducer(busy, at("tick", SLEEP_AFTER_MS + 70_000)).mood).not.toEqual({
      expression: "somnolent",
      motion: "sleep",
    });
  });

  it("does not keep re-sleeping, so a tick on a sleeping face changes nothing", () => {
    const asleep = moodReducer(initialMoodState(0), at("tick", SLEEP_AFTER_MS));
    expect(moodReducer(asleep, at("tick", SLEEP_AFTER_MS + 10_000))).toEqual(asleep);
  });
});

describe("what the two flat families can show", () => {
  it("is a ring for work, a dot for attention, and nothing the rest of the time", () => {
    expect(moodBadge({ expression: "neutre", motion: "thinking" })).toBe("busy");
    expect(moodBadge({ expression: "neutre", motion: "orbit" })).toBe("busy");
    expect(moodBadge({ expression: "neutre", motion: "notify" })).toBe("attention");
    expect(moodBadge({ expression: "neutre", motion: "alert" })).toBe("attention");
    expect(moodBadge({ expression: "neutre", motion: "exclaim" })).toBe("attention");
    expect(moodBadge(RESTING_MOOD)).toBe("none");
    // A mood a photograph cannot show is not a mood it pretends to show.
    expect(moodBadge({ expression: "heureux", motion: "idle" })).toBe("none");
  });

  it("gives every motion an answer, so no face is ever left undecided", () => {
    for (const motion of MOOD_MOTIONS) {
      expect(["none", "busy", "attention"], motion).toContain(moodBadge({ expression: "neutre", motion }));
    }
  });
});

describe("what the embed asks before it fetches the frame table", () => {
  it("is nothing for the resting face — the one mood e.js already draws", () => {
    expect(moodNeedsFrames(RESTING_MOOD)).toBe(false);
  });

  it("is everything else, both halves of it", () => {
    expect(moodNeedsFrames({ expression: "neutre", motion: "wink" })).toBe(true);
    expect(moodNeedsFrames({ expression: "triste", motion: "idle" })).toBe(true);
  });
});

describe("reset", () => {
  it("forgets every hold and starts the sleep clock again", () => {
    const sorry = reduceMoods([at("error", 0)]);
    const clean = moodReducer(sorry, at("reset", 5_000));
    expect(clean.mood).toEqual(RESTING_MOOD);
    expect(clean.until).toBeNull();
    expect(clean.lastActivityMs).toBe(5_000);
  });
});
