/**
 * THE QUESTIONS A FORM COULD NOT BE FINISHED WITHOUT (2026-12-25): how long, how often, a size, a colour, a code and a
 * list of entries. The panel used to say "the team will ask you for this" under them, so a required one left every
 * request a draft. The answers are the chat link's, shape for shape, which is what the worker checks (`template-eval.ts`):
 *
 *   · duration `PT1H30M` · recurrence `{freq, interval?}` · measurement `{values, unit}` · colour `#1a2b3c`
 *   · a code as typed · a group's rows as a list, the untouched ones dropped.
 *
 * As in `fields-view.ts`, a builder answers `{el, input, read}`; `read` gives the value (undefined when empty) or throws
 * the sentence that stops the send. The shapers are pure and exported for tests. In `m/visitor.js`, never in `e.js`.
 */
import { t } from "../../../src/i18n/i18n.js";
import type { FieldBox } from "./fields-view.js";
import { inSentence, type FormField } from "./model.js";

export const MORE_FIELDS_CSS = `
.mv-cap { flex: 1; min-width: 0; display: flex; flex-direction: column; gap: 3px; }
.mv-cap small { color: var(--mini-dim); font-size: 11.5px; }
.mv-swatches { display: flex; flex-wrap: wrap; gap: 8px; }
.mv-swatch { position: relative; width: 36px; height: 36px; cursor: pointer; }
.mv-field .mv-swatch input { position: absolute; inset: 0; width: 100%; height: 100%; margin: 0; opacity: 0; cursor: pointer; }
.mv-swatch span { display: block; width: 100%; height: 100%; box-sizing: border-box; border-radius: 9px; border: 1px solid var(--mini-line); }
.mv-swatch input:checked + span { box-shadow: 0 0 0 2px var(--mini-void), 0 0 0 4px var(--mini-ink); }
.mv-swatch input:focus-visible + span { outline: 2px solid var(--mv-ink-accent); outline-offset: 5px; }
.mv-field .mv-hue input[type="color"] { flex: 0 0 44px; padding: 3px; cursor: pointer; }
.mv-entries { display: flex; flex-direction: column; gap: 8px; }
.mv-entry { display: flex; flex-direction: column; gap: 10px; padding: 10px; border: 1px solid var(--mini-line); border-radius: var(--mini-r-sm); }
.mv-entry-head { display: flex; align-items: center; justify-content: space-between; min-height: 24px; margin: -6px 0; color: var(--mini-dim); font-size: 11.5px; }
.mv-entry .mv-field > span:first-child { font-weight: 500; }
.mv-box > .mv-btn { align-self: flex-start; }
@media (pointer: coarse) { .mv-box > .mv-btn, .mv-entry-head .mv-link { min-height: 40px; } }
`;

const make = <K extends keyof HTMLElementTagNameMap>(tag: K, props: Partial<HTMLElementTagNameMap[K]> = {}, children: (Node | string)[] = []): HTMLElementTagNameMap[K] => {
  const node = document.createElement(tag);
  Object.assign(node, props);
  for (const c of children) node.append(c);
  return node;
};

// ── the shapes ────────────────────────────────────────────────────────────────────────────────

const whole = (raw: string): number => Math.max(0, Math.trunc(Number(raw) || 0));

/** `PT1H30M`, or undefined for no time at all. */
export function durationAnswer(hours: string, minutes: string): string | undefined {
  const h = whole(hours), m = whole(minutes);
  return h || m ? `PT${h ? `${h}H` : ""}${m ? `${m}M` : ""}` : undefined;
}

/** The hours and minutes of a stored default (`PT1H30M`). */
export function durationParts(iso: unknown): [string, string] {
  const m = typeof iso === "string" ? /^P(?:(\d+)D)?(?:T(?:(\d+)H)?(?:(\d+)M)?)?$/.exec(iso.trim().toUpperCase()) : null;
  const h = Number(m?.[1] ?? 0) * 24 + Number(m?.[2] ?? 0);
  return [h ? String(h) : "", m?.[3] ? String(Number(m[3])) : ""];
}

const FREQS = ["DAILY", "WEEKLY", "MONTHLY", "YEARLY"];
/** The choices offered, as `FREQ` or `FREQ/interval`. One list, so "every week" and "2" never disagree. */
export const REPEATS = ["DAILY", "WEEKLY", "WEEKLY/2", "WEEKLY/3", "WEEKLY/4", "MONTHLY", "MONTHLY/2", "MONTHLY/3", "MONTHLY/6", "YEARLY"];
export function repeatAnswer(choice: string): { freq: string; interval?: number } | undefined {
  const [freq = "", n] = choice.split("/");
  if (!FREQS.includes(freq)) return undefined;
  return Number(n) > 1 ? { freq, interval: Number(n) } : { freq };
}
export function repeatWords(choice: string): string {
  const [freq, n = "1"] = choice.split("/");
  if (freq === "DAILY") return t("Every day");
  if (freq === "YEARLY") return t("Every year");
  if (freq === "WEEKLY") return n === "1" ? t("Every week") : t("Every {n} weeks", { n });
  return n === "1" ? t("Every month") : t("Every {n} months", { n });
}

/** `{values, unit}`; `half` when something is typed and something is missing, which is not an answer. */
export function measureAnswer(raw: string[], unit: string): { value?: { values: number[]; unit: string }; half?: true } {
  const given = raw.map((x) => x.trim());
  if (given.every((x) => !x)) return {};
  const values = given.map((x) => (x ? Number(x.replace(",", ".")) : NaN));
  if (values.some((n) => !Number.isFinite(n)) || !unit.trim()) return { half: true };
  return { value: { values, unit: unit.trim() } };
}

/** The worker's own test of a colour. */
export const COLOR_RE = /^#?[0-9a-fA-F]{3,8}$/;

/** A row with nothing in it is a spare, not an answer. A `false` alone is a box nobody ticked. */
export function filledRow(row: Record<string, unknown>): Record<string, unknown> | null {
  const kept = Object.entries(row).filter(([, v]) => v !== undefined && v !== null && v !== "" && !(Array.isArray(v) && !v.length));
  return kept.some(([, v]) => v !== false) ? Object.fromEntries(kept) : null;
}

// ── the controls ──────────────────────────────────────────────────────────────────────────────

/** The browser's word for a unit ("hours"), so it needs no translation of ours. */
function unitWord(unit: string, locale?: string): string {
  try {
    return new Intl.NumberFormat(locale, { style: "unit", unit, unitDisplay: "long" }).formatToParts(2).find((p) => p.type === "unit")?.value ?? unit;
  } catch {
    return unit;
  }
}

const caption = (words: string, control: HTMLElement): HTMLElement => {
  control.setAttribute("aria-label", words);
  return make("span", { className: "mv-cap" }, [make("small", { textContent: words }), control]);
};
const numberBox = (value: string, step: string): HTMLInputElement =>
  make("input", { type: "number", min: step === "1" ? "0" : "", step, inputMode: step === "1" ? "numeric" : "decimal", placeholder: "0", value });

export function durationField(f: FormField, locale?: string): FieldBox<string> {
  const [h, m] = durationParts(f.value);
  const hours = numberBox(h, "1"), minutes = numberBox(m, "1");
  return {
    el: make("div", { className: "mv-pair" }, [caption(unitWord("hour", locale), hours), caption(unitWord("minute", locale), minutes)]),
    input: hours,
    read: () => durationAnswer(hours.value, minutes.value),
  };
}

export function repeatField(f: FormField): FieldBox<{ freq: string; interval?: number }> {
  const d = f.value && typeof f.value === "object" ? (f.value as { freq?: unknown; interval?: unknown }) : null;
  const now = d && typeof d.freq === "string" ? `${d.freq.toUpperCase()}${Number(d.interval) > 1 ? `/${Number(d.interval)}` : ""}` : "";
  const all = now && !REPEATS.includes(now) && repeatAnswer(now) && /^(WEEK|MONTH)LY/.test(now) ? [...REPEATS, now] : REPEATS;
  const select = make("select", {}, [make("option", { value: "", textContent: t("Does not repeat") }), ...all.map((r) => make("option", { value: r, textContent: repeatWords(r) }))]);
  select.value = all.includes(now) ? now : "";
  return { el: select, input: select as unknown as HTMLInputElement, read: () => repeatAnswer(select.value) };
}

export function measureField(f: FormField): FieldBox<{ values: number[]; unit: string }> {
  const names = f.dims === 3 ? [t("Width"), t("Height"), t("Depth")] : f.dims === 2 ? [t("Width"), t("Height")] : [f.label];
  const boxes = names.map(() => numberBox("", "any"));
  let unit: HTMLInputElement | HTMLSelectElement;
  if (f.units?.length) {
    unit = make("select", {}, f.units.map((u) => make("option", { value: u, textContent: u })));
    if (f.units.length > 1) unit.prepend(make("option", { value: "", textContent: "—" }));
    unit.selectedIndex = 0;
  } else unit = make("input", { type: "text", autocomplete: "off", maxLength: 20 });
  const wrap = (words: string, b: HTMLElement): HTMLElement => (names.length > 1 ? caption(words, b) : (b.setAttribute("aria-label", words), b));
  return {
    el: make("div", { className: "mv-pair" }, [...boxes.map((b, i) => wrap(names[i]!, b)), names.length > 1 ? caption(t("Unit"), unit) : ((unit as HTMLInputElement).placeholder = t("Unit"), unit.setAttribute("aria-label", t("Unit")), unit)]),
    input: boxes[0]!,
    read: () => {
      const r = measureAnswer(boxes.map((b) => b.value), unit.value);
      if (r.half) throw new Error(t("Please fill in {label}.", { label: inSentence(f.label) }));
      return r.value;
    },
  };
}

let seq = 0;

export function colorField(f: FormField): FieldBox<string> {
  const start = typeof f.value === "string" ? f.value : "";
  if (f.palette?.length) {
    const name = `mv-hue-${seq++}`;
    const radios = f.palette.map((c) => {
      const r = make("input", { type: "radio", name, value: c, checked: c === start });
      r.setAttribute("aria-label", c);
      r.dataset.draft = "hue";
      return r;
    });
    return {
      el: make("div", { className: "mv-swatches" }, radios.map((r) => {
        const chip = make("span");
        chip.style.background = COLOR_RE.test(r.value) && !r.value.startsWith("#") ? `#${r.value}` : r.value;
        return make("label", { className: "mv-swatch", title: r.value }, [r, chip]);
      })),
      input: radios[0]!,
      read: () => radios.find((r) => r.checked)?.value,
    };
  }
  // A colour box is never empty by itself, so an untouched one would answer black. The words beside it are the answer.
  const words = make("input", { type: "text", value: start, placeholder: "#1a2b3c", maxLength: 9, spellcheck: false, autocomplete: "off" });
  words.setAttribute("autocapitalize", "off");
  const picker = make("input", { type: "color", value: /^#[0-9a-f]{6}$/i.test(start) ? start : "#888888" });
  picker.setAttribute("aria-label", f.label);
  words.setAttribute("aria-label", f.label);
  // Only a hand on the picker writes: a draft put back tells it its old value too, and that was nobody's answer.
  picker.addEventListener("input", (e) => {
    if (e.isTrusted) words.value = picker.value;
  });
  words.addEventListener("input", () => {
    if (/^#?[0-9a-f]{6}$/i.test(words.value.trim())) picker.value = `#${words.value.trim().replace("#", "")}`;
  });
  return {
    el: make("div", { className: "mv-pair mv-hue" }, [picker, words]),
    input: words,
    read: () => {
      const v = words.value.trim();
      if (v && !COLOR_RE.test(v)) throw new Error(t("Write the color like {example}.", { example: "#1a2b3c" }));
      return v || undefined;
    },
  };
}

/** A code read off a label, character by character: no correction and no spelling lines. */
export function codeField(f: FormField): FieldBox<string> {
  const input = make("input", { type: "text", autocomplete: "off", spellcheck: false, placeholder: f.placeholder ?? "", value: f.value == null ? "" : String(f.value) });
  input.setAttribute("autocapitalize", "characters");
  input.setAttribute("autocorrect", "off");
  return { el: input, input, read: () => input.value.trim() || undefined };
}

/**
 * A LIST OF ENTRIES, each the same few questions. `draw` puts one entry's questions into a box and answers how to read them
 * (which may refuse). One entry is there from the start, untouched entries are dropped, and what is missing inside a
 * started one is said by its name.
 */
export function groupField(f: FormField, draw: (into: HTMLElement) => () => Record<string, unknown>): FieldBox<Array<Record<string, unknown>>> {
  const least = Math.max(0, f.min ?? 0), most = f.max ?? Infinity;
  const entries: Array<{ el: HTMLElement; title: HTMLElement; drop: HTMLElement; read: () => Record<string, unknown> }> = [];
  const list = make("div", { className: "mv-entries" });
  const add = make("button", { className: "mv-btn", type: "button", textContent: `+ ${t("Add another")}` });
  // How many entries there are, as a field nobody sees: a draft kept on Back puts it back first, and the entries with it.
  const count = make("input", { type: "number", hidden: true });
  count.style.display = "none";
  count.addEventListener("input", () => {
    const want = Math.min(Number(count.value) || 0, most, 100);
    while (entries.length < want) more();
  });
  const paint = (): void => {
    entries.forEach((e, i) => {
      e.title.textContent = `${f.label} ${i + 1}`;
      e.drop.hidden = entries.length <= Math.max(1, least);
    });
    add.hidden = entries.length >= most;
    count.value = String(entries.length);
  };
  const more = (): HTMLElement => {
    const title = make("span");
    const drop = make("button", { className: "mv-link", type: "button", textContent: t("Remove") });
    const el = make("div", { className: "mv-entry" }, [make("div", { className: "mv-entry-head" }, [title, drop])]);
    el.setAttribute("role", "group");
    const entry = { el, title, drop, read: draw(el) };
    drop.addEventListener("click", () => {
      entries.splice(entries.indexOf(entry), 1);
      el.remove();
      paint();
      add.focus();
    });
    entries.push(entry);
    list.append(el);
    paint();
    return el;
  };
  add.addEventListener("click", () => more().querySelector<HTMLElement>("input, select, textarea")?.focus());
  for (let i = 0; i < Math.max(1, Math.min(least, most)); i++) more();
  return {
    el: make("div", { className: "mv-box" }, [list, add, count]),
    input: list.querySelector("input") as HTMLInputElement,
    read: () => {
      const rows = entries.map((e) => filledRow(e.read())).filter((r): r is Record<string, unknown> => r !== null);
      if (rows.length && rows.length < least) throw new Error(t("Please fill in {label}.", { label: `${inSentence(f.label)} ${rows.length + 1}` }));
      return rows.length ? rows : undefined;
    },
  };
}
