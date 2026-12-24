<script setup lang="ts">
/**
 * THE LEFT SIDEBAR — who is answering, what has been said, and every door out of the thread.
 *
 * 260 px on a desk, 56 px as an icon rail when a person wants the width back, and the phone's drawer
 * is this same component over the thread instead of beside it. The choice is remembered
 * (`state/layout.ts`), because a person who narrowed it once meant it.
 *
 */
import { computed } from "vue";
import AgentFace from "./AgentFace.vue";
import { useT } from "../i18n/vue.js";
import SessionsList from "./SessionsList.vue";
import SiteVisitors from "./SiteVisitors.vue";
import TablerIcon from "./TablerIcon.vue";
import WebsiteSection from "./WebsiteSection.vue";
import { profile } from "../state/agent.js";
import { closeSite, openSite, siteOpen } from "../state/sites.js";
import { companionPaired } from "../state/companion.js";
import { busy, startNewSession } from "../state/conversation.js";
import { canInstall, nextTheme, promptInstall, applyTheme, themeChoice } from "../state/install.js";
import { sidebarRail, toggleSidebarRail } from "../state/layout.js";
import { inboxUnreadCount, isClaimed, registryConversations } from "../state/registry.js";
import { openTaskCounts } from "../state/tasks.js";
import { lockNow, vaultState } from "../state/vault.js";

const props = withDefaults(defineProps<{ pane: string; drawer?: boolean }>(), { drawer: false });

const emit = defineEmits<{
  (e: "go", pane: "chat" | "settings" | "inbox" | "tasks" | "errors" | "comms" | "stats"): void;
  (e: "picked"): void;
  (e: "palette"): void;
  /** A visitor's conversation, opened in the thread column (App.vue's `showConversation`). */
  (e: "conversation", deviceId: string): void;
}>();

/** A drawer is never a rail: it has the whole screen's width and no reason to hide its own words. */
const { t, tn } = useT();

const rail = computed(() => sidebarRail.value && !props.drawer);

/**
 * Two doors now. Settings is the one from 2026-09-11 — Connections, the vault,
 * move & backup and the website all live behind it as tabs. The INBOX is the connected workspace's
 * own channels, and it is deliberately NOT a tab behind Settings for the reason Tasks is not one: it
 * is a list somebody works through beside the agent, and Settings is where a thing is configured.
 *
 * `comms` is its id here and "Inbox" is its word, because `inbox` already names the Settings tab
 * holding this agent's own website visitors. See the note over `Pane` in `App.vue`.
 */
const DESTINATIONS = computed(
  () =>
    [
      { id: "comms", label: t("Inbox"), icon: "inbox" },
      // STATS IS BESIDE THE INBOX AND NOT UNDER THE WEBSITE SECTION. The section
      // above is a list of CONVERSATIONS, one site at a time; this is the numbers for all of them,
      // and it is read for the same reason the inbox is: to find out what happened while nobody was
      // looking. It has an address of its own, `/stats`, exactly as the inbox does.
      { id: "stats", label: t("Stats"), icon: "chart-bar" },
      { id: "settings", label: t("Settings"), icon: "settings" },
    ] as const,
);

const themeIcon = computed(() =>
  themeChoice.value === "light" ? "sun" : themeChoice.value === "dark" ? "moon" : "device-desktop",
);

function fresh(): void {
  startNewSession();
  emit("go", "chat");
  emit("picked");
}

/**
 * WHEN THE WEBSITE SECTION IS THERE AT ALL: a claimed app, or one that has ever been handed something.
 *
 * An agent that has never been put on a website has no websites, and a section saying "0 talking now"
 * to somebody who has not pasted the snippet yet is furniture. The second half of the rule is what
 * makes it survive the worker going dark: the conversations read back out of the agent's own
 * `escalations/` folder are still conversations, and they are still worth showing.
 */
const showWebsite = computed(() => isClaimed.value || registryConversations.value.length > 0);

/**
 * "2 for you · 1 for the agent" — and only the halves that are not zero.
 *
 * TWO WHOLE SENTENCES rather than one with the words substituted in, which is the trap the Languages
 * section names: a translator handed "{n} for {who}" cannot decline "who". Zero is said as nothing at
 * all rather than as "0 for you", because a sidebar row that reports an absence is furniture — the row
 * itself is the door, and the numbers are only there when there is something to count.
 */
const taskCounters = computed(() => {
  const { mine, agent } = openTaskCounts.value;
  return [
    mine ? tn(mine, "{n} for you", "{n} for you") : "",
    agent ? tn(agent, "{n} for the agent", "{n} for the agent") : "",
  ]
    .filter(Boolean)
    .join(" · ");
});
</script>

<template>
  <div
    class="h-full flex flex-col min-h-0 border-e border-[var(--color-line)]"
    :style="{ background: 'var(--color-panel)' }"
  >
    <SiteVisitors
      v-if="siteOpen && !rail"
      @back="closeSite()"
      @visitor="emit('conversation', $event); emit('picked')"
      @errors="emit('go', 'errors'); emit('picked')"
    />

    <template v-else>
    <!-- Who this is. The face thinks while a run is in flight, which is the only animation here. -->
    <div class="flex items-center gap-2.5 px-3 h-14 shrink-0" :class="rail ? 'justify-center px-0' : ''">
      <AgentFace :size="26" :thinking="busy" self-animate />
      <div v-if="!rail" class="min-w-0 flex-1">
        <div class="ia-name text-[13px] font-semibold tracking-tight leading-tight">00 Mini</div>
        <div class="ia-name text-[11px] text-[var(--color-ink-faint)] truncate">
          {{ profile?.displayName ?? t("Your agent") }}
        </div>
      </div>
      <button
        v-if="!drawer"
        type="button"
        class="ia-btn ia-btn-ghost w-7 h-7 shrink-0"
        :class="rail ? 'hidden' : ''"
        :title="t('Collapse the sidebar')"
        @click="toggleSidebarRail()"
      >
        <TablerIcon name="layout-sidebar-left-collapse" :size="15" class="ia-flip" />
      </button>
    </div>

    <div class="px-2.5 pb-2.5 shrink-0" :class="rail ? 'px-2' : ''">
      <button
        type="button"
        class="ia-btn w-full h-9 text-[13px] gap-2 text-[var(--color-ink)]"
        :title="rail ? t('New thread') : undefined"
        @click="fresh()"
      >
        <TablerIcon name="message-plus" :size="15" />
        <span v-if="!rail">{{ t("New thread") }}</span>
      </button>
    </div>

    <!-- The threads. On the rail they are hidden entirely: a list of one-word titles cut to 40 px is
         noise, and the palette (⌘K) is the way back to a thread from here. -->
    <div v-if="!rail" class="flex-1 min-h-0">
      <SessionsList @picked="emit('picked')" />
    </div>
    <div v-else class="flex-1 min-h-0 flex flex-col items-center pt-1">
      <button type="button" class="ia-btn ia-btn-ghost w-9 h-9" :title="t('Find a thread (⌘K)')" @click="emit('palette')">
        <TablerIcon name="search" :size="16" />
      </button>
    </div>

    <WebsiteSection
      v-if="showWebsite"
      class="shrink-0"
      :rail="rail"
      @site="openSite($event)"
      @all="emit('go', 'inbox'); emit('picked')"
    />

    <!-- Everywhere else. -->
    <div class="shrink-0 border-t border-[var(--color-line)] p-2 space-y-0.5">
      <!-- TASKS, AT THE TOP OF THIS BLOCK (2026-09-12).
           Merged in here rather than made a fourth section of its own: DESIGN.md's sidebar is threads,
           then the website, then one block of everything else, and a task IS workspace — it is a file in
           `workspace/tasks/`, next to the files, the Git history and the terminal. The two numbers are
           the whole row: what the person owes, and what the agent owes. On the rail there is no room for
           a sentence, so it is the icon and a dot, exactly as the website section does it. -->
      <button
        type="button"
        class="ia-btn ia-btn-ghost w-full h-9 gap-2 text-[12.5px] relative"
        :class="[pane === 'tasks' ? 'ia-btn-on' : '', rail ? 'justify-center' : 'justify-start px-2']"
        :title="t('Tasks')"
        @click="emit('go', 'tasks'); emit('picked')"
      >
        <TablerIcon name="checklist" :size="15" />
        <template v-if="!rail">
          <span>{{ t("Tasks") }}</span>
          <span v-if="taskCounters" class="ms-auto text-[10px] text-[var(--color-ink-faint)] truncate">
            {{ taskCounters }}
          </span>
        </template>
        <span
          v-else-if="openTaskCounts.mine + openTaskCounts.agent"
          class="absolute top-1 end-1 w-1.5 h-1.5 rounded-full"
          :style="{ background: 'var(--color-phosphor)' }"
        />
      </button>

      <button
        v-for="item in DESTINATIONS"
        :key="item.id"
        type="button"
        class="ia-btn ia-btn-ghost w-full h-9 gap-2 text-[12.5px]"
        :class="[pane === item.id ? 'ia-btn-on' : '', rail ? 'justify-center' : 'justify-start px-2']"
        :title="item.label"
        @click="emit('go', item.id); emit('picked')"
      >
        <TablerIcon :name="item.icon" :size="15" />
        <span v-if="!rail">{{ item.label }}</span>
        <span
          v-if="item.id === 'settings' && companionPaired"
          class="w-1.5 h-1.5 rounded-full bg-[var(--color-phosphor)] shrink-0"
          :class="rail ? '' : 'ms-auto'"
          :title="t('00 on this computer is connected (Settings → Connections)')"
        />
        <span
          v-if="item.id === 'settings' && inboxUnreadCount"
          class="shrink-0 text-[var(--color-void)] text-[9px] font-pixel leading-none flex items-center justify-center"
          :class="rail ? 'w-1.5 h-1.5 rounded-full' : 'ms-auto min-w-[1.05rem] h-[1.05rem] px-1 rounded-full'"
          :style="{ background: 'var(--color-phosphor)' }"
          :title="tn(inboxUnreadCount, '{n} conversation you have not opened (Settings → Inbox)', '{n} conversations you have not opened (Settings → Inbox)')"
        >
          <template v-if="!rail">{{ inboxUnreadCount }}</template>
        </span>
      </button>

      <div class="flex items-center gap-1 pt-1" :class="rail ? 'flex-col' : ''">
        <button
          type="button"
          class="ia-btn ia-btn-ghost w-9 h-9"
          :title="t('Theme: {theme}', { theme: themeChoice })"
          @click="applyTheme(nextTheme(themeChoice))"
        >
          <TablerIcon :name="themeIcon" :size="15" />
        </button>
        <button
          v-if="vaultState.unlocked"
          type="button"
          class="ia-btn ia-btn-ghost w-9 h-9 text-[var(--color-phosphor)]"
          :title="t('Lock the vault now')"
          @click="lockNow()"
        >
          <TablerIcon name="lock-open" :size="15" />
        </button>
        <button
          v-if="canInstall"
          type="button"
          class="ia-btn ia-btn-ghost h-9 px-2 text-[11px] gap-1.5"
          :title="t('Install 00 Mini')"
          @click="promptInstall()"
        >
          <TablerIcon name="download" :size="15" />
          <span v-if="!rail">{{ t("Install") }}</span>
        </button>
        <button
          v-if="rail && !drawer"
          type="button"
          class="ia-btn ia-btn-ghost w-9 h-9"
          :title="t('Expand the sidebar')"
          @click="toggleSidebarRail()"
        >
          <TablerIcon name="layout-sidebar-left-expand" :size="15" class="ia-flip" />
        </button>
      </div>
    </div>
    </template>
  </div>
</template>
