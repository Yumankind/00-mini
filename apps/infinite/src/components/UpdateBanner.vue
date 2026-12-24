<script setup lang="ts">
/**
 * `public/sw.js` no longer takes the origin behind the person's back. When a previous worker is
 * already active the new one waits, and this line is the only thing that ends the wait: Reload posts
 * `skip-waiting`, the worker takes over, the page comes back on the new bundle
 * (`lib/sw-update.ts` owns every one of those steps).
 *
 * WHY "Not now" DOES NOT DECIDE ANYTHING. It hides the line for this page life and nothing else: the
 * build is still waiting, and the browser gives it the origin the moment every tab of it is closed,
 * which is the standard behaviour and the reason the banner does not need to be remembered. A
 * dismissal stored in localStorage would be a promise to keep quiet about a version that arrives
 * anyway.
 *
 * WHERE IT SITS. Fixed to the bottom, mounted from `Root.vue` so it is the same line on the landing
 * and inside the app. It cannot collide with `InstallNag.vue`, which is not fixed at all: that one is
 * a bar in the app's own column, under the header, and only inside `/app`. This one floats over the
 * bottom of whichever screen is showing, clear of the home indicator through `safe-area-inset-bottom`.
 */
import { MINI_NAME } from "../mini/brand.js";
import { useT } from "../i18n/vue.js";
import TablerIcon from "./TablerIcon.vue";
import { dismissUpdate, reloadForUpdate, updateDismissed, updateReady } from "../state/update.js";

const { t } = useT();
</script>

<template>
  <div v-if="updateReady && !updateDismissed" class="ia-update-banner" role="status">
    <TablerIcon name="refresh" :size="15" class="shrink-0 text-[var(--color-phosphor)]" />
    <span class="ia-update-line">{{ t("A new version of {product} is ready.", { product: MINI_NAME }) }}</span>
    <button type="button" class="ia-btn ia-btn-primary h-7 px-2.5 text-[11px]" @click="reloadForUpdate()">
      {{ t("Reload") }}
    </button>
    <button type="button" class="ia-btn ia-btn-ghost w-7 h-7" :title="t('Not now')" @click="dismissUpdate()">
      <TablerIcon name="x" :size="13" />
    </button>
  </div>
</template>

<style scoped>
.ia-update-banner {
  position: fixed;
  left: 50%;
  transform: translateX(-50%);
  bottom: calc(12px + env(safe-area-inset-bottom, 0px));
  z-index: 60;
  display: flex;
  align-items: center;
  gap: 10px;
  max-width: min(520px, calc(100vw - 24px));
  padding: 8px 10px 8px 12px;
  border: 1px solid var(--color-line);
  border-radius: var(--radius-card);
  background: var(--color-panel);
  box-shadow: var(--shadow-float);
  font-size: 12.5px;
  color: var(--color-ink);
}

.ia-update-line {
  min-width: 0;
  flex: 1;
  line-height: 1.35;
}

/* The arrival is a small rise, and only for people who did not ask for less movement. Under
   `reduce` the line is simply there, which is what a status message should be anyway. */
@media (prefers-reduced-motion: no-preference) {
  .ia-update-banner {
    animation: ia-update-rise 180ms ease-out;
  }
}

@keyframes ia-update-rise {
  from {
    opacity: 0;
    transform: translateX(-50%) translateY(8px);
  }
  to {
    opacity: 1;
    transform: translateX(-50%) translateY(0);
  }
}
</style>
