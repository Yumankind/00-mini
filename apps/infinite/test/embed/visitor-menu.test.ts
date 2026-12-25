/**
 * THE VISUAL MENU AND THE RECEIPT (gaps 5 and 6 of the embed-parity round, 2026-09-25).
 *
 *   · `visitor/menu.ts`: the chat links' `chat-menu.js` pure half, rule for rule — a slide per item with
 *     pictures (a gallery over `media[]`, https only, at most twelve), image-less runs grouped into list
 *     slides sized to fit, sections in catalogue order as chips, the keys, the gallery's dot;
 *   · `visitor/receipt.ts`: the chat links' receipt — lines, the estimate ("From" when a line has no exact
 *     price), and Pay only for an https link the create answer carried;
 *   · source pins for the DOM halves: the chip bar follows the scroll, images lazy, the basket bar outside
 *     the scroller, checkout unchanged (the worker files the order), the receipt read before the basket
 *     is emptied.
 */
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { galleryIndex, listSize, menuSlides, photosOf, plainQuantity, sectionOfSlide, stepKey } from "../../embed/src/visitor/menu.js";
import { receiptOf, receiptText } from "../../embed/src/visitor/receipt.js";
import { readEstimate, type MenuItem } from "../../embed/src/visitor/model.js";

const read = (p: string) => readFileSync(new URL(`../../embed/src/${p}`, import.meta.url), "utf8");

const pic = (n: number) => ({ url: `https://img.test/${n}.jpg`, type: "image" });
const item = (id: string, section: string, extra: Partial<MenuItem> = {}): MenuItem => ({
  id,
  name: id.toUpperCase(),
  section,
  pricingType: "fixed",
  price: { amount: 450, currency: "EUR" },
  ...extra,
});

describe("the slides", () => {
  const items: MenuItem[] = [
    item("a", "Coffee", { media: [pic(1)] }),
    item("b", "Coffee"),
    item("c", "Coffee"),
    item("d", "Coffee"),
    item("e", "Coffee", { media: [pic(2), pic(3), { url: "http://plain.test/x.jpg", type: "image" }, { url: "https://img.test/v.mp4", type: "video" }] }),
    item("f", "Cakes"),
    item("g", "Cakes"),
    item("h", ""),
  ];

  it("gives a picture its own slide and groups the image-less run in list slides of perList", () => {
    const m = menuSlides(items, 2, "Menu");
    expect(m.sections).toEqual([
      { name: "Coffee", first: 0 },
      { name: "Cakes", first: 4 },
      { name: "Menu", first: 5 },
    ]);
    // A picture ends a run: b, c, d share list slides BEFORE e, and never after it.
    expect(m.slides.map((s) => (s.kind === "item" ? `item:${s.item.id}` : `list:${s.items.map((i) => i.id).join("")}#${s.part}`))).toEqual([
      "item:a",
      "list:bc#1",
      "list:d#2",
      "item:e",
      "list:fg#1",
      "list:h#1",
    ]);
  });

  it("keeps a gallery's pictures https, images and clips, at most twelve", () => {
    expect(photosOf(items[4]!)).toEqual([pic(2), pic(3), { url: "https://img.test/v.mp4", type: "video" }]);
    expect(photosOf(item("x", "", { media: Array.from({ length: 20 }, (_, i) => pic(i)) }))).toHaveLength(12);
    expect(photosOf(item("y", "", { media: [{ url: "javascript:alert(1)", type: "image" }] }))).toEqual([]);
  });

  it("fits a list slide to the height, between three and ten rows", () => {
    expect(listSize(640 - 44)).toBe(8);
    expect(listSize(100)).toBe(3);
    expect(listSize(5000)).toBe(10);
    expect(listSize(Number.NaN)).toBe(3);
  });

  it("knows each slide's section, the keys that move, and the gallery's dot", () => {
    const m = menuSlides(items, 2);
    expect(sectionOfSlide(m.slides, 0)).toBe(0);
    expect(sectionOfSlide(m.slides, 4)).toBe(1);
    expect(sectionOfSlide(m.slides, 99)).toBe(2);
    expect(sectionOfSlide([], 0)).toBe(-1);
    expect(stepKey("ArrowDown", 0, 5)).toBe(1);
    expect(stepKey("PageUp", 0, 5)).toBe(0);
    expect(stepKey("End", 1, 5)).toBe(4);
    expect(stepKey("Home", 3, 5)).toBe(0);
    expect(stepKey("a", 1, 5)).toBeNull();
    expect(stepKey("ArrowDown", 0, 0)).toBeNull();
    expect(galleryIndex(0, 300, 3)).toBe(0);
    expect(galleryIndex(310, 300, 3)).toBe(1);
    expect(galleryIndex(-600, 300, 3)).toBe(2); // right to left
    expect(galleryIndex(5000, 300, 3)).toBe(2);
  });

  it("counts the stepper from the plain line only (an optioned line is Choose)", () => {
    const cart = [
      { catalogItemId: "a", quantity: 2, options: [] },
      { catalogItemId: "a", quantity: 1, options: [{ groupId: "g", optionIds: ["x"] }] },
    ];
    expect(plainQuantity(cart, "a")).toBe(2);
    expect(plainQuantity(cart, "b")).toBe(0);
  });
});

describe("the receipt", () => {
  const menu: MenuItem[] = [
    item("latte", "Coffee", {
      name: "Latte",
      modifierGroups: [{ id: "milk", name: "Milk", minSelect: 0, maxSelect: 1, options: [{ id: "oat", name: "Oat", extraPrice: { amount: 50, currency: "EUR" } }] }],
    }),
    item("cake", "Cakes", { name: "Cake", price: { amount: 300, currency: "EUR" } }),
    item("cater", "Other", { name: "Catering", pricingType: "quote", price: null, pricingNote: "on request" }),
  ];

  it("draws the lines and the estimate, and Pay for the upfront issuer's https link", () => {
    const r = receiptOf({
      items: menu,
      cart: [
        { catalogItemId: "latte", quantity: 2, options: [{ groupId: "milk", optionIds: ["oat"] }] },
        { catalogItemId: "cake", quantity: 1, options: [] },
      ],
      currency: "EUR",
      locale: "en-GB",
      businessName: " Limão Café ",
      payment: { url: "https://pay.test/abc", amountText: "€13.00", kind: "full" },
    });
    expect(r.title).toBe("Order sent to Limão Café");
    expect(r.lines).toEqual([
      { label: "2× Latte (Oat)", amount: "€10.00" },
      { label: "1× Cake", amount: "€3.00" },
    ]);
    // No estimate from the worker: the local sum, and it says it is an estimate. This menu says nothing
    // about tax, so it claims neither "before tax" nor "tax included".
    expect(r.total).toEqual({ label: "Estimated", amount: "€13.00" });
    expect(r.tax).toBeNull();
    expect(r.pay).toEqual({ text: "The total is €13.00.", url: "https://pay.test/abc", label: "Pay €13.00" });
    expect(receiptText(r)).toContain("Pay €13.00: https://pay.test/abc");
  });

  it("says From when a line has no exact price, and draws no Pay without an https link", () => {
    const r = receiptOf({
      items: menu,
      cart: [
        { catalogItemId: "cake", quantity: 2, options: [] },
        { catalogItemId: "cater", quantity: 1, options: [] },
      ],
      currency: "EUR",
      locale: "en-GB",
      payment: { url: "http://pay.test/plain", amountText: "€6.00", kind: "full" },
    });
    expect(r.title).toBe("Order sent");
    expect(r.lines[1]).toEqual({ label: "1× Catering", amount: "on request" });
    expect(r.total.label).toBe("From");
    expect(r.pay).toBeNull();
  });

  it("prints the worker's lines, tax and total: the €25.00 basket bills €30.75 and the card says so", () => {
    const pasta: MenuItem[] = [item("pasta", "Mains", { name: "Pasta fresca", price: { amount: 1250, currency: "EUR" } })];
    const cart = [{ catalogItemId: "pasta", quantity: 2, options: [] }];
    const estimate = readEstimate(
      {
        pricing: {
          items: [{ catalogItemId: "pasta", catalogItemName: "Pasta fresca", quantity: 2, totalPrice: { amount: 2500, currency: "eur" }, status: "calculated" }],
          subtotal: { amount: 2500, currency: "eur" },
          taxAmount: { amount: 575, currency: "eur" },
          total: { amount: 3075, currency: "eur" },
          currency: "eur",
        },
        exact: true,
      },
      cart,
      "EUR",
    );
    const r = receiptOf({ items: pasta, cart, currency: "EUR", locale: "en-GB", estimate });
    expect(r.lines).toEqual([{ label: "2× Pasta fresca", amount: "€25.00" }]);
    expect(r.tax).toEqual({ label: "Tax", amount: "€5.75" });
    expect(r.total).toEqual({ label: "Total", amount: "€30.75" });
    expect(receiptText(r)).toContain("Tax: €5.75\nTotal: €30.75");
  });

  it("says Estimate while a line waits for a quote, and prints that line's note", () => {
    const cart = [
      { catalogItemId: "cake", quantity: 1, options: [] },
      { catalogItemId: "cater", quantity: 1, options: [] },
    ];
    const estimate = readEstimate(
      {
        pricing: {
          items: [
            { catalogItemId: "cake", totalPrice: { amount: 300, currency: "eur" }, status: "calculated" },
            { catalogItemId: "cater", status: "pending_quote" },
          ],
          taxAmount: { amount: 0, currency: "eur" },
          total: { amount: 300, currency: "eur" },
          currency: "eur",
        },
        exact: false,
      },
      cart,
      "EUR",
    );
    const r = receiptOf({ items: menu, cart, currency: "EUR", locale: "en-GB", estimate });
    expect(r.lines).toEqual([
      { label: "1× Cake", amount: "€3.00" },
      { label: "1× Catering", amount: "on request" },
    ]);
    expect(r.tax).toBeNull();
    expect(r.total).toEqual({ label: "Estimate", amount: "€3.00" });
  });

  it("says what the balance is for a balance link, and draws no Pay for a paid or partial block without one (2026-09-26)", () => {
    const base = { items: menu, cart: [{ catalogItemId: "cake", quantity: 1, options: [] }], currency: "EUR", locale: "en-GB" };
    const balance = receiptOf({ ...base, payment: { url: "https://pay.test/rest", amountText: "€60.00", totalText: "€80.00", kind: "balance" } });
    expect(balance.pay).toEqual({ text: "The remaining €60.00.", url: "https://pay.test/rest", label: "Pay €60.00" });
    const paid = receiptOf({ ...base, payment: { status: "paid", paymentState: "paid", paidCents: 300, dueCents: 0, url: null } });
    expect(paid.pay).toBeNull();
    expect(receiptText(paid)).not.toContain("Pay");
    const partial = receiptOf({ ...base, payment: { status: "partially_paid", paymentState: "partial", paidCents: 100, dueCents: 200, url: null } });
    expect(partial.pay).toBeNull();
  });
});

describe("the DOM halves (source pins)", () => {
  const view = read("visitor/menu-view.ts");
  const ui = read("visitor/ui.ts");

  it("moves the active chip with the scroll and jumps a chip to its section", () => {
    expect(view).toContain("new IntersectionObserver(");
    expect(view).toContain('if (on) c.setAttribute("aria-current", "true");');
    expect(view).toContain("if (sec) goTo(sec.first);");
    expect(view).toContain("{ root: scroller, threshold: [0, 0.6] }");
  });

  it("loads pictures lazily (the first eagerly), fades them in, and sets every name as text", () => {
    expect(view).toContain('loading: eager ? "eager" : "lazy"');
    expect(view).toContain('decoding: "async"');
    expect(view).not.toMatch(/innerHTML = [^s]/); // only the fetched icons are markup
    expect(view).toContain('el("h4", { id: h, textContent: it.name })');
  });

  it("keeps the basket bar outside the scroller and files the order through the worker, as before", () => {
    const open = ui.slice(ui.indexOf("const openMenu = (): void => {"), ui.indexOf("const openOptions"));
    expect(open).toContain("menuView = mountMenu(sheet.body, {");
    expect(open).toContain("sheet.foot.append(totalLine, basketBtn);");
    const basket = ui.slice(ui.indexOf("const openBasket = (parent?: () => void): void => {"), ui.indexOf("// ── the forms"));
    expect(basket).toContain("const answer = await door.createTask(withEmail(orderBody(menu.items, cart), given));");
    // The receipt is read from the basket BEFORE it is emptied, with the worker's estimate for it.
    expect(basket.indexOf("const receipt = receiptOf({")).toBeLessThan(basket.indexOf("cart = [];"));
    expect(basket.indexOf("(await askEstimate().catch(() => null));")).toBeLessThan(basket.indexOf("cart = [];"));
    expect(basket).toContain("surface.card(receiptCard(receipt), receiptText(receipt));");
  });

  it("draws Pay as an https anchor the visitor presses, in a new tab with no opener", () => {
    // One Pay block, for an order's receipt and for a request a form sent (2026-12-25).
    const card = ui.slice(ui.indexOf("const payActs = (p:"), ui.indexOf("const openBasket"));
    expect(ui.match(/className: "mv-pay"/g)).toHaveLength(1);
    expect(card).toContain("if (r.pay) card.append(payActs(r.pay));");
    expect(card).toContain('el("a", { className: "mv-pay", href: p.url, target: "_blank", rel: "noopener noreferrer"');
    expect(card).toContain('t("Pay later")');
    expect(card).toContain('card.setAttribute("role", "group");');
  });
});
