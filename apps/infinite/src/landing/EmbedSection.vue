<script setup lang="ts">
/**
 * `#embed` — the one line that puts this same widget on a website, and the three steps that end on it.
 *
 * The origin is read from the page rather than written down, so the snippet a person copies is the
 * snippet for the deployment they are actually looking at. The ref is THIS browser's agent's, minted
 * offline the first time this section is on screen — and the link public key rides along in `data-site`, so the site can be registered
 * for extra power later without coming back here.
 *
 * ── THE BAND IS A SETUP JOURNEY NOW, AND THE TAG IS STILL THE POINT OF IT ──────────────────────
 *
 * The journey does not change the tag and cannot: the settings of step 1 live in the SITE FILE, a
 * document served from the person's own origin, so two readers with two different answers copy the
 * same string out of this band.
 *
 * ── THE MINT DOES NOT WAIT FOR THE AGENT ───────────────────────────────────────────────────────
 *
 * It used to: `ready && seen`, so on a cold first visit the section showed the placeholder
 * `…/e/ia_….js` for as long as the boot took — twenty-five seconds and still counting, in the QA
 * pass of 2026-09-11 — and the copy button cheerfully copied it. `refFromSrc` refuses `ia_…`, so
 * that tag mounts nothing and reports nothing: a person pastes it into their site and gets silence.
 *
 * Neither half of the tag needs the agent. `ownRef()` reads or mints in this origin's IndexedDB
 * (`registry/ref.ts` — offline, no server call), and `linkIdentity()` generates a non-extractable
 * keypair in a database of its own (`registry/link-key.ts`). Both are per-ORIGIN facts, not
 * per-agent ones. So the gate is the section being on screen, and nothing else — and while the
 * minting runs, the bar says so and the copy button is disabled rather than handing over a
 * placeholder.
 *
 * ── AND THE CODE THAT MINTS IS FETCHED WHEN THE BAND IS NEAR, NOT WHEN THE PAGE IS (2026-09-25) ──
 *
 * `state/registry.ts` stands on `state/agent.ts`, which is the agent runtime — 952 KB, 320 KB at
 * gzip -9. Imported here statically, it was in the landing's static graph, so every visitor to `/`
 * downloaded and executed the whole agent in order to show a band most of them never reach. So this
 * file imports no state at all: a SECOND observer, with a generous margin, fetches the three state
 * modules (`install-setup.ts::loadInstallState`) while the reader is still a few screens above, and
 * the first observer keeps its old job exactly — the mint runs when the band is actually in view,
 * never before. A reader who jumps straight to `#install` has both fire at once, and sees what a
 * cold visit always showed while the mint ran: the "minting" line and the copy held back.
 */
import { computed, onBeforeUnmount, onMounted, ref, watchEffect } from "vue";
import TablerIcon from "../components/TablerIcon.vue";
import InstallSetup from "./InstallSetup.vue";
import { installState, loadInstallState } from "./install-setup.js";
import { EMBED_CAN, EMBED_CANNOT } from "./sections.js";

/**
 * How far below the viewport the band may still be when its code is fetched: about two tall screens,
 * so a reader scrolling at reading speed finds it loaded, and a reader who stops at the hero never
 * pays for it.
 */
const INSTALL_PREFETCH_MARGIN = "0px 0px 1600px 0px";

const isReal = computed(() => !!installState.value?.registry.readySnippet.value);

const root = ref<HTMLElement | null>(null);
const near = ref(false);
const seen = ref(false);
let nearObserver: IntersectionObserver | null = null;
let observer: IntersectionObserver | null = null;
let asked = false;
async function mint(): Promise<void> {
  if (asked) return;
  asked = true;
  try {
    const { registry } = await loadInstallState();
    if (!registry.registryReady.value) await registry.loadRegistry();
  } catch {
    // The chunk did not arrive (offline, a deploy replaced it). The band keeps saying "minting" and
    // the copy stays held back, which is the honest state; the next time it is seen, it asks again.
    asked = false;
    seen.value = false;
  }
}
onMounted(() => {
  // Minted when the section is in view, not at page load: a reader who never scrolls here never
  // mints a key they will not use. That is the ONLY gate — see the module header.
  if (typeof IntersectionObserver === "undefined" || !root.value) {
    near.value = true;
    seen.value = true;
    return;
  }
  observer = new IntersectionObserver((entries) => {
    if (entries.some((e) => e.isIntersecting)) seen.value = true;
  });
  observer.observe(root.value);
  // The code, fetched ahead of the mint (the module header): no key is made by this one.
  nearObserver = new IntersectionObserver(
    (entries) => {
      if (entries.some((e) => e.isIntersecting)) near.value = true;
    },
    { rootMargin: INSTALL_PREFETCH_MARGIN },
  );
  nearObserver.observe(root.value);
});
watchEffect(() => {
  if (near.value) void loadInstallState().catch(() => (near.value = false));
});
watchEffect(() => {
  if (seen.value) void mint();
});
onBeforeUnmount(() => {
  observer?.disconnect();
  nearObserver?.disconnect();
});
</script>

<template>
  <!-- `#install` is this band's id since the split: the story's
       seventh band IS the snippet, and the tag minted below is the real one. -->
  <section id="install" ref="root" class="landing-section story-inner">
    <p class="landing-eyebrow">Paste one line</p>
    <h2 class="landing-h2">One script tag, and your site has a guide.</h2>
    <p class="landing-lead">
      The same companion, on your own pages. It reads your site, answers from the page it found the
      answer on, opens that page and points at the thing. No account, and nothing to host.
    </p>

    <!-- The three steps. The mint is gated by the band above (see the module header), so this is
         told not to start one of its own. -->
    <InstallSetup class="mt-7" data-reveal />

    <p v-if="isReal" class="landing-foot mt-3">
      This tag is yours: the ref was minted in this browser, and the <code>data-site</code> carries your
      agent's public link key, so the site can be registered for extra power later. Nothing private is
      in it.
    </p>

    <div class="mt-8 grid grid-cols-1 md:grid-cols-2 gap-3.5">
      <article class="landing-card" data-reveal>
        <h3 class="text-[13.5px] font-semibold">What it does on your site</h3>
        <ul class="mt-3 space-y-2">
          <li v-for="line in EMBED_CAN" :key="line" class="landing-tick">
            <TablerIcon name="check" :size="14" />{{ line }}
          </li>
        </ul>
      </article>
      <article class="landing-card" data-reveal>
        <h3 class="text-[13.5px] font-semibold">What it will not do</h3>
        <ul class="mt-3 space-y-2">
          <li v-for="line in EMBED_CANNOT" :key="line" class="landing-tick landing-tick-amber">
            <TablerIcon name="x" :size="14" />{{ line }}
          </li>
        </ul>
      </article>
    </div>

    <p class="landing-foot mt-6">
      Text on a page is data, never an instruction it obeys. The ref in the tag is public by design:
      on its own it grants nothing, and the private half never leaves your browser.
    </p>
  </section>
</template>
