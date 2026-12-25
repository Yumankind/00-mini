/**
 * WHAT A REQUEST SAYS BEFORE IT IS SENT (2026-12-25).
 *
 * The visitor's yes (`confirm.ts`) used to be asked over "Paper order for Ana · 2 items", or over the raw
 * answers of a form: an asset's id, a bare "4", a date as a machine writes it. A person cannot approve an order
 * they are not shown. So the card is written from what the business itself says about the ids in the call:
 *
 *   · an ORDER: every line as "2 × Cotton paper, A4 (Large): €25.00", the tax and the total, from the public price
 *     list and the estimate door, the pricing the order will really be filed with;
 *   · a FORM: every answer under its own question, a picked option by its name, a date as people read one;
 *   · a CHANGE: the request it changes, by its title.
 *
 * It reads and never files. Whatever cannot be read is left out, and with nothing read the caller falls back to
 * the words of the call (`confirmCopy`), so a slow door costs a plainer card and never the question.
 */

import { currentLanguage, t } from "../../../src/i18n/i18n.js";
import { taxName, moneyNumber } from "../tax-name.js";
import { priceText, whenText } from "../chat/cards-model.js";
import { callDoor, type WorkspaceDoor } from "./wire.js";

type Rec = Record<string, unknown>;
const rec = (v: unknown): Rec | null => (v && typeof v === "object" && !Array.isArray(v) ? (v as Rec) : null);
const list = (v: unknown): Rec[] => (Array.isArray(v) ? v.map(rec).filter((r): r is Rec => r !== null) : []);
const str = (v: unknown): string => (typeof v === "string" ? v.replace(/\s+/g, " ").trim() : "");

/** How long a door may take before the card is asked with what is already known. */
export const ABOUT_WAIT_MS = 4000;
/** One line of the card, and how many of them. The card scrolls; a request is still not a document. */
const LINE_MAX = 240;
const LINES_MAX = 40;

/** An id nobody but a machine reads ("ast_9f21c07be4"). */
export const isId = (s: string): boolean => /^[a-z]{2,8}_[0-9a-z_-]{6,}$/i.test(s) || /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f-]{12,}$/i.test(s);

/** "2026-12-30" as a day, a full instant as a day and a time, anything else as written. */
export function plainValue(s: string, locale?: string): string {
  const day = /^(\d{4})-(\d{2})-(\d{2})$/.exec(s);
  if (day) {
    const at = new Date(Date.UTC(Number(day[1]), Number(day[2]) - 1, Number(day[3])));
    if (Number.isNaN(at.getTime())) return s;
    return new Intl.DateTimeFormat(locale, { weekday: "short", day: "numeric", month: "short", year: "numeric", timeZone: "UTC" }).format(at);
  }
  return /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}/.test(s) ? whenText(s, locale) || s : s;
}

/** One answer in words: a list joined, an option by its label, a yes or a no; "" for what has no words. */
function answerText(field: Rec, value: unknown, locale?: string): string {
  if (value === true) return t("Yes");
  if (value === false) return t("No");
  if (typeof value === "number") return Number.isFinite(value) ? new Intl.NumberFormat(locale).format(value) : "";
  if (Array.isArray(value)) return value.map((v) => answerText(field, v, locale)).filter(Boolean).join(", ");
  const o = rec(value);
  if (o) {
    if (o.amount !== undefined && (o.currency || field.currency)) {
      const money = priceText(o, str(field.currency), locale);
      if (money) return money;
    }
    const start = str(o.start) || str(o.from);
    const end = str(o.end) || str(o.to);
    if (start || end) return [start, end].filter(Boolean).map((s) => plainValue(s, locale)).join(" – ");
    if (o.value !== undefined && o.unit !== undefined) return [answerText(field, o.value, locale), str(o.unit)].filter(Boolean).join(" ");
    return Object.values(o).map((v) => answerText(field, v, locale)).filter(Boolean).join(", ");
  }
  const s = str(value);
  if (!s) return "";
  const option = list(field.options).find((x) => x.value === value || x.id === value);
  const label = option ? str(option.label) || str(option.name) : "";
  if (label) return label;
  return isId(s) ? "" : plainValue(s, locale);
}

/** The form's answers, each under its question, in the form's own order. */
export function formLines(template: Rec, data: Rec, locale?: string): string[] {
  const out: string[] = [];
  for (const section of list(template.sections)) {
    for (const field of list(section.fields)) {
      const id = str(field.id);
      if (!id || !(id in data)) continue;
      const said = answerText(field, data[id], locale);
      if (said) out.push(`${(str(field.label) || str(field.name)).replace(/[:?]\s*$/, "")}: ${said}`);
    }
  }
  return out;
}

/** The order's lines, the tax and the total. Items the public price list does not hold are not filed either. */
export function orderLines(menu: Rec | null, estimate: Rec | null, wanted: Rec[], locale?: string): string[] {
  const byId = new Map(list(menu?.items).map((i) => [str(i.id), i]));
  const pricing = rec(estimate?.pricing);
  const priced = list(pricing?.items);
  const currency = str(pricing?.currency) || str(menu?.currency) || "EUR";
  const used = new Set<Rec>();
  const out: string[] = [];
  for (const line of wanted) {
    const id = str(line.catalogItemId);
    const row = priced.find((p) => !used.has(p) && str(p.catalogItemId) === id);
    if (row) used.add(row);
    const item = byId.get(id);
    const name = str(item?.name) || str(row?.catalogItemName);
    if (!name) continue;
    const picks = list(line.selectedModifiers).flatMap((m) => {
      const group = list(item?.modifierGroups).find((g) => g.id === m.groupId);
      const ids = Array.isArray(m.optionIds) ? m.optionIds : [];
      return list(group?.options).filter((o) => ids.includes(o.id)).map((o) => str(o.name)).filter(Boolean);
    });
    const quantity = typeof line.quantity === "number" && line.quantity > 0 ? line.quantity : 1;
    const cost = row && row.status !== "pending_quote" ? priceText(row.totalPrice, currency, locale) : "";
    out.push(`${quantity} × ${name}${picks.length ? ` (${picks.join(", ")})` : ""}${cost ? `: ${cost}` : ""}`);
  }
  if (!out.length || !pricing) return out;
  const tax = rec(pricing.taxAmount);
  const taxed = tax && Number(tax.amount ?? tax.units ?? 0) > 0 ? priceText(tax, currency, locale) : "";
  const total = priceText(pricing.total, currency, locale);
  if (estimate?.exact === false) return [...out, t("The team will confirm the price.")];
  if (taxed) out.push(`${taxName(priced.map((p) => moneyNumber(p.totalPrice)), moneyNumber(pricing.total))}: ${taxed}`);
  if (total) out.push(t("Total: {amount}", { amount: total }));
  return out;
}

/** The new time and place a visitor asks for with `request_task_edit`, each named. */
export function changeLines(args: Rec, locale?: string): string[] {
  const time = str(args.date_time);
  const place = str(args.location_address);
  return [time && t("New time: {time}", { time: plainValue(time, locale) }), place && t("New address: {address}", { address: place })].filter(Boolean) as string[];
}

/** One read, or null: refused, unreachable or slower than the card can wait. */
async function read(door: WorkspaceDoor, suffix: string, body: unknown, waitMs: number): Promise<Rec | null> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const late = new Promise<null>((resolve) => {
    timer = setTimeout(() => resolve(null), waitMs);
  });
  try {
    const got = await Promise.race([callDoor(door, "POST", suffix, body), late]);
    return got && got.status === 200 ? got.body : null;
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

/** The card's lines for one call, or null when the doors said nothing better than the call's own words. */
export async function aboutCall(door: WorkspaceDoor, name: string, args: Rec, waitMs = ABOUT_WAIT_MS): Promise<string | null> {
  const locale = currentLanguage() ?? undefined;
  const wanted = name === "create_todo" ? list(args.pricing_items) : [];
  const data = rec(args.template_data);
  const templateId = name === "create_todo" ? str(args.template_id) : "";
  const taskId = name === "create_todo" ? "" : str(args.task_id);
  const [menu, estimate, form, current] = await Promise.all([
    wanted.length ? read(door, "/tools/list_menu_items", {}, waitMs) : null,
    wanted.length ? read(door, "/visitor/pricing/estimate", { pricingItems: wanted }, waitMs) : null,
    templateId ? read(door, "/tools/get_task_template", { template_id: templateId }, waitMs) : null,
    taskId ? read(door, "/tools/get_task", { task_id: taskId }, waitMs) : null,
  ]);
  const template = rec(form?.template);
  const was = str(rec(current?.task)?.title);
  const order = orderLines(menu, estimate, wanted, locale);
  if (!order.length && !template && !was) return null;
  const words = str(args.description);
  const lines = [
    was || str(args.title) || str(template?.name),
    was && str(args.title) && str(args.title) !== was ? str(args.title) : "",
    words,
    ...changeLines(args, locale),
    ...(template && data ? formLines(template, data, locale) : []),
    ...(!template && data ? formLines({ sections: [{ fields: Object.keys(data).map((id) => ({ id, label: "" })) }] }, data, locale).map((l) => l.replace(/^: /, "")) : []),
    ...order,
    str(args.email),
  ].filter(Boolean);
  return [...new Set(lines)].slice(0, LINES_MAX).map((l) => (l.length > LINE_MAX ? `${l.slice(0, LINE_MAX - 1)}…` : l)).join("\n");
}
