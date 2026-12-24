/**
 * THE THIRD SCREEN. `/avatars` is a review page that must not boot an agent and must not be sat under
 * the landing page's floating widget, so `Root.vue` branches on it before either of the other two.
 *
 * The one real hazard is precedence: the app's deep links (`?claim=`, `?receive`, `#receive`) are the
 * app's WHATEVER path they arrive on, and a claim grant that happened to be pasted onto `/avatars`
 * has to open the flow it was minted for. That is the case that is easy to get backwards and
 * impossible to notice until somebody's one-time grant has been spent on a page of faces.
 */
import { describe, expect, it } from "vitest";
import { APP_PATH, AVATARS_PATH, isAppUrl, isAvatarsUrl } from "../src/mini/nav.js";

describe("isAvatarsUrl", () => {
  it("is the gallery, with or without a trailing slash or a query", () => {
    expect(isAvatarsUrl(AVATARS_PATH)).toBe(true);
    expect(isAvatarsUrl("/avatars/")).toBe(true);
    expect(isAvatarsUrl("/avatars?state=busy")).toBe(true);
    expect(isAvatarsUrl("/avatars#svg")).toBe(true);
    expect(isAvatarsUrl("https://0-0.chat/avatars")).toBe(true);
  });

  it("is nothing else on this origin", () => {
    expect(isAvatarsUrl("/")).toBe(false);
    expect(isAvatarsUrl(APP_PATH)).toBe(false);
    expect(isAvatarsUrl("/avatar")).toBe(false);
    expect(isAvatarsUrl("/avatars/extra")).toBe(false);
    expect(isAvatarsUrl("/#avatars")).toBe(false);
    expect(isAvatarsUrl("http://[")).toBe(false);
  });

  it("gives the app's deep links back to the app, even on its own path", () => {
    expect(isAvatarsUrl("/avatars?claim=app_123")).toBe(false);
    expect(isAppUrl("/avatars?claim=app_123")).toBe(true);
    expect(isAvatarsUrl("/avatars?receive")).toBe(false);
    expect(isAvatarsUrl("/avatars#receive")).toBe(false);
  });

  it("leaves the other two answers exactly as they were", () => {
    // The gallery is additive: nothing that used to open the app or the landing changed.
    expect(isAppUrl("/avatars")).toBe(false);
    expect(isAppUrl(APP_PATH)).toBe(true);
    expect(isAppUrl("/")).toBe(false);
  });
});

/**
 * `Root.vue` asks these three questions in this order. The order is the contract, so it is written
 * out here rather than left implicit in a template — a gallery that wins over a claim link, or a
 * landing that wins over the gallery, both type-check perfectly.
 */
function screenFor(url: string): "avatars" | "app" | "landing" {
  if (isAvatarsUrl(url)) return "avatars";
  if (isAppUrl(url)) return "app";
  return "landing";
}

describe("which screen a URL opens", () => {
  it("routes the three of them", () => {
    expect(screenFor("/")).toBe("landing");
    expect(screenFor("/#brains")).toBe("landing");
    expect(screenFor("/app")).toBe("app");
    expect(screenFor("/?receive#code=one two three four five six")).toBe("app");
    expect(screenFor("/avatars")).toBe("avatars");
    expect(screenFor("/avatars?claim=app_9")).toBe("app");
  });
});
