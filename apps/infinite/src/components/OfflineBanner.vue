<script setup lang="ts">
import { offlineCapabilities } from "../lib/offline.js";
import TablerIcon from "./TablerIcon.vue";
import { netHeadline, online } from "../state/offline.js";
</script>

<template>
  <div
    v-if="!online"
    class="flex items-start gap-2 px-3 sm:px-4 py-2 text-[11px] border-b border-[var(--color-line)]"
    :style="{ background: 'color-mix(in srgb, var(--color-amber) 10%, transparent)' }"
  >
    <TablerIcon name="wifi-off" :size="14" class="mt-0.5 shrink-0 text-[var(--color-amber)]" />
    <div class="min-w-0">
      <div class="text-[var(--color-amber)] font-medium">{{ netHeadline }}</div>
      <div class="text-[var(--color-ink-dim)] leading-relaxed">{{ offlineCapabilities() }}</div>
    </div>
  </div>
</template>
