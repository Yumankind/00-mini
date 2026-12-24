<script setup lang="ts">
/**
 * SCENE 1 — THE CORNER. A page of the demo shop, the launcher, a question, and an answer that came
 * off the page itself.
 *
 * WHAT THE FOUR SECONDS SHOW, in order: a Studio Vela page settles; the launcher pill arrives in the
 * bottom-right corner and pops; it opens into the panel; the visitor asks *"do you do family
 * sessions?"*; the face thinks; and the answer lands — with the LINE IT CAME FROM lighting up in the
 * page behind it. That last beat is the whole claim of this half: *answers from your pages, no
 * backend*. A scene that showed only a chat bubble would be advertising a chatbot.
 *
 * THE LAUNCHER IS DRAWN, NOT MOUNTED. The real one is `mini-css.ts`'s `.mini-launcher`, and that
 * stylesheet is injected by the widget into a shadow root — there is no widget on this page any more
 * (DESIGN.md, "the landing (split)"), so pulling the sheet in to draw one pill would be 20 KB of the
 * 60 KB budget for a picture. This is a faithful copy of it in the half's own palette: the same pill,
 * the same face-then-label order, the same radius. The place the real one is real is `/demo`.
 *
 * The contract: `{ progress, active }`, no external state, no timer (`src/landing/reel.ts`).
 */
import { computed } from "vue";
import ShopFrame from "./ShopFrame.vue";
import { at, ease, eased } from "./timing.js";

const props = defineProps<{ progress: number; active: boolean }>();

/** The pill arrives and overshoots very slightly, the way the real one does on first paint. */
const pill = computed(() => {
  const t = eased(props.progress, 0.06, 0.24);
  return { opacity: t, scale: 0.72 + 0.28 * t + 0.05 * Math.sin(Math.PI * t) };
});
/** The panel opens out of the pill: it grows from the corner it was in. */
const panel = computed(() => eased(props.progress, 0.28, 0.44));
const asked = computed(() => at(props.progress, 0.46, 0.56));
/** The face thinks between the question and the answer — three dots, then it stops. */
const thinking = computed(() => at(props.progress, 0.56, 0.7) > 0 && at(props.progress, 0.7, 0.72) < 1);
const answered = computed(() => ease(at(props.progress, 0.72, 0.86)));
/** The source line in the page behind, lit as the answer lands. */
const source = computed(() => ease(at(props.progress, 0.76, 0.9)));
</script>

<template>
  <div class="reel-stage-inner reel-wide" :data-active="active ? 'yes' : 'no'">
    <ShopFrame :lit="source">
      <!-- the panel, growing out of the corner the pill is in -->
      <div
        v-if="panel > 0.01"
        class="reel-panel"
        :style="{ opacity: panel, transform: `scale(${0.86 + 0.14 * panel})` }"
      >
        <div class="reel-panel-head">
          <span class="reel-panel-face" :data-think="thinking ? 'yes' : 'no'"><i /><i /></span>
          <span class="reel-panel-title">Studio Vela</span>
        </div>
        <div class="reel-panel-body">
          <p v-if="asked > 0.02" class="reel-bubble reel-bubble-me" :style="{ opacity: asked }">
            do you do family sessions?
          </p>
          <p v-if="thinking" class="reel-bubble reel-bubble-them reel-dots-row"><i /><i /><i /></p>
          <p v-else-if="answered > 0.02" class="reel-bubble reel-bubble-them" :style="{ opacity: answered }">
            Yes. Family sittings run 90 minutes.
          </p>
        </div>
      </div>

      <!-- the launcher: the real pill, drawn -->
      <div
        class="reel-launcher"
        :style="{ opacity: pill.opacity, transform: `scale(${pill.scale})` }"
        aria-hidden="true"
      >
        <i /> Ask us
      </div>
    </ShopFrame>
  </div>
</template>
