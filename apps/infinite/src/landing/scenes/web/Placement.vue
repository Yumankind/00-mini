<script setup lang="ts">
/**
 * SCENE 6 — PLACEMENT. The launcher moves corner to corner, changes size, becomes a drawer, goes dark.
 *
 * These are the REAL choices, by their real names: `MiniPosition`, `MiniSize`, `MiniPanelStyle` and
 * `MiniTheme` in `embed/src/site-config.ts`. The scene walks four of the five positions and then does
 * the two things a corner cannot show — the full-height drawer against the launcher's own edge, and
 * the dark theme — because *"put it where you like"* is a claim about a settings block and not about a
 * corner.
 *
 * The label under the pill names the setting as the wizard names it, so somebody who then opens
 * **Customise** on `/demo` finds the same six words.
 *
 * The contract: `{ progress, active }`, no external state, no timer.
 */
import { computed } from "vue";
import ShopFrame from "./ShopFrame.vue";
import { at, ease } from "./timing.js";

const props = defineProps<{ progress: number; active: boolean }>();

/** Six beats of the four seconds. Each one is a setting a person can choose. */
const BEATS: { label: string; x: number; y: number; w: number; drawer?: boolean; dark?: boolean }[] = [
  { label: "bottom-right", x: 68, y: 76, w: 30 },
  { label: "bottom-left", x: 2, y: 76, w: 30 },
  { label: "bottom-center · large", x: 32, y: 76, w: 36 },
  { label: "right-edge · small", x: 78, y: 44, w: 20 },
  { label: "drawer", x: 62, y: 6, w: 38, drawer: true },
  { label: "dark", x: 68, y: 76, w: 30, dark: true },
];

const index = computed(() => Math.min(BEATS.length - 1, Math.floor(at(props.progress, 0, 1) * BEATS.length)));
const beat = computed(() => BEATS[index.value]!);
/** How far into this beat: the pill glides over the first third and then sits still to be read. */
const into = computed(() => ease(Math.min(1, ((at(props.progress, 0, 1) * BEATS.length) % 1) / 0.34)));
const pill = computed(() => ({
  left: `${beat.value.x}%`,
  top: `${beat.value.y}%`,
  width: `${beat.value.w}%`,
  height: beat.value.drawer ? "88%" : "16%",
  opacity: 0.55 + 0.45 * into.value,
}));
</script>

<template>
  <div class="reel-stage-inner reel-wide" :data-active="active ? 'yes' : 'no'">
    <!-- Studio Vela's own page (`ShopFrame.vue`), and on the "dark" beat its own dark palette. -->
    <ShopFrame class="reel-place" :dark="beat.dark">
      <span class="reel-place-pill" :class="{ 'is-drawer': beat.drawer }" :style="pill" />
    </ShopFrame>
    <p class="reel-mono reel-place-label">{{ beat.label }}</p>
  </div>
</template>
