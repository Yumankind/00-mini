/**
 * THE NUMBERS ARE THE WORKER'S ESTIMATE (2026-09-29): its lines, its tax and its total, labelled "Total",
 * or "Estimate" while a line waits for a quote. Only when the worker has no estimate door does the card
 * fall back to the basket's own sum, and then it says "Estimated", with "tax included" or "before tax" when
 * the menu's items all say which (`localTaxBasis`), because that is what it is.
 */
import { t } from "../../../src/i18n/i18n.js";
import { taxName } from "../tax-name.js";
import { cartLineAmount, estimateLabel, formatMoney, localEstimate, paymentSentence, type BasketEstimate, type CartLine, type MenuItem } from "./model.js";

export interface Receipt {
  title: string;
  sub: string;
  lines: Array<{ label: string; amount: string }>;
  /** The tax row, when the worker's estimate carries tax. */
  tax: { label: string; amount: string } | null;
  total: { label: string; amount: string };
  /** The Pay button, when the business asks for money now: the sentence, the https link and its label. */
  pay: { text: string; url: string; label: string } | null;
  /** "Reference: R-7C11-RTDE", what the visitor quotes later; null from a worker that sends none. */
  reference: string | null;
}

/** An item's price as a line reads it: exact money, or the business's own note, or nothing. */
function priceNote(item: MenuItem, currency: string, locale?: string): string {
  const one = cartLineAmount(item, { catalogItemId: item.id, quantity: 1, options: [] }, currency);
  if (one && one.exact) return formatMoney(one.amount, one.currency, locale);
  return item.pricingNote ?? "";
}

export function receiptOf(input: {
  items: MenuItem[];
  cart: CartLine[];
  currency: string;
  locale?: string;
  businessName?: string | null;
  payment?: unknown;
  reference?: string | null;
  /** The worker's estimate for this basket. Absent: the local sum, labelled with what is known of its tax. */
  estimate?: BasketEstimate | null;
}): Receipt {
  const byId = new Map(input.items.map((i) => [i.id, i]));
  const estimate = input.estimate ?? localEstimate(input.items, input.cart, input.currency);
  const lines = input.cart.flatMap((line, index) => {
    const item = byId.get(line.catalogItemId);
    if (!item) return [];
    const opts = line.options
      .flatMap((sel) => (item.modifierGroups ?? []).find((g) => g.id === sel.groupId)?.options.filter((o) => sel.optionIds.includes(o.id)).map((o) => o.name) ?? [])
      .join(", ");
    const priced = estimate.lines[index];
    return [
      {
        label: `${line.quantity}× ${item.name}${opts ? ` (${opts})` : ""}`,
        amount: priced && priced.exact && priced.amount != null ? formatMoney(priced.amount, estimate.currency, input.locale) : priceNote(item, input.currency, input.locale),
      },
    ];
  });
  const name = input.businessName?.trim();
  // Nothing priced at all has no total worth printing: the label says what it is and the amount is blank.
  const anyPriced = estimate.exact || estimate.lines.some((l) => l.exact);
  return {
    title: name ? t("Order sent to {name}", { name }) : t("Order sent"),
    sub: t("The team confirms the final price."),
    lines,
    tax: estimate.tax ? { label: taxName(estimate.lines.map((l) => l.amount), estimate.total), amount: formatMoney(estimate.tax, estimate.currency, input.locale) } : null,
    total: { label: estimateLabel(estimate), amount: anyPriced ? formatMoney(estimate.total, estimate.currency, input.locale) : "" },
    pay: paymentSentence(input.payment),
    reference: input.reference ? `${t("Reference")}: ${input.reference}` : null,
  };
}

/** What the transcript remembers of the card: one plain line a parked panel can redraw. */
export function receiptText(r: Receipt): string {
  return [
    r.title,
    ...(r.reference ? [r.reference] : []),
    ...r.lines.map((l) => `${l.label}${l.amount ? ` · ${l.amount}` : ""}`),
    ...(r.tax ? [`${r.tax.label}: ${r.tax.amount}`] : []),
    r.total.amount ? `${r.total.label}: ${r.total.amount}` : r.total.label,
    ...(r.pay ? [`${r.pay.label}: ${r.pay.url}`] : []),
  ].join("\n");
}
