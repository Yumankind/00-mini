/**
 * THE BEATS — the four or five moments inside one four-second scene, as pure arithmetic.
 *
 * A scene is handed `progress` (0..1 through its own turn) and nothing else: no timer, no store, no
 * clock of its own (`src/landing/reel.ts` owns all three). What a scene actually needs from that
 * number is always the same handful of questions — *has this part arrived yet, and how far in is
 * it?*, *how many characters of this line have been typed?*, *which of four moods are we on?* — and
 * writing that arithmetic seven times is seven places for the rhythm to drift.
 *
 * So it lives here, once, pure and tested. The reel and the tour both drive the same scenes from the
 * same numbers, which is what makes a scene portable between a 4 s reel turn and a tour slide held
 * at `progress: 1` under reduced motion.
 *
 * THE EASING IS ONE CURVE, DELIBERATELY. DESIGN.md's landing section fixes 160 ms ease-out for an
 * entrance; every reveal in every Code scene is that same cubic ease-out over its own window, so the
 * seven scenes read as one film rather than seven animations that happen to be adjacent.
 */

/**
 * 0..1 across the window `[from, to]`, clamped at both ends and LINEAR.
 *
 * Clamped rather than wrapped: a window that has not opened yet answers 0 for as long as it takes,
 * and one that has closed answers 1 for ever. That is what keeps the last frame of a scene full —
 * a reveal that decayed back to 0 would end the turn on an empty stage, and a reel of seven scenes
 * that each blink out before the cross-fade reads as a fault rather than as a cut.
 */
export function beat(progress: number, from: number, to: number): number {
  if (!Number.isFinite(progress)) return 0;
  if (to <= from) return progress >= from ? 1 : 0;
  return Math.max(0, Math.min(1, (progress - from) / (to - from)));
}

/** Cubic ease-out: fast in, settling. The landing's one curve (DESIGN.md, "The reel rhythm"). */
export function easeOut(x: number): number {
  const clamped = Math.max(0, Math.min(1, Number.isFinite(x) ? x : 0));
  return 1 - Math.pow(1 - clamped, 3);
}

/** A beat, eased — what every entrance in every Code scene rides on. */
export function ease(progress: number, from: number, to: number): number {
  return easeOut(beat(progress, from, to));
}

/**
 * The entrance of the scene's own headline: 160 ms of a 4000 ms turn, which is 0.04 of it.
 *
 * Spelt as a function rather than as `ease(p, 0, 0.04)` in seven files because it is the ONE timing
 * every scene shares, and the day the scene length changes it changes here.
 */
export function entrance(progress: number, sceneMs = 4000, enterMs = 160): number {
  const span = sceneMs > 0 ? enterMs / sceneMs : 0.04;
  return ease(progress, 0, span);
}

/**
 * WHICH STEP OF `count`, over the window `[from, to]` — the moods of a face, the tabs of a phone.
 *
 * It holds the LAST step after the window closes rather than wrapping back to the first, for the
 * same reason `beat` clamps: the frame the cross-fade takes away must be a full one.
 */
export function stepAt(progress: number, count: number, from = 0, to = 1): number {
  if (count <= 0) return 0;
  const through = beat(progress, from, to);
  return Math.min(count - 1, Math.floor(through * count));
}

/**
 * A TYPEWRITER, in characters of `text` — linear on purpose, because a person typing does not
 * accelerate into the end of a word.
 *
 * Returns the prefix rather than a length so a template reads `{{ typed(...) }}` and no component
 * slices a string of its own.
 */
export function typed(text: string, progress: number, from: number, to: number): string {
  const through = beat(progress, from, to);
  return text.slice(0, Math.round(through * text.length));
}

/**
 * A ROW'S OWN WINDOW inside a staggered list: row `i` of a list that reveals across `[from, to]`,
 * each row taking `hold` of the whole scene to arrive.
 *
 * The stagger is what makes a file tree read as growing rather than appearing, and it is the same
 * arithmetic in the tree, the listing and the commit graph — so it is one function.
 */
export function stagger(progress: number, i: number, from: number, step: number, hold = 0.05): number {
  const start = from + i * step;
  return ease(progress, start, start + hold);
}
