/**
 * TRANSCRIPT CARDS (`embed/src/chat/cards-model.ts`, `chat/cards.ts`): what a tool answered, as one card.
 *
 * The drawing runs against a small fake document — this suite is node (vitest.config.ts) — which is
 * enough to hold the two things a card may never do: turn a worker's words into markup, and carry a link
 * that is not `https:`.
 */
import { describe, expect, it } from "vitest";
import { MAX_ROWS, cardFor, cardText, parseOutput, paymentLink, priceText, whenText } from "../../embed/src/chat/cards-model.js";
import { renderCard, type CardDoc } from "../../embed/src/chat/cards.js";

class FakeEl {
  className = "";
  textContent: string | null = null;
  innerHTML = "";
  children: FakeEl[] = [];
  attrs: Record<string, string> = {};
  on: Record<string, () => void> = {};
  gone = false;
  constructor(readonly tagName: string) {}
  append(...nodes: FakeEl[]): void {
    this.children.push(...nodes);
  }
  addEventListener(k: string, f: () => void): void {
    this.on[k] = f;
  }
  remove(): void {
    this.gone = true;
  }
  setAttribute(k: string, v: string): void {
    this.attrs[k] = v;
  }
  /** Every descendant, depth first. */
  all(): FakeEl[] {
    return this.children.flatMap((c) => [c, ...c.all()]);
  }
  byClass(name: string): FakeEl[] {
    return this.all().filter((c) => c.className.split(" ").includes(name));
  }
}
const fakeDoc: CardDoc = { createElement: (tag: string) => new FakeEl(tag) as unknown as HTMLElement };
const draw = (card: NonNullable<ReturnType<typeof cardFor>>): FakeEl => renderCard(fakeDoc, card) as unknown as FakeEl;

const json = (v: unknown): string => JSON.stringify(v);

describe("parseOutput", () => {
  it("reads a worker's JSON body and nothing else", () => {
    expect(parseOutput(json({ items: [] }))).toEqual({ items: [] });
    expect(parseOutput("Scrolled to #buy.")).toBeNull();
    expect(parseOutput("{not json")).toBeNull();
    expect(parseOutput("[1,2]")).toBeNull();
  });
});

describe("money and time", () => {
  it("formats both stored price shapes", () => {
    expect(priceText({ amount: 1250, currency: "EUR" }, "EUR", "en-US")).toBe("€12.50");
    expect(priceText({ units: 12, nanos: 500_000_000, currencyCode: "USD" }, "EUR", "en-US")).toBe("$12.50");
    expect(priceText({ amount: 1500 }, "JPY", "en-US")).toBe("¥1,500");
    expect(priceText(null, "EUR")).toBe("");
  });

  it("reads a date or says nothing", () => {
    expect(whenText("2026-10-02T10:00:00Z", "en-US")).toMatch(/Oct/);
    expect(whenText("not a date")).toBe("");
    expect(whenText(undefined)).toBe("");
  });

  it("keeps a payment link only when it is https", () => {
    expect(paymentLink({ url: "https://pay.example/x", amountText: "€10.00", kind: "full" })).toEqual({
      href: "https://pay.example/x",
      label: "Pay €10.00",
      text: "The total is €10.00.",
    });
    expect(paymentLink({ url: "javascript:alert(1)", amountText: "€10.00" })).toBeNull();
    expect(paymentLink({ url: "http://pay.example/x", amountText: "€10.00" })).toBeNull();
  });
});

describe("cardFor", () => {
  it("draws the price list, four rows and a count of the rest", () => {
    const items = Array.from({ length: 6 }, (_, i) => ({ id: `i${i}`, name: `Item ${i}`, price: { amount: 100 * (i + 1), currency: "EUR" } }));
    const card = cardFor("list_menu_items", {}, json({ items, currency: "EUR" }), "en-US")!;
    expect(card.kind).toBe("items");
    expect(card.heading).toBe("Price list");
    expect(card.rows).toHaveLength(MAX_ROWS);
    expect(card.rows[0]).toEqual({ id: "i0", label: "Item 0", value: "€1.00" });
    expect(card.more).toBe(2);
  });

  it("uses the pricing note where there is no price, and draws no card for an empty list", () => {
    const card = cardFor("list_menu_items", {}, json({ items: [{ id: "a", name: "Consult", price: null, pricingNote: "On request" }] }))!;
    expect(card.rows[0]).toEqual({ id: "a", label: "Consult", value: "On request" });
    expect(cardFor("list_menu_items", {}, json({ items: [] }))).toBeNull();
  });

  it("reads each row's price from the item's pricing map first, and its legacy price only without one", () => {
    const eur = (amount: number) => ({ amount, currency: "eur" });
    const items = [
      // Stored with the map alone: the legacy pair says "custom" with no price.
      { id: "a", name: "Espresso", pricingType: "custom", price: null, pricing: { fixed: { amount: eur(350) } } },
      { id: "b", name: "Ramen", pricingType: "fixed", price: { amount: 1500, currency: "jpy" } },
      { id: "c", name: "Catering", pricingType: "from", price: eur(4000), pricing: { quote: true } },
      { id: "d", name: "Survey", pricingType: "custom", price: null, pricing: { quote: true }, pricingNote: "On request" },
    ];
    const card = cardFor("list_menu_items", {}, json({ items, currency: "eur" }), "en-US")!;
    expect(card.rows.map((r) => r.value)).toEqual(["€3.50", "¥1,500", "From €40.00", "On request"]);
  });

  it("draws the free times", () => {
    const card = cardFor("find_available_slots", {}, json({ slots: [{ start: "2026-10-02T10:00:00Z", end: "2026-10-02T10:30:00Z" }] }), "en-US")!;
    expect(card.heading).toBe("Available times");
    expect(card.rows).toHaveLength(1);
    expect(cardFor("find_available_slots", {}, json({ slots: [] }))).toBeNull();
  });

  it("draws a filed request with its payment link, and a basket as an order", () => {
    const body = { ok: true, todo: { id: "t1", title: "Haircut", dueAt: "2026-10-02T10:00:00Z" }, payment: { url: "https://pay.example/1", amountText: "€5.00", kind: "reservation_fee" } };
    const card = cardFor("create_todo", {}, json(body), "en-US")!;
    expect(card).toMatchObject({ kind: "request", heading: "Request sent", title: "Haircut" });
    expect(card.rows[0]!.label).toBe("When");
    expect(card.link).toEqual({ href: "https://pay.example/1", label: "Pay €5.00", text: "A reservation fee of €5.00 holds this." });
    expect(cardFor("create_todo", { pricing_items: [{ catalogItemId: "a" }] }, json(body))!.heading).toBe("Order sent");
  });

  it("draws the visitor's own requests and a form", () => {
    expect(cardFor("get_tasks", {}, json({ tasks: [{ id: "a", title: "Table for 2" }, { id: "b", title: "" }] }))!.rows).toEqual([{ label: "Table for 2" }]);
    const form = cardFor("get_task_template", {}, json({ template: { name: "Booking", sections: [{ fields: [{ label: "Name" }, { label: "Date" }] }] } }))!;
    expect(form).toMatchObject({ kind: "form", title: "Booking", rows: [{ label: "Name" }, { label: "Date" }] });
  });

  it("draws nothing for a tool it does not know, for prose, and for a refusal", () => {
    expect(cardFor("site_search", {}, "1. /pricing — Pricing")).toBeNull();
    expect(cardFor("create_todo", {}, "That form is not available.")).toBeNull();
    expect(cardFor("mystery_tool", {}, json({ items: [{ name: "x" }] }))).toBeNull();
  });
});

describe("renderCard", () => {
  it("writes every word as text, so a worker's words cannot become markup", () => {
    const card = cardFor("list_menu_items", {}, json({ items: [{ id: "a", name: "<img src=x onerror=alert(1)>", price: { amount: 100, currency: "EUR" } }] }))!;
    const node = draw(card);
    expect(node.all().every((n) => n.innerHTML === "")).toBe(true);
    expect(node.byClass("mini-tcard-label")[0]!.textContent).toBe("<img src=x onerror=alert(1)>");
    expect(node.attrs.role).toBe("group");
    expect(node.attrs["aria-label"]).toBe(cardText(card));
  });

  it("draws the link as an anchor the visitor presses, in a new tab, and only when it is https", () => {
    const card = cardFor("create_todo", {}, json({ todo: { title: "Haircut" }, payment: { url: "https://pay.example/1", amountText: "€5.00", kind: "full" } }))!;
    const a = draw(card).byClass("mini-tcard-link")[0]!;
    expect(a.tagName).toBe("a");
    expect(a.attrs).toMatchObject({ href: "https://pay.example/1", target: "_blank", rel: "noopener noreferrer" });
    const forged = { ...card, link: { href: "javascript:alert(1)", label: "Pay" } };
    expect(draw(forged).byClass("mini-tcard-link")).toHaveLength(0);
  });

  it("says how many rows were left out", () => {
    const items = Array.from({ length: 7 }, (_, i) => ({ id: `${i}`, name: `N${i}` }));
    const node = draw(cardFor("list_menu_items", {}, json({ items }))!);
    expect(node.byClass("mini-titem")).toHaveLength(MAX_ROWS);
    expect(node.byClass("mini-tcard-more")[0]!.textContent).toBe("+3 more");
  });

  it("draws an item as one button that opens its page, and as words where nothing can open it", () => {
    const items = [{ id: "a", name: "Brass pen", description: "Turned by hand", price: { amount: 3900, currency: "EUR" }, media: [{ type: "image", url: "https://pics.test/pen.jpg" }] }];
    const card = cardFor("list_menu_items", {}, json({ items }), "en-US", { question: "", answer: "The Brass pen is €39." })!;
    expect(card.heading).toBe("");
    const opened: Array<string | undefined> = [];
    const node = renderCard(fakeDoc, card, (id) => () => void opened.push(id)) as unknown as FakeEl;
    const hit = node.byClass("mini-titem-hit")[0]!;
    expect(hit.tagName).toBe("button");
    hit.on.click!();
    expect(opened).toEqual(["a"]);
    // A picture that does not load goes away.
    const img = node.all().find((n) => n.tagName === "img")!;
    expect(img.attrs.src).toBe("https://pics.test/pen.jpg");
    img.on.error!();
    expect(img.gone).toBe(true);
    expect(draw(card).byClass("mini-titem-hit")[0]!.tagName).toBe("div");
    expect((renderCard(fakeDoc, card, () => null) as unknown as FakeEl).byClass("mini-titem-hit")[0]!.tagName).toBe("div");
  });

  it("opens the whole list from what was left out, and never draws a picture that is not https", () => {
    const items = Array.from({ length: 6 }, (_, i) => ({ id: `${i}`, name: `N${i}`, media: [{ type: "image", url: "http://pics.test/a.jpg" }, { type: "video", url: "https://pics.test/a.mp4" }] }));
    const opened: Array<string | undefined> = [];
    const node = renderCard(fakeDoc, cardFor("list_menu_items", {}, json({ items }))!, (id) => () => void opened.push(id)) as unknown as FakeEl;
    node.byClass("mini-tcard-more")[0]!.on.click!();
    expect(opened).toEqual([undefined]);
    expect(node.byClass("mini-titem-pic")).toHaveLength(0);
  });
});
