<script setup lang="ts">
/**
 * ── IT IS STUDIO VELA'S PALETTE, NOT THE CARD'S ────────────────────────────────────────────────
 *
 * The frame is a picture of somebody else's website, so it wears that website's colours (ivory,
 * graphite, teal — `src/demo/StudioVela.vue`'s `--vela-*`), and it re-scopes the `--half-*` names so
 * the widget drawn over it takes the SHOP's accent, which is what the real widget does
 * (`appearance.accent` in `src/demo/site-config.ts`). `dark` draws Studio Vela's own dark palette —
 * the Placement scene's "dark" beat — rather than a black box.
 *
 * THE COPY IS WRITTEN OUT in `shop-frame.ts` (it says why), and pinned against the demo by a test.
 *
 * Every size is an `em` of the stage, so the same frame reads in a hero card and in a story band.
 */
import { SHOP_CTA, SHOP_HEADLINE, SHOP_NAV, SHOP_SHOT, SHOP_SOURCE_LINE } from "./shop-frame.js";

defineProps<{ lit?: number; dark?: boolean }>();
</script>

<template>
  <div class="reel-shop" :data-dark="dark ? 'yes' : 'no'">
    <div class="reel-shop-head">
      <span class="reel-shop-name">Studio Vela</span>
      <span class="reel-shop-nav">
        <span v-for="item in SHOP_NAV" :key="item">{{ item }}</span>
      </span>
    </div>
    <div class="reel-shop-body">
      <img class="reel-shop-shot" :src="SHOP_SHOT" alt="" width="64" height="80" />
      <div class="reel-shop-say">
        <p class="reel-shop-h1">{{ SHOP_HEADLINE }}</p>
        <p class="reel-shop-line" :class="{ 'is-lit': (lit ?? 0) > 0.5 }">{{ SHOP_SOURCE_LINE }}</p>
        <span class="reel-shop-cta">{{ SHOP_CTA }}</span>
      </div>
    </div>
    <slot />
  </div>
</template>
