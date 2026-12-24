/**
 * THE FORM VALIDATOR — one implementation, used by everything on this machine that reads an answer.
 *
 * ── WHY IT LIVES IN `@00/shared` AND NOT IN THE ENGINE ──────────────────────────────────────────
 *
 * Three local surfaces have to agree about what a filled form means, and until now two of them did
 * not exist and the third was a shortcut. `entity-store.applyTaskTemplate` asked one question —
 * "which required leaves are empty?" — by presence alone: no type check, no range, no pattern, no
 * options membership, no `requiredIf`/`visibleIf`. So a local task filed with `quantity: "seven"` or
 * an option that is not on the list was accepted and written to disk, while the SAME submission
 * against the SAME template on the platform was refused. That is not a smaller feature set; it is two
 * stores disagreeing about what their shared document says, which is precisely what the entity design
 * exists to prevent.
 *
 * The worker's `template-eval.validateTemplateSubmission` is the reference twin. This is not a copy
 * of it kept in step by hand — it is THE local implementation, reached by the engine's task store, the
 * leg store, and the panel, with `test/template-validate-parity.test.ts` pinning it against
 * worker-shaped fixtures. One implementation with a fixture-pinned twin beats a port that drifts,
 * because a port drifts silently and a fixture fails loudly.
 *
 * It is in the shared package rather than in `apps/00d/src` for the reason the barrel exists: the
 * ONLY thing this module needs is the canonical vocabulary (`normalizeTaskTemplateFieldType`,
 * `readTaskTemplateFieldAudience`), which is already here, and the web panel has to be able to say
 * "three answers still missing" without a round trip to the engine. A validator the UI cannot run is
 * a UI that guesses.
 *
 * ── NO IO, NO ENV, NO DATES ─────────────────────────────────────────────────────────────────────
 *
 * Pure by construction, same as the worker's. Everything below is a function of (template, data,
 * options) and nothing else, which is what makes the parity fixtures meaningful: a fixture that
 * passed on one machine passes on every machine.
 *
 * ── WHAT IS NOT HERE ────────────────────────────────────────────────────────────────────────────
 *
 */

import type {
  TaskTemplateField,
  TaskTemplateFieldAudience,
  TaskTemplateObject,
  TaskTemplateSection,
} from "./overblast.js";
import {
  DEFAULT_TASK_TEMPLATE_FIELD_AUDIENCE,
  normalizeTaskTemplateFieldType,
  readTaskTemplateFieldAudience,
  taskTemplateFieldWantsTime,
} from "./overblast.js";

/** A date followed by a time of day (`2026-10-01T10:00`, `2026-10-01 10:00`): the worker's `HAS_TIME_OF_DAY`. */
const HAS_TIME_OF_DAY = /\d[T ]\d{2}:\d{2}/;

// ── Predicates ──────────────────────────────────────────────────────────────────────────────────

/** The comparison operators a `visibleIf` / `requiredIf` may use. The worker's set, verbatim. */
export type TemplatePredicateOp =
  | "eq"
  | "neq"
  | "in"
  | "not_in"
  | "gt"
  | "gte"
  | "lt"
  | "lte"
  | "contains"
  | "starts_with"
  | "is_empty"
  | "is_not_empty"
  | "between";

/**
 * A condition on a field's value, or a boolean combination of them.
 *
 * Stored as `unknown` on {@link TaskTemplateField} because a template may arrive from a workspace
 * carrying a shape this build has never seen, and dropping it on read would destroy it. Read as this
 * type HERE, where an unrecognised shape is simply a predicate that does not match — see
 * {@link evaluatePredicate}'s fall-through.
 */
export type TemplatePredicate =
  | { and: TemplatePredicate[] }
  | { or: TemplatePredicate[] }
  | { not: TemplatePredicate }
  | { field: string; op: TemplatePredicateOp; value?: unknown };

/**
 * Read a value by dotted path (`buyer.name`, `items.0.price`). Any broken segment is `undefined`,
 * which every caller treats as "empty" — a predicate over a path that does not exist must not throw
 * on a form somebody is halfway through filling.
 */
export function getByPath(data: unknown, path: string): unknown {
  if (!path) return undefined;
  let cur: unknown = data;
  for (const seg of path.split(".")) {
    if (cur == null) return undefined;
    if (Array.isArray(cur)) {
      const idx = Number(seg);
      if (!Number.isInteger(idx)) return undefined;
      cur = cur[idx];
    } else if (typeof cur === "object") {
      cur = (cur as Record<string, unknown>)[seg];
    } else {
      return undefined;
    }
  }
  return cur;
}

/** Empty means: absent, blank string, empty list, or an object with no keys. The worker's `isEmpty`. */
export function isEmptyValue(v: unknown): boolean {
  if (v == null) return true;
  if (typeof v === "string") return v.trim().length === 0;
  if (Array.isArray(v)) return v.length === 0;
  if (typeof v === "object") return Object.keys(v as object).length === 0;
  return false;
}

function asNumber(v: unknown): number | null {
  if (typeof v === "number" && Number.isFinite(v)) return v;
  if (typeof v === "string" && v.trim() !== "" && Number.isFinite(Number(v))) return Number(v);
  return null;
}

/**
 * Evaluate one predicate against the WHOLE form.
 *
 * Absent means TRUE, because the one caller that must read absence the other way (`requiredIf`) is
 * {@link isRequiredByPredicate} beside it. Getting those two the same way round is the classic bug:
 * every ungated field silently becomes required.
 */
export function evaluatePredicate(
  p: TemplatePredicate | undefined | null,
  data: Record<string, unknown>,
): boolean {
  if (!p) return true;
  if (typeof p !== "object") return true;
  if ("and" in p) return Array.isArray(p.and) && p.and.every((c) => evaluatePredicate(c, data));
  if ("or" in p) return Array.isArray(p.or) && p.or.some((c) => evaluatePredicate(c, data));
  if ("not" in p) return !evaluatePredicate(p.not, data);
  if (!("field" in p) || typeof p.field !== "string") return true;

  const { field, op, value } = p;
  const left = getByPath(data, field);

  switch (op) {
    case "eq":
      return left === value;
    case "neq":
      return left !== value;
    case "in":
      return Array.isArray(value) && value.includes(left as never);
    case "not_in":
      return Array.isArray(value) && !value.includes(left as never);
    case "gt":
    case "gte":
    case "lt":
    case "lte": {
      const a = asNumber(left);
      const b = asNumber(value);
      if (a == null || b == null) return false;
      return op === "gt" ? a > b : op === "gte" ? a >= b : op === "lt" ? a < b : a <= b;
    }
    case "contains": {
      if (Array.isArray(left)) return left.includes(value as never);
      if (typeof left === "string") return left.includes(String(value));
      return false;
    }
    case "starts_with":
      return typeof left === "string" && left.startsWith(String(value));
    case "is_empty":
      return isEmptyValue(left);
    case "is_not_empty":
      return !isEmptyValue(left);
    case "between": {
      const a = asNumber(left);
      if (a == null || !Array.isArray(value) || value.length !== 2) return false;
      const lo = asNumber(value[0]);
      const hi = asNumber(value[1]);
      if (lo == null || hi == null) return false;
      return a >= lo && a <= hi;
    }
    default:
      return false;
  }
}

/** `requiredIf`'s reading of the same grammar: ABSENT MEANS NOT REQUIRED. See the note above. */
function isRequiredByPredicate(
  p: TemplatePredicate | undefined,
  data: Record<string, unknown>,
): boolean {
  if (p === undefined || p === null) return false;
  return evaluatePredicate(p, data);
}

function predicateOf(raw: unknown): TemplatePredicate | undefined {
  return raw && typeof raw === "object" ? (raw as TemplatePredicate) : undefined;
}

// ── The verdict ─────────────────────────────────────────────────────────────────────────────────

/**
 * One thing wrong with a submission.
 *
 * `kind` is the load-bearing half and the whole reason a local task can now be a DRAFT:
 *
 *   · `missing_required` — the question was asked and not answered. A submission whose every error is
 *     one of these is a PARTIAL: it is saved (as a draft) and promotes itself the moment the answers
 *     complete it. Refusing it would throw away the three answers somebody did give.
 *   · `invalid_value` — something WAS provided and it is wrong: out of range, off the option list,
 *     the wrong shape. Always a hard refusal, on every road, because storing it puts a value in a
 *     document that nothing downstream can read.
 */
export interface TemplateValidationError {
  /** Dotted path to the offending leaf (`buyers.0.name` inside a repeatable row). */
  fieldId: string;
  /** The question's label — so a caller can render the problem without re-walking the template. */
  label: string;
  /** A sentence safe to show a person or hand to a model verbatim. */
  message: string;
  kind: "missing_required" | "invalid_value";
}

export interface TemplateValidationResult {
  ok: boolean;
  errors: TemplateValidationError[];
}

/** True when every error is an absence — the test a caller makes "save as draft" vs "refuse" on. */
export function isPartialSubmission(errors: TemplateValidationError[]): boolean {
  return errors.length > 0 && errors.every((e) => e.kind === "missing_required");
}

/**
 * The relaxations a SURFACE may claim. Both relax REQUIREDNESS only — a value that IS sent is
 * validated normally either way.
 */
export interface TemplateValidateOptions {
  /**
   * Types whose requiredness this surface cannot honour.
   *
   * One situation: a surface where a whole class of question cannot be answered AT ALL. The public
   * door takes no uploads, so a form with a required photo is a form no customer can ever complete —
   * every submission comes back missing, lands as a draft, and stays one forever, because the single
   * thing that would promote it is the single thing that surface cannot send. Spelled canonically and
   * compared canonically, so an entry that says `file` covers a template that says `pdf`.
   */
  ignoreRequiredTypes?: readonly string[];
  /**
   * WHO IS FILLING THE FORM. `'party'` means a surface that shows the party's own questions and
   * nothing else — the light agent's customer door, a leg's own form. Fields marked
   * `audience: 'internal'` are not on that surface, so their requiredness is excused for exactly the
   * reason above: a required question the filler was never shown is a form that can never complete.
   *
   * Absent (and `'internal'`) means the caller speaks for the operator, and every field is validated
   * as written. That is the default because it is the STRICTER one: a caller that forgets to say who
   * it is gets the whole form, not a quietly relaxed one.
   */
  callerAudience?: TaskTemplateFieldAudience;
  /**
   * Accept anything in an `email`-typed field. The one caller is a VOICE road — spelling an address
   * out loud is painful, so the agent is told to collect a phone number instead and whatever lands in
   * the email field is kept as text rather than refused. Mirrors the worker's
   * `allowPhoneInEmailField`.
   */
  allowPhoneInEmailField?: boolean;
}

// ── Walking the form ────────────────────────────────────────────────────────────────────────────

/** Every visible section and field, checked for required / type / min / max / pattern / options. */
export function validateTemplateSubmission(
  template: Pick<TaskTemplateObject, "sections">,
  data: Record<string, unknown>,
  opts: TemplateValidateOptions = {},
): TemplateValidationResult {
  const errors: TemplateValidationError[] = [];

  for (const section of template.sections ?? []) {
    if (!evaluatePredicate(predicateOf(section.visibleIf), data)) continue;
    const sectionRequired = isRequiredByPredicate(predicateOf(section.requiredIf), data);
    const sectionAudience = readTaskTemplateFieldAudience(
      section.audience,
      DEFAULT_TASK_TEMPLATE_FIELD_AUDIENCE,
    );

    if (section.repeatable) {
      // A repeatable section's answer lives at `data[sectionId]` as an array of rows, and each row is
      // validated against its own scope.
      const rows = getByPath(data, section.id);
      const list = Array.isArray(rows) ? (rows as Record<string, unknown>[]) : [];
      // A whole `internal` section is not on a party's form, so its "at least one row" demands are
      // not theirs to meet either — the field-level excusal, at the level the rows are counted. `max`
      // still bites: a party who somehow sent rows may not send more than the form allows.
      const sectionExcused = opts.callerAudience === "party" && sectionAudience === "internal";
      if (sectionRequired && !sectionExcused && list.length === 0) {
        errors.push({
          fieldId: section.id,
          label: section.label,
          message: `${section.label} requires at least one entry`,
          kind: "missing_required",
        });
      }
      if (section.min != null && !sectionExcused && list.length < section.min) {
        errors.push({
          fieldId: section.id,
          label: section.label,
          message: `${section.label} needs at least ${section.min} entries`,
          kind: "missing_required",
        });
      }
      if (section.max != null && list.length > section.max) {
        errors.push({
          fieldId: section.id,
          label: section.label,
          message: `${section.label} allows at most ${section.max} entries`,
          kind: "invalid_value",
        });
      }
      for (let i = 0; i < list.length; i += 1) {
        validateFields(
          section.fields,
          list[i] ?? {},
          `${section.id}.${i}`,
          errors,
          data,
          opts,
          sectionAudience,
        );
      }
    } else {
      validateFields(section.fields, data, "", errors, data, opts, sectionAudience);
    }
  }

  return { ok: errors.length === 0, errors };
}

function validateFields(
  fields: TaskTemplateField[],
  scope: Record<string, unknown>,
  pathPrefix: string,
  errors: TemplateValidationError[],
  rootData: Record<string, unknown>,
  opts: TemplateValidateOptions,
  inheritedAudience: TaskTemplateFieldAudience,
): void {
  for (const field of fields ?? []) {
    // `visibleIf` / `requiredIf` always evaluate against the ROOT form, so an author can cross-
    // reference anywhere in the template — including out of a repeatable row.
    if (!evaluatePredicate(predicateOf(field.visibleIf), rootData)) continue;
    const id = pathPrefix ? `${pathPrefix}.${field.id}` : field.id;
    const v = scope[field.id];
    const audience = readTaskTemplateFieldAudience(field.audience, inheritedAudience);

    const required =
      (field.required === true || isRequiredByPredicate(predicateOf(field.requiredIf), rootData)) &&
      !isRequiredExcused(field, opts, audience);
    if (required && isEmptyValue(v)) {
      errors.push({
        fieldId: id,
        label: field.label,
        message: `${field.label} is required`,
        kind: "missing_required",
      });
      continue;
    }
    if (isEmptyValue(v)) continue; // nothing else to check on an empty, non-required field

    const typeErr = validateFieldValue(field, v, opts);
    if (typeErr) {
      errors.push({ fieldId: id, label: field.label, message: typeErr, kind: "invalid_value" });
    }

    if (isComposite(field) && field.fields) {
      const rows = Array.isArray(v) ? (v as Record<string, unknown>[]) : [];
      for (let i = 0; i < rows.length; i += 1) {
        // A group's columns inherit the GROUP's audience, not the section's — an internal group on an
        // otherwise party-facing section takes its whole table with it.
        validateFields(field.fields, rows[i] ?? {}, `${id}.${i}`, errors, rootData, opts, audience);
      }
    }
  }
}

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const URL_RE = /^https?:\/\/\S+$/i;
/** E.164-ish — an optional `+` in front of 8–15 digits. */
const PHONE_RE = /^\+?[0-9]{8,15}$/;

/** THE COMPOSITE TEST, asked once. `table` and `repeatable_group` are one type under two names. */
function isComposite(field: TaskTemplateField): boolean {
  return normalizeTaskTemplateFieldType(field.type) === "repeatable_group";
}

/**
 * Whether this surface can be held to this field's requiredness at all — two different questions with
 * the same consequence. The TYPE is unaskable here, or the AUDIENCE was never this caller's.
 */
function isRequiredExcused(
  field: TaskTemplateField,
  opts: TemplateValidateOptions,
  audience: TaskTemplateFieldAudience,
): boolean {
  if (opts.callerAudience === "party" && audience === "internal") return true;
  const excused = opts.ignoreRequiredTypes;
  if (!excused?.length) return false;
  const type = normalizeTaskTemplateFieldType(field.type);
  return excused.some((t) => normalizeTaskTemplateFieldType(t) === type);
}

/** The names an options field will accept — both stored spellings, `{value,label}` and bare string. */
function optionValues(field: TaskTemplateField): string[] {
  return (field.options ?? [])
    .map((o) => (typeof o === "string" ? o : String((o as { value?: unknown }).value ?? "")))
    .filter(Boolean);
}

/**
 * The half of a refusal that says WHAT WOULD HAVE BEEN ACCEPTED. The caller is as often a model as a
 * person, and "invalid selection" sends both of them back to re-derive the list from the template.
 */
function optionsSentence(field: TaskTemplateField): string {
  const names = optionValues(field);
  return names.length ? `must be one of: ${names.join(", ")}` : "has an invalid selection";
}

/** Human bytes for a refusal. A limit stated as `5242880` is one nobody recognises as "5 MB". */
function humanBytes(n: number): string {
  if (n >= 1024 * 1024) {
    const mb = n / (1024 * 1024);
    return `${mb >= 10 ? Math.round(mb) : Math.round(mb * 10) / 10} MB`;
  }
  if (n >= 1024) return `${Math.round(n / 1024)} KB`;
  return `${n} bytes`;
}

/**
 * Does a file's type satisfy one `accept` entry? Three spellings, because the field editor takes all
 * three: an exact type (`application/pdf`), a family wildcard (`image/*`), and a bare extension
 * (`.pdf` / `pdf`) — the last matched against the FILENAME, since an extension says nothing about a
 * mime type.
 */
function acceptEntryMatches(entry: string, contentType: string, filename: string): boolean {
  const want = entry.trim().toLowerCase();
  if (!want) return false;
  if (want === "*" || want === "*/*") return true;
  if (want.includes("/")) {
    if (want.endsWith("/*")) return contentType.startsWith(want.slice(0, -1));
    return contentType === want;
  }
  const ext = want.startsWith(".") ? want : `.${want}`;
  return filename.endsWith(ext);
}

/**
 * One media entry checked against `accept` / `maxFileSize`, or `null` when there is nothing to check.
 *
 * A media answer travels in one of two shapes. The uploader sends an OBJECT per file
 * (`{url, filename, contentType, size}`), so both facts these keys are about arrive WITH the answer
 * and can be checked right here. The older, documented spelling is a bare reference string, which
 * carries neither — there is nothing to check on one and it passes. Refusing bare strings instead
 * would break every stored template to enforce a rule on evidence we do not have.
 */
function mediaEntryViolation(
  field: TaskTemplateField,
  entry: unknown,
  label: string,
): string | null {
  if (!entry || typeof entry !== "object" || Array.isArray(entry)) return null;
  const o = entry as {
    size?: unknown;
    contentType?: unknown;
    mimeType?: unknown;
    filename?: unknown;
    name?: unknown;
  };
  const named =
    (typeof o.filename === "string" && o.filename) || (typeof o.name === "string" && o.name) || "";

  const size = typeof o.size === "number" && Number.isFinite(o.size) ? o.size : null;
  if (field.maxFileSize != null && field.maxFileSize > 0 && size != null && size > field.maxFileSize) {
    return `${label}${named ? ` — “${named}”` : ""} is ${humanBytes(size)}; the limit is ${humanBytes(field.maxFileSize)} per file`;
  }

  const accept = (field.accept ?? []).filter(
    (a): a is string => typeof a === "string" && a.trim() !== "",
  );
  if (!accept.length) return null;
  // `mimeType` as well as `contentType`: the shape this platform stores files under (`TaskFileRef`)
  // spells it the first way, and a value copied from one is a value we can check.
  const contentType = (
    (typeof o.contentType === "string" && o.contentType) ||
    (typeof o.mimeType === "string" && o.mimeType) ||
    ""
  ).toLowerCase();
  if (!contentType && !named) return null; // neither fact present — same as a bare string
  if (accept.some((a) => acceptEntryMatches(a, contentType, named.toLowerCase()))) return null;
  return `${label}${named ? ` — “${named}”` : ""} must be one of: ${accept.join(", ")}`;
}

const STRING_TYPES = new Set(["text", "textarea", "email", "phone", "barcode"]);
const NUMBER_TYPES = new Set(["number", "decimal", "currency", "percentage", "scale"]);
const MEDIA_TYPES = new Set(["file", "image", "video", "audio", "signature"]);
const LINK_TYPES = new Set([
  "team_member",
  "team_group",
  "asset",
  "contact",
  "catalog_item",
  "task_ref",
]);

/**
 * One value against one field's rules. `null` when it is fine.
 *
 * NORMALISED, NOT RAW. A template stored before 2026-08-28 says `rich_text` / `pdf` / `qr` /
 * `rating` / `table`; one stored after says `textarea` / `file` / `barcode` / `scale` /
 * `repeatable_group`. Both are the same question and both must reach the same branch — that is the
 * whole promise of demoting a type to an alias rather than deleting it.
 */
export function validateFieldValue(
  field: TaskTemplateField,
  v: unknown,
  opts: TemplateValidateOptions = {},
): string | null {
  const { label } = field;
  const type = normalizeTaskTemplateFieldType(field.type) ?? "";

  // A URL is either a plain string (back-compat) or `{url, label?}`.
  if (type === "url") {
    let urlStr: string;
    if (typeof v === "string") {
      urlStr = v;
    } else if (v && typeof v === "object") {
      const o = v as { url?: unknown; label?: unknown };
      if (typeof o.url !== "string") return `${label} must be a URL`;
      if (o.label != null && typeof o.label !== "string") return `${label} label must be text`;
      urlStr = o.url;
    } else {
      return `${label} must be a URL`;
    }
    if (!URL_RE.test(urlStr)) return `${label} must be a valid URL`;
    if (field.pattern && !new RegExp(field.pattern).test(urlStr)) {
      return `${label} has an invalid format`;
    }
    if (field.min != null && urlStr.length < field.min) {
      return `${label} must be at least ${field.min} characters`;
    }
    if (field.max != null && urlStr.length > field.max) {
      return `${label} must be at most ${field.max} characters`;
    }
    return null;
  }

  // A colour is a hex string, or — when the field is multi — a list of them. A `palette` narrows it.
  if (type === "color") {
    const extras = field as unknown as { multi?: boolean; palette?: unknown };
    const palette = Array.isArray(extras.palette)
      ? (extras.palette as unknown[]).filter((x): x is string => typeof x === "string")
      : null;
    const values: string[] = [];
    if (typeof v === "string") {
      values.push(v);
    } else if (Array.isArray(v)) {
      for (const entry of v) {
        if (typeof entry !== "string") return `${label} must be a list of colors`;
        values.push(entry);
      }
    } else {
      return `${label} must be a color`;
    }
    for (const c of values) {
      if (!/^#?[0-9a-fA-F]{3,8}$/.test(c)) return `${label} has an invalid color`;
      if (palette && palette.length > 0 && !palette.includes(c)) {
        return `${label} must be a color from the palette`;
      }
    }
    if (!extras.multi && values.length > 1) return `${label} allows one color only`;
    return null;
  }

  if (STRING_TYPES.has(type)) {
    if (typeof v !== "string") return `${label} must be text`;
    if (type === "email" && !opts.allowPhoneInEmailField && !EMAIL_RE.test(v)) {
      return `${label} must be a valid email`;
    }
    if (type === "phone" && !PHONE_RE.test(v)) return `${label} must be a valid phone number`;
    if (field.pattern && !new RegExp(field.pattern).test(v)) return `${label} has an invalid format`;
    if (field.min != null && v.length < field.min) {
      return `${label} must be at least ${field.min} characters`;
    }
    if (field.max != null && v.length > field.max) {
      return `${label} must be at most ${field.max} characters`;
    }
    return null;
  }

  // A measurement is a `number + unit` scalar with 1–3 axes. Its MEANING (weight, capacity, W×H×D)
  // is carried by the label and the allowed units, never by the type.
  if (type === "measurement") {
    if (!v || typeof v !== "object") return `${label} must be a measurement`;
    const o = v as { values?: unknown; unit?: unknown };
    const dimsRaw = (field as unknown as { dims?: unknown }).dims;
    const dims = typeof dimsRaw === "number" && dimsRaw >= 1 && dimsRaw <= 3 ? dimsRaw : 1;
    if (!Array.isArray(o.values)) return `${label} needs a value`;
    if (o.values.length < dims) return `${label} needs ${dims} value(s)`;
    for (let i = 0; i < dims; i += 1) {
      const n = asNumber(o.values[i]);
      if (n == null) return `${label} values must be numbers`;
      if (field.min != null && n < field.min) return `${label} must be ≥ ${field.min}`;
      if (field.max != null && n > field.max) return `${label} must be ≤ ${field.max}`;
    }
    if (typeof o.unit !== "string" || o.unit.length === 0) return `${label} needs a unit`;
    const allowed = (field as unknown as { units?: unknown }).units;
    if (Array.isArray(allowed) && allowed.length > 0 && !allowed.includes(o.unit)) {
      return `${label} unit must be one of ${(allowed as string[]).join(", ")}`;
    }
    return null;
  }

  if (NUMBER_TYPES.has(type)) {
    const n = asNumber(v);
    if (n == null) return `${label} must be a number`;
    if (field.min != null && n < field.min) return `${label} must be ≥ ${field.min}`;
    if (field.max != null && n > field.max) return `${label} must be ≤ ${field.max}`;
    return null;
  }

  if (type === "toggle") {
    if (typeof v !== "boolean") return `${label} must be true or false`;
    return null;
  }

  if (type === "date" || type === "datetime") {
    if (typeof v !== "string" || !Number.isFinite(Date.parse(v))) {
      return `${label} must be a valid date/time`;
    }
    return null;
  }

  // A TIME OF DAY IS NOT A DATE. `Date.parse('14:30')` is NaN — a bare clock time has no date to
  // anchor to — so sharing the branch above would refuse the one shape a `time` question can be
  // answered with (`<input type="time">` emits exactly `HH:MM`). `25:00` is still refused: a value
  // nothing downstream can read is not an answer.
  if (type === "time") {
    if (typeof v !== "string" || !/^([01]\d|2[0-3]):[0-5]\d(:[0-5]\d)?$/.test(v.trim())) {
      return `${label} must be a time of day, like 14:30`;
    }
    return null;
  }

  if (type === "date_range") {
    const obj = v as { start?: string; end?: string };
    if (!obj || typeof obj.start !== "string" || typeof obj.end !== "string") {
      return `${label} must have a start and end`;
    }
    const s = Date.parse(obj.start);
    const e = Date.parse(obj.end);
    if (!Number.isFinite(s) || !Number.isFinite(e) || e < s) {
      return `${label} end must be after start`;
    }
    // Picked with times of day (`withTime`, the app's "Date & time range"): a bare date is half an
    // answer, since the time is the part of it the form asked for. The worker's rule and sentence.
    if (taskTemplateFieldWantsTime(field) && !(HAS_TIME_OF_DAY.test(obj.start) && HAS_TIME_OF_DAY.test(obj.end))) {
      return `${label} needs a time of day on both the start and the end, like 2026-10-01T10:00`;
    }
    return null;
  }

  if (type === "duration") {
    if (typeof v !== "string" || v.length === 0) return `${label} must be set`;
    return null;
  }

  if (type === "recurrence") {
    // A legacy RRULE-ish string, or the structured object spawn-on-completion reads. Strings stay
    // supported so older templates keep filling.
    if (typeof v === "string" && v.length > 0) return null;
    if (v && typeof v === "object") {
      const o = v as { freq?: unknown };
      if (typeof o.freq !== "string" || o.freq.length === 0) return `${label} needs a frequency`;
      return null;
    }
    return `${label} must be set`;
  }

  if (type === "options") {
    if (!optionValues(field).includes(String(v))) return `${label} ${optionsSentence(field)}`;
    return null;
  }

  if (type === "multi_options" || type === "tags") {
    if (!Array.isArray(v)) return `${label} must be a list`;
    if (field.min != null && v.length < field.min) return `${label} needs at least ${field.min} entries`;
    if (field.max != null && v.length > field.max) return `${label} allows at most ${field.max} entries`;
    if (type === "multi_options") {
      const allowed = new Set(optionValues(field));
      if (v.some((x) => !allowed.has(String(x)))) return `${label} ${optionsSentence(field)}`;
    }
    return null;
  }

  if (MEDIA_TYPES.has(type)) {
    const list = Array.isArray(v) ? v : [v];
    if (field.min != null && list.length < field.min) return `${label} needs at least ${field.min} file(s)`;
    if (field.max != null && list.length > field.max) return `${label} allows at most ${field.max} file(s)`;
    for (const entry of list) {
      const err = mediaEntryViolation(field, entry, label);
      if (err) return err;
    }
    return null;
  }

  if (type === "location") {
    if (typeof v !== "object" || v == null) return `${label} must be a location`;
    const loc = v as { address?: unknown; lat?: unknown; lng?: unknown };
    const hasAddress = typeof loc.address === "string" && loc.address.length > 0;
    const hasCoords = typeof loc.lat === "number" && typeof loc.lng === "number";
    if (!hasAddress && !hasCoords) return `${label} needs an address or coordinates`;
    return null;
  }

  if (LINK_TYPES.has(type)) {
    // Either a single id (a picker) or a list (a template pinning several the filler cannot change).
    if (Array.isArray(v)) {
      if (!v.length) return `${label} must be selected`;
      for (const x of v) if (typeof x !== "string" || !x) return `${label} entries must be ids`;
      return null;
    }
    if (typeof v !== "string" || !v) return `${label} must be selected`;
    return null;
  }

  if (type === "repeatable_group") {
    if (!Array.isArray(v)) return `${label} must be a list`;
    if (field.min != null && v.length < field.min) return `${label} needs at least ${field.min} entries`;
    if (field.max != null && v.length > field.max) return `${label} allows at most ${field.max} entries`;
    return null;
  }

  // ── THE FALL-THROUGH, and the one thing it refuses to let past ──
  //
  // A type no branch above claims is a type this file cannot check, and passing it is deliberate: an
  // unknown type must not make a whole form unfillable. But a field that ENUMERATES ITS ANSWERS has
  // said the only thing that matters regardless of what it calls itself, so the list is honoured
  // whenever there is one.
  const names = optionValues(field);
  if (names.length) {
    const chosen = Array.isArray(v) ? v : [v];
    if (chosen.some((x) => !names.includes(String(x)))) {
      return `${label} must be one of: ${names.join(", ")}`;
    }
  }

  return null;
}

// ── Reading a template ──────────────────────────────────────────────────────────────────────────

/** Find one field anywhere in a template, including inside a composite's nested columns. */
export function findTemplateField(
  template: Pick<TaskTemplateObject, "sections">,
  fieldId: string,
): TaskTemplateField | undefined {
  const search = (fields: TaskTemplateField[] | undefined): TaskTemplateField | undefined => {
    for (const f of fields ?? []) {
      if (f.id === fieldId) return f;
      const nested = f.fields?.length ? search(f.fields) : undefined;
      if (nested) return nested;
    }
    return undefined;
  };
  for (const s of template.sections ?? []) {
    const found = search(s.fields);
    if (found) return found;
  }
  return undefined;
}

/**
 * The RESOLVED audience of one leaf — its own word, else its group's, else its section's, else
 * `party`. Resolved by WALKING rather than read off the field, because the inheritance is the whole
 * ergonomics of the key: operator-only questions arrive in groups, and an author marks the group.
 */
export function resolveFieldAudience(
  template: Pick<TaskTemplateObject, "sections">,
  fieldId: string,
): TaskTemplateFieldAudience {
  const search = (
    fields: TaskTemplateField[] | undefined,
    inherited: TaskTemplateFieldAudience,
  ): TaskTemplateFieldAudience | null => {
    for (const f of fields ?? []) {
      const own = readTaskTemplateFieldAudience(f.audience, inherited);
      if (f.id === fieldId) return own;
      if (f.fields?.length) {
        const nested = search(f.fields, own);
        if (nested) return nested;
      }
    }
    return null;
  };
  for (const s of template.sections ?? []) {
    const found = search(
      s.fields,
      readTaskTemplateFieldAudience(s.audience, DEFAULT_TASK_TEMPLATE_FIELD_AUDIENCE),
    );
    if (found) return found;
  }
  return DEFAULT_TASK_TEMPLATE_FIELD_AUDIENCE;
}

/** Every leaf a template asks for, with its label, type and current value — the flat list a task's
 *  snapshot freezes so a reader can render "Buyer name: Alice" without replaying visibility rules. */
export function capturedTemplateFields(
  template: Pick<TaskTemplateObject, "sections">,
  data: Record<string, unknown>,
): Array<{ fieldId: string; label: string; type: string; value: unknown }> {
  const out: Array<{ fieldId: string; label: string; type: string; value: unknown }> = [];
  const walk = (fields: TaskTemplateField[] | undefined): void => {
    for (const f of fields ?? []) {
      out.push({ fieldId: f.id, label: f.label, type: f.type, value: data[f.id] ?? f.default });
      if (f.fields?.length) walk(f.fields);
    }
  };
  for (const section of template.sections ?? []) walk(section.fields);
  return out;
}

/** The labels of every question a submission has not answered yet — what a caller shows a person as
 *  "still needed", and what promotes a draft when it empties. */
export function missingRequiredLabels(
  template: Pick<TaskTemplateObject, "sections">,
  data: Record<string, unknown>,
  opts: TemplateValidateOptions = {},
): string[] {
  return validateTemplateSubmission(template, data, opts)
    .errors.filter((e) => e.kind === "missing_required")
    .map((e) => e.label);
}

/** A convenience for every carrier of a form: the two error classes, split. `invalid` is refused,
 *  `missing` is a partial. See {@link TemplateValidationError.kind}. */
export function splitTemplateErrors(errors: TemplateValidationError[]): {
  invalid: TemplateValidationError[];
  missing: TemplateValidationError[];
} {
  return {
    invalid: errors.filter((e) => e.kind === "invalid_value"),
    missing: errors.filter((e) => e.kind === "missing_required"),
  };
}

/**
 * MERGE, NEVER REPLACE — one answer at a time is the normal case.
 *
 * A party answers a question in a message, the agent writes that one answer down, and the four they
 * gave yesterday must still be there. A key sent as `null` CLEARS that answer (which is how "actually,
 * no delivery date" is said) rather than storing a null the validator would then have to interpret.
 *
 * Shallow is deliberate: a repeatable section's answer is an ARRAY, and merging arrays element-wise
 * would mean a party who sent two rows could never get back to one.
 */
export function mergeTemplateData(
  current: Record<string, unknown>,
  patch: Record<string, unknown>,
): Record<string, unknown> {
  const out: Record<string, unknown> = { ...current };
  for (const [key, value] of Object.entries(patch)) {
    if (value === null) delete out[key];
    else out[key] = value;
  }
  return out;
}
