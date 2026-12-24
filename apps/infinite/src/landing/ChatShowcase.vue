<script setup lang="ts">
/**
 * TWO LAYERS, ONE LIST. The four things nobody has seen a website chat do before get a card each with
 * a moving figure — it points, it fills in, it keeps going on the next page, it answers with cards —
 * and the other eight are tiles under them. Both are `features.ts`' "Website chat" rows
 * (`chatSpotlights`, `chatTiles`), so the band and `/features` are the same twelve sentences and
 * neither can promise something the other has dropped.
 *
 * THE FIGURES PLAY WITH THE SCROLL, like every band's figure on this page (`LandingPage.vue`): each
 * one is a pure function of `progress` (`scenes/show/`), and each is measured on its OWN position
 * rather than the band's — the band is four screens tall on a phone, and a figure driven by the band's
 * top would have finished before a reader reached it. Under reduced motion each holds its last frame,
 * which is the one where everything it shows has happened.
 *
 * It listens to the landing's own scroller (`.landing` scrolls, not the window — `LandingPage.vue`
 * says why), rAF-throttled and passive, and lets go of it on unmount.
 */
import { onBeforeUnmount, onMounted, ref } from "vue";
import TablerIcon from "../components/TablerIcon.vue";
import { chatSpotlights, chatTiles } from "./features.js";
import { bandProgress } from "./hero-scroll.js";
import { SHOW_SCENES, type ShowcaseId } from "./scenes/show/index.js";

const spots = chatSpotlights();
const tiles = chatTiles();

const root = ref<HTMLElement | null>(null);
/** Each figure's progress, 0..1, by its showcase id. */
const at = ref<Partial<Record<ShowcaseId, number>>>({});

let detach: (() => void) | null = null;

onMounted(() => {
  const el = root.value;
  if (!el) return;
  const scroller: HTMLElement | null = el.closest(".landing");
  const reduced = window.matchMedia?.("(prefers-reduced-motion: reduce)").matches ?? false;
  let queued = false;
  const measure = (): void => {
    queued = false;
    const vh = scroller?.clientHeight || window.innerHeight;
    const next: Partial<Record<ShowcaseId, number>> = {};
    for (const figure of el.querySelectorAll<HTMLElement>("[data-show]")) {
      const id = figure.dataset.show as ShowcaseId;
      next[id] = reduced ? 1 : bandProgress(figure.getBoundingClientRect().top, vh);
    }
    at.value = next;
  };
  const onScroll = (): void => {
    if (queued) return;
    queued = true;
    requestAnimationFrame(measure);
  };
  const target: HTMLElement | Window = scroller ?? window;
  target.addEventListener("scroll", onScroll, { passive: true });
  window.addEventListener("resize", onScroll, { passive: true });
  measure();
  detach = () => {
    target.removeEventListener("scroll", onScroll);
    window.removeEventListener("resize", onScroll);
  };
});

onBeforeUnmount(() => detach?.());
</script>

<template>
  <div ref="root" class="show">
    <div class="show-spots">
      <article v-for="row in spots" :key="row.title" class="show-spot">
        <div
          class="show-figure"
          role="group"
          :aria-label="SHOW_SCENES[row.showcase!].aria"
          :data-show="row.showcase"
        >
          <component
            :is="SHOW_SCENES[row.showcase!].component"
            aria-hidden="true"
            :progress="at[row.showcase!] ?? 0"
            :active="true"
          />
        </div>
        <h3 class="show-spot-title">
          <span class="show-icon"><TablerIcon :name="row.icon ?? 'sparkles'" :size="17" /></span>{{ row.title }}
        </h3>
        <p class="show-spot-line">{{ row.line }}</p>
        <p v-if="row.footnote" class="show-spot-note">{{ row.footnote }}</p>
      </article>
    </div>

    <h3 class="show-more">And everything else it does</h3>
    <ul class="show-tiles">
      <li v-for="row in tiles" :key="row.title" class="show-tile">
        <span class="show-icon"><TablerIcon :name="row.icon ?? 'sparkles'" :size="17" /></span>
        <h4 class="show-tile-title">{{ row.title }}</h4>
        <p class="show-tile-line">{{ row.line }}</p>
        <p v-if="row.footnote" class="show-tile-note">{{ row.footnote }}</p>
      </li>
    </ul>
    <p class="show-all"><a class="landing-link" href="/features">Every feature, one line each</a></p>
  </div>
</template>

<style>
/* ══ THE SHOWCASE ═══════════════════════════════════════════════════════════════════════════════
   Unscoped and prefixed `show-`, the landing's convention: the figures are separate components and a
   scoped rule would stop at this file's markup. Every colour is the band's `--half-*` vocabulary
   (coral on the page's own ground, `mini-site.css`) or, inside a drawn page, Studio Vela's `--shop-*`
   (`LandingPage.vue`'s `.reel-shop`), so both themes read with no second set of values. */
.show {
  margin-top: 32px;
}
.show-spots {
  display: grid;
  grid-template-columns: minmax(0, 1fr);
  gap: 16px;
}
@media (min-width: 760px) {
  .show-spots {
    grid-template-columns: repeat(2, minmax(0, 1fr));
  }
}
.show-spot {
  display: flex;
  flex-direction: column;
  border: 1px solid color-mix(in srgb, var(--half-ink) 12%, transparent);
  border-radius: 18px;
  padding: 12px 12px 18px;
  background: color-mix(in srgb, var(--half-warm) 6%, transparent);
}
/* The figure is the band's `.story-figure` at card size: the same warm ground, the scene centred. */
.show-figure {
  display: grid;
  place-items: center;
  min-height: 262px;
  padding: 16px 12px;
  border-radius: 12px;
  background: color-mix(in srgb, var(--half-warm) 14%, transparent);
}
.show-figure > * {
  width: 100%;
  max-width: 24rem;
}
.show-spot-title {
  display: flex;
  align-items: center;
  gap: 10px;
  margin: 16px 6px 0;
  font-size: 17px;
  font-weight: 600;
  line-height: 1.3;
  letter-spacing: -0.01em;
}
.show-spot-line {
  margin: 8px 6px 0;
  font-size: 14px;
  line-height: 1.65;
  opacity: 0.78;
}
/* A limit, said in the row: the band's own footnote treatment (`.story-note`), a notch smaller. */
.show-spot-note,
.show-tile-note {
  margin: 10px 6px 0;
  border-inline-start: 2px solid var(--half-accent);
  padding-inline-start: 9px;
  font-size: 12.5px;
  line-height: 1.55;
  opacity: 0.74;
}
.show-icon {
  flex: none;
  display: grid;
  place-items: center;
  width: 30px;
  height: 30px;
  border-radius: 9px;
  background: color-mix(in srgb, var(--half-accent) 14%, transparent);
  color: var(--half-accent-text, var(--half-accent));
}

.show-more {
  margin: 44px 0 0;
  font-size: 19px;
  font-weight: 600;
  letter-spacing: -0.01em;
}
.show-tiles {
  display: grid;
  grid-template-columns: minmax(0, 1fr);
  gap: 12px;
  margin: 16px 0 0;
  padding: 0;
  list-style: none;
}
@media (min-width: 560px) {
  .show-tiles {
    grid-template-columns: repeat(2, minmax(0, 1fr));
  }
}
@media (min-width: 900px) {
  .show-tiles {
    grid-template-columns: repeat(4, minmax(0, 1fr));
  }
}
.show-tile {
  border: 1px solid color-mix(in srgb, var(--half-ink) 12%, transparent);
  border-radius: 14px;
  padding: 16px;
  background: color-mix(in srgb, var(--half-warm) 6%, transparent);
}
.show-tile-title {
  margin: 12px 0 0;
  font-size: 14.5px;
  font-weight: 600;
  line-height: 1.35;
}
.show-tile-line {
  margin: 6px 0 0;
  font-size: 13px;
  line-height: 1.6;
  opacity: 0.78;
}
.show-tile-note {
  margin-inline: 0;
  font-size: 12px;
}
.show-all {
  margin: 20px 0 0;
  font-size: 13.5px;
}

/* ══ THE FIGURES' OWN PARTS ═════════════════════════════════════════════════════════════════════
   A drawn page is a size container, so the bubble can measure the room it has left (`--card-room`,
   set where the dart lands) and never spill off a 280 px phone frame. */
/* `.reel-shop` is declared in `LandingPage.vue`, whose sheet can land after this one: the frame rules
   carry both classes so the order the two sheets arrive in cannot decide the padding. */
.reel-shop.show-frame {
  container-type: inline-size;
  min-height: 232px;
  padding-bottom: 14px;
}
/* The form's button is its last row, and the bubble opens level with it: room under it for a bubble
   that wraps to three lines on a phone. */
.reel-shop.show-frame-fill {
  padding-bottom: 40px;
}
/* The chat stands over the page it opened, and on a phone it is most of the frame's width: the extra
   height keeps it clear of the address it is proving changed. */
.reel-shop.show-frame-pages {
  min-height: 262px;
}
.show-point-body {
  display: flex;
  gap: 11px;
  padding-top: 11px;
}
.show-point-body .reel-shop-say {
  flex: 1 1 auto;
}
.show-target {
  position: relative;
  display: inline-flex;
  align-self: flex-start;
}
/* THE SPOTLIGHT: a ring on the target and the rest of the page dimmed, the real guide's
   `.mini-guide-ring` (a ring plus a 100vmax shadow), clipped by the drawn page's own edge. */
.show-ring {
  position: absolute;
  inset: -4px;
  border: 2px solid var(--half-accent);
  border-radius: 999px;
  box-shadow: 0 0 0 100vmax rgb(0 0 0 / calc(var(--dim, 0) * 16%));
  pointer-events: none;
}
.show-anchor {
  position: absolute;
  z-index: 2;
  width: 0;
  height: 0;
}
.show-pal {
  position: absolute;
  left: 0;
  top: 0;
  color: var(--half-accent);
}
.show-dart {
  position: absolute;
  left: -3px;
  top: -2.5px;
  transform-origin: 3px 2.5px;
  filter: drop-shadow(0 2px 3px rgb(0 0 0 / 28%));
}
.show-tap {
  position: absolute;
  left: 3px;
  top: 3px;
  width: 22px;
  height: 22px;
  margin: -11px 0 0 -11px;
  border: 2px solid var(--half-accent);
  border-radius: 50%;
}
.show-card {
  position: absolute;
  left: 14px;
  top: 18px;
  display: flex;
  align-items: flex-start;
  gap: 6px;
  width: max-content;
  max-width: min(12.5rem, calc(100cqw - var(--card-room, 72px)));
  transform-origin: 0 0;
}
.show-card[data-place="beside"] {
  left: 22px;
  top: -18px;
}
/* The face on its light square, 2 px bigger than its plate — the real guide's `[data-pixel]` tile, whose
   white is the widget's own and not the site's (it is what keeps a dark plate legible on any page). */
.show-card-face {
  flex: none;
  display: grid;
  place-items: center;
  width: 24px;
  height: 24px;
  border-radius: 7px;
  background: #fbfcfd;
  box-shadow:
    0 0 0 0.5px rgb(0 0 0 / 10%),
    0 2px 6px rgb(0 0 0 / 18%);
}
.show-card-face .wordface {
  width: 20px;
  height: 20px;
  margin: 0;
  vertical-align: 0;
}
.show-say {
  border: 1px solid var(--shop-line, color-mix(in srgb, currentColor 14%, transparent));
  border-radius: 3px 10px 10px 10px;
  padding: 6px 9px;
  background: var(--shop-paper, var(--half-ground));
  color: var(--shop-ink, var(--half-ink));
  font: 500 10.5px/1.4 var(--font-sans);
  box-shadow:
    0 8px 20px rgb(0 0 0 / 14%),
    0 2px 5px rgb(0 0 0 / 8%);
}
.show-ask {
  position: absolute;
  right: 10px;
  bottom: 10px;
  max-width: 60%;
}

/* The form it fills: the site's own fields, in Studio Vela's palette. */
.show-working {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  margin-inline-start: auto;
  color: var(--shop-dim);
  font: 500 9.5px/1.2 var(--font-sans);
  white-space: nowrap;
}
.show-form {
  display: flex;
  flex-direction: column;
  gap: 7px;
  max-width: 15rem;
  padding-top: 10px;
}
.show-field {
  display: flex;
  align-items: center;
  gap: 8px;
}
.show-field b {
  flex: none;
  width: 2.6rem;
  color: var(--shop-dim);
  font: 500 9.5px/1.4 var(--font-sans);
}
.show-field em {
  flex: 1 1 auto;
  display: flex;
  align-items: center;
  min-width: 0;
  min-height: 20px;
  border: 1px solid var(--shop-line);
  border-radius: 5px;
  padding: 2px 6px;
  color: var(--shop-ink);
  font: 400 10px/1.4 var(--font-sans);
  font-style: normal;
  white-space: nowrap;
}
.show-field em.is-empty {
  color: var(--shop-dim);
}
.show-chevron {
  width: 0;
  height: 0;
  margin-inline-start: auto;
  border-top: 4px solid var(--shop-dim);
  border-inline: 3.5px solid transparent;
}
.show-choice {
  display: flex;
  align-items: center;
  gap: 6px;
  color: var(--shop-ink);
  font: 400 10px/1.4 var(--font-sans);
}
.show-box,
.show-radio {
  flex: none;
  width: 11px;
  height: 11px;
  border: 1.5px solid var(--shop-dim);
}
.show-box {
  border-radius: 3px;
}
.show-radio {
  border-radius: 50%;
}
.show-radio + .show-radio,
.show-choice .show-radio:not(:first-child) {
  margin-inline-start: 8px;
}
.show-box[data-on="yes"] {
  border-color: var(--shop-teal);
  background: var(--shop-teal);
  box-shadow: inset 0 0 0 2px var(--shop-paper);
}
.show-radio[data-on="yes"] {
  border-color: var(--shop-teal);
  background: radial-gradient(circle, var(--shop-teal) 0 2.5px, transparent 3px);
}
.show-target-send {
  margin-top: 4px;
}

/* The page it opened. */
.show-url {
  min-width: 0;
  margin-inline-start: auto;
  overflow: hidden;
  border: 1px solid var(--shop-line);
  border-radius: 999px;
  padding: 2px 8px;
  color: var(--shop-dim);
  font: 400 9px/1.3 var(--font-mono);
  text-overflow: ellipsis;
  white-space: nowrap;
}
.show-url b {
  color: var(--shop-ink);
  font-weight: 600;
}
.show-pages {
  display: grid;
  padding-top: 11px;
}
.show-page {
  grid-area: 1 / 1;
  display: flex;
  flex-direction: column;
  gap: 6px;
  max-width: 42%;
}
.show-page .show-field b {
  width: auto;
}
.reel-panel.show-panel {
  bottom: 10px;
}
.show-line {
  display: flex;
  align-items: center;
  gap: 6px;
  margin: 0;
  font: italic 400 10.5px/1.4 var(--font-sans);
  opacity: 0.7;
}

/* The chat that answers with cards: the widget's panel, standing on the figure by itself. */
.show-chat {
  width: 100%;
  max-width: 19rem;
  margin: 0 auto;
  overflow: hidden;
  border: 1px solid color-mix(in srgb, currentColor 16%, transparent);
  border-radius: 12px;
  background: var(--half-ground);
  box-shadow: 0 12px 40px rgb(0 0 0 / 18%);
  text-align: start;
}
/* Packed to the bottom with the top clipped: the transcript sticks to its last line, as the real one
   does, and the older turns leave upward rather than the figure growing. */
.show-chat-body {
  display: flex;
  flex-direction: column;
  justify-content: flex-end;
  gap: 6px;
  height: 200px;
  padding: 9px;
  overflow: hidden;
}
.show-chat-body > * {
  flex: none;
  overflow: hidden;
}
.show-card-ui {
  display: flex;
  flex-direction: column;
  gap: 3px;
  width: 88%;
  border: 1px solid color-mix(in srgb, currentColor 14%, transparent);
  border-radius: 10px;
  padding: 7px 9px;
  background: color-mix(in srgb, var(--half-accent) 6%, var(--half-ground));
  font: 400 10.5px/1.4 var(--font-sans);
}
.show-card-heading {
  color: var(--half-accent-text, var(--half-accent));
  font: 600 9px/1.3 var(--font-mono);
  letter-spacing: 0.08em;
  text-transform: uppercase;
}
.show-card-title {
  font-size: 11.5px;
  font-weight: 600;
}
.show-card-row {
  display: flex;
  justify-content: space-between;
  gap: 8px;
  border-top: 1px solid color-mix(in srgb, currentColor 10%, transparent);
  padding-top: 3px;
  font-variant-numeric: tabular-nums;
}
.show-card-pay {
  margin-top: 3px;
  opacity: 0.75;
}
.show-card-link {
  align-self: flex-start;
  margin-top: 3px;
  border-radius: 999px;
  padding: 3px 10px;
  background: var(--half-accent);
  color: var(--half-on-accent);
  font: 600 10px/1.4 var(--font-sans);
}
</style>
