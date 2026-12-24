/**
 * THE BILLING-RULE FIXTURES, run against the embed's basket.
 *
 * Each case is set up the way the embed meets it: the public menu the worker's `/pricing-items` would send
 * at the case's moment (each item's `pricing`, and `availableNow` / `availabilityText` / `automatic` read
 * on the business's clock), through `readMenu`. What the basket would know of the job (`JobDimensions`) is
 * worked out from the case's timing the worker's way (`pricingDimensionsOf`, below). Then `cartLineAmount`
 * must come to each line of the card, and the refusal case must be named, not priced.
 */
import { existsSync, readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

import {
  closedInBasket,
  estimateRefusal,
  itemNotes,
  listPrice,
  localEstimate,
  localWhen,
  readMenu,
  unavailableSentence,
  cartLineAmount,
  cartTotals,
  withWindows,
  type CartLine,
  type JobDimensions,
  type MenuItem,
} from "../../embed/src/visitor/model.js";

type Money = { amount: number; currency: string };
type Window = { daysOfWeek?: number[]; startTime?: string; endTime?: string };
interface RawItem {
  id: string;
  name: string;
  pricingType?: string;
  pricing: Record<string, unknown>;
  availability?: Window;
  modifierGroups?: Array<{ id: string; name: string; minSelect: number; maxSelect: number; availability?: Window; options: Array<{ id: string; name: string; extraPrice?: Money; automatic?: boolean; availability?: Window }> }>;
  taxRate?: number;
  taxInclusive?: boolean;
}
interface RulesCase {
  id: string;
  title: string;
  business?: { timeZone?: string; origin?: { lat: number; lng: number } };
  at?: string;
  enforceAvailability?: boolean;
  dimensions?: { durationMinutes: number | null; distanceKm: number | null };
  timing?: { dateTime?: string; endDateTime?: string; locationLatLng?: string; endLocationLatLng?: string };
  catalog: { defaultCurrency: string; defaultTaxRate?: number; defaultTaxInclusive?: boolean; sections: Array<{ id?: string; name: string; items: RawItem[] }> };
  lines: Array<{ catalogItemId: string; quantity?: number; selectedModifiers?: CartLine["options"] }>;
  expect: { refusal: string } | { currency: string; needsQuote: boolean; items: Array<{ catalogItemId: string; status: string; totalPrice: number }>; total: number };
}

function fixtureUrl(): URL | null {
  const ours = new URL("../../../../fixtures/money-rules.v1.json", import.meta.url);
  if (existsSync(ours)) return ours;
  const dir = process.env.MOLTWORKER_DIR;
  const theirs = dir ? new URL(`file://${dir.replace(/\/$/, "")}/fixtures/money-rules.v1.json`) : new URL("../../../../../server/fixtures/money-rules.v1.json", import.meta.url);
  return existsSync(theirs) ? theirs : null;
}
const URL_ = fixtureUrl();
const RULES = URL_ ? (JSON.parse(readFileSync(URL_, "utf8")) as { version: number; cases: RulesCase[] }) : { version: 0, cases: [] };

// ── The worker's clock and measurements, as the fixtures assume them ──────────────────────────────

function wall(ms: number, zone?: string): { y: number; m: number; d: number; day: number; minute: number } {
  const parts = Object.fromEntries(
    new Intl.DateTimeFormat("en-US", { timeZone: zone || "UTC", year: "numeric", month: "numeric", day: "numeric", hour: "numeric", minute: "numeric", hourCycle: "h23" })
      .formatToParts(new Date(ms))
      .map((p) => [p.type, p.value]),
  );
  const y = +parts.year!, m = +parts.month!, d = +parts.day!;
  return { y, m, d, day: new Date(Date.UTC(y, m - 1, d)).getUTCDay(), minute: +parts.hour! * 60 + +parts.minute! };
}
const hm = (t?: string): number | null => (typeof t === "string" && /^\d{2}:\d{2}$/.test(t) ? +t.slice(0, 2) * 60 + +t.slice(3) : null);

/** The worker's `insideTimeWindow`: end exclusive, a wrap past midnight belonging to the day it started. */
function inside(w: Window | undefined, ms: number, zone?: string): boolean {
  if (!w) return true;
  const days = w.daysOfWeek?.length ? new Set(w.daysOfWeek) : null;
  if (!days && hm(w.startTime) === null && hm(w.endTime) === null) return true;
  const start = hm(w.startTime) ?? 0;
  const end = hm(w.endTime) ?? 1440;
  const c = wall(ms, zone);
  const on = (d: number) => !days || days.has(d);
  if (start < end) return on(c.day) && c.minute >= start && c.minute < end;
  if (c.minute >= start) return on(c.day);
  return c.minute < end && on((c.day + 6) % 7);
}
const DAY = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
function describeWindow(w: Window): string {
  const days = [...(w.daysOfWeek ?? [])].sort();
  const run = days.length >= 3 && days.every((d, i) => !i || d === days[i - 1]! + 1);
  const dayText = !days.length ? "" : run ? `${DAY[days[0]!]}–${DAY[days[days.length - 1]!]}` : days.map((d) => DAY[d]).join(", ");
  const times = w.startTime || w.endTime ? `${w.startTime ?? "00:00"}–${w.endTime ?? "24:00"}` : "";
  return [dayText, times].filter(Boolean).join(" ");
}

/** The public menu at the case's moment, as the worker's `listPublicPricingItems` answers it. */
function publicMenu(c: RulesCase): Record<string, unknown> {
  const at = c.at ? Date.parse(c.at) : Date.now();
  const zone = c.business?.timeZone;
  return {
    currency: c.catalog.defaultCurrency,
    ordering: true,
    items: c.catalog.sections.flatMap((s) =>
      s.items.map((i) => ({
        id: i.id,
        name: i.name,
        section: s.name,
        pricingType: "custom",
        price: null,
        pricing: i.pricing,
        taxRate: i.taxRate ?? c.catalog.defaultTaxRate ?? 0,
        taxInclusive: i.taxInclusive ?? c.catalog.defaultTaxInclusive ?? false,
        availableNow: inside(i.availability, at, zone),
        ...(i.availability ? { availability: i.availability, availabilityText: describeWindow(i.availability) } : {}),
        ...(i.modifierGroups
          ? {
              modifierGroups: i.modifierGroups.map((g) => ({
                id: g.id,
                name: g.name,
                minSelect: g.minSelect,
                maxSelect: g.maxSelect,
                availableNow: inside(g.availability, at, zone),
                options: g.options.map((o) => ({
                  id: o.id,
                  name: o.name,
                  ...(o.extraPrice ? { extraPrice: o.extraPrice } : {}),
                  availableNow: inside(o.availability, at, zone),
                  ...(o.automatic ? { automatic: true } : {}),
                  ...(o.availability ? { availabilityText: describeWindow(o.availability) } : {}),
                })),
              })),
            }
          : {}),
      })),
    ),
  };
}

const haversine = (a: { lat: number; lng: number }, b: { lat: number; lng: number }): number => {
  const r = (x: number) => (x * Math.PI) / 180;
  const h = Math.sin(r(b.lat - a.lat) / 2) ** 2 + Math.cos(r(a.lat)) * Math.cos(r(b.lat)) * Math.sin(r(b.lng - a.lng) / 2) ** 2;
  return 2 * 6371.0088 * Math.asin(Math.min(1, Math.sqrt(h)));
};
const latLng = (s?: string) => (s ? { lat: +s.split(",")[0]!, lng: +s.split(",")[1]! } : null);

/** The worker's `pricingDimensionsOf` for the case: a timing is measured, `dimensions` are given. */
function dimsOf(c: RulesCase): JobDimensions {
  if (c.dimensions) return c.dimensions;
  const t = c.timing ?? {};
  const zone = c.business?.timeZone;
  const origin = c.business?.origin ?? null;
  const start = latLng(t.locationLatLng);
  const end = latLng(t.endLocationLatLng);
  let distanceKm = start && end ? haversine(start, end) : null;
  if (distanceKm == null && !start && end && origin) distanceKm = haversine(origin, end);
  const where = end ?? start;
  const dayNo = (iso: string) => {
    const w = wall(Date.parse(iso), zone);
    return Math.round(Date.UTC(w.y, w.m - 1, w.d) / 86400000);
  };
  return {
    durationMinutes: t.dateTime && t.endDateTime ? (Date.parse(t.endDateTime) - Date.parse(t.dateTime)) / 60000 : null,
    distanceKm,
    nights: t.dateTime && t.endDateTime ? Math.max(0, dayNo(t.endDateTime) - dayNo(t.dateTime)) : null,
    distanceFromBusinessKm: origin && where ? haversine(origin, where) : null,
  };
}

const cartOf = (c: RulesCase): CartLine[] => c.lines.map((l) => ({ catalogItemId: l.catalogItemId, quantity: l.quantity ?? 1, options: l.selectedModifiers ?? [] }));

describe.skipIf(!URL_)("fixtures/money-rules.v1.json, against the embed", () => {
  it("is version 1, with cards and one refusal", () => {
    expect(RULES.version).toBe(1);
    expect(RULES.cases.filter((c) => "refusal" in c.expect).map((c) => (c.expect as { refusal: string }).refusal)).toEqual(["item_unavailable"]);
  });

  for (const c of RULES.cases) {
    const menu = readMenu(publicMenu(c));
    const cart = cartOf(c);
    const want = c.expect;
    if ("refusal" in want) {
      it(`${c.id}: the menu says it is closed, and the basket names it before Send`, () => {
        const closed = closedInBasket(cart, menu.items);
        expect(closed.length).toBe(1);
        const window = c.catalog.sections[0]!.items[0]!.availability!;
        expect(closed[0]).toEqual({ name: c.catalog.sections[0]!.items[0]!.name, when: describeWindow(window) });
        expect(unavailableSentence(closed, "en-US")).toBe(`${closed[0]!.name} is available ${describeWindow(window)}. Remove it to send the rest, or order later.`);
        // The estimate door's own refusal carries the worker's names, and has no figure.
        const e = estimateRefusal({ code: "item_unavailable", error: "x", unavailable: [{ catalogItemId: "lunch", name: "Lunch menu", when: "Mon–Fri 12:00–15:00", availability: window }] }, cart, "eur")!;
        expect(e.exact).toBe(false);
        expect(e.unavailable).toEqual([{ name: "Lunch menu", when: "Mon–Fri 12:00–15:00" }]);
      });
      continue;
    }
    it(`${c.id}: every line comes to the worker's card`, () => {
      const dims = dimsOf(c);
      const byId = new Map(menu.items.map((i) => [i.id, i]));
      const lines = cart.map((l) => cartLineAmount(byId.get(l.catalogItemId), l, c.catalog.defaultCurrency, dims));
      expect(lines.map((l) => l?.exact)).toEqual(want.items.map(() => true));
      expect(lines.map((l) => l?.amount)).toEqual(want.items.map((i) => i.totalPrice));
      expect(lines.map((l) => l?.currency.toLowerCase())).toEqual(want.items.map(() => want.currency));
      const sum = cartTotals(menu.items, cart, c.catalog.defaultCurrency, dims);
      expect([sum.amount, sum.exact, sum.mixed]).toEqual([want.items.reduce((a, i) => a + i.totalPrice, 0), true, false]);
      expect(localEstimate(menu.items, cart, c.catalog.defaultCurrency, dims).exact).toBe(true);
    });
    it(`${c.id}: without the job's time and distance the embed's basket is a starting figure, never a price`, () => {
      const metered = c.catalog.sections.some((s) => s.items.some((i) => i.pricing.per_time || i.pricing.per_distance));
      const local = localEstimate(menu.items, cart, c.catalog.defaultCurrency);
      expect(local.exact).toBe(!metered);
      if (!metered) expect(local.total).toBe(want.total);
    });
  }
});

// ── The menu's side of it ────────────────────────────────────────────────────────────────────────

const eur = (amount: number): Money => ({ amount, currency: "eur" });
const RIDE = {
  id: "ride",
  name: "Ride",
  section: "Rides",
  pricingType: "fixed",
  price: null,
  pricing: { fixed: { amount: eur(300) }, minimum: eur(500) },
  availableNow: true,
  modifierGroups: [
    { id: "rates", name: "Rates", minSelect: 0, maxSelect: 1, availableNow: true, options: [
      { id: "n", name: "Night", automatic: true, extraPrice: eur(200), availableNow: true, availabilityText: "22:00–06:00" },
      { id: "w", name: "Weekend", automatic: true, extraPrice: eur(300), availableNow: false, availabilityText: "Sat, Sun" },
    ] },
    { id: "size", name: "Car", minSelect: 1, maxSelect: 1, availableNow: true, options: [
      { id: "std", name: "Standard", isDefault: true, availableNow: true },
      { id: "van", name: "Van", extraPrice: eur(500), isDefault: true, availableNow: false, availabilityText: "Mon–Fri 08:00–18:00" },
    ] },
    { id: "lunch", name: "Lunch box", minSelect: 1, maxSelect: 1, availableNow: false, options: [{ id: "box", name: "Box", availableNow: true }] },
  ],
} as unknown as MenuItem;

describe("windows, minimums and automatic extras on the embed's menu", () => {
  const [ride] = readMenu({ items: [RIDE] }).items;

  it("an automatic option leaves its group: a note, never a pick, and in the sum only while it applies", () => {
    expect(ride!.modifierGroups!.map((g) => g.id)).toEqual(["size", "lunch"]);
    expect(ride!.autoExtras!.map((x) => [x.name, x.availableNow])).toEqual([["Night", true], ["Weekend", false]]);
    expect(itemNotes(ride!, "eur", "en-US")).toEqual(["Minimum €5.00", "Night: +€2.00 between 22:00 and 06:00", "Weekend: +€3.00 (Sat, Sun)"]);
    // €3.00 topped up to the €5.00 minimum, then the night rate, times two.
    expect(cartLineAmount(ride, { catalogItemId: "ride", quantity: 2, options: [{ groupId: "size", optionIds: ["std"] }] }, "eur")).toEqual({ amount: 1400, currency: "eur", exact: true });
    expect(listPrice(ride!, "eur")).toEqual({ amount: 300, currency: "eur", exact: true });
    expect(withWindows(ride!)).toEqual(ride);
  });

  it("a closed option is never pre-selected, and a closed group asks nothing", () => {
    const size = ride!.modifierGroups!.find((g) => g.id === "size")!;
    expect(size.options.find((o) => o.id === "van")!.isDefault).toBeUndefined();
    expect(size.options.find((o) => o.id === "std")!.isDefault).toBe(true);
    const lunch = ride!.modifierGroups!.find((g) => g.id === "lunch")!;
    expect(lunch.minSelect).toBe(0);
    expect(lunch.options[0]!.availableNow).toBe(false);
    const cart: CartLine[] = [{ catalogItemId: "ride", quantity: 1, options: [{ groupId: "size", optionIds: ["van"] }] }];
    expect(unavailableSentence(closedInBasket(cart, [ride!]), "en-US")).toBe("Van (Ride) is available Mon–Fri 08:00–18:00. Remove it to send the rest, or order later.");
  });

  it("an item outside its window says when, in the visitor's language", () => {
    const [lunch] = readMenu({ items: [{ id: "l", name: "Lunch", pricingType: "fixed", price: eur(1250), availableNow: false, availabilityText: "Mon–Fri 12:00–15:00" }] }).items;
    expect(itemNotes(lunch!, "eur", "en-US")).toEqual(["Available Mon–Fri 12:00–15:00"]);
    expect(localWhen("Mon–Fri 12:00–15:00", "de-DE")).toMatch(/^Mo\.?–Fr\.? 12:00–15:00$/);
    expect(localWhen("Sat, Sun", "pt-PT")).not.toMatch(/Sat|Sun/);
    // With no names from the worker, the basket's windowed parts stand in.
    expect(closedInBasket([{ catalogItemId: "l", quantity: 1, options: [] }], [{ ...lunch!, availableNow: true }], true)).toEqual([{ name: "Lunch", when: "Mon–Fri 12:00–15:00" }]);
    // An item from an older worker says nothing about windows: open.
    expect(readMenu({ items: [{ id: "o", name: "Old", pricingType: "free", price: null }] }).items[0]!.availableNow).toBe(true);
  });

  it("a minimum that will not read makes the item a quote, as the worker prices it", () => {
    const [q] = readMenu({ items: [{ id: "q", name: "Q", pricingType: "fixed", price: null, pricing: { fixed: { amount: eur(100) }, minimum: { value: 5 } } }] }).items;
    expect(cartLineAmount(q, { catalogItemId: "q", quantity: 1, options: [] }, "eur")).toBeNull();
  });

  it("time and distance: stepped up, then raised to the minimum quantity", () => {
    const hourly = (extra: Record<string, unknown>) => ({ id: "h", name: "H", pricingType: "per_hour", price: null, section: "", pricing: { per_time: { timeUnit: "hour", unitPrice: eur(1000), ...extra } } }) as MenuItem;
    const at = (extra: Record<string, unknown>, minutes: number) => cartLineAmount(hourly(extra), { catalogItemId: "h", quantity: 1, options: [] }, "eur", { durationMinutes: minutes })!.amount;
    expect(at({}, 61)).toBe(1017);
    expect(at({ roundUp: "15min" }, 61)).toBe(1250);
    expect(at({ roundUp: "hour", minimumQuantity: 3 }, 61)).toBe(3000);
    const km = { id: "k", name: "K", pricingType: "per_km", price: null, section: "", pricing: { per_distance: { unit: "km", unitPrice: eur(100), roundUp: "mile" } } } as MenuItem;
    expect(cartLineAmount(km, { catalogItemId: "k", quantity: 1, options: [] }, "eur", { distanceKm: 2 })!.amount).toBe(322);
  });
});
