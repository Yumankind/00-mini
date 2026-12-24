/**
 * WHICH LANGUAGE THIS BROWSER READS THE APP IN — the preference, where it is kept, and the fetch.
 *
 * The preference is `"auto"` (the browser's own) or a code, it lives in this origin's settings store
 * beside the connection settings and the move receipt (`lib/kv.ts`), and it travels with nothing: a
 * language is a property of the person reading, not of the agent.
 *
 * NOTHING HERE BLOCKS ANYTHING. `startLanguage()` is fired on the way to `mount()`; the shell paints
 * in English and every component that reads a translated string repaints when the file lands
 * (`src/i18n/vue.ts`). A browser with no network, a file that 404s, a private window that refuses
 * IndexedDB: all of them are English, which is a product rather than an error screen.
 */
import { computed, ref } from "vue";
import { applyTranslations, loadLanguage, resolveLanguage } from "../i18n/i18n.js";
import { languageDirection } from "../i18n/languages.js";
import { LANGUAGE_KEY, kvGet, kvSet } from "../lib/kv.js";

/** `"auto"`, `"en"`, or one of `LANGUAGES`. What was CHOSEN — not what is in force. */
export type LanguagePreference = "auto" | string;

const preference = ref<LanguagePreference>("auto");
/** The code actually in force, or null for English. Kept here so a picker can show both facts. */
const inForce = ref<string | null>(null);

export const languagePreference = computed(() => preference.value);
export const languageInForce = computed(() => inForce.value);

function browserLanguages(): readonly string[] {
  if (typeof navigator === "undefined") return [];
  return navigator.languages?.length ? navigator.languages : navigator.language ? [navigator.language] : [];
}

/**
 * The `lang` the PAGE was served with, read once at module load — before `putOnDocument` has had a
 * chance to write one of its own.
 *
 * Without this, choosing Arabic and then choosing Automatic would resolve Arabic again: `"auto"`
 * reads the document first (i18n.ts, `resolveLanguage`), and by then the document would be quoting
 * this store's own last answer back at it rather than what the server sent.
 */
const pageLang = typeof document === "undefined" ? undefined : document.documentElement.lang || undefined;

function documentLang(): string | undefined {
  return pageLang;
}

/**
 * THE DOCUMENT LEARNS WHICH LANGUAGE IT IS IN, AND WHICH WAY IT RUNS.
 *
 * `lang` is for the screen reader, the hyphenator and the font stack; `dir` is the whole of
 * right-to-left in the app — every physical `left`/`right` in `style.css` and every Tailwind class
 * in the shell that could break mirroring was moved to a logical property, so this one attribute
 * turns the sidebar, the composer and the person's own bubbles round.
 *
 * It is always written, never only on the way in: going back to a left-to-right language has to put
 * `"ltr"` back, and `languageDirection` answers that for every row that did not ask for the other.
 */
function putOnDocument(code: string | null): void {
  if (typeof document === "undefined") return;
  const root = document.documentElement;
  root.lang = code ?? pageLang ?? "en";
  root.dir = languageDirection(code);
}

/** Resolve, fetch, apply. Shared by the boot and by the picker, so one road decides. */
async function put(pref: LanguagePreference): Promise<void> {
  preference.value = pref;
  const code = resolveLanguage(pref, documentLang(), browserLanguages());
  if (!code) {
    applyTranslations({}, null);
    inForce.value = null;
    putOnDocument(null);
    return;
  }
  const origin = typeof location === "undefined" ? "" : location.origin;
  // The direction follows the file: a language whose fetch failed is English on the screen, and a
  // page turned round for a translation that never landed is worse than one that stayed as it was.
  inForce.value = (await loadLanguage(code, origin)) ? code : null;
  putOnDocument(inForce.value);
}

/** Read the stored preference and put it in force. Called once, on the way to the first paint. */
export async function startLanguage(): Promise<void> {
  const saved = await kvGet<string>(LANGUAGE_KEY);
  await put(saved ?? "auto");
}

/** The picker's one action: remember it, then apply it. */
export async function chooseLanguage(pref: LanguagePreference): Promise<void> {
  await kvSet(LANGUAGE_KEY, pref);
  await put(pref);
}

/** Test seam. */
export function resetLanguage(): void {
  preference.value = "auto";
  inForce.value = null;
  applyTranslations({}, null);
  putOnDocument(null);
}
