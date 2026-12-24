/**
 * `t("New thread")` — the key IS the English. Three things follow from that, and they are the whole
 * design:
 *
 *  1. **The bundle carries English once.** An id table (`t("thread.new")` plus a bundled
 *     `en.json`) would ship the same sentences twice and cost the 60 KB embed a second copy of its
 *     own UI. Here the string in the source is the string on the screen, and keying it adds three
 *     characters.
 *  2. **A missing translation is not a bug**, it is English. A language file with unknown keys, a
 *     file that 404s, a file that is not JSON, a browser that is offline on its first visit: every
 *     one of those leaves the person reading the same product the source says.
 *  3. **Nothing is bundled.** `public/i18n/<code>.json` is fetched when a language is actually
 *     wanted, it is small, it is edge-cached, and a language nobody asks for costs nobody a byte.
 *
 * IT NEVER BLOCKS FIRST PAINT. The UI renders in English and repaints when the file lands — the
 * app through `useT()` (a version ref), the embed through `subscribe` and its own `paintStrings`.
 *
 * IMPORT-FREE ON PURPOSE, like `src/mini/mini-css.ts`: this module is carried by `e.js`, which is
 * one self-contained IIFE under 60 KB gzipped on every page load of every site that embeds us. The
 * one import is `./languages.js`, the list itself, which is four rows of data.
 */

import { LANGUAGES, SCRIPT_ALIASES, languageByCode, type Language } from "./languages.js";

/** `{name}` placeholders. Numbers are allowed because `{n}` is almost always a count. */
export type TranslationVars = Record<string, string | number>;

/**
 * The table in force. Replaced whole by `applyTranslations`, never merged: a language is one file,
 * and half of one language over half of another is a screen in two languages.
 */
let table: Record<string, string> = {};
let language: string | null = null;
const watchers = new Set<() => void>();

/** `{name}` → the value, and an unknown name is left exactly as it was written. */
function fill(text: string, vars: TranslationVars | undefined): string {
  if (!vars) return text;
  return text.replace(/\{(\w+)\}/g, (whole, name: string) =>
    Object.prototype.hasOwnProperty.call(vars, name) ? String(vars[name]) : whole,
  );
}

/**
 * The sentence a person reads. The argument is the English; the answer is the English, or its
 * translation when one has landed.
 *
 * KEEP THE KEY LITERAL. `scripts/i18n-keys.mjs` reads these call sites to build the key list the
 * language files are checked against, so a key built at runtime is a key no translator ever sees —
 * `test/i18n-files.test.ts` fails the build on one.
 */
export function t(text: string, vars?: TranslationVars): string {
  return fill(table[text] ?? text, vars);
}

/**
 * Plurals, as two keys and a count. `{n}` is filled in both forms, so a translator writes
 * "1 página" / "{n} páginas" and a language whose plural rule differs from English's still gets to
 * say something true in each of the two slots it is given.
 */
export function tn(n: number, one: string, other: string, vars?: TranslationVars): string {
  return t(n === 1 ? one : other, { n, ...vars });
}

/** The code in force, or null for English. */
export function currentLanguage(): string | null {
  return language;
}

/** The table in force — handed to a lazily-loaded module, which has its own copy of this one. */
export function translations(): Record<string, string> {
  return table;
}

/**
 * Put a language in force and tell everyone drawing anything. `applyTranslations({}, null)` is how
 * a person goes back to English: the table empties, every key falls through to itself.
 */
export function applyTranslations(map: Record<string, string>, code: string | null = null): void {
  table = map;
  language = code;
  for (const fn of [...watchers]) fn();
}

/** Called after every `applyTranslations`. The returned function unsubscribes. */
export function subscribe(fn: () => void): () => void {
  watchers.add(fn);
  return () => {
    watchers.delete(fn);
  };
}

/**
 * One tag against the list we have. `pt-BR` takes `pt-BR` when that file exists and `pt` when it
 * does not; `pt` takes `pt-BR` only when it is the only Portuguese there is. English answers null,
 * because English is the source and needs no file.
 */
function matchTag(tag: string): string | null | undefined {
  const wanted = tag.trim().toLowerCase().replace(/_/g, "-");
  if (!wanted) return undefined;
  const base = wanted.split("-")[0]!;
  // English is a decision, not a miss: a page in English stops the search rather than falling
  // through to a browser list whose second entry is Portuguese.
  if (base === "en") return null;
  const exact = LANGUAGES.find((l) => l.code.toLowerCase() === wanted);
  if (exact) return exact.code;
  // A SCRIPT BEFORE A BASE. `zh-Hant` and `zh-HK` name no row, and the base fallback below would
  // give them the first `zh` row in the list — Simplified, which is the wrong half of Chinese. Each
  // subtag is tried against `SCRIPT_ALIASES` (languages.ts), so `zh-Hant-TW` is caught by `zh-hant`.
  for (const subtag of wanted.split("-").slice(1)) {
    const alias = SCRIPT_ALIASES[`${base}-${subtag}`]?.toLowerCase();
    const aliased = alias ? LANGUAGES.find((l) => l.code.toLowerCase() === alias) : undefined;
    if (aliased) return aliased.code;
  }
  const byBase = LANGUAGES.find((l) => l.code.toLowerCase() === base);
  if (byBase) return byBase.code;
  const regional = LANGUAGES.find((l) => l.code.toLowerCase().split("-")[0] === base);
  return regional ? regional.code : undefined;
}

/**
 * WHICH LANGUAGE THIS PERSON GETS. Pure — a preference, the document's own `lang`, the browser's
 * list — so every rule below is a unit test rather than a browser to reproduce.
 *
 * `"auto"` reads the DOCUMENT first and the browser second: an embed sits on somebody else's site,
 * and a Portuguese shop whose visitor's browser is in English should still have a Portuguese guide.
 * Anything else is an explicit choice and is honoured as given.
 *
 * `null` means English, which is both "we have no file for that" and "English was asked for".
 */
export function resolveLanguage(
  preference: "auto" | string,
  documentLang: string | undefined,
  navigatorLanguages: readonly string[],
): string | null {
  if (preference && preference !== "auto") return matchTag(preference) ?? null;
  for (const tag of [documentLang ?? "", ...navigatorLanguages]) {
    const hit = matchTag(tag);
    if (hit !== undefined) return hit;
  }
  return null;
}

/**
 * Fetch `<origin>/i18n/<code>.json` and put it in force. Answers whether it landed.
 *
 * TOLERANT BY DESIGN: a 404, a network failure, a body that is not an object and a value that is
 * not a string are all "stay in English". The origin is passed in because the embed fetches from
 * the PRODUCT's origin (where `e.js` came from) while standing on somebody else's page.
 */
export async function loadLanguage(
  code: string,
  origin: string,
  fetchImpl: typeof fetch = fetch,
): Promise<boolean> {
  const row: Language | null = languageByCode(code);
  if (!row) return false;
  try {
    const res = await fetchImpl(`${origin.replace(/\/+$/, "")}/i18n/${row.file}`, {
      // Somebody else's visitor asking our origin for a static file: no cookie has any business here.
      credentials: "omit",
    });
    if (!res.ok) return false;
    const body: unknown = await res.json();
    if (!body || typeof body !== "object" || Array.isArray(body)) return false;
    const map: Record<string, string> = {};
    for (const [key, value] of Object.entries(body as Record<string, unknown>)) {
      if (typeof value === "string" && value) map[key] = value;
    }
    applyTranslations(map, row.code);
    return true;
  } catch {
    return false;
  }
}

/**
 * THE MODEL ANSWERS IN THE PERSON'S LANGUAGE. One sentence, appended to the run's context — the
 * app's through `createAgentRuntime({ context })`, the embed's through its `systemContext()`.
 *
 * In ENGLISH and naming the language natively: the instruction is read by a model whose system
 * prompt is English, and "Português" is the string that survives every tokeniser. `null` when
 * English is in force, because a prompt that says "answer in English" to an English-speaking model
 * is a sentence spent for nothing.
 */
export function answerLanguageLine(code: string | null = language): string | null {
  const row = languageByCode(code);
  return row ? `Answer in ${row.native} unless asked otherwise.` : null;
}
