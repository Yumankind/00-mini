<script setup lang="ts">
/**
 * SPOTLIGHT 1 — IT SHOWS YOU WHERE THINGS ARE (`page_highlight`, `embed/src/chat/guide.ts`).
 *
 * The beats, in order: the visitor's question lands in the corner; the dart leaves the corner the chat
 * lives in and flies to the button; it taps, the page dims around the button and a ring holds it; and
 * the face opens beside it and says what the button does. The page is Studio Vela's own, with the text
 * on the left this time so the button sits where the bubble has room to open at any width.
 *
 * All of it lands by 0.7 of the scroll: the figure is read while it crosses the middle of the screen
 * (`ChatShowcase.vue` drives it with `bandProgress`), and a scene that was still moving there would be
 * one a reader who stopped scrolling never saw finish.
 */
import { computed } from "vue";
import Pal from "./Pal.vue";
import { at, eased } from "../web/timing.js";
import { SHOP_CTA, SHOP_HEADLINE, SHOP_NAV, SHOP_SHOT, SHOP_SOURCE_LINE } from "../web/shop-frame.js";

const props = defineProps<{ progress: number; active: boolean }>();

const asked = computed(() => eased(props.progress, 0.02, 0.14));
const fly = computed(() => eased(props.progress, 0.16, 0.4));
const tap = computed(() => at(props.progress, 0.4, 0.52));
/** The spotlight: the ring and the dimmed page arrive with the tap, and stay. */
const ring = computed(() => eased(props.progress, 0.4, 0.5));
const card = computed(() => eased(props.progress, 0.48, 0.62));
</script>

<template>
  <div class="reel-stage-inner reel-wide" :data-active="active ? 'yes' : 'no'">
    <div class="reel-shop show-frame">
      <div class="reel-shop-head">
        <span class="reel-shop-name">Studio Vela</span>
        <span class="reel-shop-nav">
          <span v-for="item in SHOP_NAV" :key="item">{{ item }}</span>
        </span>
      </div>
      <div class="show-point-body">
        <div class="reel-shop-say">
          <p class="reel-shop-h1">{{ SHOP_HEADLINE }}</p>
          <p class="reel-shop-line">{{ SHOP_SOURCE_LINE }}</p>
          <span class="show-target">
            <span class="reel-shop-cta">{{ SHOP_CTA }}</span>
            <span class="show-ring" :style="{ opacity: ring, '--dim': ring }" />
            <span class="show-anchor" style="left: 30%; top: 70%; --card-room: 72px">
              <Pal :fly="fly" :tap="tap" :card="card" say="Here. This opens the booking calendar." :from-x="230" :from-y="96" />
            </span>
          </span>
        </div>
        <img class="reel-shop-shot" :src="SHOP_SHOT" alt="" width="64" height="80" />
      </div>
      <!-- The question, in the corner the chat is in: the dart leaves from here. -->
      <p class="reel-bubble reel-bubble-me show-ask" :style="{ opacity: asked * (1 - card) }">where do I book?</p>
    </div>
  </div>
</template>
