<script setup lang="ts">
/**
 * SCENE 1 — a prompt types `ls -l`, the listing prints, and the agent thinks before it answers.
 *
 * The claim is "a shell, a filesystem, npm — in the browser", and the thing that proves it is not a
 * picture of a terminal: it is the ORDER the four things happen in. A command is typed one character
 * at a time, the listing prints a row at a time the way a shell prints one, the face holds the think
 * expression for the length of a real pause, and only then does one line of answer arrive. A scene
 * that showed all four at once would be a screenshot.
 *
 * THE LISTING IS THIS PRODUCT'S OWN. `node_modules` and `package.json` are there because npm install
 * really does write them into the tab's storage; a made-up listing of `foo.txt` would advertise
 * nothing. The answer line is what the agent would actually say about that listing.
 *
 * The contract: `{ progress, active }`, no external state, no timer (`src/landing/reel.ts`).
 */
import { computed } from "vue";
import PixelFace from "../../../components/PixelFace.vue";
import SceneFrame from "./SceneFrame.vue";
import { beat, ease, entrance, stagger, typed } from "./beats.js";

const props = defineProps<{ progress: number; active: boolean }>();

/** What a tab that has run `npm install` on a small project actually holds. */
const ROWS = [
  { mode: "drwxr-xr-x", size: "  —", name: "node_modules", dir: true },
  { mode: "drwxr-xr-x", size: "  —", name: "src", dir: true },
  { mode: "-rw-r--r--", size: "1.2K", name: "package.json", dir: false },
  { mode: "-rw-r--r--", size: " 480", name: "server.js", dir: false },
];

const COMMAND = "ls -l";
const ANSWER = "a node project — want me to run server.js?";

const command = computed(() => typed(COMMAND, props.progress, 0.06, 0.2));
/** The cursor blinks while the command is being typed and again while the answer is being written. */
const caret = computed(() => props.progress < 0.22 || (props.progress > 0.68 && props.progress < 0.96));
const rowIn = (i: number): number => stagger(props.progress, i, 0.26, 0.055, 0.06);
/** The face thinks for the pause between the listing and the answer — half a second of a four. */
const thinking = computed(() => props.progress >= 0.52 && props.progress < 0.7);
const faceIn = computed(() => ease(props.progress, 0.46, 0.54));
const answer = computed(() => typed(ANSWER, props.progress, 0.7, 0.95));
const answerIn = computed(() => beat(props.progress, 0.7, 0.73));
</script>

<template>
  <SceneFrame word="a real shell" note="ls · cat · grep · sed · node · npm" :enter="entrance(progress)" :active="active">
    <div class="term" :style="{ opacity: 0.35 + entrance(progress) * 0.65 }">
      <div class="term-bar" aria-hidden="true"><i /><i /><i /><span>~/project</span></div>
      <p class="term-line">
        <span class="term-dollar">$</span> {{ command }}<span v-if="caret" class="term-caret" :data-on="active ? 'yes' : 'no'" />
      </p>
      <p v-for="(row, i) in ROWS" :key="row.name" class="term-row" :style="{ opacity: rowIn(i) * 0.85 }">
        <span class="term-mode">{{ row.mode }}</span>
        <span class="term-size">{{ row.size }}</span>
        <span :class="row.dir ? 'term-dir' : ''">{{ row.name }}</span>
      </p>
      <p class="term-answer" :style="{ opacity: answerIn }">
        <span class="term-face" :style="{ opacity: faceIn }">
          <PixelFace :size="22" :state="thinking ? 'think' : 'idle'" />
        </span>
        <span class="term-said">{{ answer }}</span>
      </p>
    </div>
  </SceneFrame>
</template>

<style scoped>
.term {
  width: 100%;
  max-width: 25em;
  padding: 0.7em 0.9em 0.8em;
  border: 1px solid color-mix(in srgb, currentColor 16%, transparent);
  border-radius: 0.7em;
  background: color-mix(in srgb, currentColor 4%, transparent);
  text-align: left;
  font: 400 0.8em/1.75 var(--font-mono);
}
.term-bar {
  display: flex;
  align-items: center;
  gap: 0.4em;
  margin-bottom: 0.5em;
  font-size: 0.85em;
  /* 0.4 was the last thing on this page under 4.5:1 (phase D's contrast pass): a window title is
     chrome, but it is still a word somebody reads. The three dots beside it carry the "this is a
     terminal" job; the dim only has to be quieter than the prompt, not unreadable. */
  opacity: 0.62;
}
.term-bar i {
  width: 0.55em;
  height: 0.55em;
  border-radius: 50%;
  background: currentColor;
  opacity: 0.45;
}
.term-bar span {
  margin-inline-start: 0.5em;
}
.term-line,
.term-row,
.term-answer {
  margin: 0;
  white-space: nowrap;
}
.term-dollar {
  color: var(--half-accent);
}
/* The caret blinks in CSS and is GATED ON `active`: the scene fading in behind must not be animating,
   and `prefers-reduced-motion` gets a caret that simply sits there. */
.term-caret {
  display: inline-block;
  width: 0.5em;
  height: 1.05em;
  margin-inline-start: 0.1em;
  vertical-align: text-bottom;
  background: var(--half-accent);
}
.term-caret[data-on="yes"] {
  animation: term-blink 1s steps(1, end) infinite;
}
@keyframes term-blink {
  0%,
  50% {
    opacity: 1;
  }
  50.01%,
  100% {
    opacity: 0;
  }
}
@media (prefers-reduced-motion: reduce) {
  .term-caret[data-on="yes"] {
    animation: none;
  }
}
.term-mode {
  display: inline-block;
  width: 7em;
}
.term-size {
  display: inline-block;
  width: 3.6em;
  text-align: right;
  margin-inline-end: 1em;
}
.term-dir {
  color: var(--half-accent);
}
.term-answer {
  display: flex;
  align-items: center;
  gap: 0.5em;
  margin-top: 0.6em;
  padding-top: 0.6em;
  border-top: 1px solid color-mix(in srgb, currentColor 12%, transparent);
  white-space: normal;
}
.term-face {
  flex: none;
  display: inline-flex;
}
.term-face :deep(.pixel-face) {
  width: 1.9em;
  height: 1.9em;
}
.term-said {
  min-height: 1.75em;
}
</style>
