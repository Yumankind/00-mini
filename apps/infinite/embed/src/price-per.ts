/**
 * WHAT A PRICE IS FOR ONE OF: "€9.00 / month", "€15.00 / hour", "€0.50 / km" (2026-12-25: a plan's price stood in
 * the chat as "€9.00", and the month was lost). The word comes from the browser's own language data; a kind of unit
 * it has no word for is the owner's own, and "night" is ours to translate.
 *
 * THE WHOLE PRICE, as the hosted chat page says it (`chat-basket.js::priceLabel`): a base fare and a rate are both
 * said, and a starting price says that it is one. The card used to say "€3.00" for a ride of €3.00 + €1.10 / km.
 */
import { t } from "../../src/i18n/i18n.js";

const FIELD: Record<string, string> = { sec: "second", min: "minute", hour: "hour", day: "day", week: "weekOfYear", month: "month", year: "year" };

function timeWord(unit: string, locale?: string): string {
  if (unit === "night") return t("night");
  const code = FIELD[unit];
  if (!code) return unit;
  try {
    const names = new Intl.DisplayNames(locale ? [locale] : undefined, { type: "dateTimeField" } as unknown as Intl.DisplayNamesOptions);
    return names.of(code) ?? unit;
  } catch {
    return unit;
  }
}

type Part = Record<string, unknown> | undefined;
const word = (v: unknown): string => (typeof v === "string" ? v.trim() : "");
const per = (unit: string): string => (unit && unit.toLowerCase() !== "unit" ? ` / ${unit}` : "");

/**
 * "€12.50", "€9.00 / month", "€3.00 + €1.10 / km", "From €40.00"; "" for a free item, a quote, or one whose price
 * does not read. `fmt` writes one amount as the caller's door sends it ("" when it cannot).
 */
export function wholePrice(item: { pricing?: unknown; price?: unknown; pricingType?: unknown }, fmt: (money: unknown) => string, locale?: string): string {
  const from = (): string => {
    const price = fmt(item.price);
    return price ? t("From {price}", { price }) : "";
  };
  if (!item.pricing || typeof item.pricing !== "object") return item.pricingType === "from" ? from() : fmt(item.price);
  const p = item.pricing as Record<string, Part>;
  if ((p as { quote?: unknown }).quote === true) return item.pricingType === "from" ? from() : "";
  const bit = (money: unknown, unit = ""): string => {
    const said = fmt(money);
    return said ? said + per(unit) : "";
  };
  return [
    p.fixed ? bit(p.fixed.amount) : "",
    p.per_unit ? bit(p.per_unit.unitPrice, word(p.per_unit.unitName)) : "",
    p.per_distance ? bit(p.per_distance.unitPrice, word(p.per_distance.unit)) : "",
    p.per_time ? bit(p.per_time.unitPrice, timeWord(word(p.per_time.timeUnit), locale)) : "",
  ]
    .filter(Boolean)
    .join(" + ");
}
