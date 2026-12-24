/**
 * The pane keeps the live host's iframe MOUNTED once the handshake lands, because re-creating it
 * tears down the service worker registration the whole live road is built on. It used to SHOW it on
 * the same condition, and an empty host frame is not empty: it says "Ready, waiting for the app to
 * post a folder." So a post that was refused, threw, or was simply not made yet left the person
 * reading the host's status line, with the app's snapshot, its error and its notes all behind
 * `v-if="!live"` and therefore never drawn.
 *
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createSSRApp, computed, ref } from "vue";
import { renderToString } from "vue/server-renderer";

/**
 * THE ONE SEAM. `previewServed` is set by the pane itself, at the end of a post that needs a live
 * host, an agent and a real folder, none of which exist in a node runner, and the first thing the
 * pane's own `render()` does on setup is set it back to false, which is right in the app and leaves a
 * server-rendered pane no way to be asked the other half of the question. So the flag is driven from
 * here, and `setServed` is watched rather than obeyed: what is under test is which frame the pane
 * DRAWS for a given answer, which is exactly the rule that was wrong.
 */
const seam = vi.hoisted(() => {
  const served = { value: false };
  return { served, calls: [] as boolean[] };
});
vi.mock("../src/state/preview.js", async (importOriginal) => {
  const actual = await importOriginal<typeof import("../src/state/preview.js")>();
  const served = ref(false);
  Object.defineProperty(seam.served, "value", {
    get: () => served.value,
    set: (on: boolean) => {
      served.value = on;
    },
  });
  return {
    ...actual,
    previewServed: computed(() => served.value),
    setServed: (on: boolean) => {
      seam.calls.push(on);
    },
  };
});

import PreviewPane from "../src/components/PreviewPane.vue";
import { resetPreviewState, setHostState } from "../src/state/preview.js";

const ORIGIN = "https://app.example";
const setServed = (on: boolean): void => {
  seam.served.value = on;
};

beforeEach(() => {
  Object.defineProperty(globalThis, "location", { configurable: true, value: { origin: ORIGIN } });
  resetPreviewState();
  setServed(false);
  seam.calls.length = 0;
});

afterEach(() => {
  Reflect.deleteProperty(globalThis, "location");
  resetPreviewState();
});

const render = (): Promise<string> => renderToString(createSSRApp(PreviewPane));

/** The live frame is the one pointed at the preview origin; SSR hides it with an inline style. */
function liveFrame(html: string): string | null {
  return html.match(/<iframe[^>]*infinite-preview[^>]*>/)?.[0] ?? null;
}

describe("the preview pane's frame follows what was posted", () => {
  it("hides the live frame, and shows the app's own hint, while nothing is on it", async () => {
    setHostState("live");
    const html = await render();
    const frame = liveFrame(html);
    // Mounted, so the service worker it registered stays registered.
    expect(frame).not.toBeNull();
    // Hidden, so the host's "waiting for a folder" line is not what the person reads.
    expect(frame).toContain("display:none");
    expect(html).toContain("file in the tree to see it rendered");
  });

  it("shows the live frame, and drops the hint, once a folder is served", async () => {
    setHostState("live");
    setServed(true);
    const html = await render();
    expect(liveFrame(html)).not.toContain("display:none");
    expect(html).not.toContain("file in the tree to see it rendered");
  });

  it("keeps the app's words up when the host failed, served or not", async () => {
    setHostState("failed", "the preview host at x did not answer, showing a snapshot instead.");
    setServed(true); // a stale flag from a post before the failure must not win
    const html = await render();
    expect(liveFrame(html)).toContain("display:none");
    expect(html).toContain("did not answer");
    expect(html).toContain("file in the tree to see it rendered");
  });

  it("clears the flag itself before every paint, so a stale frame is never left up", async () => {
    setHostState("live");
    setServed(true);
    await render();
    // The pane's own `render()` opens by saying "nothing is on the frame", and only a post that
    // lands puts it back. Here there is no agent and no page, so false is the last word.
    expect(seam.calls).toEqual([false]);
  });
});
