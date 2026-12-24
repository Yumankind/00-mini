<script setup lang="ts">
/**
 * SPOTLIGHT 2 — IT FILLS IN THE FORM, AND YOU PRESS SEND (`page_fill`, `embed/src/tools/page-fill.ts`).
 *
 * The beats: the working line says what it is doing ("Filling in the form…", the embed's own words
 * from `chat/labels.ts`); the name types in, the date is chosen, the box is ticked and the radio set —
 * the four kinds of field the tool writes; then the dart flies to the button and the face says the
 * press is the visitor's.
 *
 * THE BUTTON IS NEVER PRESSED, AT ANY PROGRESS. That is the claim of the whole feature and the one
 * thing a later edit to this picture must not lose, so it has no pressed state to reach: the ring
 * says "this one", and `test/landing-chat-showcase.test.ts` holds that no frame draws it as sent.
 */
import { computed } from "vue";
import Pal from "./Pal.vue";
import { at, eased, pulse } from "../web/timing.js";

const props = defineProps<{ progress: number; active: boolean }>();

const NAME = "Ana Ribeiro";
const typed = computed(() => NAME.slice(0, Math.round(at(props.progress, 0.08, 0.24) * NAME.length)));
const date = computed(() => at(props.progress, 0.27, 0.28) >= 1);
const ticked = computed(() => at(props.progress, 0.32, 0.33) >= 1);
const radio = computed(() => at(props.progress, 0.37, 0.38) >= 1);
/** "Filling in the form…" is on screen while it is, and goes when the dart sets off. */
const working = computed(() => pulse(props.progress, 0.03, 0.44, 0.8));
const fly = computed(() => eased(props.progress, 0.42, 0.58));
const tap = computed(() => at(props.progress, 0.58, 0.68));
const ring = computed(() => eased(props.progress, 0.58, 0.66));
const card = computed(() => eased(props.progress, 0.62, 0.72));
</script>

<template>
  <div class="reel-stage-inner reel-wide" :data-active="active ? 'yes' : 'no'">
    <div class="reel-shop show-frame show-frame-fill">
      <div class="reel-shop-head">
        <span class="reel-shop-name">Studio Vela</span>
        <span class="show-working" :style="{ opacity: working }">
          <span class="reel-panel-face" data-think="yes"><i /><i /></span>Filling in the form…
        </span>
      </div>
      <div class="show-form">
        <p class="reel-shop-h1">Book a sitting</p>
        <span class="show-field">
          <b>Name</b>
          <em>{{ typed }}<i v-if="typed.length && typed.length < NAME.length" class="reel-caret" /></em>
        </span>
        <span class="show-field">
          <b>Date</b>
          <em :class="{ 'is-empty': !date }">{{ date ? "Sat 12 Oct" : "Choose…" }}<span class="show-chevron" /></em>
        </span>
        <span class="show-choice">
          <span class="show-box" :data-on="ticked ? 'yes' : 'no'" />Family session, 90 minutes
        </span>
        <span class="show-choice">
          <span class="show-radio" :data-on="radio ? 'yes' : 'no'" />Morning
          <span class="show-radio" data-on="no" />Afternoon
        </span>
        <span class="show-target show-target-send">
          <span class="reel-shop-cta">Send request</span>
          <span class="show-ring" :style="{ opacity: ring, '--dim': ring }" />
          <span class="show-anchor" style="left: 86%; top: 55%; --card-room: 104px">
            <Pal :fly="fly" :tap="tap" :card="card" say="All filled in. Check it, then press Send." :from-x="150" :from-y="-110" place="beside" />
          </span>
        </span>
      </div>
    </div>
  </div>
</template>
