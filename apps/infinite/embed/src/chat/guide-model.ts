/**
 * THE PAGE GUIDE'S DECISIONS, WITHOUT A DOCUMENT (`chat/guide.ts` draws them).
 *
 * Three questions, each a pure function so each is a test:
 *
 *   · WHICH ELEMENT does "the Pricing button" mean? The bridge answers a `ref` from `page_current` and a
 *     CSS selector; a model just as often writes the words it can see, so a target that resolves to
 *     nothing is read as TEXT and scored against the page's readable elements: the same words (3), words
 *     that start them (2), words inside them (1, and only for three characters or more). A control beats
 *     a heading beats a paragraph at the same score, and the shorter text wins what is left — "Pricing"
 *     should land on the link that says Pricing, not on the footer that mentions it.
 *   · IS IT THERE TO SHOW? An element outside the document's own scroll extent (the `left: -9999px`
 *     screen-reader pattern) or with no box is refused, and `page_highlight` says it found nothing
 *     rather than flying a cursor to empty space.
 *   · WHERE DOES THE FACE GO? The cursor's tip on the element; the face and the bubble below and after
 *     it, flipped to the other side of the tip near the right edge and above it near the bottom.
 */

/** Lower case, accents off, punctuation to single spaces. */
export function normText(s: string): string {
  return s
    .toLowerCase()
    .normalize("NFKD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .trim();
}

/** A target as the words a model meant: `text:Pricing`, `"Pricing"` and `Pricing` are all "pricing". */
export function targetWords(target: string): string {
  return normText(target.replace(/^\s*text\s*[:=]\s*/i, ""));
}

/** How well an element's text answers the words: 3 the same, 2 starts with them, 1 contains them, 0 not. */
export function textScore(needle: string, hay: string): number {
  const n = normText(needle);
  const h = normText(hay);
  if (!n || !h) return 0;
  if (h === n) return 3;
  if (h.startsWith(`${n} `) || h.startsWith(n)) return 2;
  if (n.length >= 3 && h.includes(n)) return 1;
  return 0;
}

export interface TextCandidate {
  text: string;
  /** 2 a control, 1.5 a heading or a label, 1 anything else. */
  weight: number;
}

/** The index of the best candidate for the words, or -1. */
export function pickByText(needle: string, candidates: TextCandidate[]): number {
  let best = -1;
  let bestKey: [number, number, number] = [0, 0, 0];
  candidates.forEach((c, i) => {
    const score = textScore(needle, c.text);
    if (!score) return;
    const key: [number, number, number] = [score, c.weight, -c.text.length];
    if (best < 0 || key[0] > bestKey[0] || (key[0] === bestKey[0] && (key[1] > bestKey[1] || (key[1] === bestKey[1] && key[2] > bestKey[2])))) {
      best = i;
      bestKey = key;
    }
  });
  return best;
}

export interface Box {
  left: number;
  top: number;
  width: number;
  height: number;
}

/**
 * Can this box be shown? It needs a size, and it has to lie inside the PAGE — both in viewport
 * coordinates, `page` being the document's own box (see `pageBox`). Measuring the page as a box rather
 * than as `scrollY` + `scrollHeight` is what keeps this true under the phone sheet's lock, where the body
 * is `position: fixed` at `top: -scrollY`, the window reports no scroll at all and the root no height.
 */
export function showableBox(box: Box, page: Box): boolean {
  if (box.width < 1 || box.height < 1) return false;
  return box.left + box.width > page.left && box.top + box.height > page.top && box.left < page.left + page.width && box.top < page.top + page.height;
}

/** The page's box in viewport coordinates, from the window's scroll, the root's size and the body's box. */
export function pageBox(scroll: { x: number; y: number }, root: { width: number; height: number }, body: Box): Box {
  return {
    left: Math.min(-scroll.x, body.left),
    top: Math.min(-scroll.y, body.top),
    width: Math.max(root.width, body.width),
    height: Math.max(root.height, body.height),
  };
}

export interface Placement {
  /** The cursor's tip, in viewport pixels. */
  x: number;
  y: number;
  /** The face and bubble go before the tip (near the right edge) and above it (near the bottom). */
  flipX: boolean;
  flipY: boolean;
}

/** Where the cursor points, and which way the face and its bubble lean, for an element's viewport box. */
export function placeGuide(box: Box, view: { width: number; height: number }, pal = { width: 250, height: 90 }): Placement {
  const clamp = (v: number, lo: number, hi: number): number => Math.min(Math.max(v, lo), Math.max(lo, hi));
  const x = clamp(box.left + Math.min(box.width / 2, 64), 8, view.width - 8);
  const y = clamp(box.top + Math.min(box.height / 2, 28), 8, view.height - 8);
  return { x, y, flipX: x + pal.width > view.width - 8, flipY: y + pal.height > view.height - 8 };
}
