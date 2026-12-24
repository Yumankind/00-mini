<script setup lang="ts">
/**
 * The screens keep their own components and their own state; this pane only puts a tab row
 * above them and a way back beside it. "Back to chat" is the FIRST control, on every tab, on every
 * width — a settings screen a person cannot leave in one press is a trap, and the phone has no
 * sidebar to fall back on.
 */
import { computed } from "vue";
import TablerIcon from "./TablerIcon.vue";
import LooksPane from "./LooksPane.vue";
import BackupPanel from "./BackupPanel.vue";
import ConnectionsPane from "./ConnectionsPane.vue";
import InboxPane from "./InboxPane.vue";
import MovePanel from "./MovePanel.vue";
import NetworkPanel from "./NetworkPanel.vue";
import VaultPanel from "./VaultPanel.vue";
import WebsitePanel from "./WebsitePanel.vue";
import { useT } from "../i18n/vue.js";

export type SettingsTab = "appearance" | "connections" | "inbox" | "network" | "vault" | "move" | "website";

const { t } = useT();

const props = defineProps<{ tab: SettingsTab }>();
const emit = defineEmits<{
  (e: "update:tab", tab: SettingsTab): void;
  (e: "close"): void;
  /** A row in the Inbox opens in the thread column, which only App.vue can do. */
  (e: "conversation", deviceId: string): void;
}>();

const TABS = computed<{ id: SettingsTab; label: string; icon: string }[]>(() => [
  { id: "appearance", label: t("Looks"), icon: "mood-smile" },
  { id: "connections", label: t("Connections"), icon: "plug-connected" },
  { id: "inbox", label: t("Inbox"), icon: "inbox" },
  // Beside the Vault rather than inside Connections: both tabs answer "what may this agent reach
  // without asking me", one for keys and one for hosts, and the approval dialog's "always" button
  // sends the person here to take a host back.
  // The glyph is a shield and not a globe: "Your website" already owns `world` in this row, and what
  // this tab holds is a standing permission rather than a place.
  { id: "network", label: t("Network"), icon: "shield-check" },
  { id: "vault", label: t("Vault"), icon: "lock" },
  { id: "move", label: t("Move & backup"), icon: "device-laptop" },
  { id: "website", label: t("Your website"), icon: "world" },
]);

function go(tab: SettingsTab): void {
  if (tab !== props.tab) emit("update:tab", tab);
}
</script>

<template>
  <div class="h-full flex flex-col min-h-0">
    <div
      class="shrink-0 flex items-center gap-2 px-3 sm:px-4 py-2 border-b border-[var(--color-line)] overflow-x-auto ia-scroll"
      :style="{ background: 'var(--color-card)' }"
    >
      <button type="button" class="ia-btn ia-btn-ghost h-8 px-2 gap-1.5 text-[12.5px] shrink-0" :title="t('Back to the chat')" @click="emit('close')">
        <TablerIcon name="arrow-left" :size="15" />
        <span>{{ t("Back to chat") }}</span>
      </button>
      <span class="w-px h-5 bg-[var(--color-line)] shrink-0 mx-1" aria-hidden="true" />
      <nav class="flex items-center gap-1" :aria-label="t('Settings sections')">
        <button
          v-for="t in TABS"
          :key="t.id"
          type="button"
          class="ia-btn ia-btn-ghost h-8 px-2.5 gap-1.5 text-[12.5px] shrink-0"
          :class="tab === t.id ? 'ia-btn-on' : ''"
          :aria-current="tab === t.id ? 'page' : undefined"
          @click="go(t.id)"
        >
          <TablerIcon :name="t.icon" :size="14" />
          <span>{{ t.label }}</span>
        </button>
      </nav>
    </div>

    <div class="flex-1 min-h-0">
      <LooksPane v-if="tab === 'appearance'" />
      <ConnectionsPane v-else-if="tab === 'connections'" @move="go('move')" @website="go('website')" />
      <!-- The purse fields the retention line points at live in the website pane's owner panel. -->
      <InboxPane v-else-if="tab === 'inbox'" @purse="go('website')" @open="emit('conversation', $event)" />
      <NetworkPanel v-else-if="tab === 'network'" />
      <MovePanel v-else-if="tab === 'move'" @close="go('connections')" />
      <WebsitePanel v-else-if="tab === 'website'" @close="go('connections')" />
      <div v-else class="h-full ia-scroll">
        <div class="max-w-lg mx-auto px-4 py-6 space-y-6">
          <VaultPanel />
          <BackupPanel />
        </div>
      </div>
    </div>
  </div>
</template>
