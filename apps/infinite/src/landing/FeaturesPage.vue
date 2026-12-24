<script setup lang="ts">
/**
 * `/features` — everything the app does, grouped, one line each, then what is not built yet
 *.
 *
 * It draws `features.ts` and holds no copy of its own beyond the header, which is the whole point of
 * the file: the tour, the hero's secondary links and this page all read one list, so a feature that
 * was removed cannot survive on a page nobody remembered to edit.
 *
 * ── WHAT THE REDESIGN CHANGED ──────────────────────────────────────────────────────────────────
 *
 * · IT FOLLOWS THE THEME. It was near-black in both, the one screen of the site that ignored a light
 *   system. It is the site's neutral base now (`mini-site.css`), light and dark.
 * · THE ROADMAP IS ITS OWN SECTION. Ten rows used to carry an orange "Not built. Deferred…" note in
 *   the accent colour, which on a page about what works read as the headline. The unbuilt rows
 *   (`status: "later"`) are listed once, at the end, under "Roadmap", each with its reason. Rows that
 *   work with a limit keep their footnote in their group — in the muted ink, not in an accent.
 * · THE ACCENT MEANS A PRODUCT. A group that belongs to Mini for Websites wears coral; the rest are
 *   Mini Code's and wear orange. Nothing else on the page is coloured.
 *
 * IT BOOTS NOTHING, and it is lazy (`Root.vue`), so a reader who never follows the link never
 * downloads it.
 */
import "./mini-site.css";
import SiteBar from "./SiteBar.vue";
import { FEATURES, builtGroups, featuresIn, roadmap, type FeatureGroup } from "./features.js";
import { goTo } from "../mini/nav.js";
import { FREE_LINE } from "./sections.js";

const GROUPS = builtGroups();
const LATER = roadmap();
/** Built rows only: a count that quietly included the roadmap would be the drift this page exists to prevent. */
const BUILT = FEATURES.length - LATER.length;

/** Which product a group belongs to, for its accent. Mirrors `features.ts`' own side split. */
const WEB_GROUPS: readonly FeatureGroup[] = ["Your websites", "Website chat", "Looks", "Languages"];
function frameOf(group: FeatureGroup): string {
  return WEB_GROUPS.includes(group) ? "mini-web" : "mini-code";
}
</script>

<template>
  <!-- `dir="ltr"`, like the landing: English marketing copy under a `dir="rtl"` document would get
       every full stop moved to the wrong end of the sentence. -->
  <div class="features" dir="ltr">
    <SiteBar current="features" />

    <main class="features-main">
      <header class="features-head">
        <h1 class="features-title">Everything it does</h1>
        <p class="features-lead">
          Grouped by what the browser gives it. Where a feature works with a limit, the row says so, and what is not built
          yet is on the roadmap at the end.
        </p>
        <p class="features-count">{{ BUILT }} features · {{ GROUPS.length }} groups · {{ LATER.length }} on the roadmap</p>
      </header>

      <section v-for="group in GROUPS" :key="group" class="features-group" :class="frameOf(group)">
        <h2 class="features-group-name">{{ group }}</h2>
        <ul class="features-rows">
          <li v-for="row in featuresIn(group)" :key="row.title" class="features-row">
            <div class="features-row-main">
              <h3 class="features-row-title">{{ row.title }}</h3>
              <p class="features-row-line">{{ row.line }}</p>
              <p v-if="row.footnote" class="features-row-note">{{ row.footnote }}</p>
            </div>
            <a v-if="row.tryHref" class="features-try" :href="row.tryHref">Try</a>
          </li>
        </ul>
      </section>

      <section id="roadmap" class="features-group features-roadmap" aria-labelledby="roadmap-title">
        <h2 id="roadmap-title" class="features-group-name">Roadmap</h2>
        <p class="features-roadmap-lead">Not built yet. Each row says why, and what to use today.</p>
        <ul class="features-rows">
          <li v-for="row in LATER" :key="row.title" class="features-row">
            <div class="features-row-main">
              <h3 class="features-row-title">
                {{ row.title }} <span class="features-later">Later</span>
              </h3>
              <p class="features-row-line">{{ row.line }}</p>
              <p v-if="row.footnote" class="features-row-note">{{ row.footnote }}</p>
            </div>
            <a v-if="row.tryHref" class="features-try" :href="row.tryHref">See it</a>
          </li>
        </ul>
      </section>
    </main>

    <footer class="features-foot">
      <!-- `sections.ts`'s own sentence: the hero, the `#free` band and this page must not be several
           slightly different promises about money. -->
      <p>{{ FREE_LINE }}</p>
      <div class="features-foot-acts">
        <button type="button" class="mini-btn mini-btn-quiet" @click="goTo('/')">Back to 00 Mini</button>
        <button type="button" class="mini-btn mini-btn-ink" @click="goTo('/app?tour')">Open the app</button>
      </div>
    </footer>
  </div>
</template>

<style>
/* Unscoped, prefixed `features-`: the rows are generated, and a scoped attribute on each is bytes for nothing. */
.features {
  height: 100%;
  overflow-y: auto;
  overscroll-behavior-y: contain;
  background: var(--mini-bg);
  color: var(--mini-ink);
  font-family: var(--font-sans);
}
.features-main,
.features-foot {
  width: 100%;
  max-width: 52rem;
  margin: 0 auto;
  padding: 0 20px;
}
.features-head {
  padding: 36px 0 28px;
}
.features-title {
  margin: 0;
  font: 650 clamp(38px, 6vw, 56px) / 1.05 var(--font-sans);
  letter-spacing: -0.04em;
}
.features-lead {
  margin: 14px 0 0;
  max-width: 36rem;
  color: var(--mini-ink-2);
  font-size: 15px;
  line-height: 1.65;
}
.features-count {
  margin: 12px 0 0;
  color: var(--mini-muted);
  font: 400 12px/1.5 var(--font-mono);
  letter-spacing: 0.04em;
}

.features-group {
  margin: 0 0 16px;
  padding: 18px 20px 8px;
  border: 1px solid var(--mini-line);
  border-radius: 18px;
  background: var(--mini-surface);
}
.features-group-name {
  display: flex;
  align-items: center;
  gap: 8px;
  margin: 0 0 6px;
  color: var(--mini-muted);
  font: 600 11.5px/1.4 var(--font-mono);
  letter-spacing: 0.12em;
  text-transform: uppercase;
}
/* The product's mark on its group: one dot of its accent, and nothing else coloured. */
.features-group-name::before {
  content: "";
  flex: none;
  width: 7px;
  height: 7px;
  border-radius: 50%;
  background: var(--half-accent, var(--mini-muted));
}
.features-rows {
  margin: 0;
  padding: 0;
  list-style: none;
}
.features-row {
  display: flex;
  align-items: flex-start;
  gap: 16px;
  padding: 12px 0;
  border-top: 1px solid var(--mini-line);
}
.features-row:first-child {
  border-top: 0;
}
.features-row-main {
  flex: 1 1 auto;
  min-width: 0;
}
.features-row-title {
  margin: 0;
  font-size: 15.5px;
  font-weight: 600;
}
.features-row-line {
  margin: 4px 0 0;
  color: var(--mini-ink-2);
  font-size: 14px;
  line-height: 1.6;
}
/* A limit is information, not an alarm: the muted ink, the same size as the line above it. */
.features-row-note {
  margin: 6px 0 0;
  color: var(--mini-muted);
  font-size: 13px;
  line-height: 1.55;
}
.features-try {
  flex: none;
  border: 1px solid var(--mini-line-strong);
  border-radius: 999px;
  padding: 4px 12px;
  color: inherit;
  text-decoration: none;
  font: 500 12.5px/1.5 var(--font-sans);
}
.features-try:hover {
  border-color: var(--half-accent, var(--mini-ink-2));
}

.features-roadmap {
  background: transparent;
  border-style: dashed;
  border-color: var(--mini-line-strong);
}
.features-roadmap .features-group-name::before {
  background: var(--mini-muted);
}
.features-roadmap-lead {
  margin: 0 0 4px;
  color: var(--mini-muted);
  font-size: 13.5px;
}
.features-later {
  display: inline-block;
  margin-inline-start: 6px;
  border: 1px solid var(--mini-line-strong);
  border-radius: 999px;
  padding: 0 7px;
  color: var(--mini-muted);
  font: 500 10.5px/1.6 var(--font-mono);
  letter-spacing: 0.04em;
  vertical-align: 0.15em;
}

.features-foot {
  padding-top: 20px;
  padding-bottom: 80px;
  color: var(--mini-muted);
  font-size: 13.5px;
  line-height: 1.6;
}
.features-foot p {
  margin: 0 0 14px;
}
.features-foot-acts {
  display: flex;
  flex-wrap: wrap;
  gap: 10px;
}
.features :focus-visible {
  outline: 2px solid var(--mini-ink);
  outline-offset: 2px;
  border-radius: 6px;
}
@media (max-width: 520px) {
  .features-main,
  .features-foot {
    padding: 0 16px;
  }
  .features-group {
    padding: 14px 14px 6px;
  }
}
</style>
