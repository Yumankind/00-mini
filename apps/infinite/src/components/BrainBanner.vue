<script setup lang="ts">
/**
 * A: the brain answering next is free (local or sponsored), so a stronger one is offered, and the
 * button lands on the place where one is chosen: Settings, on the Connections tab.
 * B: the brain answering next runs on a workspace's credits and that workspace is not paying, so
 * the ask moves up a level, to the console's plans page.
 *
 * WHY ONE COMPONENT AND NOT TWO. They are the same line, in the same slot, and only one of them can
 * ever be on screen (`lib/brain-banner.ts` says A always wins). Two components would be two places
 * to keep a dismissal rule in step, and the day they disagreed a person would be shown both.
 *
 * WHERE IT SITS, AND WHY IT CANNOT COLLIDE WITH THE OTHER TWO. It is a bar in the app's own column,
 * under the header and under `InstallNag.vue`, which is the same shape of thing: in the flow, so the
 * screen below it moves down rather than being covered. `UpdateBanner.vue` is the one that floats,
 * fixed to the bottom of whatever is showing, so it passes over nothing here and keeps its place.
 * The three therefore STACK, and the update line stays the one that is always reachable.
 *
 * IT IS MOUNTED FROM `App.vue` AND NOWHERE ELSE. The landing boots no agent, so it has no brain to
 * have a tier; the demo is a fictional business being shown to a reader, and a sales line about
 * their workspace inside it would be a sales line about a workspace they do not have.
 */
import { useT } from "../i18n/vue.js";
import TablerIcon from "./TablerIcon.vue";
import { brainBanner, dismissBanner, plansUrl } from "../state/brain-banner.js";
import { openActivateBrain } from "../state/activate-brain.js";

/**
 * Upgrade is a LINK OUT and never a fetch: the console is another origin and this app has no session
 * there. `plansUrl` cannot be null while the workspace half is drawn (the rule refuses that banner
 * without one), and the `v-else-if` on it is what makes that true of the template as well.
 *
 * ── A IS A MODAL NOW, NOT A JUMP TO SETTINGS ───────────────────────────────
 *
 * "Choose a brain" used to emit `connections` and App.vue showed the Settings pane, which answered
 * the sentence above it with five cards, one of which asks for a base URL, a model id and a token
 * nobody holding a free brain has. It opens `ActivateBrainModal.vue` instead: one road, in order,
 * ending with the Overblast brain answering. The pane is still where a brain is CHANGED; this is
 * where one is turned on for the first time.
 */
const { t } = useT();

/** "Not now" is about the banner that is on screen, so the kind is read rather than passed in. */
function dismiss(): void {
  const kind = brainBanner.value;
  if (kind) dismissBanner(kind);
}
</script>

<template>
  <div
    v-if="brainBanner"
    class="flex items-center gap-2.5 px-3 sm:px-4 py-2.5 border-b border-[var(--color-line)]"
    :style="{ background: 'color-mix(in srgb, var(--color-phosphor) 8%, transparent)' }"
    role="status"
  >
    <TablerIcon
      :name="brainBanner === 'brain' ? 'sparkles' : 'cloud'"
      :size="15"
      class="shrink-0 text-[var(--color-phosphor)]"
    />
    <div class="min-w-0 flex-1 text-[12px] leading-relaxed">
      <template v-if="brainBanner === 'brain'">
        {{ t("A stronger brain unlocks tools, memory and longer work. Choose one.") }}
      </template>
      <template v-else>
        {{ t("Unlock AI communications in your organization: upgrade your workspace.") }}
      </template>
    </div>
    <div class="flex items-center gap-1.5 shrink-0">
      <button
        v-if="brainBanner === 'brain'"
        type="button"
        class="ia-btn ia-btn-primary h-7 px-2.5 text-[11px]"
        @click="openActivateBrain()"
      >
        {{ t("Choose a brain") }}
      </button>
      <a
        v-else-if="plansUrl"
        :href="plansUrl"
        target="_blank"
        rel="noopener noreferrer"
        class="ia-btn ia-btn-primary h-7 px-2.5 text-[11px] inline-flex items-center gap-1.5"
      >
        {{ t("Upgrade") }}
        <TablerIcon name="external-link" :size="12" />
      </a>
      <button
        type="button"
        class="ia-btn ia-btn-ghost w-7 h-7"
        :title="t('Not now')"
        @click="dismiss()"
      >
        <TablerIcon name="x" :size="13" />
      </button>
    </div>
  </div>
</template>
