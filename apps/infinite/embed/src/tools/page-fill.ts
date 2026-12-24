/**
 * WHO GETS IT. Nobody by default. `tools.fill` is off unless the owner turned it on (`site-config.ts`),
 * and with `capabilities.highlight` off it is not built either, because a fill that cannot end on the
 * button is half the tool and leaves a form the visitor did not know was changed.
 *
 * WHY IT IS HERE AND NOT IN `e.js`. Only a model calls it, and every model turn runs in `m/brain.js`
 * (`brain-impl.ts::embedToolTable`), so this file, its refusal rules and its description ride in that
 * lazy module and `e.js` carries only the switch. A site that never loads a brain never downloads it.
 *
 * WHAT IT REFUSES, per field, with the reason in the result so the model can tell the visitor to type
 * it themselves: passwords, hidden fields, file pickers and every input type not on the list below;
 * anything inside `[data-infinite-private]` (the host's "do not read" mark, so also "do not write") or
 * inside the embed's own `[data-infinite-agent]`; disabled and read-only fields; any field whose name,
 * id, autocomplete or label reads as a secret or as payment data; and a text field with no size on
 * the page, which is what a honeypot looks like (filling one gets a visitor flagged as a bot).
 */

import type { Tool } from "@00/agent-runtime";
import type { PageBridge } from "../page/bridge.js";
import type { SiteCapabilities, SiteConfig } from "../site-config.js";
import { SITE_TOOL_CAPABILITY, applySpecialTools } from "./index.js";

/** At most this many fields per call, and this many characters per value. */
export const FILL_MAX_FIELDS = 20;
export const FILL_MAX_VALUE = 2_000;

/** The input types it types into. Everything else (password, hidden, file, submit, button, image…) is refused. */
export const FILL_INPUT_TYPES = [
  "text", "email", "tel", "url", "number", "search", "date", "time", "datetime-local", "month", "week", "color", "range",
  "checkbox", "radio",
] as const;

/**
 * NAMES THAT READ AS A SECRET OR AS PAYMENT DATA, checked against the field's name, id, autocomplete,
 * aria-label and placeholder after camelCase is split and everything is lowercased (`apiKey` → `api key`).
 *
 * The label is read as well as the name because a component-built form often has neither a name nor an
 * id, and "API key" in the placeholder is then the only thing that says what the field is. It refuses
 * too much rather than too little on purpose: a refused field costs the visitor a few keystrokes, a
 * filled one could cost them their card. No lookbehind, so the pattern parses in older Safari.
 */
const SECRET_FIELD =
  /pass ?(?:word|wd|phrase|code)|(?:^|[^a-z])(?:pwd|pin|ssn|cvc|cvv|csc|iban|otp)(?:[^a-z]|$)|token|secret|(?:api|private|access)[ _-]?key|(?:card|account|routing)[ _-]?(?:number|num|no)(?:[^a-z]|$)|credit[ _-]?card|security[ _-]?code|social[ _-]?security|(?:^|[^a-z])cc[ _-]?(?:num|number|cvc|cvv|csc|exp|name|type)/;

/** Autocomplete tokens that are always refused, whatever the field is called. */
const SECRET_AUTOCOMPLETE = /^(?:cc-.*|current-password|new-password|one-time-code)$/;

export interface FillField {
  target: string;
  value: unknown;
}

export interface FillResult {
  filled: string[];
  refused: { target: string; reason: string }[];
  pointedAt: string | null;
}

/**
 * The browser's own element classes and `Event`, passed in rather than read off `globalThis` so the
 * tests can hand a fake realm to a node process with no DOM library.
 */
export interface FillRealm {
  HTMLInputElement: { prototype: object };
  HTMLTextAreaElement: { prototype: object };
  HTMLSelectElement: { prototype: object };
  Event: new (type: string, init?: EventInit) => Event;
}

type Field = HTMLInputElement & HTMLTextAreaElement & HTMLSelectElement;

const words = (s: string | null | undefined): string => (s ?? "").replace(/([a-z])([A-Z])/g, "$1 $2").toLowerCase();

/** The prototype's own setter: what makes React and Vue see the change (their trackers sit on the instance). */
function nativeSet(proto: object, prop: "value" | "checked", el: Element, v: unknown): void {
  const setter = Object.getOwnPropertyDescriptor(proto, prop)?.set;
  if (setter) setter.call(el, v);
  else (el as unknown as Record<string, unknown>)[prop] = v;
}

/** `true`, `"true"`, `"on"`, `"yes"`, `"checked"` and `1` tick a box; anything else unticks it. */
const truthy = (v: unknown): boolean => v === true || v === 1 || /^(?:true|on|yes|checked|1)$/i.test(String(v).trim());

/**
 * Why this element may not be filled with this value, or null when it may. The one place the rules are,
 * so the tests read them case by case.
 */
export function refusal(el: Element | null, value: unknown): string | null {
  if (!el) return "no element matches it";
  if (el.closest("[data-infinite-agent]")) return "it is part of the chat itself";
  if (el.closest("[data-infinite-private]")) return "it is in a part of the page the site keeps private";
  const tag = el.tagName;
  if (tag !== "INPUT" && tag !== "TEXTAREA" && tag !== "SELECT") {
    return el.getAttribute("contenteditable") != null && el.getAttribute("contenteditable") !== "false"
      ? "it is a rich-text editor, which only the visitor can type into"
      : "it is not a form field";
  }
  const type = tag === "INPUT" ? (el.getAttribute("type") ?? "text").trim().toLowerCase() || "text" : tag.toLowerCase();
  if (type === "password") return "it is a password field";
  if (type === "hidden") return "it is a hidden field";
  if (type === "file") return "it is a file picker";
  if (tag === "INPUT" && !(FILL_INPUT_TYPES as readonly string[]).includes(type)) return `a ${type} input is not a field it fills`;
  const f = el as Field;
  if (f.disabled || el.hasAttribute("disabled") || el.closest("fieldset[disabled]")) return "it is disabled";
  if (f.readOnly || el.hasAttribute("readonly")) return "it is read-only";
  const auto = words(el.getAttribute("autocomplete"));
  if (auto.split(/\s+/).some((token) => SECRET_AUTOCOMPLETE.test(token))) {
    return "it asks for a password, a one-time code or payment details";
  }
  for (const attr of ["name", "id", "aria-label", "placeholder"]) {
    if (SECRET_FIELD.test(words(el.getAttribute(attr)))) return "it looks like a password, a secret or payment details";
  }
  if (SECRET_FIELD.test(auto)) return "it looks like a password, a secret or payment details";
  if (typeof value !== "string" && typeof value !== "number" && typeof value !== "boolean") return "the value is not text";
  if (String(value).length > FILL_MAX_VALUE) return `the value is longer than ${FILL_MAX_VALUE} characters`;
  // A text field the page gives no size is a honeypot more often than not. Ticks and radios are
  // exempt: a styled checkbox hides the real input and draws its own.
  if (type !== "checkbox" && type !== "radio" && typeof el.getBoundingClientRect === "function") {
    const box = el.getBoundingClientRect();
    if (box.width === 0 && box.height === 0) return "it is not visible on the page";
  }
  return null;
}

/** The option a select should land on: by value first, then by its visible text, ignoring case. */
function optionFor(select: HTMLSelectElement, wanted: string): HTMLOptionElement | null {
  const options = Array.from(select.options ?? []);
  const text = wanted.trim().toLowerCase();
  return (
    options.find((o) => o.value === wanted) ??
    options.find((o) => (o.textContent ?? o.label ?? "").replace(/\s+/g, " ").trim().toLowerCase() === text) ??
    null
  );
}

/** Set one field and tell the page, or say why not. Only `input` and `change` are dispatched. */
function fillOne(el: Element, value: unknown, realm: FillRealm): string | null {
  const fire = (): void => {
    el.dispatchEvent(new realm.Event("input", { bubbles: true }));
    el.dispatchEvent(new realm.Event("change", { bubbles: true }));
  };
  if (el.tagName === "SELECT") {
    const option = optionFor(el as HTMLSelectElement, String(value));
    if (!option) return `it has no option called "${String(value).slice(0, 80)}"`;
    if (option.disabled) return "that option is disabled";
    nativeSet(realm.HTMLSelectElement.prototype, "value", el, option.value);
    fire();
    return null;
  }
  if (el.tagName === "TEXTAREA") {
    nativeSet(realm.HTMLTextAreaElement.prototype, "value", el, String(value));
    fire();
    return null;
  }
  const type = (el.getAttribute("type") ?? "text").toLowerCase();
  if (type === "checkbox" || type === "radio") {
    nativeSet(realm.HTMLInputElement.prototype, "checked", el, truthy(value));
    fire();
    return null;
  }
  const text = String(value);
  nativeSet(realm.HTMLInputElement.prototype, "value", el, text);
  // A date, number or colour field quietly empties a value it cannot parse; say so rather than "filled".
  if (text !== "" && (el as HTMLInputElement).value === "") return `the field did not accept "${text.slice(0, 80)}" (it expects a ${type})`;
  fire();
  return null;
}

/**
 * THE FILL ITSELF: each field in order, then one pointer at `submit` when anything was filled. A field
 * past the twentieth is refused, not dropped, so the model knows to make a second call.
 */
export function fillPage(
  page: Pick<PageBridge, "find" | "highlight">,
  fields: readonly FillField[],
  submit?: string,
  note?: string,
  realm: FillRealm = globalThis as unknown as FillRealm,
): FillResult {
  const result: FillResult = { filled: [], refused: [], pointedAt: null };
  fields.forEach((field, i) => {
    const target = typeof field?.target === "string" ? field.target : "";
    if (i >= FILL_MAX_FIELDS) {
      result.refused.push({ target, reason: `only ${FILL_MAX_FIELDS} fields fit in one call; fill the rest in another` });
      return;
    }
    const el = target && page.find ? page.find(target) : null;
    const reason = refusal(el, field?.value) ?? fillOne(el!, field.value, realm);
    if (reason) result.refused.push({ target, reason });
    else result.filled.push(target);
  });
  if (result.filled.length && submit && page.highlight(submit, note?.slice(0, 140) || undefined)) result.pointedAt = submit;
  return result;
}

/** The tool itself. `page` is the loader's bridge, whose `highlight` the chat module's guide has taken over. */
export function pageFillTool(page: PageBridge, realm?: FillRealm): Tool {
  return {
    schema: {
      name: "page_fill",
      description:
        "Type values into form fields on the page the visitor is on, then point at the button that saves or sends them. " +
        "It NEVER presses that button: the visitor checks what you filled and presses it themselves. " +
        "Fill only what the visitor asked for or confirmed, never invented, and never passwords, codes or payment details " +
        "(those fields are refused). target: a ref from page_current or a CSS selector. value: text; an option's value or " +
        "visible text for a select; true or false for a checkbox or radio. At most 20 fields of 2,000 characters. Always " +
        "pass submit (the Save or Send button's ref) and a short note in the visitor's language, like \"Check these, then " +
        "press Save\". The result lists what was filled, what was refused and why, and what it pointed at; if pointedAt " +
        "is null, point at the button with page_highlight.",
      parameters: {
        type: "object",
        properties: {
          fields: {
            type: "array",
            items: {
              type: "object",
              properties: {
                target: { type: "string" },
                // One plain type, because not every provider takes a list of them: "true" and "false"
                // tick and untick a box (`truthy` above).
                value: { type: "string", description: "The text, the option, or true/false for a checkbox or radio." },
              },
              required: ["target", "value"],
            },
          },
          submit: { type: "string", description: "The Save or Send button: a ref or a CSS selector. Pointed at, never pressed." },
          note: { type: "string", description: "≤ 140 characters, shown beside the button." },
        },
        required: ["fields"],
      },
    },
    tier: "safe",
    async run(args) {
      if (!Array.isArray(args.fields) || !args.fields.length) return { output: "page_fill needs fields: [{ target, value }].", isError: true };
      const submit = typeof args.submit === "string" && args.submit ? args.submit : undefined;
      const note = typeof args.note === "string" ? args.note : undefined;
      return { output: JSON.stringify(fillPage(page, args.fields as FillField[], submit, note, realm)) };
    },
  };
}

/**
 * The site table with `page_fill` added where the owner allows it: a page to fill, `capabilities.highlight`
 * on (it ends by pointing), and `tools.fill` on, which `applySpecialTools` decides, the same gate that takes
 * `site_crawl` out. Everything else comes back as it was given.
 */
export function withPageFill(
  tools: Tool[],
  page: PageBridge | undefined,
  capabilities: SiteCapabilities,
  config: Pick<SiteConfig, "tools"> = {},
): Tool[] {
  if (!page || !capabilities[SITE_TOOL_CAPABILITY.page_fill!]) return tools;
  return applySpecialTools([...tools, pageFillTool(page)], config);
}
