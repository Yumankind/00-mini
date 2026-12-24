/**
 * THE ACTIVE-TASKS TILE AS A SLIDER — its pure half (website chat, part 6, 2026-09-25).
 *
 * The strip under the header used to stack every request in a capped, vertically scrolling box; with
 * three or more it ate the chat. It is now a horizontal slider, one request per slide, and these are the
 * decisions the DOM half (`ui.ts`) makes by asking here, so they are tested without a browser:
 *
 *   · WHICH INDICATOR: a dot per slide up to `TILE_MAX_DOTS`, past that a count ("2 of 9").
 *   · WHICH SLIDE A KEY GOES TO: ←/→ one step (no wrap), Home/End the ends; anything else is not ours.
 *   · WHICH SLIDE A SCROLL POSITION IS: the nearest whole slide, clamped (RTL scrolls negative).
 *   · WHERE A REDRAW LANDS: on the same request if it is still there (the 30-second poll must never
 *     yank the visitor back to the first slide), else on the nearest index still valid.
 *
 * The chat links' page makes the same four
 * decisions with the same numbers.
 */

/** Dots up to this many slides; more is a count. */
export const TILE_MAX_DOTS = 6;

export type TileIndicator = { kind: "dots"; count: number; active: number } | { kind: "count"; n: number; count: number };

/** Clamp a slide index into `[0, count - 1]` (0 for an empty slider). */
export function clampTile(index: number, count: number): number {
  if (!Number.isFinite(index) || count <= 0) return 0;
  return Math.min(Math.max(Math.trunc(index), 0), count - 1);
}

/** Dots for a short slider, a count for a long one. `n` is 1-based. */
export function tileIndicator(index: number, count: number, maxDots: number = TILE_MAX_DOTS): TileIndicator {
  const active = clampTile(index, count);
  return count <= maxDots ? { kind: "dots", count, active } : { kind: "count", n: active + 1, count };
}

/** The slide a key moves to, or `null` for a key the slider does not take. */
export function tileKey(key: string, index: number, count: number): number | null {
  if (count <= 0) return null;
  switch (key) {
    case "ArrowRight":
      return clampTile(index + 1, count);
    case "ArrowLeft":
      return clampTile(index - 1, count);
    case "Home":
      return 0;
    case "End":
      return count - 1;
    default:
      return null;
  }
}

/** The slide a horizontal scroll offset shows: the nearest whole one. */
export function tileFromScroll(scrollLeft: number, slideWidth: number, count: number): number {
  if (!(slideWidth > 0)) return 0;
  return clampTile(Math.round(Math.abs(scrollLeft) / slideWidth), count);
}

/** Where a redraw lands: the request that was showing, when it still is; else the old index, clamped. */
export function tileRestore(previousId: string | undefined, ids: readonly string[], previousIndex: number): number {
  const at = previousId === undefined ? -1 : ids.indexOf(previousId);
  return at >= 0 ? at : clampTile(previousIndex, ids.length);
}
