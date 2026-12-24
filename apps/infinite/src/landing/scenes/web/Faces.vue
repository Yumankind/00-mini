<script setup lang="ts">
/**
 * SCENE 5 — FACES. Six of them, cycling moods, and every one of them is THE REAL RENDERER.
 *
 * NO TILES, NO FRAMES, NO BORDERS. The faces sit on the half's own ground, which is what makes the
 * claim legible: *this* is what your agent looks like, not a swatch of it in a box. The pixel face
 * keeps its plate, because the plate IS the mark (`PixelFace.vue`, `mini/brand.ts`) — the 00 face is
 * lit cells on a dark screen and a plateless one is a different logo. The bloubs' eyes are holes and
 * they are backed with `--half-ground`, so what a reader sees through them is the page itself.
 *
 * ── WHY THE ENGINE IS LOADED LATE, AND WHY THAT IS NOT A LOADING SPINNER ──────────────────────
 *
 * `BloubAvatar` stands on the vendored bloub engine (~18 KB gz), and the landing has a 60 KB gz
 * budget for the whole chunk. A static import would put the
 * engine's fate in rollup's hands; `defineAsyncComponent` states the boundary outright, so this
 * scene's own cost stays a few hundred bytes whatever else moves around it. The engine itself is not
 * a new download — it is already in the app's entry chunk, which `/` loads anyway — so the import
 * resolves against a chunk the browser has, and "late" is one microtask rather than a request.
 *
 * WHILE IT RESOLVES THE FIVE SLOTS ARE EMPTY, and deliberately: a spinner in a face's place is a
 * loading state advertised on a page whose subject is a face, and a placeholder silhouette is a
 * second drawing of the thing this round exists to stop drawing. The slots keep their size, so
 * nothing moves when the faces arrive, and the scene is four seconds into a twenty-eight second
 * loop — by the reader's second time past, it has always been there.
 *
 * ── THE CONTRACT ─────────────────────────────────────────────────────────────────────────────
 *
 * `{ progress, active }`, no external state, no timer — as every scene. The moods are a pure
 * function of `progress` (`faceMoodAt`). The MOTION inside a face is the renderer's own clock, which
 * is the whole point of mounting the real one: `PixelFace` plays its clip on a `setTimeout` and the
 * bloubs breathe on the shared rAF ticker, both of which stop by themselves under
 * `prefers-reduced-motion` and when the tab goes away.
 */
import { computed, defineAsyncComponent } from "vue";
import PixelFace from "../../../components/PixelFace.vue";
import { FACE_COLORS, FACE_COUNT, FACE_PX, FACE_SHAPES, faceMoodAt } from "./faces-moods.js";

const props = defineProps<{ progress: number; active: boolean }>();

/** The engine, on demand. See the header — the boundary is the budget, not the download. */
const BloubFace = defineAsyncComponent(() => import("../../../avatars/bloub/BloubAvatar.vue"));

/**
 * REDUCED MOTION IS THE LAST BEAT, HELD — read once, the same way `LandingPage.vue` reads it.
 *
 * The two drivers stop this scene at a still (the hero stops the reel, the bands hold one late
 * frame), and the renderers freeze themselves; what neither can do is choose WHICH mood is being
 * held, because a mood is a prop and not an animation. At `progress: 1` each face is on the mood its
 * own beat ends on, which is the frame where the row has visibly happened — the same choice the
 * bands make with their `STILL`, for the same reason.
 */
const stillMoods =
  typeof window !== "undefined" && (window.matchMedia?.("(prefers-reduced-motion: reduce)").matches ?? false);

const moods = computed(() => {
  const turn = stillMoods ? 1 : props.progress;
  return Array.from({ length: FACE_COUNT }, (_, i) => faceMoodAt(i, turn));
});
</script>

<template>
  <div class="reel-stage-inner reel-wide" :data-active="active ? 'yes' : 'no'">
    <div class="reel-faces">
      <!-- The mark, on its own plate. `selfAnimate` is off: the mood is what this face is saying,
           and an idle blink underneath a clip is two animations on eight pixels. -->
      <span class="reel-faces-cell">
        <PixelFace class="reel-face-art" aria-hidden="true" :size="FACE_PX" :mood="moods[0]" />
      </span>

      <!-- …and five creatures. `gaze: false` for `VisitorFace`'s reason: five pairs of eyes tracking
           the cursor across a landing page is a haunted house, and none of these is the agent. Every
           mood here has `motion: "idle"`, so the rest expression is the whole of it. -->
      <span v-for="(shape, n) in FACE_SHAPES" :key="shape" class="reel-faces-cell">
        <BloubFace
          class="reel-face-art"
          aria-hidden="true"
          :size="FACE_PX"
          :shape="shape"
          :color="FACE_COLORS[n]"
          :expression="moods[n + 1]!.expression"
          :gaze="false"
          paper="var(--half-ground)"
          eye="var(--half-ground)"
          :label="shape"
        />
      </span>
    </div>
  </div>
</template>
