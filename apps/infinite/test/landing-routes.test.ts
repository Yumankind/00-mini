/**
 * THE FOURTH AND FIFTH SCREENS. `/features` and `/demo` are their own branches in `Root.vue`, beside
 * `/avatars`, and like it they must start nothing: the feature list is prose, and the demo's only
 * live thing is the embed it loads by script tag.
 *
 * The hazard is the one `/avatars` already documented, and it is the reason these are not folded
 * into the landing's branch: the app's deep links (`?claim=`, `?receive`, `#receive`) are the app's
 * WHATEVER path they arrive on, and a one-time claim grant that happened to be pasted onto `/demo`
 * has to open the flow it was minted for. That is easy to get backwards and impossible to notice
 * until somebody's grant has been spent on a demo shop.
 */
import { describe, expect, it } from "vitest";
import {
  APP_PATH,
  AVATARS_PATH,
  DEMO_PATH,
  FEATURES_PATH,
  isAppUrl,
  isAvatarsUrl,
  isDemoUrl,
  isFeaturesUrl,
} from "../src/mini/nav.js";

describe("isFeaturesUrl", () => {
  it("is the feature list, with or without a trailing slash, a query or a hash", () => {
    expect(isFeaturesUrl(FEATURES_PATH)).toBe(true);
    expect(isFeaturesUrl("/features/")).toBe(true);
    expect(isFeaturesUrl("/features?from=hero")).toBe(true);
    expect(isFeaturesUrl("/features#git")).toBe(true);
    expect(isFeaturesUrl("https://0-0.chat/features")).toBe(true);
  });

  it("is nothing else on this origin", () => {
    expect(isFeaturesUrl("/")).toBe(false);
    expect(isFeaturesUrl(APP_PATH)).toBe(false);
    expect(isFeaturesUrl(DEMO_PATH)).toBe(false);
    expect(isFeaturesUrl("/feature")).toBe(false);
    expect(isFeaturesUrl("/features/extra")).toBe(false);
    expect(isFeaturesUrl("/#features")).toBe(false);
    expect(isFeaturesUrl("http://[")).toBe(false);
  });

  it("gives the app's deep links back to the app, even on its own path", () => {
    expect(isFeaturesUrl("/features?claim=app_123")).toBe(false);
    expect(isAppUrl("/features?claim=app_123")).toBe(true);
    expect(isFeaturesUrl("/features?receive")).toBe(false);
    expect(isFeaturesUrl("/features#receive")).toBe(false);
  });
});

describe("isDemoUrl", () => {
  it("is the demo website, with or without a trailing slash, a query or a hash", () => {
    expect(isDemoUrl(DEMO_PATH)).toBe(true);
    expect(isDemoUrl("/demo/")).toBe(true);
    expect(isDemoUrl("/demo?live")).toBe(true);
    expect(isDemoUrl("/demo#book")).toBe(true);
    expect(isDemoUrl("https://0-0.chat/demo")).toBe(true);
  });

  it("is the demo shop's own pages too, because the demo grew a website (phase C)", () => {
    // `/demo` became a PREFIX when the shop got pages — they are real URLs with real history
    // entries, because a companion that watches somebody move around a website needs navigations to
    // watch. `test/demo-site.test.ts` holds the rest of the rule; this is the routing half.
    expect(isDemoUrl("/demo/sessions")).toBe(true);
    expect(isDemoUrl("/demo/faq")).toBe(true);
  });

  it("is nothing else on this origin", () => {
    expect(isDemoUrl("/")).toBe(false);
    expect(isDemoUrl(APP_PATH)).toBe(false);
    expect(isDemoUrl(FEATURES_PATH)).toBe(false);
    // The prefix matches at a SEGMENT boundary and nowhere else.
    expect(isDemoUrl("/demos")).toBe(false);
    expect(isDemoUrl("/demonstration")).toBe(false);
    expect(isDemoUrl("/#demo")).toBe(false);
  });

  it("gives the app's deep links back to the app, even on its own path", () => {
    expect(isDemoUrl("/demo?claim=app_9")).toBe(false);
    expect(isAppUrl("/demo?claim=app_9")).toBe(true);
    expect(isDemoUrl("/demo?receive")).toBe(false);
    expect(isDemoUrl("/demo#receive")).toBe(false);
  });
});

describe("the two new screens are additive", () => {
  it("changed nothing about the three that were already answered", () => {
    expect(isAppUrl(APP_PATH)).toBe(true);
    expect(isAppUrl("/")).toBe(false);
    expect(isAppUrl(FEATURES_PATH)).toBe(false);
    expect(isAppUrl(DEMO_PATH)).toBe(false);
    expect(isAvatarsUrl(AVATARS_PATH)).toBe(true);
    expect(isAvatarsUrl(DEMO_PATH)).toBe(false);
  });
});

/**
 * `Root.vue` asks these five questions IN THIS ORDER, and the order is the contract — so it is
 * written out here rather than left implicit in a template. A demo page that won over a claim link,
 * or a landing that won over the feature list, both type-check perfectly.
 */
function screenFor(url: string): "avatars" | "features" | "demo" | "app" | "landing" {
  if (isAvatarsUrl(url)) return "avatars";
  if (isFeaturesUrl(url)) return "features";
  if (isDemoUrl(url)) return "demo";
  if (isAppUrl(url)) return "app";
  return "landing";
}

describe("which screen a URL opens", () => {
  it("routes all five of them", () => {
    expect(screenFor("/")).toBe("landing");
    expect(screenFor("/#install")).toBe("landing");
    expect(screenFor("/app")).toBe("app");
    expect(screenFor("/app?tour")).toBe("app");
    expect(screenFor("/avatars")).toBe("avatars");
    expect(screenFor("/features")).toBe("features");
    expect(screenFor("/demo")).toBe("demo");
  });

  it("hands every deep link to the app, from whichever page it was pasted onto", () => {
    expect(screenFor("/?receive#code=one two three four five six")).toBe("app");
    expect(screenFor("/features?claim=app_9")).toBe("app");
    expect(screenFor("/demo?receive")).toBe("app");
    expect(screenFor("/avatars?claim=app_9")).toBe("app");
  });
});
