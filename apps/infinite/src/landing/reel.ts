/**
 * THE SCENE REEL — the landing's two halves are each a looping "movie", and this is its clock.
 *
 * Seven scenes, about four seconds each, cross-fading: one loop is roughly half a minute
 *. The scenes themselves are HTML, CSS and SVG — no
 * canvas, no library, no video files — so the only thing that needs to be reasoned about is WHICH
 * scene is showing and HOW FAR THROUGH it is, and that is a pure function of a number.
 *
 * WHY THE CLOCK IS A FUNCTION OF `t` AND NOT A COUNTER. A counter advanced by a timer drifts, and it
 * drifts differently in a background tab, on a throttled phone and under a debugger — so two halves
 * of one screen would slowly fall out of step with each other and with their own CSS. Given the
 * elapsed milliseconds, `sceneAt` answers the same thing every time, which also means a test can ask
 * about the thirty-first second without waiting thirty-one seconds for it.
 *
 * WHAT `progress` IS FOR. Each scene is handed its own 0..1 so its CSS can key off one number
 * (`--scene-progress`) instead of owning a keyframe timeline that has to agree with this one. The
 * cross-fade is the last `crossMs` of a scene, reported as `next` so the outgoing and incoming scene
 * are both mounted for exactly that long and nobody has to guess when to unmount.
 *
 * AND WHY THERE ARE TWO NUMBERS AND NOT ONE. `progress` is the position in the TURN and `play` is
 * the position in the SCENE, and they differ by the cross-fade: a scene's own clock starts when it
 * begins fading in, not when it takes the stage, so the dissolve has two moving pictures in it
 * rather than a finished one and a frozen first frame. `ReelFrame.play` carries the argument.
 */

import type { Component } from "vue";

/**
 * ONE SCENE, AND THE CONTRACT PHASE B AND C BUILD AGAINST.
 *
 * The graphics in `scenes/code/` and `scenes/web/` are placeholders this round — typographic
 * compositions in the half's palette — and the builders of the two halves replace them. What they
 * may not change is this shape, or the props the component takes:
 *
 *     props: { progress: number; active: boolean }
 *
 * `progress` is 0..1 through this scene's own turn; `active` says whether it is the scene being
 * shown rather than the one fading in behind it. A scene reads NO external state — no store, no
 * fetch, no timer of its own — because a reel whose scenes each hold a timer is seven clocks
 * disagreeing, and because a scene must render identically at `progress: 0.5` whenever it is asked.
 */
export interface Scene {
  /** Stable across a rebuild of the list: it keys the DOM and names the scene in a test. */
  id: string;
  /** The line under the stage, in the reel's own voice. Marketing copy, English this round. */
  caption: string;
  /** The whole scene in one sentence, for a reader who cannot see it. Never the caption verbatim. */
  aria: string;
  /** The drawing. Takes `{ progress, active }` and nothing else. */
  component: Component;
}

/** What the reel is showing at a moment: which scene, how far through, and who is fading in. */
export interface ReelFrame {
  /** Index into the scene list. Always in range for a non-empty list. */
  index: number;
  /** 0..1 through this scene's turn, including its cross-fade tail. */
  progress: number;
  /**
   * The scene fading IN over this one, or `null` outside the cross-fade.
   *
   * It is an index and not a boolean because the last scene's `next` is scene 0 — the loop is a
   * ring, and a cross-fade that stopped at the end would show a hard cut once per loop.
   */
  next: number | null;
  /**
   * THE PLAYHEAD OF THE SCENE ON THE STAGE — what `progress` a scene component is actually handed.
   *
   *     mounted as `next`   │ takes the stage                     │ fades out    │ unmounted
   *     play 0 ───────────► │ play cross/span ──────────────────► │ play 1 ──────┘ (held)
   *     opacity 0 ────────► │ opacity 1
   *
   */
  play: number;
  /**
   * The playhead of the scene fading IN, 0 when there is none. Runs 0 → `crossMs / sceneMs` across
   * the cross-fade, and hands over to `play` at the turn boundary.
   */
  nextPlay: number;
}

/** A scene's turn, in milliseconds. Four seconds: long enough to read a caption, short enough to sit through seven. */
export const SCENE_MS = 4000;

/** The tail of a scene's turn during which the next one is fading in over it. */
export const CROSS_MS = 600;

/**
 * WHICH SCENE, AT MILLISECOND `t`.
 *
 * `t` may be any finite number: the reel hands it `performance.now() - start`, a test hands it
 * whatever it likes, and a negative one (a clock that went backwards, which happens) wraps forwards
 * rather than indexing off the front of the list.
 *
 * An empty list answers scene 0 at progress 0 rather than throwing. A reel with no scenes is a
 * layout mistake, and a marketing page is not the place to take the whole tab down over one.
 */
export function sceneAt(t: number, scenes: readonly unknown[], sceneMs = SCENE_MS, crossMs = CROSS_MS): ReelFrame {
  const count = scenes.length;
  if (count === 0) return { index: 0, progress: 0, next: null, play: 0, nextPlay: 0 };
  const span = sceneMs > 0 ? sceneMs : SCENE_MS;
  const clock = Number.isFinite(t) ? t : 0;
  // `%` keeps the sign of the dividend in JS, so a negative clock needs the second `+ loop` to land
  // inside the ring rather than one turn behind it.
  const loop = span * count;
  const into = ((clock % loop) + loop) % loop;
  const index = Math.min(count - 1, Math.floor(into / span));
  const progress = (into - index * span) / span;
  // The cross-fade is the tail of the turn. A `crossMs` at or above the whole turn would mean every
  // scene is always fading into the next one, which is not a reel but a blur, so it is clamped.
  const cross = Math.max(0, Math.min(crossMs, span));
  const fadeFrom = span - cross;
  const ring = count > 1 && cross > 0;
  const fading = ring && into - index * span >= fadeFrom;
  // A reel of ONE scene has no cross-fade and therefore no head-start to give: its clock is its
  // turn, 0 → 1, and shifting it would make the loop skip its own opening every time round.
  const play = ring ? Math.min(1, progress + cross / span) : progress;
  const nextPlay = fading ? Math.max(0, progress - fadeFrom / span) : 0;
  return { index, progress, next: fading ? (index + 1) % count : null, play, nextPlay };
}

/**
 * HOW FAR INTO THE CROSS-FADE, 0..1 — 0 while the outgoing scene still owns the stage.
 *
 * Kept beside `sceneAt` rather than computed in the component, because the opacity of the two
 * mounted scenes is the one number a reader actually sees and a component that derived it from
 * `progress` by hand would be the second place the rhythm is written down.
 */
export function crossFade(frame: ReelFrame, sceneMs = SCENE_MS, crossMs = CROSS_MS): number {
  if (frame.next === null) return 0;
  const span = sceneMs > 0 ? sceneMs : SCENE_MS;
  const cross = Math.max(0, Math.min(crossMs, span));
  if (cross === 0) return 0;
  const into = frame.progress * span - (span - cross);
  return Math.max(0, Math.min(1, into / cross));
}

/** What the reel knows about its surroundings when it decides whether to keep running. */
export interface ReelConditions {
  /** The tab is in the background. A movie nobody can see must not hold a frame loop open. */
  hidden: boolean;
  /** The pointer is over this half. Hover pauses so a reader can finish looking at one scene. */
  hovered: boolean;
  /** `prefers-reduced-motion: reduce`. Not a pause — a stop, with dots to step by hand. */
  reduced: boolean;
}

/**
 * SHOULD THE CLOCK BE RUNNING?
 *
 * Pure, and separate from the component, because the three reasons to stop arrive from three
 * different places (a `visibilitychange` listener, a pointer event, a media query) and the bug that
 * would not be noticed is the reel that resumes on one of them while another still holds. One
 * function answering all three means the resume path cannot disagree with the pause path.
 */
export function reelRunning(conditions: ReelConditions): boolean {
  return !conditions.reduced && !conditions.hidden && !conditions.hovered;
}

/**
 * STEPPING BY HAND — the dots, and the arrow keys, for reduced motion and for anybody who would
 * rather drive. Wraps in both directions: the reel is a ring however it is being turned.
 */
export function stepScene(index: number, delta: number, count: number): number {
  if (count <= 0) return 0;
  return ((index + delta) % count + count) % count;
}

/**
 * The layers used to fade against each other (`1 - fade` and `fade`), so for the middle of every
 * hand-over both scenes' display lines were on screen at once, half-transparent, one over the other:
 * "write. run. see." over "a real Git". Now the outgoing scene finishes leaving in the first half of
 * the cross-fade and the incoming one arrives in the second, so there is never a frame with two lines
 * of display type on the stage. Same total length, same clock; only the curve changed.
 */
export function layerOpacities(fade: number): { current: number; incoming: number } {
  const f = Number.isFinite(fade) ? Math.min(1, Math.max(0, fade)) : 0;
  return { current: Math.max(0, 1 - 2 * f), incoming: Math.max(0, 2 * f - 1) };
}
