/**
 * THE WORD BESIDE THE TAX (2026-12-25). A shop whose prices already hold their tax sends lines that add up to the
 * total, and "Tax: €11.41" between the two read like a sum that is wrong. Then the line says the tax is included.
 */
import { t } from "../../src/i18n/i18n.js";

/** `lines` and `total` in one unit; a line without a price (null) means the sum can't be told, so plain "Tax". */
export function taxName(lines: Array<number | null>, total: number | null): string {
  const known = lines.length > 0 && total !== null && lines.every((n) => n !== null);
  const sum = known ? (lines as number[]).reduce((a, b) => a + b, 0) : 0;
  return known && Math.abs(sum - total!) < 0.005 ? t("Tax included") : t("Tax");
}

/** A money object's plain number, from either shape the server sends. */
export function moneyNumber(money: unknown): number | null {
  const m = (money && typeof money === "object" ? money : null) as { amount?: unknown; units?: unknown; nanos?: unknown } | null;
  if (typeof m?.amount === "number") return m.amount;
  return typeof m?.units === "number" ? m.units + (typeof m.nanos === "number" ? m.nanos / 1e9 : 0) : null;
}
