/**
 * THE WEBSITES REEL'S ONE EASING, so seven scenes move like one film.
 *
 * Every scene is handed a single number — `progress`, 0..1 through its own four seconds
 * (`src/landing/reel.ts`) — and everything each of them draws is a function of it. That is the whole
 * contract, and it has one hazard: seven builders' worth of `Math.min(1, (p - 0.2) * 4)` written by
 * hand are seven slightly different accelerations, and a reader watching a loop feels the difference
 * without being able to name it. So the two shapes the scenes actually need live here.
 *
 */

/**
 * A 0..1 RAMP OVER A WINDOW OF THE SCENE'S OWN TURN.
 *
 * `at(p, 0.2, 0.4)` is "nothing until a fifth of the way in, fully arrived by two fifths". Clamped at
 * both ends, so a scene is identical at `progress: 0.9` however it got there, and a window of zero
 * width is a hard cut rather than a division by zero.
 */
export function at(progress: number, from: number, to: number): number {
  if (!Number.isFinite(progress)) return 0;
  if (to <= from) return progress >= to ? 1 : 0;
  return Math.max(0, Math.min(1, (progress - from) / (to - from)));
}

/**
 * CUBIC EASE-OUT — fast, then settling. The app's own motion rule is 160 ms ease-out (DESIGN.md), and
 * this is that curve at the speed of a scene rather than of a button: everything in the Websites half
 * arrives quickly and then stops, which is what makes seven arrivals in four seconds read as calm.
 */
export function ease(t: number): number {
  const x = Math.max(0, Math.min(1, t));
  return 1 - (1 - x) ** 3;
}

/** The two together, which is what a scene almost always wants. */
export function eased(progress: number, from: number, to: number): number {
  return ease(at(progress, from, to));
}

/**
 * A BEAT THAT COMES AND GOES — 0 → 1 → 0 across a window, for a toast, a tick or a wink.
 *
 * `hold` is the fraction of the window spent at 1. Without it a notice that appears and disappears
 * would peak for a single frame, which reads as a flicker rather than as a thing that happened.
 */
export function pulse(progress: number, from: number, to: number, hold = 0.5): number {
  const t = at(progress, from, to);
  const rise = (1 - hold) / 2;
  if (t < rise) return ease(t / rise);
  if (t > 1 - rise) return ease((1 - t) / rise);
  return 1;
}
