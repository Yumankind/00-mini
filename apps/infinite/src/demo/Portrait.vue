<script setup lang="ts">
/**
 * ONE PORTRAIT — the whole of Studio Vela's photography, in one component.
 *
 * ── NOTHING HERE MAY MOVE WHEN THE IMAGE ARRIVES ───────────────────────────────────────────────
 *
 * A portfolio of eight photographs is eight chances to reflow the page under the reader's thumb, and
 * `/demo` is a page whose entire point is that somebody scrolls around it while a companion watches.
 * So the box is sized in CSS before the bytes exist — an explicit `width` on the frame and an
 * `aspect-ratio` on it — and the `<img>` carries `width`/`height` attributes as well, which is what
 * keeps the reservation honest if the stylesheet is slow or absent. The image then fills that box
 * with `object-fit: cover`, so a file whose ratio drifts crops rather than stretches.
 *
 * ── THE HERO IS THE EXCEPTION TO LAZY, AND IT IS THE ONLY ONE ──────────────────────────────────
 *
 * `loading="lazy"` on the largest-contentful element delays the very paint the reader is waiting for,
 * so the home page's hero passes `eager` and takes `fetchpriority="high"`. Everything else — the
 * teaser row, the portfolio grid, the about shot, the reel tile — is below the fold or off it and
 * loads lazily. `decoding="async"` everywhere: a portrait is never worth blocking a frame for.
 *
 * ── TWO FILES, AND `sizes` IS WHAT PICKS BETWEEN THEM ──────────────────────────────────────────
 *
 * Every sitter has a 720 × 900 JPEG and a 320 × 320 centre crop. The 4:5 frame offers both in a
 * `srcset` with a `sizes` of the box's own CSS width, so a 220 px grid tile fetches 320 px of image on
 * a 1× screen and the 720 on a 2× one — the browser decides, and neither size is hard-coded to a
 * breakpoint that will be wrong by next year. The `square` frame offers ONLY the 320: it is a centre
 * crop made by `sips`, and letting a browser cover-crop the 4:5 file instead would give a different
 * crop at a different density, so a face would jump as the viewport changed.
 *
 * ── THE MATTE IS THE STUDIO'S, SO THE REEL TURNS IT OFF ────────────────────────────────────────
 *
 * On `/demo` a portrait sits on an ivory mount with a soft drop shadow, which is what makes the shop
 * read as a photographer's site rather than as a page with pictures on it. The landing's Faces scene
 * draws the same photograph inside the reel's own dark tile, where an ivory border would be a white
 * rectangle in the middle of a film — so it passes `:matte="false"`.
 */
import { computed } from "vue";
import {
  PORTRAIT_FULL,
  PORTRAIT_THUMB,
  type Portrait,
  portraitFullSrc,
  portraitThumbSrc,
} from "./portraits.js";

const props = withDefaults(
  defineProps<{
    /** The sitter. Carries the files, the `alt` and the credit. */
    portrait: Portrait;
    /**
     * The rendered width in CSS pixels. The frame's height follows from it, and it is the `sizes`
     * hint the browser weighs the `srcset` against. Under `fluid` it stays the hint and stops being
     * the width.
     */
    size?: number;
    /**
     * Fill the column instead of taking `size` literally — the portfolio grid, whose tracks are a
     * `minmax()` and are never exactly 220 px. The reservation still holds: the frame keeps its
     * `aspect-ratio`, so a fluid portrait's height is decided the moment its width is, with no image.
     */
    fluid?: boolean;
    /** A 1:1 centre crop instead of the 4:5 frame — thumbnails and the reel. */
    square?: boolean;
    /** The hero, and only the hero: load it eagerly and at high priority. */
    eager?: boolean;
    /** The ivory mount. On by default; the landing's dark reel turns it off. */
    matte?: boolean;
  }>(),
  { size: 220, fluid: false, square: false, eager: false, matte: true },
);

const src = computed(() => (props.square ? portraitThumbSrc(props.portrait) : portraitFullSrc(props.portrait)));

/**
 * Only the 4:5 frame gets a choice. See the header: the square is a crop `sips` made, not one the
 * browser may re-derive.
 */
const srcset = computed(() =>
  props.square
    ? undefined
    : `${portraitThumbSrc(props.portrait)} ${PORTRAIT_THUMB.width}w, ${portraitFullSrc(props.portrait)} ${PORTRAIT_FULL.width}w`,
);

/** The box, in CSS, before a single byte of image has arrived. */
const frameStyle = computed(() => ({
  width: props.fluid ? "100%" : `${props.size}px`,
  aspectRatio: props.square ? "1 / 1" : `${PORTRAIT_FULL.width} / ${PORTRAIT_FULL.height}`,
}));

/** The same reservation again, as attributes, for the moment before the stylesheet applies. */
const attrWidth = computed(() => props.size);
const attrHeight = computed(() =>
  Math.round(props.square ? props.size : (props.size * PORTRAIT_FULL.height) / PORTRAIT_FULL.width),
);
</script>

<template>
  <span class="portrait" :class="{ 'is-matte': matte }" :style="frameStyle">
    <img
      class="portrait-img"
      :src="src"
      :srcset="srcset"
      :sizes="srcset ? `${size}px` : undefined"
      :alt="portrait.alt"
      :width="attrWidth"
      :height="attrHeight"
      :loading="eager ? 'eager' : 'lazy'"
      :fetchpriority="eager ? 'high' : undefined"
      decoding="async"
    />
  </span>
</template>

<style scoped>
/* The two radii are CUSTOM PROPERTIES, not plain values, because the callers that need a different
   one (the reel's page mock wants 6 px, its face tile wants none) live in an unscoped stylesheet and
   would be fighting this scoped rule's `[data-v-…]` for specificity. A variable is a door; a
   specificity war is a coin toss that changes whenever the bundler reorders two <style> blocks. */
.portrait {
  display: block;
  /* `line-height: 0` so the inline box adds no descender under the picture and the mount stays even. */
  line-height: 0;
  max-width: 100%;
  border-radius: var(--portrait-radius, 12px);
}
.portrait.is-matte {
  /* The ivory mount. Literal rather than a `--vela-*` read, because the reel mounts this too and the
     shop's variables do not exist there — and a mount that changed colour by page is not a mount. */
  background: #fbf9f4;
  padding: 6px;
  box-shadow:
    0 1px 0 rgb(35 38 42 / 8%),
    0 10px 26px -16px rgb(35 38 42 / 55%);
}
.portrait-img {
  display: block;
  width: 100%;
  height: 100%;
  object-fit: cover;
  /* A flat tone under the picture, so an image still loading is a card and not a hole. */
  background: #e8e3d8;
  border-radius: var(--portrait-img-radius, 8px);
}
.portrait:not(.is-matte) .portrait-img {
  border-radius: inherit;
}
@media (prefers-color-scheme: dark) {
  .portrait.is-matte {
    background: #26292e;
    box-shadow:
      0 1px 0 rgb(0 0 0 / 30%),
      0 10px 26px -16px rgb(0 0 0 / 80%);
  }
  .portrait-img {
    background: #31353b;
  }
}
</style>
