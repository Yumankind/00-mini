/** Which items of the price list a card shows (`embed/src/chat/items-pick.ts`). */
import { describe, expect, it } from "vitest";
import { pickItems } from "../../embed/src/chat/items-pick.js";
import { cardFor } from "../../embed/src/chat/cards-model.js";
import { wholePrice } from "../../embed/src/price-per.js";

const shop = ["Cotton paper, A4", "Black ink bottle", "Brass pen", "Coffee", "Coffee with milk", "Pão de queijo", "Tea"].map((name) => ({ name }));
const names = (question: string, answer: string, items = shop) => {
  const p = pickItems(items, question, answer);
  return p.about ? p.items.map((i) => i.name) : null;
};

describe("pickItems", () => {
  it("shows what the answer names, in its order", () => {
    expect(names("what do you sell?", "We have the Brass pen and the Black ink bottle.")).toEqual(["Brass pen", "Black ink bottle"]);
  });
  it("reads past case, accents and a plural", () => {
    expect(names("", "Os PAO DE QUEIJOS estão prontos")).toEqual(["Pão de queijo"]);
    expect(names("", "Our brass pens are popular")).toEqual(["Brass pen"]);
  });
  it("gives a name's words to the longest name", () => {
    expect(names("", "Coffee with milk is €2.")).toEqual(["Coffee with milk"]);
    expect(names("", "Coffee with milk is €2, a plain coffee is €1.")).toEqual(["Coffee with milk", "Coffee"]);
  });
  it("does not find a name inside another word", () => {
    expect(names("", "Our team is steady.")).toBeNull();
  });
  it("finds a name said a little differently", () => {
    expect(names("", "The cotton paper costs €12.50.")).toEqual(["Cotton paper, A4"]);
  });
  it("falls back to the question, then to the top of the list", () => {
    expect(names("how much is the brass pen?", "It is €39.")).toEqual(["Brass pen"]);
    expect(names("do you have any paper?", "Yes, we do.")).toEqual(["Cotton paper, A4"]);
    expect(names("hello", "Hi!")).toBeNull();
    expect(pickItems(shop, "", "").items).toHaveLength(shop.length);
  });
  it("finds names in scripts without spaces", () => {
    expect(names("", "拿铁咖啡是三十元。", [{ name: "拿铁咖啡" }, { name: "绿茶" }])).toEqual(["拿铁咖啡"]);
  });
  it("takes a name with signs of its own as plain words", () => {
    expect(names("", "The C++ (book) is here", [{ name: "C++ (book)" }, { name: "" }])).toEqual(["C++ (book)"]);
  });
});

describe("wholePrice", () => {
  const eur = { amount: 900, currency: "EUR" };
  const fmt = (m: unknown) => (m ? `€${((m as { amount: number }).amount / 100).toFixed(2)}` : "");
  const say = (pricing: unknown, locale = "en", more = {}) => wholePrice({ pricing, ...more }, fmt, locale);
  it("says what the price is for one of, in the visitor's language", () => {
    expect(say({ per_time: { timeUnit: "month", unitPrice: eur } })).toBe("€9.00 / month");
    expect(say({ per_time: { timeUnit: "month", unitPrice: eur } }, "pt")).toBe("€9.00 / mês");
    expect(say({ per_time: { timeUnit: "min", unitPrice: eur } })).toBe("€9.00 / minute");
    expect(say({ per_time: { timeUnit: "night", unitPrice: eur } })).toBe("€9.00 / night");
    expect(say({ per_distance: { unit: "km", unitPrice: eur } })).toBe("€9.00 / km");
    expect(say({ per_unit: { unitName: "slice", unitPrice: eur } })).toBe("€9.00 / slice");
    expect(say({ per_unit: { unitName: "unit", unitPrice: eur } })).toBe("€9.00");
  });
  it("a base fare and its rates are all said", () => {
    expect(say({ fixed: { amount: { amount: 300 } }, per_distance: { unit: "km", unitPrice: { amount: 110 } }, per_time: { timeUnit: "min", unitPrice: { amount: 30 } } }))
      .toBe("€3.00 + €1.10 / km + €0.30 / minute");
  });
  it("a starting price says it is one; a quote and a free item have none", () => {
    expect(say({ quote: true }, "en", { pricingType: "from", price: { amount: 4000 } })).toBe("From €40.00");
    expect(say(undefined, "en", { pricingType: "from", price: { amount: 4000 } })).toBe("From €40.00");
    expect(say({ quote: true })).toBe("");
    expect(say({})).toBe("");
    expect(say(undefined, "en", { price: eur })).toBe("€9.00");
  });
});
