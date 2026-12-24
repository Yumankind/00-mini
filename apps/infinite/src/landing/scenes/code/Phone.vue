<script setup lang="ts">
/**
 * SCENE 4 — the same session, in a phone.
 *
 * "On your phone too" is the easiest claim on the landing to fake and the most expensive one to get
 * wrong, so the drawing is held to the app it is drawing: the four tabs are `App.vue`'s four tabs in
 * `App.vue`'s order (Chat · Files · Workspace · More), and the exchange in the thread is the thread's
 * own shape — the person on the right, the agent on the left with its face. There is no phone build
 * of 00 Mini and this scene is why the claim can be made at all: it is one layout at three widths.
 *
 * THE TAB CHANGES IN THE LAST BEAT, and that is the point of the scene rather than a flourish. A
 * still phone with a chat in it proves a chat; a phone where Files opens and the tree is THERE proves
 * that the workspace came along.
 *
 * The contract: `{ progress, active }`, no external state, no timer (`src/landing/reel.ts`).
 */
import { computed } from "vue";
import PixelFace from "../../../components/PixelFace.vue";
import SceneFrame from "./SceneFrame.vue";
import { ease, entrance, stagger, typed } from "./beats.js";

const props = defineProps<{ progress: number; active: boolean }>();

/** `App.vue`'s bottom navigation, verbatim. A fifth tab here would be a promise nothing keeps. */
const TABS = ["Chat", "Files", "Workspace", "More"];
const ASKED = "fix the header on mobile";
const ANSWER = "editing style.css…";
const TREE = ["src", "index.html", "style.css"];

const rise = computed(() => ease(props.progress, 0, 0.1));
const asked = computed(() => ease(props.progress, 0.16, 0.26));
const thinking = computed(() => props.progress >= 0.28 && props.progress < 0.4);
const answer = computed(() => typed(ANSWER, props.progress, 0.4, 0.6));
const answered = computed(() => ease(props.progress, 0.38, 0.44));
/** The last beat: Files takes the screen, and the tree is already in it. */
const onFiles = computed(() => props.progress >= 0.72);
const filesIn = computed(() => ease(props.progress, 0.72, 0.82));
const twigIn = (i: number): number => stagger(props.progress, i, 0.76, 0.05, 0.06);
</script>

<template>
  <SceneFrame word="on your phone" note="one layout · three widths · no app store" :enter="entrance(progress)" :active="active">
    <div class="phone" :style="{ opacity: 0.3 + rise * 0.7, transform: `translateY(${(1 - rise) * 10}px)` }">
      <span class="notch" aria-hidden="true" />

      <div class="head">
        <PixelFace :size="16" :state="thinking ? 'think' : 'idle'" />
        <span class="head-name">00 Mini</span>
      </div>

      <div class="body">
        <template v-if="!onFiles">
          <p class="bubble bubble-me" :style="{ opacity: asked, transform: `translateY(${(1 - asked) * 6}px)` }">{{ ASKED }}</p>
          <p class="bubble bubble-agent" :style="{ opacity: answered, transform: `translateY(${(1 - answered) * 6}px)` }">{{ answer }}</p>
        </template>
        <div v-else class="tree" :style="{ opacity: filesIn }">
          <p v-for="(name, i) in TREE" :key="name" class="twig" :style="{ opacity: twigIn(i) * 0.8, paddingInlineStart: i === 0 ? '0' : '0.7em' }">
            {{ i === 0 ? "▸" : "·" }} {{ name }}
          </p>
        </div>
      </div>

      <div class="tabs" aria-hidden="true">
        <span v-for="(tab, i) in TABS" :key="tab" class="tab" :data-on="(onFiles ? i === 1 : i === 0) ? 'yes' : 'no'">
          <i />{{ tab }}
        </span>
      </div>
    </div>
  </SceneFrame>
</template>

<style scoped>
.phone {
  width: 11em;
  padding: 0.5em 0.5em 0.4em;
  border: 1px solid color-mix(in srgb, currentColor 28%, transparent);
  border-radius: 1.3em;
  background: color-mix(in srgb, currentColor 4%, transparent);
  text-align: start;
}
.notch {
  display: block;
  width: 2.4em;
  height: 0.22em;
  margin: 0.1em auto 0.5em;
  border-radius: 0.15em;
  background: currentColor;
  opacity: 0.35;
}
.head {
  display: flex;
  align-items: center;
  gap: 0.4em;
  padding-bottom: 0.4em;
  border-bottom: 1px solid color-mix(in srgb, currentColor 12%, transparent);
}
.head :deep(.pixel-face) {
  width: 1.2em;
  height: 1.2em;
}
.head-name {
  font: 600 0.6em/1.4 var(--font-sans);
  opacity: 0.8;
}
.body {
  display: flex;
  flex-direction: column;
  gap: 0.35em;
  /* A fixed height so the tabs do not walk up and down the frame as the thread fills and the tree
     replaces it: a phone whose bottom bar moves is a phone nobody believes. */
  height: 5.4em;
  padding: 0.5em 0;
}
.bubble {
  max-width: 85%;
  margin: 0;
  border-radius: 0.6em;
  padding: 0.3em 0.5em;
  font: 400 0.58em/1.5 var(--font-sans);
}
.bubble-me {
  align-self: flex-end;
  background: var(--half-accent);
  color: var(--half-ground);
  border-end-end-radius: 0.2em;
}
.bubble-agent {
  align-self: flex-start;
  background: color-mix(in srgb, currentColor 12%, transparent);
  border-end-start-radius: 0.2em;
  font-family: var(--font-mono);
}
.tree {
  display: flex;
  flex-direction: column;
}
.twig {
  margin: 0;
  font: 400 0.58em/1.9 var(--font-mono);
}
.tabs {
  display: flex;
  gap: 0.15em;
  padding-top: 0.4em;
  border-top: 1px solid color-mix(in srgb, currentColor 12%, transparent);
}
.tab {
  flex: 1 1 0;
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 0.2em;
  font: 400 0.42em/1.2 var(--font-sans);
  opacity: 0.4;
  transition: opacity 0.16s ease-out;
}
.tab i {
  width: 0.9em;
  height: 0.9em;
  border: 1px solid currentColor;
  border-radius: 0.25em;
}
.tab[data-on="yes"] {
  color: var(--half-accent);
  opacity: 1;
}
@media (prefers-reduced-motion: reduce) {
  .tab {
    transition: none;
  }
}
</style>
