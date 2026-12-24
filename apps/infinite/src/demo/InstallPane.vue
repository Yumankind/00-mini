<script setup lang="ts">
/**
 * "INSTALL ON YOUR WEBSITE" ON `/demo` — the same minted tag the landing hands out, and three steps.
 *
 * THE TAG IS THE REAL ONE AND THERE IS STILL ONLY ONE OF IT. `readySnippet` (`state/registry.ts`) is
 * this browser's own ref plus its link public key in `data-site`, minted offline the first time
 * anything asks (`registry/ref.ts`, `registry/link-key.ts`). The landing's `#install` band reads the
 * same computed, so the tag a person copies here and the tag they would copy there are the same
 * string — not two implementations that agree today.
 *
 * WHY THIS IS NOT `EmbedSection.vue` REUSED. That component is a LANDING BAND: an eyebrow, a 44 px
 * headline, two cards of prose and an IntersectionObserver that mints when it scrolls into view. In a
 * 420 px slide-over none of that fits, the observer never fires because the panel is not in the
 * landing's scroller, and — decisively — every word of it is English marketing copy, while everything
 * on `/demo` that is the PRODUCT speaking is keyed. What is shared is the thing that
 * must not be duplicated: the snippet itself.
 *
 * The mint is kicked off on mount rather than on view: a person who opened this panel is looking at
 * the tag, and the copy button is disabled with a line saying so until there is one.
 */
import { computed, onMounted, ref } from "vue";
import TablerIcon from "../components/TablerIcon.vue";
import ProvidersStrip from "../landing/ProvidersStrip.vue";
import { PROVIDERS } from "../landing/providers.js";
import { useT } from "../i18n/vue.js";
import { loadRegistry, readySnippet, registryReady } from "../state/registry.js";

const { t } = useT();

/**
 * `{platforms}` is filled from the data rather than written into the key, for the reason
 * `ProvidersStrip` gives: the day a platform's help page stops gating custom code, its row changes
 * and this sentence changes with it — in all thirty-two languages, without a translator touching one.
 */
const paidPlatforms = computed(() => PROVIDERS.filter((p) => p.paid).map((p) => p.name).join(", "));

const origin = typeof location === "undefined" ? "https://mini.0-0.chat" : location.origin;
// `<\/script>` so the string cannot close this block.
const snippet = computed(() => readySnippet.value || `<script async src="${origin}/e/ia_….js"><\/script>`);
const minted = computed(() => !!readySnippet.value);

const copied = ref(false);

onMounted(() => {
  if (!registryReady.value) void loadRegistry();
});

async function copy(): Promise<void> {
  // Never the placeholder: `ia_….js` is not a ref any loader will take, and a person who pasted it
  // would get silence on their own website with nothing to tell them why.
  if (!minted.value) return;
  try {
    await navigator.clipboard.writeText(snippet.value);
    copied.value = true;
    setTimeout(() => (copied.value = false), 1800);
  } catch {
    /* the block is selectable either way */
  }
}
</script>

<template>
  <div class="demo-install">
    <p class="demo-install-say">{{ t("One line. No account, nothing to host, and nothing to pay.") }}</p>

    <div class="demo-install-code">
      <code class="select-all">{{ snippet }}</code>
    </div>

    <button type="button" class="demo-install-copy" :disabled="!minted" @click="copy">
      <TablerIcon :name="copied ? 'check' : 'copy'" :size="16" />
      {{ copied ? t("Copied") : minted ? t("Copy the tag") : t("Minting your tag…") }}
    </button>

    <ol class="demo-install-steps">
      <li>
        <b>{{ t("Copy the line above.") }}</b>
        {{ t("The ref in it was minted in this browser and is yours; the private half never leaves it.") }}
      </li>
      <li>
        <b>{{ t("Paste it before </body> on your site.") }}</b>
        {{ t("Any page, any framework. It is one static file and one request.") }}
      </li>
      <li>
        <b>{{ t("Open your site and press the pill.") }}</b>
        {{ t("It reads your own pages and answers from them. Everything else is optional.") }}
      </li>
    </ol>

    <p class="demo-install-foot">
      {{ t("What you just changed on this demo lives in a settings file on your own site — the companion reads it when it starts.") }}
    </p>

    <ProvidersStrip
      class="demo-install-anywhere"
      :heading="t('Works with any website.')"
      :sentence="t('One script tag, pasted once. No plugin, no build step.')"
      :plan-note="t('Custom code needs a paid plan on {platforms} — each one says so on its own row.', { platforms: paidPlatforms })"
      :disclaimer="
        t(
          'WordPress, Wix, Squarespace, Shopify, Webflow, Framer, Ghost, HubSpot, Weebly, Joomla and Drupal are trademarks of their respective owners. 00 Mini is not affiliated with, sponsored by or endorsed by any of them.',
        )
      "
    />
  </div>
</template>

<style scoped>
/* A 420 px slide-over, and the strip arrives with a 44 px headline made for a full-bleed band. The
   component is not forked for it: the two sizes it cares about are declared here, where the panel
   that is too narrow for them lives. */
.demo-install-anywhere {
  display: block;
  margin-top: 26px;
  padding-top: 22px;
  border-top: 1px solid color-mix(in srgb, currentColor 12%, transparent);
}
.demo-install-anywhere :deep(.providers-title) {
  font-size: 17px;
  letter-spacing: -0.01em;
}
.demo-install-anywhere :deep(.providers-line) {
  margin-top: 8px;
  font-size: 13px;
}
.demo-install-anywhere :deep(.providers-row) {
  margin-top: 16px;
}
</style>
