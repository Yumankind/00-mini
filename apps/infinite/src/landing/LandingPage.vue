<script setup lang="ts">
/**
 * THE LANDING — one promise, two doors, and then the Websites story.
 *
 * ── WHAT CHANGED ───────────────────────────────────────────────────────────────────────────────
 *
 * The split hero is gone (`PromiseHero.vue` says why at length). The page now opens on the site's
 * header (`SiteBar.vue`), then the promise as the page's visible `<h1>`, then the two audience cards,
 * then the story. With no seam there is nothing to hand over, so the page has no hand-off number any
 * more: what is left of the scroll machinery is the name badge (`hero-scroll.ts::tagShown`) and the
 * bands' own figures (`bandProgress`).
 *
 * THE COLOURS ARE THE SITE'S ONE SYSTEM (`mini-site.css`): the neutral base for the page and the
 * header, coral for everything in the Websites story (it is that product's story), orange for the
 * closing Code band. No colour is named in this file's markup.
 *
 * WHY IT SCROLLS ITSELF (unchanged). `src/style.css` locks `html, body, #app` to the viewport with
 * `overflow: hidden`, because the app is a shell whose regions scroll and an iOS home-screen install
 * must not rubber-band. A marketing page needs the opposite, and mutating the document's overflow
 * from a component would be one screen reaching into another's rules — so the page is its own scroll
 * container, and what the scroll listener reads is `scrollTop` of THIS element.
 *
 * THE REVEALS ARE CSS where the browser has scroll timelines (`animation-timeline: view()`, behind
 * `@supports`) and an IntersectionObserver where it does not; under `prefers-reduced-motion` the
 * bands are simply there and each figure holds one late frame.
 */
import { onBeforeUnmount, onMounted, ref, type Component } from "vue";
import "./mini-site.css";
import SiteBar from "./SiteBar.vue";
import PromiseHero from "./PromiseHero.vue";
import ScrollTag from "./ScrollTag.vue";
import EmbedSection from "./EmbedSection.vue";
import ChatShowcase from "./ChatShowcase.vue";
import ProvidersStrip from "./ProvidersStrip.vue";
import LandingFooter from "./LandingFooter.vue";
import { FAQ, LANDING_SECTIONS } from "./sections.js";
import { WEB_SCENES } from "./scenes/index.js";
import { bandProgress, tagShown } from "./hero-scroll.js";
import { footnoteFor, probeRegistry, registryLive } from "./registry-live.js";
import { goTo } from "../mini/nav.js";

const root = ref<HTMLElement | null>(null);
/** The fixed name badge: up once the hero has scrolled away (`hero-scroll.ts`). */
const tagUp = ref(false);

let observer: IntersectionObserver | null = null;
let detach: (() => void) | null = null;

/** The story's bands, minus the two with a component of their own — `install` is `EmbedSection` and
    `anywhere` is `ProvidersStrip`, both mounted below in the `placement` slot so the order on the
    page is the order in `LANDING_SECTIONS`. The page and the agent's map read one list either way,
    so an anchor cannot exist in one and not the other. */
const OWN_COMPONENT = new Set(["anywhere", "install"]);
const bands = LANDING_SECTIONS.filter((s) => !OWN_COMPONENT.has(s.id));

/** `#faq`'s rows, in the order they are asked (`sections.ts`). */
const faq = FAQ;
/** A link out of the page opens in its own tab and carries `noopener`; `#anchor` and `/features` do not. */
function offSite(href: string): boolean {
  return href.startsWith("http");
}

/**
 * THE TAG IS A DOOR BACK TO THE TOP. The scroller is this element and not the window, so the tag
 * emits and the page — which owns the ref — does the scrolling. No `behavior` is passed on purpose:
 * `.landing` declares `scroll-behavior: smooth` and reverts it under reduced motion, so the
 * stylesheet stays the one place that decides whether this page animates.
 */
function toTop(): void {
  root.value?.scrollTo({ top: 0 });
}

function noteFor(band: (typeof bands)[number]): string | undefined {
  return footnoteFor(band, registryLive.value);
}
/** The `#anywhere` band's own words, out of the same list (`sections.ts`) rather than typed into the strip. */
const anywhere = LANDING_SECTIONS.find((s) => s.id === "anywhere")!;
const anywhereHeading = `${anywhere.title}.`;

/**
 * THE BAND'S FIGURE IS THE REEL'S SCENE, AT THE READER'S OWN SPEED (phase C). `#corner` … `#install`
 * are the Websites reel's seven scenes in the same order, and a band's figure is the SAME COMPONENT
 * the hero card loops, driven by `bandProgress` instead of by the clock.
 */
const SCENE_BY_BAND: Record<string, Component | undefined> = Object.fromEntries(
  WEB_SCENES.map((scene) => [scene.id, scene.component]),
);
/** The scene's aria sentence, so a band's figure is described the same way in both places. */
const ARIA_BY_BAND: Record<string, string | undefined> = Object.fromEntries(
  WEB_SCENES.map((scene) => [scene.id, scene.aria]),
);

/** Where each band's scene is, 0..1, updated in the one rAF-throttled measure below. */
const bandAt = ref<Record<string, number>>({});
function sceneAtBand(id: string): number {
  return bandAt.value[id] ?? 0;
}

onMounted(() => {
  const scroller = root.value;
  if (!scroller) return;
  const reduced = window.matchMedia?.("(prefers-reduced-motion: reduce)").matches ?? false;

  let queued = false;
  /**
   * REDUCED MOTION IS A STILL, NOT A ZERO. Every scene is a pure function of its progress, and at 0
   * most of them have not started. So the bands hold ONE FRAME, late enough that the scene has
   * happened — the same choice the hero's reel makes when it stops on scene one rather than nothing.
   */
  const STILL = 0.82;
  const measure = (): void => {
    queued = false;
    const vh = scroller.clientHeight;
    const hero = scroller.querySelector(".hero");
    tagUp.value = tagShown(hero?.getBoundingClientRect().bottom ?? vh, tagUp.value);
    const next: Record<string, number> = {};
    for (const band of bands) {
      if (!SCENE_BY_BAND[band.id]) continue;
      const el = scroller.querySelector(`#${band.id}`);
      next[band.id] = reduced ? STILL : bandProgress(el?.getBoundingClientRect().top ?? vh, vh);
    }
    bandAt.value = next;
  };
  const onScroll = (): void => {
    if (queued) return;
    queued = true;
    requestAnimationFrame(measure);
  };
  scroller.addEventListener("scroll", onScroll, { passive: true });
  window.addEventListener("resize", onScroll, { passive: true });
  measure();

  // ── the reveals ───────────────────────────────────────────────────────────────────────────────
  const targets = [...scroller.querySelectorAll("[data-reveal]")];
  const supported = typeof CSS !== "undefined" && CSS.supports?.("animation-timeline: view()");
  if (reduced || supported || typeof IntersectionObserver === "undefined") {
    if (!supported || reduced) for (const el of targets) el.classList.add("is-in");
  } else {
    observer = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          // Intersecting, or already scrolled past — an anchor landing (`/#install`) puts half the
          // page above the fold, and an element that was never on screen never gets a callback.
          if (entry.isIntersecting || entry.boundingClientRect.top < 0) {
            entry.target.classList.add("is-in");
            observer?.unobserve(entry.target);
          }
        }
      },
      { rootMargin: "0px 0px -10% 0px", threshold: 0.05 },
    );
    for (const el of targets) observer.observe(el);
  }

  // One request, after the first frame, never on the way to it (`registry-live.ts`).
  requestAnimationFrame(() => void probeRegistry());

  detach = () => {
    scroller.removeEventListener("scroll", onScroll);
    window.removeEventListener("resize", onScroll);
  };
});

onBeforeUnmount(() => {
  observer?.disconnect();
  detach?.();
});
</script>

<template>
  <!--
    THE LANDING IS ENGLISH ON PURPOSE, so it is left to right on purpose too. Choosing
    Arabic in the app puts `dir="rtl"` on `<html>`, and an English page under that gets its full
    stops moved to the wrong end of every sentence — so this one element says which way it runs.
  -->
  <div ref="root" class="landing" dir="ltr">
    <!-- The name badge, fixed, out of the flow, and the first tab stop once it is up (`ScrollTag.vue`). -->
    <ScrollTag :shown="tagUp" @top="toTop" />
    <SiteBar current="home" />
    <!-- The page's one h1 is the promise, inside the hero (it replaced the visually hidden one). -->
    <PromiseHero />

    <main class="story mini-web mini-on-page">
      <template v-for="band in bands" :key="band.id">
        <!-- The closing band is Mini Code's one line, in its own frame: a door to the other product. -->
        <section v-if="band.id === 'code'" :id="band.id" class="story-band story-band-code mini-code" data-reveal>
          <div class="story-inner">
            <h2 class="story-title">{{ band.title }}</h2>
            <p class="story-line">{{ band.summary }}</p>
            <button type="button" class="story-cta mini-btn mini-btn-accent" @click="goTo('/app?tour')">Open Mini Code</button>
          </div>
        </section>

        <!--
          `#faq` — native `<details>` rows: they open with Enter and Space, they
          are reachable by Tab, and they need no script at all. Each answer is a labelled region
          carrying its own question.
        -->
        <section v-else-if="band.id === 'faq'" :id="band.id" class="story-band" data-reveal>
          <div class="story-inner">
            <h2 class="story-title">{{ band.title }}</h2>
            <p class="story-line">{{ band.summary }}</p>
            <div class="faq-rows">
              <details v-for="item in faq" :key="item.q" class="faq-row">
                <summary class="faq-q">{{ item.q }}</summary>
                <div class="faq-a" role="region" :aria-label="item.q">
                  <p class="faq-text">{{ item.a }}</p>
                  <p v-if="item.links" class="faq-links">
                    <a
                      v-for="link in item.links"
                      :key="link.href"
                      class="faq-link"
                      :href="link.href"
                      :target="offSite(link.href) ? '_blank' : undefined"
                      :rel="offSite(link.href) ? 'noopener noreferrer' : undefined"
                      >{{ link.label }}</a
                    >
                  </p>
                </div>
              </details>
            </div>
          </div>
        </section>

        <!--
          `#guide` (2026-09-27) — what the chat does, four spotlights with a moving figure each and the
          rest as tiles. It has no reel scene of its own: the figures are several, each measured on its
          own position, so the showcase drives them itself (`ChatShowcase.vue` says why).
        -->
        <section v-else-if="band.id === 'guide'" :id="band.id" class="story-band" data-reveal>
          <div class="story-inner story-inner-wide">
            <h2 class="story-title">{{ band.title }}</h2>
            <p class="story-line">{{ band.summary }}</p>
            <ChatShowcase />
          </div>
        </section>

        <section v-else :id="band.id" class="story-band" data-reveal>
          <div class="story-inner">
            <h2 class="story-title">{{ band.title }}</h2>
            <p class="story-line">{{ band.summary }}</p>
            <!-- THE FOOTNOTE, WHERE THERE IS ONE (phase D): under the line and above the picture. -->
            <p v-if="noteFor(band)" class="story-note">{{ noteFor(band) }}</p>
            <!--
              THE FIGURE IS THE REEL'S OWN SCENE, played by the scroll (`bandProgress`). `role="group"`
              with the scene's own aria sentence; the drawing under it is hidden from assistive tech.
            -->
            <div
              v-if="SCENE_BY_BAND[band.id]"
              class="story-figure"
              role="group"
              :aria-label="ARIA_BY_BAND[band.id]"
              :style="{ '--scene-progress': sceneAtBand(band.id) }"
            >
              <component
                :is="SCENE_BY_BAND[band.id]"
                aria-hidden="true"
                :progress="sceneAtBand(band.id)"
                :active="true"
              />
            </div>
          </div>
        </section>

        <!-- `#anywhere` sits between the placement band and the snippet: it answers "will this work on
             MY site?" one line before the reader is handed the tag. -->
        <section v-if="band.id === 'placement'" id="anywhere" class="story-band" data-reveal>
          <div class="story-inner">
            <ProvidersStrip :heading="anywhereHeading" :sentence="anywhere.summary" />
          </div>
        </section>

        <!-- `#install` is the minted-snippet block: the tag it hands out is real, and there is one of it. -->
        <EmbedSection v-if="band.id === 'placement'" class="story-band story-band-install" />
      </template>
    </main>

    <LandingFooter />
  </div>
</template>

<style>
/* ══ THE PAGE ═══════════════════════════════════════════════════════════════════════════════════
   Unscoped, every selector prefixed: the hero, the reel and the bands are separate components, and
   a scoped rule would stop at this file's own markup. */
.landing {
  height: 100%;
  overflow-y: auto;
  overscroll-behavior-y: contain;
  scroll-behavior: smooth;
  background: var(--mini-bg);
  color: var(--mini-ink);
  font-family: var(--font-sans);
}
@media (prefers-reduced-motion: reduce) {
  .landing {
    scroll-behavior: auto;
  }
}
/* ══ THE BUBBLE ═════════════════════════════════════════════════════════════════════════════════
 *
 * ── THE FILL IS THE ACCENT, AND THAT IS THE WHOLE CORRECTION ───────────────────────────────────
 *
 * For one round the bubble was the half's GROUND lifted 4.5 % towards its ink, which is what a card
 * is: on warm paper it is a slightly whiter rectangle, and nothing about it says a message. A modern
 * messaging bubble is FILLED — the sent side of every transcript ever drawn — so this one is the
 * half's coral with `--half-on-accent` on it. Measured: `#f0555f` behind `#1a1614` is **5.28:1**,
 * and it is the same 5.28:1 in dark, because neither of those two values moves with the theme (the
 * dark block above redefines the ground, the ink and the accent-as-TEXT, and deliberately not
 * these). The lifted-paper alternative passes too, in both themes and by more — it is simply not a
 * bubble, and it is the thing that was rejected.
 *
 * The coral was a status dot on the sender's plate until this round. It is not both: two corals a
 * centimetre apart make the smaller one a smudge, so the dot is gone and the bubble is the accent on
 * this half's title. The calls under the reel are still coral, one step down the page and at a fifth
 * of the area — a title is allowed to be the loudest thing in its own block.
 *
 * ── EVERY LENGTH IS `em`, WHICH IS WHY THERE IS ONE RULE AND NOT TWO ───────────────────────────
 *
 * The same declarations draw a 43 px bubble in a display heading and a 13 px one in a fixed tag.
 * `display: inline-block` is what puts the cap height on the title's baseline for nothing: an
 * inline-block's baseline IS its last line box's baseline, so the two sit on one line with no magic
 * number to keep in step with the type. The padding is deliberately tight top and bottom — a bubble
 * with a comfortable transcript's padding in a 44 px heading is a coral slab.
 */
.split-bubble {
  --tail-w: 0.34em;
  --tail-h: 0.24em;
  position: relative;
  display: inline-block;
  border-radius: 18px;
  background: var(--half-accent);
  color: var(--half-on-accent);
  padding: 0.05em 0.36em 0.11em;
  /* The two words never break apart; the SPACE before the span (in the template) is the only break
     opportunity, so on a narrow screen the bubble drops whole to its own line under "[face] Mini". */
  white-space: nowrap;
  /* The title runs at -0.03em. Inside a filled pill that is one notch too tight to read, and the
     bubble is the one place on the half where the ink is light on a colour. */
  letter-spacing: -0.01em;
}
/*
 * The 1 px overlap is not a rounding error, it is the fix for one: at fractional zoom the tail's top
 * edge and the bubble's bottom edge land on different device pixels and a hairline of the ground
 * shows between them.
 */
.split-bubble::after {
  content: "";
  position: absolute;
  /* Tucked under the rounded corner rather than at x = 0: at 0 a triangle hangs off a curve in
     mid-air; a third of an em in, its square corner meets the bubble's body where the curve has
     already turned back to a straight edge. */
  inset-inline-start: 0.3em;
  bottom: calc(1px - var(--tail-h));
  width: var(--tail-w);
  height: var(--tail-h);
  background: var(--half-accent);
  clip-path: polygon(0 0, 100% 0, 0 100%);
}
/*
 * THE ONE MOTION, carried over unchanged from the round before and moved onto the bubble alone: a
 * 160 ms fade-and-rise on mount, the hero's own ease-out, which is what a message arriving looks
 * like. The heading it sits in does not move. It is keyed to the HERO's copy and not to the shared
 * class, because the tag's copy has a fade of its own and a bubble that rose again every time the
 * tag appeared would be two motions on one pill.
 */
@keyframes split-bubble-in {
  from {
    opacity: 0;
    transform: translateY(6px);
  }
  to {
    opacity: 1;
    transform: none;
  }
}
/* At tag size the `em` lengths come out at four pixels of side padding, which is a colour swatch
   rather than a bubble; and 18 px on a 17 px-tall box is a full pill already, so it is said as one. */
.split-bubble-sm {
  border-radius: 999px;
  padding-inline: 0.55em;
}
/* ══ THE TAG THAT SCROLLS WITH YOU ══════════════════════════════════════════════════════════════
 *
 * `position: fixed` IN BOTH STATES, which is the rule this round inherits: the jitter of 2026-09-12
 * was a viewport of markup leaving the flow under a moving thumb, and a badge that took part in the
 * layout — or that a `v-if` added to it — would be that bug in miniature. It is out of flow before
 * it is visible and after, so the document is exactly as tall with it as without.
 *
 * Hidden it is `visibility: hidden` and not `opacity: 0` alone, so nothing can be clicked through a
 * pill nobody can see; `inert` and `aria-hidden` come from the component. And it keeps its PLAIN
 * label while it is down — `[face] Mini`, the seam's own words — so the fade never crossfades two
 * different sentences at the boundary.
 */
.landing-tag {
  position: fixed;
  z-index: 20;
  /* The phone's status bar and the Mac's rounded corners both live in `env()`; the fallback is the
     bare inset, because a browser without the variable is a browser with no notch to clear. */
  top: calc(12px + env(safe-area-inset-top, 0px));
  inset-inline-start: calc(16px + env(safe-area-inset-left, 0px));
  margin: 0;
  border: 1px solid color-mix(in srgb, var(--half-ink) 16%, transparent);
  border-radius: 999px;
  background: var(--half-ground);
  color: var(--half-ink);
  padding: 5px 13px 6px;
  cursor: pointer;
  font: 600 13px/1.35 var(--font-sans);
  letter-spacing: 0.02em;
  white-space: nowrap;
  /* One soft shadow, because the pill floats over bands of three different grounds and a hairline
     alone disappears over the dark closing band. */
  box-shadow: 0 2px 14px rgba(0, 0, 0, 0.1);
  visibility: hidden;
  opacity: 0;
  transform: translateY(-6px);
  transition:
    opacity 0.16s ease-out,
    transform 0.16s ease-out,
    visibility 0s linear 0.16s;
}
.landing-tag[data-shown="yes"] {
  visibility: visible;
  opacity: 1;
  transform: none;
  transition-delay: 0s;
}
.landing-tag:focus-visible {
  outline: 2px solid var(--half-accent);
  outline-offset: 3px;
}
/* On the phone it is centred at the top, where a title bar goes and where no thumb rests. */
@media (max-width: 899px) {
  .landing-tag {
    inset-inline-start: 50%;
    transform: translate(-50%, -6px);
  }
  .landing-tag[data-shown="yes"] {
    transform: translateX(-50%);
  }
}
@media (prefers-reduced-motion: reduce) {
  .landing-tag {
    transition: none;
  }
}

/* ══ THE REEL ═══════════════════════════════════════════════════════════════════════════════════ */
.reel {
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 16px;
  min-height: 0;
  width: 100%;
}
/**
 * Two declarations, and each answers a different half of what that screenshot showed. At 393 × 852
 * the `files` scene measured **276.7 px inside a 250.7 px stage** and the 26 px that did not fit
 * were painted straight over the caption, the dots and the call below it — because a grid with
 * `place-items: center` overflows SYMMETRICALLY and nothing said it could not.
 *
 * · `overflow: hidden` makes the stage the edge of the picture. It is the belt: no scene can ever
 *   print on the caption again, whatever a later builder adds to one. The braces is that the stage
 *   is given a height on the phone and `--sc-base` is chosen so the tallest scene FITS inside it
 *   (see the stacked block at the end of this sheet) — clipping is the thing that must never
 *   actually happen, not the thing that is relied on.
 * · `container-type: inline-size` + `container-name: scene` makes the stage the box a scene asks
 *   about. `scenes/code/Files.vue` is the one that needs it: its three panes become two columns with
 *   the preview under them on a narrow stage, and asking the VIEWPORT about that was wrong twice —
 *   the same scene is also mounted in the tour's panel (which declares the same container), and a
 *   half is not the window. The host names the container the way the host sets `--sc-base`.
 *
 * Block size is untouched by the containment (`inline-size` contains one axis), so the desktop's
 * constant-height numbers are the same numbers.
 */
.reel-stage {
  position: relative;
  flex: 1 1 auto;
  display: grid;
  place-items: center;
  width: 100%;
  min-height: 0;
  overflow: hidden;
  container-type: inline-size;
  container-name: scene;
}
.reel-layer {
  grid-area: 1 / 1;
  width: 100%;
  max-width: 26rem;
  transition: opacity 0.12s linear;
}
@media (prefers-reduced-motion: reduce) {
  .reel-layer {
    transition: none;
  }
}
.reel-stage-inner {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 10px;
  text-align: center;
}
.reel-word {
  margin: 0;
  font: 600 clamp(30px, 4.4vw, 56px) / 1 var(--font-sans);
  letter-spacing: -0.04em;
  color: var(--half-accent);
}
.reel-mono {
  margin: 0;
  font: 400 11.5px/1.5 var(--font-mono);
  letter-spacing: 0.04em;
  opacity: 0.66;
}
.reel-caption {
  flex: none;
  margin: 0;
  max-width: 24rem;
  text-align: center;
  font-size: 13px;
  line-height: 1.55;
  opacity: 0.78;
}
.reel-dots {
  flex: none;
  display: flex;
  gap: 7px;
}
.reel-dot {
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
.reel-dot.is-on,
.reel-dot:hover {
  opacity: 1;
  background: var(--half-accent);
}

/* ── the placeholder scenes ──────────────────────────────────────────────────────────────────────
   One vocabulary of small parts, so fourteen scene files stay a dozen lines each and phase B and C
   can throw any of them away without taking a stylesheet with it. */
.reel-twig {
  display: block;
  height: 6px;
  margin: 5px 0;
  border-radius: 3px;
  background: currentColor;
  opacity: 0.22;
}
/* The seven CODE scenes carry their OWN scoped CSS (`scenes/code/SceneFrame.vue` and each scene
   beside it), because they are mounted by two surfaces — this reel and the tour's modal
   (`src/tour/TourModal.vue`) — and a vocabulary of global classes would have to be defined
   identically by both for ever. What is left here is the vocabulary the WEBSITES placeholders
   still read. */
/* ── the Websites reel's seven scenes (phase C) ───────────────────────────────────────────────
   Every rule below is inside a scene component's markup and names NO colour of its own: the half
   scopes `--half-ground`, `--half-ink`, `--half-accent` and `--half-warm`, so the same scene reads
   correctly in the hero's right half and again, at full width, inside a story band. */
.reel-wide {
  width: 100%;
}

/* 1 · the corner, and 6 · placement: a frame of the real demo (`scenes/web/ShopFrame.vue`) ──────
   Studio Vela's own palette, copied from `src/demo/StudioVela.vue`'s `--vela-*`, and the `--half-*`
   names re-scoped inside it so the widget drawn over the page takes the SHOP's accent, as the real
   widget does. `data-dark` is Studio Vela's own dark palette (the Placement scene's "dark" beat). */
.reel-shop {
  --shop-paper: #fbf9f4;
  --shop-ink: #23262a;
  --shop-dim: #5f656c;
  --shop-line: #e2ddd2;
  --shop-teal: #16665f;
  --half-ground: var(--shop-paper);
  --half-ink: var(--shop-ink);
  --half-accent: var(--shop-teal);
  --half-on-accent: #ffffff;
  position: relative;
  width: 100%;
  min-height: 196px;
  padding: 0 12px 12px;
  border: 1px solid color-mix(in srgb, var(--shop-ink) 14%, transparent);
  border-radius: 12px;
  background: var(--shop-paper);
  color: var(--shop-ink);
  text-align: start;
  overflow: hidden;
  transition:
    background 0.24s ease-out,
    color 0.24s ease-out;
}
.reel-shop[data-dark="yes"] {
  --shop-paper: #14171a;
  --shop-ink: #eae6dd;
  --shop-dim: #a1a7ae;
  --shop-line: #2b3034;
  --shop-teal: #4fbfae;
  --half-on-accent: #0f1716;
}
.reel-shop-head {
  display: flex;
  align-items: baseline;
  gap: 10px;
  padding: 9px 0 8px;
  border-bottom: 1px solid var(--shop-line);
}
.reel-shop-name {
  font: 400 13px/1.1 "Iowan Old Style", "Palatino Linotype", Palatino, Georgia, serif;
  white-space: nowrap;
}
.reel-shop-nav {
  display: flex;
  gap: 8px;
  margin-inline-start: auto;
  min-width: 0;
  overflow: hidden;
  color: var(--shop-dim);
  font: 400 9px/1.2 var(--font-sans);
  white-space: nowrap;
}
.reel-shop-body {
  display: flex;
  gap: 11px;
  padding-top: 11px;
}
/* The `width`/`height` attributes hold the box before it loads; these only say it must not flex. */
.reel-shop-shot {
  flex: none;
  width: 64px;
  height: 80px;
  object-fit: cover;
  border-radius: 4px;
}
.reel-shop-say {
  flex: 1 1 auto;
  min-width: 0;
  display: flex;
  flex-direction: column;
  align-items: flex-start;
  gap: 6px;
}
.reel-shop-h1 {
  margin: 0;
  font: 400 14px/1.18 "Iowan Old Style", "Palatino Linotype", Palatino, Georgia, serif;
}
.reel-shop-line {
  margin: 0;
  border-radius: 3px;
  padding: 1px 3px;
  margin-inline-start: -3px;
  color: var(--shop-dim);
  font: 400 10px/1.35 var(--font-sans);
  transition: background 0.2s ease-out;
}
/* The line the answer came from, lit as the answer lands. */
.reel-shop-line.is-lit {
  background: color-mix(in srgb, var(--half-warm, #ecc36b) 60%, transparent);
  color: var(--shop-ink);
}
.reel-shop-cta {
  border-radius: 999px;
  padding: 3px 9px;
  background: var(--shop-teal);
  color: var(--half-on-accent);
  font: 600 9px/1.4 var(--font-sans);
}
/* 54 %, not 62: at the wider size the panel covered the PAGE LINE the answer comes out of, and the
   whole point of the scene is that a reader sees both at once. Found in the live pass. */
.reel-panel {
  position: absolute;
  inset-inline-end: 10px;
  bottom: 44px;
  width: 54%;
  max-width: 13.5rem;
  border-radius: 12px;
  border: 1px solid color-mix(in srgb, currentColor 16%, transparent);
  background: var(--half-ground);
  box-shadow: 0 12px 40px rgb(0 0 0 / 18%);
  transform-origin: bottom right;
  overflow: hidden;
}
.reel-panel-head {
  display: flex;
  align-items: center;
  gap: 7px;
  padding: 7px 9px;
  border-bottom: 1px solid color-mix(in srgb, currentColor 12%, transparent);
}
.reel-panel-face {
  display: flex;
  gap: 3px;
  align-items: center;
  padding: 4px 3px;
  border-radius: 5px;
  background: var(--half-accent);
}
.reel-panel-face i {
  width: 3px;
  height: 6px;
  border-radius: 1px;
  background: var(--half-ground);
}
.reel-panel-face[data-think="yes"] i:last-child {
  height: 3px;
}
.reel-panel-title {
  font: 600 11px/1.3 var(--font-sans);
}
.reel-panel-body {
  display: flex;
  flex-direction: column;
  gap: 6px;
  padding: 9px;
  min-height: 62px;
}
.reel-bubble {
  margin: 0;
  max-width: 92%;
  border-radius: 10px;
  padding: 5px 9px;
  font: 400 11px/1.45 var(--font-sans);
}
.reel-bubble-me {
  align-self: flex-end;
  background: color-mix(in srgb, currentColor 12%, transparent);
}
.reel-bubble-them {
  align-self: flex-start;
  background: color-mix(in srgb, var(--half-accent) 16%, transparent);
}
.reel-dots-row {
  display: flex;
  gap: 3px;
  align-items: center;
}
.reel-dots-row i {
  width: 4px;
  height: 4px;
  border-radius: 50%;
  background: currentColor;
  opacity: 0.5;
}
.reel-launcher {
  position: absolute;
  inset-inline-end: 10px;
  bottom: 10px;
  display: flex;
  align-items: center;
  gap: 6px;
  border-radius: 999px;
  padding: 5px 12px;
  background: var(--half-accent);
  color: var(--half-on-accent, var(--half-ground));
  font: 600 11.5px/1.4 var(--font-sans);
  transform-origin: bottom right;
}
.reel-launcher i {
  width: 7px;
  height: 7px;
  border-radius: 50%;
  background: currentColor;
}

/* 2 · the owner's view ─────────────────────────────────────────────────────────────────────── */
.reel-owner {
  width: 100%;
  max-width: 19rem;
  margin: 0 auto;
  text-align: start;
}
.reel-owner-head {
  display: flex;
  align-items: center;
  gap: 7px;
  margin: 0 0 12px;
  font: 500 11.5px/1.4 var(--font-mono);
}
.reel-owner-now {
  color: var(--half-accent-text, var(--half-accent));
}
.reel-live-dot {
  width: 7px;
  height: 7px;
  border-radius: 50%;
  background: var(--half-accent);
}
.reel-owner-row {
  display: flex;
  align-items: center;
  gap: 9px;
  padding: 6px 8px;
  border-radius: 9px;
  font-size: 12px;
}
.reel-owner-row.is-live {
  background: color-mix(in srgb, currentColor 8%, transparent);
}
.reel-owner-face {
  flex: none;
  width: 22px;
  height: 22px;
}
.reel-owner-who {
  min-width: 0;
  display: flex;
  flex-direction: column;
  gap: 1px;
}
.reel-owner-who b {
  font-weight: 500;
}
.reel-owner-who em {
  font: 400 10px/1.3 var(--font-mono);
  font-style: normal;
  opacity: 0.55;
}
.reel-owner-badge {
  margin-inline-start: auto;
  border-radius: 999px;
  padding: 1px 7px;
  background: var(--half-accent);
  color: var(--half-on-accent, var(--half-ground));
  font: 600 9.5px/1.6 var(--font-sans);
}
.reel-owner-age {
  margin-inline-start: auto;
  font: 400 10px/1.3 var(--font-mono);
  opacity: 0.45;
}

/* 3 · the journey ──────────────────────────────────────────────────────────────────────────── */
.reel-journey {
  position: relative;
  width: 100%;
  max-width: 21rem;
  margin: 0 auto;
  padding: 0 0 0 4px;
  list-style: none;
  text-align: start;
}
.reel-journey-spine {
  position: absolute;
  inset-inline-start: 7px;
  top: 12px;
  width: 1px;
  background: currentColor;
  opacity: 0.2;
}
.reel-journey li {
  position: relative;
  display: flex;
  align-items: center;
  gap: 10px;
  padding: 7px 0;
  font-size: 12.5px;
}
.reel-journey-dot {
  z-index: 1;
  width: 7px;
  height: 7px;
  border-radius: 50%;
  background: currentColor;
  opacity: 0.4;
  outline: 3px solid var(--half-ground);
}
.reel-journey li.is-bad {
  color: var(--half-accent);
}
.reel-journey li.is-bad .reel-journey-dot {
  background: var(--half-accent);
  opacity: 1;
  /* One flash as it lands, then the row's own red. `--flash` is set by the scene, not by a keyframe:
     the reel owns the clock (`src/landing/reel.ts`) and a CSS animation here would be a second one. */
  box-shadow: 0 0 0 calc(var(--flash, 0) * 7px) color-mix(in srgb, var(--half-accent) 30%, transparent);
}
.reel-journey-t {
  flex: none;
  width: 2.2rem;
  font: 400 10.5px/1.4 var(--font-mono);
  opacity: 0.5;
}
.reel-journey-what {
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

/* 4 · needs a person ───────────────────────────────────────────────────────────────────────── */
.reel-lead {
  display: flex;
  flex-direction: column;
  gap: 7px;
  width: 100%;
  max-width: 18rem;
  margin: 0 auto;
  text-align: start;
}
.reel-lead-form {
  display: flex;
  flex-direction: column;
  gap: 6px;
  padding: 9px;
  border: 1px solid color-mix(in srgb, currentColor 16%, transparent);
  border-radius: 10px;
}
.reel-field {
  display: flex;
  align-items: baseline;
  gap: 7px;
  border-bottom: 1px solid color-mix(in srgb, currentColor 14%, transparent);
  padding-bottom: 3px;
}
.reel-field b {
  flex: none;
  width: 3.1rem;
  font: 500 10px/1.5 var(--font-sans);
  opacity: 0.6;
}
.reel-field em {
  font: 400 11px/1.5 var(--font-mono);
  font-style: normal;
  min-height: 1.5em;
}
.reel-field.is-empty em {
  opacity: 0.35;
}
.reel-caret {
  display: inline-block;
  width: 1px;
  height: 0.95em;
  margin-inline-start: 1px;
  vertical-align: -0.12em;
  background: var(--half-accent);
}
.reel-field-send {
  align-self: flex-end;
  border-radius: 999px;
  padding: 3px 12px;
  background: color-mix(in srgb, currentColor 14%, transparent);
  font: 600 10.5px/1.5 var(--font-sans);
  transition: background 0.16s ease-out;
}
.reel-field-send.is-on {
  background: var(--half-accent);
  color: var(--half-ground);
}
.reel-lead-toast {
  margin: 4px 0 0;
  border-radius: 9px;
  padding: 7px 10px;
  background: var(--half-accent);
  color: var(--half-ground);
  font: 600 10.5px/1.4 var(--font-sans);
}

.reel-faces {
  display: grid;
  grid-template-columns: repeat(6, minmax(0, 1fr));
  justify-items: center;
  align-items: center;
  gap: 0.6em;
  width: 100%;
  /* Six faces and five gaps, exactly: 6 × 4em + 5 × 0.6em. */
  max-width: 27em;
  margin: 0 auto;
}
.reel-faces-cell {
  display: grid;
  place-items: center;
  width: 100%;
  /* 56 px at the half's own 14 px font size, and it SHRINKS below that rather than overflowing: the
     reel stage is narrower than this row inside a half-width pane, and a scene that spills sideways
     is a page that scrolls sideways. */
  max-width: 4em;
  aspect-ratio: 1;
}
.reel-face-art {
  display: block;
  width: 100%;
  height: 100%;
}
/* Two rows of three on a phone. Five across and one under them is not a row of faces, it is a row of
   faces with an accident at the end, so the break is explicit rather than left to `flex-wrap`. */
@media (max-width: 480px) {
  .reel-faces {
    grid-template-columns: repeat(3, minmax(0, 1fr));
    max-width: 13.2em;
    row-gap: 0.9em;
  }
}

/* 6 · placement: the pill walks over the shop frame above ─────────────────────────────────────── */
.reel-place-pill {
  position: absolute;
  border-radius: 999px;
  background: var(--half-accent);
  box-shadow: 0 4px 14px rgb(0 0 0 / 18%);
  transition:
    left 0.28s ease-out,
    top 0.28s ease-out,
    width 0.28s ease-out,
    height 0.28s ease-out,
    border-radius 0.28s ease-out;
}
.reel-place-pill.is-drawer {
  border-radius: 12px 0 0 12px;
}
.reel-place-label {
  margin-top: 10px;
}
@media (prefers-reduced-motion: reduce) {
  /* `.reel-faces-cell` was in this list while it was a tile that lifted on the beat. It has no
     transition to switch off now: the faces are real renderers and each one stops itself under this
     same query (`PixelFace.vue` shows frame zero, `BloubAvatar.vue` freezes its clock). */
  .reel-place-pill,
  .reel-shop,
  .reel-shop-line,
  .reel-field-send {
    transition: none;
  }
}

/* 7 · install ──────────────────────────────────────────────────────────────────────────────── */
.reel-install {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 10px;
  width: 100%;
  max-width: 24rem;
  margin: 0 auto;
}
.reel-install-code {
  display: block;
  width: 100%;
  min-height: 3.2em;
  padding: 10px 12px;
  border: 1px solid color-mix(in srgb, currentColor 16%, transparent);
  border-radius: 9px;
  text-align: start;
  font: 400 11px/1.6 var(--font-mono);
  word-break: break-all;
}
.reel-install-copy {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  border-radius: 999px;
  padding: 4px 13px;
  background: color-mix(in srgb, var(--half-accent) 14%, transparent);
  color: var(--half-accent);
  font: 600 11.5px/1.4 var(--font-sans);
  transition: transform 0.12s ease-out;
}
.reel-install-copy.is-pressed {
  transform: scale(0.94);
}
.reel-install-free {
  margin: 0;
  font-size: 11.5px;
  opacity: 0.62;
}

/* ══ UNDER 900 px ════════════════════════════════════════════════════════════════════════════════
 *
 * THE STAGE IS A FIXED BOX ON THE PHONE, AND THAT IS A SCROLL FIX AS WELL AS A LAYOUT ONE (carried
 * over from the split). Left as `flex: 1 1 auto` it would be as tall as WHICHEVER SCENE IS PLAYING —
 * the seven scenes are 118–244 px tall — so the card, and therefore the document, would change height
 * every five seconds while somebody was scrolling it. One height for all seven.
 *
 * `--sc-base` is the knob every Code drawing's `em` sizes hang off (`scenes/code/SceneFrame.vue`): at
 * 11 px the tallest of them, `files`, fits the 250 px stage with room to spare at a 360 px viewport.
 */
@media (max-width: 899px) {
  .reel-stage {
    flex: none;
    height: 250px;
  }
  .hero-card-code {
    --sc-base: 11px;
  }
}

/* ══ THE WEBSITES STORY ═════════════════════════════════════════════════════════════════════════
   Full-bleed bands on the page's own ground, in the Websites product's coral (`.mini-web
   .mini-on-page` on the element, `mini-site.css`): the story below the hero is that product's. */
.story {
  background: var(--half-ground);
  color: var(--half-ink);
}
.story-band {
  padding: 88px 0;
  border-top: 1px solid color-mix(in srgb, var(--half-ink) 10%, transparent);
  scroll-margin-top: 24px;
}
.story-inner {
  width: 100%;
  max-width: 56rem;
  margin: 0 auto;
  padding: 0 24px;
}
/* The showcase band holds a four-across grid of tiles, so it takes a little more of a wide screen than
   the prose bands; its heading and line keep their own measure (`max-width` on each). */
.story-inner-wide {
  max-width: 64rem;
}
.story-title {
  margin: 0;
  max-width: 22rem;
  font-size: clamp(28px, 3.6vw, 44px);
  line-height: 1.08;
  font-weight: 600;
  letter-spacing: -0.03em;
}
.story-line {
  margin: 16px 0 0;
  max-width: 34rem;
  font-size: 15px;
  line-height: 1.7;
  opacity: 0.74;
}
/* THE HONEST FOOTNOTE (phase D). Smaller and quieter than the line above it, but not hidden: the
   accent bar on the start edge is what keeps it from reading as decoration, and the opacity is the
   one the story's own lead uses, because a footnote nobody can read is a footnote that was not made. */
.story-note {
  margin: 10px 0 0;
  max-width: 34rem;
  border-inline-start: 2px solid var(--half-accent, currentColor);
  padding-inline-start: 10px;
  font-size: 12.5px;
  line-height: 1.6;
  opacity: 0.74;
}
/* The band's stage. The scene inside it is the reel's, so the only thing this rule does is give it a
   surface and a width: everything the drawing decides, it decides from `progress`. It is WIDER than
   the hero's 26 rem layer because a full-bleed band has the room the split does not — the same scene,
   read at arm's length rather than in a column. */
.story-figure {
  display: grid;
  place-items: center;
  margin-top: 32px;
  min-height: 260px;
  padding: 28px 20px;
  border: 1px solid color-mix(in srgb, var(--half-ink) 12%, transparent);
  border-radius: 18px;
  background: color-mix(in srgb, var(--half-warm) 12%, transparent);
}
.story-figure > * {
  width: 100%;
  max-width: 30rem;
}
/* ── `#faq` ──────────────────────────────────────────────────────────────────────────────────────
   Rows rather than cards: nine answers in nine boxes is a wall, and what a reader is doing here is
   scanning questions until one of them is theirs. Everything is `currentColor` and `color-mix` off
   the Websites palette, so the band reads in both themes with no second set of values. */
.faq-rows {
  margin-top: 32px;
  max-width: 44rem;
  border-top: 1px solid color-mix(in srgb, var(--half-ink) 14%, transparent);
}
.faq-row {
  border-bottom: 1px solid color-mix(in srgb, var(--half-ink) 14%, transparent);
}
.faq-q {
  display: flex;
  align-items: baseline;
  gap: 10px;
  padding: 16px 2px;
  cursor: pointer;
  font-size: 15.5px;
  font-weight: 600;
  line-height: 1.45;
  /* The default marker is a grey triangle in the reader's own OS colour, which is the one thing on
     this page neither palette chose. `::before` is the band's accent, and it turns when the row
     opens — a rotation rather than a second glyph, so the two states cannot drift apart. */
  list-style: none;
}
.faq-q::-webkit-details-marker {
  display: none;
}
.faq-q::before {
  content: "";
  flex: none;
  width: 0;
  height: 0;
  margin-top: 0.35em;
  border-inline-start: 6px solid var(--half-accent);
  border-top: 4px solid transparent;
  border-bottom: 4px solid transparent;
  transition: transform 0.16s ease-out;
}
[open] > .faq-q::before {
  transform: rotate(90deg);
}
@media (prefers-reduced-motion: reduce) {
  .faq-q::before {
    transition: none;
  }
}
.faq-q:hover {
  color: var(--half-accent-text, var(--half-accent));
}
.faq-a {
  padding: 0 2px 18px 18px;
}
.faq-text {
  margin: 0;
  max-width: 40rem;
  font-size: 14.5px;
  line-height: 1.7;
  opacity: 0.82;
}
.faq-links {
  display: flex;
  flex-wrap: wrap;
  gap: 6px 18px;
  margin: 10px 0 0;
}
.faq-link {
  color: var(--half-accent-text, var(--half-accent));
  font-size: 13px;
  text-decoration: underline;
  text-underline-offset: 3px;
}
.story-cta {
  margin-top: 28px;
  padding: 12px 24px;
}
/* The last band is Mini Code's turn, in its own frame (`.mini-code` on the element): the terminal
   ground and orange, so the door to the other product reads as that product. */
.story-band-code {
  background: var(--half-ground);
  color: var(--half-ink);
}
.story-band-install {
  padding-top: 88px;
  padding-bottom: 88px;
}
.story :focus-visible {
  outline: 2px solid var(--half-accent);
  outline-offset: 3px;
  border-radius: 4px;
}

/* ── the band reveal ──────────────────────────────────────────────────────────────────────────── */
[data-reveal] {
  opacity: 0;
  transform: translateY(12px);
  transition:
    opacity 0.45s ease-out,
    transform 0.45s ease-out;
}
[data-reveal].is-in {
  opacity: 1;
  transform: none;
}
/* Where the browser has scroll timelines, the band reveals itself against the viewport rather than
   against a class an observer adds — same threshold, no listener, and it reverses correctly when a
   reader scrolls back up. */
@supports (animation-timeline: view()) {
  @media (prefers-reduced-motion: no-preference) {
    [data-reveal] {
      opacity: 1;
      transform: none;
      transition: none;
      animation: story-rise linear both;
      animation-timeline: view();
      animation-range: entry 0% entry 90%;
    }
  }
}
@keyframes story-rise {
  from {
    opacity: 0;
    transform: translateY(12px);
  }
  to {
    opacity: 1;
    transform: none;
  }
}
@media (prefers-reduced-motion: reduce) {
  [data-reveal] {
    opacity: 1;
    transform: none;
    transition: none;
    animation: none;
  }
}

/* ══ WHAT THE OLD LANDING LEFT BEHIND ═══════════════════════════════════════════════════════════
   `EmbedSection.vue` is reused whole for `#install` — the tag it mints is real and there must be
   exactly one of it — so the handful of classes it draws are kept, re-pointed at the Websites
   palette instead of the app's tokens. */
.landing-section {
  padding-block: 0;
}
.landing-sr-only {
  position: absolute;
  width: 1px;
  height: 1px;
  margin: -1px;
  padding: 0;
  overflow: hidden;
  clip: rect(0 0 0 0);
  white-space: nowrap;
  border: 0;
}
.landing-eyebrow {
  margin: 0;
  font: 500 11px/1.4 var(--font-mono);
  letter-spacing: 0.14em;
  text-transform: uppercase;
  /* 11 px is small text and the accent is a pill colour: `--half-accent-text` is the same hue with
     the contrast an eyebrow needs (phase D's contrast pass; it measured 3.19:1 on paper). */
  color: var(--half-accent-text, var(--half-accent));
}
.landing-h2 {
  margin: 14px 0 0;
  max-width: 22rem;
  font-size: clamp(28px, 3.6vw, 44px);
  line-height: 1.08;
  font-weight: 600;
  letter-spacing: -0.03em;
}
.landing-lead {
  margin: 16px 0 0;
  max-width: 34rem;
  font-size: 15px;
  line-height: 1.7;
  opacity: 0.74;
}
.landing-muted {
  opacity: 0.62;
}
/* THE FOOTER'S TEXT (phase D's contrast pass). Both halves of it were under 4.5:1 on the live page:
   the links were the accent at 0.9 of the footer's own blanket opacity — 2.85:1 in light — and the
   copyright line was ink at 0.6, 4.03:1. A link in a footer does not need to be the accent to be
   read as a link; an underline does that, and it does it for somebody who cannot see the hue. The
   accent is the HOVER now, which is where a colour change carries information. */
.landing-foot {
  font-size: 12px;
  line-height: 1.6;
  opacity: 0.74;
}
.landing-foot a,
.landing-link {
  color: inherit;
  opacity: 0.88;
  text-decoration: underline;
  text-underline-offset: 3px;
  text-decoration-thickness: 1px;
  text-decoration-color: color-mix(in srgb, currentColor 42%, transparent);
  background: none;
  border: 0;
  padding: 0;
  cursor: pointer;
  font: inherit;
}
.landing-foot a:hover,
.landing-link:hover {
  opacity: 1;
  color: var(--half-accent-text, var(--half-accent, var(--color-phosphor)));
  text-decoration-color: currentColor;
}
.landing code {
  font-family: var(--font-mono);
  font-size: 0.92em;
}
.landing-card {
  border: 1px solid color-mix(in srgb, var(--half-ink) 14%, transparent);
  border-radius: 14px;
  background: color-mix(in srgb, var(--half-warm) 10%, transparent);
  padding: 18px;
}
.landing-card h3 {
  margin: 0;
}
.landing-card p {
  margin: 6px 0 0;
}
.landing-tick {
  display: flex;
  align-items: flex-start;
  gap: 8px;
  font-size: 13px;
  line-height: 1.55;
  opacity: 0.8;
}
.landing-tick svg {
  margin-top: 3px;
  flex: none;
  color: var(--half-accent);
}
.landing-tick-amber svg {
  color: var(--half-warm, #ecc36b);
}
.landing-code {
  border: 1px solid color-mix(in srgb, var(--half-ink) 16%, transparent);
  border-radius: 14px;
  overflow: hidden;
  background: color-mix(in srgb, var(--half-ink) 4%, transparent);
  max-width: 44rem;
}
.landing-code-bar {
  display: flex;
  align-items: center;
  gap: 10px;
  padding: 7px 12px;
  border-bottom: 1px solid color-mix(in srgb, var(--half-ink) 12%, transparent);
}
.landing-copy {
  margin-left: auto;
  display: inline-flex;
  align-items: center;
  gap: 5px;
  border: 1px solid color-mix(in srgb, var(--half-ink) 16%, transparent);
  border-radius: 8px;
  padding: 3px 8px;
  background: transparent;
  color: inherit;
  cursor: pointer;
  font: 500 11px/1.4 var(--font-mono);
}
.landing-copy:hover {
  color: var(--half-accent);
  border-color: var(--half-accent);
}
.landing-pre {
  margin: 0;
  padding: 14px 12px;
  overflow-x: auto;
  font: 400 12.5px/1.5 var(--font-mono);
  color: var(--half-accent);
}
.landing-footer {
  border-top: 1px solid color-mix(in srgb, var(--mini-ink) 12%, transparent);
  padding: 28px 0 96px;
  background: var(--mini-bg);
  color: var(--mini-ink);
  /* No blanket `opacity` (it was 0.9): a wash over a whole region makes every contrast ratio in it
     the product of two numbers written in two different rules, and nobody reasons about that
     correctly — including the person who added the second one. What is quiet is quiet by name. */
}
/* THE FOOTER GETS A RING OF ITS OWN (phase D's keyboard pass): it is in neither product's frame, so
   it takes the neutral ink rather than the app's 18 % house mark, which is invisible on this ground. */
.landing-footer :focus-visible {
  outline: 2px solid color-mix(in srgb, var(--mini-ink) 62%, transparent);
  outline-offset: 3px;
  border-radius: 4px;
}
.landing-inner {
  width: 100%;
  max-width: 56rem;
  margin: 0 auto;
  padding: 0 24px;
}
.landing-logo svg {
  display: block;
  border-radius: 6px;
}
</style>
