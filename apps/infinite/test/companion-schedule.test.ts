/**
 * THE LADDER, AND THE SENTENCE AT THE END OF IT.
 *
 * Both halves of the fix are pure on purpose, because both are about COUNTING: how many requests a
 * tab with no companion is allowed to make before it stops (five), and what a person is told once it
 * has. A test is the only place those two numbers can be held still — a `setInterval` and a template
 * can drift apart for months without anybody noticing, which is how the console filled up in the
 * first place.
 */
import { describe, expect, it } from "vitest";
import {
  COMPANION_BACKOFF_MS,
  COMPANION_MAX_ATTEMPTS,
  COMPANION_STEADY_MS,
  companionAnswered,
  companionGaveUp,
  nextProbeDelay,
} from "../src/companion/schedule.js";
import { companionLine } from "../src/lib/companion-line.js";

describe("the probe ladder", () => {
  it("climbs 2 s, 5 s, 15 s, 60 s and then stops", () => {
    const walk = [1, 2, 3, 4, 5].map((attempt) => nextProbeDelay(attempt, "unreachable"));
    expect(walk).toEqual([2_000, 5_000, 15_000, 60_000, null]);
  });

  it("makes exactly five requests before giving up", () => {
    // The count that matters: one per rung plus the one that finds the last rung empty.
    expect(COMPANION_MAX_ATTEMPTS).toBe(5);
    expect(COMPANION_BACKOFF_MS.length).toBe(COMPANION_MAX_ATTEMPTS - 1);
    // Ninety-two seconds from the first refusal to the last, which is long enough to catch somebody
    // typing `00d companion` and short enough to be over before they wonder.
    expect(COMPANION_BACKOFF_MS.reduce((a, b) => a + b, 0)).toBe(82_000);
  });

  it("keeps the steady interval while it answers, in either of the two answering states", () => {
    expect(nextProbeDelay(0, "found")).toBe(COMPANION_STEADY_MS);
    expect(nextProbeDelay(0, "paired")).toBe(COMPANION_STEADY_MS);
    // The counter is meaningless while it answers: a companion that came back resets it, and a
    // stale count must not shorten the steady poll.
    expect(nextProbeDelay(4, "paired")).toBe(COMPANION_STEADY_MS);
    expect(nextProbeDelay(2, "found", 9_000)).toBe(9_000);
  });

  it("never asks a phone twice", () => {
    // There is no `00d` on an iPhone. Not a rung, not a retry, not one more request ever.
    expect(nextProbeDelay(1, "not-a-desktop")).toBeNull();
    expect(nextProbeDelay(0, "not-a-desktop")).toBeNull();
    expect(companionGaveUp(9, "not-a-desktop")).toBe(false);
  });

  it("treats a caller who has not counted yet as standing on the first rung", () => {
    expect(nextProbeDelay(0, "unreachable")).toBe(2_000);
    expect(nextProbeDelay(-3, "idle")).toBe(2_000);
  });

  it("starts the ladder again when a companion that WAS there stops answering", () => {
    // Nothing about the schedule remembers that it once worked: the count is what decides, and a
    // companion whose terminal was closed gets the same five tries a fresh tab gets.
    expect(companionAnswered("paired")).toBe(true);
    expect(nextProbeDelay(0, "paired")).toBe(COMPANION_STEADY_MS);
    expect(nextProbeDelay(1, "unreachable")).toBe(2_000);
    expect(nextProbeDelay(5, "unreachable")).toBeNull();
  });

  it("says it has given up exactly when there is no next probe", () => {
    expect([1, 2, 3, 4].map((n) => companionGaveUp(n, "unreachable"))).toEqual([false, false, false, false]);
    expect(companionGaveUp(5, "unreachable")).toBe(true);
    expect(companionGaveUp(6, "unreachable")).toBe(true);
    expect(companionGaveUp(5, "found")).toBe(false);
  });
});

describe("the line every screen shows", () => {
  it("says nothing at all on a phone", () => {
    expect(companionLine({ status: "not-a-desktop", gaveUp: false })).toEqual({
      kind: "hidden",
      retry: false,
      tone: "off",
    });
  });

  it("is looking while the ladder is still climbing, whatever the probe last said", () => {
    for (const status of ["idle", "probing", "unreachable"] as const) {
      expect(companionLine({ status, gaveUp: false }).kind).toBe("looking");
      // Nothing to retry while it is still trying: the button is a property of the STATE.
      expect(companionLine({ status, gaveUp: false }).retry).toBe(false);
    }
  });

  it("turns into the sentence with the button once it has given up", () => {
    expect(companionLine({ status: "unreachable", gaveUp: true })).toEqual({
      kind: "gave-up",
      retry: true,
      tone: "warn",
    });
  });

  it("names the two good states apart — running, and actually connected", () => {
    expect(companionLine({ status: "found", gaveUp: false }).kind).toBe("found");
    expect(companionLine({ status: "paired", gaveUp: false }).kind).toBe("connected");
    // A stale `gaveUp` beside a live answer must never win: the status decides first.
    expect(companionLine({ status: "paired", gaveUp: true }).kind).toBe("connected");
    expect(companionLine({ status: "found", gaveUp: true }).retry).toBe(false);
  });
});
