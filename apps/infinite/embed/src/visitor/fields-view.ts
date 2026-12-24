/**
 * THE VISITOR FORM'S HARDER QUESTIONS, drawn to the input standard (2026-09-29): the same phone, email,
 * place and number fields the Overblast chat link draws,
 * in the panel's own tokens and words.
 *
 *   · PHONE: one field with a fixed `+`, the flag of the country the digits dial, and a searchable country
 *     picker behind the flag. The value is E.164. The rules are `phone-code.ts`, the console's own.
 *   · EMAIL: the email keyboard and autofill, trimmed and lower-cased, and a sentence under the field when
 *     it is not an address, said before the send rather than by the worker after it.
 *   · PLACE: the address as typed, "Use my location" to fill coordinates from the browser, and "Enter
 *     coordinates" for people who have them. There is no suggestion list: the visitor door has no
 *     geocoding route (the worker's look-ups are behind sign-in and paid per call). The value is the
 *     worker's `location` shape, `{address?, lat?, lng?}`.
 *   · NUMBERS: the unit (a currency's code, `%`) inside the box as a suffix.
 *
 * Each builder answers `{el, read}`; `read` gives the value (undefined when empty) or throws the sentence
 * that stops the send. Pure rules (`placeValue`, `emailProblem`, `phoneProblem`) are exported for tests.
 * Lives in the lazy `m/visitor.js`, never in `e.js`.
 */
import { t } from "../../../src/i18n/i18n.js";
import {
  backspacePhone,
  countryDial,
  deletePhone,
  editPhone,
  flagOf,
  pastePhone,
  phoneE164,
  phoneTextFor,
  regionName,
  searchCountries,
  splitPhoneText,
  swapCode,
  type CallingEntry,
  type PhoneEdit,
} from "./phone-code.js";

export const FIELDS_CSS = `
.mv-box { display: flex; flex-direction: column; gap: 4px; min-width: 0; }
.mv-phone, .mv-affix { position: relative; display: flex; flex-direction: column; }
.mv-field .mv-phone input.mv-tel { padding-inline-start: 52px; }
.mv-flag { position: absolute; inset-inline-start: 1px; top: 1px; bottom: 1px; z-index: 1; display: inline-flex; align-items: center; gap: 3px; padding: 0 6px 0 9px; border: 0; border-radius: var(--mini-r-sm) 0 0 var(--mini-r-sm); background: transparent; color: var(--mini-dim); font: 400 11px/1 var(--mini-font); cursor: pointer; }
.mv-flag:hover { background: var(--mini-panel); }
.mv-flag b { font: 400 16px/1 var(--mini-font); }
.mv-pick { position: absolute; inset-inline: 0; top: calc(100% + 4px); z-index: 6; overflow: hidden; border-radius: var(--mini-r-md); border: 1px solid var(--mini-line); background: var(--mini-void); box-shadow: 0 10px 28px rgb(0 0 0 / .18); }
.mv-pick[hidden] { display: none; }
.mv-pick > div { padding: 6px; border-bottom: 1px solid var(--mini-line); display: flex; flex-direction: column; }
.mv-pick ul { list-style: none; margin: 0; padding: 3px 0; max-height: 200px; overflow-y: auto; }
.mv-pick li { display: flex; align-items: center; gap: 8px; padding: 7px 10px; font-size: 12.5px; cursor: pointer; }
.mv-pick li[aria-selected="true"] { background: var(--mini-panel); }
.mv-pick li span { flex: 1; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.mv-pick li small { color: var(--mini-dim); font-variant-numeric: tabular-nums; }
.mv-suffix { position: absolute; inset-inline-end: 10px; top: 50%; transform: translateY(-50%); pointer-events: none; color: var(--mini-dim); font-size: 12px; }
.mv-bad { border-color: var(--mv-ink-red) !important; }
.mv-err:empty, .mv-status:empty { display: none; }
.mv-status { color: var(--mini-dim); font-size: 11.5px; }
.mv-rowlinks { display: flex; align-items: center; flex-wrap: wrap; gap: 2px 10px; }
.mv-link { border: 0; background: transparent; padding: 2px 0; color: var(--mv-ink-accent); font: 600 12px/1.3 var(--mini-font); cursor: pointer; }
.mv-pair { display: flex; gap: 6px; padding-top: 4px; }
.mv-pair > * { flex: 1; min-width: 0; }
.mv-more { display: flex; flex-direction: column; gap: 10px; }
.mv-more > summary { cursor: pointer; list-style: none; display: flex; align-items: center; gap: 6px; font: 600 12px/1.3 var(--mini-font); color: var(--mv-ink-accent); }
.mv-more > summary::-webkit-details-marker { display: none; }
.mv-more > summary::before { content: ""; width: 5px; height: 5px; border: solid currentColor; border-width: 0 1.5px 1.5px 0; transform: rotate(-45deg); transition: transform .15s; }
.mv-more[open] > summary::before { transform: rotate(45deg); }
.mv-coords > summary { color: var(--mini-dim); font-weight: 500; }
.mv-more-body { display: flex; flex-direction: column; gap: 10px; }
@media (prefers-reduced-motion: reduce) { .mv-more > summary::before { transition: none; } }
`;

type Read<T> = () => T | undefined;
export interface FieldBox<T> {
  el: HTMLElement;
  /** The first box, for a label's `for` and for focus. */
  input: HTMLInputElement;
  /** The answer, undefined when empty; throws the sentence that stops the send. */
  read: Read<T>;
}

const make = <K extends keyof HTMLElementTagNameMap>(tag: K, props: Partial<HTMLElementTagNameMap[K]> = {}, children: (Node | string)[] = []): HTMLElementTagNameMap[K] => {
  const node = document.createElement(tag);
  Object.assign(node, props);
  for (const c of children) node.append(c);
  return node;
};

/** A line under a control that says what is wrong, and marks the control while it does. */
function errorLine(control: HTMLElement): { line: HTMLElement; say(text: string): void } {
  const line = make("p", { className: "mv-err" });
  line.setAttribute("role", "alert");
  return {
    line,
    say(text: string) {
      line.textContent = text;
      control.classList.toggle("mv-bad", !!text);
      if (text) control.setAttribute("aria-invalid", "true");
      else control.removeAttribute("aria-invalid");
    },
  };
}

// ── pure rules ────────────────────────────────────────────────────────────────────────────────

/** The worker's email check (`EMAIL_RE`, template-eval.ts). */
export const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export function emailProblem(raw: string): string {
  const v = raw.trim().toLowerCase();
  return !v || EMAIL_RE.test(v) ? "" : t("That email address doesn't look right.");
}

/** What the worker's `+` and 8–15 digits refuse (its PHONE_RE), as a sentence; empty is not a problem here. */
export function phoneProblem(e164: string): string {
  return !e164 || /^\+[0-9]{8,15}$/.test(e164) ? "" : t("That phone number does not look right.");
}

/** The place boxes as the worker's `location`: `{value}` (undefined when empty) or `{problem}`. */
export function placeValue(address: string, lat: string, lng: string): { value?: { address?: string; lat?: number; lng?: number }; problem?: string } {
  const a = address.trim();
  const la = lat.trim().replace(",", ".");
  const lo = lng.trim().replace(",", ".");
  if (!la !== !lo) return { problem: t("Give both latitude and longitude.") };
  const out: { address?: string; lat?: number; lng?: number } = {};
  if (a) out.address = a;
  if (la) {
    const y = Number(la);
    const x = Number(lo);
    if (!Number.isFinite(y) || !Number.isFinite(x) || Math.abs(y) > 90 || Math.abs(x) > 180) return { problem: t("Give both latitude and longitude.") };
    out.lat = y;
    out.lng = x;
  }
  return a || la ? { value: out } : {};
}

// ── the builders ──────────────────────────────────────────────────────────────────────────────

let seq = 0;

/** ONE PHONE FIELD. `country`: the business's, which prefills its code (the page states it). */
export function phoneField(opts: { value?: unknown; country?: string | null; locale?: string }): FieldBox<string> {
  const nameOf = (iso: string): string => regionName(iso, opts.locale);
  const homeIso = countryDial(opts.country)?.iso ?? null;
  const start = phoneTextFor(typeof opts.value === "string" ? opts.value : "", opts.country, !!homeIso);
  let picked: string | null = start.iso && start.iso !== homeIso ? start.iso : null;
  const prefer = (): string | null => picked ?? homeIso;

  const input = make("input", { type: "tel", inputMode: "tel", autocomplete: "tel", className: "mv-tel", value: start.value });
  const flag = make("button", { type: "button", className: "mv-flag" });
  flag.setAttribute("aria-haspopup", "listbox");
  flag.setAttribute("aria-expanded", "false");
  const listId = `mv-countries-${seq++}`;
  const search = make("input", { type: "search", placeholder: t("Country or code"), autocomplete: "off" });
  search.setAttribute("aria-label", t("Country or code"));
  search.setAttribute("role", "combobox");
  search.setAttribute("aria-expanded", "true");
  search.setAttribute("aria-controls", listId);
  const list = make("ul", { id: listId });
  list.setAttribute("role", "listbox");
  flag.setAttribute("aria-controls", listId);
  const pick = make("div", { className: "mv-pick", hidden: true }, [make("div", {}, [search]), list]);
  const wrap = make("div", { className: "mv-phone" }, [flag, input, pick]);
  const err = errorLine(input);
  const box = make("div", { className: "mv-box" }, [wrap, err.line]);

  const drawFlag = (): void => {
    const d = splitPhoneText(input.value, prefer()).entry;
    const glyph = make("b", { textContent: d ? flagOf(d.iso) : "🌐" });
    glyph.setAttribute("aria-hidden", "true");
    flag.replaceChildren(glyph, "▾");
    flag.setAttribute("aria-label", d ? `${nameOf(d.iso)} (+${d.code}). ${t("Choose a country")}` : t("Choose a country"));
  };
  const apply = (edit: PhoneEdit, touchedCode: boolean): void => {
    const before = splitPhoneText(input.value, prefer()).code;
    input.value = edit.value;
    // The panel is in a shadow root, where `document.activeElement` is the host: ask the root.
    if ((input.getRootNode() as Document | ShadowRoot).activeElement === input) input.setSelectionRange(edit.caret, edit.caret);
    if (touchedCode && splitPhoneText(edit.value, prefer()).code !== before) picked = null;
    err.say("");
    drawFlag();
  };
  const caret = (): [number, number] => {
    const s = input.selectionStart ?? input.value.length;
    return [s, input.selectionEnd ?? s];
  };
  input.addEventListener("input", () => apply(editPhone(input.value, caret()[0], prefer()), true));
  input.addEventListener("keydown", (e) => {
    const [s, end] = caret();
    if (e.key === "Backspace") {
      e.preventDefault();
      apply(backspacePhone(input.value, s, end, prefer()), true);
    } else if (e.key === "Delete") {
      e.preventDefault();
      apply(deletePhone(input.value, s, end, prefer()), true);
    } else if ((e.key === "Home" || (e.key === "ArrowLeft" && s <= 1 && s === end)) && !e.shiftKey) {
      e.preventDefault();
      input.setSelectionRange(1, 1);
    } else if (e.key === "ArrowDown" && e.altKey) {
      e.preventDefault();
      open();
    }
  });
  input.addEventListener("paste", (e) => {
    const text = e.clipboardData?.getData("text") ?? "";
    if (!text) return;
    e.preventDefault();
    const [s, end] = caret();
    apply(pastePhone(input.value, s, end, text, prefer()), true);
  });
  const clamp = (): void => {
    const [s, end] = caret();
    if (s < 1) input.setSelectionRange(1, Math.max(1, end));
  };
  for (const ev of ["click", "keyup", "select"]) input.addEventListener(ev, clamp);
  // Arriving by Tab lands before the `+` or selects it all: what is typed next belongs after the code.
  input.addEventListener("focus", () =>
    setTimeout(() => {
      const [s, end] = caret();
      if (end <= 1 || (s === 0 && end === input.value.length)) input.setSelectionRange(input.value.length, input.value.length);
    }, 0),
  );
  input.addEventListener("blur", () => err.say(phoneProblem(phoneE164(input.value, prefer()))));

  let results: CallingEntry[] = [];
  let active = 0;
  const drawList = (): void => {
    const d = splitPhoneText(input.value, prefer()).entry;
    results = searchCountries(search.value, nameOf, [...new Set([d?.iso, picked, homeIso].filter((x): x is string => !!x))]);
    if (active >= results.length) active = 0;
    list.replaceChildren(
      ...results.map((c, i) => {
        const li = make("li", { id: `${listId}-${c.iso}` }, [make("b", { textContent: flagOf(c.iso) }), make("span", { textContent: nameOf(c.iso) }), make("small", { textContent: `+${c.code}${c.area ? ` ${c.area[0]}` : ""}` })]);
        li.setAttribute("role", "option");
        li.setAttribute("aria-selected", i === active ? "true" : "false");
        li.addEventListener("mousedown", (e) => e.preventDefault());
        li.addEventListener("click", () => choose(c));
        return li;
      }),
    );
    if (!results.length) list.append(make("li", { textContent: t("No country matches.") }));
    if (results[active]) search.setAttribute("aria-activedescendant", `${listId}-${results[active]!.iso}`);
    else search.removeAttribute("aria-activedescendant");
  };
  const open = (): void => {
    pick.hidden = false;
    flag.setAttribute("aria-expanded", "true");
    search.value = "";
    active = 0;
    drawList();
    search.focus();
  };
  const close = (refocus: boolean): void => {
    pick.hidden = true;
    flag.setAttribute("aria-expanded", "false");
    if (refocus) {
      input.focus();
      input.setSelectionRange(input.value.length, input.value.length);
    }
  };
  const choose = (c: CallingEntry): void => {
    picked = c.iso;
    apply(swapCode(input.value, c.iso, c.iso), false);
    close(true);
  };
  flag.addEventListener("click", () => (pick.hidden ? open() : close(true)));
  search.addEventListener("input", () => {
    active = 0;
    drawList();
  });
  search.addEventListener("keydown", (e) => {
    if (!["ArrowDown", "ArrowUp", "Enter", "Escape", "Home", "End"].includes(e.key)) return;
    // The panel listens for Escape (close the sheet); the picker's own keys stop here.
    e.preventDefault();
    e.stopPropagation();
    const n = results.length;
    if (e.key === "ArrowDown") active = n ? (active + 1) % n : 0;
    else if (e.key === "ArrowUp") active = n ? (active - 1 + n) % n : 0;
    else if (e.key === "Home") active = 0;
    else if (e.key === "End") active = Math.max(0, n - 1);
    else if (e.key === "Enter" && results[active]) return choose(results[active]!);
    else if (e.key === "Escape") return close(true);
    drawList();
    list.querySelector('[aria-selected="true"]')?.scrollIntoView?.({ block: "nearest" });
  });
  box.addEventListener("focusout", (e) => {
    if (!pick.hidden && !wrap.contains(e.relatedTarget as Node | null)) close(false);
  });

  drawFlag();
  return {
    el: box,
    input,
    read: () => {
      const v = phoneE164(input.value, prefer());
      const problem = phoneProblem(v);
      err.say(problem);
      if (problem) throw new Error(problem);
      return v || undefined;
    },
  };
}

/** ONE EMAIL FIELD: the email keyboard and autofill, and the sentence under it. */
export function emailField(opts: { value?: unknown; placeholder?: string }): FieldBox<string> {
  const input = make("input", { type: "email", inputMode: "email", autocomplete: "email", placeholder: opts.placeholder || "name@example.com", spellcheck: false });
  input.setAttribute("autocapitalize", "off");
  if (typeof opts.value === "string") input.value = opts.value;
  const err = errorLine(input);
  input.addEventListener("blur", () => err.say(emailProblem(input.value)));
  input.addEventListener("input", () => {
    if (!emailProblem(input.value)) err.say("");
  });
  return {
    el: make("div", { className: "mv-box" }, [input, err.line]),
    input,
    read: () => {
      const problem = emailProblem(input.value);
      err.say(problem);
      if (problem) throw new Error(problem);
      return input.value.trim().toLowerCase() || undefined;
    },
  };
}

/** ONE PLACE FIELD: the address, "Use my location", and "Enter coordinates". */
export function placeField(opts: { value?: unknown; placeholder?: string }): FieldBox<{ address?: string; lat?: number; lng?: number }> {
  const def = (opts.value && typeof opts.value === "object" ? opts.value : typeof opts.value === "string" ? { address: opts.value } : {}) as { address?: unknown; lat?: unknown; lng?: unknown };
  const address = make("input", { type: "text", autocomplete: "street-address", placeholder: opts.placeholder || t("Street, number, city") });
  if (typeof def.address === "string") address.value = def.address;
  const num = (label: string): HTMLInputElement => {
    const b = make("input", { type: "number", inputMode: "decimal", step: "any", placeholder: label });
    b.setAttribute("aria-label", label);
    return b;
  };
  const lat = num(t("Latitude"));
  const lng = num(t("Longitude"));
  const coords = make("details", { className: "mv-more mv-coords" }, [make("summary", { textContent: t("Enter coordinates") }), make("div", { className: "mv-pair" }, [lat, lng])]);
  if (typeof def.lat === "number" && typeof def.lng === "number") {
    lat.value = String(def.lat);
    lng.value = String(def.lng);
    coords.open = true;
  }
  const err = errorLine(lat);
  const box = make("div", { className: "mv-box" }, [address]);
  const geo = typeof navigator !== "undefined" ? navigator.geolocation : undefined;
  if (geo) {
    const status = make("span", { className: "mv-status" });
    status.setAttribute("aria-live", "polite");
    const here = make("button", { type: "button", className: "mv-link", textContent: t("Use my location") });
    here.addEventListener("click", () => {
      status.textContent = t("Finding your location…");
      here.disabled = true;
      geo.getCurrentPosition(
        (p) => {
          here.disabled = false;
          lat.value = p.coords.latitude.toFixed(6);
          lng.value = p.coords.longitude.toFixed(6);
          coords.open = true;
          err.say("");
          status.textContent = t("Location added.");
        },
        () => {
          here.disabled = false;
          status.textContent = t("The browser did not share a location.");
        },
        { enableHighAccuracy: true, timeout: 15_000, maximumAge: 60_000 },
      );
    });
    box.append(make("div", { className: "mv-rowlinks" }, [here, status]));
  }
  box.append(coords, err.line);
  for (const b of [lat, lng]) b.addEventListener("input", () => err.say(""));
  return {
    el: box,
    input: address,
    read: () => {
      const r = placeValue(address.value, lat.value, lng.value);
      err.say(r.problem ?? "");
      if (r.problem) {
        coords.open = true;
        throw new Error(r.problem);
      }
      return r.value;
    },
  };
}

/** A box with its unit inside it, at the end (`EUR`, `%`). Answers the wrapper. */
export function withSuffix(input: HTMLInputElement, suffix: string | undefined): HTMLElement {
  if (!suffix) return input;
  const s = make("span", { className: "mv-suffix", textContent: suffix });
  s.setAttribute("aria-hidden", "true");
  input.style.paddingInlineEnd = `${(1.6 + suffix.length * 0.62).toFixed(1)}em`;
  return make("div", { className: "mv-affix" }, [input, s]);
}

/** A textarea whose single line is a text box's height, growing with what is typed. */
export function grow(ta: HTMLTextAreaElement): HTMLTextAreaElement {
  ta.rows = 1;
  ta.classList.add("mv-grow");
  const fit = (): void => {
    ta.style.height = "auto";
    ta.style.height = `${Math.min(ta.scrollHeight + 2, 200)}px`;
  };
  ta.addEventListener("input", fit);
  return ta;
}

/** The "More details" disclosure: the tucked questions are drawn into `body`. */
export function moreDetails(): { el: HTMLDetailsElement; body: HTMLElement } {
  const body = make("div", { className: "mv-more-body" });
  return { el: make("details", { className: "mv-more" }, [make("summary", { textContent: t("More details") }), body]), body };
}
