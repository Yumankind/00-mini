<script setup lang="ts">
/**
 * CLOUD SESSIONS, AS A PERSON SEES THEM.
 *
 * The runs this browser handed to the workspace's cloud: which are still out, which came home and
 * what merged, which ended without a result and why. Starting one is the agent's
 * (`cloud_session_start`, asked about every time); this card reads and can stop.
 *
 * THE `leaseLive` RULE: "running" is said only while the worker's lease is pending or running. A run
 * that is `done` but not yet merged says so, and the reason it has not merged when there is one (a
 * locked vault). The last line is the honest one: push for a finished run is not live, so a result
 * lands while this tab is open, and nowhere else.
 *
 * Drawn only when the build carries cloud sessions and a workspace is connected (`cloudSessionsGate`).
 */
import TablerIcon from "./TablerIcon.vue";
import { useT } from "../i18n/vue.js";
import { leaseLive } from "../lib/cloud-lease-api.js";
import { abortCloudRun, cloudRuns, cloudRunsError, cloudSessionsGate } from "../state/cloud-sessions.js";

const { t } = useT();

function statusLine(status: string): string {
  if (status === "pending") return t("Waiting to start");
  if (status === "running") return t("Running in the cloud");
  if (status === "done") return t("Finished, coming home");
  if (status === "landed") return t("Back home");
  if (status === "aborted") return t("Stopped");
  return t("Ended without a result");
}
</script>

<template>
  <div v-if="cloudSessionsGate === 'ready'" class="space-y-1.5">
    <div class="ia-label font-pixel">{{ t("Cloud sessions") }}</div>
    <p v-if="!cloudRuns.length" class="text-[11px] text-[var(--color-ink-dim)] leading-relaxed">
      {{ t("Ask your agent to hand long work to the cloud: it runs on your workspace's hours and merges back here.") }}
    </p>
    <ul v-else class="flex flex-col gap-1.5">
      <li
        v-for="run in cloudRuns"
        :key="run.leaseId"
        class="rounded-lg px-2.5 py-2 text-[11px] space-y-0.5"
        :style="{ background: 'var(--color-panel-2)' }"
      >
        <div class="flex items-center gap-1.5 min-w-0">
          <TablerIcon :name="leaseLive(run.status) ? 'cloud-upload' : 'cloud'" :size="12" class="shrink-0" />
          <span class="min-w-0 truncate flex-1">{{ run.prompt }}</span>
          <button
            v-if="leaseLive(run.status)"
            type="button"
            class="ia-btn h-6 px-2 text-[10px] shrink-0"
            @click="abortCloudRun(run.leaseId)"
          >
            {{ t("Stop") }}
          </button>
        </div>
        <div class="text-[var(--color-ink-dim)]">{{ statusLine(run.status) }}</div>
        <div v-if="run.detail" class="text-[var(--color-ink-faint)] break-words">{{ run.detail }}</div>
      </li>
    </ul>
    <p v-if="cloudRunsError" class="text-[11px] text-[var(--color-red)] break-words">{{ cloudRunsError }}</p>
    <p class="text-[10px] text-[var(--color-ink-faint)] leading-relaxed">
      {{ t("Results come back while this tab is open.") }}
    </p>
  </div>
</template>
