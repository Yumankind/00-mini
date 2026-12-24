/**
 * The crawl's progress as a bar and a sentence — pure, so a test can pin the words.
 *
 * WHY THE DENOMINATOR IS THE BOUND. A crawl cannot know a site's size before it has walked it: the
 * frontier grows as pages are read. The one number fixed before a round starts is its page bound
 * (60 on load, 40 on a hint), so that is what the bar is drawn against, and the sentence counts
 * pages rather than promising a percentage of "the site". A round that ends early — the site was
 * smaller than the bound — jumps to full and says how many pages it read, which is the truth.
 */
import type { CrawlProgress } from "../crawl/crawler.js";
import { t, tn } from "../../../src/i18n/i18n.js";

export interface CrawlBarState {
  /** 0–100 for the bar's width. */
  percent: number;
  /** "Reading this site · 12 of 60 pages", "Read 23 pages". */
  line: string;
  /** True for the moment the bar should stay visible after finishing, false when nothing is running. */
  visible: boolean;
  finished: boolean;
}

/** Read at CALL time, never at load: the language may land after this module has been evaluated. */
const phaseWords = (phase: CrawlProgress["phase"]): string =>
  phase === "load"
    ? t("Reading this site")
    : phase === "refresh"
      ? t("Re-reading pages that may have changed")
      : t("Looking further into this site");

export function crawlBarState(p: CrawlProgress | null): CrawlBarState {
  if (!p) return { percent: 0, line: "", visible: false, finished: false };
  const max = Math.max(1, p.max);
  if (p.finished) {
    const n = p.done;
    return {
      percent: 100,
      line: n === 0 ? t("Nothing new to read") : tn(n, "Read {n} page", "Read {n} pages"),
      visible: true,
      finished: true,
    };
  }
  // The frontier may hold more than the bound; the bar never runs past what the round will do.
  const total = Math.min(max, Math.max(p.done + p.queued, 1));
  const percent = Math.max(2, Math.min(99, Math.round((p.done / total) * 100)));
  return {
    percent,
    line: `${phaseWords(p.phase)} · ${tn(total, "{done} of {n} page", "{done} of {n} pages", { done: p.done })}`,
    visible: true,
    finished: false,
  };
}

/** How long the finished bar stays before it slides away. */
export const CRAWL_BAR_LINGER_MS = 1800;

/** The words `rejectReason` uses when the owner's include list is what refused a URL. */
export const OUTSIDE_INCLUDES = "is outside the owner's include list";

/**
 * A ROUND THAT READ NOTHING BECAUSE OF THE INCLUDE LIST HAS TO SAY SO.
 *
 * The failure the QA pass found is silent by construction: the includes refuse every URL, the index
 * stays empty, and the header has already swapped "N pages known" for the owner's intro line — so
 * the only visible symptom is the agent answering "I could not find that on this site" for ever.
 * This is the sentence that replaces the silence, in the panel's subline and in the owner's notes.
 *
 * Null unless BOTH halves hold: nothing is known about this site at all, and the include list is
 * what turned URLs away. A site that is simply empty, or one whose crawl was refused by robots, is
 * not this.
 */
export function includesBlockedNote(opts: {
  includes: string[];
  pagesKnown: number;
  skipped: { reason: string }[];
}): string | null {
  if (opts.pagesKnown > 0 || !opts.includes.length) return null;
  if (!opts.skipped.some((s) => s.reason.includes(OUTSIDE_INCLUDES))) return null;
  return t(
    'No page matched "Only these paths" ({paths}), so nothing was read. A path there covers /help, /help.html and /help/faq — check the spelling against a real page of this site.',
    { paths: opts.includes.join(", ") },
  );
}

/**
 * The line under the name, in one place: a warning outranks the owner's line, which outranks the
 * count. The count is the FALLBACK and not the other way round — an owner who wrote no line gets the
 * number, and a site whose reading failed gets told rather than reassured.
 */
export function panelSubline(opts: { line?: string; pages: number; warning?: string | null }): string {
  if (opts.warning) return opts.warning;
  return opts.line?.trim() || tn(opts.pages, "{n} page known", "{n} pages known");
}
