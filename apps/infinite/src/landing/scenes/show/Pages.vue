<script setup lang="ts">
/**
 * SPOTLIGHT 3 — IT KEEPS GOING ON THE NEXT PAGE (`page_open`, `embed/src/chat/in-place.ts` and
 * `embed/src/panel/resume.ts`).
 *
 * The beats: the visitor asks for something that lives on another page; the working line says
 * "Opening the page…" (the embed's own words); the address and the page behind the chat change; and
 * the SAME conversation, still open, answers from the new page. The panel never closes or empties
 * across the change, because that continuity is the feature: on an app-like site the move happens in
 * place, and on a classic one the page reloads and the task is picked back up — the picture shows the
 * result, which is the same for a visitor either way.
 */
import { computed } from "vue";
import { at, ease, eased } from "../web/timing.js";
import { SHOP_SOURCE_LINE } from "../web/shop-frame.js";

const props = defineProps<{ progress: number; active: boolean }>();

const asked = computed(() => eased(props.progress, 0.03, 0.14));
const opening = computed(() => at(props.progress, 0.16, 0.18) >= 1 && at(props.progress, 0.44, 0.46) < 1);
/** The page swap: the old page goes, the address changes, the new page arrives. */
const swap = computed(() => ease(at(props.progress, 0.3, 0.44)));
const answered = computed(() => eased(props.progress, 0.48, 0.6));
</script>

<template>
  <div class="reel-stage-inner reel-wide" :data-active="active ? 'yes' : 'no'">
    <div class="reel-shop show-frame show-frame-pages">
      <div class="reel-shop-head">
        <span class="reel-shop-name">Studio Vela</span>
        <span class="show-url">studiovela.com/<b>{{ swap < 0.5 ? "sessions" : "book" }}</b></span>
      </div>
      <div class="show-pages">
        <!-- The page the visitor was on, and the one it opened. One stands where the other stood. -->
        <div class="show-page" :style="{ opacity: 1 - swap, transform: `translateX(${(-swap * 14).toFixed(1)}px)` }">
          <p class="reel-shop-h1">Sessions</p>
          <p class="reel-shop-line">{{ SHOP_SOURCE_LINE }}</p>
          <span class="reel-twig" style="width: 70%" />
          <span class="reel-twig" style="width: 52%" />
        </div>
        <div class="show-page" :style="{ opacity: swap, transform: `translateX(${((1 - swap) * 14).toFixed(1)}px)` }">
          <p class="reel-shop-h1">Book a sitting</p>
          <span class="show-field"><b>Name</b><em /></span>
          <span class="show-field"><b>Date</b><em /></span>
        </div>
      </div>

      <!-- The chat stays open across the change: same panel, same conversation. -->
      <div class="reel-panel show-panel">
        <div class="reel-panel-head">
          <span class="reel-panel-face" :data-think="opening ? 'yes' : 'no'"><i /><i /></span>
          <span class="reel-panel-title">Studio Vela</span>
        </div>
        <div class="reel-panel-body">
          <p class="reel-bubble reel-bubble-me" :style="{ opacity: asked }">I'd like to book a family sitting</p>
          <p v-if="opening" class="show-line"><span class="reel-dots-row"><i /><i /><i /></span>Opening the page…</p>
          <p v-else-if="answered > 0.02" class="reel-bubble reel-bubble-them" :style="{ opacity: answered }">
            We're on the booking page. Which day suits you?
          </p>
        </div>
      </div>
    </div>
  </div>
</template>
