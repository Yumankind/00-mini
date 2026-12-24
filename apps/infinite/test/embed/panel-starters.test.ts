/**
 * SUGGESTED QUESTIONS, AND THE LOCAL MODEL AS AN OPTION RATHER THAN A GATE (2026-09-25).
 *
 * · `intro.starters` — up to three questions the OWNER wrote, drawn as chips in the empty panel; the
 *   first question (chip or typed) removes them, and a resumed conversation never shows them.
 * · When a cloud brain arrives on its own (a linked workspace's), the "Load local AI" offer is not
 *   removed any more: it shrinks and stays, so the local model is an option and never the gate.
 */
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { validateSiteConfig } from "../../embed/src/site-config.js";

const panel = readFileSync(new URL("../../embed/src/panel/panel.ts", import.meta.url), "utf8");
const css = readFileSync(new URL("../../src/mini/mini-css.ts", import.meta.url), "utf8");

describe("intro.starters", () => {
  it("keeps up to three trimmed, distinct questions of at most 80 characters", () => {
    const { config, notes } = validateSiteConfig({
      intro: {
        name: "Shop",
        starters: ["  What's vegan?  ", "What's vegan?", 42, "", "x".repeat(81), "When are you open?", "Where?", "Fourth?"],
      },
    });
    expect(config.intro.starters).toEqual(["What's vegan?", "When are you open?", "Where?"]);
    expect(notes.join(" ")).toContain("intro.starters kept 3 of 8");
  });

  it("is absent — not an empty list — when a document has none, so old documents are unchanged", () => {
    expect(validateSiteConfig({ intro: { name: "Shop" } }).config.intro).toEqual({ name: "Shop", line: "" });
    expect(validateSiteConfig({ intro: { name: "Shop", starters: "nope" } }).notes.join(" ")).toContain("not a list");
  });
});

describe("the panel's chips", () => {
  it("draws them only in an empty, unparked panel, as the owner's own words", () => {
    expect(panel).toContain("let starterList = deps.config.intro.starters ?? [];");
    // Drawn by the intro (`drawIntro`), which a first open and "Clear memory" both call.
    expect(panel).toContain("if (starterList.length && !resuming?.transcript.length) drawStarters(starterList);");
    expect(panel).toContain('el("button", { type: "button", className: "mini-starter", textContent: question })');
  });

  it("asks exactly what the chip says, and the first question removes them all", () => {
    expect(panel).toContain('chip.addEventListener("click", () => void ask(question));');
    const ask = panel.slice(panel.indexOf("const ask = async (question: string"), panel.indexOf('say("me", question);'));
    expect(ask).toContain("starterBox?.remove();");
  });

  it("is styled in the widget's own sheet", () => {
    expect(css).toContain(".mini-starters {");
    expect(css).toContain(".mini-starter {");
  });
});

describe("the local model under a cloud brain", () => {
  it("keeps the offer, smaller, when a brain arrives on its own — and drops only its sentence", () => {
    const use = panel.slice(panel.indexOf("useBrain: (next, note) => {"), panel.indexOf("ownerPresence: (info) => {"));
    expect(use).toContain('offerBox.classList.add("is-alt");');
    expect(use).toContain("offerLine?.remove();");
    expect(use).not.toContain("offerBox?.remove();");
    expect(css).toContain(".mini-offer.is-alt {");
  });
});
