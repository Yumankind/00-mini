/**
 * ONE GENERIC CARD, driven by what a tool ANSWERED: a heading (what kind of thing this is), an optional
 * title, up to four rows of a label and a value, "+N more", and at most one link. The price list, the
 * free times, a request that was just filed and what it costs, the visitor's own requests, a form — each
 * is a few lines below that turn a workspace door's JSON (`overblast/tools.ts::resultOf` hands the model
 * the worker's own body, as JSON) into that one shape. Drawing is `chat/cards.ts`; this file is pure, so
 * every shape is a test.
 *
 * AN ITEM OF THE PRICE LIST OPENS: its row carries the item's id, and pressing it shows
 * the item's own page in the visitor's screens (`visitor/ui.ts::openItem`): pictures, options, Add.
 *
 * WHAT A CARD NEVER DOES: press anything by itself, or carry a link that is not `https:` or a same-origin page. A card is the answer made easier to read; the agent's own
 * words still come underneath it, and nothing is remembered in the parked transcript but those words.
 *
 * A shape it does not recognise is NO CARD, never a guess: an answer the model is about to describe in
 * words is better with no card than with a wrong one.
 */

import { t } from "../../../src/i18n/i18n.js";
import { taxName, moneyNumber } from "../tax-name.js";
import { pickItems } from "./items-pick.js";
import { wholePrice } from "../price-per.js";

export interface CardRow {
  label: string;
  value?: string;
  /** An item of the price list: what the card opens, its picture (`https:` only) and a line about it. */
  id?: string;
  photo?: string;
  text?: string;
}

/** The turn a card belongs to: what was asked, and the answer once it is whole. */
export interface Said {
  question: string;
  answer: string;
}

export interface CardLink {
  href: string;
  label: string;
  /** A sentence above the link (what a payment is for). */
  text?: string;
}

export interface Card {
  kind: "items" | "slots" | "request" | "requests" | "form" | "report";
  heading: string;
  title?: string;
  rows: CardRow[];
  /** How many rows were left out. */
  more: number;
  link?: CardLink;
  /** It really is with the business: the card wears the small tick. */
  done?: true;
}

/** The most rows a card shows. A card is a glance; the whole list is the agent's to read out, or a sheet's. */
export const MAX_ROWS = 4;

type Rec = Record<string, unknown>;
const rec = (v: unknown): Rec | null => (v && typeof v === "object" && !Array.isArray(v) ? (v as Rec) : null);
const str = (v: unknown): string => (typeof v === "string" ? v.trim() : "");

/** The tool's output as the object it was, or null — a tool that answered prose has no card. */
export function parseOutput(output: string): Rec | null {
  const text = output.trim();
  if (!text.startsWith("{")) return null;
  try {
    return rec(JSON.parse(text));
  } catch {
    return null;
  }
}

const ZERO = /^(JPY|KRW|VND|CLP|BIF|DJF|GNF|KMF|MGA|PYG|RWF|UGX|VUV|XAF|XOF|XPF)$/;
const THREE = /^(BHD|IQD|JOD|KWD|LYD|OMR|TND)$/;

/**
 * A price, in the visitor's locale, from either of the two stored shapes (`amount` in the smallest unit,
 * or `units` + `nanos`) — `visitor/model.ts::moneyMinorUnits` read the same way, written small here so
 * the chat module does not carry the basket to draw one price.
 */
export function priceText(money: unknown, fallbackCurrency: string, locale?: string): string {
  const m = rec(money);
  if (!m) return "";
  const cur = (str(m.currency) || str(m.currencyCode) || fallbackCurrency || "EUR").toUpperCase();
  const dec = ZERO.test(cur) ? 0 : THREE.test(cur) ? 3 : 2;
  let value: number | null = null;
  if (typeof m.amount === "number" && Number.isFinite(m.amount)) value = m.amount / 10 ** dec;
  else if (typeof m.units === "number" && Number.isFinite(m.units)) value = m.units + (typeof m.nanos === "number" ? m.nanos / 1e9 : 0);
  if (value === null) return "";
  try {
    return new Intl.NumberFormat(locale, { style: "currency", currency: cur }).format(value);
  } catch {
    return `${value.toFixed(dec)} ${cur}`;
  }
}

/** A date and time, short, in the visitor's locale ("Fri, Oct 3, 10:00"). */
export function whenText(iso: unknown, locale?: string, timeZone?: string): string {
  if (typeof iso !== "string" || !iso) return "";
  const at = new Date(iso);
  if (Number.isNaN(at.getTime())) return "";
  try {
    return new Intl.DateTimeFormat(locale, { weekday: "short", month: "short", day: "numeric", hour: "2-digit", minute: "2-digit", ...(timeZone ? { timeZone } : {}) }).format(at);
  } catch {
    return timeZone ? whenText(iso, locale) : at.toISOString();
  }
}

/** The payment block's sentence and link — the SAME sentences as the visitor module's, so one translation. */
export function paymentLink(p: unknown): CardLink | null {
  const b = rec(p);
  if (!b || typeof b.url !== "string" || !/^https:\/\//.test(b.url) || typeof b.amountText !== "string") return null;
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
            : t("A deposit of {amount} (of {total}) confirms this.", { amount, total: str(b.totalText) || amount });
  return { href: b.url, label: t("Pay {amount}", { amount }), text };
}

const list = (v: unknown): Rec[] => (Array.isArray(v) ? v.map(rec).filter((r): r is Rec => r !== null) : []);

function capped(kind: Card["kind"], heading: string, rows: CardRow[], extra: Partial<Card> = {}): Card | null {
  if (!rows.length && !extra.title) return null;
  return { kind, heading, rows: rows.slice(0, MAX_ROWS), more: Math.max(0, rows.length - MAX_ROWS), ...extra };
}

/** The words for a request's state: the strip's own ("Your requests"), so the two never disagree. */
export function statusText(status: string): string {
  if (status === "canceled" || status === "cancelled") return t("Cancelled");
  if (status === "completed" || status === "done") return t("Done");
  if (status === "in_progress") return t("In progress");
  if (status === "draft") return t("Draft");
  return status ? t("Received") : "";
}

/** A bill: its lines, the tax and the total. A price that waits for a person says so instead of a figure. */
function priceRows(pricing: unknown, locale?: string): { items: CardRow[]; sums: CardRow[] } {
  const p = rec(pricing);
  if (!p) return { items: [], sums: [] };
  const currency = str(p.currency) || "EUR";
  const items = list(p.items)
    .filter((i) => str(i.catalogItemName))
    .map((i) => {
      const n = typeof i.quantity === "number" && i.quantity > 0 ? i.quantity : 1;
      return { label: `${n} × ${str(i.catalogItemName)}`, value: (i.status === "pending_quote" ? "" : priceText(i.totalPrice, currency, locale)) || undefined };
    });
  const total = priceText(p.total, currency, locale);
  if (p.needsQuote === true) return { items, sums: [{ label: t("The team will confirm the price.") }] };
  const tax = rec(p.taxAmount);
  const taxed = tax && Number(tax.amount ?? tax.units ?? 0) > 0 ? priceText(tax, currency, locale) : "";
  return { items, sums: total ? [...(taxed ? [{ label: taxName(list(p.items).map((i) => moneyNumber(i.totalPrice)), moneyNumber(p.total)), value: taxed }] : []), { label: t("Total"), value: total }] : [] };
}

/** One request (a todo) as the card's title, its date, what was ordered, what it costs and its reference. */
function requestCard(heading: string, task: Rec, body: Rec, locale?: string): Card | null {
  const title = str(task.title);
  if (!title) return null;
  const zone = str(task.timeZone) || undefined;
  // The filing answers `dateTime`; the visitor's own list answers `dueAt`.
  const due = whenText(task.dateTime ?? task.dueAt ?? task.due_at ?? task.startAt, locale, zone);
  const { items, sums } = priceRows(task.taskPricing ?? task.pricing, locale);
  const reference = str(body.reference) || str(task.reference);
  const shown = items.slice(0, MAX_ROWS);
  const rows: CardRow[] = [
    ...(due ? [{ label: t("When"), value: due }] : []),
    ...shown,
    ...(items.length > shown.length ? [{ label: t("+{n} more", { n: items.length - shown.length }) }] : []),
    ...sums,
    ...(reference ? [{ label: t("Reference"), value: reference }] : []),
  ];
  const link = paymentLink(body.payment ?? task.payment);
  return { kind: "request", heading, title, rows, more: 0, ...(link ? { link } : {}) };
}

/** What just happened to a filing: booked for sure, kept unfinished, or with the team. */
function filedHeading(task: Rec, body: Rec, order: boolean): string {
  if (str(task.status) === "draft") return t("Kept as a draft, not finished yet");
  if (body.booked === true) return t("Booked");
  return order ? t("Order sent") : t("Request sent");
}

/**
 * THE CARD FOR ONE FINISHED TOOL CALL, or null. `args` are the call's own arguments (from `tool_started`),
 * `output` is what the tool answered the model.
 */
export function cardFor(name: string, args: Rec, output: string, locale?: string, said?: Said): Card | null {
  const body = parseOutput(output);
  if (!body) return null;
  switch (name) {
    case "list_menu_items": {
      const currency = str(body.currency) || "EUR";
      const named = list(body.items)
        .filter((i) => str(i.name))
        .map((i) => ({ name: str(i.name), i }));
      const { items, about } = pickItems(named, said?.question ?? "", said?.answer ?? "");
      const rows = items.map(({ name: label, i }) => {
        const photo = list(i.media).find((m) => m.type === "image" && /^https:\/\//.test(str(m.url)));
        const price = wholePrice(i, (m) => priceText(m, currency, locale), locale);
        const note = str(i.pricingNote);
        // "plus VAT" is part of the price: it stands before what the item is.
        const text = i.availableNow === false ? t("Not available now") : [price ? note : "", str(i.description)].filter(Boolean).join(" · ");
        return {
          label,
          value: price || note || undefined,
          ...(str(i.id) ? { id: str(i.id) } : {}),
          ...(photo ? { photo: str(photo.url) } : {}),
          ...(text ? { text } : {}),
        };
      });
      // The items that were asked about need no title over them; the list from its top says what it is.
      return capped("items", about ? "" : t("Price list"), rows);
    }
    case "find_available_slots": {
      const rows = list(body.slots)
        .map((s) => whenText(s.start, locale))
        .filter(Boolean)
        .map((label) => ({ label }));
      return capped("slots", t("Available times"), rows);
    }
    case "create_todo": {
      const task = rec(body.todo) ?? rec(body.task);
      const order = Array.isArray(args.pricing_items) && args.pricing_items.length > 0;
      const card = task ? requestCard(filedHeading(task, body, order), task, body, locale) : null;
      return card && str(task!.status) !== "draft" ? { ...card, done: true } : card;
    }
    case "get_task":
    case "edit_task":
    case "request_task_edit": {
      const task = rec(body.task) ?? rec(body.todo);
      // Asked, not done: the team looks at it first (`review`), so the card never says "updated".
      if (!task && body.review === true) {
        const cancel = str(body.action) === "cancel";
        return capped("request", cancel ? t("Asked the team to cancel") : t("Change sent to the team"), [], { title: t("The team will look at it and answer you.") });
      }
      return task ? requestCard(name === "get_task" ? t("Your request") : t("Request updated"), task, body, locale) : null;
    }
    case "get_tasks": {
      const rows = list(body.tasks)
        .filter((c) => str(c.title))
        .map((c) => ({ label: str(c.title), value: [statusText(str(c.status)), whenText(c.dueAt, locale, str(c.timeZone) || undefined)].filter(Boolean).join(" · ") || undefined }));
      return capped("requests", t("Your requests"), rows);
    }
    case "list_task_templates": {
      const rows = list(body.templates ?? body.items)
        .filter((f) => str(f.name) || str(f.title))
        .map((f) => ({ label: str(f.name) || str(f.title) }));
      return capped("form", t("What you can book"), rows);
    }
    case "get_task_template": {
      const tpl = rec(body.template);
      const title = tpl ? str(tpl.name) || str(tpl.title) : "";
      if (!tpl || !title) return null;
      const rows = list(tpl.sections)
        .flatMap((s) => list(s.fields))
        .map((f) => str(f.label) || str(f.name))
        .filter(Boolean)
        .map((label) => ({ label }));
      return capped("form", t("Form"), rows, { title });
    }
    case "report_problem": {
      // THE FILED REPORT (2026-10-15; `report/tool.ts`): the visitor's summary as the title and the reference
      // the team has it under. A report that was not filed is no card: the agent says what happened.
      if (body.filed !== true) return null;
      const title = str(args.summary).slice(0, 200);
      const reference = str(body.reference);
      return capped("report", t("Problem reported"), reference ? [{ label: t("Reference"), value: reference }] : [], title ? { title } : {});
    }
    default:
      return null;
  }
}

/** What a card says in words, for a screen reader's label and for anything that keeps text only. */
export function cardText(card: Card): string {
  const parts = [card.heading, card.title, ...card.rows.map((r) => (r.value ? `${r.label}: ${r.value}` : r.label))];
  if (card.more) parts.push(t("+{n} more", { n: card.more }));
  if (card.link) parts.push(card.link.text ?? card.link.label);
  return parts.filter(Boolean).join(" · ");
}
