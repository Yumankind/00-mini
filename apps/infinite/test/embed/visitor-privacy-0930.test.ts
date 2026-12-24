/**
 * The website chat's parity with the chat links on what a shared device shows:
 *
 *   · the address this browser used before is shown MASKED (`b•••@example.com`, the worker's
 *     `visitor-on-file.ts::maskEmail` exactly) and never typed back into a field;
 *   · "Clear memory" also forgets who the visitor said they were: the name and email and the basket this
 *     app keeps in `localStorage` (before, a shared phone handed the next person the last one's);
 *   · the brand's lockup: `name` draws no logo in the header, anything else keeps it.
 */

import fs from "node:fs";
import { describe, expect, it } from "vitest";
import { clearSiteMemory, visitorKeys } from "../../embed/src/clear.js";
import { maskEmail } from "../../embed/src/visitor/recover-model.js";

describe("maskEmail: the worker's mask, character for character", () => {
  it.each([
    ["sam@example.com", "s•••@example.com"],
    ["a@b.co", "a•••@b.co"],
    ["first.last+tag@mail.example.org", "f•••@mail.example.org"],
  ])("%s → %s", (raw, want) => expect(maskEmail(raw)).toBe(want));
  it("answers null for anything that is not an address", () => {
    for (const bad of [null, 42, "", "@example.com", "sam@", "no-at-sign"]) expect(maskEmail(bad)).toBeNull();
  });
});

describe("the email row and Find my requests never show or prefill the whole address", () => {
  const src = fs.readFileSync(new URL("../../embed/src/visitor/recover.ts", import.meta.url), "utf8");
  it("the on-file line is masked, and Change opens an empty field", () => {
    expect(src).toContain('el("b", { textContent: maskEmail(known) ?? "" })');
    expect(src).not.toContain('input.value = known ?? ""');
  });
  it("Find my requests offers the known address masked, as a button, never as the field's value", () => {
    expect(src).not.toMatch(/value: cleanEmail\(opts\.known\)/);
    expect(src).toContain('t("Use {path}", { path: maskEmail(known) ?? "" })');
    expect(src).toContain("use.addEventListener(\"click\", () => void go(known));");
  });
});

describe("Clear memory forgets who the visitor said they were", () => {
  const index = { size: () => 0, clearAll: async () => {} };
  const storage = (seed: Record<string, string>) => {
    const map = new Map(Object.entries(seed));
    return { getItem: (k: string) => map.get(k) ?? null, removeItem: (k: string) => void map.delete(k), map };
  };

  it("removes this app's name, email and basket, and leaves the closing sentence true", async () => {
    const local = storage({
      "infinite-agent:who:app_1": '{"name":"Ana","email":"ana@example.com"}',
      "infinite-agent:email:app_1": "ana@example.com",
      "infinite-agent:cart:app_1": '{"lines":[]}',
      "infinite-agent:who:app_2": '{"name":"Other site"}',
      "infinite-agent:voice-unsupported:app_1": "1",
    });
    const cleared = await clearSiteMemory({ index, ref: "r", visitor: { appId: "app_1", local } });
    for (const k of visitorKeys("app_1")) expect(local.map.has(k)).toBe(false);
    expect(local.map.has("infinite-agent:who:app_2")).toBe(true); // another app's visitor is not this one's
    expect(local.map.has("infinite-agent:voice-unsupported:app_1")).toBe(true); // a browser fact, not a person
    expect(Array.isArray(cleared)).toBe(true);
  });

  it("survives a browser that refuses storage", async () => {
    const refusing = { removeItem: () => { throw new Error("denied"); } };
    await expect(clearSiteMemory({ index, ref: "r", visitor: { appId: "app_1", local: refusing } })).resolves.toBeDefined();
  });

  it("the loader hands the clear this app's id and localStorage", () => {
    const loader = fs.readFileSync(new URL("../../embed/src/loader.ts", import.meta.url), "utf8");
    expect(loader).toContain('visitor: { appId: registry.state().appId, local: typeof localStorage === "undefined" ? null : localStorage },');
  });

  it("the keys are the ones the visitor module writes", () => {
    const ui = fs.readFileSync(new URL("../../embed/src/visitor/ui.ts", import.meta.url), "utf8");
    for (const k of ["who", "email", "cart"]) expect(ui).toContain(`\`infinite-agent:${k}:\${appKey}\``);
    expect(ui).toContain("const appKey = o.door.appId;");
  });
});

