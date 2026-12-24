/**
 * THE CODE TOUR's decisions — the slide list, the once-per-browser flag, and the query strip.
 *
 * Everything here is pure or nearly so, which is the point of `src/tour/tour.ts`: the modal is a
 * component with a rAF and three listeners, and none of what it DECIDES needs any of that. The three
 * things a later change could break without anybody noticing are pinned:
 *
 *   · the five slides really are the reel's own scenes, in the plan's order;
 *   · `?tour` opens it once and never again, and Skip counts as shown;
 *   · the query leaves the address bar and takes nothing else with it.
 */
import { afterEach, describe, expect, it } from "vitest";
import { CODE_SCENES } from "../src/landing/scenes/code/scenes.js";
import {
  TOUR_SEEN_KEY,
  TOUR_SLIDE_IDS,
  markTourSeen,
  shouldOpenTour,
  stepSlide,
  stripTour,
  tourRequested,
  tourSeen,
  tourSlides,
} from "../src/tour/tour.js";

/** What `TourModal.vue` hands in — resolved here the same way, so this is the modal's own list. */
const TOUR_SLIDES = tourSlides(CODE_SCENES);

/** The smallest thing that behaves like the one API `tour.ts` uses. Node has no storage of its own. */
function fakeStorage(seed: Record<string, string> = {}): Storage {
  const map = new Map(Object.entries(seed));
  return {
    get length() {
      return map.size;
    },
    clear: () => map.clear(),
    getItem: (key: string) => map.get(key) ?? null,
    key: (i: number) => [...map.keys()][i] ?? null,
    removeItem: (key: string) => void map.delete(key),
    setItem: (key: string, value: string) => void map.set(key, value),
  } as Storage;
}

afterEach(() => {
  Reflect.deleteProperty(globalThis, "localStorage");
});

describe("the slides", () => {
  it("is five of the reel's own scenes, in the plan's order", () => {
    expect(TOUR_SLIDE_IDS).toEqual(["terminal", "files", "git", "move", "brains"]);
    // The length, not just the ids: a slide whose scene was renamed is DROPPED by the lookup, and
    // this is the assertion that turns a silently shorter tour into a failure.
    expect(TOUR_SLIDES).toHaveLength(TOUR_SLIDE_IDS.length);
    expect(TOUR_SLIDES.map((s) => s.id)).toEqual([...TOUR_SLIDE_IDS]);
  });

  it("takes the component and the aria sentence FROM the reel, so the two cannot drift", () => {
    for (const slide of TOUR_SLIDES) {
      const scene = CODE_SCENES.find((entry) => entry.id === slide.id);
      expect(scene).toBeDefined();
      expect(slide.component).toBe(scene!.component);
      expect(slide.aria).toBe(scene!.aria);
    }
  });

  it("leaves the phone and the face out — they are the two the tour cannot argue for", () => {
    // Shown on the device the reader is already holding: "it works on your phone", on their phone.
    expect(TOUR_SLIDE_IDS).not.toContain("phone");
    expect(TOUR_SLIDE_IDS).not.toContain("face");
  });

  it("drops a slide whose scene is gone rather than rendering a hole", () => {
    // A rename in `scenes/code/scenes.ts` is the only way the two lists can disagree; the assertion
    // above on the LENGTH is what turns that dropped slide into a failure somebody sees.
    expect(tourSlides(CODE_SCENES.filter((entry) => entry.id !== "git"))).toHaveLength(TOUR_SLIDE_IDS.length - 1);
    expect(tourSlides([])).toEqual([]);
  });

  it("wraps in both directions, like the reel's dots", () => {
    expect(stepSlide(0, -1, 5)).toBe(4);
    expect(stepSlide(4, 1, 5)).toBe(0);
    expect(stepSlide(2, 0, 5)).toBe(2);
    expect(stepSlide(3, 1, 0)).toBe(0);
  });
});

describe("whether it opens", () => {
  it("opens when it was asked for and has not been seen", () => {
    expect(shouldOpenTour({ requested: true, seen: false })).toBe(true);
  });

  it("does not open on a plain visit to /app", () => {
    // A deep link, a shared conversation, somebody's second device: none of them asked for a tour.
    expect(shouldOpenTour({ requested: false, seen: false })).toBe(false);
  });

  it("does not open twice, however many times the landing's button is pressed", () => {
    expect(shouldOpenTour({ requested: true, seen: true })).toBe(false);
  });

  it("reads `?tour` with or without a value, and ignores everything else", () => {
    expect(tourRequested("?tour")).toBe(true);
    expect(tourRequested("tour=1")).toBe(true);
    expect(tourRequested("?receive&tour")).toBe(true);
    expect(tourRequested("")).toBe(false);
    expect(tourRequested("?tours=1")).toBe(false);
    expect(tourRequested("?detour=yes")).toBe(false);
  });
});

describe("the once-per-browser flag", () => {
  it("answers false, and stays quiet, where there is no storage at all", () => {
    expect(tourSeen()).toBe(false);
    expect(() => markTourSeen()).not.toThrow();
  });

  it("remembers, and is read back", () => {
    const storage = fakeStorage();
    Object.defineProperty(globalThis, "localStorage", { value: storage, configurable: true });
    expect(tourSeen()).toBe(false);
    markTourSeen();
    expect(storage.getItem(TOUR_SEEN_KEY)).toBeTruthy();
    expect(tourSeen()).toBe(true);
  });

  it("uses this app's own key prefix", () => {
    expect(TOUR_SEEN_KEY.startsWith("00.infinite.")).toBe(true);
  });
});

describe("stripping the query", () => {
  it("takes `?tour` off and leaves no bare question mark", () => {
    expect(stripTour("https://0-0.chat/app?tour")).toBe("/app");
    expect(stripTour("/app?tour")).toBe("/app");
  });

  it("keeps every other query, and the hash", () => {
    // `?receive#receive` is the move flow's, and a tour that ate it would strand a scanned QR.
    expect(stripTour("/app?tour&receive=1#receive")).toBe("/app?receive=1#receive");
    expect(stripTour("/app?claim=a&tour&nonce=b")).toBe("/app?claim=a&nonce=b");
  });

  it("leaves a URL with no tour in it exactly as it was", () => {
    expect(stripTour("/app?receive=1")).toBe("/app?receive=1");
  });

  it("hands back what it was given rather than throwing on nonsense", () => {
    // A base makes almost anything parse as a relative path, so this is the shape that does not:
    // an absolute URL with a malformed host.
    expect(stripTour("http://[")).toBe("http://[");
  });
});
