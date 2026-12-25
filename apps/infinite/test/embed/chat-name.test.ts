/** What the chat is called, and how wide its faces smile. */
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { EXPRESSION_CLIPS } from "../../src/avatars/pixel-emotions.js";

const panel = readFileSync(new URL("../../embed/src/panel/panel.ts", import.meta.url), "utf8");

describe("the chat's name", () => {
  it("is the owner's, the business's, the website's or Chat, never ours", () => {
    expect(panel).not.toContain("MINI_NAME");
    expect(panel).toContain('return businessName || site?.slice(0, 64) || t("Chat");');
    expect(panel).toContain("!/^00( mini)?$/i.test(own)");
  });
});

describe("the happy faces", () => {
  it("never smile wider than the eyes", () => {
    for (const mood of ["neutre", "excite", "heureux", "hilare"] as const) {
      for (const frame of EXPRESSION_CLIPS[mood].frames) {
        for (const row of frame.rows.slice(4)) expect(row, mood).toMatch(/^\..{6}\.$/);
      }
    }
  });
});
