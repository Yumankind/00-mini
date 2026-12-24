<script setup lang="ts">
/**
 * Everywhere the landing says the product's NAME, the two zeroes are the face on its plate and the
 * rest of the name is type: `[face] Mini`, `[face] Mini Code`, `[face] Mini for Websites`. It is the
 * same mark the app's header, the widget and the favicon wear, at the size of the letters beside it.
 *
 * ── WHY IT IS NOT `pixelFaceSvg()` AND NOT `PixelFace.vue` ─────────────────────────────────────
 *
 * Both were tried. `pixelFaceSvg` builds its `<svg>` with `role="img" aria-label="00 Mini"` baked in
 * (`src/mini/brand.ts`), so a heading made of that svg plus the word "Mini Code" is read out as
 * *"00 Mini Mini Code"*; giving it a label of its own would mean a new option on a module the 60 KB
 * embed carries, and `e.js` is byte-identical by rule. `PixelFace.vue` takes a `size` in pixels and
 * drags `avatars/pixel-emotions.ts` — thirty clips nobody here plays — into the landing's chunk.
 *
 */
import { IDLE_00, PLATE_EDGE, PLATE_FILL, PLATE_MARGIN } from "../mini/brand.js";

/** The plate, in grid units: the 8×8 face with `PLATE_MARGIN` of black around it, as on the Mac. */
const SPAN = 8 + PLATE_MARGIN * 2;
const ORIGIN = -PLATE_MARGIN;
const RADIUS = SPAN * 0.22;

/**
 * The two pixel colours are `pixelFaceSvg`'s own defaults, written out because they are inline
 * defaults there rather than exported constants — and adding exports to `brand.ts` is adding bytes
 * to the module `e.js` is built from. If either of them ever moves, it moves in `brand.ts` first.
 */
const LIT = "#eef1f3";
const OFF = "rgba(255,255,255,.10)";

const CELLS = IDLE_00.flatMap((row, r) =>
  [...row.padEnd(8, ".")].map((ch, c) => ({ key: `${r}-${c}`, x: c + 0.06, y: r + 0.06, fill: ch === "#" ? LIT : OFF })),
);
</script>

<template>
  <svg
    class="wordface"
    :viewBox="`${ORIGIN} ${ORIGIN} ${SPAN} ${SPAN}`"
    role="img"
    aria-label="00"
    focusable="false"
  >
    <rect
      :x="ORIGIN"
      :y="ORIGIN"
      :width="SPAN"
      :height="SPAN"
      :rx="RADIUS"
      :fill="PLATE_FILL"
      :stroke="PLATE_EDGE"
      stroke-width="0.12"
    />
    <rect v-for="cell in CELLS" :key="cell.key" :x="cell.x" :y="cell.y" width="0.88" height="0.88" rx="0.22" :fill="cell.fill" />
  </svg>
</template>

<style>
/*
 * Unscoped and one class, the landing's convention — this svg is mounted inside four other
 * components' headings (the seam, the two half titles, the tour's mark, `/features`' back button)
 * and a scoped attribute would have to be carried by every one of them.
 *
 * THE SIZE IS `em`, NOT PIXELS. The plate is 10.5 grid units around an 8-unit face, so a box of
 * 0.95 em puts the FACE itself at 0.72 em — the cap height of the type beside it — whether that
 * type is a 44 px display title or a 13 px seam pill. `vertical-align` sits it on the baseline.
 */
.wordface {
  display: inline-block;
  width: 0.95em;
  height: 0.95em;
  vertical-align: -0.13em;
  margin-inline-end: 0.2em;
  flex: none;
}
</style>
