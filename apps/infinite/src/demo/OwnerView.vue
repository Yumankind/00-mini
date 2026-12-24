<script setup lang="ts">
/**
 * "OWNER VIEW" ON `/demo` — the REAL owner components, fed by what you just did on the demo shop.
 *
 * ── NOTHING IN HERE IS A DEMO COMPONENT ────────────────────────────────────────────────────────
 *
 * `WebsiteSection`, `SiteVisitors`, `VisitorTimeline` and `ErrorsPane` are the app's own, unchanged,
 * reading `state/sites.ts` and `state/registry.ts` exactly as they do inside `/app`. The only thing
 * this file provides is the slide-over they sit in and the three-way column state — websites, then
 * visitors, then one visitor's timeline (or the errors) — which is the same shape the sidebar has.
 *
 * That is the whole reason the demo has a fake registry at the WIRE rather than a fake store: had the
 * data been injected into the components, this screen would prove that the components can draw, and
 * the thing a reader wants proved is that the widget REPORTS. Here the chain is real from the click
 * on the shop to the row on this screen: the embed's journey buffer → its telemetry batcher → a POST
 * → `fake-registry.ts` → `registry/client.ts` → `state/sites.ts` → these four components.
 *
 * ── THE PERSON TRYING THE DEMO IS THE VISITOR ──────────────────────────────────────────────────
 *
 * There is one device id in this tab (`demoDeviceIdFor`), so the list has one visitor and it is the
 * reader. Their name and face are `visitorIdentity`'s, which is the product's own answer and not a
 * label invented for a demo — which is why the timeline opens on them by default rather than making
 * somebody hunt for themselves in a list of one.
 *
 * ── THE LINE AT THE TOP IS NOT DECORATION ──────────────────────────────────────────────────────
 *
 * It says nothing left the browser, because nothing did, and because a screen showing a stranger's
 * journey with no such line would be teaching the wrong lesson about a product whose pitch is where
 * data goes. It is keyed: this is product UI, not the demo shop's marketing.
 */
import { computed, onMounted, onUnmounted, ref, watch } from "vue";
import ErrorsPane from "../components/ErrorsPane.vue";
import SiteVisitors from "../components/SiteVisitors.vue";
import VisitorTimeline from "../components/VisitorTimeline.vue";
import WebsiteSection from "../components/WebsiteSection.vue";
import { useT } from "../i18n/vue.js";
import {
  closeSite,
  openSite,
  refreshErrors,
  refreshSites,
  resetSitesState,
  siteOpen,
  siteVisitors,
} from "../state/sites.js";
import {
  closeWebsiteConversation,
  openWebsiteConversation,
  websiteDevice,
} from "../state/website-thread.js";

const props = defineProps<{
  /** The website the demo pretends to be, as the fake registry files it. */
  siteOrigin: string;
  /** This tab's one visitor — the person reading. */
  deviceId: string;
  /** False when the shipped bundle could not be pointed at the demo's registry (`embed-host.ts`). */
  wired: boolean;
}>();

const { t } = useT();

const errorsOpen = ref(false);

/** Which of the four the column is showing. `errors` is a leaf, the way one visitor is. */
const showing = computed<"sites" | "visitors" | "visitor" | "errors">(() => {
  if (errorsOpen.value) return "errors";
  if (websiteDevice.value) return "visitor";
  return siteOpen.value ? "visitors" : "sites";
});

function openVisitor(deviceId: string): void {
  errorsOpen.value = false;
  void openWebsiteConversation(deviceId);
}

function back(): void {
  if (errorsOpen.value) {
    errorsOpen.value = false;
    return;
  }
  if (websiteDevice.value) {
    closeWebsiteConversation();
    return;
  }
  closeSite();
}

/**
 * OPEN ON THE SITE, NOT ON THE LIST OF SITES. There is exactly one website here and the reader came to
 * see what happened on it — a first screen whose only content is one row to press is a screen that
 * exists to be got past. The row is still there, above the list, which is where the sidebar has it.
 */
onMounted(() => {
  /**
   * A CLEAN READ EVERY TIME THE SLIDE-OVER OPENS, and it is not tidiness.
   *
   * `loadSession` caches a visit's events for the life of the tab and never re-reads them
   * (`state/sites.ts` says why: a session's events are a record of something that already happened,
   * and re-reading per press would be a request for a list that cannot have changed). That is right
   * for an owner reading yesterday's traffic and wrong here, where the reader pressed "Break
   * something" nine seconds ago and is opening this panel to see it. The demo's whole claim is that
   * what you just did shows up — so the store starts from nothing on every open, and the sessions,
   * the journey and the errors are all read again.
   *
   * WHILE it is open, the visitor LIST is live (the held poll) and one visit's journey is not. A
   * reader who does something else on the shop closes the panel and opens it again, which is the
   * gesture they would make anyway.
   */
  resetSitesState();
  void refreshSites();
  void refreshErrors();
  openSite(props.siteOrigin);
});

/**
 * And once there is a visitor, open them — ONCE.
 *
 * Watched rather than done at mount, because the first telemetry batch is ten seconds of journey away
 * (`embed/src/journey/telemetry.ts`, `FLUSH_MS`) and a slide-over opened in the first moments would
 * otherwise sit on an empty list for ever.
 *
 * ONCE, and the flag is the whole fix: a watch that re-opened the visitor whenever the list changed
 * made the visitor LIST unreachable — pressing Back went up a level, the held poll answered, the
 * length moved, and the timeline jumped straight back over the list. Which took the Errors pane with
 * it, because that is where its entry is. Found in the live pass.
 */
let jumped = false;
watch(
  () => siteVisitors.value.length,
  (n) => {
    if (jumped || n === 0 || websiteDevice.value || errorsOpen.value) return;
    jumped = true;
    openVisitor(props.deviceId);
  },
  { immediate: true },
);

onUnmounted(() => {
  closeWebsiteConversation();
  closeSite();
});
</script>

<template>
  <div class="demo-owner">
    <p class="demo-owner-say">
      {{ t("Nothing leaves this browser: this view is fed by a stand-in registry inside the page.") }}
    </p>

    <p v-if="!wired" class="demo-owner-warn">
      {{ t("This build of the companion cannot reach the demo's registry, so nothing will appear here.") }}
    </p>

    <!--
      TWO DOORS, ALWAYS BOTH REACHABLE.

      In the app the Errors pane is at the foot of a site's visitor list, which is right in a sidebar
      somebody lives in. In a 420 px slide-over that a reader opens for ninety seconds it was one
      level too deep — and the live pass found worse than deep: the list is where the entry is, and
      the list is the screen the demo skips past on the way to the one visitor there is. So the two
      lists the demo has anything to put in get a chip each, at the top, and the visitor column keeps
      its own Back for the level inside it.
    -->
    <div class="demo-owner-tabs" role="group" :aria-label="t('Owner view')">
      <button
        type="button"
        class="demo-owner-tab"
        :class="{ 'is-on': !errorsOpen }"
        :aria-pressed="!errorsOpen"
        @click="errorsOpen = false"
      >{{ t("Visitors") }}</button>
      <button
        type="button"
        class="demo-owner-tab"
        :class="{ 'is-on': errorsOpen }"
        :aria-pressed="errorsOpen"
        @click="errorsOpen = true"
      >{{ t("Errors") }}</button>
    </div>

    <!-- The website row, always visible: it is the heading of everything below it. -->
    <WebsiteSection v-if="showing === 'sites'" @site="openSite" @all="openSite(props.siteOrigin)" />

    <div v-else class="demo-owner-col">
      <SiteVisitors
        v-if="showing === 'visitors'"
        @back="back"
        @visitor="openVisitor"
        @errors="errorsOpen = true"
      />
      <ErrorsPane
        v-else-if="showing === 'errors'"
        @close="errorsOpen = false"
        @thread="errorsOpen = false"
        @visitor="openVisitor"
      />
      <VisitorTimeline v-else @back="back" @thread="back" />
    </div>
  </div>
</template>
