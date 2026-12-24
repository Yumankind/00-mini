<script setup lang="ts">
/**
 * THE REEL — one half's looping movie, and the only clock either half has.
 *
 * The rhythm is `src/landing/reel.ts` and every decision in it is pure; this file is the part that
 * cannot be: a frame loop, three listeners and two mounted components. Keeping the split that way is
 * what lets a test ask what the thirty-first second looks like without a browser.
 *
 * WHY `requestAnimationFrame` AND NOT `setInterval`. The scenes animate against `--scene-progress`,
 * so the number has to be fresh on the frame it is painted on; an interval hands CSS a value that is
 * already up to sixteen milliseconds stale and the motion judders. rAF also stops itself in a
 * background tab, which is half of the pause requirement for free — the other half is the explicit
 * `visibilitychange`, because a tab that is hidden without being backgrounded (another window over
 * it, a phone locked) still gets frames on some browsers.
 *
 * THREE REASONS TO STOP, ONE FUNCTION (`reelRunning`): hidden, hovered, reduced. They arrive from
 * three different places and the bug that would not be noticed is the reel resuming on one while
 * another still holds — so no listener here decides anything, each one only records what it saw.
 *
 * REDUCED MOTION IS A STOP, NOT A PAUSE. It holds scene one and shows the dots, which are real
 * buttons: the reader steps the reel with them, or with the arrow keys. That is also why the dots
 * exist for everybody — a control that only appears for the people who need it is a control nobody
 * tests.
 */
import { computed, onBeforeUnmount, onMounted, ref } from "vue";
import { CROSS_MS, SCENE_MS, crossFade, layerOpacities, reelRunning, sceneAt, stepScene, type Scene } from "./reel.js";

const props = defineProps<{
  /** The seven scenes, in order. */
  scenes: Scene[];
  /** For the region's accessible name: "the Code reel", "the Websites reel". */
  label: string;
}>();

/**
 * The clock, in milliseconds since this reel started — NOT a wall clock. `sceneAt` is a pure
 * function of it, so everything on screen follows from this one ref.
 */
const elapsed = ref(0);
/** Set while the reader is driving: the reel holds the scene they stepped to and does not resume. */
const manual = ref(false);
const manualIndex = ref(0);

const hidden = ref(false);
const hovered = ref(false);
const reduced = ref(false);

const frame = computed(() => sceneAt(elapsed.value, props.scenes));
/** Reduced motion is permanently hand-driven; everybody else only once they have stepped. */
const driving = computed(() => reduced.value || manual.value);
/** The reader's choice outranks the clock: stepping to a scene is a request to look at that scene. */
const index = computed(() => (driving.value ? manualIndex.value : frame.value.index));
/**
 * A HAND-DRIVEN SCENE IS SHOWN FINISHED, NOT AT ITS FIRST FRAME.
 *
 * This was `0` while the scenes were typographic placeholders, and it read the same either way. It
 * does not now: every scene is keyed to `progress` — a prompt types, a listing prints, a graph draws
 * — so `progress: 0` is an EMPTY STAGE. Under reduced motion, where the reel stops on scene one and
 * the dots are the only way through it, that meant a reader who cannot have the animation got no
 * picture at all; stepping with the dots showed the same nothing.
 *
 * `1` is the composed frame: every reveal arrived, nothing decayed (`scenes/code/beats.ts` clamps at
 * both ends, which is what makes the last frame the full one). It is the same rule the tour's modal
 * follows for reduced motion, and it means the seven scenes are seven finished drawings for anybody
 * who is not watching the film.
 *
 * The running value is `frame.play` and NOT `frame.progress`: the scene's clock starts when it
 * begins fading in rather than when it takes the stage, which is what makes the cross-fade a
 * dissolve. So the reel's first painted frame is scene one 600 ms in — composed, never an empty
 * stage — and `reel.ts::ReelFrame.play` is where the arithmetic and the argument live.
 */
const progress = computed(() => (driving.value ? 1 : frame.value.play));
const next = computed(() => (driving.value ? null : frame.value.next));
/**
 * THE INCOMING SCENE IS PLAYING, NOT WAITING (phase D's rhythm pass).
 *
 * It used to be mounted at `progress: 0` for the whole 600 ms of the dissolve, which for seven
 * scenes keyed to their own clock is an empty stage arriving over a finished one — a cut wearing a
 * fade. `frame.nextPlay` is the head of that scene's own clock, already running, so the two layers
 * dissolve INTO each other. `reel.ts::ReelFrame.play` carries the whole argument and its arithmetic.
 */
const nextProgress = computed(() => frame.value.nextPlay);
const fade = computed(() => (driving.value ? 0 : crossFade(frame.value, SCENE_MS, CROSS_MS)));
/** Out, then in: never two scenes' display lines on the stage at once (`reel.ts::layerOpacities`). */
const layers = computed(() => layerOpacities(fade.value));

const running = computed(() => !manual.value && reelRunning({ hidden: hidden.value, hovered: hovered.value, reduced: reduced.value }));

let raf = 0;
let last = 0;

function tick(now: number): void {
  raf = requestAnimationFrame(tick);
  // The delta, not the timestamp: a tab that was away for a minute must not jump a whole reel, and
  // a first frame after a resume has a `last` from before the pause.
  const delta = last === 0 ? 0 : Math.min(200, now - last);
  last = now;
  if (running.value) elapsed.value += delta;
}

function start(): void {
  if (raf !== 0) return;
  last = 0;
  raf = requestAnimationFrame(tick);
}

function stop(): void {
  if (raf === 0) return;
  cancelAnimationFrame(raf);
  raf = 0;
}

function onVisibility(): void {
  hidden.value = typeof document !== "undefined" && document.hidden;
}

/** Stepping by hand takes the reel off the clock for good — the reader is driving now. */
function step(delta: number): void {
  manual.value = true;
  manualIndex.value = stepScene(index.value, delta, props.scenes.length);
}

function goTo(to: number): void {
  manual.value = true;
  manualIndex.value = to;
}

let media: MediaQueryList | null = null;
function onReduced(event: MediaQueryListEvent | MediaQueryList): void {
  reduced.value = event.matches;
}

onMounted(() => {
  media = window.matchMedia?.("(prefers-reduced-motion: reduce)") ?? null;
  if (media) {
    onReduced(media);
    media.addEventListener("change", onReduced);
  }
  onVisibility();
  document.addEventListener("visibilitychange", onVisibility);
  // The loop runs even while `running` is false: it is one rAF per frame doing an addition, and a
  // loop that stopped and restarted on every hover would need a second piece of state saying which
  // of the three reasons had restarted it.
  start();
});

onBeforeUnmount(() => {
  stop();
  document.removeEventListener("visibilitychange", onVisibility);
  media?.removeEventListener("change", onReduced);
});

const current = computed(() => props.scenes[index.value]);
const incoming = computed(() => (next.value === null ? null : props.scenes[next.value]));
</script>

<template>
  <div
    class="reel"
    :data-scene="current?.id"
    :data-progress="progress.toFixed(3)"
    :style="{ '--scene-progress': progress, '--reel-fade': fade }"
    @pointerenter="hovered = true"
    @pointerleave="hovered = false"
  >
    <!--
      The stage is a group with a live-ish label rather than an `aria-live` region: a movie that
      announced every scene change would talk over the reader for half a minute at a time. The
      caption below is real text, and each scene's `aria` sentence is on the stage itself.
    -->
    <!--
      THE DRAWING IS HIDDEN FROM ASSISTIVE TECH AND THE GROUP'S SENTENCE IS NOT (phase D).
      The scenes are mock furniture — a fake `ls` listing, invented commit hashes, grey bars standing
      in for a stranger's web page, a line of shop copy that is `color: transparent` until the beat
      that lights it. Read out, that is a minute of nonsense per loop; and the group already carries
      the one sentence that says what the picture shows (`scenes/index.ts`, `aria`). One label, and
      nothing under it.
    -->
    <div class="reel-stage" role="group" :aria-label="`${label}: ${current?.aria ?? ''}`">
      <div class="reel-layer" aria-hidden="true" :style="{ opacity: layers.current }">
        <component :is="current.component" v-if="current" :progress="progress" :active="true" />
      </div>
      <div v-if="incoming" class="reel-layer reel-layer-next" aria-hidden="true" :style="{ opacity: layers.incoming }">
        <component :is="incoming.component" :progress="nextProgress" :active="false" />
      </div>
    </div>

    <p class="reel-caption">{{ current?.caption }}</p>

    <div
      class="reel-dots"
      role="group"
      aria-label="Scenes"
      @keydown.left.prevent="step(-1)"
      @keydown.right.prevent="step(1)"
    >
      <button
        v-for="(scene, i) in scenes"
        :key="scene.id"
        type="button"
        class="reel-dot"
        :class="{ 'is-on': i === index }"
        :aria-current="i === index ? 'true' : undefined"
        :aria-label="scene.caption"
        @click="goTo(i)"
      />
    </div>
  </div>
</template>
