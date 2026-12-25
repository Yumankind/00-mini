/**
 * A lazy module is another bundle with its own copy of the language table. One that exports `speak` is told the
 * language when it lands and at every change (2026-12-25: the questions before a send stayed English everywhere).
 */
import { applyTranslations, currentLanguage, subscribe, translations } from "../../src/i18n/i18n.js";

export function tellLanguage(mod: unknown): void {
  const speak = (mod as { speak?: typeof applyTranslations } | null)?.speak;
  if (!speak) return;
  const tell = (): void => speak(translations(), currentLanguage());
  subscribe(tell);
  tell();
}
