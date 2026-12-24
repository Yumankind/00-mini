/**
 * THE BLOUB ENGINE — VENDORED, NOT WRITTEN HERE.
 *
 * ────────────────────────────────────────────────────────────────────────────────────────────────
 * Source:    https://github.com/jeremy-prt/bloub  (`src/bot/` and `src/ui/gaze.ts`)
 * Commit:    b4bb3c1b5f93c7b87a2e8d620f667c4093d97749 ("interface: les vues Reglages et
 *            Animations tiennent sous 64rem (#11)", 2026-08-17), package version 0.1.1
 * Author:    Jérémy Perret
 * Licence:   MIT — the full text is beside this folder at `../LICENSE-bloub`, and it covers every
 *            file in `engine/`. Our own wrapper (`../BloubAvatar.vue`, `../bloub.ts`,
 *            `../ticker.ts`) is 00's, the drawing is his.
 * ────────────────────────────────────────────────────────────────────────────────────────────────
 *
 * THE FILES IN THIS FOLDER ARE COPIES, BYTE FOR BYTE, with exactly one edit: `gaze.ts` had three
 * `@/bot/…` imports and this app has no path alias, so they are relative. Nothing else was
 * reformatted, retranslated or "tidied" — the French comments, the single quotes and the missing
 * semicolons are upstream's, and keeping them is what makes `diff -r` against a fresh clone the
 * whole review of a future update. The numbers especially are NOT to be rounded: they are
 * measurements taken off a reference video at 10 fps (upstream's README, "Why the numbers look
 * arbitrary"), and a friendlier value is a worse likeness.
 *
 * The same rule that makes the port possible is the one to protect: `src/bot/` is framework-free and
 * clock-free, and `engine.sample(t)` is a PURE FUNCTION OF TIME. That is why the 14-state board can
 * be drawn as frozen stills with no animation loop, why `prefers-reduced-motion` can be honoured by
 * simply not advancing the clock, and why 111 of the tests below this folder run in node with no DOM
 * at all. Do not give anything in here internal state, a `Date.now()`, or a Vue import.
 *
 * The upstream test suite came across with it, unmodified but for the same import rewrite:
 * `apps/infinite/test/avatars-bloub-{engine,shape,face,expressions,skins,cycles,gaze}.test.ts`.
 *
 * This file is the only one in the folder that is ours. It exists so that the wrapper has one door
 * to knock on, and so that the attribution above is impossible to miss.
 */
export { BotEngine, type BotFrame, type Look, type RenderedEye } from './engine'
export { DEMI_VIEWBOX, RAYON } from './repere'
export { POSES, SEQUENCE, STATES, STATE_BY_ID, type StateDef, type StateId } from './states'
export {
  COLORS,
  COLOR_BY_ID,
  DEFAULT_COLOR,
  DEFAULT_SHAPE,
  SHAPES,
  SHAPE_BY_ID,
  mixHex,
  type BotColor,
  type BotShape,
  type ColorId,
  type ShapeId
} from './skins'
export {
  DEFAULT_EXPRESSION,
  EXPRESSIONS,
  EXPRESSION_BY_ID,
  type BotExpression,
  type ExpressionId
} from './expressions'
export { blockAt, defaultCycle, offsetOf, type Block } from './cycles'
export { NOTIF_BLUE } from './decor'
export { TURN, TURN_TIME, lookTarget, type Aim } from './gaze'
export { clamp, easings } from './math'
