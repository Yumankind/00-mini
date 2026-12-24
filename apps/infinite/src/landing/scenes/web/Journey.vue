<script setup lang="ts">
/**
 * SCENE 3 — THE JOURNEY. One visit, drawn as the timeline the owner actually reads
 * (`src/components/VisitorTimeline.vue`): the pages, the click, how far they got, and the row where
 * the page threw at them.
 *
 * THE LAST ROW IS RED AND IT IS THE POINT. Every other analytics picture ends on a conversion; this
 * one ends on a `TypeError`, because the claim of the band is *every step, AND WHAT BROKE* — the
 * runtime error is the thing a site owner has no other way of seeing, and it is the row the eye
 * should finish on. So it arrives last, on its own beat, after a gap.
 *
 * The four steps are Studio Vela's own paths, so the reel, the demo site and the owner view all talk
 * about the same fictional shop rather than three.
 *
 * The contract: `{ progress, active }`, no external state, no timer.
 */
import { computed } from "vue";
import { at, eased } from "./timing.js";

const props = defineProps<{ progress: number; active: boolean }>();

const STEPS: { t: string; what: string; kind: "page" | "click" | "scroll" | "error" }[] = [
  { t: "0:00", what: "opened /sessions", kind: "page" },
  { t: "0:12", what: "clicked Book now", kind: "click" },
  { t: "0:31", what: "read 75% of the page", kind: "scroll" },
  { t: "0:44", what: "TypeError in booking.js", kind: "error" },
];

/** Each row rises into place in turn; the error waits a beat longer than the gap between the others. */
function row(i: number): { opacity: number; shift: number } {
  const from = 0.1 + i * 0.16 + (i === 3 ? 0.08 : 0);
  const t = eased(props.progress, from, from + 0.16);
  return { opacity: t, shift: (1 - t) * 7 };
}
/** The line that joins the dots draws itself downwards as the rows arrive. */
const spine = computed(() => `${eased(props.progress, 0.12, 0.78) * 100}%`);
/** The error row flashes once as it lands, then settles to its own red. */
const flash = computed(() => 1 - at(props.progress, 0.74, 0.88));
</script>

<template>
  <div class="reel-stage-inner reel-wide" :data-active="active ? 'yes' : 'no'">
    <ol class="reel-journey">
      <span class="reel-journey-spine" :style="{ height: spine }" aria-hidden="true" />
      <li
        v-for="(step, i) in STEPS"
        :key="step.t"
        :class="{ 'is-bad': step.kind === 'error' }"
        :style="{
          opacity: row(i).opacity,
          transform: `translateY(${row(i).shift}px)`,
          ...(step.kind === 'error' ? { '--flash': flash } : {}),
        }"
      >
        <span class="reel-journey-dot" />
        <span class="reel-journey-t">{{ step.t }}</span>
        <span class="reel-journey-what">{{ step.what }}</span>
      </li>
    </ol>
  </div>
</template>
