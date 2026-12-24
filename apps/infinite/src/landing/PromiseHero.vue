<script setup lang="ts">
/**
 * THE HERO — one promise, then two doors.
 *
 * ── WHAT IT REPLACED, AND WHY ──────────────────────────────────────────────────────────────────
 *
 * ── THE WEBSITES CARD LEADS ON A PHONE (ruling D1) ─────────────────────────────────────────────
 *
 * ── COLOURS ────────────────────────────────────────────────────────────────────────────────────
 *
 * Each card is a product frame (`mini-site.css`: `.mini-code` orange on the terminal ground,
 * `.mini-web` coral on the surface), and the page around them is the neutral base. A scene inside a
 * card reads `--half-*` and never names a colour, exactly as it did inside a half.
 */
import Reel from "./Reel.vue";
import WordFace from "./WordFace.vue";
import { CODE_SCENES, WEB_SCENES } from "./scenes/index.js";
import { goTo } from "../mini/nav.js";
import { featureLine, featureTitles } from "./features.js";
import { FREE_LINE, PROMISE, PROMISE_LEAD } from "./sections.js";

/** The three rows the Code card's secondary link shows on hover. Read once: the list is a constant. */
const CODE_PEEK = featureTitles("code", 3);

/** Entering a product is a route change through `goTo`, so the landing does not reload the document. */
function enterCode(): void {
  goTo("/app?tour");
}
function enterWeb(): void {
  goTo("/demo");
}
</script>

<template>
  <section class="hero" aria-labelledby="hero-promise">
    <div class="hero-inner">
      <h1 id="hero-promise" class="hero-promise">{{ PROMISE }}</h1>
      <p class="hero-lead">{{ PROMISE_LEAD }}</p>

      <div class="hero-cards">
        <!-- ── Mini Code ──────────────────────────────────────────────────────────────────── -->
        <article class="hero-card hero-card-code mini-code" aria-labelledby="hero-code-title">
          <p class="hero-audience">For builders</p>
          <h2 id="hero-code-title" class="hero-title">
            <button type="button" class="hero-title-btn" @click="enterCode"><WordFace /> Mini Code</button>
          </h2>
          <p class="hero-sub">Files, a terminal, Git and npm, with the agent working beside you in your tab. Nothing to install.</p>

          <Reel class="hero-reel" :scenes="CODE_SCENES" label="the Code reel" />

          <div class="hero-foot">
            <button type="button" class="mini-btn mini-btn-accent" @click="enterCode">Open Mini Code</button>
            <!--
              THE PEEK: three real feature titles on hover or focus, rather than a `title` tooltip that
              arrives a second late and cannot be styled. The titles come from `features.ts`, so the
              preview cannot advertise a row the list no longer has.
            -->
            <span class="hero-peek">
              <a class="hero-second" href="/features">See all features</a>
              <span class="hero-peek-card">
                <span v-for="title in CODE_PEEK" :key="title" class="hero-peek-row">{{ title }}</span>
                <span class="hero-peek-count">{{ featureLine("code") }}</span>
              </span>
            </span>
          </div>
        </article>

        <!-- ── Mini for Websites ──────────────────────────────────────────────────────────── -->
        <article class="hero-card hero-card-web mini-web" aria-labelledby="hero-web-title">
          <p class="hero-audience">For your website</p>
          <h2 id="hero-web-title" class="hero-title">
            <button type="button" class="hero-title-btn" @click="enterWeb">
              <WordFace /> Mini <span class="split-bubble">for Websites</span>
            </button>
          </h2>
          <p class="hero-sub">A companion that answers from your pages, and shows you who is asking. One line to install.</p>

          <Reel class="hero-reel" :scenes="WEB_SCENES" label="the Websites reel" />

          <div class="hero-foot">
            <button type="button" class="mini-btn mini-btn-accent" @click="enterWeb">Try it on a demo website</button>
            <a class="hero-second" href="#install" :title="featureLine('sites')">Install it on yours</a>
          </div>
        </article>
      </div>

      <p class="hero-free">{{ FREE_LINE }}</p>
    </div>
  </section>
</template>

<style>
/* Unscoped and prefixed `hero-`, like the rest of the landing: the reels inside are other components. */
.hero {
  padding: 8px 20px 40px;
}
.hero-inner {
  width: 100%;
  max-width: 76rem;
  margin: 0 auto;
}
.hero-promise {
  margin: 28px auto 0;
  max-width: 17ch;
  text-align: center;
  color: var(--mini-ink);
  font: 650 clamp(40px, 6.4vw, 72px) / 1.04 var(--font-sans);
  letter-spacing: -0.035em;
  text-wrap: balance;
}
.hero-lead {
  margin: 18px auto 0;
  max-width: 34rem;
  text-align: center;
  color: var(--mini-ink-2);
  font-size: clamp(16px, 1.6vw, 18.5px);
  line-height: 1.55;
  text-wrap: balance;
}

.hero-cards {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 20px;
  margin-top: 44px;
}
.hero-card {
  position: relative;
  display: flex;
  flex-direction: column;
  align-items: center;
  min-width: 0;
  padding: 26px 24px 22px;
  border: 1px solid var(--mini-line);
  border-radius: 24px;
  background: var(--half-ground);
  color: var(--half-ink);
  box-shadow: var(--mini-shadow);
  text-align: center;
}
/* The terminal card keeps a hairline that reads on the dark ground in the light theme too. */
.hero-card-code {
  border-color: rgb(237 237 239 / 8%);
}
.hero-audience {
  margin: 0;
  font: 600 11.5px/1.4 var(--font-mono);
  letter-spacing: 0.12em;
  text-transform: uppercase;
  color: var(--half-accent-text);
}
.hero-title {
  margin: 10px 0 0;
  font: inherit;
}
.hero-title-btn {
  border: 0;
  background: none;
  padding: 0;
  cursor: pointer;
  color: inherit;
  font: 600 clamp(28px, 3vw, 40px) / 1.08 var(--font-sans);
  letter-spacing: -0.03em;
}
.hero-title-btn:hover {
  color: var(--half-accent);
}
/* In a card the bubble is two thirds of the title and sits on its x-height, as it did in the half. */
.hero-title .split-bubble {
  font-size: 0.64em;
  vertical-align: 0.16em;
  padding: 0.16em 0.6em 0.2em;
}
.hero-card-web .split-bubble {
  animation: split-bubble-in 0.16s ease-out both;
}
@media (prefers-reduced-motion: reduce) {
  .hero-card-web .split-bubble {
    animation: none;
  }
}
.hero-sub {
  margin: 10px auto 0;
  max-width: 28rem;
  font-size: 14.5px;
  line-height: 1.6;
  opacity: 0.78;
  text-wrap: balance;
}
.hero-reel {
  width: 100%;
  /* Tall enough for the tallest Code drawing (`files`, three panes over a preview row) at desktop
     type: at 360 its preview row was cut off in the card. */
  height: 430px;
  margin-top: 18px;
}
.hero-foot {
  display: flex;
  align-items: center;
  justify-content: center;
  flex-wrap: wrap;
  gap: 12px 18px;
  margin-top: 18px;
}
.hero-second {
  color: inherit;
  opacity: 0.72;
  text-decoration: none;
  font-size: 13.5px;
  border-bottom: 1px solid currentColor;
}
.hero-second:hover {
  opacity: 1;
  color: var(--half-accent-text);
}
.hero-card :focus-visible {
  outline: 2px solid var(--half-accent);
  outline-offset: 3px;
  border-radius: 6px;
}
.hero-free {
  margin: 26px auto 0;
  max-width: 36rem;
  text-align: center;
  color: var(--mini-muted);
  font-size: 13px;
  line-height: 1.6;
  text-wrap: balance;
}

/* ── the peek ─────────────────────────────────────────────────────────────────────────────────── */
.hero-peek {
  position: relative;
  display: inline-flex;
  z-index: 5;
}
.hero-peek-card {
  position: absolute;
  bottom: calc(100% + 10px);
  left: 50%;
  z-index: 3;
  display: flex;
  flex-direction: column;
  gap: 3px;
  width: max-content;
  max-width: 17rem;
  padding: 9px 12px;
  border: 1px solid color-mix(in srgb, var(--half-ink) 16%, transparent);
  border-radius: 10px;
  background: var(--half-ground);
  text-align: start;
  visibility: hidden;
  opacity: 0;
  transform: translate(-50%, 4px);
  transition:
    opacity 0.16s ease-out,
    transform 0.16s ease-out,
    visibility 0s linear 0.16s;
}
.hero-peek:hover .hero-peek-card,
.hero-peek:focus-within .hero-peek-card {
  visibility: visible;
  opacity: 1;
  transform: translate(-50%, 0);
  transition-delay: 0s;
}
.hero-peek-row {
  font-size: 12.5px;
  line-height: 1.5;
}
.hero-peek-row::before {
  content: "· ";
  color: var(--half-accent);
}
.hero-peek-count {
  margin-top: 4px;
  padding-top: 5px;
  border-top: 1px solid color-mix(in srgb, var(--half-ink) 12%, transparent);
  font: 400 10.5px/1.45 var(--font-mono);
  opacity: 0.6;
}
@media (prefers-reduced-motion: reduce) {
  .hero-peek-card {
    transition: none;
  }
}

/* ── narrow: one column, and the Websites card first (ruling D1) ──────────────────────────────── */
@media (max-width: 899px) {
  .hero {
    padding: 0 16px 32px;
  }
  .hero-promise {
    margin-top: 18px;
  }
  .hero-cards {
    grid-template-columns: minmax(0, 1fr);
    gap: 16px;
    margin-top: 30px;
  }
  .hero-card-web {
    order: -1;
  }
  .hero-card {
    padding: 22px 16px 18px;
    border-radius: 20px;
  }
  .hero-reel {
    height: 320px;
  }
  /* The peek is a hover affordance, and a phone has no hover; hidden, it also stops the card's
     absolutely positioned box from widening the page by 20 px (found in the 390 pass). */
  .hero-peek-card {
    display: none;
  }
}
</style>
