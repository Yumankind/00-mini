/**
 * WHAT A VISITOR IS SHOWN BEFORE THEY SAY YES, AND WHAT A REFUSAL SAYS (2026-12-25): `overblast/about.ts`,
 * `overblast/wire.ts::requestSentence` and the request card, over the worker's own shapes.
 */
import { afterEach, describe, expect, it } from "vitest";
import { aboutCall, isId, plainValue } from "../../embed/src/overblast/about.js";
import { askWorkspaceCall, confirmCopy } from "../../embed/src/overblast/confirm.js";
import { buildWorkspaceTools } from "../../embed/src/overblast/tools.js";
import { requestSentence, WORKSPACE_QUIET, type WorkspaceDoor } from "../../embed/src/overblast/wire.js";
import { sentenceOf } from "../../embed/src/visitor/door.js";
import { cardFor } from "../../embed/src/chat/cards-model.js";
import { applyTranslations } from "../../src/i18n/i18n.js";
import { greetModules, loadModule, resetModuleCache, useModuleImporter } from "../../embed/src/modules.js";
import { tellLanguage } from "../../embed/src/module-language.js";

const eur = (amount: number) => ({ amount, currency: "eur" });
const MENU = {
  currency: "eur",
  items: [
    { id: "p1", name: "Cotton paper, A4", price: eur(1250), modifierGroups: [{ id: "g", options: [{ id: "l", name: "Large" }, { id: "s", name: "Small" }] }] },
    { id: "p2", name: "Black ink bottle", price: eur(1800) },
  ],
};
const PRICING = {
  exact: true,
  pricing: {
    currency: "eur",
    items: [
      { catalogItemId: "p1", catalogItemName: "Cotton paper, A4", quantity: 2, totalPrice: eur(2500), status: "calculated" },
      { catalogItemId: "p2", catalogItemName: "Black ink bottle", quantity: 1, totalPrice: eur(1800), status: "calculated" },
    ],
    taxAmount: eur(989),
    total: eur(5289),
    needsQuote: false,
  },
};
const FORM = {
  template: {
    id: "tpl",
    name: "Book a table",
    sections: [
      {
        fields: [
          { id: "when", label: "When?", type: "date" },
          { id: "people", label: "How many people?", type: "number" },
          { id: "table", label: "Which table", type: "asset", options: [{ value: "ast_9f21c07be4", label: "By the window" }] },
          { id: "dog", label: "Is a dog coming?", type: "toggle" },
        ],
      },
    ],
  },
};

type Answer = { status?: number; body: unknown };
function door(answers: Record<string, Answer | "never">): { door: WorkspaceDoor; asked: string[] } {
  const asked: string[] = [];
  const fetchImpl = (async (input: RequestInfo | URL) => {
    const path = String(input).split("/overblast")[1]!;
    asked.push(path);
    const a = answers[path];
    if (a === "never") return new Promise<Response>(() => {});
    return new Response(JSON.stringify(a ? a.body : { code: "none" }), { status: a ? (a.status ?? 200) : 404 });
  }) as typeof fetch;
  return { asked, door: { base: "https://registry.test/infinite", appId: "iaa_shop", fetchImpl, sign: async () => ({ "X-Infinite-Signature": "s" }) } as WorkspaceDoor };
}
const ORDER = { title: "Paper order for Ana", pricing_items: [{ catalogItemId: "p1", quantity: 2, selectedModifiers: [{ groupId: "g", optionIds: ["l"] }] }, { catalogItemId: "p2" }], email: "ana@example.com" };

afterEach(() => {
  applyTranslations({}, null);
  useModuleImporter(null);
  resetModuleCache();
});

describe("the question before an order is sent", () => {
  it("shows every item by name with its amount, the tax and the total the order will be filed with", async () => {
    const w = door({ "/tools/list_menu_items": { body: MENU }, "/visitor/pricing/estimate": { body: PRICING } });
    const said = (await aboutCall(w.door, "create_todo", ORDER))!;
    expect(said.split("\n")).toEqual(["Paper order for Ana", "2 × Cotton paper, A4 (Large): €25.00", "1 × Black ink bottle: €18.00", "Tax: €9.89", "Total: €52.89", "ana@example.com"]);
  });

  it("names the items when the price cannot be read, and never makes one up", async () => {
    const w = door({ "/tools/list_menu_items": { body: MENU } });
    const said = (await aboutCall(w.door, "create_todo", ORDER))!;
    expect(said).toContain("2 × Cotton paper, A4 (Large)\n1 × Black ink bottle");
    expect(said).not.toMatch(/€|Total/);
  });

  it("says a person confirms the price when a line waits for one", async () => {
    const w = door({ "/tools/list_menu_items": { body: MENU }, "/visitor/pricing/estimate": { body: { ...PRICING, exact: false } } });
    const said = (await aboutCall(w.door, "create_todo", ORDER))!;
    expect(said).toContain("The team will confirm the price.");
    expect(said).not.toContain("Total");
  });

  it("a door that never answers does not hold the question back", async () => {
    const w = door({ "/tools/list_menu_items": "never", "/visitor/pricing/estimate": "never" });
    expect(await aboutCall(w.door, "create_todo", ORDER, 20)).toBeNull();
  });
});

describe("the question before a form or a change is sent", () => {
  it("puts each answer under its question, options by name, a date as people read it, and no ids", async () => {
    const w = door({ "/tools/get_task_template": { body: FORM } });
    const said = (await aboutCall(w.door, "create_todo", { template_id: "tpl", title: "Table for four", template_data: { when: "2026-12-30", people: 4, table: "ast_9f21c07be4", dog: false } }))!;
    expect(said.split("\n")).toEqual(["Table for four", "When: Wed, Dec 30, 2026", "How many people: 4", "Which table: By the window", "Is a dog coming: No"]);
  });

  it("leaves out an id it has no name for, in the fallback too", async () => {
    const w = door({ "/tools/get_task_template": { body: FORM } });
    expect(await aboutCall(w.door, "create_todo", { template_id: "tpl", template_data: { table: "ast_0000000000" } })).toBe("Book a table");
    expect(confirmCopy("create_todo", { title: "Table", template_data: { a: "ast_9f21c07be4", b: "2026-12-30" } }, "en-US")!.detail).toBe("Table · Wed, Dec 30, 2026");
    expect(isId("Marta")).toBe(false);
    expect(plainValue("Friday at 10")).toBe("Friday at 10");
  });

  it("names the request a change is about", async () => {
    const w = door({ "/tools/get_task": { body: { task: { id: "t1", title: "Table for four" } } } });
    expect(await aboutCall(w.door, "edit_task", { task_id: "t1", description: "At nine instead" })).toBe("Table for four\nAt nine instead");
  });

  it("the tool carries it, the question uses it, and a failure falls back to the call's own words", async () => {
    const w = door({ "/tools/get_task": { body: { task: { id: "t1", title: "Table for four" } } } });
    const tool = buildWorkspaceTools([{ name: "edit_task", kind: "tasks", description: "d", parameters: {} }], { door: w.door, knowledge: false, tasks: true })[0]!;
    const seen: string[] = [];
    const confirm = async (q: string, d: string) => (seen.push(q, d), true);
    await askWorkspaceCall({ name: "edit_task", args: { task_id: "t1", title: "For five" } }, confirm, undefined, tool.about);
    await askWorkspaceCall({ name: "edit_task", args: { task_id: "t1", title: "For five" } }, confirm, undefined, async () => Promise.reject(new Error("gone")));
    expect(seen).toEqual(["Send this change to the team?", "Table for four\nFor five", "Send this change to the team?", "For five"]);
  });
});

describe("a refused request says what is wrong with the request", () => {
  const no = (code: string, error = "server words", status = 400, more = {}) => ({ status, body: { code, error, ...more } });
  it("the time, the hours, the form, the payment: never that the workspace cannot answer", () => {
    for (const code of ["AVAILABILITY_CONFLICT", "ASSET_CONFLICT", "OUT_OF_HOURS", "TIMING", "TEMPLATE_VALIDATION", "resource_unavailable", "already_paid", "payment_unavailable", "bad_email", "task_payment_locked"]) {
      expect(sentenceOf(no(code)), code).not.toBe(WORKSPACE_QUIET());
    }
    expect(sentenceOf(no("AVAILABILITY_CONFLICT", "Nothing is free at that time. Please choose another time."))).toBe("Nothing is free at that time. Please choose another time.");
    applyTranslations({ "That time is not free any more. Please choose another time.": "Essa hora já não está livre. Escolha outra." }, "pt");
    expect(sentenceOf(no("AVAILABILITY_CONFLICT", "Nothing is free at that time."))).toBe("Essa hora já não está livre. Escolha outra.");
  });

  it("an outage or an unknown code says nothing was sent, and never the server's own words", () => {
    for (const a of [{ status: 0, body: {} }, { status: 500, body: { error: "D1_ERROR" } }, no("region_unavailable", "AI processing in the EU region is not available"), no("credits_exhausted", "Out of credits", 402)]) {
      expect(requestSentence(a)).toBe("That did not go through, and nothing was sent. Please try again, or write it in the chat.");
    }
    // The caps still say what they are.
    expect(requestSentence(no("device_task_cap", "x", 429))).toContain("as many requests");
  });

  it("the agent reads the detail too, so it can say it in the visitor's language", async () => {
    applyTranslations({ "x": "y" }, "pt");
    const w = door({ "/tools/create_todo": { status: 400, body: { code: "OUT_OF_HOURS", error: "We are open 9 to 18." } } });
    const tool = buildWorkspaceTools([{ name: "create_todo", kind: "tasks", description: "d", parameters: {} }], { door: w.door, knowledge: false, tasks: true })[0]!;
    const r = await tool.run({ title: "x" }, {} as never);
    expect(r).toEqual({ isError: true, output: "That is outside the opening hours. Please choose another time. (We are open 9 to 18.)" });
  });
});

describe("the card after a request is filed, in the worker's shape", () => {
  const filed = (todo: Record<string, unknown>, more = {}) => JSON.stringify({ ok: true, todo: { id: "t9", title: "Paper order for Ana", status: "open", dateTime: null, taskPricing: null, ...todo }, reference: "R-7C11-RTDE", ...more });
  it("an order: its lines, tax, total and reference, with the tick", () => {
    const card = cardFor("create_todo", { pricing_items: [{}] }, filed({ taskPricing: PRICING.pricing }), "en-US")!;
    expect(card).toMatchObject({ heading: "Order sent", done: true });
    expect(card.rows).toEqual([
      { label: "2 × Cotton paper, A4", value: "€25.00" },
      { label: "1 × Black ink bottle", value: "€18.00" },
      { label: "Tax", value: "€9.89" },
      { label: "Total", value: "€52.89" },
      { label: "Reference", value: "R-7C11-RTDE" },
    ]);
  });
  it("a booking the calendar holds says Booked, with its time", () => {
    const card = cardFor("create_todo", {}, filed({ title: "Table for four", dateTime: "2026-12-30T20:00:00.000Z" }, { booked: true }), "en-US")!;
    expect(card.heading).toBe("Booked");
    expect(card.rows[0]!.label).toBe("When");
    expect(card.rows[0]!.value).toContain("Dec 30");
  });
  it("an unfinished one says so and wears no tick", () => {
    const card = cardFor("create_todo", {}, filed({ status: "draft" }))!;
    expect(card.heading).toBe("Kept as a draft, not finished yet");
    expect(card.done).toBeUndefined();
  });
  it("the list says each request's state, on the clock of the request", () => {
    const card = cardFor("get_tasks", {}, JSON.stringify({ tasks: [{ id: "a", title: "Delivery", status: "in_progress", dueAt: "2026-12-28T15:00:00.000Z", timeZone: "Asia/Tokyo" }] }), "en-US")!;
    expect(card.rows[0]!.value).toMatch(/^In progress · .*Dec 29/);
  });
});

describe("a part of the chat is told the language when it lands and when it changes", () => {
  it("calls speak once per change, and only on a module that has it", async () => {
    const heard: (string | null)[] = [];
    useModuleImporter(async (url) => (url.endsWith("a.js") ? { speak: (_: unknown, code: string | null) => heard.push(code) } : {}));
    greetModules(tellLanguage);
    applyTranslations({}, "pt");
    await loadModule("https://x.test", "/m/a.js");
    await loadModule("https://x.test", "/m/a.js");
    await loadModule("https://x.test", "/m/b.js");
    applyTranslations({}, "ar");
    expect(heard).toEqual(["pt", "ar"]);
    greetModules(null);
  });
});

describe("asking the team to change or cancel a request", () => {
  it("says what is asked: the new time, the new address, or that it is a cancellation", async () => {
    let seen: string[] = [];
    const confirm = async (q: string, d: string) => ((seen = [q, d]), true);
    await askWorkspaceCall({ name: "request_task_edit", args: { task_id: "t1", action: "edit", description: "Later please", date_time: "2026-12-30", location_address: "12 Mill Lane" } }, confirm, "en-GB");
    expect(seen[0]).toBe("Send this change to the team?");
    expect(seen[1]).toContain("New time: Wed, 30 Dec 2026");
    expect(seen[1]).toContain("New address: 12 Mill Lane");
    await askWorkspaceCall({ name: "request_task_edit", args: { task_id: "t1", action: "cancel", description: "We cannot come" } }, confirm, "en-GB");
    expect(seen).toEqual(["Ask the team to cancel this?", "We cannot come"]);
  });
  it("the card after it says asked, never updated", () => {
    const answer = (action: string) => JSON.stringify({ ok: true, action, applied: false, review: true, notified: true, message: "x" });
    expect(cardFor("request_task_edit", {}, answer("cancel"))!.heading).toBe("Asked the team to cancel");
    expect(cardFor("request_task_edit", {}, answer("edit"))!.heading).toBe("Change sent to the team");
  });
});
