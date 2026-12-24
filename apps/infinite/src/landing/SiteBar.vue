<script setup lang="ts">
/**
 * THE SITE'S HEADER — the wordmark, Features, Demo, and the one door into the app (2026-09-25).
 *
 * Links are real anchors with `goTo` on click: a reader who wants the feature list in a new tab can
 * have it, and a plain click moves one screen sideways without reloading the document.
 */
import WordFace from "./WordFace.vue";
import { goTo } from "../mini/nav.js";

const props = withDefaults(defineProps<{ current?: "home" | "features" | "demo" }>(), { current: "home" });

function go(event: MouseEvent, to: string): void {
  // A modified click is the reader asking for a new tab or window: leave it to the browser.
  if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey || event.button !== 0) return;
  event.preventDefault();
  goTo(to);
}
</script>

<template>
  <header class="mini-bar">
    <a class="mini-bar-mark" href="/" aria-label="00 Mini, home" @click="go($event, '/')"><WordFace /> Mini</a>
    <nav class="mini-bar-nav" aria-label="00 Mini">
      <a
        class="mini-bar-link"
        href="/features"
        :aria-current="props.current === 'features' ? 'page' : undefined"
        @click="go($event, '/features')"
        >Features</a
      >
      <a
        class="mini-bar-link"
        href="/demo"
        :aria-current="props.current === 'demo' ? 'page' : undefined"
        @click="go($event, '/demo')"
        >Demo</a
      >
    </nav>
    <a class="mini-btn mini-btn-ink" href="/app?tour" @click="go($event, '/app?tour')">Open the app</a>
  </header>
</template>

<style>
.mini-bar-nav {
  display: flex;
  align-items: center;
  gap: 18px;
}
@media (max-width: 520px) {
  .mini-bar-nav {
    gap: 12px;
  }
}
</style>
