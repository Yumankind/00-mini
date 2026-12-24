<script setup lang="ts">
/**
 * SCENE 3 — the graph draws itself, a branch leaves and comes back, and the push goes through the
 * companion.
 *
 * THE LAST BEAT IS THE HONEST ONE. Git in a tab is real — clone, commit, log, diff, all of it on the
 * browser's own filesystem — and the one thing a tab cannot do is open a TCP connection to a git
 * host. So the push does not float off the right-hand edge into an implied cloud: it goes to a chip
 * that says *companion · your Mac*, because that is the thing that actually carries the credentials
 * (`/features`, "Push and pull", carries the same footnote in words).
 *
 * WHY THE LINES DRAW WITH `stroke-dashoffset` AND NOT WITH A KEYFRAME. Same rule as everywhere else
 * in the reel: the scene has no clock. `pathLength="1"` normalises every path to a unit length, so
 * `stroke-dashoffset: 1 - beat` is the fraction drawn, whatever the path's real geometry — and it is
 * correct at `progress: 1` for a tour slide that never animates at all.
 *
 * The contract: `{ progress, active }`, no external state, no timer (`src/landing/reel.ts`).
 */
import { computed } from "vue";
import SceneFrame from "./SceneFrame.vue";
import { beat, ease, entrance } from "./beats.js";

const props = defineProps<{ progress: number; active: boolean }>();

/** The five commits, in the order they are made: three on the trunk, two on the branch. */
const COMMITS = [
  { x: 20, y: 40, at: 0.1 },
  { x: 56, y: 40, at: 0.2 },
  { x: 92, y: 14, at: 0.36 },
  { x: 128, y: 14, at: 0.46 },
  { x: 164, y: 40, at: 0.62 },
];

const spine = computed(() => ease(props.progress, 0.06, 0.3));
const fork = computed(() => ease(props.progress, 0.26, 0.46));
const merge = computed(() => ease(props.progress, 0.5, 0.66));
const dotIn = (i: number): number => ease(props.progress, COMMITS[i]!.at, COMMITS[i]!.at + 0.05);
const mainLabel = computed(() => beat(props.progress, 0.12, 0.18));
const branchLabel = computed(() => beat(props.progress, 0.34, 0.4));
/** The push is the fourth beat: the arrow travels, and only then does the companion light. */
const push = computed(() => ease(props.progress, 0.72, 0.88));
const landed = computed(() => ease(props.progress, 0.86, 0.92));
</script>

<template>
  <SceneFrame word="real Git" note="clone · commit · log · diff · push" :enter="entrance(progress)" :active="active">
    <div class="git">
      <svg class="graph" viewBox="0 0 184 56" role="presentation" aria-hidden="true" preserveAspectRatio="xMidYMid meet">
        <path class="line" d="M20 40 H164" pathLength="1" :style="{ strokeDashoffset: 1 - spine }" />
        <path class="line line-branch" d="M56 40 C74 40 74 14 92 14 H128" pathLength="1" :style="{ strokeDashoffset: 1 - fork }" />
        <path class="line line-branch" d="M128 14 C146 14 146 40 164 40" pathLength="1" :style="{ strokeDashoffset: 1 - merge }" />
        <circle
          v-for="(commit, i) in COMMITS"
          :key="i"
          :cx="commit.x"
          :cy="commit.y"
          :r="4.2"
          :class="commit.y === 14 ? 'dot dot-branch' : 'dot'"
          :style="{ opacity: dotIn(i), transform: `scale(${0.5 + dotIn(i) * 0.5})`, transformOrigin: `${commit.x}px ${commit.y}px` }"
        />
        <text class="tag" x="20" y="53" :style="{ opacity: mainLabel * 0.6 }">main</text>
        <text class="tag" x="92" y="6" :style="{ opacity: branchLabel * 0.6 }">feat/tour</text>
      </svg>

      <div class="push">
        <span class="push-word" :style="{ opacity: push * 0.7 }">git push</span>
        <span class="push-track" aria-hidden="true">
          <!-- `left` AND a counter-shift of the arrow's own width: a percentage `translateX` is a
               percentage of the ARROW, so on its own it moves a character's width and calls it a
               journey. -->
          <span
            class="push-arrow"
            :style="{ insetInlineStart: `${push * 100}%`, transform: `translateX(${-push * 100}%)`, opacity: push }"
          >→</span>
        </span>
        <span class="chip" :data-lit="landed > 0.5 ? 'yes' : 'no'" :style="{ opacity: 0.4 + landed * 0.6 }">
          <i class="chip-dot" />companion · your Mac
        </span>
      </div>
    </div>
  </SceneFrame>
</template>

<style scoped>
.git {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 0.7em;
  width: 100%;
  max-width: 24em;
}
.graph {
  width: 100%;
  height: auto;
  fill: none;
  overflow: visible;
}
.line {
  stroke: currentColor;
  stroke-width: 1.6;
  stroke-linecap: round;
  opacity: 0.34;
  stroke-dasharray: 1;
}
.line-branch {
  opacity: 0.26;
}
.dot {
  fill: var(--half-accent);
  stroke: none;
}
.dot-branch {
  fill: currentColor;
  opacity: 0.7;
}
.tag {
  fill: currentColor;
  font: 400 6px/1 var(--font-mono);
  letter-spacing: 0.06em;
}
.push {
  display: flex;
  align-items: center;
  gap: 0.5em;
  width: 100%;
  font: 400 0.68em/1.5 var(--font-mono);
}
.push-word {
  flex: none;
}
.push-track {
  position: relative;
  flex: 1 1 auto;
  min-width: 1.5em;
  height: 1em;
  overflow: hidden;
}
.push-arrow {
  position: absolute;
  inset-inline-start: 0;
  color: var(--half-accent);
  font-size: 1.1em;
  line-height: 1;
}
.chip {
  flex: none;
  display: inline-flex;
  align-items: center;
  gap: 0.45em;
  border: 1px solid color-mix(in srgb, currentColor 20%, transparent);
  border-radius: 999px;
  padding: 0.22em 0.7em;
  white-space: nowrap;
}
.chip[data-lit="yes"] {
  border-color: var(--half-accent);
}
.chip-dot {
  width: 0.45em;
  height: 0.45em;
  border-radius: 50%;
  background: currentColor;
  opacity: 0.35;
}
.chip[data-lit="yes"] .chip-dot {
  background: var(--half-accent);
  opacity: 1;
}
</style>
