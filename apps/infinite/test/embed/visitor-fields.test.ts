/**
 * THE VISITOR FORM'S PHONE, EMAIL, PLACE AND NUMBER FIELDS (the input standard, 2026-09-29).
 *
 *   · the phone rules are the Overblast console's `utils/phone-code.ts`, copied byte for byte into the embed
 *     and into web-vue; the two copies must be identical, and equal to the console's when the sibling
 *     checkout is here;
 *   · the email and phone checks are the worker's (`template-eval.ts`), and a place is the worker's
 *     `location` shape, `{address?, lat?, lng?}`;
 *   · a location or address question is a place, a currency or percentage carries its unit, and a long
 *     form tucks only its optional rest, as the chat link does;
 *   · the form reads those fields at the send, where a refusal stops it with its sentence;
 *   · every word is translated (the i18n gate), and the module stays out of `e.js`.
 */
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import * as phone from "../../embed/src/visitor/phone-code.js";
import { emailProblem, phoneProblem, placeValue } from "../../embed/src/visitor/fields-view.js";
import { formFields, tuckedFields, firstMissing } from "../../embed/src/visitor/model.js";

const read = (p: string) => readFileSync(new URL(`../../embed/src/visitor/${p}`, import.meta.url), "utf8");

describe("the phone rules are the console's", () => {
  it("a fixed +, the groups, E.164 with the trunk 0 dropped where it is dialled only at home", () => {
    expect(phone.editPhone("351912345678", 12).value).toBe("+351 912 345 678");
    expect(phone.phoneE164("+44 07911 123456")).toBe("+447911123456");
    expect(phone.phoneE164("+39 06 1234 5678")).toBe("+390612345678");
    expect(phone.phoneTextFor("", "PT", true)).toEqual({ value: "+351 ", iso: "PT", auto: true });
    expect(phone.swapCode("+351 912 345 678", "ES").value).toBe("+34 912 345 678");
  });
});

describe("the worker's checks, said before the send", () => {
  it("an email and a phone number", () => {
    expect(emailProblem("")).toBe("");
    expect(emailProblem(" Ana@Example.com ")).toBe("");
    expect(emailProblem("ana@example")).toBe("That email address doesn't look right.");
    expect(phoneProblem("")).toBe("");
    expect(phoneProblem("+351912345678")).toBe("");
    expect(phoneProblem("+3519")).toBe("That phone number does not look right.");
  });

  it("a place: an address, a complete pair, or both", () => {
    expect(placeValue("", "", "")).toEqual({});
    expect(placeValue(" Rua Augusta 1 ", "", "")).toEqual({ value: { address: "Rua Augusta 1" } });
    expect(placeValue("", "38,71", "-9.14")).toEqual({ value: { lat: 38.71, lng: -9.14 } });
    expect(placeValue("x", "38.7", "")).toEqual({ problem: "Give both latitude and longitude." });
    expect(placeValue("x", "120", "0")).toEqual({ problem: "Give both latitude and longitude." });
  });
});

describe("the form's fields", () => {
  const tpl = {
    sections: [
      {
        fields: [
          { id: "where", label: "Where", type: "location", required: true },
          { id: "addr", label: "Address", type: "address" },
          { id: "cost", label: "Budget", type: "currency", currency: "eur" },
          { id: "tip", label: "Tip", type: "percentage" },
          { id: "n", label: "Guests", type: "number" },
          { id: "tel", label: "Phone", type: "phone" },
          { id: "mail", label: "Email", type: "email" },
          { id: "notes", label: "Notes", type: "textarea", requiredIf: { field: "n", op: "gt", value: 8 } },
        ],
      },
    ],
  };
  const fields = formFields(tpl, false);
  const by = (id: string) => fields.find((f) => f.id === id)!;

  it("a location or an address is a place; a currency and a percentage carry their unit", () => {
    expect(by("where").kind).toBe("place");
    expect(by("addr").kind).toBe("place");
    expect(by("cost")).toMatchObject({ kind: "number", suffix: "EUR" });
    expect(by("tip")).toMatchObject({ kind: "number", suffix: "%" });
    expect(by("n").suffix).toBeUndefined();
    expect(by("tel").kind).toBe("tel");
    expect(by("mail").kind).toBe("email");
    expect(by("notes").requiredIf).toBe(true);
  });

  it("a long form tucks only its optional rest; a required or maybe-required one always shows", () => {
    expect(tuckedFields(fields)).toEqual(["tel", "mail"]);
    expect(tuckedFields(fields.slice(0, 5))).toEqual([]);
    // One tucked question is not worth a disclosure.
    expect(tuckedFields(fields.slice(0, 6))).toEqual([]);
  });

  it("a template that marks questions `advanced` is followed exactly, even one, never a required one", () => {
    const marked = formFields(
      {
        sections: [
          { fields: [{ id: "when", label: "When", type: "datetime", required: true, advanced: true }, { id: "notes", label: "Notes", type: "textarea", advanced: true }] },
          { fields: [{ id: "name", label: "Name", type: "text" }, { id: "maybe", label: "Maybe", type: "text", advanced: true, requiredIf: { field: "x", op: "eq", value: 1 } }] },
        ],
      },
      false,
    );
    expect(marked.find((f) => f.id === "notes")!.advanced).toBe(true);
    expect(tuckedFields(marked)).toEqual(["notes"]);
    // A flag anywhere (even `false`) means the author decided: the long-form rule is not applied.
    expect(tuckedFields([...fields, { ...fields[0]!, id: "flag", advanced: false }])).toEqual([]);
  });

  it("a place answer counts as an answer", () => {
    expect(firstMissing(fields, { where: { address: "x" } })).toBeNull();
    expect(firstMissing(fields, {})).toBe("Where");
  });
});

describe("wired", () => {
  const ui = read("ui.ts");

  it("the form draws phone, email and place through the builders and reads them at the send", () => {
    expect(ui).toContain('mount(phoneField({ value: f.value, country: typeof country === "string" ? country : null, locale }));');
    expect(ui).toContain("mount(emailField(");
    expect(ui).toContain("mount(placeField(");
    expect(ui).toContain("box.append(withSuffix(input, f.suffix));");
    expect(ui).toMatch(/for \(const \[id, read\] of readers\) \{\n\s+try \{\n\s+answers\[id\] = read\(\);/);
    expect(ui).toContain("const tucked = new Set(tuckedFields(fields));");
    // A refused answer inside the closed "More details" opens it.
    expect(ui).toContain("if (more && tucked.has(id)) more.el.open = true;");
    expect(ui).toContain("VISITOR_CSS + FIELDS_CSS");
    // The old place: a text box whose words became `{address}`, and nothing more.
    expect(ui).not.toContain('f.type === "location"');
  });

  it("every box on the form is one height", () => {
    expect(ui).toMatch(/\.mv-field input, \.mv-field select, \.mv-field textarea \{ box-sizing: border-box; min-height: 34px;/);
    expect(ui).toMatch(/@media \(pointer: coarse\) \{ \.mv-field input, \.mv-field select, \.mv-field textarea \{ min-height: 40px; \} \}/);
  });
});
