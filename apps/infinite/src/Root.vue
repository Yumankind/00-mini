<script setup lang="ts">
/**
 * WHICH SCREEN THIS URL IS — the whole of the app's routing (`src/mini/nav.ts`).
 *
 * Five answers, and only ONE of them starts anything:
 *
 *   `/app` (and every deep link the app already answers — `?claim=`, `?receive`, `#receive`)
 *       the app, full screen, which boots the agent, opens the vault and takes the page tools.
 *   `/`   the split landing.
 *   `/avatars`   the face gallery, a review page.
 *   `/features`  the feature list.
 *   `/demo`      the demo website, where the REAL embed is loaded from this origin's `/e/<ref>.js`.
 *
 * There is no router: five screens do not pay for one, and `popstate` is the only event any of them
 * needs. The order the questions are asked in is the contract, and it is pinned by a test rather
 * than left implicit here — a screen that won over a one-time claim grant would spend somebody's
 * grant on a marketing page, and it would type-check perfectly.
 *
 * ── WHY THE LANDING NO LONGER BOOTS AN AGENT ───────────────────────────────────────────────────
 *
 * It used to, and the reason was good: the widget in the corner of the landing was not a picture of
 * the product, it was the product, so this file did the minimum `App.vue` does on mount — theme,
 * offline, the move receipt, the agent, the vault, the event bus — and handed it all back when the
 * app took over.
 *
 * The split landing removes the reason. The right half of the
 * page is now the widget's showcase, a reel of what it does, and a live widget moving in the corner
 * ON TOP of a movie of a widget moving in the corner is two things moving and no message. So the
 * landing mounts no widget, boots no agent and installs no page tools, and the place where the
 * widget is real is `/demo` — a page that is plainly not the landing, running the shipped embed.
 *
 * What is left here is the one thing that belongs to the DOCUMENT rather than to any screen: the
 * theme. `startTheme()` is applied once, whichever of the five this is.
 *
 * ── AND ONE THING THAT BELONGS TO THE LANDING SHELL: OUR OWN WEBSITE CHAT ──────────────────────
 *
 * The paragraph above still holds — the landing boots no agent of its own, and the reel is still a
 * movie rather than a live widget. What is mounted on `/` and `/features` is not ours to boot at all:
 * it is the website chat of the one Overblast workspace we own, the same one line
 * a customer pastes, loaded from this origin's `/e/<ref>.js` (`landing/site-agent.ts`). A site that
 * sells a companion in the corner and does not have one is an argument against itself. With
 * `VITE_MINI_SITE_AGENT_ID` unset, nothing is mounted.
 *
 * It is mounted HERE, in the shell, rather than in either page, for the reason every other rule in
 * this file is here: there is one document and two landing screens, and a widget mounted per screen
 * would be torn down and started again — a new conversation, a new crawl — every time somebody read
 * the feature list. The shell watches ONE boolean, so walking `/` → `/features` changes nothing and
 * walking into the app takes the widget off the page with it.
 */
import { computed, defineAsyncComponent, onBeforeUnmount, onMounted, ref, watch } from "vue";
import UpdateBanner from "./components/UpdateBanner.vue";
import { startTheme } from "./state/install.js";
import { mountSiteAgent, wantsSiteAgent, type MountedSiteAgent } from "./landing/site-agent.js";
import { currentUrl, isAppUrl, isAvatarsUrl, isDemoUrl, isFeaturesUrl } from "./mini/nav.js";
import { applyRouteMeta, routeMeta } from "./mini/route-meta.js";

/**
 * THE APP IS LAZY, LIKE EVERY OTHER SCREEN, AND IT IS THE ONE THAT MATTERS MOST (2026-09-25).
 *
 * It was the last static import in this file, and a static import is not a branch: `v-else-if`
 * decides what RENDERS, but everything this module imports is fetched and executed before anything
 * renders at all. So `/`, `/features` and `/demo` each downloaded and ran the whole app — the agent
 * runtime, the vault, the registry client, the power shell — as a 1.78 MB entry chunk (584 KB gz),
 * and only then asked for the 47 KB landing chunk that is the page somebody came to read. A marketing
 * page that costs a whole application to open is a marketing page that has lost the argument before
 * its first sentence.
 *
 * Behind a dynamic import the app is a chunk of its own, fetched when the app screen is chosen and
 * not before. The five-way order below does not change — it is still `test/landing-routes.test.ts`'s
 * contract — and `test/landing-entry-split.test.ts` pins that no static import of `./App.vue` comes
 * back, because it would type-check perfectly and cost every visitor half a megabyte.
 */
const App = defineAsyncComponent(() => import("./App.vue"));

/**
 * THE THREE SCREENS THAT START NOTHING, and are loaded on demand so that their chunks cost nothing
 * to everybody who never opens them.
 *
 * `/avatars` is a review page: every avatar style and every animation, applied to no part of the
 * product. `/features` is prose. `/demo` is a page whose only live thing is the embed it loads by
 * script tag — ours, but not booted by us. None of the three wants an agent, and folding any of
 * them into the app's branch would start a whole one to look at a row of faces.
 */
const AvatarGallery = defineAsyncComponent(() => import("./avatars/AvatarGallery.vue"));
const FeaturesPage = defineAsyncComponent(() => import("./landing/FeaturesPage.vue"));
const DemoPage = defineAsyncComponent(() => import("./demo/DemoPage.vue"));

/**
 * THE LANDING IS LAZY TOO, AND THAT IS A BUDGET DECISION, not a loading one.
 *
 * The plan puts the landing at 60 KB gz including both reels. A
 * budget is only a budget if somebody can read the number, and a landing compiled into the entry
 * chunk has no number of its own: it is a share of one figure that also carries the app shell, and
 * nobody can tell whether a new scene cost 2 KB or 20.
 *
 * A dynamic import is the honest boundary. Forcing the split with `manualChunks` instead was tried
 * and is worse: a path rule cuts through modules the landing SHARES with the app — `EmbedSection`
 * reaches the whole registry stack for its minted tag — and rollup answers by duplicating them, so
 * the landing "chunk" measured 345 KB gz of mostly the app's own code. Here the shared modules stay
 * where they are used from and `LandingPage-*.js` is the landing, which is the thing with a budget.
 */
const LandingPage = defineAsyncComponent(() => import("./landing/LandingPage.vue"));

const url = ref(currentUrl());
const isAvatars = computed(() => isAvatarsUrl(url.value));
const isFeatures = computed(() => isFeaturesUrl(url.value));
const isDemo = computed(() => isDemoUrl(url.value));
const isApp = computed(() => !isAvatars.value && !isFeatures.value && !isDemo.value && isAppUrl(url.value));

/** `/` and `/features`, and nothing else on this origin (`landing/site-agent.ts` says why). */
const isLandingShell = computed(() => wantsSiteAgent(url.value));

function onPopState(): void {
  url.value = currentUrl();
}

/** The website chat while it is up, and the way to take it down again. */
let siteWidget: MountedSiteAgent | null = null;
/** `null` in every build with no site agent configured, and then this is all a no-op. */
function syncSiteWidget(on: boolean): void {
  if (on === !!siteWidget) return;
  if (on) siteWidget = mountSiteAgent();
  else {
    siteWidget?.stop();
    siteWidget = null;
  }
}

onMounted(() => {
  // The theme is the document's, not a screen's: it is applied once, whichever screen this is.
  startTheme();
  window.addEventListener("popstate", onPopState);
  // Mounted after the first paint and watched from there: the tag is `async` anyway, and a widget
  // fetched before the page it stands on has drawn would be a launcher over an empty screen.
  syncSiteWidget(isLandingShell.value);
  watch(isLandingShell, syncSiteWidget);
});

onBeforeUnmount(() => {
  window.removeEventListener("popstate", onPopState);
  syncSiteWidget(false);
});

watch(url, () => {
  // A screen change is a new page as far as a reader is concerned.
  window.scrollTo({ top: 0 });
});

/**
 * EACH PAGE'S OWN TITLE, DESCRIPTION AND CANONICAL URL (`src/mini/route-meta.ts`).
 *
 * Written here and not by each screen, for the reason the rest of this file exists: there is one
 * document, and the head belongs to it. Studio Vela's six pages are client-routed INSIDE the demo
 * screen, so a screen-level write would miss five of them; this watches the URL itself, which every
 * move on this origin changes (`nav.ts::goTo` and the browser's own Back both end in `popstate`).
 * The Worker writes the same words into the shell for the readers that never run this code, and on
 * the first load this finds them already right and writes nothing.
 */
onMounted(() => applyRouteMeta<Element>(document, routeMeta(url.value)));
watch(url, (next) => applyRouteMeta<Element>(document, routeMeta(next)));
</script>

<template>
  <AvatarGallery v-if="isAvatars" />
  <FeaturesPage v-else-if="isFeatures" />
  <!-- The demo's own pages live under `/demo` and are client-routed by the screen itself, so the URL
       is handed DOWN rather than read again in there: two readers of `location` on one screen is one
       reader too many, and this one already has a `popstate` listener. -->
  <DemoPage v-else-if="isDemo" :url="url" />
  <App v-else-if="isApp" />
  <LandingPage v-else />
  <!-- ONE LINE FOR ALL FIVE SCREENS. A new build waiting is a fact about the ORIGIN, not about the
       screen somebody happens to be on, so the banner is mounted here rather than inside `App.vue`:
       a person reading the landing when a deploy lands is looking at the old bundle too. It draws
       nothing until `main.ts` hears from the service worker (`state/update.ts`). -->
  <UpdateBanner />
</template>
