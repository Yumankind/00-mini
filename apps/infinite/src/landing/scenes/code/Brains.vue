<script setup lang="ts">
/**
 * SCENE 6 — the model downloads once, and then the tab is the machine.
 *
 * Three beats, and they are three separate promises, so they arrive one at a time and all three are
 * still on screen at the end: a model that downloads to THIS device, keys of your own as the other
 * road, and — the consequence of the first — offline.
 *
 * THE NUMBERS ARE THE SHIPPED ONES. `Qwen3.5 0.8B` at 0.67 GB is the default local brain this build
 * actually offers (`src/runtime/bootstrap.ts`, and `lib/litert-catalog.ts` says why the two Gemma 3
 * rows beside it are hidden). A round "2 GB" invented for the picture would be the first thing a
 * person compared against the real download and the last time they believed the page.
 *
 * The contract: `{ progress, active }`, no external state, no timer (`src/landing/reel.ts`).
 */
import { computed } from "vue";
import SceneFrame from "./SceneFrame.vue";
import { beat, ease, entrance, stagger } from "./beats.js";

const props = defineProps<{ progress: number; active: boolean }>();

/** The default local brain of this build, named and weighed honestly. */
const MODEL = "Qwen3.5 0.8B";
const WEIGHT = "0.67 GB";
const KEYS = ["OpenAI", "Anthropic", "your router"];

/** The bar is the first 42 % of the turn; everything after it is the consequence. */
const fill = computed(() => beat(props.progress, 0.04, 0.42));
const percent = computed(() => Math.round(fill.value * 100));
const done = computed(() => props.progress >= 0.42);
const settle = computed(() => ease(props.progress, 0.42, 0.5));
const keysIn = computed(() => ease(props.progress, 0.56, 0.68));
const keyIn = (i: number): number => stagger(props.progress, i, 0.6, 0.05, 0.06);
const offline = computed(() => ease(props.progress, 0.78, 0.88));
</script>

<template>
  <SceneFrame word="your own brain" note="downloads once · runs here · costs nothing" :enter="entrance(progress)" :active="active">
    <div class="brains">
      <div class="bar" role="presentation">
        <span class="bar-fill" :style="{ width: `${fill * 100}%` }" />
      </div>

      <p class="state">
        <span v-if="!done" class="state-load">{{ MODEL }} · {{ WEIGHT }} · {{ percent }}%</span>
        <span v-else class="state-done" :style="{ opacity: settle }">
          <i class="state-dot" />Local AI · on this device
        </span>
      </p>

      <div class="keys" :style="{ opacity: keysIn }">
        <span class="keys-or">or</span>
        <span v-for="(key, i) in KEYS" :key="key" class="key" :style="{ opacity: keyIn(i), transform: `translateY(${(1 - keyIn(i)) * 5}px)` }">
          {{ key }}
        </span>
      </div>

      <span class="offline" :style="{ opacity: offline, transform: `scale(${0.88 + offline * 0.12})` }">offline</span>
    </div>
  </SceneFrame>
</template>

<style scoped>
.brains {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 0.6em;
  width: 100%;
  max-width: 20em;
}
.bar {
  width: 100%;
  height: 0.45em;
  border-radius: 0.25em;
  background: color-mix(in srgb, currentColor 14%, transparent);
  overflow: hidden;
}
.bar-fill {
  display: block;
  height: 100%;
  border-radius: inherit;
  background: var(--half-accent);
}
.state {
  margin: 0;
  min-height: 1.5em;
  font: 400 0.75em/1.5 var(--font-mono);
}
.state-load {
  opacity: 0.6;
  font-variant-numeric: tabular-nums;
}
.state-done {
  display: inline-flex;
  align-items: center;
  gap: 0.45em;
}
.state-dot {
  width: 0.45em;
  height: 0.45em;
  border-radius: 50%;
  background: var(--half-accent);
}
.keys {
  display: flex;
  align-items: center;
  gap: 0.4em;
  flex-wrap: wrap;
  justify-content: center;
  font: 400 0.66em/1.6 var(--font-mono);
}
.keys-or {
  opacity: 0.45;
}
.key {
  border: 1px solid color-mix(in srgb, currentColor 20%, transparent);
  border-radius: 999px;
  padding: 0.15em 0.65em;
  opacity: 0.8;
}
.offline {
  border: 1px solid var(--half-accent);
  border-radius: 999px;
  padding: 0.2em 0.9em;
  color: var(--half-accent);
  font: 600 0.68em/1.6 var(--font-sans);
  letter-spacing: 0.02em;
  transform-origin: center;
}
</style>
