/**
 * ONE NAVIGATION RULE FOR EVERY SCREEN OF THE WEBSITE CHAT, AND THE ABOUT SHEET.
 *
 * The rule is `visitor/nav-model.ts`, tested here as values; the DOM that draws it (`ui.ts::openSheet`) and
 * the screens built on it are pinned by source, as the rest of the visitor module is. Checked by hand in a
 * browser at desktop and phone width the day it was built: the chain details → Find my requests → About →
 * chat, Escape, × from a nested screen, a draft kept on Back and dropped on ×.
 */
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { draftKey, escapeAction, navStep } from "../../embed/src/visitor/nav-model.js";

const read = (p: string) => readFileSync(new URL(`../../embed/src/${p}`, import.meta.url), "utf8");
const ui = read("visitor/ui.ts");
const panel = read("panel/panel.ts");
const sheet = ui.slice(ui.indexOf("function openSheet("), ui.indexOf("export function mountVisitor("));

describe("the rule", () => {
  // × dropped the draft until 2026-12-25: a visitor who closed the chat to look at the page lost a half-filled form.
  it("Back goes up exactly one level and keeps what was typed", () => {
    expect(navStep("back", true)).toEqual({ to: "parent", draft: "keep" });
    expect(navStep("back", false)).toEqual({ to: "chat", draft: "keep" });
  });
  it("× always closes the whole chat and asks nothing", () => {
    expect(navStep("dismiss", true)).toEqual({ to: "closed", draft: "keep" });
    expect(navStep("dismiss", false)).toEqual({ to: "closed", draft: "keep" });
  });
  it("a finished screen returns to the chat, not its parent, and forgets its draft", () => {
    expect(navStep("done", true)).toEqual({ to: "chat", draft: "drop" });
  });
  it("Escape is Back on a screen, and closes the chat only from the chat", () => {
    expect(escapeAction(true)).toBe("back");
    expect(escapeAction(false)).toBe("close-chat");
  });
  it("a field keeps its place in a draft by label, kind, name and which of its like it is", () => {
    expect(draftKey(" Title ", "INPUT", "text", "", 0)).toBe("Title|input|text||0");
    expect(draftKey("Title", "input", "text", "", 1)).not.toBe(draftKey("Title", "input", "text", "", 0));
  });
});

describe("the screens (source pins)", () => {
  it("every screen has Back top left, its own name, and × top right that closes the chat", () => {
    expect(sheet).toContain('el("div", { className: "mv-sheet-head" }, [back, heading, x])');
    expect(sheet).toContain('back.addEventListener("click", () => end("back"));');
    expect(sheet).toContain('x.addEventListener("click", () => end("dismiss"));');
    expect(sheet).toContain("surface.closePanel();");
    expect(panel).toContain("closePanel: () => setOpen(false),");
  });
  it("slides in over its parent, and Back draws the parent underneath before sliding off it", () => {
    expect(sheet).toContain('slide(page, "enter", () => previous.page.remove());');
    expect(sheet).toContain("container.insertBefore(page, state.leaving);");
    expect(ui).toMatch(/@keyframes mv-in \{ from \{ transform: translateX\(100%\); \} \}/);
    expect(ui).toContain('[dir="rtl"] .mv-page[data-enter] { animation-name: mv-in-rtl; }');
    expect(ui).toContain('return globalThis.matchMedia?.("(prefers-reduced-motion: reduce)").matches === true;');
  });
  it("a screen a newer one replaced goes quiet: its later calls navigate nowhere", () => {
    expect(sheet).toContain("if (me.replaced) return;");
    expect(sheet).toContain("if (previous) previous.replaced = true;");
  });
  it("Back and × keep the draft (fields that arrive later included), done drops it", () => {
    expect(sheet).toContain('if (step.draft === "keep") drafts.set(opts.draft, snapshotDraft(body));');
    expect(sheet).toContain("watcher = new MutationObserver(() => restoreDraft(body, kept, restored));");
    expect(ui).toContain('{ back: openForms, draft: "simple" }');
    expect(ui).toContain("{ back: openForms, draft: `form:${templateId}` }");
  });
  it("the parents: an item back to the menu, a form back to the list, the basket back to the menu it came from", () => {
    expect(ui).toContain("openSheet(surface, item.name, fromChat ? {} : { back: openMenu })");
    expect(ui).toContain('basketBtn.addEventListener("click", () => openBasket(openMenu));');
  });
  it("thumb-sized Back and × on a phone, like the chat's own ✕", () => {
    expect(ui).toContain("@media (max-width: 480px) { .mv-sheet-head .mini-icon { width: 44px; height: 44px; font-size: 18px; } .mv-back { min-height: 44px; font-size: 15px; } }");
  });
});

describe("the About sheet (source pins)", () => {
  const about = ui.slice(ui.indexOf("  const openCard = (): void => {"), ui.indexOf("  /** Find my requests: this browser's"));
  it("is one sheet: the card, the contact rows, Your requests with a count, Privacy, and the credit", () => {
    expect(about).toContain('openSheet(surface, t("About"))');
    expect(about).toContain('contacts.push(row("world"');
    expect(about).toContain('contacts.push(row("mail", business.email');
    expect(about).toContain('contacts.push(row("phone", business.phone');
    expect(about).toContain('contacts.push(row("map-pin", addressText, { href: mapsLink(addressText) }))');
    expect(about).toContain('group(t("Your requests"), [findRow])');
    expect(about).toContain('group(t("Privacy"), [clearRow, forgetRow])');
    expect(about).toContain('footerCredit(o.productHost, "workspace")');
  });
  it("Forget me asks once more, then the worker is told before this browser drops its key", () => {
    expect(about).toContain('forgetRow.setAttribute("data-confirm", "");');
    expect(panel).toContain("await deps.forgetMe?.().catch(() => false);\n    await clearAll(said);");
    const client = read("registry/client.ts");
    expect(client).toContain('signedCall("POST", `/apps/${encodeURIComponent(known.appId)}/overblast/visitor/forget-me`, "")');
    expect(client).toContain("await opts.store.del(deviceKeyKey(opts.origin, opts.ref));");
    // …and marks the page `forgotten`, so the feedback page API lends no device after it (2026-10-15).
    expect(client).toContain("await state.write({ deviceId: null, forgotten: true });");
  });
  it("the empty state of a group of rows has the rows' own inner padding", () => {
    expect(ui).toContain(".mv-group-rows > .mv-note { margin: 0; padding: 12px; }");
  });
  it("Find my requests is only what this browser sees, and each opens its details one level down", () => {
    expect(ui).toContain("const active = stripRows(stripTasks, locale).filter((r) => !r.done);");
    expect(ui).toContain("onClick: () => openRequest(r.id, () => openRequests(parent))");
    expect(ui).toContain("const sheet = openSheet(surface, r?.title ?? t(\"Your request\"), { back: parent });");
  });
});
