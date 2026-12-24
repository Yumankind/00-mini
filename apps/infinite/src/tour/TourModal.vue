<script setup lang="ts">
/**
 * THE CODE TOUR — five slides over the app, while the app boots behind them.
 *
 * WHAT IT IS FOR. A person arriving from the landing's Code half has just watched a 28-second reel
 * and pressed the button under it. The app they land in boots in a second or two, and that second is
 * spent looking at a boot screen; the tour puts the five things the product actually does into it, at
 * a size a reel on half a screen could not give them.
 *
 * IT DOES NOT BLOCK THE BOOT, and that is the one rule this component may not break. It is mounted
 * BESIDE the app's own branch in `App.vue`, not in front of it: the agent is starting, the vault is
 * being asked about, the files are being read, and the moment the reader presses Start (or Escape, or
 * Skip) the app is there. A modal that waited for `ready` before drawing would have turned the boot
 * into a wait with a picture on it.
 *
 * THE SCENES ARE THE REEL'S OWN (`src/tour/tour.ts` says why, and why five). They are handed
 * `{ progress, active }` exactly as the reel hands them, and the only thing this surface changes is
 * `--sc-base`: one variable, and the whole drawing is half again as big.
 *
 * ONE CLOCK, IN THE HOST. The scenes have none (the contract in `src/landing/reel.ts`), so this
 * component owns the rAF that runs a slide's four seconds — the same division of labour as
 * `Reel.vue`, for the same reason: a pure scene can be asked what it looks like at `progress: 0.5`
 * without a browser.
 *
 * IT WALKS ITSELF TO THE LAST SLIDE AND STOPS THERE. A tour that advanced off its own final slide
 * would take the two buttons away from a reader who was reaching for them; one that never advanced at
 * all would be five slides most people never see past the first. Touching an arrow or a dot takes the
 * clock off auto for good — the reader is driving now.
 *
 * REDUCED MOTION IS A STOP, NOT A PAUSE: every scene is held at `progress: 1` (its full last frame,
 * which is what `beats.ts` clamping is for) and nothing advances by itself.
 */
import { computed, onBeforeUnmount, onMounted, ref } from "vue";
import { useT } from "../i18n/vue.js";
import { goTo } from "../mini/nav.js";
// The CODE list only: `scenes/index.ts` would pull the seven Websites scenes in as well, and this
// modal draws none of them.
import { CODE_SCENES } from "../landing/scenes/code/scenes.js";
import WordFace from "../landing/WordFace.vue";
import { stepSlide, tourSlides, type TourSlideId } from "./tour.js";

const { t } = useT();

const emit = defineEmits<{
  /** Closed by Escape, Skip, the backdrop, or Start — the caller remembers it was shown. */
  (e: "close"): void;
  /** Start: close, and put the cursor in the composer. A tour that ended on an idle page ended badly. */
  (e: "start"): void;
}>();

/** One sentence a slide, keyed — the tour is product UI and not marketing copy. */
const SENTENCES = computed<Record<TourSlideId, string>>(() => ({
  terminal: t("A real shell and a real filesystem, inside this tab."),
  files: t("Write a file, run it, and watch the page appear beside it."),
  git: t("Real Git — and the push goes through the companion on your Mac."),
  move: t("Carry the whole agent to another device with a QR code."),
  brains: t("Run a model on this device, or bring your own keys."),
}));

/** Resolved here rather than in `tour.ts`, which imports no component: that module is reached from
    `App.vue`'s top level, and anything it imports lands in the entry chunk (its header says so). */
const slides = tourSlides(CODE_SCENES);
const index = ref(0);
const elapsed = ref(0);
const reduced = ref(false);
/** Cleared the moment the reader touches an arrow or a dot, and never set again. */
const auto = ref(true);
const panel = ref<HTMLElement | null>(null);

/** A slide's turn is the reel's: four seconds of scene, then a beat to read the sentence. */
const SLIDE_MS = 4000;
const HOLD_MS = 900;

const slide = computed(() => slides[index.value]);
const progress = computed(() => (reduced.value ? 1 : Math.min(1, elapsed.value / SLIDE_MS)));
const last = computed(() => index.value === slides.length - 1);

let raf = 0;
let previous = 0;

function tick(now: number): void {
  raf = requestAnimationFrame(tick);
  const delta = previous === 0 ? 0 : Math.min(200, now - previous);
  previous = now;
  if (reduced.value) return;
  elapsed.value += delta;
  // It stops on the last slide: the two buttons there are what the tour is for.
  if (auto.value && !last.value && elapsed.value > SLIDE_MS + HOLD_MS) go(index.value + 1, true);
}

/** `keep` is the auto-advance saying so about itself; every other caller is a person driving. */
function go(to: number, keep = false): void {
  if (!keep) auto.value = false;
  index.value = stepSlide(to, 0, slides.length);
  elapsed.value = 0;
}

function step(delta: number): void {
  auto.value = false;
  index.value = stepSlide(index.value, delta, slides.length);
  elapsed.value = 0;
}

function close(): void {
  emit("close");
}

function start(): void {
  emit("start");
}

function features(): void {
  // A real navigation, not a new tab: the tour is over either way, and the reader asked for the list.
  emit("close");
  goTo("/features");
}

/**
 * The keys, taken at CAPTURE on the window.
 *
 * The app underneath has its own `keydown` listener — ⌘K opens the palette, Escape closes overlays —
 * and while a modal is over it those keys belong to the modal. Capture and `stopPropagation` are how
 * a dialog says that without either surface knowing about the other's handler.
 */
function onKey(event: KeyboardEvent): void {
  if (event.key === "Escape") {
    event.stopPropagation();
    event.preventDefault();
    close();
    return;
  }
  if (event.key === "ArrowRight" || event.key === "ArrowLeft") {
    event.stopPropagation();
    event.preventDefault();
    step(event.key === "ArrowRight" ? 1 : -1);
  }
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
  window.addEventListener("keydown", onKey, true);
  // The dialog takes the focus, so Tab stays in it and a screen reader starts here rather than in the
  // app booting behind.
  panel.value?.focus();
  raf = requestAnimationFrame(tick);
});

onBeforeUnmount(() => {
  if (raf !== 0) cancelAnimationFrame(raf);
  window.removeEventListener("keydown", onKey, true);
  media?.removeEventListener("change", onReduced);
});
</script>

<template>
  <div class="tour" role="presentation">
    <!-- The backdrop is a button so a click outside closes, and `aria-hidden` so it is not a second
         "close" in the reading order — Skip and Escape are the ones that are announced. -->
    <button type="button" class="tour-scrim" aria-hidden="true" tabindex="-1" @click="close()" />

    <div
      ref="panel"
      class="tour-panel"
      role="dialog"
      aria-modal="true"
      :aria-label="t('A tour of 00 Mini Code')"
      tabindex="-1"
    >
      <header class="tour-head">
        <!-- The wordmark's "00" is the face, as it is on the landing's seam and both half titles
             (`landing/WordFace.vue`). -->
        <p class="tour-mark"><WordFace /> Mini Code</p>
        <button type="button" class="tour-skip" @click="close()">{{ t("Skip") }}</button>
      </header>

      <div class="tour-stage" :aria-label="slide?.aria" role="group">
        <!-- The group's `aria` sentence is the description; the drawing under it is mock furniture —
             a fake `ls` listing, invented commit hashes. `Reel.vue` argues it at length (phase D). -->
        <component :is="slide.component" v-if="slide" aria-hidden="true" :progress="progress" :active="true" />
      </div>

      <p class="tour-line">{{ slide ? SENTENCES[slide.id] : "" }}</p>

      <footer class="tour-foot">
        <div class="tour-dots" role="group" :aria-label="t('A tour of 00 Mini Code')">
          <button
            v-for="(entry, i) in slides"
            :key="entry.id"
            type="button"
            class="tour-dot"
            :class="{ 'is-on': i === index }"
            :aria-current="i === index ? 'true' : undefined"
            :aria-label="SENTENCES[entry.id]"
            @click="go(i)"
          />
        </div>

        <div class="tour-keys">
          <button type="button" class="tour-arrow" :aria-label="t('Back')" @click="step(-1)">&larr;</button>
          <button type="button" class="tour-arrow" :aria-label="t('Next')" @click="step(1)">&rarr;</button>
        </div>
      </footer>

      <!-- The last slide's two doors. They are rendered on every slide and hidden until the last one
           rather than mounted there, so the panel does not change height under the reader's hands. -->
      <div class="tour-ends" :data-on="last ? 'yes' : 'no'">
        <button type="button" class="tour-start" @click="start()">{{ t("Start") }}</button>
        <button type="button" class="tour-more" @click="features()">{{ t("See all features") }}</button>
      </div>
    </div>
  </div>
</template>

<style scoped>
/* THE CODE PALETTE, scoped to the dialog — the same three variables the landing's Code half scopes
   (DESIGN.md, "The landing (split)"), so a scene mounted here names no colour and needs no variant.
   Near-black in BOTH themes, deliberately: this is the Code half's own ground, and the app behind it
   is dimmed to a backdrop either way. */
.tour {
  position: fixed;
  inset: 0;
  z-index: 80;
  display: grid;
  place-items: center;
  padding: 24px;
  --half-ground: #0f0f10;
  --half-ink: #ededef;
  --half-accent: #ff6a2a;
}
.tour-scrim {
  position: absolute;
  inset: 0;
  border: 0;
  padding: 0;
  background: rgba(6, 6, 7, 0.78);
  backdrop-filter: blur(3px);
  cursor: default;
}
.tour-panel {
  position: relative;
  display: flex;
  flex-direction: column;
  width: min(40rem, 100%);
  max-height: 100%;
  overflow-y: auto;
  border: 1px solid rgba(255, 255, 255, 0.09);
  border-radius: 18px;
  padding: 18px 22px 20px;
  background: var(--half-ground);
  color: var(--half-ink);
  font-family: var(--font-sans);
  box-shadow: 0 24px 70px rgba(0, 0, 0, 0.5);
  outline: none;
}
.tour-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
}
.tour-mark {
  display: flex;
  align-items: center;
  margin: 0;
  font: 500 11px/1.4 var(--font-mono);
  letter-spacing: 0.16em;
  text-transform: uppercase;
  opacity: 0.5;
}
/*
 * THE FACE IS BIGGER THAN CAP HEIGHT HERE, ON PURPOSE. Everywhere else the mark is 0.95 em, which
 * puts the 8 × 8 grid at the cap height of the type beside it; at this caption's 11 px that is an
 * eight-pixel face, one device pixel a cell, and a smudge rather than a mark. So it is set in pixels
 * and centred against the caps instead — the one place the `em` rule is worse than the thing it is
 * a rule about.
 */
.tour-mark :deep(.wordface) {
  width: 16px;
  height: 16px;
  vertical-align: baseline;
  margin-inline-end: 7px;
}
.tour-skip {
  border: 0;
  background: none;
  padding: 4px 2px;
  cursor: pointer;
  color: inherit;
  font: 500 12.5px/1.4 var(--font-sans);
  opacity: 0.6;
}
.tour-skip:hover {
  opacity: 1;
}
.tour-stage {
  display: grid;
  place-items: center;
  /* The one knob (`scenes/code/SceneFrame.vue`): every scene is `em`-based, so this is the whole of
     "the same scenes at a larger size". */
  --sc-base: 20px;
  /* The second half of the same host contract: a scene asks THIS box how wide it is, not the window.
     `scenes/code/Files.vue` is the one that asks — its three panes become two columns with the
     preview under them once the stage is narrow, which on the full-screen phone panel below is the
     difference between three readable columns and three unreadable ones. */
  container-type: inline-size;
  container-name: scene;
  min-height: 15rem;
  padding: 20px 0 8px;
}
.tour-line {
  margin: 4px 0 0;
  text-align: center;
  font-size: 17px;
  line-height: 1.5;
  letter-spacing: -0.01em;
  text-wrap: balance;
}
.tour-foot {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  margin-top: 16px;
}
.tour-dots {
  display: flex;
  gap: 7px;
}
.tour-dot {
  width: 7px;
  height: 7px;
  border: 0;
  border-radius: 50%;
  padding: 0;
  cursor: pointer;
  background: currentColor;
  opacity: 0.24;
  transition: opacity 0.16s ease-out;
}
.tour-dot.is-on,
.tour-dot:hover {
  background: var(--half-accent);
  opacity: 1;
}
.tour-keys {
  display: flex;
  gap: 6px;
}
.tour-arrow {
  width: 30px;
  height: 30px;
  border: 1px solid rgba(255, 255, 255, 0.12);
  border-radius: 8px;
  background: none;
  cursor: pointer;
  color: inherit;
  font-size: 14px;
  line-height: 1;
}
.tour-arrow:hover {
  border-color: var(--half-accent);
  color: var(--half-accent);
}
.tour-ends {
  display: flex;
  align-items: center;
  gap: 10px;
  margin-top: 14px;
  /* Reserved, not conditional: the panel must not jump when the reader reaches the last slide. */
  visibility: hidden;
  opacity: 0;
  transition: opacity 0.16s ease-out;
}
.tour-ends[data-on="yes"] {
  visibility: visible;
  opacity: 1;
}
.tour-start {
  border: 0;
  border-radius: 999px;
  padding: 9px 22px;
  cursor: pointer;
  background: var(--half-accent);
  color: var(--half-ground);
  font: 600 13.5px/1.4 var(--font-sans);
}
.tour-more {
  border: 0;
  background: none;
  padding: 9px 4px;
  cursor: pointer;
  color: inherit;
  font: 500 13px/1.4 var(--font-sans);
  opacity: 0.66;
}
.tour-more:hover {
  opacity: 1;
  text-decoration: underline;
}
.tour :focus-visible {
  outline: 2px solid var(--half-accent);
  outline-offset: 2px;
}

/* A phone gets a sheet, not a card floating in a margin it does not have. */
@media (max-width: 560px) {
  .tour {
    padding: 0;
  }
  .tour-panel {
    width: 100%;
    height: 100%;
    max-height: none;
    border: 0;
    border-radius: 0;
    padding: 16px 18px calc(20px + env(safe-area-inset-bottom));
  }
  .tour-stage {
    --sc-base: 16px;
    min-height: 0;
    flex: 1 1 auto;
  }
}
@media (prefers-reduced-motion: reduce) {
  .tour-dot,
  .tour-ends {
    transition: none;
  }
}
</style>
