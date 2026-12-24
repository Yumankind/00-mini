<script setup lang="ts">
/**
 * THE PAGE GUIDE, DRAWN — the dart, the tap and the face with its speech bubble, in miniature.
 *
 * The real one is `embed/src/chat/guide.ts` plus the `.mini-guide-*` rules in `embed/src/chat/css.ts`,
 * injected by the widget into its own shadow root. It is COPIED here rather than mounted for the same
 * reason `scenes/web/Corner.vue` draws its launcher: there is no widget on the landing, and pulling
 * the embed's stylesheet in to draw one pointer would cost the landing's budget for a picture. What is
 * kept faithful is what a reader would recognise on their own site afterwards: the same dart path
 * (tip at the top-left, the site's accent, a white edge), the lean in flight, the ripple on arrival,
 * and the face-then-bubble card opening a beat after the tap, with its tight corner at the face.
 *
 * The face is the product's own 00 (`WordFace.vue`), which is what a pixel-face widget wears.
 *
 * Positioned by its parent: the parent puts this element's origin ON the thing being shown, and the
 * dart's tip sits exactly there. Everything else is a pure function of the three numbers it is given,
 * like every scene (`src/landing/reel.ts`): no timer, no state.
 */
import { computed } from "vue";
import WordFace from "../../WordFace.vue";

const props = withDefaults(
  defineProps<{
    /** 0 = still at `from`, 1 = arrived on the target. */
    fly: number;
    /** 0..1 through the tap's ripple; outside the window the ripple is not drawn. */
    tap: number;
    /** 0..1: the card (face and bubble) opening. */
    card: number;
    /** What the bubble says. */
    say: string;
    /** Where the dart starts, in px from the target — the corner the chat lives in. */
    fromX?: number;
    fromY?: number;
    /**
     * Where the card opens from the dart: `below`, the real guide's default, or `beside` — level
     * with the target, for one near the bottom of a small frame where `below` would be cut off.
     */
    place?: "below" | "beside";
  }>(),
  { fromX: 200, fromY: 80, place: "below" },
);

const pal = computed(() => {
  const rest = 1 - props.fly;
  return { transform: `translate(${(rest * props.fromX).toFixed(1)}px, ${(rest * props.fromY).toFixed(1)}px)` };
});
/** Leaning into the move while in flight, upright once it has landed — the real dart's -14°. */
const dart = computed(() => {
  const lean = props.fly > 0 && props.fly < 1 ? -14 * Math.sin(Math.PI * props.fly) : 0;
  return { transform: `rotate(${lean.toFixed(1)}deg)` };
});
const ripple = computed(() => ({ opacity: 0.75 * (1 - props.tap), transform: `scale(${0.2 + 1.4 * props.tap})` }));
const cardStyle = computed(() => ({
  opacity: props.card,
  transform: `translateY(${((1 - props.card) * 4).toFixed(1)}px) scale(${(0.94 + 0.06 * props.card).toFixed(3)})`,
}));
</script>

<template>
  <span class="show-pal" :style="pal">
    <svg class="show-dart" :style="dart" viewBox="0 0 22 22" width="18" height="18" aria-hidden="true">
      <path d="M3 2.6 L19.6 9.3 L11.9 11.9 L9.3 19.6 Z" fill="currentColor" stroke="#fff" stroke-width="1.6" stroke-linejoin="round" />
    </svg>
    <span v-if="tap > 0 && tap < 1" class="show-tap" :style="ripple" />
    <span v-if="card > 0.01" class="show-card" :data-place="place" :style="cardStyle">
      <span class="show-card-face"><WordFace /></span>
      <span class="show-say">{{ say }}</span>
    </span>
  </span>
</template>
