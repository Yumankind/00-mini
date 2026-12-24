<script setup lang="ts">
/**
 * THE MACS THIS BROWSER HAS BEEN ADMITTED TO, and the agents on each — one row per agent.
 *
 * Extracted from `MacConnectCard.vue` on 2026-09-18 so the picker's Mac tile can offer the choice
 * that already exists rather than sending somebody to Settings to make it. The press is `chooseMac`
 * either way (`mac/state.ts`), which is the one write: this browser points at an engine fingerprint
 * and an agent id, and the brain handle is rebuilt from that on the next `refreshBrains`.
 *
 * Nothing is enrolled from here. Enrolment, the glance code and the relay key stay on the Mac card,
 * because they are about admitting this browser at all and that is a thing somebody does once, at a
 * Mac, with both screens in front of them.
 */
import { chooseMac, macChosen, macEngines } from "../mac/state.js";
</script>

<template>
  <ul v-if="macEngines.length" class="space-y-1">
    <li v-for="row in macEngines" :key="row.engineFp">
      <button
        v-for="a in row.agents"
        :key="a.agentId"
        type="button"
        class="ia-btn w-full h-8 text-[11px] flex items-center justify-between"
        :class="macChosen.engineFp === row.engineFp && macChosen.agentId === a.agentId ? 'ring-1' : ''"
        @click="chooseMac(row.engineFp, a.agentId)"
      >
        <span class="truncate">{{ a.displayName || a.agentId }}</span>
        <span class="text-[10px] text-[var(--color-ink-dim)] truncate">{{ row.label || row.engineFp }}</span>
      </button>
    </li>
  </ul>
</template>
