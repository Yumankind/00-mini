<script setup lang="ts">
/**
 * THE FRAME EVERY CODE SCENE IS SET IN — the headline, the mono line under it, and the stage the
 * drawing goes on.
 *
 * WHY A COMPONENT AND NOT A STYLESHEET. The seven scenes are mounted by TWO surfaces: the landing's
 * reel (`Reel.vue`, inside the Code half, ~15 px base) and the tour's modal (`src/tour/TourModal.vue`,
 * on its own, ~21 px base). A vocabulary of global classes would have to be defined by both of them,
 * identically, for ever — and the day they disagreed the scene would look right in one surface and
 * wrong in the other with nothing to fail. A component carries its own scoped CSS to wherever it is
 * mounted, so a scene is portable by construction.
 *
 * EVERYTHING IS `em`, AND `--sc-base` IS THE ONE KNOB. The host sets a base font size on this root
 * (the reel leaves the default, the tour raises it) and the whole scene scales with it: no scene
 * knows how big it is being drawn, and no scene has a second layout for the larger surface. The one
 * exception is a mounted `PixelFace`, which takes a pixel `size` prop — the scenes that use one size
 * it in CSS instead (`:deep(.pixel-face)`), for the same reason.
 *
 * THE HOST CONTRACT HAS A SECOND HALF: `container-name: scene`. A scene that needs a different
 * LAYOUT when it is drawn narrow — only `Files.vue` so far, whose three panes become two columns
 * with the preview under them — asks `@container scene (…)` and never `@media`, because neither host
 * is the window: the reel is one half of a split hero and the tour is a panel inside a modal. Both
 * declare the container on the box they mount a scene in, beside the `--sc-base` they set.
 *
 * THE ENTRANCE IS A PROP, NOT AN ANIMATION. `enter` is 0..1, computed by the scene from `progress`
 * (`beats.ts::entrance` — 160 ms of the turn, the landing's one curve). A CSS keyframe here would be
 * a second clock: it would restart on its own schedule, run while the reel was paused on hover, and
 * play at the wrong moment for a tour slide held at `progress: 1` under reduced motion.
 */
withDefaults(
  defineProps<{
    /** The scene's headline — two or three words, in the half's accent. */
    word: string;
    /** The mono line under it: what the graphic is about to prove, in the shell's own voice. */
    note: string;
    /** 0..1, the eased entrance of the headline. From `entrance(progress)`. */
    enter?: number;
    /** False for the scene fading in behind this one: its CSS animations must not be running. */
    active?: boolean;
  }>(),
  { enter: 1, active: true },
);
</script>

<template>
  <div class="scene" :data-active="active ? 'yes' : 'no'">
    <p class="scene-word" :style="{ opacity: enter, transform: `translateY(${(1 - enter) * 8}px)` }">{{ word }}</p>
    <p class="scene-note" :style="{ opacity: enter * 0.62 }">{{ note }}</p>
    <div class="scene-art"><slot /></div>
  </div>
</template>

<style scoped>
.scene {
  /* The knob. The reel leaves it; `src/tour/TourModal.vue` raises it and nothing else changes. */
  font-size: var(--sc-base, 15px);
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 0.5em;
  width: 100%;
  text-align: center;
  color: var(--half-ink);
  /* No colour is named anywhere in a scene: the half (or the tour) scopes the palette, so the same
     drawing reads correctly wherever it is mounted. */
}
.scene-word {
  margin: 0;
  font: 600 2.5em/1.05 var(--font-sans);
  letter-spacing: -0.04em;
  color: var(--half-accent);
  /* The typography IS the message and the graphic proves it, so the headline
     is allowed to be as wide as the stage and wrap rather than shrink. */
  text-wrap: balance;
}
.scene-note {
  margin: 0;
  font: 400 0.78em/1.5 var(--font-mono);
  letter-spacing: 0.04em;
}
.scene-art {
  display: flex;
  align-items: center;
  justify-content: center;
  width: 100%;
  margin-top: 0.6em;
}
</style>
