<script setup lang="ts">
/**
 * ONE WEBSITE'S VISITORS — the whole left column, for as long as a site is open.
 *
 * ── "WITH OR WITHOUT CONVERSATION" IS THE POINT ────────────────────────────────────────────────
 *
 * ── THE SEGMENT IS FOUR QUESTIONS, NOT FOUR FILTERS ────────────────────────────────────────────
 *
 * All · Talked · Needs a person · Errors. Each one is a thing an owner is actually trying to find, and
 * each is one of the three markers on a row — so the segment never shows something the row does not
 * explain. Changing it throws the cursor away and asks again (`state/sites.ts` says why), keeping the
 * rows already on screen.
 *
 * ── THE RETENTION SENTENCE IS SAID ONCE, HERE ──────────────────────────────────────────────────
 *
 * It used to be in the timeline's header, on every conversation. It is a fact about the SITE's data and
 * not about one person, so it belongs at the top of the site's own list, where it is read once instead
 * of nine times.
 */
import { computed, onMounted } from "vue";
import TablerIcon from "./TablerIcon.vue";
import VisitorFace from "./VisitorFace.vue";
import { useT } from "../i18n/vue.js";
import { ageOf, retentionSentence } from "../lib/inbox.js";
import { visitorActive, type VisitorFilter, type VisitorRow } from "../lib/sites.js";
import { online } from "../state/offline.js";
import { registryRetentionHours } from "../state/registry.js";
import {
  refreshSites,
  setVisitorFilter,
  siteOpenHost,
  siteVisitors,
  siteVisitorsFiltered,
  sitesListening,
  sitesTelemetryOff,
  visitorCounts,
  visitorFilter,
} from "../state/sites.js";
import { websiteDevice } from "../state/website-thread.js";

const emit = defineEmits<{
  /** Back to the list of websites. */
  (e: "back"): void;
  /** Open this visitor's timeline in the thread column. */
  (e: "visitor", deviceId: string): void;
  /** The app's error signatures, in the thread column. */
  (e: "errors"): void;
}>();

const { t, tn } = useT();

const rows = computed<VisitorRow[]>(() => siteVisitorsFiltered.value);
const listening = computed(() => sitesListening.value && online.value);
const retentionLine = computed(() => retentionSentence(registryRetentionHours.value, t));

/**
 * The four chips. A function rather than a constant for the reason the Languages section names: a
 * `const` holding `t("All")` is built at module load, which is before any language file can have landed.
 */
const segments = computed<{ id: VisitorFilter; label: string; n: number }[]>(() => [
  { id: "all", label: t("All"), n: visitorCounts.value.all },
  { id: "talked", label: t("Talked"), n: visitorCounts.value.talked },
  { id: "person", label: t("Needs a person"), n: visitorCounts.value.person },
  { id: "errors", label: t("Errors"), n: visitorCounts.value.errors },
]);

function age(iso: string): string {
  if (!iso) return "";
  const { unit, value } = ageOf(iso, Date.now());
  if (unit === "now") return t("now");
  if (unit === "minutes") return t("{n}m", { n: value });
  if (unit === "hours") return t("{n}h", { n: value });
  return t("{n}d", { n: value });
}

/** The handle, unless the visitor gave a real name — theirs wins over the one we dealt them. */
function title(row: VisitorRow): string {
  return row.contactName ?? row.identity.label;
}

// The sites are re-read when this opens: a list whose heading names a site whose counters came from a
// page load an hour ago is a heading that lies about "now".
onMounted(() => void refreshSites());
</script>

<template>
  <div class="h-full flex flex-col min-h-0">
    <!-- ← Back, and the domain as the heading. -->
    <div class="shrink-0 flex items-center gap-1.5 px-2 h-12 border-b border-[var(--color-line)]">
      <button type="button" class="ia-btn ia-btn-ghost w-8 h-8 shrink-0" :title="t('Back')" @click="emit('back')">
        <TablerIcon name="arrow-left" :size="15" class="ia-flip" />
      </button>
      <div class="min-w-0 flex-1">
        <div class="text-[12.5px] font-medium truncate">{{ siteOpenHost }}</div>
        <div class="text-[10px] text-[var(--color-ink-faint)]">
          {{ tn(visitorCounts.all, "{n} visitor", "{n} visitors") }}
        </div>
      </div>
      <span
        class="w-1.5 h-1.5 rounded-full shrink-0 me-1"
        :class="listening ? 'ia-pulse' : ''"
        :style="{ background: listening ? 'var(--color-phosphor)' : 'var(--color-ink-faint)' }"
        :title="listening ? t('Listening for new messages') : t('Not listening right now')"
      />
    </div>

    <!-- Said once for the whole site, small, at the top. -->
    <p class="shrink-0 px-3 pt-2 text-[10px] text-[var(--color-ink-faint)] leading-relaxed">{{ retentionLine }}</p>

    <div class="shrink-0 px-2 pt-2 flex items-center gap-1 flex-wrap">
      <button
        v-for="segment in segments"
        :key="segment.id"
        type="button"
        class="h-6 px-2 rounded-full text-[10.5px] transition-colors border"
        :class="
          visitorFilter === segment.id
            ? 'border-transparent bg-[var(--color-panel-2)] text-[var(--color-ink)]'
            : 'border-[var(--color-line)] text-[var(--color-ink-dim)] hover:text-[var(--color-ink)]'
        "
        @click="setVisitorFilter(segment.id)"
      >
        {{ segment.label }}<template v-if="segment.n"> · {{ segment.n }}</template>
      </button>
    </div>

    <div class="flex-1 min-h-0 ia-scroll px-2 py-2 space-y-0.5">
      <!-- Two different absences, said differently: a site nobody has visited, and a segment that keeps
           nothing of a site that has visitors. A single "nothing here" would make the second one read as
           the first, and the person would go looking for a bug in the website rather than press All. -->
      <p v-if="!siteVisitors.length" class="px-1.5 py-2 text-[11px] text-[var(--color-ink-dim)] leading-relaxed">
        {{ sitesTelemetryOff ? t("This site is not reporting visits.") : t("Nobody has been here yet.") }}
      </p>
      <p v-else-if="!rows.length" class="px-1.5 py-2 text-[11px] text-[var(--color-ink-dim)] leading-relaxed">
        {{ t("No visitor matches that.") }}
      </p>

      <button
        v-for="row in rows"
        :key="row.deviceId"
        type="button"
        class="w-full text-start rounded-lg px-2 py-1.5 transition-colors flex items-start gap-2"
        :class="
          websiteDevice === row.deviceId
            ? 'bg-[var(--color-panel-2)] text-[var(--color-ink)]'
            : 'text-[var(--color-ink-dim)] hover:bg-[var(--color-panel-2)] hover:text-[var(--color-ink)]'
        "
        @click="emit('visitor', row.deviceId)"
      >
        <span class="shrink-0 mt-0.5 relative">
          <VisitorFace :device-id="row.deviceId" :size="20" />
          <span
            v-if="visitorActive(row)"
            class="absolute -bottom-0.5 -end-0.5 w-1.5 h-1.5 rounded-full ia-pulse"
            :style="{ background: 'var(--color-phosphor)', outline: '1.5px solid var(--color-panel)' }"
            :title="t('On the site now')"
          />
        </span>
        <span class="min-w-0 flex-1">
          <span class="flex items-center gap-1.5">
            <span class="text-[12.5px] leading-snug truncate">{{ title(row) }}</span>
            <span class="ms-auto shrink-0 text-[10px] text-[var(--color-ink-faint)]">{{ age(row.lastAt) }}</span>
          </span>
          <span class="flex items-center gap-1.5 text-[10px] text-[var(--color-ink-faint)]">
            <span v-if="row.lastPath" class="font-mono truncate">{{ row.lastPath }}</span>
            <span class="ms-auto shrink-0 flex items-center gap-1">
              <TablerIcon v-if="row.hasChat" name="message-2" :size="11" :title="t('Talked to the agent')" />
              <span
                v-if="row.needsPerson"
                class="w-1.5 h-1.5 rounded-full"
                :style="{ background: 'var(--color-amber)' }"
                :title="t('Needs a person')"
              />
              <span v-if="row.errors" class="text-[var(--color-red)] font-pixel">{{ row.errors }}</span>
            </span>
          </span>
        </span>
      </button>
    </div>

    <!-- The app's error signatures. A small entry at the foot rather than a fifth segment: the segment
         filters VISITORS, and an error signature is not a visitor — it is the same crash seen by nine of
         them, which is a different list with a different question. -->
    <button
      type="button"
      class="shrink-0 border-t border-[var(--color-line)] w-full text-start px-3 py-2 text-[11px] flex items-center gap-2 text-[var(--color-ink-dim)] hover:text-[var(--color-ink)] transition-colors"
      @click="emit('errors')"
    >
      <TablerIcon name="alert-triangle" :size="13" />
      {{ t("Errors") }}
    </button>
  </div>
</template>
