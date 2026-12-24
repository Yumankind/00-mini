/**
 * THE AI MODEL REGION IN 00 MINI.
 *
 * Pinned here: the pure rules (`lib/model-region.ts`: the shelf, the re-pick, absent = global); the
 * STORAGE on the real owned agent (`profile.json` `modelRegion`, the Mac's key, cleared for global);
 * the region riding a `.00agent` bundle out and back in; and that the website embed carries none of it.
 * The header itself and the named refusals are `packages/agent-models/test/model-region.test.ts`.
 */
import { readFileSync, readdirSync, statSync } from "node:fs";
import { join, resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { MemoryFs, importBundleInto } from "@00/agent-fs";
import { createOwnedAgent } from "../src/runtime/bootstrap.js";
import { modelsForRegion, planRegionChange, regionOf } from "../src/lib/model-region.js";

const ROWS = [
  { id: "a/eu-and-us", regions: ["eu", "us"] },
  { id: "a/global-only", regions: [] as string[] },
  { id: "a/unknown" },
];

describe("the rules", () => {
  it("offers the region's shelf: known-not-served goes, unknown stays marked", () => {
    expect(modelsForRegion(ROWS, "global").map((r) => r.row.id)).toEqual(["a/eu-and-us", "a/global-only", "a/unknown"]);
    const eu = modelsForRegion(ROWS, "eu");
    expect(eu.map((r) => [r.row.id, r.unknown])).toEqual([
      ["a/eu-and-us", false],
      ["a/unknown", true],
    ]);
  });

  it("never saves a pair the region cannot serve: that is a re-pick", () => {
    expect(planRegionChange({ current: "global", next: "eu", model: "a/global-only", catalog: ROWS })).toBe("repick");
    expect(planRegionChange({ current: "global", next: "eu", model: "a/eu-and-us", catalog: ROWS })).toBe("save");
    expect(planRegionChange({ current: "global", next: "eu", model: "a/unknown", catalog: ROWS })).toBe("save");
    expect(planRegionChange({ current: "eu", next: "global", model: "a/global-only", catalog: ROWS })).toBe("save");
    expect(planRegionChange({ current: "eu", next: "eu", model: "x", catalog: ROWS })).toBe("noop");
  });

  it("reads absent and anything unreadable as global", () => {
    expect(regionOf(null)).toBe("global");
    expect(regionOf({ modelRegion: "EU" })).toBe("global");
    expect(regionOf({ modelRegion: "us" })).toBe("us");
  });
});

describe("the setting on the real agent", () => {
  it("is stored in profile.json under the Mac's key, and global removes it", async () => {
    const agent = await createOwnedAgent({ onStep: () => undefined, askPermission: async () => ({ allowed: false }) });
    await agent.updateProfile({ modelRegion: "eu" });
    expect(JSON.parse(await agent.fs.readText("profile.json")).modelRegion).toBe("eu");
    expect(agent.profile.modelRegion).toBe("eu");
    await agent.updateProfile({ modelRegion: "global" });
    expect(JSON.parse(await agent.fs.readText("profile.json"))).not.toHaveProperty("modelRegion");
    expect(agent.profile.modelRegion).toBeUndefined();
  });

  it("travels in the .00agent bundle, so a move to the Mac keeps it", async () => {
    const agent = await createOwnedAgent({ onStep: () => undefined, askPermission: async () => ({ allowed: false }) });
    await agent.updateProfile({ modelRegion: "us" });
    const blob = await agent.exportBundleFile("seven-hills-and-one-quiet-river");
    const arrived = new MemoryFs();
    await importBundleInto(arrived, new Uint8Array(await blob.arrayBuffer()), { secret: "seven-hills-and-one-quiet-river" });
    expect(JSON.parse(await arrived.readText("profile.json")).modelRegion).toBe("us");
  });
});

describe("the website embed", () => {
  /** Every source file of the embed, as text. */
  function embedSources(): { file: string; text: string }[] {
    const root = resolve(__dirname, "../embed/src");
    const out: { file: string; text: string }[] = [];
    const walk = (dir: string) => {
      for (const name of readdirSync(dir)) {
        const path = join(dir, name);
        if (statSync(path).isDirectory()) walk(path);
        else if (path.endsWith(".ts")) out.push({ file: path, text: readFileSync(path, "utf8") });
      }
    };
    walk(root);
    return out;
  }

  it("has no region control, no region setting and sends no region header: its brain is the owner's", () => {
    for (const { file, text } of embedSources()) {
      expect(text, file).not.toMatch(/ModelRegionControl|modelRegion|model-region|X-Region|MODEL_REGION_HEADER/);
    }
  });
});

describe("choosing a region judges the model actually in use", () => {
  const state = readFileSync(resolve(__dirname, "../src/state/model-region.ts"), "utf8");

  it("plans against the brain's saved model when the modal has chosen nothing", () => {
    expect(state).toContain("const saved = settings.value.overblast?.model ?? null;");
    expect(state).toContain("model: inUse.id,");
    expect(state).not.toContain("model: activateChosen.value?.id ?? null,");
  });

  it("reads the catalogue before judging, and says a failed save instead of throwing it", () => {
    expect(state).toContain('if (next !== "global") await ensureCloudModels().catch(() => undefined);');
    expect(state).toContain('note.value = t("The region could not be saved. Try again.");');
  });

  it("with no catalogue row for the model the rule saves; with a row the region does not serve it waits", () => {
    const catalog = [{ id: "us-only", regions: ["us"] }];
    expect(planRegionChange({ current: "global", next: "eu", model: "us-only", catalog })).toBe("repick");
    expect(planRegionChange({ current: "global", next: "eu", model: null, catalog })).toBe("save");
  });
});
