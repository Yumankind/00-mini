/**
 * THE RELOAD BANNER, RENDERED AND MOUNTED (2026-09-17).
 *
 * `vue/server-renderer` runs `setup()` and the template in node with no DOM, the same road
 * `landing-split-hero.test.ts` takes: what it buys over reading the `.vue` file as text is that the
 * component has to COMPILE and MOUNT to produce this markup, so a missing import or a state module
 * that touches `window` at load time fails here rather than on the deployed page.
 *
 * And one fact about `Root.vue`: the banner is mounted THERE, not in `App.vue`. A waiting build is a
 * fact about the origin, so somebody reading the landing when a deploy lands is looking at the old
 * bundle too and is owed the same line.
 */
import { readFileSync } from "node:fs";
import { afterEach, describe, expect, it } from "vitest";
import { createSSRApp } from "vue";
import { renderToString } from "vue/server-renderer";
import UpdateBanner from "../src/components/UpdateBanner.vue";
import { dismissUpdate, resetUpdateState, updateReady } from "../src/state/update.js";

const rootSource = readFileSync(new URL("../src/Root.vue", import.meta.url), "utf8");

async function render(): Promise<string> {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  return await renderToString(createSSRApp(UpdateBanner as any));
}

afterEach(() => {
  resetUpdateState();
});

describe("the update banner", () => {
  it("draws nothing at all while no build is waiting", async () => {
    const html = await render();
    expect(html).not.toContain("ia-update-banner");
    expect(html).not.toContain("Reload");
  });

  it("says a new version is ready, by the product's name, with a Reload button", async () => {
    updateReady.value = true;
    const html = await render();
    expect(html).toContain("A new version of 00 Mini is ready.");
    // A real button: focusable by keyboard, and `type="button"` so it can never submit anything.
    expect(html).toContain('type="button"');
    expect(html).toContain(">Reload<");
    // A status, not an alert: it is news, and it must not interrupt whatever is being read.
    expect(html).toContain('role="status"');
  });

  it("goes away when dismissed, for this page life and no longer", async () => {
    updateReady.value = true;
    dismissUpdate();
    expect(await render()).not.toContain("ia-update-banner");
    // Nothing was written anywhere: the build is still waiting, and the browser gives it the origin
    // when every tab closes.
    expect(updateReady.value).toBe(true);
  });

  it("is the product's name from one place, never a second copy of the string", () => {
    const source = readFileSync(new URL("../src/components/UpdateBanner.vue", import.meta.url), "utf8");
    expect(source).toContain("MINI_NAME");
    expect(source).toContain('t("A new version of {product} is ready.", { product: MINI_NAME })');
  });
});

describe("where it is mounted", () => {
  it("is in Root.vue, so it shows on the landing as well as in the app", () => {
    expect(rootSource).toContain('import UpdateBanner from "./components/UpdateBanner.vue";');
    expect(rootSource).toContain("<UpdateBanner />");
    // Outside the v-if chain: every one of the five screens keeps it.
    expect(rootSource.indexOf("<UpdateBanner />")).toBeGreaterThan(rootSource.indexOf("<LandingPage v-else />"));
  });

  it("is not a second copy inside App.vue", () => {
    const app = readFileSync(new URL("../src/App.vue", import.meta.url), "utf8");
    expect(app).not.toContain("UpdateBanner");
  });
});
