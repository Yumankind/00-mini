/**
 * ONE LISTENER, HOWEVER MANY EYES.
 *
 * Thirty avatars on the gallery must not be thirty `pointermove` handlers, and `pointermove` fires
 * several times per frame on a trackpad, so the two things worth pinning are that the listener count
 * does not grow with the avatar count and that a burst of moves produces exactly ONE publish. Both
 * are invisible in a screenshot and both are the difference between a smooth page and a hot fan.
 *
 * The window is injected rather than mocked globally: this suite runs in node, where there is no
 * window at all, and a fake one is both faster and a better description of what the module needs.
 */
import { afterEach, describe, expect, it } from "vitest";
import { pointerPoint, resetPointerTracking, startPointerTracking, viewportEpoch, type PointerHost } from "../src/avatars/pointer.js";

function fakeHost(): PointerHost & { fire: (type: string, event: unknown) => void; count: (type: string) => number; frames: (() => void)[]; run: () => void } {
  const handlers = new Map<string, ((event: unknown) => void)[]>();
  const frames: (() => void)[] = [];
  return {
    frames,
    target: {
      addEventListener(type, listener) {
        handlers.set(type, [...(handlers.get(type) ?? []), listener]);
      },
      removeEventListener(type, listener) {
        handlers.set(type, (handlers.get(type) ?? []).filter((l) => l !== listener));
      },
    },
    requestFrame(cb) {
      frames.push(cb);
      return frames.length;
    },
    cancelFrame(handle) {
      frames[handle - 1] = () => {};
    },
    fire(type, event) {
      for (const listener of handlers.get(type) ?? []) listener(event);
    },
    count(type) {
      return (handlers.get(type) ?? []).length;
    },
    run() {
      const pending = frames.splice(0, frames.length);
      for (const cb of pending) cb();
    },
  };
}

afterEach(() => resetPointerTracking());

describe("the shared pointer", () => {
  it("attaches once however many avatars join, and lets go when the last one leaves", () => {
    const host = fakeHost();
    const stops = [startPointerTracking(host), startPointerTracking(host), startPointerTracking(host)];
    expect(host.count("pointermove")).toBe(1);
    expect(host.count("pointerdown")).toBe(1);
    stops[0]();
    stops[1]();
    expect(host.count("pointermove")).toBe(1);
    stops[2]();
    expect(host.count("pointermove")).toBe(0);
    expect(host.count("scroll")).toBe(0);
  });

  it("ignores a second release from the same avatar, so one unmount cannot detach the page", () => {
    const host = fakeHost();
    const first = startPointerTracking(host);
    const second = startPointerTracking(host);
    first();
    first();
    expect(host.count("pointermove")).toBe(1);
    second();
    expect(host.count("pointermove")).toBe(0);
  });

  it("publishes the last coordinate of a burst, once, on the next frame", () => {
    const host = fakeHost();
    const stop = startPointerTracking(host);
    expect(pointerPoint.value).toBeNull();
    host.fire("pointermove", { clientX: 1, clientY: 2 });
    host.fire("pointermove", { clientX: 3, clientY: 4 });
    host.fire("pointermove", { clientX: 5, clientY: 6 });
    // Three moves, one frame asked for: the ref is still empty until that frame runs.
    expect(host.frames).toHaveLength(1);
    expect(pointerPoint.value).toBeNull();
    host.run();
    expect(pointerPoint.value).toEqual({ x: 5, y: 6 });
    stop();
  });

  it("follows a finger, because a phone has no hover", () => {
    const host = fakeHost();
    const stop = startPointerTracking(host);
    host.fire("pointerdown", { clientX: 120, clientY: 400 });
    host.run();
    expect(pointerPoint.value).toEqual({ x: 120, y: 400 });
    stop();
  });

  it("ignores an event that carries no coordinate rather than looking at NaN", () => {
    const host = fakeHost();
    const stop = startPointerTracking(host);
    host.fire("pointermove", {});
    host.fire("pointermove", { clientX: "7" });
    expect(host.frames).toHaveLength(0);
    expect(pointerPoint.value).toBeNull();
    stop();
  });

  it("bumps the epoch once per frame when the page scrolls, so avatars re-measure and not re-layout", () => {
    const host = fakeHost();
    const stop = startPointerTracking(host);
    const before = viewportEpoch.value;
    host.fire("scroll", {});
    host.fire("scroll", {});
    host.fire("resize", {});
    expect(host.frames).toHaveLength(1);
    host.run();
    expect(viewportEpoch.value).toBe(before + 1);
    stop();
  });

  it("says nothing and breaks nothing when there is no window at all", () => {
    // The module is imported by a component that is also rendered on a page with no avatars on it.
    expect(typeof globalThis.window).toBe("undefined");
    const stop = startPointerTracking();
    expect(() => stop()).not.toThrow();
  });
});
