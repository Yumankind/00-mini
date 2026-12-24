/**
 * The embed's composer had no Stop (QA pass, 2026-09-11): `brain.abort()` existed and nothing
 * called it, and polled every 250 ms through a whole run the button never changed —
 * `mini-send / title="Ask" / disabled=false` throughout. The floating widget on the landing page
 * has had `.mini-stop` all along, and DESIGN.md lists Stop for both surfaces.
 *
 * The words and the shape are here; the mechanism (`Brain.abort`) is pinned in `brain.test.ts` and
 * the wiring between them is `panel/panel.ts`, which needs a DOM and does not get one in node.
 */

import { describe, expect, it } from "vitest";
import { composerButton, stoppedText, stoppedWord } from "../../embed/src/panel/composer.js";
import { MINI_CSS } from "../../src/mini/mini-css.js";

describe("the one button beside the box", () => {
  it("asks while the box is the visitor's, and stops while a brain answers", () => {
    expect(composerButton(false)).toEqual({ label: "↑", title: "Ask", kind: "send" });
    expect(composerButton(true)).toEqual({ label: "■", title: "Stop", kind: "stop" });
    // Search mode (no brain): a magnifier that says what pressing it does; Stop still wins while busy.
    expect(composerButton(false, true)).toMatchObject({ title: "Search this site", kind: "search" });
    expect(composerButton(false, true).label).toContain("<svg");
    expect(composerButton(true, true).kind).toBe("stop");
  });

  it("wears the class the shared stylesheet already styles, on both surfaces", () => {
    expect(MINI_CSS).toContain(".mini-send");
    expect(MINI_CSS).toContain(".mini-stop");
  });
});

describe("what a stopped answer reads", () => {
  it("keeps the half that arrived and ends on the word", () => {
    const said = stoppedText("Refunds take five working");
    expect(said.startsWith("Refunds take five working")).toBe(true);
    expect(said.endsWith(stoppedWord())).toBe(true);
  });

  it("is the word alone when nothing had arrived yet", () => {
    // "…" is the panel's waiting bubble, not something a model produced.
    expect(stoppedText("…")).toBe(stoppedWord());
    expect(stoppedText("")).toBe(stoppedWord());
    expect(stoppedText("   \n")).toBe(stoppedWord());
  });

  it("says it in the product's voice: one lower-case word, no exclamation", () => {
    expect(stoppedWord()).toBe("stopped");
    expect(stoppedText("half an answer")).not.toContain("!");
  });
});
