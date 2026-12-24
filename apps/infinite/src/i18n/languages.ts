/**
 * THE LANGUAGES THIS PRODUCT SPEAKS — the one list, and the only place a code is written down.
 *
 * English is not a translation, it is the KEY: every call to `t` in this repository carries an English
 * sentence, so the bundle already carries English and there is no `en.json` to fetch (see i18n.ts).
 * `ENGLISH` exists here all the same, because a person whose browser is Portuguese must still be
 * able to ask for English, and a picker needs a row to offer.
 *
 * ADDING A LANGUAGE is this list plus `public/i18n/<file>`, and nothing else: the picker reads this
 * array, `resolveLanguage` matches against it, `loadLanguage` fetches `file`, and
 * `test/i18n-files.test.ts` will fail until the new file answers for every key.
 *
 * `code` is a BCP-47 tag. A regional file (`pt-BR`) is legal and is preferred over its base (`pt`)
 * when a browser asks for it by name; see `resolveLanguage`.
 */

export interface Language {
  /** BCP-47 tag. What is stored in the settings and what `/i18n/<code>.json` is named after. */
  code: string;
  /** The name in English — for a code review, a log line, and the model's own instruction. */
  english: string;
  /** The name in the language itself. This is what a picker shows, always. */
  native: string;
  /** The file under `public/i18n/`. Never bundled; fetched on demand. */
  file: string;
  /**
   * WHICH WAY THIS LANGUAGE RUNS. Absent means left-to-right, which is every language here but
   * four — so the flag is written down only where it is true, and `languageDirection` answers for
   * the rest. Arabic, Hebrew, Persian and Urdu are the ones that carry it.
   *
   * It is a property of the LANGUAGE, not of the surface: the same row tells the app to put `dir`
   * on `<html>` and the embed to put it on the panel inside its closed shadow root, which is the
   * only mirror the embed is allowed to move — the host page's own direction is not ours to touch.
   */
  dir?: "rtl";
}

/**
 * The translated languages, in the order a picker shows them.
 *
 * Portuguese is EUROPEAN Portuguese (pt-PT spelling and vocabulary) under the bare `pt` code,
 * because that is the product's own first language; Brazil is `pt-BR` beside it, written from the
 * English rather than adapted from `pt.json`, and a browser asking for `pt-BR` is given it.
 */
export const LANGUAGES: Language[] = [
  { code: "pt", english: "Portuguese", native: "Português", file: "pt.json" },
  { code: "es", english: "Spanish", native: "Español", file: "es.json" },
  { code: "fr", english: "French", native: "Français", file: "fr.json" },
  { code: "de", english: "German", native: "Deutsch", file: "de.json" },
  // Central and Eastern Europe, and Bengali.
  { code: "ru", english: "Russian", native: "Русский", file: "ru.json" },
  { code: "uk", english: "Ukrainian", native: "Українська", file: "uk.json" },
  { code: "pl", english: "Polish", native: "Polski", file: "pl.json" },
  { code: "cs", english: "Czech", native: "Čeština", file: "cs.json" },
  { code: "hu", english: "Hungarian", native: "Magyar", file: "hu.json" },
  { code: "ro", english: "Romanian", native: "Română", file: "ro.json" },
  { code: "bn", english: "Bengali", native: "বাংলা", file: "bn.json" },
  // Brazilian Portuguese, Italian, Dutch, Swedish, Danish, Malay, Filipino.
  { code: "pt-BR", english: "Brazilian Portuguese", native: "Português (Brasil)", file: "pt-BR.json" },
  { code: "it", english: "Italian", native: "Italiano", file: "it.json" },
  { code: "nl", english: "Dutch", native: "Nederlands", file: "nl.json" },
  { code: "sv", english: "Swedish", native: "Svenska", file: "sv.json" },
  { code: "da", english: "Danish", native: "Dansk", file: "da.json" },
  { code: "ms", english: "Malay", native: "Bahasa Melayu", file: "ms.json" },
  { code: "tl", english: "Filipino", native: "Filipino", file: "tl.json" },
  // East and Southeast Asia
  { code: "zh-CN", english: "Chinese (Simplified)", native: "简体中文", file: "zh-CN.json" },
  { code: "zh-TW", english: "Chinese (Traditional)", native: "繁體中文", file: "zh-TW.json" },
  { code: "ja", english: "Japanese", native: "日本語", file: "ja.json" },
  { code: "ko", english: "Korean", native: "한국어", file: "ko.json" },
  { code: "vi", english: "Vietnamese", native: "Tiếng Việt", file: "vi.json" },
  { code: "th", english: "Thai", native: "ไทย", file: "th.json" },
  { code: "id", english: "Indonesian", native: "Bahasa Indonesia", file: "id.json" },
  // The right-to-left languages and their neighbours, 2026-09-11.
  { code: "ar", english: "Arabic", native: "العربية", file: "ar.json", dir: "rtl" },
  { code: "he", english: "Hebrew", native: "עברית", file: "he.json", dir: "rtl" },
  { code: "fa", english: "Persian", native: "فارسی", file: "fa.json", dir: "rtl" },
  { code: "ur", english: "Urdu", native: "اردو", file: "ur.json", dir: "rtl" },
  { code: "tr", english: "Turkish", native: "Türkçe", file: "tr.json" },
  { code: "el", english: "Greek", native: "Ελληνικά", file: "el.json" },
  { code: "hi", english: "Hindi", native: "हिन्दी", file: "hi.json" },
];

/**
 * TAGS WHOSE SCRIPT DECIDES THE FILE, not their base language.
 *
 * `zh` alone is not a language one file can answer for: Traditional and Simplified differ in
 * vocabulary and not only in glyphs (軟體/软件, 網路/网络, 檔案/文件), so they are two files and two
 * rows above. A browser that says `zh-Hant` or `zh-HK` names no region we have a row for, and the
 * base-language fallback in `resolveLanguage` would hand it the first `zh` row it finds — the
 * Simplified one, which is the wrong half of Chinese.
 *
 * So the script subtags, and the regions that imply one, are written down here as `base-subtag`
 * (lowercase) and consulted before that fallback. Only Chinese needs this today; a language that
 * later ships two scripts writes its pairs here and nothing else changes.
 */
export const SCRIPT_ALIASES: Record<string, string> = {
  "zh-hant": "zh-TW",
  "zh-hk": "zh-TW",
  "zh-mo": "zh-TW",
  "zh-hans": "zh-CN",
  "zh-sg": "zh-CN",
};

/** The key language. It has no file: the sentences in the source ARE the English. */
export const ENGLISH: Language = { code: "en", english: "English", native: "English", file: "" };

/** Every row a picker offers, English first — `LANGUAGES` plus the one that needs no file. */
export const PICKABLE_LANGUAGES: Language[] = [ENGLISH, ...LANGUAGES];

/** The row for a code, or null. Case-insensitive, because a browser may say `PT-br`. */
export function languageByCode(code: string | null | undefined): Language | null {
  if (!code) return null;
  const wanted = code.toLowerCase();
  return LANGUAGES.find((l) => l.code.toLowerCase() === wanted) ?? null;
}

/**
 * WHICH WAY TO POINT THE DOCUMENT. `"ltr"` for English, for a code we do not speak, and for every
 * row that did not ask for the other one — so a caller never has to know which four are special and
 * going back to a left-to-right language is the same call with a different answer.
 */
export function languageDirection(code: string | null | undefined): "ltr" | "rtl" {
  return languageByCode(code)?.dir ?? "ltr";
}
