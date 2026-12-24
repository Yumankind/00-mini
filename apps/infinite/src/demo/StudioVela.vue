<script setup lang="ts">
/**
 * THE DEMO SHOP ITSELF — Studio Vela, a portrait studio that does not exist.
 *
 * ── IT MUST NOT LOOK LIKE THE LANDING, AND THAT IS A REQUIREMENT, NOT A PREFERENCE ─────────────
 *
 * The plan: *"its own identity (a serif display, ivory and graphite, one deep teal) so nothing
 * on it can be mistaken for the landing"*. A demo whose fictional customer's website wore the
 * product's own typography and colours would teach a reader that the widget restyles their site,
 * which is the opposite of true — the widget lives in a closed shadow root and inherits nothing. So
 * this file scopes `--vela-*` and every rule below reads them: ivory paper, graphite ink, one teal,
 * and a serif display from the SYSTEM stack (no webfont: a demo page is not the place to spend a
 * network request on a typeface, and Georgia is on everything).
 *
 * ── THE SHOP IS ONE COMPONENT WITH SIX PAGES ───────────────────────────────────────────────────
 *
 * Six small templates behind a `v-if` rather than six files, because they share one header, one
 * footer and one palette, and the largest of them is forty lines. The routing is `pages.ts`, which is
 * pure and tested; navigating is `goTo`, which is the app's own `pushState` — so every page change is
 * a real navigation that the companion's journey buffer records and the owner view draws.
 *
 * ── "BREAK SOMETHING" IS A DEMO CONTROL AND SAYS SO ────────────────────────────────────────────
 *
 * The plan asks for a link on the contact page that throws a caught error, so the journey shows an
 * error row. It is LABELLED as a demo control, in the bar's own palette rather than the shop's,
 * because an unlabelled button that breaks a page is a trap — and because the honest version of this
 * demo is one where a reader always knows which half of the screen is the product talking.
 *
 * The throw is caught here and reported to `console.error`, which is the hook the embed installs
 * under `capabilities.errorsToAgent` / `telemetry` (`embed/src/journey/errors.ts`). A genuinely
 * uncaught throw would work too and would also reach the browser's own error overlay in dev, which
 * would sit over the demo the reader is trying to look at.
 */
import { computed, ref } from "vue";
import { useT } from "../i18n/vue.js";
import { goTo } from "../mini/nav.js";
import { DEMO_FAQ, DEMO_ROUTES, DEMO_SESSIONS, pageFor } from "./pages.js";
import Portrait from "./Portrait.vue";
import { HERO_PORTRAIT_SLUG, PORTRAIT_DIR, PORTRAITS, portraitBySlug } from "./portraits.js";

const props = defineProps<{ url: string }>();
const { t } = useT();

const page = computed(() => pageFor(props.url));
const hero = computed(() => portraitBySlug(HERO_PORTRAIT_SLUG) ?? PORTRAITS[0]!);
const booked = ref(false);

/** The contact form goes nowhere and says so — the one thing a fake form must never be quiet about. */
function book(event: Event): void {
  event.preventDefault();
  booked.value = true;
}

/**
 * The demo control. See the header: caught, reported, and labelled.
 *
 * The message names the page and the fictional script, so the row in the owner's Errors pane reads
 * like a real signature off a real site rather than like the word "test".
 */
function breakSomething(): void {
  try {
    const missing = undefined as unknown as { confirm: () => void };
    missing.confirm();
  } catch (err) {
    console.error(`booking.js: ${err instanceof Error ? err.message : String(err)}`);
  }
}
</script>

<template>
  <div class="vela">
    <header class="vela-head">
      <a class="vela-mark" href="/demo" @click.prevent="goTo('/demo')">
        Studio&nbsp;Vela
        <em>portrait photography</em>
      </a>
      <nav class="vela-nav" aria-label="Studio Vela">
        <a
          v-for="route in DEMO_ROUTES"
          :key="route.id"
          :href="route.path"
          :aria-current="route.id === page.id ? 'page' : undefined"
          @click.prevent="goTo(route.path)"
        >{{ route.label }}</a>
      </nav>
    </header>

    <main class="vela-main">
      <!-- ── home ──────────────────────────────────────────────────────────────────────────── -->
      <template v-if="page.id === 'home'">
        <section class="vela-hero">
          <!-- The one eager portrait on the site: it is the home page's largest element. -->
          <div class="vela-hero-shot"><Portrait :portrait="hero" :size="260" eager /></div>
          <div class="vela-hero-say">
            <h1 class="vela-display">One room, north light, and forty minutes of your time.</h1>
            <p class="vela-lead">
              Studio Vela photographs people. Portraits, families, headshots and newborns, in a
              first-floor room with one window and a great many rolls of paper.
            </p>
            <p class="vela-credit">{{ hero.name }} — {{ hero.caption }}</p>
            <a class="vela-cta" href="/demo/contact" @click.prevent="goTo('/demo/contact')">Book a sitting</a>
          </div>
        </section>

        <section class="vela-section">
          <h2 class="vela-h2">Recent sittings</h2>
          <div class="vela-grid is-teaser">
            <figure v-for="p in PORTRAITS.slice(0, 4)" :key="p.slug">
              <Portrait :portrait="p" :size="220" fluid />
              <figcaption><b>{{ p.name }}</b> {{ p.caption }}</figcaption>
            </figure>
          </div>
          <a class="vela-link" href="/demo/portfolio" @click.prevent="goTo('/demo/portfolio')">
            See all eight →
          </a>
        </section>
      </template>

      <!-- ── portfolio ─────────────────────────────────────────────────────────────────────── -->
      <template v-else-if="page.id === 'portfolio'">
        <h1 class="vela-display">Portfolio</h1>
        <p class="vela-lead">Eight sittings from this year, in the order they were taken.</p>
        <div class="vela-grid">
          <figure v-for="p in PORTRAITS" :key="p.slug">
            <Portrait :portrait="p" :size="220" fluid />
            <figcaption><b>{{ p.name }}</b> {{ p.caption }}</figcaption>
          </figure>
        </div>
      </template>

      <!-- ── sessions and prices ───────────────────────────────────────────────────────────── -->
      <template v-else-if="page.id === 'sessions'">
        <h1 class="vela-display">Sessions and prices</h1>
        <p class="vela-lead">
          Everything includes the sitting, the editing and a gallery you can share. Prints are ordered
          separately and are not marked up.
        </p>
        <ul class="vela-prices">
          <li v-for="s in DEMO_SESSIONS" :key="s.name">
            <span class="vela-price-name">{{ s.name }}</span>
            <span class="vela-price-fee">{{ s.price }}</span>
            <span class="vela-price-len">{{ s.length }}</span>
            <span class="vela-price-inc">{{ s.includes }}</span>
          </li>
        </ul>
        <a class="vela-cta" href="/demo/contact" @click.prevent="goTo('/demo/contact')">Book now</a>
      </template>

      <!-- ── about ─────────────────────────────────────────────────────────────────────────── -->
      <template v-else-if="page.id === 'about'">
        <h1 class="vela-display">About</h1>
        <div class="vela-about">
          <div class="vela-about-shot"><Portrait :portrait="PORTRAITS[3]!" :size="200" /></div>
          <div>
            <p class="vela-lead">
              Studio Vela is one photographer and one assistant. We have been in the same room since
              2019, and we have photographed about four hundred people in it.
            </p>
            <p class="vela-body">
              We work slowly. Nobody is asked to hold a pose, and nobody leaves with a photograph of
              somebody pretending. If you hate being photographed, say so when you book — it is the
              most useful thing anyone tells us.
            </p>
            <p class="vela-body">
              The room is on the first floor with step-free access by the side door. There is a kettle.
            </p>
          </div>
        </div>
      </template>

      <!-- ── faq ───────────────────────────────────────────────────────────────────────────── -->
      <template v-else-if="page.id === 'faq'">
        <h1 class="vela-display">Questions</h1>
        <dl class="vela-faq">
          <template v-for="row in DEMO_FAQ" :key="row.q">
            <dt>{{ row.q }}</dt>
            <dd>{{ row.a }}</dd>
          </template>
        </dl>
      </template>

      <!-- ── booking and contact ───────────────────────────────────────────────────────────── -->
      <template v-else>
        <h1 class="vela-display">Book a sitting</h1>
        <p class="vela-lead">
          Tell us roughly when and who for. We answer within a working day.
        </p>
        <form class="vela-form" @submit="book">
          <label>Name<input type="text" name="name" autocomplete="off" /></label>
          <label>Email<input type="email" name="email" autocomplete="off" /></label>
          <label>
            What kind of sitting?
            <select name="kind">
              <option v-for="s in DEMO_SESSIONS" :key="s.name">{{ s.name }}</option>
            </select>
          </label>
          <label>Anything we should know?<textarea name="note" rows="3" /></label>
          <button type="submit" class="vela-cta">Send</button>
        </form>
        <!-- The honest note. A form on a demo that looked like it sent something would be the one
             dishonest thing on the page. -->
        <p class="vela-note" role="status">
          <template v-if="booked">
            Nothing was sent. This is a demo website — the form goes nowhere, on purpose.
          </template>
          <template v-else>This form goes nowhere. Studio Vela is not a real business.</template>
        </p>

        <p class="vela-break">
          <button type="button" class="vela-break-btn" @click="breakSomething">
            {{ t("Break something") }}
          </button>
          <span>{{ t("A demo control: it throws a caught error so you can see it in the owner view.") }}</span>
        </p>
      </template>
    </main>

    <!--
      The credits. The Unsplash License requires no attribution at all, which is exactly why this is
      here: the eight people in the portfolio did not have to be named and the eight photographers did
      not have to be credited, so the only thing that puts them on the page is choosing to. It is a
      `<details>` rather than a `/demo/credits` route because the shop's routes are the companion's
      journey (`pages.ts`), and a page nobody visits would be a step in every reader's journey that
      says nothing about the product.

      English, like the rest of Studio Vela's own copy — it is the fictional shop talking, not the
      product UI around it.
    -->
    <footer class="vela-foot">
      <span>Studio Vela · a fictional portrait studio · the sitters are stock photographs</span>
      <details class="vela-credits">
        <summary>Photo credits</summary>
        <p class="vela-credits-note">
          All eight portraits are free to use under the
          <a href="https://unsplash.com/license" target="_blank" rel="noreferrer">Unsplash License</a>,
          which asks for no attribution. We credit them anyway. The full list, with file sizes, is in
          <a :href="`${PORTRAIT_DIR}/CREDITS.md`" target="_blank" rel="noreferrer">CREDITS.md</a>.
        </p>
        <ul class="vela-credits-list">
          <li v-for="p in PORTRAITS" :key="p.slug">
            <a :href="p.credit.source" target="_blank" rel="noreferrer">{{ p.credit.photographer }}</a>
            <span>{{ p.credit.licence }}</span>
          </li>
        </ul>
      </details>
    </footer>
  </div>
</template>

<style>
/* Unscoped and prefixed `vela-`, like the rest of this app's page-level CSS. The widget is in a
   closed shadow root and inherits none of it, which is the fact this page is partly here to show. */
.vela {
  --vela-paper: #fbf9f4;
  --vela-ink: #23262a;
  --vela-dim: #5f656c;
  --vela-line: #e2ddd2;
  --vela-teal: #16665f;
  /* The serif display is the SYSTEM stack: a demo page does not spend a request on a webfont. */
  --vela-display: "Iowan Old Style", "Palatino Linotype", Palatino, Georgia, "Times New Roman", serif;
  min-height: 100%;
  background: var(--vela-paper);
  color: var(--vela-ink);
  font-family: var(--font-sans);
}
@media (prefers-color-scheme: dark) {
  .vela {
    --vela-paper: #14171a;
    --vela-ink: #eae6dd;
    --vela-dim: #a1a7ae;
    --vela-line: #2b3034;
    --vela-teal: #4fbfae;
  }
}

.vela-head {
  display: flex;
  align-items: center;
  gap: 20px;
  flex-wrap: wrap;
  max-width: 62rem;
  margin: 0 auto;
  padding: 26px 24px 18px;
  border-bottom: 1px solid var(--vela-line);
}
.vela-mark {
  color: inherit;
  text-decoration: none;
  font: 400 22px/1.1 var(--vela-display);
  letter-spacing: 0.01em;
}
.vela-mark em {
  display: block;
  font: 400 10.5px/1.6 var(--font-sans);
  font-style: normal;
  letter-spacing: 0.18em;
  text-transform: uppercase;
  color: var(--vela-dim);
}
.vela-nav {
  margin-inline-start: auto;
  display: flex;
  gap: 18px;
  flex-wrap: wrap;
}
.vela-nav a {
  color: var(--vela-dim);
  text-decoration: none;
  font-size: 13.5px;
  padding-bottom: 2px;
  border-bottom: 1px solid transparent;
}
.vela-nav a:hover {
  color: var(--vela-ink);
}
.vela-nav a[aria-current="page"] {
  color: var(--vela-teal);
  border-bottom-color: var(--vela-teal);
}

.vela-main {
  max-width: 62rem;
  margin: 0 auto;
  padding: 40px 24px 120px;
}
.vela-display {
  margin: 0;
  max-width: 22ch;
  font: 400 clamp(30px, 4.2vw, 46px) / 1.12 var(--vela-display);
  letter-spacing: -0.01em;
}
.vela-h2 {
  margin: 0 0 20px;
  font: 400 24px/1.2 var(--vela-display);
}
.vela-lead {
  margin: 18px 0 0;
  max-width: 42rem;
  font-size: 15.5px;
  line-height: 1.75;
  color: var(--vela-dim);
}
.vela-body {
  margin: 14px 0 0;
  max-width: 42rem;
  font-size: 14.5px;
  line-height: 1.8;
}
.vela-credit {
  margin: 14px 0 0;
  font-size: 12.5px;
  color: var(--vela-dim);
  font-style: italic;
}

.vela-hero {
  display: flex;
  gap: 40px;
  align-items: center;
  flex-wrap: wrap;
}
.vela-hero-shot {
  flex: none;
}
.vela-hero-say {
  flex: 1 1 22rem;
  min-width: 0;
}

.vela-cta {
  display: inline-block;
  margin-top: 24px;
  border: 0;
  border-radius: 2px;
  padding: 11px 22px;
  cursor: pointer;
  background: var(--vela-teal);
  color: var(--vela-paper);
  text-decoration: none;
  font: 500 13.5px/1.2 var(--font-sans);
  letter-spacing: 0.02em;
}
.vela-cta:hover {
  opacity: 0.9;
}
.vela-link {
  display: inline-block;
  margin-top: 18px;
  color: var(--vela-teal);
  text-decoration: none;
  font-size: 13.5px;
}
.vela-link:hover {
  text-decoration: underline;
}

.vela-section {
  margin-top: 72px;
  padding-top: 40px;
  border-top: 1px solid var(--vela-line);
}
.vela-grid {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(180px, 1fr));
  gap: 26px 20px;
  margin-top: 26px;
}
.vela-grid figure {
  margin: 0;
}
/* The picture sizes itself (`Portrait.vue` holds the frame and the reservation); the grid only says
   how wide the track is. Nothing here may set a height, or the no-layout-shift promise moves out of
   the one file that can keep it. */
.vela-grid figcaption {
  margin-top: 9px;
  font-size: 12.5px;
  line-height: 1.6;
  color: var(--vela-dim);
}
.vela-grid figcaption b {
  display: block;
  font: 400 15px/1.3 var(--vela-display);
  color: var(--vela-ink);
}

.vela-prices {
  margin: 30px 0 0;
  padding: 0;
  list-style: none;
}
.vela-prices li {
  display: grid;
  grid-template-columns: 1fr auto;
  gap: 2px 16px;
  padding: 18px 0;
  border-bottom: 1px solid var(--vela-line);
}
.vela-price-name {
  font: 400 19px/1.3 var(--vela-display);
}
.vela-price-fee {
  font: 400 19px/1.3 var(--vela-display);
  color: var(--vela-teal);
  text-align: end;
}
.vela-price-len {
  grid-column: 2;
  grid-row: 2;
  font-size: 12px;
  color: var(--vela-dim);
  text-align: end;
}
.vela-price-inc {
  grid-column: 1;
  grid-row: 2;
  font-size: 13.5px;
  line-height: 1.6;
  color: var(--vela-dim);
}

.vela-about {
  display: flex;
  gap: 34px;
  flex-wrap: wrap;
  margin-top: 26px;
}
.vela-about-shot {
  flex: none;
}

.vela-faq {
  margin: 30px 0 0;
  max-width: 44rem;
}
.vela-faq dt {
  margin-top: 24px;
  font: 400 19px/1.35 var(--vela-display);
}
.vela-faq dd {
  margin: 7px 0 0;
  font-size: 14.5px;
  line-height: 1.75;
  color: var(--vela-dim);
}

.vela-form {
  display: flex;
  flex-direction: column;
  gap: 16px;
  max-width: 26rem;
  margin-top: 28px;
}
.vela-form label {
  display: flex;
  flex-direction: column;
  gap: 6px;
  font-size: 12px;
  letter-spacing: 0.08em;
  text-transform: uppercase;
  color: var(--vela-dim);
}
.vela-form input,
.vela-form select,
.vela-form textarea {
  border: 1px solid var(--vela-line);
  border-radius: 2px;
  padding: 9px 10px;
  background: transparent;
  color: var(--vela-ink);
  font: 400 14px/1.5 var(--font-sans);
  letter-spacing: normal;
  text-transform: none;
}
.vela-form :focus-visible,
.vela a:focus-visible,
.vela button:focus-visible {
  outline: 2px solid var(--vela-teal);
  outline-offset: 2px;
}
.vela-form .vela-cta {
  align-self: flex-start;
}
.vela-note {
  margin: 18px 0 0;
  max-width: 26rem;
  font-size: 12.5px;
  line-height: 1.6;
  color: var(--vela-dim);
}

/* The demo control wears the PRODUCT's palette, not the shop's: a reader must never wonder whether a
   button that breaks a page belongs to the website they are pretending to visit. */
.vela-break {
  display: flex;
  align-items: center;
  gap: 12px;
  flex-wrap: wrap;
  margin: 44px 0 0;
  padding-top: 22px;
  border-top: 1px dashed var(--vela-line);
  font-size: 12px;
  color: var(--vela-dim);
}
.vela-break-btn {
  border: 1px solid #ff6a2a;
  border-radius: 999px;
  padding: 4px 13px;
  background: transparent;
  color: #ff6a2a;
  cursor: pointer;
  font: 500 12px/1.5 var(--font-sans);
}
.vela-break-btn:hover {
  background: #ff6a2a;
  color: #0f0f10;
}

.vela-foot {
  border-top: 1px solid var(--vela-line);
  padding: 22px 24px 40px;
  text-align: center;
  font-size: 11.5px;
  color: var(--vela-dim);
}
.vela-credits {
  margin-top: 8px;
  font-size: 11.5px;
}
.vela-credits summary {
  cursor: pointer;
  display: inline-block;
  color: var(--vela-teal);
}
.vela-credits-note {
  max-width: 62ch;
  margin: 10px auto 0;
  line-height: 1.7;
}
.vela-credits-list {
  list-style: none;
  max-width: 62ch;
  margin: 10px auto 0;
  padding: 0;
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(180px, 1fr));
  gap: 4px 16px;
  text-align: left;
}
.vela-credits-list li {
  display: flex;
  justify-content: space-between;
  gap: 10px;
  border-bottom: 1px solid var(--vela-line);
  padding: 3px 0;
}
.vela-credits a {
  color: var(--vela-teal);
}
</style>
