import { inSentence } from "../../embed/src/visitor/model.js";
/**
 * A FORM THAT CAN BE FINISHED, AND A REQUEST THAT SAYS WHERE IT STANDS (2026-12-25).
 *
 * A required question the panel could not draw left every request a draft while the visitor read "Sent". The answers here
 * are the shapes the worker checks and the chat
 * link sends (`overblast-site/public/chat/index.html`, `TPL_SHAPERS`); the request cards are `visitorTaskCard`'s, and the
 * create answer is `createVisitorTask`'s (`social/visitor-tasks.ts`), where a booking's time is `dateTime`.
 */
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { asksForTimes, bookingOf, FIELD_ALIASES, filedSentence, firstMissing, formFields, slotQuery, stripRows } from "../../embed/src/visitor/model.js";
import { COLOR_RE, durationAnswer, durationParts, filledRow, measureAnswer, REPEATS, repeatAnswer, repeatWords } from "../../embed/src/visitor/fields-more.js";
import { receiptOf, receiptText } from "../../embed/src/visitor/receipt.js";

const read = (p: string) => readFileSync(new URL(`../../embed/src/${p}`, import.meta.url), "utf8");
const ui = read("visitor/ui.ts");
const form = (...fields: Array<Record<string, unknown>>) => ({ sections: [{ fields }] });

/** The worker's canonical field types (`task-template-types.ts`, FIELD_TYPES), and how the panel asks each. */
const EVERY_TYPE: Record<string, string> = {
  text: "text", textarea: "textarea", email: "email", phone: "tel", url: "url", number: "number", decimal: "number", currency: "number",
  percentage: "number", date: "date", time: "time", datetime: "datetime", date_range: "range", duration: "duration", recurrence: "repeat",
  options: "select", multi_options: "multi", toggle: "toggle", scale: "number", tags: "text", location: "place", barcode: "code", color: "color",
  measurement: "measure", repeatable_group: "group", team_member: "select", team_group: "select", asset: "select", catalog_item: "select",
  file: "upload", image: "upload", video: "note", audio: "note", signature: "note", contact: "note", task_ref: "note",
};

describe("every question a public form can ask", () => {
  const extras = { options: [{ value: "a", label: "A" }], fields: [{ id: "x", label: "X", type: "text" }] };

  it("has a control, or is the team's to ask", () => {
    for (const [type, kind] of Object.entries(EVERY_TYPE)) expect([type, formFields(form({ id: "f", label: "F", type, ...extras }), true)[0]!.kind]).toEqual([type, kind]);
  });

  it("reads the second spelling of a stored type as the first", () => {
    for (const [alias, type] of Object.entries(FIELD_ALIASES)) {
      const [f] = formFields(form({ id: "f", label: "F", type: alias, ...extras }), true);
      expect([alias, f!.type, f!.kind]).toEqual([alias, type, EVERY_TYPE[type]]);
    }
  });

  it("a name it has never heard is a text box, as on the chat link", () => {
    expect(formFields(form({ id: "f", label: "F", type: "hologram" }), true)[0]!.kind).toBe("text");
  });

  it("a group asks its own questions, and one inside another is the team's", () => {
    const [g] = formFields(form({ id: "g", label: "Rooms", type: "table", min: 2, max: 4, fields: [{ id: "n", label: "Name", type: "text", required: true }, { id: "in", label: "In", type: "repeatable_group", fields: [{ id: "z", label: "Z", type: "text" }] }] }), true);
    expect(g).toMatchObject({ kind: "group", min: 2, max: 4 });
    expect(g!.fields!.map((f) => f.kind)).toEqual(["text", "note"]);
  });

  it("a required one left empty stops the send, now that it can be answered", () => {
    for (const type of ["duration", "recurrence", "measurement", "color", "barcode", "repeatable_group"]) {
      expect(firstMissing(formFields(form({ id: "f", label: "F", type, required: true, ...extras }), true), {})).toBe("F");
    }
    // A yes/no left alone is a no, sent as `false`; it can never block a form.
    expect(firstMissing(formFields(form({ id: "f", label: "F", type: "toggle", required: true }), true), {})).toBeNull();
    expect(ui).toContain('answers[f.id] ?? (f.kind === "toggle" && f.required ? false : undefined)');
  });
});

describe("the answers, in the worker's shapes", () => {
  it("how long", () => {
    expect([durationAnswer("1", "30"), durationAnswer("", "45"), durationAnswer("2", ""), durationAnswer("", ""), durationAnswer("0", "0")]).toEqual(["PT1H30M", "PT45M", "PT2H", undefined, undefined]);
    expect([durationParts("PT1H30M"), durationParts("P1DT2H"), durationParts("soon"), durationParts(null)]).toEqual([["1", "30"], ["26", ""], ["", ""], ["", ""]]);
  });

  it("how often: one list, so the words and the number never disagree", () => {
    expect(repeatAnswer("WEEKLY")).toEqual({ freq: "WEEKLY" });
    expect(repeatAnswer("MONTHLY/3")).toEqual({ freq: "MONTHLY", interval: 3 });
    expect(repeatAnswer("")).toBeUndefined();
    expect(new Set(REPEATS.map(repeatWords)).size).toBe(REPEATS.length);
  });

  it("a size: all of it, or it is not one", () => {
    expect(measureAnswer(["120", "80,5"], "cm")).toEqual({ value: { values: [120, 80.5], unit: "cm" } });
    expect(measureAnswer(["", ""], "cm")).toEqual({});
    expect(measureAnswer(["120", ""], "cm")).toEqual({ half: true });
    expect(measureAnswer(["120"], " ")).toEqual({ half: true });
  });

  it("a colour by the worker's own test, and an untouched entry is no entry", () => {
    expect(["#1a2b3c", "1a2b3c", "#fff"].every((c) => COLOR_RE.test(c))).toBe(true);
    expect(COLOR_RE.test("blue")).toBe(false);
    expect(filledRow({ a: "", b: undefined, c: [], d: false })).toBeNull();
    expect(filledRow({ a: "Kitchen", b: "", d: false })).toEqual({ a: "Kitchen", d: false });
  });
});

describe("Back, then the same form again", () => {
  it("brings the chosen colour and every entry back", () => {
    const more = read("visitor/fields-more.ts");
    // The colour's group name is new at each draw, so the kept draft goes by another name.
    expect(more).toContain('r.dataset.draft = "hue";');
    expect(ui).toContain('const name = field.dataset.draft ?? field.name ?? "";');
    expect(more).toContain("while (entries.length < want) more();");
    expect(more).toContain("count.value = String(entries.length);");
  });
});

describe("free times", () => {
  const offer = {
    booking: { what: "table", length: { unit: "minutes", value: 90, customer_chooses: false } },
    ...form({ id: "when", label: "Date and time", type: "datetime", required: true }, { id: "people", label: "How many people?", type: "number", required: true }, { id: "which", label: "Which table?", type: "options", default: "any", options: [{ value: "any", label: "Any free one" }, { value: "t4", label: "Table 4" }] }),
  };

  it("a form that books needs nobody to name a thing: people and length go with the question", () => {
    const fields = formFields(offer, false), b = bookingOf(offer);
    expect(b).toEqual({ unit: "minutes", value: 90 });
    expect(asksForTimes(fields, b)).toBe(true);
    expect(slotQuery(fields, {}, b)).toEqual({ missing: "How many people?" });
    expect(slotQuery(fields, { people: 4, which: "any" }, b)).toEqual({ query: { people: "4", durationMinutes: "90" } });
    expect(slotQuery(fields, { people: 4, which: "t4" }, b)).toEqual({ query: { people: "4", durationMinutes: "90", which: "t4", assetId: "t4" } });
  });

  it("the length the visitor chose is the length asked for", () => {
    const tpl = { ...offer, ...form({ id: "when", label: "When", type: "datetime" }, { id: "length", label: "For how long?", type: "options", required: true, options: [{ value: "60", label: "1 hour" }] }) };
    expect(slotQuery(formFields(tpl, false), { length: "60" }, bookingOf(tpl))).toEqual({ query: { length: "60", durationMinutes: "60" } });
  });

  it("without the booking block (an older worker) a resource question is needed, and with neither there is no button", () => {
    const chair = formFields(form({ id: "when", label: "When", type: "datetime" }, { id: "c", label: "Chair", type: "asset", options: [{ value: "a1", label: "1" }] }), false);
    expect([bookingOf({}), bookingOf(null), bookingOf({ booking: { what: "order", length: null } })]).toEqual([null, null, null]);
    expect(asksForTimes(chair, null)).toBe(true);
    expect(slotQuery(chair, {}, null)).toBeNull();
    expect(slotQuery(chair, { c: "a1" }, null)).toEqual({ query: { assetId: "a1" } });
    expect(asksForTimes(formFields(form({ id: "when", label: "When", type: "datetime" }), false), null)).toBe(false);
  });
});

describe("what became of it", () => {
  const todo = { id: "t9", status: "open", dateTime: "2026-12-30T20:00:00.000Z" };

  it("a draft is said to be one, a booking to be booked, and the number is there to quote", () => {
    expect(filedSentence({ ok: true, todo: { ...todo, status: "draft" }, reference: "R-7C11-RTDE" })).toEqual({ state: "draft", text: "Kept as a draft. The team will ask you for the rest.", reference: "R-7C11-RTDE" });
    expect(filedSentence({ ok: true, todo, booked: true, reference: "R-7C11-RTDE" }).text).toBe("It is booked.");
    expect(filedSentence({ ok: true, todo, booked: true, payment: { url: "https://pay.example/1" } }).text).toBe("Your time is reserved. Pay to keep it.");
  });

  it("an answer without the new fields keeps the sentence it always had", () => {
    expect(filedSentence({ ok: true, todo: { id: "t9", status: "open" } })).toEqual({ state: "sent", text: "Sent. The team will pick it up shortly.", reference: null });
    expect(filedSentence({}).state).toBe("sent");
  });

  it("the receipt carries the number too", () => {
    const r = receiptOf({ items: [], cart: [], currency: "EUR", reference: "R-7C11-RTDE" });
    expect(receiptText(r)).toContain("Reference: R-7C11-RTDE");
    expect(receiptOf({ items: [], cart: [], currency: "EUR" }).reference).toBeNull();
  });
});

describe("your requests", () => {
  const base = { id: "t1", title: "Delivery", status: "in_progress", reference: "R-2K9P-M4QX", pricing: { total: { amount: 4500, currency: "eur" }, taxAmount: { amount: 841, currency: "eur" }, currency: "eur", needsQuote: false } };
  const live = { liveLocation: { lat: 41.14, lng: -8.61 }, isTrackingDistance: true, isTrackingTime: true, trackedDistanceMeters: 4200, trackedDurationSeconds: 4860 };

  it("carry the number, the price with its tax, and what is shared live", () => {
    const [r] = stripRows([{ ...base, ...live }], "en-GB");
    expect(r).toMatchObject({ reference: "R-2K9P-M4QX", price: { total: "€45.00", tax: "€8.41" }, live: { distance: "4.2 km", at: { lat: 41.14, lng: -8.61 } } });
    expect(r!.live!.time).toMatch(/^1 .*21 /);
  });

  it("say nothing they were not given: a quote to come, a tracking that stopped, an older worker", () => {
    expect(stripRows([{ ...base, pricing: { ...base.pricing, needsQuote: true }, trackedDistanceMeters: 4200 }])[0]).toMatchObject({ price: null, live: null });
    expect(stripRows([{ ...base, ...live, status: "completed" }])[0]!.live).toBeNull();
    expect(stripRows([{ id: "t1", title: "Old" }])[0]).toMatchObject({ reference: null, price: null, live: null });
    expect(stripRows([{ ...base, liveLocation: { lat: 999, lng: 0 } }])[0]!.live!.at).toBeNull();
  });

  it("never call a draft Received", () => {
    const words = ui.slice(ui.indexOf("const statusWord"), ui.indexOf("const reducedMotion"));
    expect(words.indexOf('=== "draft"')).toBeGreaterThan(0);
    expect(words.indexOf('=== "draft"')).toBeLessThan(words.indexOf('t("Received")'));
  });

  it("are read again when the agent files something, and one that ended is said once", () => {
    expect(ui).toContain("refreshRequests: () => void refreshStrip(),");
    expect(read("visitor/seam.ts")).toContain("refreshRequests?(): void;");
    // The done list is asked only when a request left the strip, never on every refresh.
    expect(ui).toContain("if (left.length) await sayFinished(");
    expect(ui.slice(ui.indexOf("opened: () => {"), ui.indexOf("closed: () => {"))).toContain("finished = [];");
    // A slow old answer never undoes a newer one.
    expect(ui).toContain("if (ask !== stripAsk) return;");
  });

  it("stay on the same tile through a refresh, without gliding there", () => {
    expect(ui).toMatch(/track\.style\.scrollBehavior = "auto";\s*track\.scrollLeft = offsetOf\(tileIndex\);\s*track\.style\.scrollBehavior = "";/);
  });

  it("open the map only as a link the visitor presses", () => {
    expect(ui).toContain("href: mapsLink(`${r.live.at.lat},${r.live.at.lng}`), target: \"_blank\", rel: \"noopener noreferrer\"");
    expect(ui).not.toMatch(/openstreetmap|google\.com\/maps/);
  });
});

describe("Forget me", () => {
  it("leaves nothing of the visitor on the screen, and an answer still on its way is not drawn", () => {
    expect(read("visitor/seam.ts")).toContain("forgotten?(): void;");
    const gone = ui.slice(ui.indexOf("    forgotten: () => {"), ui.indexOf("    closed: () => {"));
    for (const line of ["era++;", "stripAsk++;", "historyRows = null;", "finished = [];", "viewUrls.clear();", "drafts.clear();", "renderStrip([]);", 'screen.end("done")']) expect(gone).toContain(line);
    expect(ui).toContain("if (asked !== era) return;");
    // The three screens that show requests carry the mark it looks for.
    expect(ui.match(/dataset\.mine = "1"/g)).toHaveLength(3);
  });
});

describe("the screens of 2026-12-25", () => {
  it("every form's error is read aloud, and goes as soon as the visitor types", () => {
    expect(ui.match(/const error = errorSlot\(\);/g)).toHaveLength(4);
    expect(ui).toContain('slot.setAttribute("role", "alert");');
    expect(ui.match(/sheet\.body\.addEventListener\("input", \(\) => \(error\.textContent = ""\)\);/g)).toHaveLength(2);
  });
  it("an empty \"Something else\" never reaches the worker", () => {
    const simple = ui.slice(ui.indexOf("const openSimple"), ui.indexOf("const openForm = async"));
    expect(simple.indexOf("const empty = [title, details]")).toBeGreaterThan(0);
    expect(simple.indexOf("const empty = [title, details]")).toBeLessThan(simple.indexOf("door.createTask"));
  });
  it("a finger gets 40 px, and words that matter are dark enough", () => {
    const touch = ui.slice(ui.indexOf("/* A finger: every press"), ui.indexOf("}\n}", ui.indexOf("/* A finger: every press")));
    for (const c of [".mv-nav", ".mv-history-toggle", ".mv-act", ".mv-title"]) expect(touch).toMatch(new RegExp(`\\${c}[^}]*40px`));
    expect(ui).toContain('.mv-chip[data-s="in_progress"] { color: var(--mv-warn); }');
    expect(ui).toContain(".mini-sheet ::placeholder { color: var(--mini-dim); opacity: 1; }");
    expect(ui).toContain(".mv-row[data-confirm] b { color: var(--mv-ink-red); }");
  });
  it("a fixed resource with no value offers no \"Pick a time\"", () => {
    const f = { id: "c", label: "Chair", type: "asset", readOnly: true };
    const when = { id: "when", label: "When", type: "datetime" };
    expect(asksForTimes(formFields(form(when, f), false), null)).toBe(false);
    expect(asksForTimes(formFields(form(when, { ...f, default: "a1" }), false), null)).toBe(true);
  });
});

describe("the feel of it", () => {
  it("a filed request is felt once, a refusal as a problem, and nothing moves for a visitor who asked for less", () => {
    expect(ui.match(/feel\("done"\)/g)).toHaveLength(2); // a form, and the basket
    expect(ui.match(/feel\("problem"\)/g)).toHaveLength(3); // a form, "Something else", and the basket
    const at = ui.indexOf("animation: mv-pop");
    expect(ui.lastIndexOf("@media (prefers-reduced-motion: no-preference) {", at)).toBeGreaterThan(ui.lastIndexOf("\n}\n", at));
  });
});

it("a question's label inside a sentence keeps no mark of its own", () => {
  expect(["How many people?", "Quantas pessoas ?", "Name *", "何名様ですか？", "Date"].map(inSentence)).toEqual(["How many people", "Quantas pessoas", "Name", "何名様ですか", "Date"]);
});
