<script setup lang="ts">
/**
 * `/demo` — the demo websites, where "try it" means the SHIPPED widget on a page that is not the
 * landing, and where the owner's side of it is on the same screen.
 *
 * ── TWO BUSINESSES, ONE ORIGIN ─────────────────────────────────────────────────────────────────
 *
 * Studio Vela (`/demo`, a portrait studio: guiding and leads) and Café Mira (`/demo/cafe`, a menu and
 * a basket: guiding through choices, and an honest line about checkout). The bar switches between
 * them; each has its own site file, knowledge file, suggested questions and launcher, and its own
 * widget identity (`businessRef`), so a conversation with the studio does not reappear at the café.
 *
 * ── THE OWNER VIEW IS BACK, AND THE BRAIN IS REAL ──────────────────────────
 *
 * Since 2026-09-18 `/demo` ran the site owner's real embed, and its Owner view could only say there
 * was nothing to show. Both rulings of 2026-09-25 hold at once now:
 *
 *   · THE OWNER SIMULATION IS IN THE TAB. The widget talks to the demo's in-page registry
 *     (`fake-registry.ts`); the visitor's journey, messages, leads and the café's order requests land
 *     here, and the Owner view reads them through the app's own components. Nothing of it leaves the
 *     browser.
 *   · THE FIRST ANSWER NEEDS NO DOWNLOAD. When the build names a demo agent (`landing/site-agent.ts
 *     ::demoAgent`, `MINI_DEMO_AGENT_ID`, falling back to the site's own), the in-page registry's card
 *     says the shop is linked to a workspace with a brain, and the widget's brain calls are relayed —
 *     and only they — to the real brain door (`brain-relay.ts`), capped per site per day by the door.
 *     The local model stays on offer in the panel, smaller, as an option.
 *
 * With no demo agent (a `vite dev`, a fork, the test suite) the card says "not linked" and the shop
 * answers from its own pages with the local model on offer, exactly as before.
 *
 * ── THE ORDER OF THE WIRING, WHICH IS LOAD-BEARING ─────────────────────────────────────────────
 *
 *   1. the demo's registry wraps `fetch` for this origin's `/infinite-demo/*`;
 *   2. the site-file route wraps it again and serves THE SHOP's own site file, knowledge and sitemap;
 *   3. the owner side is pointed at the same registry through one seam in `state/registry.ts`;
 *   4. and only THEN is the widget started (`embed-host.ts`), because the loader binds `fetch` once.
 *
 * Everything is unwound in reverse on the way off the page and on every switch of business, so
 * walking to `/app` finds this browser's real agent and not the demo's pretend one.
 *
 * ── THE BAR IS ONE ROW, ALSO ON THE PHONE (ruling, 2026-09-25) ─────────────────────────────────
 *
 * The honesty rule still holds — a reader must never be in doubt which of the two sites they are on,
 * so the bar is sticky and says "Demo site" — but it no longer wraps to three rows on a phone: the
 * two secondary doors fold into a "More" menu, the business switch shortens to the two names, and
 * Install stays. Every sentence on it is keyed, because the bar is the product speaking; the shops
 * behind it are their own English marketing.
 */
import { computed, onBeforeUnmount, onMounted, ref, watch } from "vue";
import "../landing/mini-site.css";
import CafeMira from "./CafeMira.vue";
import CustomisePane from "./CustomisePane.vue";
import InstallPane from "./InstallPane.vue";
import OwnerView from "./OwnerView.vue";
import StudioVela from "./StudioVela.vue";
import WordFace from "../landing/WordFace.vue";
import { useT } from "../i18n/vue.js";
import { demoAgent } from "../landing/site-agent.js";
import { goTo } from "../mini/nav.js";
import { createRegistryClient } from "../registry/client.js";
import { agentRef, drainInbox, loadRegistry, registryReady, useDemoRegistry } from "../state/registry.js";
import { startSitesWatch } from "../state/sites.js";
import { createBrainRelay, type BrainRelay } from "./brain-relay.js";
import { CAFE_NAME } from "./cafe.js";
import { demoSiteConfigWith, storedAppearance } from "./customise.js";
import {
  businessRef,
  createDemoRegistry,
  demoApiBase,
  demoAppIdFor,
  demoDeviceIdFor,
  type DemoRegistry,
} from "./fake-registry.js";
import { startEmbed, type EmbedHost } from "./embed-host.js";
import { businessOf } from "./pages.js";
import { DEMO_SITE_NAME, cafeSiteConfig, demoSiteConfig } from "./site-config.js";
import type { SiteConfig } from "../../embed/src/site-config.js";
import { installSiteFileRoute, type SiteFileRoute } from "./site-file.js";

const props = defineProps<{ url: string }>();
const { t } = useT();

/** Studio Vela's and the café's "own" origin, which is this one — the shops are served from `/demo`. */
const siteOrigin = computed(() => (typeof location === "undefined" ? "https://mini.0-0.chat" : location.origin));

const business = computed(() => businessOf(props.url));
const shopName = computed(() => (business.value === "cafe" ? CAFE_NAME : DEMO_SITE_NAME));
/** Each business is its own widget identity, derived from this browser's one agent ref. */
const shopRef = computed(() => (agentRef.value ? businessRef(agentRef.value, business.value) : null));
const deviceId = computed(() => (shopRef.value ? demoDeviceIdFor(shopRef.value) : ""));

type Slide = "owner" | "customise" | "install" | null;
const slide = ref<Slide>(null);
const moreOpen = ref(false);
const ready = ref(false);
const wired = ref(false);
/** Whether this build thinks on a real cloud brain (`brain-relay.ts`). Said in the Owner view. */
const cloud = ref(false);
/** Something new in the owner's inbox the reader has not looked at (the café's order request). */
const ownerDot = ref(false);
/** Bumped by Customise; every bump restarts the widget so it re-reads the site file. */
const generation = ref(0);
const scroller = ref<HTMLElement | null>(null);

/**
 * THE REAL `fetch`, captured before any demo wrapper exists: the relay's calls are the only ones that
 * go to the real registry, and they must not pass through the in-page one on the way.
 */
const realFetch: typeof fetch | null = typeof fetch === "undefined" ? null : fetch.bind(globalThis);
let relay: BrainRelay | null = null;
let registry: DemoRegistry | null = null;
let siteFile: SiteFileRoute | null = null;
let embed: EmbedHost | null = null;
let stopSites: (() => void) | null = null;
let contactTimer: ReturnType<typeof setTimeout> | null = null;

/**
 * THE SHOP'S OWN SETTINGS, read fresh on every request the widget makes for them — the business on
 * screen, with this visit's customisation merged in, and the shop's app id so the widget reads the
 * card (and finds the brain) on its first open rather than after its first message.
 */
function shopSiteFile(): SiteConfig {
  const base = business.value === "cafe" ? cafeSiteConfig() : demoSiteConfig();
  const chosen = storedAppearance();
  const document_ = chosen ? demoSiteConfigWith(chosen, base) : base;
  return shopRef.value ? { ...document_, appId: demoAppIdFor(shopRef.value) } : document_;
}

/**
 * IS THE WIDGET ACTUALLY TALKING TO THE DEMO'S REGISTRY? Measured, not assumed: has ANY request from
 * the widget reached the in-page registry within the batcher's first flush and a slow paint.
 */
function watchForContact(): void {
  if (contactTimer) clearTimeout(contactTimer);
  wired.value = true;
  contactTimer = setTimeout(() => {
    wired.value = (registry?.counts().requests ?? 0) > 0;
  }, 14_000);
}

/** Steps 1–4 for the business on screen. */
async function startShop(): Promise<void> {
  const ref_ = shopRef.value;
  // No ref means the mint failed (a browser with IndexedDB blocked): the shop still renders, with no
  // companion in the corner, which is visible and honest.
  if (!ref_) return;
  const origin = siteOrigin.value;
  registry = createDemoRegistry({ origin, ref: ref_, siteOrigin: origin, brain: relay, workspaceName: shopName.value });
  siteFile = installSiteFileRoute({ origin, read: shopSiteFile, business: () => business.value });
  const appId = demoAppIdFor(ref_);
  useDemoRegistry({
    appId,
    origin,
    client: createRegistryClient({
      appId,
      base: demoApiBase(origin),
      // The in-page registry verifies nothing and says so: there is no network here to protect.
      sign: async () => "demo",
    }),
  });
  stopSites = startSitesWatch();
  embed = await startEmbed({ origin, ref: ref_, apiBase: demoApiBase(origin) });
  watchForContact();
}

/** The same four, in reverse: the outermost `fetch` wrapper first. */
function stopShop(): void {
  if (contactTimer) clearTimeout(contactTimer);
  contactTimer = null;
  embed?.stop();
  embed = null;
  stopSites?.();
  stopSites = null;
  useDemoRegistry(null);
  siteFile?.uninstall();
  registry?.uninstall();
  siteFile = null;
  registry = null;
}

onMounted(async () => {
  if (!registryReady.value) await loadRegistry();
  const agent = demoAgent();
  relay = agent && realFetch ? createBrainRelay({ agent, origin: siteOrigin.value, fetchImpl: realFetch }) : null;
  cloud.value = !!relay;
  await startShop();
  ready.value = true;
});

onBeforeUnmount(stopShop);

/** A switch of business is a new website: a new widget, a new registry, a new owner view. */
watch(business, async () => {
  slide.value = slide.value === "owner" ? "owner" : null;
  stopShop();
  await startShop();
});

/** A page change inside a shop is a new page to a reader: the scroller goes back up. */
watch(
  () => props.url,
  () => scroller.value?.scrollTo({ top: 0 }),
);

/** Customise applied: start the widget again so it re-reads the site file, and watch the pill move. */
async function reapply(): Promise<void> {
  generation.value += 1;
  const ref_ = shopRef.value;
  if (!ref_) return;
  embed?.stop();
  embed = await startEmbed({ origin: siteOrigin.value, ref: ref_, apiBase: demoApiBase(siteOrigin.value) });
}

/** The café's basket sent an order request: file it where the owner reads, and mark the Owner view. */
function onOrder(text: string): void {
  registry?.fileFromSite({ kind: "task", text, page: typeof location === "undefined" ? "/demo/cafe" : location.pathname });
  ownerDot.value = true;
  // Into the owner's (in-memory) inbox now, so the Owner view shows it the moment it is opened.
  void drainInbox();
}

function open(next: Exclude<Slide, null>): void {
  moreOpen.value = false;
  slide.value = slide.value === next ? null : next;
  if (next === "owner") {
    ownerDot.value = false;
    // Leads, messages and orders the widget or the shop filed since the last look (the demo has no
    // live drain loop: that is the app's, and it files into this browser's own agent).
    void drainInbox();
  }
}
</script>

<template>
  <div ref="scroller" class="demo" :data-business="business" :data-brain="cloud ? 'cloud' : 'local'">
    <!-- ── the bar ────────────────────────────────────────────────────────────────────────────
         Sticky, always visible, ONE ROW on the phone too, in the site's own neutral: a reader must
         never be in doubt that the page below is a demo, or which of the two it is. -->
    <div class="demo-bar" role="region" :aria-label="t('You are on a demo website')">
      <button type="button" class="demo-bar-home" :aria-label="t('Back to 00 Mini')" @click="goTo('/')">
        <WordFace /><span class="demo-bar-home-word">Mini</span>
      </button>
      <span class="demo-bar-tag">{{ t("Demo site") }}</span>
      <div class="demo-bar-switch" role="group" :aria-label="t('You are on a demo website')">
        <button type="button" :aria-pressed="business === 'vela'" @click="goTo('/demo')">
          <span class="demo-long">Studio Vela</span><span class="demo-short" aria-hidden="true">Studio</span>
        </button>
        <button type="button" :aria-pressed="business === 'cafe'" @click="goTo('/demo/cafe')">
          <span class="demo-long">Café Mira</span><span class="demo-short" aria-hidden="true">Café</span>
        </button>
      </div>
      <p class="demo-bar-say">{{ t("00 Mini is the companion in the corner") }}</p>
      <nav class="demo-bar-acts">
        <button
          type="button"
          class="demo-bar-btn demo-wide"
          :class="{ 'is-on': slide === 'owner', 'has-dot': ownerDot }"
          :aria-pressed="slide === 'owner'"
          @click="open('owner')"
        >{{ t("Owner view") }}</button>
        <button
          type="button"
          class="demo-bar-btn demo-wide"
          :class="{ 'is-on': slide === 'customise' }"
          :aria-pressed="slide === 'customise'"
          @click="open('customise')"
        >{{ t("Customise") }}</button>
        <button
          type="button"
          class="demo-bar-btn demo-narrow demo-bar-more"
          :class="{ 'has-dot': ownerDot }"
          :aria-label="t('More')"
          aria-haspopup="menu"
          :aria-expanded="moreOpen"
          @click="moreOpen = !moreOpen"
        >⋯</button>
        <button
          type="button"
          class="demo-bar-btn demo-bar-btn-lead"
          :class="{ 'is-on': slide === 'install' }"
          :aria-pressed="slide === 'install'"
          @click="open('install')"
        >
          <span class="demo-long">{{ t("Install on your website") }}</span><span class="demo-short">{{ t("Install") }}</span>
        </button>
      </nav>
      <div v-if="moreOpen" class="demo-bar-menu" role="menu">
        <button type="button" role="menuitem" @click="open('owner')">{{ t("Owner view") }}</button>
        <button type="button" role="menuitem" @click="open('customise')">{{ t("Customise") }}</button>
        <button type="button" role="menuitem" @click="goTo('/')">{{ t("Back to 00 Mini") }}</button>
      </div>
    </div>

    <CafeMira v-if="business === 'cafe'" :url="props.url" @order="onOrder" />
    <StudioVela v-else :url="props.url" />

    <p v-if="ready && !agentRef" class="demo-nocompanion">
      {{ t("This browser would not mint an agent, so there is no companion in the corner.") }}
    </p>

    <!-- ── the slide-overs ────────────────────────────────────────────────────────────────────
         420 px against the end edge, and the full width on a phone. One at a time. -->
    <div v-if="slide" class="demo-scrim" @click="slide = null" />
    <aside
      v-if="slide"
      class="demo-slide"
      role="dialog"
      aria-modal="false"
      :aria-label="slide === 'owner' ? t('Owner view') : slide === 'customise' ? t('Customise') : t('Install on your website')"
    >
      <header class="demo-slide-head">
        <h2 class="demo-slide-title">
          {{ slide === "owner" ? t("Owner view") : slide === "customise" ? t("Customise") : t("Install on your website") }}
        </h2>
        <button type="button" class="demo-slide-close" :aria-label="t('Close')" @click="slide = null">×</button>
      </header>
      <div class="demo-slide-body">
        <OwnerView
          v-if="slide === 'owner'"
          :key="business"
          :site-origin="siteOrigin"
          :device-id="deviceId"
          :wired="wired"
        />
        <CustomisePane v-else-if="slide === 'customise'" :key="generation" @apply="reapply" />
        <InstallPane v-else />
      </div>
    </aside>
  </div>
</template>

<style>
/* Unscoped, prefixed `demo-`. The widget mounts its own closed shadow root and inherits none of it. */
.demo {
  height: 100%;
  overflow-y: auto;
  overscroll-behavior-y: contain;
  background: var(--mini-bg);
  color: var(--mini-ink);
  font-family: var(--font-sans);
}

.demo-bar {
  position: sticky;
  top: 0;
  z-index: 20;
  display: flex;
  align-items: center;
  gap: 8px;
  min-height: 48px;
  padding: 7px 14px;
  background: var(--mini-bg);
  color: var(--mini-ink);
  border-bottom: 1px solid var(--mini-line);
  font-size: 13px;
}
.demo-bar-home {
  display: inline-flex;
  align-items: center;
  flex: none;
  border: 0;
  background: none;
  padding: 4px 2px;
  color: inherit;
  cursor: pointer;
  font: 600 14.5px/1.2 var(--font-sans);
}
.demo-bar-tag {
  flex: none;
  border-radius: 999px;
  padding: 3px 9px;
  background: var(--mini-surface-2);
  color: var(--mini-ink-2);
  font: 600 11.5px/1.4 var(--font-sans);
  white-space: nowrap;
}
/* The business switch: a segmented pair, the one on screen filled with the ink. */
.demo-bar-switch {
  display: inline-flex;
  flex: none;
  border: 1px solid var(--mini-line-strong);
  border-radius: 999px;
  padding: 2px;
}
.demo-bar-switch button {
  border: 0;
  border-radius: 999px;
  padding: 3px 11px;
  background: transparent;
  color: var(--mini-ink-2);
  cursor: pointer;
  white-space: nowrap;
  font: 500 12.5px/1.5 var(--font-sans);
}
.demo-bar-switch button[aria-pressed="true"] {
  background: var(--mini-ink);
  color: var(--mini-bg);
}
.demo-bar-say {
  flex: 1 1 auto;
  min-width: 0;
  margin: 0 0 0 6px;
  overflow: hidden;
  color: var(--mini-muted);
  text-overflow: ellipsis;
  white-space: nowrap;
}
.demo-bar-acts {
  display: flex;
  align-items: center;
  gap: 6px;
  flex: none;
  margin-inline-start: auto;
}
.demo-bar-btn {
  position: relative;
  border: 1px solid var(--mini-line-strong);
  border-radius: 999px;
  padding: 4px 12px;
  background: transparent;
  color: inherit;
  cursor: pointer;
  white-space: nowrap;
  font: 500 12.5px/1.5 var(--font-sans);
}
.demo-bar-btn:hover {
  border-color: var(--mini-ink-2);
}
.demo-bar-btn.is-on {
  background: var(--mini-ink);
  border-color: var(--mini-ink);
  color: var(--mini-bg);
}
/* "Install on your website" is Mini for Websites' own call, so it is that product's coral. */
.demo-bar-btn-lead {
  border-color: var(--mini-web);
  background: var(--mini-web);
  color: var(--mini-on-accent);
  font-weight: 600;
}
.demo-bar-btn-lead:hover {
  border-color: var(--mini-web);
  opacity: 0.9;
}
/* Something new for the owner: a coral dot on the door to it, gone once it is opened. */
.demo-bar-btn.has-dot::after {
  content: "";
  position: absolute;
  top: -2px;
  right: -2px;
  width: 8px;
  height: 8px;
  border-radius: 50%;
  background: var(--mini-web);
  box-shadow: 0 0 0 2px var(--mini-bg);
}
.demo-bar-menu {
  position: absolute;
  top: calc(100% + 6px);
  right: 12px;
  display: flex;
  flex-direction: column;
  min-width: 12rem;
  padding: 6px;
  border: 1px solid var(--mini-line-strong);
  border-radius: 14px;
  background: var(--mini-surface);
  box-shadow: var(--mini-shadow);
}
.demo-bar-menu button {
  border: 0;
  border-radius: 9px;
  padding: 9px 12px;
  background: transparent;
  color: var(--mini-ink);
  cursor: pointer;
  text-align: start;
  font: 500 14px/1.3 var(--font-sans);
}
.demo-bar-menu button:hover {
  background: var(--mini-surface-2);
}
.demo-bar :focus-visible {
  outline: 2px solid var(--mini-ink);
  outline-offset: 2px;
}
.demo-short,
.demo-narrow {
  display: none;
}
@media (max-width: 1100px) {
  .demo-bar-say {
    display: none;
  }
}
/* ONE ROW ON THE PHONE: the two secondary doors fold into "More", the names and Install shorten. */
@media (max-width: 720px) {
  .demo-bar {
    gap: 6px;
    padding: 7px 10px;
  }
  .demo-bar-home-word,
  .demo-wide,
  .demo-long {
    display: none;
  }
  .demo-short {
    display: inline;
  }
  .demo-narrow {
    display: inline-block;
  }
  .demo-bar-switch button {
    padding: 3px 9px;
  }
  .demo-bar-btn {
    padding: 4px 10px;
  }
}

.demo [data-infinite-agent="root"],
body > [data-infinite-agent="root"] {
  isolation: isolate;
  position: relative;
  z-index: 10;
}

.demo-nocompanion {
  max-width: 40rem;
  margin: 0 auto;
  padding: 0 24px 60px;
  font-size: 13px;
  line-height: 1.7;
  color: var(--color-ink-dim);
}

/* ── the slide-overs ──────────────────────────────────────────────────────────────────────────
   They wear the APP's tokens, not the shop's and not the landing's, because what is inside two of
   them is the app: `WebsiteSection` and the rest are the same components as in `/app`, and giving
   them a third palette would be showing a reader a screen they will never see again. */
.demo-scrim {
  position: fixed;
  inset: 0;
  z-index: 30;
  background: rgb(0 0 0 / 28%);
}
.demo-slide {
  position: fixed;
  inset-block: 0;
  inset-inline-end: 0;
  z-index: 31;
  display: flex;
  flex-direction: column;
  width: 420px;
  max-width: 100vw;
  background: var(--color-void);
  color: var(--color-ink);
  border-inline-start: 1px solid var(--color-line);
  box-shadow: -12px 0 40px rgb(0 0 0 / 18%);
}
@media (max-width: 520px) {
  .demo-slide {
    width: 100vw;
  }
}
.demo-slide-head {
  flex: none;
  display: flex;
  align-items: center;
  gap: 10px;
  height: 48px;
  padding: 0 8px 0 16px;
  border-bottom: 1px solid var(--color-line);
}
.demo-slide-title {
  margin: 0;
  font-size: 13.5px;
  font-weight: 600;
}
.demo-slide-close {
  margin-inline-start: auto;
  width: 32px;
  height: 32px;
  border: 0;
  border-radius: 10px;
  background: transparent;
  color: var(--color-ink-dim);
  cursor: pointer;
  font-size: 20px;
  line-height: 1;
}
.demo-slide-close:hover {
  background: var(--color-panel-2);
  color: var(--color-ink);
}
.demo-slide-body {
  flex: 1 1 auto;
  min-height: 0;
  display: flex;
  flex-direction: column;
}
.demo-slide :focus-visible {
  outline: 2px solid color-mix(in srgb, var(--color-phosphor) 40%, transparent);
  outline-offset: 1px;
}

/* ── owner view ───────────────────────────────────────────────────────────────────────────── */
.demo-owner {
  display: flex;
  flex-direction: column;
  min-height: 0;
  flex: 1 1 auto;
}
.demo-owner-say,
.demo-owner-warn {
  flex: none;
  margin: 0;
  padding: 9px 16px;
  border-bottom: 1px solid var(--color-line);
  font-size: 11px;
  line-height: 1.55;
  color: var(--color-ink-dim);
}
.demo-owner-warn {
  color: var(--color-amber);
}
.demo-owner-col {
  flex: 1 1 auto;
  min-height: 0;
}
.demo-owner-tabs {
  flex: none;
  display: flex;
  gap: 6px;
  padding: 8px 16px;
  border-bottom: 1px solid var(--color-line);
}
.demo-owner-tab {
  border: 1px solid var(--color-line);
  border-radius: 999px;
  padding: 3px 12px;
  background: transparent;
  color: var(--color-ink-dim);
  cursor: pointer;
  font: 500 11.5px/1.6 var(--font-sans);
}
.demo-owner-tab:hover {
  color: var(--color-ink);
}
.demo-owner-tab.is-on {
  border-color: transparent;
  background: var(--color-panel-2);
  color: var(--color-ink);
}

/* ── Customise ─────────────────────────────────────────────────────────────────────────────── */
.demo-cust {
  flex: 1 1 auto;
  min-height: 0;
  overflow-y: auto;
  padding: 16px;
}
.demo-cust-block {
  padding-bottom: 22px;
  margin-bottom: 22px;
  border-bottom: 1px solid var(--color-line);
}
.demo-cust-h {
  margin: 0;
  font-size: 13px;
  font-weight: 600;
}
.demo-cust-note {
  margin: 6px 0 0;
  font-size: 11.5px;
  line-height: 1.6;
  color: var(--color-ink-dim);
}
.demo-cust-row {
  display: flex;
  align-items: center;
  gap: 4px;
  margin-top: 14px;
}
.demo-cust-arrow {
  flex: none;
  width: 28px;
  height: 28px;
  border: 0;
  border-radius: 999px;
  background: transparent;
  color: var(--color-ink-dim);
  cursor: pointer;
  font-size: 19px;
  line-height: 1;
}
.demo-cust-arrow:hover {
  background: var(--color-panel-2);
  color: var(--color-ink);
}
.demo-cust-stage {
  flex: 1 1 auto;
  display: flex;
  align-items: center;
  justify-content: center;
  gap: 8px;
  min-height: 78px;
}
.demo-cust-slot {
  display: grid;
  place-items: center;
  border: 0;
  border-radius: 12px;
  padding: 4px;
  background: transparent;
  cursor: pointer;
  opacity: 0.45;
  transition: opacity 0.16s ease-out;
}
.demo-cust-slot.is-on {
  opacity: 1;
  background: var(--color-panel);
}
.demo-cust-slot:hover {
  opacity: 0.85;
}
.demo-cust-glyph {
  display: grid;
  place-items: center;
  color: var(--color-ink-faint);
}
.demo-cust-face-name {
  margin: 8px 0 0;
  text-align: center;
  font-size: 11.5px;
  color: var(--color-ink-dim);
}
.demo-cust-swatches {
  display: flex;
  gap: 8px;
  margin-top: 14px;
}
.demo-cust-swatch {
  width: 24px;
  height: 24px;
  border: 2px solid transparent;
  border-radius: 999px;
  cursor: pointer;
  padding: 0;
}
.demo-cust-swatch.is-on {
  border-color: var(--color-ink);
}
.demo-cust-label {
  margin: 16px 0 7px;
  font: 500 10.5px/1.4 var(--font-mono);
  letter-spacing: 0.1em;
  text-transform: uppercase;
  color: var(--color-ink-faint);
}
.demo-cust-chips {
  display: flex;
  gap: 6px;
  flex-wrap: wrap;
}
.demo-cust-chip {
  border: 1px solid var(--color-line);
  border-radius: 999px;
  padding: 3px 10px;
  background: transparent;
  color: var(--color-ink-dim);
  cursor: pointer;
  font: 400 11.5px/1.5 var(--font-mono);
}
.demo-cust-chip:hover {
  color: var(--color-ink);
}
.demo-cust-chip.is-on {
  border-color: transparent;
  background: var(--color-panel-2);
  color: var(--color-ink);
}
.demo-cust-foot {
  margin: 0;
  font-size: 11px;
  line-height: 1.6;
  color: var(--color-ink-faint);
}
.demo-cust-reset {
  border: 0;
  background: none;
  padding: 0;
  margin-inline-start: 5px;
  color: var(--color-phosphor);
  cursor: pointer;
  font: inherit;
  text-decoration: underline;
}

/* ── install ──────────────────────────────────────────────────────────────────────────────── */
.demo-install {
  flex: 1 1 auto;
  min-height: 0;
  overflow-y: auto;
  padding: 18px 16px 28px;
}
.demo-install-say {
  margin: 0;
  font-size: 13px;
  line-height: 1.65;
  color: var(--color-ink-dim);
}
.demo-install-code {
  margin-top: 14px;
  border: 1px solid var(--color-line);
  border-radius: 12px;
  padding: 12px;
  background: var(--color-card);
  overflow-x: auto;
}
.demo-install-code code {
  font: 400 11.5px/1.65 var(--font-mono);
  color: var(--color-phosphor);
  word-break: break-all;
}
.demo-install-copy {
  display: flex;
  align-items: center;
  justify-content: center;
  gap: 8px;
  width: 100%;
  margin-top: 12px;
  border: 0;
  border-radius: 12px;
  padding: 12px;
  cursor: pointer;
  background: var(--color-ink);
  color: var(--color-void);
  font: 600 13.5px/1.2 var(--font-sans);
}
.demo-install-copy:disabled {
  opacity: 0.45;
  cursor: default;
}
.demo-install-steps {
  margin: 22px 0 0;
  padding-inline-start: 20px;
  display: flex;
  flex-direction: column;
  gap: 12px;
  font-size: 12.5px;
  line-height: 1.65;
  color: var(--color-ink-dim);
}
.demo-install-steps b {
  display: block;
  color: var(--color-ink);
  font-weight: 600;
}
.demo-install-foot {
  margin: 22px 0 0;
  font-size: 11.5px;
  line-height: 1.6;
  color: var(--color-ink-faint);
}
</style>
