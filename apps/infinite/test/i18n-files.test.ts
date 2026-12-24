/**
 * THE GATE THAT KEEPS THE LANGUAGE FILES HONEST.
 *
 * `public/i18n/<code>.json` is fetched at runtime and never bundled (src/i18n/i18n.ts), which means
 * nothing about it is checked by the compiler and a typo in a key is a sentence that silently stays
 * English on somebody's screen. So the extraction script is run HERE, in process, against the real
 * source tree, and every file is held to four rules:
 *
 *   1. **No dead translations.** A key in a file that no `t()` call asks for is a sentence a
 *      translator was paid for and nobody will ever read — usually a key that was reworded in the
 *      source and left behind here.
 *   2. **Complete.** Every key the source asks for is in every file. A missing one is not an error at
 *      runtime (it falls back to English) and that is exactly why it needs a test: half a screen in
 *      Portuguese is worse than a screen in English.
 *   3. **The same placeholders.** `{n}`, `{name}`, `{path}` are filled by the code; a translation
 *      that drops one loses the number, and one that invents `{nome}` renders the brace.
 *   4. **Nothing empty.** An empty string is not "the same in this language" — it is a blank label.
 *
 * And one rule about the SOURCE: no key may be built at runtime (`t(step.label)`), because a key no
 * reader can see in the source is a key no translator is ever given.
 */
import { readFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { extractKeys } from "../../../scripts/i18n-keys.mjs";
import { LANGUAGES, languageDirection } from "../src/i18n/languages.js";
import { applyTranslations, answerLanguageLine, resolveLanguage, t, tn } from "../src/i18n/i18n.js";

const HERE = dirname(fileURLToPath(import.meta.url));
const I18N_DIR = resolve(HERE, "../public/i18n");

const extracted = extractKeys();
const keys = new Set(extracted.keys);

/** `{name}` placeholders, as a sorted list — the one thing both sides of a translation must share. */
function placeholders(text: string): string[] {
  return [...text.matchAll(/\{(\w+)\}/g)].map((m) => m[1]!).sort();
}

function loadLanguageFile(file: string): Record<string, string> {
  return JSON.parse(readFileSync(join(I18N_DIR, file), "utf8")) as Record<string, string>;
}

describe("the extracted keys", () => {
  it("finds the sentences both surfaces show", () => {
    // A floor, not a count: the list grows, and a test that pinned it would fail on every new label.
    expect(extracted.keys.length).toBeGreaterThan(150);
    expect(keys.has("New thread")).toBe(true); // the app shell
    expect(keys.has("Clear memory")).toBe(true); // the embed's panel
    expect(keys.has("Powered by {product}")).toBe(true); // the embed's footer credit
    expect(keys.has("Review and install")).toBe(true); // the owner's wizard
  });

  /**
   * THE PRODUCT'S NAME IS NOT A KEY. `t("Powered by 00 Mini")` would have handed every translator a
   * name to translate and every language a chance to get it wrong; the name is filled in code, and
   * what the translator owns is the word ORDER — which is why the placeholder has to survive in all
   * 32 files (the placeholder rule below is what checks that) and why the English is checked to be a
   * sentence with a hole in it rather than a name.
   */
  it("keys the credit as a sentence with the product's name in a placeholder", () => {
    expect(keys.has("Powered by 00 Mini")).toBe(false);
    applyTranslations({}, null);
    expect(t("Powered by {product}", { product: "00 Mini" })).toBe("Powered by 00 Mini");
    applyTranslations({ "Powered by {product}": loadLanguageFile("pt.json")["Powered by {product}"]! }, "pt");
    expect(t("Powered by {product}", { product: "00 Mini" })).toBe("Com tecnologia 00 Mini");
    applyTranslations({}, null);
  });

  it("has no key that is built at runtime", () => {
    expect(extracted.dynamic.map((d) => `${d.file}: ${d.snippet}`)).toEqual([]);
  });

  it("writes the same list into public/i18n/keys.json", () => {
    const written = JSON.parse(readFileSync(join(I18N_DIR, "keys.json"), "utf8")) as string[];
    // `node scripts/i18n-keys.mjs` is what fixes this one.
    expect(written).toEqual(extracted.keys);
  });
});

describe.each(LANGUAGES)("$native ($code)", (language) => {
  const table = loadLanguageFile(language.file);

  it("translates every key the source asks for", () => {
    const missing = extracted.keys.filter((key) => !(key in table));
    expect(missing).toEqual([]);
  });

  it("carries no key the source no longer asks for", () => {
    const dead = Object.keys(table).filter((key) => !keys.has(key));
    expect(dead).toEqual([]);
  });

  it("keeps every placeholder the English has, and invents none", () => {
    const wrong = Object.entries(table)
      .filter(([key, value]) => placeholders(key).join(",") !== placeholders(value).join(","))
      .map(([key]) => key);
    expect(wrong).toEqual([]);
  });

  it("says something in every one of them", () => {
    expect(Object.entries(table).filter(([, value]) => !value.trim()).map(([key]) => key)).toEqual([]);
  });
});

describe("the mechanism", () => {
  it("answers the English when nothing has been loaded", () => {
    applyTranslations({}, null);
    expect(t("New thread")).toBe("New thread");
    expect(currentPlural(1)).toBe("1 page known");
    expect(currentPlural(4)).toBe("4 pages known");
  });

  it("answers the translation, with the placeholders filled", () => {
    applyTranslations({ "{n} pages known": "{n} páginas conhecidas", "New thread": "Nova conversa" }, "pt");
    expect(t("New thread")).toBe("Nova conversa");
    expect(currentPlural(4)).toBe("4 páginas conhecidas");
    // A key with no translation is the English, not a blank and not the key's id.
    expect(t("Clear memory")).toBe("Clear memory");
    applyTranslations({}, null);
  });

  it("leaves a placeholder it was given no value for exactly as written", () => {
    expect(t("{n} pages known")).toBe("{n} pages known");
  });

  it("tells the model to answer in the person's language, and says nothing in English", () => {
    expect(answerLanguageLine("pt")).toBe("Answer in Português unless asked otherwise.");
    expect(answerLanguageLine("de")).toBe("Answer in Deutsch unless asked otherwise.");
    expect(answerLanguageLine(null)).toBeNull();
    expect(answerLanguageLine("cy")).toBeNull();
  });
});

/**
 * WHICH WAY A LANGUAGE RUNS. One function answers for every code, and its answer is what
 * `src/state/language.ts` writes on `<html dir>` and what `embed/src/panel/panel.ts` writes on the
 * panel inside its closed shadow root — so a row that forgot its `dir` is a screen that never
 * mirrors, and that is what these four assertions are for.
 */
describe("the direction of a language", () => {
  it("names the four that run right to left, and nothing else", () => {
    expect(LANGUAGES.filter((l) => l.dir === "rtl").map((l) => l.code)).toEqual(["ar", "he", "fa", "ur"]);
  });

  /**
   * The footer's credit is the newest line with "00 Mini" in it, and in a right-to-left line the
   * bidi algorithm reads that name as a number, a space and a Latin word and renders it "Mini 00".
   * One U+200E in front of the placeholder is the whole fix, and it is invisible — so it is checked.
   */
  it("puts an LRM in front of the product's name in the four that run right to left", () => {
    for (const code of ["ar", "he", "fa", "ur"]) {
      const table = loadLanguageFile(LANGUAGES.find((l) => l.code === code)!.file);
      expect(table["Powered by {product}"], code).toContain("‎{product}");
    }
  });

  it("answers rtl for each of them", () => {
    for (const code of ["ar", "he", "fa", "ur"]) expect(languageDirection(code)).toBe("rtl");
  });

  it("answers ltr for a left-to-right language, for English and for one we do not speak", () => {
    for (const code of ["pt", "tr", "el", "hi", "en", "ja"]) expect(languageDirection(code)).toBe("ltr");
  });

  it("answers ltr for null and for undefined, because that is how going back is written", () => {
    expect(languageDirection(null)).toBe("ltr");
    expect(languageDirection(undefined)).toBe("ltr");
  });

  it("is case-insensitive, like every other lookup by code", () => {
    expect(languageDirection("AR")).toBe("rtl");
  });
});

describe("resolving a language", () => {
  it("takes an explicit choice as given", () => {
    expect(resolveLanguage("pt", "en", ["en-US"])).toBe("pt");
    expect(resolveLanguage("en", "pt", ["pt-PT"])).toBeNull();
    expect(resolveLanguage("cy", "pt", ["pt-PT"])).toBeNull();
  });

  it("reads the document before the browser, because the page is where the visitor is", () => {
    expect(resolveLanguage("auto", "pt-PT", ["en-GB", "en"])).toBe("pt");
    expect(resolveLanguage("auto", "en", ["pt-PT"])).toBeNull();
  });

  it("falls to the browser's list when the page says nothing", () => {
    expect(resolveLanguage("auto", undefined, ["de-AT", "en"])).toBe("de");
    expect(resolveLanguage("auto", "", ["fr"])).toBe("fr");
    expect(resolveLanguage("auto", undefined, [])).toBeNull();
  });

  it("takes the base language when the region has no file of its own", () => {
    // Spanish has one file for every region; Portuguese has two, and `pt-PT` is the base one.
    expect(resolveLanguage("auto", "es_MX", [])).toBe("es");
    expect(resolveLanguage("auto", "PT", [])).toBe("pt");
    expect(resolveLanguage("auto", "pt-PT", [])).toBe("pt");
  });

  it("gives a Brazilian browser the Brazilian file, and everyone else the European one", () => {
    // The two Portugueses are two files, and the region decides which: `pt-BR` is not `pt` with
    // different spelling, it is written from the English on its own.
    expect(resolveLanguage("auto", "pt-BR", [])).toBe("pt-BR");
    expect(resolveLanguage("auto", "PT-br", [])).toBe("pt-BR");
    expect(resolveLanguage("auto", undefined, ["pt-br", "en"])).toBe("pt-BR");
    expect(resolveLanguage("pt-BR", "en", ["en-US"])).toBe("pt-BR");
    // A region we have no file for falls to the base, which is European Portuguese.
    expect(resolveLanguage("auto", "pt-AO", [])).toBe("pt");
  });

  it("skips a language we have no file for and keeps looking", () => {
    expect(resolveLanguage("auto", "cy", ["fr-CA"])).toBe("fr");
  });

  it("reads a Chinese tag's script, because Simplified is not Traditional", () => {
    // The two files are two languages, not two fonts, so a base-language fallback would be wrong
    // half the time. `SCRIPT_ALIASES` decides, and it decides before the base does.
    expect(resolveLanguage("auto", "zh-Hant", [])).toBe("zh-TW");
    expect(resolveLanguage("auto", "zh-TW", [])).toBe("zh-TW");
    expect(resolveLanguage("auto", "zh-HK", [])).toBe("zh-TW");
    expect(resolveLanguage("auto", "zh-Hant-TW", [])).toBe("zh-TW");
    expect(resolveLanguage("auto", "zh", [])).toBe("zh-CN");
    expect(resolveLanguage("auto", "zh-CN", [])).toBe("zh-CN");
    expect(resolveLanguage("auto", "zh-Hans", [])).toBe("zh-CN");
    expect(resolveLanguage("auto", "zh-SG", [])).toBe("zh-CN");
    expect(resolveLanguage("zh-Hant", "en", ["en-US"])).toBe("zh-TW");
  });
});

function currentPlural(n: number): string {
  return tn(n, "{n} page known", "{n} pages known");
}
