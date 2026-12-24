<script setup lang="ts">
/**
 * SCENE 5 — a QR code, six words, and the agent walking from the laptop to the phone.
 *
 * THE QR IS REAL. `src/lib/qr.ts` is the encoder the Move panel uses, and this scene calls it on the
 * product's own URL: a camera pointed at the landing page opens 00 Mini. A stylised grid of squares
 * would have been three lines of markup, and it would have been the only thing on this page that is
 * a picture of a working thing rather than the working thing.
 *
 * WHY NOT `components/QrCode.vue`, WHICH DRAWS THE SAME CODE. That component is the Move panel's: it
 * sizes its plate in PIXELS through an inline style, which is exactly right for a panel and wrong for
 * a scene that is mounted at two sizes and scales in `em` (see `SceneFrame.vue`). It shares the thing
 * that matters — the encoder — and `v-html` is safe here for the reason its header gives: `qrSvg`
 * turns the text into a grid of booleans and the grid into one `<path>` of move-and-line commands,
 * so no character of the input can appear in the output.
 *
 * THE WORDS ARE FROM THE REAL LIST. `src/lib/move.ts`'s 256-word list is what a transfer code is
 * drawn from; six of them read down a phone line is the road that works when a camera is not there.
 *
 * The contract: `{ progress, active }`, no external state, no timer (`src/landing/reel.ts`).
 */
import { computed } from "vue";
import PixelFace from "../../../components/PixelFace.vue";
import SceneFrame from "./SceneFrame.vue";
import { ease, entrance, stagger } from "./beats.js";
import { qrSvg } from "../../../lib/qr.js";

const props = defineProps<{ progress: number; active: boolean }>();

/** Where a scan lands. The real product, on the real origin — this code works. */
const MOVE_URL = "https://0-0.chat/app";
/** Six words out of `lib/move.ts`'s list, so the shape of a real code is the shape on screen. */
const WORDS = ["amber", "cedar", "falcon", "garden", "harbor", "bronze"];

/**
 * Computed ONCE per mount rather than per frame: the encoder does real work (mask penalties over ten
 * candidate matrices) and the text never changes, so a `computed` with no reactive input is a
 * constant that the reel's sixty frames a second never re-enter.
 */
const qr = computed(() => {
  try {
    return qrSvg(MOVE_URL, { size: 200, fg: "#111113", quiet: 2 });
  } catch {
    // A missing QR is a smaller failure than a torn-down scene; the six words are the road that
    // always works, and they are beside it.
    return "";
  }
});

const plate = computed(() => ease(props.progress, 0.08, 0.2));
const wordIn = (i: number): number => stagger(props.progress, i, 0.22, 0.045, 0.05);
/** The walk: 0..1 across the track, the last third of the turn. */
const walk = computed(() => ease(props.progress, 0.52, 0.88));
const landed = computed(() => props.progress >= 0.86);
</script>

<template>
  <SceneFrame word="carry it" note="one sealed file · a QR · six words" :enter="entrance(progress)" :active="active">
    <div class="move">
      <div class="carry">
        <div v-if="qr" class="qr" :style="{ opacity: plate, transform: `scale(${0.9 + plate * 0.1})` }" v-html="qr" />
        <ul class="words">
          <li v-for="(word, i) in WORDS" :key="word" :style="{ opacity: wordIn(i) * 0.85 }">{{ word }}</li>
        </ul>
      </div>

      <div class="road">
        <svg class="device" viewBox="0 0 34 24" role="presentation" aria-hidden="true">
          <rect x="3" y="2" width="28" height="17" rx="1.6" />
          <path d="M0.5 21.5 H33.5" />
        </svg>

        <span class="track">
          <span class="rail" aria-hidden="true" />
          <span class="token" :style="{ insetInlineStart: `${walk * 100}%`, transform: `translateX(-50%) translateY(${Math.sin(walk * Math.PI) * -5}px)` }">
            <!-- `think`, never `busy`: the busy face runs a noise timer of its own, and a scene
                 holds no clock (the contract in `src/landing/reel.ts`). -->
            <PixelFace :size="20" :state="landed ? 'idle' : 'think'" />
          </span>
        </span>

        <svg class="device device-phone" :data-lit="landed ? 'yes' : 'no'" viewBox="0 0 16 24" role="presentation" aria-hidden="true">
          <rect x="2" y="1" width="12" height="22" rx="2.4" />
          <path d="M6 3.2 H10" />
        </svg>
      </div>
    </div>
  </SceneFrame>
</template>

<style scoped>
.move {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 0.9em;
  width: 100%;
  max-width: 22em;
}
.carry {
  display: flex;
  align-items: center;
  gap: 1em;
}
.qr {
  flex: none;
  display: inline-flex;
  padding: 0.35em;
  border-radius: 0.4em;
  /* A scanner needs a light quiet zone, and this half's ground is near-black in both themes: the
     plate is white for the same reason the Move panel's is. */
  background: #fff;
  transform-origin: center;
}
.qr :deep(svg) {
  width: 4.6em;
  height: 4.6em;
  display: block;
}
.words {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 0.1em 0.9em;
  margin: 0;
  padding: 0;
  list-style: none;
  text-align: start;
  font: 400 0.72em/1.7 var(--font-mono);
}
.words li::marker {
  content: "";
}
.road {
  display: flex;
  align-items: center;
  gap: 0.5em;
  width: 100%;
}
.device {
  flex: none;
  width: 2.6em;
  height: auto;
  fill: none;
  stroke: currentColor;
  stroke-width: 1.2;
  stroke-linecap: round;
  opacity: 0.35;
  transition: opacity 0.16s ease-out;
}
.device-phone {
  width: 1.5em;
}
.device-phone[data-lit="yes"] {
  stroke: var(--half-accent);
  opacity: 1;
}
.track {
  position: relative;
  flex: 1 1 auto;
  height: 1.8em;
}
.rail {
  position: absolute;
  inset-inline: 0;
  top: 50%;
  height: 1px;
  background: currentColor;
  opacity: 0.2;
}
.token {
  position: absolute;
  top: 50%;
  margin-top: -0.7em;
  display: inline-flex;
}
.token :deep(.pixel-face) {
  width: 1.6em;
  height: 1.6em;
}
@media (prefers-reduced-motion: reduce) {
  .device {
    transition: none;
  }
}
</style>
