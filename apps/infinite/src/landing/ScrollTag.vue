<script setup lang="ts">
/**
 * Below the hero the page carries no mark of its own (the header scrolls away with it), so a pill
 * becomes sticky. It is fixed at the top of the viewport for the whole
 * of the Websites story — the bands, `#anywhere`, `#install`, `#free`, `#faq` and the closing Code
 * band — and it says what the page has become: *[face] Mini* plus the half's own bubble, *for
 * Websites*, the title's message in the size of a tag.
 *
 * ── IT IS ONE COMPONENT WITH TWO LABELS, NOT TWO COMPONENTS ────────────────────────────────────
 *
 * Below the threshold it holds the PLAIN mark — `[face] Mini`, no bubble — which is what the header
 * says. That is why the fade can be a fade: a pill that crossfaded from one
 * sentence to another while sliding would be two words on screen at once, and one of them wrong.
 * Invisible, it is also `inert` and `aria-hidden`, so the name is announced once (by the header) while
 * the hero is the page and once (by the tag) after it is not.
 *
 * ── ONE DRIVER, AND NO SECOND SCROLL LISTENER ──────────────────────────────────────────────────
 *
 * `shown` is decided by `LandingPage.vue` in the rAF-throttled listener that already exists, from
 * the hero's bottom edge and with hysteresis (`hero-scroll.ts::tagShown`, 2026-09-25): the pill is up
 * once the promise and the two cards have scrolled away, and the page below is the Websites story.
 *
 * ── IT MUST NOT CHANGE THE DOCUMENT'S HEIGHT ───────────────────────────────────────────────────
 *
 * `position: fixed`, always, in both states. The jitter of 2026-09-12 was a full viewport of markup
 * leaving the flow while somebody was scrolling through it; a badge that took part in the layout
 * would be a smaller version of the same bug, and `v-if`-ing it in would be that bug exactly. The
 * scripted scroll that proved the fix is the one that proves this: `scrollHeight` constant at every
 * step, down and up.
 */
import { computed } from "vue";
import WordFace from "./WordFace.vue";

const props = withDefaults(defineProps<{ shown?: boolean }>(), { shown: false });
const emit = defineEmits<{ (e: "top"): void }>();

const up = computed(() => props.shown);
const state = computed(() => (up.value ? "yes" : "no"));
</script>

<template>
  <button
    type="button"
    class="landing-tag mini-web"
    :data-shown="state"
    :inert="up ? undefined : true"
    :aria-hidden="up ? undefined : 'true'"
    aria-label="00 Mini for Websites — back to the top"
    @click="emit('top')"
  >
    <WordFace /> Mini <span v-if="up" class="split-bubble split-bubble-sm">for Websites</span>
  </button>
</template>
