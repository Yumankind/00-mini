<script setup lang="ts">
/**
 * A MODE WITH A URL, exactly as the workspace inbox is: `/stats`, opened from the sidebar, kept in
 * step with the address in both directions so the browser's Back button means what it looks like it
 * means. It is not a Settings tab for `TasksPane`'s reason, which `App.vue` writes out in full:
 * Settings is where a thing is CONFIGURED, and this is a thing somebody READS.
 *
 * ── THREE PAGES, AND THE GATE DECIDES WHICH (state/site-stats.ts) ──────────────────────────────
 *
 * ── THE TILES ARE THE CHART'S PICKER ───────────────────────────────────────────────────────────
 *
 * Seven counters and one chart. Rather than seven charts or a legend, pressing a tile draws THAT
 * counter, which is the smallest control that answers "and how did feedback go?" without adding a
 * second thing to read. A counter nobody counted is not drawn at all: zero and "this road does not
 * carry that number" look identical in a tile, and the second one is a lie about somebody's website.
 *
 * ── AND THE BARS ARE `<rect>`s, NOT A LIBRARY ──────────────────────────────────────────────────
 *
 * Ninety numbers is not a reason to ship a charting dependency into a PWA that promises to run with
 * nothing. The geometry is `lib/site-stats.ts::barChart`, where a test can see it.
 */
import { computed, onMounted, ref } from "vue";
import TablerIcon from "./TablerIcon.vue";
import VisitEventRow from "./VisitEventRow.vue";
import { useT } from "../i18n/vue.js";
import { ageOf } from "../lib/inbox.js";
import {
  STATS_PERIODS,
  barChart,
  liveVisitors,
  statsTotals,
  type FeedbackRow,
  type StatsMetric,
  type VisitRow,
} from "../lib/site-stats.js";
import { setDestination } from "../state/destination.js";
import { openCommsConversation } from "../state/comms-inbox.js";
import {
  closeVisit,
  loadSiteStats,
  openVisit,
  openVisitDetail,
  openVisitId,
  openVisitLoading,
  siteFeedback,
  siteStats,
  siteVisits,
  setStatsDays,
  statsDays,
  statsError,
  statsLoading,
  statsSource,
  openSiteStats,
} from "../state/site-stats.js";
import { activateWorkspaceId, activateWorkspaceName } from "../state/activate-brain.js";

const emit = defineEmits<{
  /** The install journey, which lives in Settings → Your website. */
  (e: "website"): void;
}>();

const { t, tn } = useT();

const metric = ref<StatsMetric>("visits");

/** The period chips. One sentence each, and the middle one is a key this app already ships. */
const periods = computed(() =>
  STATS_PERIODS.map((days) => ({
    days,
    label: days === 7 ? t("7 days") : days === 30 ? t("30 days") : t("90 days"),
  })),
);

const totals = computed(() => statsTotals(siteStats.value));

/**
 * WHICH TILES ARE DRAWN. Visits and visitors always, because they are the question; the other five
 * only where the period actually holds one, which is the "no counter nobody counted" rule above.
 */
const tiles = computed<{ id: StatsMetric; label: string; value: number }[]>(() => {
  const all: { id: StatsMetric; label: string; value: number }[] = [
    { id: "visits", label: t("Visits"), value: totals.value.visits },
    { id: "visitors", label: t("Visitors"), value: totals.value.visitors },
    { id: "pageViews", label: t("Pages"), value: totals.value.pageViews },
    { id: "chats", label: t("Chats"), value: totals.value.chats },
    { id: "feedback", label: t("Feedback"), value: totals.value.feedback },
    { id: "errors", label: t("Errors"), value: totals.value.errors },
    { id: "leads", label: t("Leads"), value: totals.value.leads },
    { id: "tasks", label: t("Tasks"), value: totals.value.tasks },
  ];
  return all.filter((tile) => tile.id === "visits" || tile.id === "visitors" || tile.value > 0);
});

const chart = computed(() => barChart(siteStats.value?.perDay ?? [], metric.value));
const live = computed(() => liveVisitors(siteStats.value));

/** Whose numbers these are. Drawn only where something is known, exactly as the inbox's chip is. */
const workspaceChip = computed(() => {
  if (statsSource.value !== "workspace") return null;
  const id = activateWorkspaceId.value;
  const name = activateWorkspaceName.value;
  if (!name && !id) return null;
  return { label: name ?? id ?? "", id: id ?? "" };
});

function age(iso: string): string {
  if (!iso) return "";
  const { unit, value } = ageOf(iso, Date.now());
  if (unit === "now") return t("now");
  if (unit === "minutes") return t("{n}m", { n: value });
  if (unit === "hours") return t("{n}h", { n: value });
  return t("{n}d", { n: value });
}

/** A day's own label under a bar, short: the chart is read as a shape and the title carries the date. */
function dayTitle(date: string, value: number): string {
  return `${date} · ${value}`;
}

function rowTitle(visit: VisitRow): string {
  return visit.entryPath || t("Every page");
}

/** New, handled or answered. Three states, said in the two words this app already has for them. */
function feedbackState(row: FeedbackRow): string {
  if (row.repliedAt) return t("Replied");
  if (row.handledAt) return t("Handled");
  return t("Needs a person");
}

/** The thread a piece of feedback belongs to, in the workspace inbox where it can be answered. */
function openConversation(id: string): void {
  setDestination("comms");
  void openCommsConversation(id);
}

onMounted(() => {
  void openSiteStats();
});
</script>

<template>
  <div class="h-full flex flex-col min-h-0">
    <div class="flex-1 min-h-0 ia-scroll">
      <div class="max-w-2xl mx-auto px-3 sm:px-5 py-5 space-y-4">
        <!-- ── NOTHING TO COUNT YET ───────────────────────────────────────────────────────────── -->
        <template v-if="statsSource === 'none'">
          <div class="panel px-4 py-4 space-y-3">
            <div class="flex items-center gap-2">
              <TablerIcon name="chart-bar" :size="18" />
              <h1 class="text-[14px] font-semibold tracking-tight">{{ t("See what visitors do") }}</h1>
            </div>
            <p class="text-[12px] text-[var(--color-ink-dim)] leading-relaxed">
              {{
                t(
                  "Put the tag on your website and what happens there is counted here: visits, pages, chats, feedback and errors.",
                )
              }}
            </p>
            <button
              type="button"
              class="ia-btn ia-btn-primary w-full h-8 text-[11px] inline-flex items-center justify-center gap-1.5"
              @click="emit('website')"
            >
              <TablerIcon name="world" :size="12" />
              {{ t("Add to my website") }}
            </button>
          </div>
        </template>

        <template v-else>
          <div class="flex items-center gap-2">
            <TablerIcon name="chart-bar" :size="18" />
            <h1 class="text-[14px] font-semibold tracking-tight">{{ t("Stats") }}</h1>
            <span
              v-if="workspaceChip"
              class="min-w-0 truncate text-[10px] px-1.5 py-0.5 rounded-md border border-[var(--color-line)] text-[var(--color-ink-dim)]"
              :title="workspaceChip.id"
            >
              {{ workspaceChip.label }}
            </span>
            <button
              type="button"
              class="ia-btn ia-btn-ghost w-7 h-7 ms-auto shrink-0"
              :title="t('Read it again now')"
              :disabled="statsLoading"
              @click="loadSiteStats()"
            >
              <TablerIcon name="refresh" :size="14" />
            </button>
          </div>

          <div class="flex items-center gap-1 flex-wrap">
            <button
              v-for="period in periods"
              :key="period.days"
              type="button"
              class="ia-btn ia-btn-ghost h-7 px-2.5 text-[11px]"
              :class="statsDays === period.days ? 'ia-btn-on' : ''"
              @click="setStatsDays(period.days)"
            >
              {{ period.label }}
            </button>
            <!-- WHO IS ON THE SITE RIGHT NOW, beside the period rather than in it: it is the one
                 number on this page that is not about a period at all. -->
            <span v-if="live" class="ms-auto flex items-center gap-1.5 text-[11px] text-[var(--color-ink-dim)]">
              <span class="w-1.5 h-1.5 rounded-full ia-pulse" :style="{ background: 'var(--color-phosphor)' }" />
              {{ tn(live, "{n} visitor", "{n} visitors") }} · {{ t("On the site now") }}
            </span>
          </div>

          <p v-if="statsLoading" class="text-[11px] text-[var(--color-ink-faint)]">{{ t("Loading…") }}</p>
          <p v-if="statsError" class="text-[11px] text-[var(--color-red)] break-words">{{ statsError }}</p>

          <!-- ── THE COUNTERS, WHICH ARE ALSO THE CHART'S PICKER ─────────────────────────────── -->
          <div class="grid grid-cols-3 sm:grid-cols-4 gap-1.5">
            <button
              v-for="tile in tiles"
              :key="tile.id"
              type="button"
              class="panel px-2.5 py-2 text-start"
              :class="metric === tile.id ? 'ring-1 ring-[var(--color-phosphor)]' : ''"
              @click="metric = tile.id"
            >
              <span class="block text-[15px] font-pixel leading-none">{{ tile.value }}</span>
              <span class="block mt-1 text-[10px] text-[var(--color-ink-faint)] truncate">{{ tile.label }}</span>
            </button>
          </div>

          <!-- ── THE SERIES ─────────────────────────────────────────────────────────────────────
               `preserveAspectRatio="none"` because the bars are a shape over time and not a picture:
               the width is the period and the height is the tallest day, whatever box it lands in. -->
          <div v-if="chart.bars.length" class="panel px-3 py-3">
            <svg
              :viewBox="`0 0 ${chart.width} ${chart.height}`"
              preserveAspectRatio="none"
              class="w-full h-16"
              role="img"
              :aria-label="t('Stats')"
            >
              <rect
                v-for="bar in chart.bars"
                :key="bar.day.date"
                :x="bar.x"
                :y="bar.y"
                :width="bar.w"
                :height="bar.h"
                fill="var(--color-phosphor)"
                opacity="0.75"
              >
                <title>{{ dayTitle(bar.day.date, bar.value) }}</title>
              </rect>
            </svg>
            <div class="flex items-center justify-between mt-1.5 text-[10px] text-[var(--color-ink-faint)] font-mono">
              <span>{{ chart.bars[0]?.day.date }}</span>
              <span>{{ chart.bars[chart.bars.length - 1]?.day.date }}</span>
            </div>
          </div>

          <!-- ── TOP PAGES, AND WHERE VISITS START ──────────────────────────────────────────────
               Two lists and not one table: they answer two questions, and a table with two count
               columns would need a header row to say which is which. -->
          <div v-if="siteStats?.topPages.length" class="panel px-3 py-2.5 space-y-1.5">
            <p class="ia-label">{{ t("Top pages") }}</p>
            <div
              v-for="page in siteStats.topPages"
              :key="page.path"
              class="flex items-center gap-2 text-[11px]"
            >
              <span class="font-mono truncate min-w-0 flex-1">{{ page.path }}</span>
              <span class="shrink-0 text-[var(--color-ink-faint)]">{{ page.count }}</span>
            </div>
          </div>

          <div v-if="siteStats?.entryPaths.length" class="panel px-3 py-2.5 space-y-1.5">
            <p class="ia-label">{{ t("Where visits start") }}</p>
            <div
              v-for="entry in siteStats.entryPaths"
              :key="entry.path"
              class="flex items-center gap-2 text-[11px]"
            >
              <span class="font-mono truncate min-w-0 flex-1">{{ entry.path }}</span>
              <span class="shrink-0 text-[var(--color-ink-faint)]">{{ entry.count }}</span>
            </div>
          </div>

          <!-- ── RECENT VISITS, each one opening its own timeline in place ──────────────────────
               A DRAWER rather than another screen: the person is comparing visits, and a full screen
               per visit would mean walking back to the list to read the next one. -->
          <div class="space-y-1.5">
            <p class="ia-label">{{ t("Recent visits") }}</p>
            <p v-if="!siteVisits.length && !statsLoading" class="text-[12px] text-[var(--color-ink-dim)]">
              {{ t("Nobody has been here yet.") }}
            </p>
            <template v-for="visit in siteVisits" :key="visit.sid">
              <button type="button" class="panel w-full px-3 py-2 text-start space-y-1" @click="openVisit(visit.sid)">
                <div class="flex items-center gap-1.5 text-[11px]">
                  <span class="font-mono truncate min-w-0 flex-1">{{ rowTitle(visit) }}</span>
                  <span class="shrink-0 text-[10px] text-[var(--color-ink-faint)]">{{ age(visit.startedAt) }}</span>
                </div>
                <div class="flex items-center gap-2 text-[10px] text-[var(--color-ink-faint)]">
                  <span>{{ visit.pages }} · {{ t("Pages") }}</span>
                  <TablerIcon v-if="visit.chats" name="message-2" :size="11" :title="t('Talked to the agent')" />
                  <span v-if="visit.errors" class="text-[var(--color-red)] font-pixel">{{ visit.errors }}</span>
                </div>
              </button>

              <div v-if="openVisitId === visit.sid" class="panel px-3 py-2.5 space-y-1.5">
                <div class="flex items-center gap-2">
                  <!-- The visit names itself: the page it started on, which is the row that was
                       pressed. A second heading over an open drawer is furniture. -->
                  <p class="ia-label flex-1 truncate font-mono">{{ rowTitle(visit) }}</p>
                  <button type="button" class="ia-btn ia-btn-ghost w-6 h-6" :title="t('Back')" @click="closeVisit()">
                    <TablerIcon name="x" :size="12" />
                  </button>
                </div>
                <p v-if="openVisitLoading" class="text-[11px] text-[var(--color-ink-faint)]">{{ t("Loading…") }}</p>
                <p
                  v-else-if="!openVisitDetail?.events.length"
                  class="text-[11px] text-[var(--color-ink-dim)]"
                >
                  {{ t("Nothing to show for this visitor yet.") }}
                </p>
                <VisitEventRow
                  v-for="(event, index) in openVisitDetail?.events ?? []"
                  :key="`${index}:${event.at}`"
                  :event="event"
                />
              </div>
            </template>
          </div>

          <!-- ── WEBSITE FEEDBACK ───────────────────────────────────────────────────────────────
               HERE rather than as a chip in the inbox, and the choice is worth writing down: the
               feedback door is a WORKSPACE door about websites, exactly like the five above it, and
               a piece of feedback is not a conversation — it is one sentence about one page, often
               with no thread behind it at all. Where there IS a thread, the row opens it. -->
          <div v-if="statsSource === 'workspace'" class="space-y-1.5">
            <p class="ia-label">{{ t("Website feedback") }}</p>
            <p v-if="!siteFeedback.length" class="text-[12px] text-[var(--color-ink-dim)]">
              {{ t("Nothing has been sent about a page yet.") }}
            </p>
            <div v-for="row in siteFeedback" :key="row.mid" class="panel px-3 py-2.5 space-y-1">
              <div class="flex items-center gap-1.5 text-[10px] text-[var(--color-ink-faint)] flex-wrap">
                <span class="font-mono truncate">{{ row.page || "/" }}</span>
                <span>·</span>
                <span>{{ feedbackState(row) }}</span>
                <span class="ms-auto">{{ age(row.createdAt) }}</span>
              </div>
              <p class="text-[12px] leading-relaxed whitespace-pre-wrap break-words">{{ row.text }}</p>
              <p v-if="row.element" class="text-[10px] font-mono text-[var(--color-ink-dim)] truncate">
                {{ row.element.label || row.element.role || row.element.selector }}
              </p>
              <button
                v-if="row.conversationId"
                type="button"
                class="ia-btn h-6 px-2 text-[10px] gap-1.5"
                @click="openConversation(row.conversationId)"
              >
                <TablerIcon name="message-2" :size="11" />
                {{ t("Open the conversation") }}
              </button>
            </div>
          </div>
        </template>
      </div>
    </div>
  </div>
</template>
