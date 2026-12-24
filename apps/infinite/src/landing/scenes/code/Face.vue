<script setup lang="ts">
/**
 * SCENE 7 — the face, on its plate, through four moods.
 *
 * This is the REAL face: `components/PixelFace.vue`, the same component the sidebar, the boot screen
 * and the widget mount, drawing the same 8 × 8 grid on the same near-black plate (`mini/brand.ts`).
 * A drawing of the mark would have been easier and it would have been the one place on the page where
 * the brand was traced rather than used.
 *
 * THE FOUR MOODS ARE THE PRODUCT'S OWN WORDS. `avatars/mood.ts` carries one vocabulary for every face
 * in 00 Mini — sixteen expressions and fourteen motions, ids verbatim from the vendored engine, which
 * is why they are French. The scene shows the id AND an English gloss, because the id is what the
 * product says and the gloss is what a reader of this page needs; inventing an English-only name here
 * would be a second vocabulary, which is the thing `mood.ts` exists to prevent.
 *
 * The mood is chosen from `progress` — the scene has no clock. The CLIP inside the face is the face's
 * own business (a wink is a wink at its own speed), and that is the one timer this scene does not own
 * and does not try to.
 *
 * The contract: `{ progress, active }`, no external state, no timer (`src/landing/reel.ts`).
 */
import { computed } from "vue";
import PixelFace from "../../../components/PixelFace.vue";
import SceneFrame from "./SceneFrame.vue";
import type { Mood } from "../../../avatars/mood.js";
import { ease, entrance, stepAt } from "./beats.js";

const props = defineProps<{ progress: number; active: boolean }>();

/**
 * Four of the sixteen, in an order that is a small arc rather than a list: curious, then a wink at
 * the reader, then sad, then happy — so the scene ends on the face a loop wants to come back to.
 *
 * `wink` is a MOTION worn by the resting expression, the rule `mood.ts` fixes: an expression is worn
 * only while the motion is `idle`, and a face mid-wink is doing a thing rather than wearing a mood.
 */
const MOODS: { mood: Mood; id: string; gloss: string }[] = [
  { mood: { expression: "curieux", motion: "idle" }, id: "curieux", gloss: "curious" },
  { mood: { expression: "neutre", motion: "wink" }, id: "wink", gloss: "a wink" },
  { mood: { expression: "triste", motion: "idle" }, id: "triste", gloss: "sad" },
  { mood: { expression: "heureux", motion: "idle" }, id: "heureux", gloss: "happy" },
];

const step = computed(() => stepAt(props.progress, MOODS.length, 0.06, 1));
const current = computed(() => MOODS[step.value]!);
const rise = computed(() => ease(props.progress, 0, 0.1));
</script>

<template>
  <SceneFrame word="it reacts" note="sixteen expressions · fourteen motions" :enter="entrance(progress)" :active="active">
    <div class="face" :style="{ opacity: 0.35 + rise * 0.65 }">
      <!-- `repeat`, because this scene is ASKING about the mood rather than reporting one: a wink
           that played once on mount and then looked like the mark is not a demonstration. -->
      <PixelFace :size="96" :mood="current.mood" repeat class="face-mark" />

      <p class="face-name">
        <span class="face-id">{{ current.id }}</span>
        <span class="face-gloss">{{ current.gloss }}</span>
      </p>

      <div class="pips" aria-hidden="true">
        <i v-for="(entry, i) in MOODS" :key="entry.id" :data-on="i === step ? 'yes' : 'no'" />
      </div>
    </div>
  </SceneFrame>
</template>

<style scoped>
.face {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 0.7em;
}
.face :deep(.pixel-face) {
  width: 6.4em;
  height: 6.4em;
}
.face-name {
  display: flex;
  align-items: baseline;
  gap: 0.5em;
  margin: 0;
  font: 400 0.78em/1.5 var(--font-mono);
}
.face-id {
  color: var(--half-accent);
}
.face-gloss {
  opacity: 0.5;
}
.pips {
  display: flex;
  gap: 0.35em;
}
.pips i {
  width: 0.3em;
  height: 0.3em;
  border-radius: 50%;
  background: currentColor;
  opacity: 0.22;
  transition: opacity 0.16s ease-out;
}
.pips i[data-on="yes"] {
  background: var(--half-accent);
  opacity: 1;
}
@media (prefers-reduced-motion: reduce) {
  .pips i {
    transition: none;
  }
}
</style>
