/**
 * THE WEBSITE CHAT'S VISITOR SIDE, WITHOUT A DOCUMENT.
 *
 * Everything `m/visitor.js` decides that is not drawing: the basket's arithmetic (the chat links' own
 * storefront core, ported rule for rule so the two faces add up the same basket the same way — the
 * worker's pricing engine is still the only authority on a total), the task strip's rows, what a payment
 * block says, the week of opening hours, and a public form as fields to draw. Pure, so it is a test.
 *
 * THE BASKET'S TOTAL IS THE WORKER'S. The
 * local sum below leaves out tax, so a basket read "Estimated total €25.00" and the task billed €30.75.
 * The basket and the receipt now ask the worker's estimate door and show its lines, tax and total
 * (`readEstimate`); the local sum is only the fallback for a worker that has no such door yet, and says
 * so, with what it knows of the tax from the menu's own `taxRate` / `taxInclusive` ("Estimated, tax
 * included", "Estimated, before tax", or plain "Estimated": `localTaxBasis`).
 */

import { t } from "../../../src/i18n/i18n.js";
import { dueText, viewerZone } from "./zone-time.js";

// ── money ──────────────────────────────────────────────────────────────────────────────────────

export const ZERO_DECIMAL_CURRENCY_CODES: readonly string[] = ["BIF", "CLP", "DJF", "GNF", "JPY", "KMF", "KRW", "MGA", "PYG", "RWF", "UGX", "VND", "VUV", "XAF", "XOF", "XPF"];
export const THREE_DECIMAL_CURRENCY_CODES: readonly string[] = ["BHD", "IQD", "JOD", "KWD", "LYD", "OMR", "TND"];
const ZERO_DEC = new Set(ZERO_DECIMAL_CURRENCY_CODES);
const THREE_DEC = new Set(THREE_DECIMAL_CURRENCY_CODES);

/** How many of the smallest unit make one of the currency (the chat links' `decimalsFor`). */
export function decimalsFor(currency: string): number {
  const c = (currency || "").toUpperCase();
  return ZERO_DEC.has(c) ? 0 : THREE_DEC.has(c) ? 3 : 2;
}

export interface MoneyLike {
  amount?: number;
  currency?: string;
  currencyCode?: string;
  units?: number;
  nanos?: number;
}

/** A price as an integer of the smallest unit, from either stored shape, or null. */
export function moneyMinorUnits(money: unknown, fallbackCurrency: string): number | null {
  if (!money || typeof money !== "object") return null;
  const m = money as MoneyLike;
  const cur = m.currency || m.currencyCode || fallbackCurrency || "EUR";
  if (typeof m.amount === "number" && Number.isFinite(m.amount)) return Math.round(m.amount);
  if (typeof m.units === "number" && Number.isFinite(m.units)) {
    const nanos = typeof m.nanos === "number" && Number.isFinite(m.nanos) ? m.nanos : 0;
    // Major units and billionths, split by the currency's own exponent: `units·10^e +
    // round(nanos / 10^(9−e))`, integers throughout rather than a float scaled after the fact.
    const e = decimalsFor(cur);
    return Math.round(m.units * Math.pow(10, e) + nanos / Math.pow(10, 9 - e));
  }
  return null;
}

/** "€12.50", in the visitor's locale, from the smallest unit. */
export function formatMoney(minor: number, currency: string, locale?: string): string {
  const cur = (currency || "EUR").toUpperCase();
  const value = minor / Math.pow(10, decimalsFor(cur));
  try {
    return new Intl.NumberFormat(locale, { style: "currency", currency: cur }).format(value);
  } catch {
    return `${value.toFixed(decimalsFor(cur))} ${cur}`;
  }
}

// ── the menu and the basket ────────────────────────────────────────────────────────────────────

export interface ModifierOption {
  id: string;
  name: string;
  description?: string;
  extraPrice?: MoneyLike;
  isDefault?: boolean;
  /** On the business's clock, whether it can be picked now (the menu door's; absent from an older worker: open). */
  availableNow?: boolean;
  /** Added by the pricer by itself inside its window, never picked. */
  automatic?: boolean;
  /** The window as the worker writes it: "22:00–06:00", "Sat, Sun". */
  availabilityText?: string;
}
export interface ModifierGroup {
  id: string;
  name: string;
  description?: string;
  minSelect: number;
  maxSelect: number;
  options: ModifierOption[];
  /** False while the group's window is closed: it asks nothing, and its minimum does not bind. */
  availableNow?: boolean;
}
/** A window on the business's clock (the worker's `TimeWindow`): days 0 = Sunday, "HH:mm", end exclusive. */
export interface TimeWindow {
  daysOfWeek?: number[];
  startTime?: string;
  endTime?: string;
}
/** An option the pricer adds by itself (`automatic`), taken out of its group by `readMenu`. */
export interface AutoExtra {
  groupId: string;
  id: string;
  name: string;
  extraPrice?: MoneyLike;
  availableNow: boolean;
  availabilityText?: string;
}
/** The billing rules a metered component carries. */
interface BillingRules {
  roundUp?: string;
  minimumQuantity?: number;
}
/** The composable price map the task is billed from (the worker's `CatalogItemPricing`). */
export interface MenuPricing {
  fixed?: { amount: MoneyLike };
  per_unit?: { unitName?: string; unitPrice: MoneyLike; manualQuantity?: boolean; quantity?: number };
  per_distance?: { unit?: string; unitPrice: MoneyLike; origin?: string } & BillingRules;
  per_time?: { timeUnit?: string; unitPrice: MoneyLike } & BillingRules;
  /** The least one of the item charges, before options, times the line's quantity. */
  minimum?: MoneyLike;
  quote?: boolean;
}
export interface MenuItem {
  id: string;
  name: string;
  description?: string;
  /** The legacy pair, derived by the worker from `pricing`; read only when `pricing` is absent. */
  pricingType: string;
  pricingNote?: string;
  section: string;
  price: MoneyLike | null;
  /** The map the task is billed from, read first (`menuItemPricing`). Absent from a worker that predates it. */
  pricing?: MenuPricing;
  media?: Array<{ url: string; type: string }>;
  modifierGroups?: ModifierGroup[];
  /** The item's tax, as the menu door lists it (the worker's `catalogTaxFor`): a fraction (0.23), and
   *  whether the price already holds it. Absent from a worker that predates them. */
  taxRate?: number;
  taxInclusive?: boolean;
  /** Whether it can be had now, on the business's clock (the menu door's; absent: open). */
  availableNow?: boolean;
  availability?: TimeWindow;
  availabilityText?: string;
  /** Its automatic options, out of their groups (`readMenu`). */
  autoExtras?: AutoExtra[];
}
export interface Selection {
  groupId: string;
  optionIds: string[];
}
export interface CartLine {
  catalogItemId: string;
  quantity: number;
  options: Selection[];
}

/** The menu door's answer, re-typed: an item without an id and a name is dropped. */
export function readMenu(body: Record<string, unknown>): { items: MenuItem[]; currency: string; ordering: boolean } {
  const items = Array.isArray(body.items)
    ? (body.items as unknown[])
        .filter((i): i is MenuItem => !!i && typeof i === "object" && typeof (i as MenuItem).id === "string" && typeof (i as MenuItem).name === "string")
        .map(withWindows)
    : [];
  return { items, currency: typeof body.currency === "string" ? body.currency : "EUR", ordering: body.ordering === true };
}

/**
 * WHAT CAN BE HAD NOW, AND WHAT IS ADDED BY ITSELF. The menu door says on the
 * business's clock whether each item, group and option is `availableNow`, and marks the options the pricer
 * adds by itself inside their window (`automatic`). The worker refuses an order for a closed item or a
 * closed pick, so the menu says so first:
 *
 *   · an automatic option is not a choice: it leaves its group for the item's `autoExtras` (a note, and
 *     the local sum adds it while it applies); a group left with no choices is dropped;
 *   · a closed group asks nothing, so its minimum does not bind and its options are closed; a closed
 *     option is never pre-selected.
 *
 * The item stays on the menu with its `availableNow`; one from an older worker, which says nothing, is open.
 */
export function withWindows(item: MenuItem): MenuItem {
  const autoExtras: AutoExtra[] = [];
  const groups: ModifierGroup[] = [];
  for (const g of Array.isArray(item.modifierGroups) ? item.modifierGroups : []) {
    if (!g || typeof g !== "object") continue;
    const open = g.availableNow !== false;
    const options: ModifierOption[] = [];
    for (const o of Array.isArray(g.options) ? g.options : []) {
      if (!o || typeof o !== "object") continue;
      const now = open && o.availableNow !== false;
      if (o.automatic === true) {
        autoExtras.push({ groupId: g.id, id: o.id, name: o.name, ...(o.extraPrice ? { extraPrice: o.extraPrice } : {}), availableNow: now, ...(o.availabilityText ? { availabilityText: o.availabilityText } : {}) });
        continue;
      }
      const { isDefault, ...rest } = o;
      options.push({ ...rest, ...(now && isDefault ? { isDefault } : {}), availableNow: now });
    }
    if (options.length) groups.push({ ...g, options, ...(open ? {} : { minSelect: 0 }) });
  }
  // Idempotent: an item read once already holds its extras, and its groups no automatic option.
  const extras = autoExtras.length ? autoExtras : (item.autoExtras ?? []);
  const out: MenuItem = { ...item, availableNow: item.availableNow !== false };
  delete out.modifierGroups;
  delete out.autoExtras;
  return { ...out, ...(groups.length ? { modifierGroups: groups } : {}), ...(extras.length ? { autoExtras: extras } : {}) };
}

/** The sections, in the order the catalogue lists them. */
export function menuSections(items: MenuItem[]): Array<{ name: string; items: MenuItem[] }> {
  const out: Array<{ name: string; items: MenuItem[] }> = [];
  for (const item of items) {
    const name = item.section || "";
    let sec = out.find((s) => s.name === name);
    if (!sec) out.push((sec = { name, items: [] }));
    sec.items.push(item);
  }
  return out;
}

export function sameSelection(a: Selection[], b: Selection[]): boolean {
  const norm = (sel: Selection[]): Record<string, string[]> => {
    const map: Record<string, string[]> = {};
    for (const s of sel ?? []) {
      if (!s || typeof s.groupId !== "string") continue;
      const ids = (s.optionIds ?? []).filter((x) => typeof x === "string");
      if (ids.length) map[s.groupId] = ids.slice().sort();
    }
    return map;
  };
  const A = norm(a);
  const B = norm(b);
  const ka = Object.keys(A).sort();
  const kb = Object.keys(B).sort();
  if (ka.length !== kb.length) return false;
  return ka.every((k, i) => k === kb[i] && A[k]!.join("\u0000") === B[k]!.join("\u0000"));
}

/**
 * The item's price map, READ THE WORKER'S WAY: `pricing`
 * first, and the legacy `pricingType` + `price` only when the map is absent (a worker that predates it).
 * A component whose price will not parse makes the map a quote, never a cheaper price; a priced legacy
 * type with no readable price is a quote too (the worker's `withCanonicalPriceShapes`); `from`, `custom`
 * and an unknown type are quotes, `free` is no components.
 */
export function menuItemPricing(item: MenuItem): MenuPricing {
  const p = item.pricing;
  if (p && typeof p === "object" && !Array.isArray(p)) {
    const out: MenuPricing = {};
    const ok = (m: unknown): boolean => moneyMinorUnits(m, "x") != null;
    if (p.fixed != null) {
      if (!ok(p.fixed.amount)) return { quote: true };
      out.fixed = p.fixed;
    }
    for (const k of ["per_unit", "per_distance", "per_time"] as const) {
      const c = p[k];
      if (c == null) continue;
      if (!ok(c.unitPrice)) return { quote: true };
      (out as Record<string, unknown>)[k] = c;
    }
    // A minimum that will not read is a rule the sum cannot apply, and applying none bills less: a quote.
    if (p.minimum != null) {
      if (!ok(p.minimum)) return { quote: true };
      out.minimum = p.minimum;
    }
    if (p.quote === true) out.quote = true;
    return out;
  }
  const price = item.price;
  const priced = moneyMinorUnits(price, "x") != null;
  switch (item.pricingType) {
    case "free":
      return {};
    case "fixed":
      return priced ? { fixed: { amount: price! } } : { quote: true };
    case "per_unit":
      return priced ? { per_unit: { unitPrice: price!, manualQuantity: true } } : { quote: true };
    case "per_hour":
    case "per_day":
      return priced ? { per_time: { timeUnit: item.pricingType === "per_hour" ? "hour" : "day", unitPrice: price! } } : { quote: true };
    case "per_km":
      return priced ? { per_distance: { unit: "km", unitPrice: price! } } : { quote: true };
    default:
      return { quote: true };
  }
}

/**
 * What a basket knows of the job, to bill time and distance by: the duration, the straight-line distance,
 * the nights of a stay (dates crossed in the business's zone), and the distance from the business's pin.
 * The embed's basket knows none of it today, so a timed or metered line is a starting figure; the rules
 * below are the worker's all the same, held to `fixtures/money-rules.v1.json`.
 */
export interface JobDimensions {
  durationMinutes?: number | null;
  distanceKm?: number | null;
  nights?: number | null;
  distanceFromBusinessKm?: number | null;
}

const MINUTES_PER_STEP: Record<string, number> = { minute: 1, "15min": 15, "30min": 30, hour: 60, day: 1440 };
const KM_PER_MILE = 1.609344;
const KM_PER_STEP: Record<string, number> = { km: 1, mile: KM_PER_MILE };
const SECONDS_PER_UNIT: Record<string, number> = { sec: 1, min: 60, hour: 3600, day: 86400, week: 604800, month: 2592000, year: 31536000 };

/** Up to a whole number of steps; the tolerance keeps 60.000000001 minutes at one hour (the worker's `roundUpToStep`). */
const stepUp = (v: number, step: number): number => (step > 0 && v > 0 ? Math.ceil(v / step - 1e-9) * step : Math.max(0, v));
const atLeast = (v: number, c: BillingRules): number => (typeof c.minimumQuantity === "number" && c.minimumQuantity > 0 ? Math.max(v, c.minimumQuantity) : v);

/** The billed time in the component's unit (the worker's `billedTime`): nights counted, minutes rounded up then converted, then the minimum. */
function billedTime(d: JobDimensions, c: NonNullable<MenuPricing["per_time"]>): number | null {
  if (c.timeUnit === "night") return typeof d.nights === "number" ? atLeast(d.nights, c) : null;
  const per = SECONDS_PER_UNIT[c.timeUnit ?? ""];
  if (typeof d.durationMinutes !== "number" || !per) return null;
  const step = MINUTES_PER_STEP[c.roundUp ?? ""];
  return atLeast(((step ? stepUp(d.durationMinutes, step) : d.durationMinutes) * 60) / per, c);
}

/** The billed distance (the worker's `billedDistance`), from the business when the component says so. */
function billedDistance(d: JobDimensions, c: NonNullable<MenuPricing["per_distance"]>): number | null {
  const km = c.origin === "business" ? d.distanceFromBusinessKm : d.distanceKm;
  if (typeof km !== "number") return null;
  const unit = c.unit === "km" || c.unit === undefined ? 1 : KM_PER_MILE;
  const step = KM_PER_STEP[c.roundUp ?? ""];
  return atLeast(step ? stepUp(km / unit, step / unit) : km / unit, c);
}

/** The options the pricer adds by itself: `autoExtras` (from `readMenu`), else a raw item's own. */
function autoExtrasOf(item: MenuItem): AutoExtra[] {
  return item.autoExtras ?? withWindows(item).autoExtras ?? [];
}

/**
 * One line's amount, and whether it is a PRICE (`exact`) or something only the business can work out:
 * the worker's resolver (`resolveTaskPricingItem`) in small. Each part and each option scales with the
 * line's quantity and is rounded once; a time or distance is rounded up to its step and raised to its
 * minimum quantity, from `dims`; the item's `minimum` tops the parts up (for one, times the quantity)
 * before any option; its automatic extras are added while they apply (`availableNow`, the menu door's).
 * With no `dims` a timed or metered line is not exact, and a line that is nothing but a rate shows the rate
 * for one; a quote is not exact (a "from" item shows its starting price). The total is still the worker's.
 */
export function cartLineAmount(item: MenuItem | undefined, line: CartLine, defaultCurrency: string, dims: JobDimensions = {}): { amount: number; currency: string; exact: boolean } | null {
  if (!item) return null;
  const p = menuItemPricing(item);
  const cur = (m: MoneyLike | null | undefined): string | undefined => (m ? m.currency || m.currencyCode : undefined) || undefined;
  const parts = [p.fixed?.amount, p.per_unit?.unitPrice, p.per_distance?.unitPrice, p.per_time?.unitPrice];
  const currency = parts.map(cur).find(Boolean) || cur(item.price) || defaultCurrency || "EUR";
  const units = (m: MoneyLike | null | undefined): number | null => moneyMinorUnits(m, currency);
  let qty = typeof line.quantity === "number" && line.quantity > 0 ? line.quantity : 1;
  const lock = p.per_unit?.quantity;
  if (p.per_unit?.manualQuantity === false && typeof lock === "number" && lock > 0) qty = lock;
  let amount = 0;
  let exact = !p.quote;
  if (p.quote) {
    // A "from" item's starting price, shown but never exact; any other quote has no number.
    const from = item.pricingType === "from" ? units(item.price) : null;
    if (from == null) return null;
    amount = Math.round(from * qty);
  } else {
    if (p.fixed) amount += Math.round(units(p.fixed.amount)! * qty);
    if (p.per_unit) amount += Math.round(units(p.per_unit.unitPrice)! * qty);
    const km = p.per_distance ? billedDistance(dims, p.per_distance) : null;
    if (p.per_distance && km != null) amount += Math.round(units(p.per_distance.unitPrice)! * km * qty);
    const time = p.per_time ? billedTime(dims, p.per_time) : null;
    if (p.per_time && time != null) amount += Math.round(units(p.per_time.unitPrice)! * time * qty);
    const unmeasured = (p.per_distance && km == null) || (p.per_time && time == null);
    if (unmeasured) {
      exact = false;
      // Nothing but a rate: the rate for one is the number worth showing ("€1.20", then the note).
      const rate = p.per_distance?.unitPrice ?? p.per_time?.unitPrice;
      if (amount === 0 && rate) amount += Math.round(units(rate)! * qty);
    } else if (p.minimum) {
      // The least the item is charged, before options: a night rate goes on top of a minimum fare.
      amount = Math.max(amount, Math.round(units(p.minimum)! * qty));
    }
  }
  for (const x of autoExtrasOf(item)) {
    const extra = x.availableNow ? units(x.extraPrice) : null;
    if (extra != null) amount += Math.round(extra * qty);
  }
  for (const sel of line.options ?? []) {
    const group = (item.modifierGroups ?? []).find((g) => g.id === sel.groupId);
    if (!group) continue;
    for (const optionId of sel.optionIds ?? []) {
      const extra = units(group.options.find((o) => o.id === optionId)?.extraPrice);
      if (extra != null) amount += Math.round(extra * qty);
    }
  }
  return { amount, currency, exact };
}

export function cartTotals(
  items: MenuItem[],
  cart: CartLine[],
  defaultCurrency: string,
  dims: JobDimensions = {},
): { amount: number; currency: string; exact: boolean; lines: number; mixed: boolean } {
  const byId = new Map(items.map((i) => [i.id, i]));
  let amount = 0;
  let exact = true;
  let currency = defaultCurrency || "EUR";
  let summed: string | null = null;
  let mixed = false;
  let lines = 0;
  for (const line of cart) {
    const item = byId.get(line.catalogItemId);
    if (!item) continue;
    lines++;
    const priced = cartLineAmount(item, line, defaultCurrency, dims);
    if (!priced || !priced.exact) {
      exact = false;
      continue;
    }
    // ONE CURRENCY PER SUM. Two lines in two currencies are not a number: the worker refuses such a basket
    // (`mixed_currency`, `fixtures/money.v1.json`), and adding ¥ to € here used to print their sum under
    // whichever came last. The first priced line names the sum's currency; a line in another is left out
    // of it, the total stops being exact so no figure is shown as the bill, and `mixed` says why. The chat
    // links' storefront core does the same, field for field.
    if (summed !== null && priced.currency.toLowerCase() !== summed) {
      exact = false;
      mixed = true;
      continue;
    }
    summed = priced.currency.toLowerCase();
    amount += priced.amount;
    currency = priced.currency;
  }
  return { amount, currency, exact, lines, mixed };
}

/** A stored basket read back against the catalogue as it is NOW (the chat links' `normalizeCart`). */
export function normalizeCart(raw: unknown, items: MenuItem[], maxQuantity = 999): CartLine[] {
  const known = new Set(items.map((i) => i.id));
  const out: CartLine[] = [];
  for (const entry of Array.isArray(raw) ? raw : []) {
    const line = entry as Partial<CartLine> | null;
    if (!line || typeof line.catalogItemId !== "string" || !known.has(line.catalogItemId)) continue;
    let qty = typeof line.quantity === "number" && Number.isFinite(line.quantity) ? line.quantity : 1;
    if (qty <= 0) continue;
    if (qty > maxQuantity) qty = maxQuantity;
    const options: Selection[] = [];
    for (const sel of Array.isArray(line.options) ? line.options : []) {
      if (!sel || typeof sel.groupId !== "string") continue;
      const ids = Array.isArray(sel.optionIds) ? sel.optionIds.filter((s) => typeof s === "string") : [];
      if (ids.length) options.push({ groupId: sel.groupId, optionIds: ids });
    }
    const existing = out.find((l) => l.catalogItemId === line.catalogItemId && sameSelection(l.options, options));
    if (existing) existing.quantity = Math.min(maxQuantity, existing.quantity + qty);
    else out.push({ catalogItemId: line.catalogItemId, quantity: qty, options });
  }
  return out;
}

/** Add a line, merging it into an identical one. */
export function addToCart(cart: CartLine[], line: CartLine, maxQuantity = 999): CartLine[] {
  const next = cart.map((l) => ({ ...l, options: l.options.map((o) => ({ ...o, optionIds: [...o.optionIds] })) }));
  const same = next.find((l) => l.catalogItemId === line.catalogItemId && sameSelection(l.options, line.options));
  if (same) same.quantity = Math.min(maxQuantity, same.quantity + line.quantity);
  else next.push(line);
  return next;
}

/** Set a line's quantity; zero or less removes it. */
export function setQuantity(cart: CartLine[], index: number, quantity: number, maxQuantity = 999): CartLine[] {
  if (quantity <= 0) return cart.filter((_, i) => i !== index);
  return cart.map((l, i) => (i === index ? { ...l, quantity: Math.min(maxQuantity, quantity) } : l));
}

/** Whether a group's picks satisfy it, as a sentence for the visitor, or null. */
export function selectionRefusal(group: ModifierGroup, optionIds: string[]): string | null {
  const picked = optionIds.length;
  const min = typeof group.minSelect === "number" ? group.minSelect : 0;
  const max = typeof group.maxSelect === "number" ? group.maxSelect : 1;
  if (picked < min) return min === 1 ? t("Choose an option for “{name}”.", { name: group.name }) : t("Choose at least {n} for “{name}”.", { n: min, name: group.name });
  if (picked > max) return t("Choose at most {n} for “{name}”.", { n: max, name: group.name });
  return null;
}

/** The order's title on the business's task list — the chat links' own words, for the team. */
export function orderTitle(items: MenuItem[], cart: CartLine[]): string {
  const byId = new Map(items.map((i) => [i.id, i]));
  const parts: string[] = [];
  for (const line of cart) {
    const item = byId.get(line.catalogItemId);
    if (item) parts.push(`${line.quantity}× ${item.name}`);
  }
  if (!parts.length) return "Order";
  let title = `Order — ${parts.slice(0, 3).join(", ")}`;
  if (parts.length > 3) title += ` and ${parts.length - 3} more`;
  return title.length > 190 ? `${title.slice(0, 187)}…` : title;
}

/** The order's description for the team: one line per item with its options. */
export function orderDescription(items: MenuItem[], cart: CartLine[]): string {
  const byId = new Map(items.map((i) => [i.id, i]));
  const rows = cart.flatMap((line) => {
    const item = byId.get(line.catalogItemId);
    if (!item) return [];
    const opts = line.options
      .flatMap((sel) => {
        const group = (item.modifierGroups ?? []).find((g) => g.id === sel.groupId);
        return group ? sel.optionIds.map((id) => group.options.find((o) => o.id === id)?.name).filter(Boolean) : [];
      })
      .join(", ");
    return [`• ${line.quantity}× ${item.name}${opts ? ` (${opts})` : ""}`];
  });
  return `Order from the website chat:\n${rows.join("\n")}`;
}

/** The basket's lines as the create door and the estimate door both take them: ids, quantities and
 *  options — never a price. */
export function pricingItemsOf(cart: CartLine[]): Array<Record<string, unknown>> {
  return cart.map((l) => ({
    catalogItemId: l.catalogItemId,
    quantity: l.quantity,
    ...(l.options.length ? { selectedModifiers: l.options } : {}),
  }));
}

/** The basket as the create door takes it: item ids, quantities and options — never a price. */
export function orderBody(items: MenuItem[], cart: CartLine[]): Record<string, unknown> {
  return {
    title: orderTitle(items, cart),
    description: orderDescription(items, cart),
    pricingItems: pricingItemsOf(cart),
  };
}

// ── what the basket costs: the worker's estimate, or the local sum ─────────────────────────────

export interface EstimateLine {
  catalogItemId: string;
  /** Smallest units; null when the line has no price yet (a quote, a missing distance). */
  amount: number | null;
  exact: boolean;
}

export interface BasketEstimate {
  /** `worker`: its pricing engine answered, tax included. `local`: its estimate door is not there, and
   *  this is the basket's own sum of the menu's prices, which adds no tax (see `taxBasis`). */
  source: "worker" | "local";
  /** The local sum only: whether every line's price holds its tax (`included`), every line has tax to
   *  add on top (`excluded`), or neither can be said (absent). */
  taxBasis?: "included" | "excluded";
  /** One per basket line, in the basket's order. */
  lines: EstimateLine[];
  /** The tax in smallest units, when the worker says there is some. */
  tax: number | null;
  total: number;
  currency: string;
  /** Every line is priced: the total is the bill. False: some line waits for a person. */
  exact: boolean;
  /** The estimate door refused the basket as `item_unavailable`: what is closed, and when it opens. */
  unavailable?: ClosedPart[];
}

/**
 * How the local sum stands with tax, from the menu's own `taxRate` / `taxInclusive` per line:
 * `included` when every line's item holds its tax in its price (a tax-inclusive catalogue: the sum is
 * what is billed), `excluded` when every line is exclusive with a rate above 0 (tax is added on top), and
 * null otherwise: a mix, a zero rate, or an item that does not state its rate. The chat link's
 * `localTotalWords`, rule for rule. "Before tax" on
 * a tax-inclusive menu told a visitor the bill would be higher than it is.
 */
export function localTaxBasis(items: MenuItem[], cart: CartLine[]): "included" | "excluded" | null {
  const byId = new Map(items.map((i) => [i.id, i]));
  let n = 0;
  let incl = 0;
  let excl = 0;
  for (const line of cart) {
    const i = byId.get(line.catalogItemId);
    if (!i) continue;
    n++;
    const rate = i.taxRate;
    if (typeof rate !== "number" || !Number.isFinite(rate) || rate < 0) continue;
    if (i.taxInclusive === true) incl++;
    else if (rate > 0) excl++;
  }
  return n === 0 ? null : incl === n ? "included" : excl === n ? "excluded" : null;
}

/** The local sum, labelled as what it is: the basket's own arithmetic, with what is known of its tax. */
export function localEstimate(items: MenuItem[], cart: CartLine[], defaultCurrency: string, dims: JobDimensions = {}): BasketEstimate {
  const byId = new Map(items.map((i) => [i.id, i]));
  const totals = cartTotals(items, cart, defaultCurrency, dims);
  const lines = cart.map((line) => {
    const priced = cartLineAmount(byId.get(line.catalogItemId), line, defaultCurrency, dims);
    // A line priced in another currency than the sum's is drawn in the sum's currency by the receipt, so it
    // is not a price here: the business works it out (see `cartTotals`).
    const same = !!priced && priced.currency.toLowerCase() === totals.currency.toLowerCase();
    return { catalogItemId: line.catalogItemId, amount: priced && same ? priced.amount : null, exact: !!priced?.exact && same };
  });
  const taxBasis = localTaxBasis(items, cart);
  return { source: "local", ...(taxBasis ? { taxBasis } : {}), lines, tax: null, total: totals.amount, currency: totals.currency, exact: totals.exact };
}

/**
 * The estimate door's answer, `{ pricing, exact }`, where `pricing` is shaped exactly as a task's
 * stored `taskPricing` (items with `totalPrice` and `status`, `taxAmount`, `total`, `currency`). null
 * when it carries no total to show. `cart` lines the items up with the basket, by position first and
 * by id when the worker left one out.
 */
export function readEstimate(body: unknown, cart: CartLine[], fallbackCurrency: string): BasketEstimate | null {
  const b = (body && typeof body === "object" ? body : {}) as { pricing?: unknown; exact?: unknown };
  const p = (b.pricing && typeof b.pricing === "object" ? b.pricing : null) as Record<string, unknown> | null;
  if (!p) return null;
  const currency = (typeof p.currency === "string" && p.currency) || fallbackCurrency || "EUR";
  const total = moneyMinorUnits(p.total, currency);
  if (total == null) return null;
  const tax = moneyMinorUnits(p.taxAmount, currency);
  const items = (Array.isArray(p.items) ? p.items : []).filter((i): i is Record<string, unknown> => !!i && typeof i === "object");
  const used = new Set<number>();
  const lines = cart.map((line, index) => {
    const at = items[index]?.catalogItemId === line.catalogItemId && !used.has(index) ? index : items.findIndex((i, k) => !used.has(k) && i.catalogItemId === line.catalogItemId);
    if (at < 0) return { catalogItemId: line.catalogItemId, amount: null, exact: false };
    used.add(at);
    const amount = items[at]!.status === "pending_quote" ? null : moneyMinorUnits(items[at]!.totalPrice, currency);
    return { catalogItemId: line.catalogItemId, amount, exact: amount != null };
  });
  return {
    source: "worker",
    lines,
    tax: tax && tax > 0 ? tax : null,
    total,
    currency,
    exact: b.exact !== false && lines.every((l) => l.exact),
  };
}

/**
 * The estimate door's REFUSAL to price this basket at all (`mixed_currency`, `no_currency`: contract,
 * "Estimates"; `fixtures/money.v1.json`'s refused case), as an estimate with no figure: every line waits
 * for a person and there is no total to print. null for any other refusal (an outage, a line the
 * catalogue no longer holds), which keeps the local sum. Falling back to the local sum here used to show
 * "Estimated, before tax: $10.00" for a basket the worker had just said it cannot bill.
 */
export function estimateRefusal(body: unknown, cart: CartLine[], fallbackCurrency: string): BasketEstimate | null {
  const code = body && typeof body === "object" ? (body as { code?: unknown }).code : null;
  if (code !== "mixed_currency" && code !== "no_currency" && code !== "item_unavailable") return null;
  return {
    source: "worker",
    lines: cart.map((l) => ({ catalogItemId: l.catalogItemId, amount: null, exact: false })),
    tax: null,
    total: 0,
    currency: fallbackCurrency || "EUR",
    exact: false,
    // An item or a pick outside its window: the worker names each, so the basket can.
    ...(code === "item_unavailable" ? { unavailable: closedPartsOf((body as { unavailable?: unknown }).unavailable) } : {}),
  };
}

// ── windows, minimums and automatic extras, in the visitor's words ─────────────────────────────

/** A part of an order that cannot be had now: the item, or a picked option on it, and when it can. */
export interface ClosedPart {
  name: string;
  optionName?: string;
  /** The window as the worker writes it ("Mon–Fri 12:00–15:00"); "" when it is not known. */
  when: string;
}

/** The worker's `unavailable[]` (`{name, optionName?, when}`), re-typed. */
export function closedPartsOf(raw: unknown): ClosedPart[] {
  return (Array.isArray(raw) ? raw : []).flatMap((u) => {
    const r = (u && typeof u === "object" ? u : {}) as Record<string, unknown>;
    if (typeof r.name !== "string" || !r.name) return [];
    return [{ name: r.name, ...(typeof r.optionName === "string" && r.optionName ? { optionName: r.optionName } : {}), when: typeof r.when === "string" ? r.when : "" }];
  });
}

const DAY_CODES = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];

/**
 * The worker's window words ("Mon–Fri 12:00–15:00", "Sat, Sun") with each day named in the visitor's
 * language, by the browser's own calendar (4 January 2026 was a Sunday). The times read the same
 * everywhere, so only the day names change.
 */
export function localWhen(text: string, locale?: string): string {
  let names: string[] = DAY_CODES;
  try {
    const f = new Intl.DateTimeFormat(locale, { weekday: "short", timeZone: "UTC" });
    names = DAY_CODES.map((_, i) => f.format(new Date(Date.UTC(2026, 0, 4 + i))));
  } catch {
    /* the worker's own words */
  }
  return text.replace(/\b(Sun|Mon|Tue|Wed|Thu|Fri|Sat)\b/g, (d) => names[DAY_CODES.indexOf(d)] ?? d);
}

/**
 * What in the basket cannot be had now, by the menu: the item, or a picked option (or its group).
 * `windowed`: every part that HAS a window instead, for a refusal that names no parts (the menu said
 * open when it was read, and a window has closed since): those are the only parts that can close.
 */
export function closedInBasket(cart: CartLine[], items: MenuItem[], windowed = false): ClosedPart[] {
  const byId = new Map(items.map((i) => [i.id, i]));
  const shut = (x: { availableNow?: boolean; availabilityText?: string }): boolean => (windowed ? !!x.availabilityText : x.availableNow === false);
  const out: ClosedPart[] = [];
  for (const line of cart) {
    const item = byId.get(line.catalogItemId);
    if (!item) continue;
    if (shut(item)) out.push({ name: item.name, when: item.availabilityText ?? "" });
    for (const sel of line.options) {
      const group = (item.modifierGroups ?? []).find((g) => g.id === sel.groupId);
      for (const id of sel.optionIds) {
        const o = group?.options.find((x) => x.id === id);
        if (o && shut(o)) out.push({ name: item.name, optionName: o.name, when: o.availabilityText ?? "" });
      }
    }
  }
  return out;
}

/**
 * THE REFUSAL, NAMING WHAT (`item_unavailable`): "Lunch menu is available Mon–Fri 12:00–15:00." per part
 * (an option as "Cool box (Delivery)"), then what to do. An empty list still says what happened.
 */
export function unavailableSentence(list: ClosedPart[], locale?: string): string {
  const parts = list.map((u) => {
    const name = u.optionName ? `${u.optionName} (${u.name})` : u.name;
    return u.when ? t("{name} is available {when}.", { name, when: localWhen(u.when, locale) }) : t("{name} is not available right now.", { name });
  });
  return [...(parts.length ? parts : [t("Not available now")]), t("Remove it to send the rest, or order later.")].join(" ");
}

/**
 * The lines an item carries under its price: when it can be had (only while it cannot), the least it is
 * charged, and each automatic extra ("Night: +€2.00 between 22:00 and 06:00"). Billed-by-time rules are
 * the worker's to state on the estimate; the embed's basket cannot price those lines itself.
 */
export function itemNotes(item: MenuItem, currency: string, locale?: string): string[] {
  const out: string[] = [];
  if (item.availableNow === false) out.push(item.availabilityText ? t("Available {when}", { when: localWhen(item.availabilityText, locale) }) : t("Not available now"));
  const p = menuItemPricing(item);
  const money = (m: MoneyLike | undefined): string => {
    const cur = m?.currency || m?.currencyCode || currency;
    const minor = moneyMinorUnits(m, cur);
    return minor == null ? "" : formatMoney(minor, cur, locale);
  };
  if (!p.quote && p.minimum && money(p.minimum)) out.push(t("Minimum {amount}", { amount: money(p.minimum) }));
  for (const x of item.autoExtras ?? []) {
    const amount = money(x.extraPrice);
    if (!amount) continue;
    const span = /^(\d{2}:\d{2})–(\d{2}:\d{2})$/.exec(x.availabilityText ?? "");
    out.push(
      span
        ? t("{name}: +{amount} between {start} and {end}", { name: x.name, amount, start: span[1]!, end: span[2]! })
        : x.availabilityText
          ? t("{name}: +{amount} ({when})", { name: x.name, amount, when: localWhen(x.availabilityText, locale) })
          : t("{name}: +{amount} on every order", { name: x.name, amount }),
    );
  }
  return out;
}

export function listPrice(item: MenuItem, currency: string): { amount: number; currency: string; exact: boolean } | null {
  const bare: MenuItem = { ...item, autoExtras: [] };
  if (item.pricing) bare.pricing = { ...item.pricing, minimum: undefined };
  return cartLineAmount(bare, { catalogItemId: item.id, quantity: 1, options: [] }, currency);
}

/** The label a total wears: the bill, an estimate with a line still open, or the local sum (with its tax
 *  basis, `localTaxBasis`). Each is written out whole, so the i18n scanner sees every key. */
export function estimateLabel(e: BasketEstimate): string {
  if (e.source === "local") {
    if (!e.exact) return t("From");
    return e.taxBasis === "included" ? t("Estimated, tax included") : e.taxBasis === "excluded" ? t("Estimated, before tax") : t("Estimated");
  }
  return e.exact ? t("Total") : t("Estimate");
}

/** The basket bar's sentence, or "" when there is no number worth showing yet. */
export function estimateSentence(e: BasketEstimate, locale?: string): string {
  const amount = formatMoney(e.total, e.currency, locale);
  if (e.source === "local") {
    if (!e.exact) return "";
    return e.taxBasis === "included"
      ? t("Estimated, tax included: {amount}", { amount })
      : e.taxBasis === "excluded"
        ? t("Estimated, before tax: {amount}", { amount })
        : t("Estimated: {amount}", { amount });
  }
  if (e.exact) return t("Total: {amount}", { amount });
  // Nothing priced at all: "Estimate €0.00" would be a number nobody means.
  return e.lines.some((l) => l.exact) ? t("Estimate: {amount}", { amount }) : "";
}

// ── what a payment block says ──────────────────────────────────────────────────────────────────

export interface PaymentBlock {
  url: string;
  amountText: string;
  totalText?: string;
  kind: string;
}

/** The sentence for a create answer's `payment`, or null for a block that carries no https link. */
export function paymentSentence(p: unknown): { text: string; url: string; label: string } | null {
  if (!p || typeof p !== "object") return null;
  const b = p as Partial<PaymentBlock>;
  if (typeof b.url !== "string" || !/^https:\/\//.test(b.url) || typeof b.amountText !== "string") return null;
  const amount = b.amountText;
  const text =
    b.kind === "reservation_fee"
      ? t("A reservation fee of {amount} holds this.", { amount })
      : b.kind === "booking_fee"
        ? t("A booking fee of {amount} holds this.", { amount })
        : b.kind === "full"
          ? t("The total is {amount}.", { amount })
          : b.kind === "balance"
            ? t("The remaining {amount}.", { amount })
            : t("A deposit of {amount} (of {total}) confirms this.", { amount, total: b.totalText ?? amount });
  return { text, url: b.url, label: t("Pay {amount}", { amount }) };
}

// ── the pinned strip ───────────────────────────────────────────────────────────────────────────

export interface StripRow {
  id: string;
  title: string;
  status: string;
  urgent: boolean;
  due: string | null;
  /** The due date as the slider's compact card shows it ("Thu 1 Oct, 15:00 Lisbon time"). */
  dueShort: string | null;
  /** The visitor's own clock for it, when it reads differently from the card's zone: "(11:00 your time)". */
  dueLocal: string | null;
  assignee: string | null;
  progress: string | null;
  /**
   * The money row. `partial` (some money in, a balance left, drawn yellow) carries its sentence, the live
   * link for the balance when one was issued, and `rest` — no live link but money still due, so the card
   * offers "Pay the rest" through the renew door, which issues the balance. `paid` is drawn green.
   */
  pay:
    | { kind: "link"; url: string; label: string }
    | { kind: "renew" }
    | { kind: "paid" }
    | { kind: "partial"; text: string; link: { url: string; label: string } | null; rest: boolean }
    | null;
  /**
   * The card offers "Open". Since 2026-09-25 every task of the visitor's own conversation may be
   * opened, whoever made it and done or not, and the worker sends `viewable: true` on every card; only an
   * explicit `false` (a worker from before that ruling) hides it.
   */
  viewable: boolean;
  /** Done or cancelled: a card of the "Show previous" history, drawn marked. */
  done: boolean;
  /** The short number the visitor quotes; null for an older request. */
  reference: string | null;
  /** What it costs, as stored on the request; `tax` is the part inside the total. Null until it has a price. */
  price: { total: string; tax: string | null } | null;
  /** The team shares this one as it happens: time and distance so far, and where they are now. */
  live: { time: string | null; distance: string | null; at: { lat: number; lng: number } | null } | null;
}

/** "1 hr, 21 min" and "4.2 km": the browser's own words, so nothing here waits for a translation. */
function amountOf(n: number, unit: string, locale?: string, digits = 0): string {
  try {
    return new Intl.NumberFormat(locale, { style: "unit", unit, maximumFractionDigits: digits }).format(n);
  } catch {
    return `${n.toFixed(digits)} ${unit}`;
  }
}
export function timeText(seconds: number, locale?: string): string {
  const m = Math.floor(seconds / 60);
  if (m < 60) return amountOf(Math.max(1, m), "minute", locale);
  return [amountOf(Math.floor(m / 60), "hour", locale), ...(m % 60 ? [amountOf(m % 60, "minute", locale)] : [])].join(" ");
}
export const distanceText = (meters: number, locale?: string): string =>
  meters < 1000 ? amountOf(Math.round(meters), "meter", locale) : amountOf(meters / 1000, "kilometer", locale, 1);

/** The stored price, or null while a person still has to quote it. */
function priceOf(raw: unknown, locale?: string): StripRow["price"] {
  const p = raw && typeof raw === "object" ? (raw as Record<string, unknown>) : null;
  if (!p || p.needsQuote === true) return null;
  const currency = (typeof p.currency === "string" && p.currency) || (p.total as { currency?: string } | null)?.currency || "";
  const total = moneyMinorUnits(p.total, currency);
  if (total == null || !currency) return null;
  const tax = moneyMinorUnits(p.taxAmount, currency);
  return { total: formatMoney(total, currency, locale), tax: tax ? formatMoney(tax, currency, locale) : null };
}

/** What is shared live, only while it IS: a stopped tracking is history, not news. */
function liveOf(c: Record<string, unknown>, locale?: string): StripRow["live"] {
  const pin = c.liveLocation && typeof c.liveLocation === "object" ? (c.liveLocation as Record<string, unknown>) : null;
  if (!pin && c.isTrackingDistance !== true && c.isTrackingTime !== true) return null;
  const n = (v: unknown): number | null => (typeof v === "number" && Number.isFinite(v) ? v : null);
  const lat = n(pin?.lat), lng = n(pin?.lng);
  const secs = n(c.trackedDurationSeconds), meters = n(c.trackedDistanceMeters);
  return {
    time: secs && secs > 0 ? timeText(secs, locale) : null,
    distance: meters && meters > 0 ? distanceText(meters, locale) : null,
    at: lat !== null && lng !== null && Math.abs(lat) <= 90 && Math.abs(lng) <= 180 ? { lat, lng } : null,
  };
}

/** The statuses the strip reads as finished — the worker's `closed` list (`VISITOR_CLOSED_STATUSES`). */
export const DONE_STATUSES: ReadonlySet<string> = new Set(["completed", "done", "canceled", "cancelled"]);

const cents = (v: unknown): number | null => (typeof v === "number" && Number.isFinite(v) ? Math.round(v) : null);

/**
 * A card's `payment` as the strip's money row. The worker's `paymentState` decides first ('unpaid' |
 * 'partial' | 'paid'; `null` for refunded, cancelled and disputed, which keep today's row); a worker from
 * before it has only `status`, read as 'paid' or, with amounts, 'partially_paid'.
 */
function payRow(p: Record<string, unknown>, locale?: string): StripRow["pay"] {
  const has = "paymentState" in p;
  const state = has ? p.paymentState : p.status === "partially_paid" ? "partial" : null;
  if (state === "paid" || (state == null && p.status === "paid")) return { kind: "paid" };
  const link = typeof p.url === "string" && /^https:\/\//.test(p.url) ? { url: p.url, label: t("Pay {amount}", { amount: String(p.amountText ?? "") }) } : null;
  if (state === "partial") {
    const currency = typeof p.currency === "string" && p.currency ? p.currency : null;
    const paidC = cents(p.paidCents);
    const totalC = cents(p.totalCents);
    const dueC = cents(p.dueCents) ?? (paidC !== null && totalC !== null ? Math.max(0, totalC - paidC) : null);
    const money = (minor: number | null, text: unknown): string | null =>
      minor !== null && currency ? formatMoney(minor, currency, locale) : typeof text === "string" && text ? text : null;
    const paid = money(paidC, p.paidText);
    const total = totalC ? money(totalC, p.totalText) : typeof p.totalText === "string" && p.totalText ? p.totalText : null;
    const due = money(dueC, p.dueText);
    const text =
      paid && total && due
        ? t("Partially paid · {paid} of {total} · {due} left", { paid, total, due })
        : paid
          ? t("Partially paid · {paid} paid", { paid })
          : has
            ? t("Partially paid")
            : null;
    // An older worker's `partially_paid` with no amounts has nothing to say: today's row, below.
    if (text) return { kind: "partial", text, link, rest: !link && dueC !== null && dueC > 0 };
  }
  if (link) return { kind: "link", ...link };
  return p.expired === true ? { kind: "renew" } : null;
}

/**
 * The task list door's cards as strip rows: the four facts the chat links never drew, and the money.
 * `viewer` is the visitor's own zone (the browser's by default), which decides `dueLocal`.
 */
export function stripRows(tasks: unknown, locale?: string, viewer: string | null = viewerZone()): StripRow[] {
  if (!Array.isArray(tasks)) return [];
  const out: StripRow[] = [];
  for (const raw of tasks) {
    if (!raw || typeof raw !== "object") continue;
    const c = raw as Record<string, unknown>;
    if (typeof c.id !== "string") continue;
    // In the zone the card says it is kept in, named, with the visitor's own clock when it differs
    // (`zone-time.ts`); a card with no zone keeps the visitor's clock and says so.
    const when = dueText(c.dueAt, c.timeZone, locale, viewer);
    const progress = c.progress && typeof c.progress === "object" ? (c.progress as { content?: unknown }).content : null;
    const p = c.payment && typeof c.payment === "object" ? (c.payment as Record<string, unknown>) : null;
    const pay = p ? payRow(p, locale) : null;
    const done = typeof c.status === "string" && DONE_STATUSES.has(c.status);
    out.push({
      id: c.id,
      title: typeof c.title === "string" && c.title ? c.title : "…",
      status: typeof c.status === "string" ? c.status : "open",
      urgent: c.priority === "high" || c.priority === "urgent",
      due: when?.due ?? null,
      dueShort: when?.dueShort ?? null,
      dueLocal: when?.local ?? null,
      assignee: typeof c.assignedToName === "string" && c.assignedToName ? c.assignedToName : null,
      progress: typeof progress === "string" && progress.trim() ? progress.trim() : null,
      pay,
      viewable: c.viewable !== false,
      done,
      reference: typeof c.reference === "string" && c.reference ? c.reference : null,
      price: priceOf(c.pricing, locale),
      live: done ? null : liveOf(c, locale),
    });
  }
  return out;
}

// ── the card: opening hours ────────────────────────────────────────────────────────────────────

const DAY_ORDER = ["MONDAY", "TUESDAY", "WEDNESDAY", "THURSDAY", "FRIDAY", "SATURDAY", "SUNDAY"];

/** The week, Monday first, each day's periods as "08:00–13:00, 14:00–18:00"; closed days are omitted. */
export function weekRows(hours: unknown, locale?: string): Array<{ day: string; times: string }> {
  const h = hours as { periods?: Array<Record<string, unknown>> } | null;
  if (!h || !Array.isArray(h.periods)) return [];
  const rows: Array<{ day: string; times: string }> = [];
  DAY_ORDER.forEach((code, i) => {
    const times = h
      .periods!.filter((p) => String(p?.openDay ?? "").toUpperCase() === code && typeof p.openTime === "string" && typeof p.closeTime === "string")
      .map((p) => `${p.openTime}–${p.closeTime}`);
    if (!times.length) return;
    // 1 January 2024 was a Monday: the locale names the day, not us.
    let day = code.slice(0, 3);
    try {
      day = new Intl.DateTimeFormat(locale, { weekday: "long", timeZone: "UTC" }).format(new Date(Date.UTC(2024, 0, 1 + i)));
    } catch {
      /* the code is the answer */
    }
    rows.push({ day, times: times.join(", ") });
  });
  return rows;
}

// ── a public form, as fields to draw ───────────────────────────────────────────────────────────

export type FieldKind = "text" | "textarea" | "email" | "tel" | "url" | "number" | "date" | "time" | "datetime" | "range" | "place" | "select" | "multi" | "toggle" | "upload" | "note" | "fixed" | "duration" | "repeat" | "measure" | "color" | "code" | "group";

export interface FormField {
  id: string;
  label: string;
  type: string;
  kind: FieldKind;
  required: boolean;
  help?: string;
  placeholder?: string;
  options?: Array<{ value: string; label: string }>;
  value?: unknown;
  /** A `range` picked with times of day: `withTime: true` on a `date_range`, or a field still stored as
   *  `datetime_range`. The worker refuses a timed range whose ends carry no time. */
  withTime?: boolean;
  /** A number's unit, drawn inside its box: a currency's code, or `%`. */
  suffix?: string;
  /** The question can become required (`requiredIf`), so it is never tucked under "More details". */
  requiredIf?: boolean;
  /** A `measure`: how many sides (1 to 3), and the units allowed (none named: any word). */
  dims?: number;
  units?: string[];
  /** A `color` picked from the business's own list. */
  palette?: string[];
  /** A `group`'s fewest and most entries, and the questions asked for each. */
  min?: number;
  max?: number;
  fields?: FormField[];
  /** The template's `advanced` as it said it, true or false; absent when it said nothing. */
  advanced?: boolean;
}

const REFERENCE_TYPES = new Set(["team_member", "team_group", "asset", "catalog_item"]);
const UPLOADABLE = new Set(["image", "file"]);
/** One question, two spellings: the worker's `FIELD_TYPE_ALIASES` (`task-template-types.ts`), as stored forms still say them. */
export const FIELD_ALIASES: Record<string, string> = {
  select: "options",
  dropdown: "options",
  radio: "options",
  multiselect: "multi_options",
  multi_select: "multi_options",
  checkboxes: "multi_options",
  rich_text: "textarea",
  pdf: "file",
  qr: "barcode",
  rating: "scale",
  table: "repeatable_group",
  address: "location",
  datetime_range: "date_range",
};
/** What this panel can never take an answer for: the team asks. Any other name it has not heard of is a text box, as on the chat link. */
const ASKED_LATER = new Set(["video", "audio", "signature", "contact", "task_ref"]);
const KIND_OF: Record<string, FieldKind> = {
  text: "text",
  textarea: "textarea",
  email: "email",
  phone: "tel",
  url: "url",
  number: "number",
  decimal: "number",
  currency: "number",
  percentage: "number",
  scale: "number",
  date: "date",
  time: "time",
  datetime: "datetime",
  options: "select",
  multi_options: "multi",
  tags: "text",
  toggle: "toggle",
  // A place: the address, "Use my location" and coordinates (`fields-view.ts`), answered as `{address?, lat?, lng?}`.
  location: "place",
  duration: "duration",
  recurrence: "repeat",
  measurement: "measure",
  color: "color",
  barcode: "code",
  repeatable_group: "group",
};

/**
 * The public view of a template (`publicTemplateView` at the worker) as fields to draw, each question by its canonical
 * name. What cannot be answered here (a signature, a video, a group inside a group) is the "the team will ask you for
 * this" note, never a guessed input; a picture question is a picker where the owner allows pictures, and the note where not.
 */
export function formFields(template: unknown, uploads: boolean): FormField[] {
  const tpl = template as { sections?: Array<{ fields?: unknown[] }> } | null;
  return (tpl?.sections ?? []).flatMap((section) => fieldsOf(section.fields, uploads, false));
}

function fieldsOf(raw: unknown, uploads: boolean, nested: boolean): FormField[] {
  const out: FormField[] = [];
  for (const f of (Array.isArray(raw) ? raw : []) as Array<Record<string, unknown>>) {
    if (!f || typeof f.id !== "string" || typeof f.label !== "string") continue;
    const stored = (typeof f.type === "string" ? f.type : "text").trim().toLowerCase();
    const type = FIELD_ALIASES[stored] ?? stored;
    const options = Array.isArray(f.options)
      ? (f.options as Array<Record<string, unknown>>)
          .filter((o) => typeof o?.value === "string")
          .map((o) => ({ value: o.value as string, label: typeof o.label === "string" ? o.label : (o.value as string) }))
      : undefined;
    // A date range: two days, or two dates with times. `datetime_range` is the Overblast app's word for
    // the second, which the worker keeps as `date_range` with `withTime`.
    const range = type === "date_range";
    const withTime = range && (f.withTime === true || stored === "datetime_range");
    const words = (v: unknown): string[] => (Array.isArray(v) ? v.filter((x): x is string => typeof x === "string" && !!x) : []);
    const inner = type === "repeatable_group" && !nested ? fieldsOf(f.fields, uploads, true) : [];
    let kind: FieldKind;
    if (f.readOnly === true || (f.bind as { mode?: unknown } | undefined)?.mode === "fixed") kind = "fixed";
    else if (range && f.provideLater !== true) kind = "range";
    else if (UPLOADABLE.has(type)) kind = uploads ? "upload" : "note";
    else if (f.provideLater === true || ASKED_LATER.has(type)) kind = "note";
    else if (REFERENCE_TYPES.has(type)) kind = options?.length ? "select" : "note";
    else if (type === "repeatable_group") kind = inner.length ? "group" : "note";
    else kind = KIND_OF[type] ?? "text";
    // The unit inside a number's box: a currency's code (the field's `currency`, or `format` as the chat
    // link reads it), or `%`.
    const code = type === "currency" ? [f.currency, f.format].find((x): x is string => typeof x === "string" && !!x.trim()) : undefined;
    const suffix = type === "percentage" ? "%" : code?.trim().toUpperCase();
    const dims = typeof f.dims === "number" && f.dims >= 1 && f.dims <= 3 ? Math.trunc(f.dims) : 1;
    out.push({
      id: f.id,
      label: f.label,
      type,
      kind,
      required: f.required === true && f.provideLater !== true,
      ...(typeof f.help === "string" ? { help: f.help } : {}),
      ...(typeof f.placeholder === "string" ? { placeholder: f.placeholder } : {}),
      ...(options ? { options } : {}),
      ...(f.default !== undefined ? { value: f.default } : {}),
      ...(withTime ? { withTime } : {}),
      ...(suffix && kind === "number" ? { suffix } : {}),
      ...(kind === "measure" ? { dims, units: words(f.units) } : {}),
      ...(kind === "color" ? { palette: words(f.palette) } : {}),
      ...(kind === "group" ? { fields: inner } : {}),
      ...(kind === "group" && typeof f.min === "number" ? { min: f.min } : {}),
      ...(kind === "group" && typeof f.max === "number" ? { max: f.max } : {}),
      ...(f.requiredIf ? { requiredIf: true } : {}),
      ...(typeof f.advanced === "boolean" ? { advanced: f.advanced } : {}),
    });
  }
  return out;
}

/**
 * A range's answer from its two inputs: `{start, end}`, full ISO timestamps as the worker's
 * `date_range` wants them. A day is its midnight in the visitor's own clock; a date-time input is read in
 * that clock too. Undefined until both ends are given, so a half-filled range counts as unanswered.
 */
export function rangeAnswer(startRaw: string, endRaw: string, withTime: boolean): { start: string; end: string } | undefined {
  const stamp = (raw: string): string | undefined => {
    const v = raw.trim();
    if (!v) return undefined;
    if (!withTime && !/^\d{4}-\d{2}-\d{2}$/.test(v)) return undefined;
    const d = new Date(withTime ? v : `${v}T00:00`);
    return Number.isNaN(d.getTime()) ? undefined : d.toISOString();
  };
  const start = stamp(startRaw);
  const end = stamp(endRaw);
  return start && end ? { start, end } : undefined;
}

/** How many questions a form shows before its optional rest is tucked under "More details". */
export const SHOWN_FIELDS = 5;

/**
 * Which questions go under "More details" (the chat link's `tuckedFields`, overblast-site
 * `public/js/chat-fields.js`). A template that marks its questions `advanced` is
 * followed: exactly those, even one. A template with no flag anywhere keeps the long-form rule: none on
 * a short form, otherwise the optional ones past the first `SHOWN_FIELDS`, and one tucked question is not
 * worth a disclosure. Either way a required question, or one that can become required, always shows.
 * Nothing is removed, only tucked away.
 */
export function tuckedFields(fields: Array<{ id: string; required?: boolean; requiredIf?: unknown; advanced?: boolean }>): string[] {
  if (fields.some((f) => typeof f.advanced === "boolean")) {
    return fields.filter((f) => f.advanced === true && !f.required && !f.requiredIf).map((f) => f.id);
  }
  if (fields.length <= SHOWN_FIELDS) return [];
  const out: string[] = [];
  let shown = 0;
  for (const f of fields) {
    if (f.required || f.requiredIf || shown < SHOWN_FIELDS) shown++;
    else out.push(f.id);
  }
  return out.length > 1 ? out : [];
}

/** The first required question left empty, as its label, or null. A yes/no question is never empty: left alone, it is a no. */
export function firstMissing(fields: FormField[], answers: Record<string, unknown>): string | null {
  for (const f of fields) {
    if (!f.required || f.kind === "note" || f.kind === "fixed" || f.kind === "toggle") continue;
    const v = answers[f.id];
    const empty = v === undefined || v === null || v === "" || (Array.isArray(v) && v.length === 0);
    if (empty) return f.label;
  }
  return null;
}

/** What a free-time search books: the one resource question answered on the form, or null. */
export function slotResource(fields: FormField[], answers: Record<string, unknown>): { assetId?: string; groupId?: string; memberId?: string } | null {
  for (const f of fields) {
    const v = answers[f.id] ?? f.value;
    const id = Array.isArray(v) ? v[0] : v;
    if (typeof id !== "string" || !id) continue;
    if (f.type === "asset") return { assetId: id };
    if (f.type === "team_group") return { groupId: id };
    if (f.type === "team_member") return { memberId: id };
  }
  return null;
}

export interface FormBooking {
  unit: "minutes" | "days" | "nights";
  value: number;
}
export function bookingOf(template: unknown): FormBooking | null {
  const l = (template as { booking?: { length?: { unit?: unknown; value?: unknown } } } | null)?.booking?.length;
  if (!l || (l.unit !== "minutes" && l.unit !== "days" && l.unit !== "nights")) return null;
  return { unit: l.unit, value: typeof l.value === "number" && l.value > 0 ? l.value : 1 };
}

/**
 * What a free-time search asks. A form that books needs nobody to name a thing: the people, the length and the chosen one
 * travel when they are answered (`which` also as `assetId`, the name every worker reads; "any" is no choice). Any other form
 * needs its one resource, or there is nothing to ask: null. `missing` is a question to answer first.
 */
export function slotQuery(fields: FormField[], answers: Record<string, unknown>, booking: FormBooking | null): { query: Record<string, string> } | { missing: string } | null {
  const one = slotResource(fields, answers);
  if (!booking) return one ? { query: one as Record<string, string> } : null;
  const given = (id: string): string => {
    const v = answers[id];
    return v === undefined || v === null ? "" : String(v);
  };
  const query: Record<string, string> = { ...(one as Record<string, string> | null) };
  for (const id of ["people", "length"]) {
    const f = fields.find((x) => x.id === id);
    if (!f) continue;
    const v = given(id);
    if (!v && f.required) return { missing: f.label };
    if (v) query[id] = v;
  }
  if (booking.unit === "minutes") query.durationMinutes = query.length ?? String(booking.value);
  const which = given("which");
  if (which && which !== "any") {
    query.which = which;
    query.assetId ??= which;
  }
  return { query };
}

/** Can this form look up free times at all? A date question, and either a form that books or a resource question. */
export const asksForTimes = (fields: FormField[], booking: FormBooking | null): boolean =>
  !!slotField(fields) && (!!booking || fields.some((f) => (f.type === "asset" || f.type === "team_group" || f.type === "team_member") && f.kind !== "note" && (f.kind !== "fixed" || !!f.value)));

/** What a create answer means to the visitor: the sentence, and the number to quote. */
export function filedSentence(body: Record<string, unknown>): { state: "draft" | "booked" | "sent"; text: string; reference: string | null } {
  const todo = (body.todo && typeof body.todo === "object" ? body.todo : {}) as { status?: unknown; reference?: unknown };
  const ref = typeof body.reference === "string" && body.reference ? body.reference : todo.reference;
  const reference = typeof ref === "string" && ref ? ref : null;
  if (todo.status === "draft") return { state: "draft", text: t("Kept as a draft. The team will ask you for the rest."), reference };
  if (body.booked === true) return { state: "booked", text: body.payment ? t("Your time is reserved. Pay to keep it.") : t("It is booked."), reference };
  return { state: "sent", text: t("Sent. The team will pick it up shortly."), reference };
}

/** The question a chosen free time fills: the first date-and-time one, else the first date one. */
export function slotField(fields: FormField[]): FormField | null {
  return fields.find((f) => f.kind === "datetime") ?? fields.find((f) => f.kind === "date") ?? null;
}

/** An ISO instant as a `datetime-local` / `date` input value in the visitor's own clock. */
export function localInputValue(iso: string, kind: "datetime" | "date"): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "";
  const pad = (n: number) => String(n).padStart(2, "0");
  const date = `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
  return kind === "date" ? date : `${date}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

// ── history ────────────────────────────────────────────────────────────────────────────────────

export interface LineAttachment {
  url: string;
  type: string;
  /** A voice note's length, as its recorder declared it. */
  durationMs?: number;
}

export interface ThreadLine {
  id: string;
  who: "visitor" | "agent" | "team";
  text: string;
  at?: string | null;
  /** Pictures (and a team member's files) on the line (website chat phase 5): `https:` only, ≤ 4. */
  attachments?: LineAttachment[];
}

/** A line's attachments as the history door answers them, re-typed: `https:` URLs only, at most four. */
export function lineAttachments(raw: unknown): LineAttachment[] {
  if (!Array.isArray(raw)) return [];
  const out: LineAttachment[] = [];
  for (const a of raw) {
    const url = (a as { url?: unknown } | null)?.url;
    const type = (a as { type?: unknown } | null)?.type;
    const ms = (a as { durationMs?: unknown } | null)?.durationMs;
    if (typeof url === "string" && /^https:\/\//.test(url) && out.length < 4) {
      out.push({ url, type: typeof type === "string" ? type : "file", ...(type === "audio" && typeof ms === "number" && ms > 0 ? { durationMs: ms } : {}) });
    }
  }
  return out;
}

/** The history door's lines, re-typed, minus the team lines the reply poll already drew (marked seen). */
export function newHistory(lines: unknown, teamShown: Set<string>): ThreadLine[] {
  if (!Array.isArray(lines)) return [];
  const out: ThreadLine[] = [];
  for (const raw of lines) {
    const l = raw as Partial<ThreadLine> | null;
    if (!l || typeof l.text !== "string") continue;
    const attachments = lineAttachments(l.attachments);
    // A picture with no words is a line (the transcript door takes one).
    if (!l.text.trim() && !attachments.length) continue;
    if (l.who !== "visitor" && l.who !== "agent" && l.who !== "team") continue;
    const id = typeof l.id === "string" ? l.id : "";
    if (l.who === "team") {
      const key = id || `${l.at ?? ""}:${l.text}`;
      if (teamShown.has(key)) continue;
      teamShown.add(key);
    }
    out.push({ id, who: l.who, text: l.text, ...(typeof l.at === "string" ? { at: l.at } : {}), ...(attachments.length ? { attachments } : {}) });
  }
  return out;
}

// ── a picture in the chat (website chat phase 5) ───────────────────────────────────────────────

/** The upload door's own list. `image/svg+xml` is never on it: a document that can carry script. */
export const PICTURE_TYPES = ["image/png", "image/jpeg", "image/gif", "image/webp", "image/heic", "image/heif", "image/avif"] as const;
/** The upload door's limit, refused here too so five megabytes of base64 never leave for a 413. */
export const PICTURE_MAX_BYTES = 5 * 1024 * 1024;

const BY_EXTENSION: Record<string, string> = {
  png: "image/png",
  jpg: "image/jpeg",
  jpeg: "image/jpeg",
  gif: "image/gif",
  webp: "image/webp",
  heic: "image/heic",
  heif: "image/heif",
  avif: "image/avif",
};

/**
 * The type a picture is sent as: the browser's own, or (a HEIC from a phone often comes with none) the
 * one its extension names. `image/jpg` is the JPEG it means. Anything else answers "", which is refused.
 */
export function pictureType(file: { name: string; type: string }): string {
  const declared = (file.type || "").toLowerCase().split(";")[0]!.trim();
  const type = declared === "image/jpg" ? "image/jpeg" : declared;
  if ((PICTURE_TYPES as readonly string[]).includes(type)) return type;
  if (declared) return "";
  return BY_EXTENSION[(file.name.split(".").pop() ?? "").toLowerCase()] ?? "";
}

export type PictureRefusal = "dot_file" | "not_image" | "too_large" | "empty_file";

/** Why this file is not sent, before a byte is read (the upload door's own codes), or null. */
export function pictureRefusal(file: { name: string; type: string; size: number }): PictureRefusal | null {
  const base = file.name.split(/[\\/]/).pop() ?? "";
  if (base.startsWith(".")) return "dot_file";
  if (!pictureType(file)) return "not_image";
  if (file.size <= 0) return "empty_file";
  if (file.size > PICTURE_MAX_BYTES) return "too_large";
  return null;
}

/**
 * What the MODEL is told when a picture rides a question. Text only: the embed's brain takes a string
 * (`Brain.ask`), so it cannot see the picture, and it must not pretend to. The team can, in the
 * conversation. English on purpose, like every other line of the run's context.
 */
export function pictureNote(filename: string): string {
  const name = filename.replace(/["\n\r]/g, "").slice(0, 80) || "picture";
  return `(The visitor sent a picture, "${name}", with this message. You cannot see pictures; the team sees it in the conversation, so say they will look at it if it matters.)`;
}

// ── the business's logo (website chat phase 5) ─────────────────────────────────────────────────

/**
 * The logo the header and the card draw: the visitor door's `info.business.branding.primaryLogoUrl` (the
 * chat links' own card field, signed from `kb://` by the worker). An `https:` address only, or null —
 * and null means no element at all. The app card carries no brand today; if it ever does, it goes here.
 */
export function logoOf(info: unknown): string | null {
  const business = (info as { business?: { branding?: { primaryLogoUrl?: unknown } } } | null)?.business;
  const url = business?.branding?.primaryLogoUrl;
  if (typeof url !== "string" || url.length > 2048) return null;
  try {
    return new URL(url).protocol === "https:" ? url : null;
  } catch {
    return null;
  }
}

/**
 * THE ONE KIND OF PAGE "Open" MAY OPEN: the visitor's own view on overblast.app, as the worker's
 * view-link door answers it. Anything else the door might say is not opened.
 */
export function taskViewUrl(value: unknown): string | null {
  if (typeof value !== "string") return null;
  try {
    const u = new URL(value);
    return u.protocol === "https:" && u.hostname === "overblast.app" && u.pathname.startsWith("/share/") && u.pathname.length > "/share/".length ? u.href : null;
  } catch {
    return null;
  }
}

/** A question's label inside a sentence: "How many people?" ends the sentence once, not twice. */
export const inSentence = (label: string): string => label.replace(/[\s?？؟:：.*]+$/u, "") || label;
