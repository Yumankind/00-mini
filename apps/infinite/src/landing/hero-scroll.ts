/**
 * THE LANDING'S TWO SCROLL NUMBERS, PURE (2026-09-25 redesign).
 *
 * The split hero had five: the seam's hand-off, the rail, the Code half leaving, the stacked-phone
 * variant of the tag, and the bands (`split-scroll.ts`, retired with the split). A promise over two
 * cards has no seam to slide and nothing to hand over, so two are left:
 *
 *   · `tagShown` — the fixed name badge appears once the hero has scrolled away, and not before;
 *   · `bandProgress` — each story band's figure plays with the reader's own scroll.
 *
 * Both are pure functions of numbers a test can write down, with no DOM and no clock.
 */

/**
 * HAS THE HERO SCROLLED AWAY? `heroBottom` is the hero's bottom edge against the viewport, in px.
 *
 * WITH HYSTERESIS, because the answer depends on the previous answer: the badge arrives when the
 * hero's bottom passes 72 px from the top and leaves only when it comes back below 120 px. Without
 * the gap a reader resting their wheel at the boundary watched it flicker, which is the same fault
 * the split's thresholds were given hysteresis for.
 */
export const TAG_ON_PX = 72;
export const TAG_OFF_PX = 120;

export function tagShown(heroBottom: number, was = false): boolean {
  if (!Number.isFinite(heroBottom)) return was;
  return was ? heroBottom < TAG_OFF_PX : heroBottom < TAG_ON_PX;
}

/**
 * WHERE A BAND'S SCENE IS, 0..1, from the band's top against the viewport.
 *
 * 0 while the band's top is below 82 % of the screen, 1 once it has passed 18 %, linear between:
 * the scene plays across the stretch of scroll where the band is actually being read. Carried over
 * unchanged from `split-scroll.ts` — the bands did not change, only the hero above them.
 */
export function bandProgress(top: number, vh: number): number {
  if (!Number.isFinite(top) || !Number.isFinite(vh) || vh <= 0) return 0;
  const from = vh * 0.82;
  const to = vh * 0.18;
  if (top >= from) return 0;
  if (top <= to) return 1;
  return (from - top) / (from - to);
}
