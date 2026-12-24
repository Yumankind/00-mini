<script setup lang="ts">
/**
 * THE 00 FACE — an 8×8 grid of pixels, lit in mint on near-black.
 *
 * Ported from `landing/components/PixelFace.vue` in the main checkout, which is the mark the whole
 * product signs with; the brand must be the same shape here as on the website, so the cell patterns
 * are copied and not redrawn — they now live in `src/avatars/pixel.ts` so that this component, the
 * embed's string SVG and a test all read the same drawing. What this copy adds is `thinking`: the
 * face holds the "thinking" expression for as long as a run is in flight, which is the one thing the
 * app knows and the landing page does not.
 *
 * It blinks on its own when `selfAnimate` is set, on a timer with some jitter so two faces on one
 * screen do not blink in lockstep, and it does not blink at all under `prefers-reduced-motion`.
 *
 * WHAT THE AVATAR WORK ADDED, AND WHAT IT DELIBERATELY DID NOT. `state`, `cells` and `grid` are
 * additive: with none of them passed this is the same component the sidebar, the boot screen and the
 * thread's empty state have always mounted, drawing the same 64 rects with the same 0.25 s fill.
 *   · `state` names the expression outright — `idle`, `busy`, `think`, `error`. `thinking` is kept
 *     as the alias it always was (`thinking` ⇒ `state: "think"`), so no caller had to change.
 *   · `busy` is the Mac client's noise: a fresh random grid at 60 % density every 100 ms, each cell
 *     lighting in 0.04 s and fading over 0.55 s so the screen leaves phosphor trails. It runs on
 *     `state` alone and not on `selfAnimate`, because busy is a fact about the agent and not an
 *     idle flourish — and because no existing caller passes `state`, nothing on screen changed.
 *   · `cells` is a custom face (8, 12 or 16 square rows of `#` and `.`). A custom face does NOT
 *     borrow the 00 blink: a cat that blinks with the logo's eyelids reads as a bug. It holds, and
 *     it still shimmers when busy.
 *
 * WHAT THE MOODS ADDED (2026-09-12). `mood` is a `{ expression, motion }` out of `avatars/mood.ts`,
 * and with one given this component plays the clip `avatars/pixel-emotions.ts` draws for it — the
 * sixteen expressions and the fourteen motions, in the same 8 × 8 idiom as everything above.
 *
 *   · IT OUTRANKS `state` AND `thinking`, and is outranked by `cells`. A mood is a thing that
 *     happened to the agent; a custom drawing is a face somebody CHOSE, and a cat that started
 *     winking with the logo's eyelids is the same bug as a cat that blinks with them.
 *   · THE TIMER IS `setTimeout` PER FRAME, not `requestAnimationFrame`. A frame is 100–900 ms; an
 *     rAF loop would wake sixty times a second to draw the same eight rows.
 *   · IT STOPS WHEN THE TAB GOES AWAY (`document.hidden`) and starts again on the way back. A face
 *     nobody can see must not hold a timer open, and eight faces on a background tab held eight.
 *   · `prefers-reduced-motion` SHOWS FRAME ZERO AND STOPS, which is why every clip's first frame is
 *     the one that reads on its own.
 */
import { computed, onMounted, onUnmounted, ref, watch } from "vue";
import type { Mood } from "../avatars/mood.js";
import { PLATE_EDGE, PLATE_FILL, PLATE_MARGIN } from "../mini/brand.js";
import { moodClip, moodFrameAt } from "../avatars/pixel-emotions.js";
import {
  BUSY_OFF_TRANSITION,
  BUSY_ON_TRANSITION,
  CALM_TRANSITION,
  FRAMES,
  IDLE_00,
  NOISE_DENSITY,
  NOISE_INTERVAL_MS,
  blankCells,
  cellChars,
  idleDelayMs,
  idleStep,
  noiseFrame,
  type FaceState,
  type GridSize,
} from "../avatars/pixel.js";

const props = withDefaults(
  defineProps<{
    size?: number;
    /** Lit-pixel colour. White by default (the face paints its own dark frame, so it reads in both themes). */
    color?: string;
    /** False → every pixel dark. */
    on?: boolean;
    /** Hold the "thinking" mouth — what the app shows while a run is in flight. An alias of `state: "think"`. */
    thinking?: boolean;
    /** Idle blink on a timer. Off by default: a face in a list should sit still. */
    selfAnimate?: boolean;
    glow?: boolean;
    offColor?: string;
    /** The expression, said outright. Overrides `thinking` when both are given. */
    state?: FaceState;
    /** A custom face: 8, 12 or 16 rows of the same length, `#` = lit. */
    cells?: string[];
    /** The grid to draw. Inferred from `cells` when they are given, 8 otherwise. */
    grid?: GridSize;
    /**
     * A palette for `cells`: one entry per character, `.` always unlit. This is how a face brought
     * from a Mac (`avatars/choice.ts`, whose rows are `..aa..bb` and whose colours are `{a,b}`) keeps
     * its own two colours instead of being flattened to one. Absent, every lit cell is `color`.
     */
    colors?: Record<string, string>;
    /**
     * The mood to play — `{ expression, motion }` (`avatars/mood.ts`). Outranks `state`/`thinking`
     * and is outranked by `cells`; absent, this component is exactly what it was before 2026-09-12.
     */
    mood?: Mood;
    /**
     * Play a ONE-SHOT mood again after a pause, instead of holding its last frame.
     *
     * OFF EVERYWHERE THE AGENT IS. A wink is one wink: the reducer takes the face back when the mood
     * decays, and a face that kept winking at a person reading an answer would be a tic. It is ON in
     * the two places that are ASKING about the mood rather than reporting it — the gallery's board,
     * where a clip that plays once on mount and then looks like the mark is not a review, and the
     * Looks picker's demo.
     */
    repeat?: boolean;
  }>(),
  {
    size: 32,
    color: "#eef1f3",
    on: true,
    thinking: false,
    selfAnimate: false,
    glow: false,
    offColor: "rgba(255,255,255,0.10)",
    state: undefined,
    cells: undefined,
    grid: undefined,
    colors: undefined,
    mood: undefined,
    repeat: false,
  },
);

/** `thinking` is the old spelling of `state: "think"`; an explicit `state` wins. */
const faceState = computed<FaceState>(() => props.state ?? (props.thinking ? "think" : "idle"));

/** A custom face only counts if it is a grid we can draw; anything else falls back to the mark. */
const custom = computed<string[] | null>(() => {
  const given = props.cells;
  if (!given || (given.length !== 8 && given.length !== 12 && given.length !== 16)) return null;
  return given;
});

const gridSize = computed<GridSize>(() => {
  const raw = props.grid ?? custom.value?.length ?? 8;
  return raw === 12 ? 12 : raw === 16 ? 16 : 8;
});

/** The resting picture: the custom grid when it matches the grid being drawn, else the mark. */
const base = computed<string[]>(() => {
  const given = custom.value;
  if (given && given.length === gridSize.value) return given;
  return gridSize.value === 8 ? IDLE_00 : blankCells(gridSize.value);
});

/** Expression frames are the mark's own. A custom face keeps its drawing instead of borrowing them. */
const expressive = computed(() => custom.value === null && gridSize.value === 8);

/**
 * The mood being played, or `null`.
 *
 * A mood only reaches the 8 × 8 MARK. A 12- or 16-cell grid is a picture at a size the thirty frames
 * were never drawn for, and a chosen drawing is a chosen drawing (the header): both keep what they
 * have, which is the same rule `expressive` already states for the blink.
 */
const playing = computed<Mood | null>(() => (props.mood && expressive.value ? props.mood : null));

function resting(): string[] {
  const mood = playing.value;
  if (mood) return moodFrameAt(mood, 0).rows;
  const state = faceState.value;
  if (expressive.value && state === "think") return FRAMES.think;
  if (expressive.value && state === "error") return FRAMES.error;
  return base.value;
}

const frame = ref<string[]>(base.value);
// `pixels` and not `grid`: `grid` is also a prop name, and a template binding that could be
// either the prop or this computed is a union the typechecker is right to complain about.
const pixels = computed(() => cellChars(frame.value, gridSize.value));
/** 12 % of the plate on each side, scaled with the grid so a 16-cell drawing wears the same tile. */
const plateMargin = computed(() => (PLATE_MARGIN * gridSize.value) / 8);

/**
 * What one cell is painted in. `.` is the unlit plate; a character with a palette entry is that
 * colour; anything else lit — `#`, and the busy shimmer is all `#` — is the one lit colour.
 */
function fillFor(ch: string): string {
  if (!props.on || ch === ".") return props.offColor;
  return props.colors?.[ch] ?? props.color;
}

/**
 * `busy` is the phosphor transition, and a mood's `thinking` is the same shimmer under a new name —
 * so it wears the same trails. Every other mood keeps this app's calm 0.25 s.
 */
const busy = computed(() => (playing.value ? playing.value.motion === "thinking" : faceState.value === "busy"));
/** Snappy up, slow down while busy — phosphor. Everything else keeps this app's calm 0.25 s. */
function cellStyle(lit: boolean): Record<string, string> {
  if (busy.value) return { transition: lit ? BUSY_ON_TRANSITION : BUSY_OFF_TRANSITION };
  return { transition: CALM_TRANSITION };
}

let timer: ReturnType<typeof setTimeout> | undefined;
function stop(): void {
  if (timer) clearTimeout(timer);
  timer = undefined;
}

/**
 * THE MOOD PLAYER — one `setTimeout` per frame, and it is the only timer a mood ever holds.
 *
 * `step` is a count of frames played, not a time, so a loop is a modulo and a one-shot is a clamp
 * (`moodFrameAt`) and this function never has to know which it is holding. A clip of one frame is
 * drawn and left alone: scheduling a timeout to redraw the same eight rows for ever is the shape
 * this component already refuses for a thinking face.
 */
const REPLAY_GAP_MS = 1_100;

function playMood(mood: Mood): void {
  const clip = moodClip(mood);
  let step = 0;
  const show = (): void => {
    // The shimmer rolls fresh dice; every other clip is the drawing in the table.
    const next = moodFrameAt(mood, step, clip.noise ? Math.random : undefined);
    frame.value = next.rows;
    step += 1;
    // A one-shot that has reached its last frame holds it — the reducer is what takes the face back,
    // unless this face is a REVIEW of the mood rather than a report of it (`repeat`), in which case
    // it goes round again after a pause long enough to read as "that was the whole clip".
    const more = clip.loop || step < clip.frames.length;
    if (more && next.ms > 0) {
      timer = setTimeout(show, next.ms);
      return;
    }
    if (!more && props.repeat) {
      timer = setTimeout(() => {
        step = 0;
        show();
      }, REPLAY_GAP_MS);
    }
  };
  show();
}

function scheduleIdle(): void {
  stop();
  timer = setTimeout(() => {
    const step = idleStep();
    frame.value = FRAMES[step.frame];
    timer = setTimeout(() => {
      frame.value = resting();
      scheduleIdle();
    }, step.holdMs);
  }, idleDelayMs());
}

function busyLoop(): void {
  frame.value = noiseFrame(NOISE_DENSITY, Math.random, gridSize.value);
  timer = setTimeout(busyLoop, NOISE_INTERVAL_MS);
}

function run(): void {
  stop();
  frame.value = resting();
  const still = typeof window !== "undefined" && window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
  // A FACE NOBODY CAN SEE HOLDS NO TIMER. `document.hidden` is checked here rather than only in the
  // listener so that a face mounted into a background tab never starts one in the first place.
  const away = typeof document !== "undefined" && document.hidden;
  if (!props.on || still || away) return;
  // The mood outranks everything below it (see the header), and it carries its own clip — including
  // the shimmer, which is `thinking` under the new vocabulary.
  const mood = playing.value;
  if (mood) {
    playMood(mood);
    return;
  }
  // Busy is the state, so it animates whether or not this face was asked to fidget.
  if (busy.value) {
    busyLoop();
    return;
  }
  // A thinking face does not blink: it is already saying something, and two animations on eight
  // pixels read as a glitch. Nor does a face that is only holding a custom drawing.
  if (props.selfAnimate && expressive.value && faceState.value === "idle") scheduleIdle();
}

/** The tab came back, or went away. One listener per face, taken down with the face. */
function onVisibility(): void {
  run();
}

onMounted(() => {
  run();
  if (typeof document !== "undefined") document.addEventListener("visibilitychange", onVisibility);
});
watch(
  () => [props.thinking, props.selfAnimate, props.on, props.state, props.grid, props.cells, props.mood, props.repeat],
  run,
  { deep: true },
);
onUnmounted(() => {
  stop();
  if (typeof document !== "undefined") document.removeEventListener("visibilitychange", onVisibility);
});
</script>

<template>
  <svg
    :width="size"
    :height="size"
    :viewBox="`${-plateMargin} ${-plateMargin} ${gridSize + plateMargin * 2} ${gridSize + plateMargin * 2}`"
    class="pixel-face shrink-0"
    role="img"
    aria-label="00 Mini"
    :style="glow ? { filter: 'var(--face-shadow)' } : undefined"
  >
    <rect
      :x="-plateMargin"
      :y="-plateMargin"
      :width="gridSize + plateMargin * 2"
      :height="gridSize + plateMargin * 2"
      :rx="(gridSize + plateMargin * 2) * 0.22"
      :fill="PLATE_FILL"
      :stroke="PLATE_EDGE"
      stroke-width="0.12"
    />
    <template v-for="(row, r) in pixels" :key="r">
      <rect
        v-for="(cell, c) in row"
        :key="c"
        :x="c + 0.06"
        :y="r + 0.06"
        width="0.88"
        height="0.88"
        rx="0.22"
        :fill="fillFor(cell)"
        :style="cellStyle(on && cell !== '.')"
      />
    </template>
  </svg>
</template>
