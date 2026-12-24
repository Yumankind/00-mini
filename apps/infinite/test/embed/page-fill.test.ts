/**
 * `page_fill`: it types into fields and
 * points at the button, and it never presses anything.
 *
 * Node, no DOM library: the fields are small fakes whose `value` and `checked` live on fake
 * HTMLInputElement / HTMLTextAreaElement / HTMLSelectElement prototypes, exactly where the browser keeps
 * them, and each instance carries its own `value` accessor the way React's value tracker does. So a test
 * can tell the prototype's setter (which a framework notices) from a plain assignment (which it does not).
 */
import { describe, expect, it } from "vitest";
import type { Tool } from "@00/agent-runtime";
import {
  FILL_MAX_FIELDS,
  FILL_MAX_VALUE,
  fillPage,
  pageFillTool,
  refusal,
  withPageFill,
  type FillRealm,
} from "../../embed/src/tools/page-fill.js";
import { embedToolTable } from "../../embed/src/brain-impl.js";
import { DEFAULT_CAPABILITIES } from "../../embed/src/site-config.js";
import type { PageBridge } from "../../embed/src/page/bridge.js";

// ── the fake realm ──────────────────────────────────────────────────────────────────────────────

class FakeEvent {
  constructor(
    public type: string,
    public init: EventInit = {},
  ) {}
  get bubbles(): boolean {
    return !!this.init.bubbles;
  }
}

class FakeEl {
  tagName: string;
  attrs: Record<string, string>;
  parent: FakeEl | null = null;
  events: FakeEvent[] = [];
  /** What the instance-level tracker saw: a plain `el.value = x` lands here, a prototype setter does not. */
  trackerWrites: unknown[] = [];
  size = { width: 120, height: 24 };
  _value = "";
  _checked = false;
  options: { value: string; textContent: string; disabled?: boolean }[] = [];

  constructor(tag: string, attrs: Record<string, string> = {}) {
    this.tagName = tag.toUpperCase();
    this.attrs = attrs;
    // React puts a `value` property on the INSTANCE that records what it last saw; a plain assignment
    // goes through it (and React then thinks nothing changed). The prototype setter walks past it.
    Object.defineProperty(this, "value", {
      configurable: true,
      get: () => this._value,
      set: (v: unknown) => {
        this.trackerWrites.push(v);
        this._value = String(v);
      },
    });
  }
  getAttribute(name: string): string | null {
    return name in this.attrs ? this.attrs[name]! : null;
  }
  hasAttribute(name: string): boolean {
    return name in this.attrs;
  }
  get disabled(): boolean {
    return this.hasAttribute("disabled");
  }
  get readOnly(): boolean {
    return this.hasAttribute("readonly");
  }
  closest(selector: string): FakeEl | null {
    const tests = selector.split(",").map((s) => s.trim());
    for (let el: FakeEl | null = this; el; el = el.parent) {
      for (const sel of tests) {
        const attr = /^\[([\w-]+)\]$/.exec(sel)?.[1];
        if (attr && el.hasAttribute(attr)) return el;
        const tagged = /^(\w+)\[([\w-]+)\]$/.exec(sel);
        if (tagged && el.tagName === tagged[1]!.toUpperCase() && el.hasAttribute(tagged[2]!)) return el;
      }
    }
    return null;
  }
  dispatchEvent(event: FakeEvent): boolean {
    this.events.push(event);
    return true;
  }
  getBoundingClientRect(): { width: number; height: number } {
    return this.size;
  }
  in(parent: FakeEl): this {
    this.parent = parent;
    return this;
  }
}

/** Every write the prototype setters received, in order. */
const protoWrites: { proto: string; prop: string; value: unknown }[] = [];

function proto(name: string, props: ("value" | "checked")[]): { prototype: object } {
  const prototype: Record<string, unknown> = {};
  for (const prop of props) {
    Object.defineProperty(prototype, prop, {
      configurable: true,
      get(this: FakeEl) {
        return prop === "value" ? this._value : this._checked;
      },
      set(this: FakeEl, v: unknown) {
        protoWrites.push({ proto: name, prop, value: v });
        // A number input empties a value it cannot parse, as the browser does.
        if (prop === "value" && this.attrs.type === "number" && !/^-?\d+(\.\d+)?$/.test(String(v))) this._value = "";
        else if (prop === "value") this._value = String(v);
        else this._checked = !!v;
      },
    });
  }
  return { prototype };
}

const REALM: FillRealm = {
  HTMLInputElement: proto("input", ["value", "checked"]),
  HTMLTextAreaElement: proto("textarea", ["value"]),
  HTMLSelectElement: proto("select", ["value"]),
  Event: FakeEvent as unknown as FillRealm["Event"],
};

function fakePage(elements: Record<string, FakeEl>): PageBridge & { pointed: string[] } {
  const pointed: string[] = [];
  return {
    pointed,
    current: () => ({ url: "", title: "", tree: [], scroll: { y: 0, height: 0, percent: 0 }, authState: "anon" }),
    open: async () => ({ ok: true, message: "" }),
    scrollTo: () => true,
    highlight: (t, note) => {
      if (!(t in elements)) return false;
      pointed.push(`${t}${note ? ` "${note}"` : ""}`);
      return true;
    },
    ring: () => {},
    find: (t) => (elements[t] as unknown as Element) ?? null,
    describe: () => null,
    clearHighlights: () => {},
  };
}

const el = (tag: string, attrs: Record<string, string> = {}) => new FakeEl(tag, attrs);
const asEl = (e: FakeEl) => e as unknown as Element;

// ── the rules ───────────────────────────────────────────────────────────────────────────────────

describe("which fields page_fill fills", () => {
  it("fills every allowed input type, a textarea and a select", () => {
    for (const type of ["text", "email", "tel", "url", "number", "search", "date", "time", "datetime-local", "month", "week", "color", "range", "checkbox", "radio"]) {
      expect(refusal(asEl(el("input", { type })), "1"), type).toBeNull();
    }
    expect(refusal(asEl(el("input")), "no type means text")).toBeNull();
    expect(refusal(asEl(el("textarea")), "hello")).toBeNull();
    expect(refusal(asEl(el("select")), "b")).toBeNull();
  });

  it("refuses, one reason per rule", () => {
    const cases: [FakeEl | null, unknown, RegExp][] = [
      [null, "x", /no element/],
      [el("input", { type: "password" }), "x", /password field/],
      [el("input", { type: "hidden" }), "x", /hidden field/],
      [el("input", { type: "file" }), "x", /file picker/],
      [el("input", { type: "submit" }), "x", /submit input is not a field/],
      [el("input", { type: "button" }), "x", /button input is not a field/],
      [el("div", { contenteditable: "true" }), "x", /rich-text editor/],
      [el("button"), "x", /not a form field/],
      [el("input").in(el("section", { "data-infinite-private": "" })), "x", /private/],
      [el("input").in(el("div", { "data-infinite-agent": "panel" })), "x", /chat itself/],
      [el("input", { disabled: "" }), "x", /disabled/],
      [el("input").in(el("fieldset", { disabled: "" })), "x", /disabled/],
      [el("input", { readonly: "" }), "x", /read-only/],
      [el("input", { autocomplete: "cc-number" }), "4242", /payment/],
      [el("input", { autocomplete: "billing cc-exp" }), "12/30", /payment/],
      [el("input", { autocomplete: "current-password" }), "x", /password/],
      [el("input", { autocomplete: "new-password" }), "x", /password/],
      [el("input", { autocomplete: "one-time-code" }), "123456", /one-time code/],
      [el("input", { name: "user_password" }), "x", /secret/],
      [el("input", { id: "apiKey" }), "x", /secret/],
      [el("input", { name: "access_token" }), "x", /secret/],
      [el("input", { name: "webhookSecret" }), "x", /secret/],
      [el("input", { name: "cardNumber" }), "x", /payment/],
      [el("input", { name: "cc-num" }), "x", /payment/],
      [el("input", { name: "cvc" }), "x", /payment/],
      [el("input", { id: "card_cvv" }), "x", /payment/],
      [el("input", { name: "iban" }), "x", /payment/],
      [el("input", { name: "ssn" }), "x", /payment/],
      [el("input", { "aria-label": "API key" }), "x", /secret/],
      [el("input", { placeholder: "Your password" }), "x", /secret/],
      [el("input"), { nested: true }, /not text/],
      [el("input"), "x".repeat(FILL_MAX_VALUE + 1), /longer than 2000/],
    ];
    for (const [node, value, reason] of cases) {
      const why = refusal(node ? asEl(node) : null, value);
      expect(why, `${node?.tagName} ${JSON.stringify(node?.attrs)}`).toMatch(reason);
    }
  });

  it("refuses a text field with no size (a honeypot), but not a styled checkbox", () => {
    const trap = el("input", { name: "website" });
    trap.size = { width: 0, height: 0 };
    expect(refusal(asEl(trap), "x")).toMatch(/not visible/);
    const box = el("input", { type: "checkbox" });
    box.size = { width: 0, height: 0 };
    expect(refusal(asEl(box), true)).toBeNull();
  });

  it("does not take an ordinary field for a secret", () => {
    for (const name of ["email", "firstName", "company", "passport_country", "shipping_address", "display_name", "spinner", "message"]) {
      expect(refusal(asEl(el("input", { name })), "x"), name).toBeNull();
    }
    expect(refusal(asEl(el("input")), "x".repeat(FILL_MAX_VALUE))).toBeNull();
  });
});

// ── the writing ─────────────────────────────────────────────────────────────────────────────────

describe("how page_fill sets a value", () => {
  it("uses the prototype's own setter and then dispatches input and change, bubbling", () => {
    protoWrites.length = 0;
    const name = el("input", { name: "name" });
    const bio = el("textarea", { name: "bio" });
    const page = fakePage({ "#name": name, "#bio": bio });
    const out = fillPage(page, [{ target: "#name", value: "Ada" }, { target: "#bio", value: "Maths." }], undefined, undefined, REALM);
    expect(out.filled).toEqual(["#name", "#bio"]);
    expect(protoWrites).toEqual([
      { proto: "input", prop: "value", value: "Ada" },
      { proto: "textarea", prop: "value", value: "Maths." },
    ]);
    // The instance tracker never saw the write, which is what makes React fire its onChange.
    expect(name.trackerWrites).toEqual([]);
    expect(bio.trackerWrites).toEqual([]);
    expect(name._value).toBe("Ada");
    for (const node of [name, bio]) {
      expect(node.events.map((e) => e.type)).toEqual(["input", "change"]);
      expect(node.events.every((e) => e.bubbles)).toBe(true);
    }
  });

  it("chooses a select's option by value, then by its visible text", () => {
    protoWrites.length = 0;
    const plan = el("select");
    plan.options = [
      { value: "s", textContent: "Small" },
      { value: "l", textContent: " Large  plan " },
      { value: "x", textContent: "Gone", disabled: true },
    ];
    const page = fakePage({ plan });
    expect(fillPage(page, [{ target: "plan", value: "s" }], undefined, undefined, REALM).filled).toEqual(["plan"]);
    expect(fillPage(page, [{ target: "plan", value: "large plan" }], undefined, undefined, REALM).filled).toEqual(["plan"]);
    expect(protoWrites.map((w) => w.value)).toEqual(["s", "l"]);
    expect(fillPage(page, [{ target: "plan", value: "Medium" }], undefined, undefined, REALM).refused[0]!.reason).toMatch(/no option called "Medium"/);
    expect(fillPage(page, [{ target: "plan", value: "x" }], undefined, undefined, REALM).refused[0]!.reason).toMatch(/option is disabled/);
  });

  it("ticks and unticks with the checked setter, and dispatches no click", () => {
    protoWrites.length = 0;
    const box = el("input", { type: "checkbox" });
    const radio = el("input", { type: "radio" });
    const page = fakePage({ box, radio });
    fillPage(page, [{ target: "box", value: true }, { target: "radio", value: "yes" }], undefined, undefined, REALM);
    expect(box._checked).toBe(true);
    expect(radio._checked).toBe(true);
    fillPage(page, [{ target: "box", value: "false" }], undefined, undefined, REALM);
    expect(box._checked).toBe(false);
    expect(protoWrites.every((w) => w.prop === "checked")).toBe(true);
    expect(box.events.map((e) => e.type)).toEqual(["input", "change", "input", "change"]);
  });

  it("says so when the field quietly empties a value it cannot take", () => {
    const qty = el("input", { type: "number" });
    const out = fillPage(fakePage({ qty }), [{ target: "qty", value: "lots" }], undefined, undefined, REALM);
    expect(out.filled).toEqual([]);
    expect(out.refused[0]!.reason).toMatch(/did not accept "lots"/);
    expect(qty.events).toEqual([]);
  });
});

// ── never pressing ──────────────────────────────────────────────────────────────────────────────

describe("page_fill never presses anything", () => {
  it("dispatches only input and change, on the fields, and only points at the button", () => {
    const button = el("button", { type: "submit" });
    const fields = { a: el("input"), b: el("textarea"), c: el("input", { type: "checkbox" }), save: button };
    const page = fakePage(fields);
    const out = fillPage(page, [{ target: "a", value: "1" }, { target: "b", value: "2" }, { target: "c", value: true }], "save", "Check these, then press Save", REALM);
    expect(out).toEqual({ filled: ["a", "b", "c"], refused: [], pointedAt: "save" });
    expect(page.pointed).toEqual(['save "Check these, then press Save"']);
    const all = Object.values(fields).flatMap((f) => f.events.map((e) => e.type));
    expect(new Set(all)).toEqual(new Set(["input", "change"]));
    expect(button.events).toEqual([]);
  });

  it("has no click, submit or Enter anywhere in its source", async () => {
    const { readFileSync } = await import("node:fs");
    const code = readFileSync(new URL("../../embed/src/tools/page-fill.ts", import.meta.url), "utf8")
      .replace(/\/\*[\s\S]*?\*\//g, "")
      .replace(/\/\/.*$/gm, "")
      // The tool's description says it never presses; that sentence is for the model, not code.
      .replace(/description:[\s\S]*?parameters:/, "parameters:");
    for (const banned of [".click(", "requestSubmit", ".submit(", '"click"', '"submit"', '"keydown"', '"keypress"', '"keyup"', "KeyboardEvent", "MouseEvent", "PointerEvent", '"Enter"']) {
      expect(code, banned).not.toContain(banned);
    }
  });

  it("does not point when nothing was filled, and reports a button it could not find", () => {
    const page = fakePage({ pw: el("input", { type: "password" }), name: el("input"), save: el("button") });
    expect(fillPage(page, [{ target: "pw", value: "hunter2" }], "save", undefined, REALM)).toEqual({
      filled: [],
      refused: [{ target: "pw", reason: "it is a password field" }],
      pointedAt: null,
    });
    expect(page.pointed).toEqual([]);
    expect(fillPage(page, [{ target: "name", value: "Ada" }], "#nowhere", undefined, REALM).pointedAt).toBeNull();
    expect(fillPage(page, [{ target: "name", value: "Ada" }], undefined, undefined, REALM).pointedAt).toBeNull();
  });
});

// ── the caps ────────────────────────────────────────────────────────────────────────────────────

describe("the caps", () => {
  it("fills twenty fields and refuses the rest by name", () => {
    const elements: Record<string, FakeEl> = {};
    const fields = Array.from({ length: FILL_MAX_FIELDS + 3 }, (_, i) => {
      elements[`f${i}`] = el("input");
      return { target: `f${i}`, value: String(i) };
    });
    const out = fillPage(fakePage(elements), fields, undefined, undefined, REALM);
    expect(out.filled.length).toBe(20);
    expect(out.refused.map((r) => r.target)).toEqual(["f20", "f21", "f22"]);
    expect(out.refused[0]!.reason).toMatch(/only 20 fields/);
    expect(elements.f21!.events).toEqual([]);
  });

  it("refuses a value over 2,000 characters and fills one of exactly 2,000", () => {
    const page = fakePage({ a: el("textarea"), b: el("textarea") });
    const out = fillPage(page, [{ target: "a", value: "x".repeat(2_001) }, { target: "b", value: "x".repeat(2_000) }], undefined, undefined, REALM);
    expect(out.filled).toEqual(["b"]);
    expect(out.refused.map((r) => r.target)).toEqual(["a"]);
  });
});

// ── the tool and its gate ───────────────────────────────────────────────────────────────────────

describe("the page_fill tool", () => {
  it("answers in the shape a model reads, and refuses a call with no fields", async () => {
    const page = fakePage({ name: el("input"), save: el("button") });
    const tool = pageFillTool(page, REALM);
    expect(tool.tier).toBe("safe");
    const ctx = {} as Parameters<Tool["run"]>[1];
    const ran = await tool.run({ fields: [{ target: "name", value: "Ada" }, { target: "nope", value: "x" }], submit: "save", note: "Press Save" }, ctx);
    expect(JSON.parse(ran.output)).toEqual({ filled: ["name"], refused: [{ target: "nope", reason: "no element matches it" }], pointedAt: "save" });
    expect((await tool.run({}, ctx)).isError).toBe(true);
    expect((await tool.run({ fields: [] }, ctx)).isError).toBe(true);
  });

  it("tells the model what it must and must not do", () => {
    const d = pageFillTool(fakePage({})).schema.description;
    expect(d).toContain("NEVER presses");
    expect(d).toContain("asked for or confirmed");
    expect(d).toContain("never passwords");
    expect(d).toContain("payment details");
    expect(d).toMatch(/Always\s+pass submit/);
  });

  it("is in the model's table only when tools.fill is on, highlight is on and there is a page", () => {
    const page = fakePage({});
    const names = (tools: Tool[]) => tools.map((t) => t.schema.name);
    const site: Tool[] = [];
    expect(names(withPageFill(site, page, DEFAULT_CAPABILITIES, {}))).toEqual([]);
    expect(names(withPageFill(site, page, DEFAULT_CAPABILITIES, { tools: { crawl: true, localAi: true, fill: false, reassure: true } }))).toEqual([]);
    const on = { tools: { crawl: true, localAi: true, fill: true, reassure: true } };
    expect(names(withPageFill(site, page, DEFAULT_CAPABILITIES, on))).toEqual(["page_fill"]);
    expect(names(withPageFill(site, undefined, DEFAULT_CAPABILITIES, on))).toEqual([]);
    expect(names(withPageFill(site, page, { ...DEFAULT_CAPABILITIES, highlight: false }, on))).toEqual([]);
    // Through the allow-list, where every model turn's table is built (`brain-impl.ts`).
    expect(names(embedToolTable(DEFAULT_CAPABILITIES, [], page, on))).toEqual(["page_fill"]);
    expect(names(embedToolTable(DEFAULT_CAPABILITIES, [], page))).toEqual([]);
    expect(names(embedToolTable(DEFAULT_CAPABILITIES, []))).toEqual([]);
  });
});
