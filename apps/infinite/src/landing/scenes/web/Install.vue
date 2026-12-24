<script setup lang="ts">
/**
 * SCENE 7 — INSTALL. One line, a copy button, a tick. The loop's last beat and the whole ask.
 *
 * THE TAG IS NOT THE REAL ONE, and that is on purpose: the real tag carries THIS browser's own ref,
 * minted in IndexedDB, and it is handed out in exactly one place on this page — the `#install` band
 * (`EmbedSection.vue`), which is a real control with a real copy button. A reel that showed a
 * copyable-looking tag would be a second one, and somebody would copy the picture. So the ref here is
 * visibly a stand-in (`ia_…`) and the band underneath is where the tag is.
 *
 * The button presses itself on the beat and becomes a tick, which is the same two-second confirmation
 * the real button does (`EmbedSection.vue`'s `copied`).
 *
 * The contract: `{ progress, active }`, no external state, no timer.
 */
import { computed } from "vue";
import { at, ease, eased } from "./timing.js";

const props = defineProps<{ progress: number; active: boolean }>();

const LINE = '<script async src="https://mini.0-0.chat/e/ia_….js"><\/script>';

/** The line types itself in, the way a person would paste it and see it land. */
const shown = computed(() => LINE.slice(0, Math.round(eased(props.progress, 0.06, 0.46) * LINE.length)));
const press = computed(() => at(props.progress, 0.56, 0.62));
const done = computed(() => ease(at(props.progress, 0.62, 0.72)));
/** Free, said last, because it is the answer to the question the button raises. */
const free = computed(() => eased(props.progress, 0.78, 0.92));
</script>

<template>
  <div class="reel-stage-inner reel-wide" :data-active="active ? 'yes' : 'no'">
    <div class="reel-install">
      <code class="reel-install-code">{{ shown }}<i v-if="shown.length < LINE.length" class="reel-caret" /></code>
      <span class="reel-install-copy" :class="{ 'is-pressed': press > 0 && done < 1 }">
        <svg v-if="done < 0.5" viewBox="0 0 24 24" width="13" height="13" aria-hidden="true">
          <rect x="9" y="9" width="11" height="11" rx="2" fill="none" stroke="currentColor" stroke-width="2" />
          <path d="M5 15V6a2 2 0 0 1 2-2h9" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" />
        </svg>
        <svg v-else viewBox="0 0 24 24" width="13" height="13" aria-hidden="true" :style="{ opacity: done }">
          <path d="M5 13l4 4 10-10" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round" />
        </svg>
        {{ done < 0.5 ? "Copy" : "Copied" }}
      </span>
      <p class="reel-install-free" :style="{ opacity: free }">No account. Nothing to host. Free.</p>
    </div>
  </div>
</template>
