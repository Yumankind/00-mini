/**
 * THE ONE BUTTON BESIDE THE BOX — Ask, or Stop. Pure, so the words are pinned by a test.
 *
 * WHY IT MATTERS ENOUGH TO BE ITS OWN FILE. `Brain.abort()` has existed since the brain did, and
 * until this file nothing in the embed called it: the composer said "Ask" and stayed enabled all
 * the way through a turn, so a visitor watching a 270m model grind out a wrong answer on somebody
 * else's website had no way to end it (QA pass, 2026-09-11 — the floating widget on the landing has
 * had `.mini-stop` all along, and DESIGN.md lists Stop for BOTH surfaces).
 *
 * A stopped answer keeps whatever it had already said and ENDS WITH THE WORD. Erasing the half that
 * arrived would throw away the thing the visitor pressed Stop because they had already read.
 */
import { t } from "../../../src/i18n/i18n.js";

export interface ComposerButton {
  /** The glyph on it. */
  label: string;
  /** Its `title` and its accessible name, which are the same sentence here. */
  title: string;
  kind: "send" | "stop" | "search";
}

export const SEARCH_ICON =
  '<svg viewBox="0 0 16 16" width="15" height="15" aria-hidden="true"><circle cx="7" cy="7" r="4.6" fill="none" stroke="currentColor" stroke-width="1.8"/><path d="M10.5 10.5 14 14" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/></svg>';

export function composerButton(busy: boolean, searching = false): ComposerButton {
  if (busy) return { label: "■", title: t("Stop"), kind: "stop" };
  return searching ? { label: SEARCH_ICON, title: t("Search this site"), kind: "search" } : { label: "↑", title: t("Ask"), kind: "send" };
}

/**
 * The word a stopped bubble ends on. One word, lower case, like every other status line here — and a
 * function rather than a const, so it is the reader's word and not English fixed at module load.
 */
export function stoppedWord(): string {
  return t("stopped");
}

/**
 * What the bubble reads after Stop: what had arrived, then the word.
 *
 * The waiting ellipsis is not text the model produced, so a turn stopped before its first token
 * becomes the word alone rather than "… stopped".
 */
export function stoppedText(soFar: string): string {
  const said = soFar === "…" ? "" : soFar.trimEnd();
  return said ? `${said}\n\n${stoppedWord()}` : stoppedWord();
}
