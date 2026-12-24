/**
 * THE TWO VALIDATORS AGREE: the embed's reader and the worker's write door
 * are fed the SAME documents,
 * `fixtures/site-config-shared.json`, byte-identical in both repos. Accept: no note names the field, the
 * output carries `stored` and none of `absent`. Refuse: the default is kept and a note names the field
 * (the embed never throws on a stranger's page; the worker answers 400 by the same name).
 */
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { BRAIN_MODES, MINI_LAUNCHERS, MINI_POSITIONS, LIMITS, TOOL_KEYS, validateSiteConfig } from "../../embed/src/site-config.js";
import {
  AVATAR_BLOUB_COLOR_IDS,
  AVATAR_BLOUB_SHAPES,
  AVATAR_EXPRESSIONS,
  IMAGE_MAX_BYTES,
  IMAGE_MIME_TYPES,
  PIXEL_FACE_NAMES,
} from "../../src/avatars/choice.js";
import { LOOKS_COLOR_IDS, triggerMoods } from "../../embed/src/panel/wizard-model.js";
import { HEADER_IDENTITIES } from "../../embed/src/header-identity.js";

const RAW = readFileSync(new URL("./fixtures/site-config-shared.json", import.meta.url), "utf8");
const FIXTURES = JSON.parse(RAW) as {
  vocabulary: Record<string, unknown>;
  cases: Array<{ name: string; accept: boolean; field: string; doc: Record<string, unknown>; stored?: Record<string, unknown>; absent?: string[] }>;
};

const at = (obj: unknown, path: string): unknown =>
  path.split(".").reduce<unknown>((v, k) => (v && typeof v === "object" ? (v as Record<string, unknown>)[k] : undefined), obj);

describe("the shared fixtures", () => {
  it("is byte-identical to server's copy when that checkout is beside this one", () => {
    let sibling: string | null = null;
    try {
      sibling = readFileSync(new URL("../../../../../server/worker/src/infinite/fixtures/site-config-shared.json", import.meta.url), "utf8");
    } catch {
      return; // not here (CI, or a sibling on a branch without the file): the cases below still bind.
    }
    expect(sibling).toBe(RAW);
  });

  it("names this build's vocabulary word for word", () => {
    const v = FIXTURES.vocabulary;
    expect(v.positions).toEqual([...MINI_POSITIONS]);
    expect(v.launchers).toEqual([...MINI_LAUNCHERS]);
    expect(v.launcherLabelMax).toBe(LIMITS.launcherLabel);
    expect(v.pixelFaces).toEqual([...PIXEL_FACE_NAMES]);
    expect(v.bloubShapes).toEqual([...AVATAR_BLOUB_SHAPES]);
    expect(v.bloubColorIds).toEqual([...AVATAR_BLOUB_COLOR_IDS]);
    // The eighteen swatches the Looks screen offers: the engine's twelve, then the app's six accents.
    expect([...(v.bloubColorIds as string[]), ...(v.accentColors as string[])]).toEqual([...LOOKS_COLOR_IDS]);
    expect(v.expressions).toEqual([...AVATAR_EXPRESSIONS]);
    expect(v.imageMaxChars).toBe(IMAGE_MAX_BYTES);
    expect(v.imageTypes).toEqual([...IMAGE_MIME_TYPES]);
    expect(v.tools).toEqual([...TOOL_KEYS]);
    expect(v.brainModes).toEqual([...BRAIN_MODES]);
    expect(v.headerIdentities).toEqual([...HEADER_IDENTITIES]);
    // The moods a rule may wear (the console offers these, from this list).
    expect(v.triggerMoods).toEqual(triggerMoods().map(({ id, motion, expression }) => ({ id, ...(motion ? { motion } : {}), ...(expression ? { expression } : {}) })));
  });

  for (const c of FIXTURES.cases) {
    it(`${c.accept ? "accepts" : "refuses"} ${c.name}`, () => {
      const { config, notes } = validateSiteConfig(c.doc);
      const naming = notes.filter((n) => n.includes(c.field));
      if (!c.accept) {
        expect(naming.length).toBeGreaterThan(0);
        return;
      }
      expect(naming).toEqual([]);
      if (c.stored) expect(config).toMatchObject(c.stored);
      for (const path of c.absent ?? []) expect(at(config, path)).toBeUndefined();
    });
  }
});
