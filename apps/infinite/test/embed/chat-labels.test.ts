/**
 * THE HUMAN TOOL LINES (`embed/src/chat/labels.ts`): no path ever shows a tool's own name.
 */
import { afterEach, describe, expect, it } from "vitest";
import { labelledTools, toolLine } from "../../embed/src/chat/labels.js";
import { EMBED_TOOL_ALLOWLIST } from "../../embed/src/tools/allowlist.js";
import { applyTranslations } from "../../src/i18n/i18n.js";

afterEach(() => applyTranslations({}, null));

describe("toolLine", () => {
  it("has a line of its own for every tool the embed may carry", () => {
    expect(labelledTools().sort()).toEqual([...EMBED_TOOL_ALLOWLIST].sort());
  });

  it("never says the name it was given, for the allow-list or for anything else", () => {
    const invented = ["brand_new_tool", "x", "__proto__", "constructor", "toString", "hasOwnProperty", ""];
    for (const name of [...EMBED_TOOL_ALLOWLIST, ...invented]) {
      const line = toolLine(name);
      expect(line.trim().length, name).toBeGreaterThan(0);
      // As a WORD: "Reading the documents…" for `read` is a sentence, `read` on its own would be the id.
      if (name) expect(line, name).not.toMatch(new RegExp(`\\b${name.replace(/[^a-z0-9]/gi, "\\$&")}\\b`, "i"));
      expect(line, name).not.toMatch(/[a-z]+_[a-z]+/);
    }
  });

  it("answers the owner's own examples", () => {
    expect(toolLine("find_available_slots")).toBe("Checking availability…");
    expect(toolLine("list_menu_items")).toBe("Looking at the price list…");
    expect(toolLine("create_todo")).toBe("Creating your booking…");
    expect(toolLine("send_to_owner")).toBe("Asking the team…");
  });

  it("reads a basket as an order", () => {
    expect(toolLine("create_todo", { pricing_items: [{ catalogItemId: "a", quantity: 1 }] })).toBe("Placing your order…");
    expect(toolLine("create_todo", { pricing_items: [] })).toBe("Creating your booking…");
  });

  it("falls back to one generic line for a tool nobody labelled", () => {
    expect(toolLine("a_tool_the_worker_published_tomorrow")).toBe("Working…");
    expect(toolLine("constructor")).toBe("Working…");
  });

  it("is translated when it is read, in the language then in force", () => {
    applyTranslations({ "Checking availability…": "Prüfe die Verfügbarkeit…", "Working…": "Arbeite…" }, "de");
    expect(toolLine("find_available_slots")).toBe("Prüfe die Verfügbarkeit…");
    expect(toolLine("mystery")).toBe("Arbeite…");
  });
});
