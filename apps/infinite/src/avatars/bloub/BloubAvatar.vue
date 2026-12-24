<script setup lang="ts">
/**
 * THE BLOUB FACE, WEARING 00'S CLOTHES — our renderer for the vendored engine.
 *
 * `engine/` is Jérémy Perret's, byte for byte (MIT, see `LICENSE-bloub` and the header in
 * `engine/index.ts`). This file is the client: it holds a rectangle, a clock and a pointer, asks
 * `engine.sample(t)` for one frame, and draws it. The SVG below is upstream's `BloubBot.vue`
 * structure on purpose — the same mask, the same back-then-front arc order, the same opaque backing
 * path — because anything else would be a different picture, and the point of the port is that it is
 * the same picture.
 *
 * WHAT IS OURS, AND WHY
 *
 * - THE CLOCK IS SHARED (`ticker.ts`). Upstream draws one bot and gives it its own rAF loop; the
 *   gallery draws sixty-four, and sixty-four loops drift out of phase with each other.
 * - THE POINTER IS SHARED (`../pointer.ts`), for the reason that module already exists: one
 *   rAF-throttled listener for the page, not one per face, and one layout read per avatar per
 *   scroll rather than one per frame.
 * - THE FOUR STATES ARE MAPPED (`bloub.ts`, `BLOUB_STATE_MAP`). This app has `idle | busy | think |
 *   error`; the engine has fourteen measured animations and sixteen rest expressions. The table says
 *   which is which and why.
 * - REDUCED MOTION IS A FROZEN CLOCK, not a pile of `if`s. The engine is a pure function of time, so
 *   "no animation" is simply never advancing `t` — the drift, the breath and the blink schedule all
 *   stop by construction. The gaze still works, because following the pointer is the content of this
 *   family and not its decoration (DESIGN.md, "Motion"): the look is set with a one-frame morph and
 *   sampled at the same frozen instant, so it lands fully applied with nothing in between.
 *
 * THE EYES ARE HOLES, NOT WHITE SHAPES. That is upstream's design and it is what makes them clip
 * themselves against the silhouette when they slide towards the edge, with no cropping code. A hole
 * shows what is behind it, so the body is backed by an opaque path — without it the back half of the
 * orbit rings reappears inside the eyes.
 *
 * THAT BACKING IS THE EYE COLOUR, NOT THE SURFACE (2026-09-11). The backing path is exactly the body
 * path, and the body covers exactly the body path MINUS the holes, so the only thing anybody ever
 * sees of the backing is the eyes. Painting it in the surface's colour therefore did two jobs with
 * one value, and the second one was wrong: a dark face on a dark surface had invisible eyes. It is
 * `eyeColorFor(body)` now — black on a light body, white on a dark one (`avatars/choice.ts`) — and
 * it still hides the rings, because what hides them is that it is OPAQUE, not what colour it is.
 * `paper` stayed for its other job: the depth mist the burst's particles recede into, which really
 * is the page behind the face.
 *
 * AND THERE IS A RING. A body the colour of the surface it sits on is a hole in the page rather than
 * a face, and the palette has eighteen colours in it precisely so that some of them will be. One
 * hairline of the reader's own ink at 18 % is enough to keep the silhouette without becoming an
 * outline, and it costs nothing on either theme because it is `currentColor`.
 */
import { computed, onBeforeUnmount, onMounted, ref, shallowRef, triggerRef, watch } from "vue";
import {
  BotEngine,
  DEMI_VIEWBOX,
  EXPRESSION_BY_ID,
  NOTIF_BLUE,
  RAYON,
  SHAPE_BY_ID,
  STATE_BY_ID,
  TURN_TIME,
  clamp,
  easings,
  mixHex,
  type BotFrame
} from "./engine/index.js";
import { asBloubState, bloubPoseFor, pointerLook, resolveBloubShape, resolveBloubColor } from "./bloub.js";
import { clockNow, subscribeToClock } from "./ticker.js";
import { eyeColorFor } from "../choice.js";
import { usePointer } from "../pointer.js";
import type { FaceState } from "../pixel.js";

const props = withDefaults(
  defineProps<{
    size?: number;
    /** One of the eight, in English (`circle`, `pebble`, …) or upstream's own id (`cercle`, `galet`). */
    shape?: string;
    /** A hex, or one of upstream's twelve colour ids. This app's accents arrive as hex. */
    color?: string;
    /** The REST expression: one of the sixteen. Worn by `idle` only — `think` and `error` carry theirs. */
    expression?: string;
    state?: FaceState;
    /**
     * One of the engine's fifteen state ids, INSTEAD of the four-state mapping above. Only the
     * gallery uses it — the state board has to be able to ask for `comet` — and the chosen rest
     * expression still applies to the states that wear one. Unknown ids fall back to the mapping.
     */
    engineState?: string;
    /** The eyes follow the shared pointer. Off, the pose's own gaze commands, drift and all. */
    gaze?: boolean;
    /**
     * Draw exactly one frame, this many seconds into the state, and never start a loop. The engine is
     * a pure function of time, so this is a still and not a paused animation — it is how the
     * fourteen-state board is drawn without fourteen rAF loops.
     */
    frozenAt?: number;
    /**
     * The page BEHIND the face: what the burst's receding particles mix towards. Defaults to the
     * token the gallery's tiles are painted in, so it survives a theme switch with no JavaScript.
     * It is no longer what shows through the eyes — see `eye`, and the module header.
     */
    paper?: string;
    /**
     * What shows THROUGH the eyes. Left alone it is derived from the body (`eyeColorFor`), which is
     * what every surface wants; a caller passes one only to draw a face against something it already
     * knows better than this component does.
     */
    eye?: string;
    label?: string;
  }>(),
  {
    size: 48,
    shape: "circle",
    color: "#4ade9b",
    expression: "neutre",
    state: "idle",
    engineState: undefined,
    gaze: true,
    frozenAt: undefined,
    paper: "var(--color-panel)",
    eye: undefined,
    label: "avatar"
  }
);

/**
 * The instant a still — and a reduced-motion face — is sampled at.
 *
 * Not zero: at zero a state that morphs in (orbit's rings take 0.6 s) is caught mid-entrance. One
 * second is past every morph in the catalogue and still short of the first scheduled blink at 1.4 s,
 * so the eyes are open.
 */
const STILL_T = 1;
/** A morph that resolves within a single frame: how a look is applied when the clock is not moving. */
const STILL_MORPH = 1 / 60;

const svg = ref<SVGSVGElement | null>(null);
const { point, epoch } = usePointer();
const uid = Math.random().toString(36).slice(2, 8);
const maskId = `bloub-mask-${uid}`;

const R = RAYON;
const VB = DEMI_VIEWBOX;

// ── What the props mean to the engine ─────────────────────────────────────────────────────────────
const pose = computed(() => {
  const mapped = bloubPoseFor(props.state, props.expression);
  const forced = asBloubState(props.engineState);
  return forced ? { ...mapped, state: forced } : mapped;
});
const shapeRadii = computed(() => SHAPE_BY_ID.get(resolveBloubShape(props.shape))?.radii ?? null);
const ink = computed(() => resolveBloubColor(props.color));
/** Black on a light body, white on a dark one — the one rule both implementations read (choice.ts). */
const eyeInk = computed(() => props.eye ?? eyeColorFor(ink.value));
/**
 * One device pixel of ring, whatever the face is drawn at: the viewBox is `2 × DEMI_VIEWBOX` wide
 * and the element is `size` wide, so a stroke of that ratio is a hairline at 24 px and at 96 px.
 */
const ringWidth = computed(() => (VB * 2) / Math.max(1, props.size));
const expression = computed(() => EXPRESSION_BY_ID.get(pose.value.expression) ?? null);
/** The depth mist mixes towards the page; a CSS variable cannot be mixed, so it falls back to opacity. */
const paperHex = computed(() => (/^#[0-9a-fA-F]{6}$/.test(props.paper) ? props.paper : null));

const engine = new BotEngine(R, pose.value.state, shapeRadii.value, expression.value);
const frame = shallowRef<BotFrame>(engine.sample(props.frozenAt ?? STILL_T));

// ── Motion preference ─────────────────────────────────────────────────────────────────────────────
const still = ref(false);
let motionQuery: MediaQueryList | null = null;
function readMotion(): void {
  still.value = motionQuery?.matches ?? false;
}

/** A still frame, or a reduced-motion one: same code, different instant. */
const frozen = computed(() => props.frozenAt ?? (still.value ? STILL_T : null));

// ── Where this avatar is on screen ────────────────────────────────────────────────────────────────
const box = ref<{ left: number; top: number; width: number; height: number } | null>(null);
function measure(): void {
  const el = svg.value;
  if (!el?.getBoundingClientRect) return;
  const r = el.getBoundingClientRect();
  // A zero-sized box (a hidden pane) would normalise to 0 / 0 below, and the engine KEEPS the last
  // target it was given: one NaN set once and the bot never rests again. Upstream hit this for real.
  if (!r.width || !r.height) return;
  box.value = { left: r.left, top: r.top, width: r.width, height: r.height };
}
watch(epoch, measure);

// ── The gaze ──────────────────────────────────────────────────────────────────────────────────────
/** true = a target is on the engine, so there is something to release. */
let aiming = false;
/** The clock date the turn started at. */
let turnSince = 0;

function release(now: number): void {
  if (!aiming) return;
  engine.setLook(null, now, TURN_TIME);
  aiming = false;
}

/**
 * Aim at the shared pointer. The DOM half only — where the ball is and where the cursor is; the rule
 * itself is upstream's `lookTarget`, re-centred by `pointerLook` for a face that has no side panel to
 * look at.
 *
 * Normalised on the HALF-WINDOW and not on the avatar's own size: the gaze should saturate when the
 * cursor reaches the edge of the screen, whatever room the ball takes up. That is what makes a row
 * of them all point at the same place.
 */
function aim(now: number): void {
  // Only the states that wear a REST FACE are steerable. Everywhere else the gaze pose IS the
  // measured animation — the orbit already whips the eyes around the sphere — and overlaying a
  // target on it would smear both.
  if (!props.gaze || !STATE_BY_ID.get(pose.value.state)?.baseFace) {
    release(now);
    return;
  }
  const b = box.value;
  if (!b) return;
  if (!aiming) turnSince = now;
  const p = point.value;
  const halfWidth = Math.max(1, (typeof window === "undefined" ? 1024 : window.innerWidth) / 2);
  const halfHeight = Math.max(1, (typeof window === "undefined" ? 768 : window.innerHeight) / 2);
  engine.setLook(
    pointerLook({
      nx: p ? clamp((p.x - (b.left + b.width / 2)) / halfWidth, -1, 1) : 0,
      ny: p ? clamp((p.y - (b.top + b.height / 2)) / halfHeight, -1, 1) : 0,
      // A still face has no entrance to play: the turn is already over.
      tour: still.value ? 1 : easings.easeOutQuint(clamp((now - turnSince) / TURN_TIME)),
      pointer: p !== null
    }),
    now,
    still.value ? STILL_MORPH : undefined
  );
  aiming = true;
}

// ── The two ways of drawing ───────────────────────────────────────────────────────────────────────
/**
 * One frame, with no loop: a still, or a reduced-motion face after something moved. The look is
 * dated one frame EARLIER than the instant sampled, so it arrives fully applied rather than a
 * sixtieth of the way there.
 */
function redraw(): void {
  const at = frozen.value;
  if (at === null) return;
  if (still.value) aim(at - STILL_MORPH);
  frame.value = engine.sample(at);
  triggerRef(frame);
}

let leave: (() => void) | null = null;
function join(): void {
  leave?.();
  leave = null;
  if (frozen.value !== null) {
    redraw();
    return;
  }
  leave = subscribeToClock((t) => {
    aim(t);
    frame.value = engine.sample(t);
    triggerRef(frame);
  });
}

onMounted(() => {
  if (typeof window !== "undefined" && window.matchMedia) {
    motionQuery = window.matchMedia("(prefers-reduced-motion: reduce)");
    readMotion();
    motionQuery.addEventListener?.("change", readMotion);
  }
  measure();
  join();
});

onBeforeUnmount(() => {
  leave?.();
  leave = null;
  motionQuery?.removeEventListener?.("change", readMotion);
  motionQuery = null;
});

// A still face redraws when the pointer moves; a live one is already redrawing sixty times a second.
watch(point, () => {
  if (frozen.value !== null && still.value) redraw();
});
watch(frozen, join);

/**
 * A state change RESETS rather than transitions when the clock is not running: `setState` blends
 * from the pose being left, and a blend needs time to pass. On a still there is none, so the frame
 * would be the OLD state's pose at a fresh state's id.
 */
watch(
  () => pose.value.state,
  (id) => {
    if (engine.state === id) return;
    const at = frozen.value;
    if (at === null) {
      engine.setState(id, clockNow());
      return;
    }
    engine.reset(id, at);
    aiming = false;
    redraw();
  }
);

watch(expression, (expr) => {
  engine.setExpression(expr, frozen.value === null ? clockNow() : (frozen.value ?? 0) - STILL_MORPH);
  redraw();
});

watch(shapeRadii, (radii) => {
  // The clock is passed so the body MORPHS to the new shape instead of snapping to it.
  engine.setShape(radii, frozen.value === null ? clockNow() : (frozen.value ?? 0) - STILL_MORPH);
  redraw();
});

watch(() => props.frozenAt, redraw);

/**
 * A dot is a plain disc, except when the state gives it a shape (the leaning "!" drop): the path is
 * then in ball-radius units and centred on the origin, so it is placed with translate/rotate/scale.
 *
 * `depth` is the burst's particles receding into the page. Upstream mixes the body colour towards
 * the paper colour, which needs a hex; when `paper` is a CSS variable — the default here, so that a
 * theme switch needs no JavaScript — the same recession is carried by opacity instead.
 */
function dotAttrs(dot: BotFrame["dots"][number]) {
  const hex = paperHex.value;
  const fill = dot.color ?? (dot.depth === undefined || !hex ? ink.value : mixHex(hex, ink.value, dot.depth));
  const fade = dot.color === undefined && dot.depth !== undefined && !hex ? 0.25 + 0.75 * dot.depth : 1;
  const common = { fill, opacity: dot.opacity * fade };
  return dot.d
    ? { ...common, d: dot.d, transform: `translate(${dot.x} ${dot.y}) rotate(${dot.rot ?? 0}) scale(${R})` }
    : { ...common, cx: dot.x, cy: dot.y, r: dot.r };
}
</script>

<template>
  <svg
    ref="svg"
    class="av-bloub"
    :width="size"
    :height="size"
    :viewBox="`${-VB} ${-VB} ${VB * 2} ${VB * 2}`"
    role="img"
    :aria-label="label"
  >
    <defs>
      <!-- The eyes are real holes punched in the body (as on x.ai), not white shapes laid on top, so
           they are clipped by the silhouette on their own when they slide towards the edge. -->
      <mask :id="maskId" maskUnits="userSpaceOnUse" :x="-VB" :y="-VB" :width="VB * 2" :height="VB * 2">
        <path :d="frame.bodyPath" fill="#fff" />
        <path v-for="(eye, i) in frame.eyes" :key="i" :d="eye.d" :transform="eye.matrix" :opacity="eye.alpha" fill="#000" />
        <circle v-if="frame.notch" :cx="frame.notch.x" :cy="frame.notch.y" :r="frame.notch.r" fill="#000" />
      </mask>

      <linearGradient
        v-for="arc in frame.arcs"
        :id="`${uid}-${arc.id}`"
        :key="arc.id"
        gradientUnits="userSpaceOnUse"
        :x1="arc.grad.x1"
        :y1="arc.grad.y1"
        :x2="arc.grad.x2"
        :y2="arc.grad.y2"
      >
        <stop v-for="(c, i) in arc.grad.stops" :key="i" :offset="i / (arc.grad.stops.length - 1)" :stop-color="c" />
      </linearGradient>
    </defs>

    <!-- The back half of the orbits: drawn before the body, so the body occludes it. -->
    <g fill="none" stroke-linecap="round">
      <path
        v-for="arc in frame.arcs"
        :key="`b${arc.id}`"
        :d="arc.back"
        :stroke="`url(#${uid}-${arc.id})`"
        :stroke-width="arc.width"
        :opacity="arc.opacity"
      />
    </g>

    <!-- The burst's particles, when they pass behind the core. -->
    <g v-if="frame.dotsBehind">
      <component :is="dot.d ? 'path' : 'circle'" v-for="(dot, i) in frame.dots" :key="`pb${i}`" v-bind="dotAttrs(dot)" />
    </g>

    <g :opacity="frame.bodyAlpha">
      <!-- The opaque backing. A hole shows whatever is drawn behind it, and the back half of the
           rings IS drawn behind, so this has to be opaque; the only part of it anybody ever sees is
           the eyes, so its COLOUR is the eyes' (module header, and `eyeColorFor`). -->
      <path :d="frame.bodyPath" :fill="eyeInk" />
      <g :mask="`url(#${maskId})`">
        <rect :x="-VB" :y="-VB" :width="VB * 2" :height="VB * 2" :fill="ink" />
      </g>
      <!-- A hairline of the reader's own ink, so a body the colour of its surface is still a face. -->
      <path
        :d="frame.bodyPath"
        fill="none"
        stroke="color-mix(in srgb, currentColor 18%, transparent)"
        :stroke-width="ringWidth"
      />
    </g>

    <g v-if="!frame.dotsBehind">
      <component :is="dot.d ? 'path' : 'circle'" v-for="(dot, i) in frame.dots" :key="`pf${i}`" v-bind="dotAttrs(dot)" />
    </g>

    <circle v-if="frame.notif" :cx="frame.notif.x" :cy="frame.notif.y" :r="frame.notif.r" :fill="NOTIF_BLUE" />

    <!-- The front half of the orbits. -->
    <g fill="none" stroke-linecap="round">
      <path
        v-for="arc in frame.arcs"
        :key="`f${arc.id}`"
        :d="arc.front"
        :stroke="`url(#${uid}-${arc.id})`"
        :stroke-width="arc.width"
        :opacity="arc.opacity"
      />
    </g>
  </svg>
</template>
