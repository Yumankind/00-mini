/**
 * The whole point of `evaluateTriggers` being pure is in this file: "fires once a session", "fires
 * again on the next page", "never twice inside thirty seconds" and "a rule that waits thirty seconds"
 * are four cases with a clock somebody passes in, rather than four minutes of sitting in front of a
 * browser. The DOM half — the listeners, the `closest` that decides whether a `clickSel` matched — is
 * `journey/watch.ts` and is checked live.
 */

import { describe, expect, it } from "vitest";
import {
  evaluateTriggers,
  firedKey,
  MAX_TRIGGERS,
  pathMatches,
  TRIGGER_GAP_MS,
  validateTriggers,
  type Trigger,
  type TriggerState,
} from "../../embed/src/journey/triggers.js";
import { conditionOf, moodOf, triggerConditions, triggerLine, triggerMoods } from "../../embed/src/panel/wizard-model.js";
import { TRIGGER_MAX_MS, isExpression, isMotion } from "../../src/avatars/mood.js";

const state = (over: Partial<TriggerState> = {}): TriggerState => ({
  path: "/pricing",
  onPageMs: 0,
  scrollDepth: 0,
  clicked: [],
  errored: false,
  exitIntent: false,
  returning: false,
  chatted: false,
  nowMs: 1_000_000,
  lastFiredMs: null,
  ...over,
});

const rule = (when: Trigger["when"], over: Partial<Trigger> = {}): Trigger => ({
  id: "r1",
  when,
  then: { say: "hello" },
  ...over,
});

describe("the path glob", () => {
  it("matches exactly, or everything under a trailing star", () => {
    expect(pathMatches("/pricing", "/pricing")).toBe(true);
    expect(pathMatches("/pricing", "/pricing/teams")).toBe(false);
    expect(pathMatches("/pricing*", "/pricing/teams")).toBe(true);
    expect(pathMatches("/pricing*", "/pricing.html")).toBe(true);
    // A `*` covers `/` as well: an owner who writes `/shop*` means the shop, all of it.
    expect(pathMatches("/shop*", "/shop/tea/green")).toBe(true);
    expect(pathMatches("/shop*", "/basket")).toBe(false);
    // Everything else is literal — a dot is a dot, not "any character".
    expect(pathMatches("/help.html", "/helpxhtml")).toBe(false);
    // No path at all is every path.
    expect(pathMatches("", "/anything")).toBe(true);
  });
});

describe("each condition, on its own", () => {
  it("path", () => {
    expect(evaluateTriggers(state({ path: "/pricing" }), [rule({ path: "/pricing" })])).not.toBeNull();
    expect(evaluateTriggers(state({ path: "/about" }), [rule({ path: "/pricing" })])).toBeNull();
  });

  it("afterMs, measured on THIS page load", () => {
    expect(evaluateTriggers(state({ onPageMs: 29_000 }), [rule({ afterMs: 30_000 })])).toBeNull();
    expect(evaluateTriggers(state({ onPageMs: 30_001 }), [rule({ afterMs: 30_000 })])).not.toBeNull();
  });

  it("scrollDepth, which is a floor and not an equality", () => {
    expect(evaluateTriggers(state({ scrollDepth: 50 }), [rule({ scrollDepth: 75 })])).toBeNull();
    expect(evaluateTriggers(state({ scrollDepth: 75 }), [rule({ scrollDepth: 75 })])).not.toBeNull();
    // Past it still counts: somebody who read to the bottom read past 75 %.
    expect(evaluateTriggers(state({ scrollDepth: 100 }), [rule({ scrollDepth: 75 })])).not.toBeNull();
  });

  it("clickSel, matched in the DOM and reported as the rule's OWN selector", () => {
    expect(evaluateTriggers(state({ clicked: [".buy"] }), [rule({ clickSel: ".buy" })])).not.toBeNull();
    expect(evaluateTriggers(state({ clicked: ["#other"] }), [rule({ clickSel: ".buy" })])).toBeNull();
  });

  it("error, exitIntent, returning and noChat", () => {
    expect(evaluateTriggers(state({ errored: true }), [rule({ error: true })])).not.toBeNull();
    expect(evaluateTriggers(state(), [rule({ error: true })])).toBeNull();
    expect(evaluateTriggers(state({ exitIntent: true }), [rule({ exitIntent: true })])).not.toBeNull();
    expect(evaluateTriggers(state({ returning: true }), [rule({ returning: true })])).not.toBeNull();
    // noChat is the one that is true by DEFAULT and stops being true the moment somebody writes.
    expect(evaluateTriggers(state({ chatted: false }), [rule({ noChat: true })])).not.toBeNull();
    expect(evaluateTriggers(state({ chatted: true }), [rule({ noChat: true })])).toBeNull();
  });

  it("ANDs everything a rule names", () => {
    const all = rule({ path: "/pricing", afterMs: 10_000, scrollDepth: 50, noChat: true });
    expect(evaluateTriggers(state({ onPageMs: 20_000, scrollDepth: 50 }), [all])).not.toBeNull();
    // One condition short is no fire, whichever one it is.
    expect(evaluateTriggers(state({ onPageMs: 20_000, scrollDepth: 25 }), [all])).toBeNull();
    expect(evaluateTriggers(state({ onPageMs: 20_000, scrollDepth: 50, chatted: true }), [all])).toBeNull();
  });

  it("fires an empty rule on arrival", () => {
    expect(evaluateTriggers(state(), [rule({})])).not.toBeNull();
  });
});

describe("once, and the thirty-second gap", () => {
  it("remembers a session rule by id and a page rule by id and path", () => {
    expect(firedKey(rule({}, { once: "session" }), "/pricing")).toBe("r1");
    expect(firedKey(rule({}, { once: "page" }), "/pricing")).toBe("r1@/pricing");
    // Absent means nothing is remembered: it may fire again, subject to the gap.
    expect(firedKey(rule({}), "/pricing")).toBeNull();
  });

  it("skips a rule already spent for this session", () => {
    const once = rule({}, { once: "session" });
    expect(evaluateTriggers(state(), [once], ["r1"])).toBeNull();
    expect(evaluateTriggers(state(), [once], [])).toBe(once);
  });

  it("lets a page rule fire again on a different page", () => {
    const perPage = rule({}, { once: "page" });
    expect(evaluateTriggers(state({ path: "/pricing" }), [perPage], ["r1@/pricing"])).toBeNull();
    expect(evaluateTriggers(state({ path: "/about" }), [perPage], ["r1@/pricing"])).toBe(perPage);
  });

  it("never lets two fire inside thirty seconds, whatever the rules say", () => {
    const now = 1_000_000;
    const two = [rule({}, { id: "a" }), rule({}, { id: "b" })];
    expect(evaluateTriggers(state({ nowMs: now, lastFiredMs: now - 1_000 }), two)).toBeNull();
    expect(evaluateTriggers(state({ nowMs: now, lastFiredMs: now - TRIGGER_GAP_MS }), two)).not.toBeNull();
  });

  it("takes the owner's own order, first past the post", () => {
    const first = rule({}, { id: "first" });
    const second = rule({}, { id: "second" });
    expect(evaluateTriggers(state(), [first, second])!.id).toBe("first");
    expect(evaluateTriggers(state(), [second, first])!.id).toBe("second");
  });
});

describe("the validator", () => {
  it("keeps a well-formed rule whole", () => {
    const notes: string[] = [];
    const kept = validateTriggers(
      [{ id: "hello", when: { path: "/pricing*", afterMs: 30_000 }, then: { say: "Hi", open: true }, once: "session" }],
      notes,
    );
    expect(kept).toEqual([
      { id: "hello", when: { path: "/pricing*", afterMs: 30_000 }, then: { say: "Hi", open: true }, once: "session" },
    ]);
    expect(notes).toEqual([]);
  });

  it("DROPS A RULE WHOLE rather than half-keeping it, and says which", () => {
    // The dangerous shape: a rule that lost the one condition that made it narrow would fire on every
    // page of the site. So an unusable rule is not a narrowed rule, it is no rule.
    const notes: string[] = [];
    expect(validateTriggers([{ id: "nothing", when: { path: "/x" }, then: {} }], notes)).toEqual([]);
    expect(notes.join(" ")).toContain('trigger "nothing" does nothing');
  });

  it("refuses an id that is not one, and a duplicate", () => {
    const notes: string[] = [];
    expect(validateTriggers([{ id: "a b", when: {}, then: { open: true } }], notes)).toEqual([]);
    expect(notes.join(" ")).toContain("no usable id");

    const dup: string[] = [];
    const kept = validateTriggers(
      [
        { id: "x", when: {}, then: { say: "one" } },
        { id: "x", when: {}, then: { say: "two" } },
      ],
      dup,
    );
    expect(kept).toHaveLength(1);
    expect(kept[0]!.then.say).toBe("one");
    expect(dup.join(" ")).toContain('two triggers share the id "x"');
  });

  it("re-types every condition and drops the ones this build does not know", () => {
    const notes: string[] = [];
    const kept = validateTriggers(
      [
        {
          id: "r",
          when: { path: "pricing", afterMs: "30000", scrollDepth: 60, error: "yes", returning: true, madeUp: true },
          then: { say: "x", highlight: "#buy" },
        },
      ],
      notes,
    );
    // A leading slash is added; a string is not a number; 60 is not one of the four; "yes" is not true.
    expect(kept[0]!.when).toEqual({ path: "/pricing", returning: true });
    expect(kept[0]!.then).toEqual({ say: "x", highlight: "#buy" });
    // An unknown `once` leaves it absent rather than guessing at one.
    expect(kept[0]!.once).toBeUndefined();
  });

  it("clamps the list and the numbers", () => {
    const notes: string[] = [];
    const many = Array.from({ length: MAX_TRIGGERS + 5 }, (_, i) => ({ id: `r${i}`, when: {}, then: { open: true } }));
    expect(validateTriggers(many, notes)).toHaveLength(MAX_TRIGGERS);
    expect(notes.join(" ")).toContain(`only the first ${MAX_TRIGGERS}`);

    const hour: string[] = [];
    const kept = validateTriggers([{ id: "r", when: { afterMs: 99_999_999 }, then: { open: true } }], hour);
    expect(kept[0]!.when.afterMs).toBe(3_600_000);
  });

  it("answers an empty list for anything that is not one, and says so", () => {
    expect(validateTriggers(undefined, [])).toEqual([]);
    const notes: string[] = [];
    expect(validateTriggers("triggers", notes)).toEqual([]);
    expect(notes.join(" ")).toContain("triggers was not a list");
  });
});

describe("the sentence the wizard shows back", () => {
  it("names the condition it is using, and the actions in the order they happen", () => {
    expect(
      triggerLine({ id: "r", when: { path: "/pricing", afterMs: 30_000 }, then: { open: true, say: "Hi there" } }),
    ).toBe('On /pricing, after 30 s: open the panel, say "Hi there"');
    expect(triggerLine({ id: "r", when: { scrollDepth: 75 }, then: { say: "Nearly there" } })).toBe(
      'On /, once they are 75% down the page: say "Nearly there"',
    );
    expect(triggerLine({ id: "r", when: { clickSel: "#buy" }, then: { highlight: "#help" } })).toBe(
      "On /, when they click #buy: point at #help",
    );
    expect(triggerLine({ id: "r", when: { error: true }, then: { open: true } })).toBe(
      "On /, when the page throws an error: open the panel",
    );
    expect(triggerLine({ id: "r", when: {}, then: { open: true } })).toBe("On /: open the panel");
  });

  it("reads back which of the seven a rule is on, so the select opens where the owner left it", () => {
    expect(conditionOf({ afterMs: 1 })).toBe("afterMs");
    expect(conditionOf({ noChat: true })).toBe("noChat");
    expect(conditionOf({ path: "/x" })).toBeNull();
    // Every id the screen offers is one `conditionOf` can answer with.
    for (const row of triggerConditions()) {
      expect(conditionOf({ [row.id]: row.value ? 1 : true } as never)).toBe(row.id);
    }
  });
});

/**
 * `then.mood` — A RULE ASKING FOR A FACE (2026-09-12).
 *
 * The only half of the mood system an OWNER writes by hand, so it is the only half that has to
 * survive a document somebody else wrote. Two rules are pinned here and they pull in opposite
 * directions on purpose:
 *
 *   · a `when` condition this build cannot read drops the WHOLE RULE, because the missing half is
 *     what made the rule narrow and a widened rule fires on every page of the site;
 *   · a mood id this build cannot draw drops the WORD, because the rule still says everything else
 *     it said and silencing a greeting over a renamed face would be the worse failure.
 */
describe("then.mood", () => {
  const notes: string[] = [];
  const one = (then: unknown): Trigger | undefined =>
    validateTriggers([{ id: "r1", when: {}, then }], notes)[0];

  it("keeps a mood a rule names, either half of it or both", () => {
    expect(one({ mood: { motion: "wink" } })?.then.mood).toEqual({ motion: "wink" });
    expect(one({ mood: { expression: "heureux" } })?.then.mood).toEqual({ expression: "heureux" });
    expect(one({ open: true, mood: { expression: "curieux", motion: "orbit" } })?.then.mood).toEqual({
      expression: "curieux",
      motion: "orbit",
    });
  });

  it("survives JSON, which is what a site.json is", () => {
    const rule = one({ mood: { expression: "fier", motion: "play", forMs: 2_500 } })!;
    const back = validateTriggers(JSON.parse(JSON.stringify([rule])), notes)[0];
    expect(back).toEqual(rule);
    expect(back!.then.mood).toEqual({ expression: "fier", motion: "play", forMs: 2_500 });
  });

  it("leaves out a word this build cannot draw, and KEEPS the rest of the rule", () => {
    const said: string[] = [];
    const rule = validateTriggers(
      [{ id: "r1", when: {}, then: { say: "Hello", mood: { motion: "moonwalk", expression: "heureux" } } }],
      said,
    )[0]!;
    expect(rule.then.say).toBe("Hello");
    expect(rule.then.mood).toEqual({ expression: "heureux" });
    expect(said.some((n) => n.includes("motion"))).toBe(true);
  });

  it("drops the mood entirely when neither half survives, and the rule with it if it did nothing else", () => {
    const said: string[] = [];
    expect(validateTriggers([{ id: "r1", when: {}, then: { mood: { motion: "moonwalk" } } }], said)).toEqual([]);
    expect(said.some((n) => n.includes("does nothing"))).toBe(true);
  });

  it("clamps a duration nobody should be able to set, and drops one that is not a number", () => {
    expect(one({ mood: { motion: "wink", forMs: 60 * 60 * 1000 } })?.then.mood?.forMs).toBe(TRIGGER_MAX_MS);
    expect(one({ mood: { motion: "wink", forMs: -1 } })?.then.mood?.forMs).toBeUndefined();
    expect(one({ mood: { motion: "wink", forMs: "soon" } })?.then.mood?.forMs).toBeUndefined();
  });

  it("is enough to keep a rule alive on its own — the quietest thing this feature can do", () => {
    const rule = one({ mood: { motion: "wink" } });
    expect(rule).toBeDefined();
    expect(rule!.then.open).toBeUndefined();
    expect(rule!.then.say).toBeUndefined();
  });

  it("ignores a mood that is not an object at all", () => {
    expect(one({ open: true, mood: "wink" })?.then.mood).toBeUndefined();
    expect(one({ open: true, mood: ["wink"] })?.then.mood).toBeUndefined();
  });
});

/**
 * THE SELECT THE WIZARD SHOWS — eight of the thirty, and the sentence under the row.
 *
 * A hand-written `site.json` may name any of the thirty (the validator takes the whole alphabet);
 * the SCREEN offers the eight an owner is actually asking for, because a select of thirty is a list
 * somebody scrolls past. What has to hold is that every one of the eight is a word this build can
 * draw, and that the row re-opens on whatever the document already said.
 */
describe("the eight the screen offers", () => {
  it("is eight ids this build can actually draw", () => {
    const rows = triggerMoods();
    expect(rows).toHaveLength(8);
    for (const row of rows) {
      expect(row.expression || row.motion, row.id).toBeTruthy();
      if (row.expression) expect(isExpression(row.expression), row.id).toBe(true);
      if (row.motion) expect(isMotion(row.motion), row.id).toBe(true);
      expect(row.label.length, row.id).toBeGreaterThan(2);
    }
    expect(new Set(rows.map((r) => r.id)).size).toBe(8);
  });

  it("reads back which of the eight a rule is on, so the select opens where the owner left it", () => {
    for (const row of triggerMoods()) {
      const mood = { ...(row.expression ? { expression: row.expression } : {}), ...(row.motion ? { motion: row.motion } : {}) };
      expect(moodOf({ mood }), row.id).toBe(row.id);
    }
    expect(moodOf({})).toBeNull();
    // A hand-written file naming one the screen does not offer opens on "keep its usual face" rather
    // than on a row that would silently rewrite it.
    expect(moodOf({ mood: { motion: "comet" } })).toBeNull();
  });

  it("says the mood in the preview sentence, in the word the select shows", () => {
    expect(triggerLine({ id: "r", when: {}, then: { mood: { motion: "wink" } } })).toBe("On /: look wink");
    expect(triggerLine({ id: "r", when: {}, then: { open: true, mood: { motion: "wink" } } })).toBe(
      "On /: open the panel, look wink",
    );
  });
});
