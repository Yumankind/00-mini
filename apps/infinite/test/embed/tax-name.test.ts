/** The word beside the tax (`embed/src/tax-name.ts`): lines that already add up to the total hold their tax. */
import { describe, expect, it } from "vitest";
import { moneyNumber, taxName } from "../../embed/src/tax-name.js";
import { orderLines } from "../../embed/src/overblast/about.js";

describe("the tax line", () => {
  it("says included when the lines are the total, plain Tax when it comes on top or a price is missing", () => {
    expect(taxName([2500, 3600], 6100)).toBe("Tax included");
    expect(taxName([2500, 3600], 7503)).toBe("Tax");
    expect(taxName([2500, null], 2500)).toBe("Tax");
    expect(taxName([], 0)).toBe("Tax");
  });
  it("reads both money shapes", () => {
    expect([moneyNumber({ amount: 1250 }), moneyNumber({ units: 12, nanos: 500_000_000 }), moneyNumber(null)]).toEqual([1250, 12.5, null]);
  });
  it("is what the order question says", () => {
    const eur = (amount: number) => ({ amount, currency: "eur" });
    const pricing = { items: [{ catalogItemId: "p1", catalogItemName: "Paper", totalPrice: eur(2500), status: "calculated" }], taxAmount: eur(467), total: eur(2500), currency: "eur" };
    expect(orderLines(null, { pricing }, [{ catalogItemId: "p1", quantity: 2 }], "en")).toEqual(["2 × Paper: €25.00", "Tax included: €4.67", "Total: €25.00"]);
  });
});
