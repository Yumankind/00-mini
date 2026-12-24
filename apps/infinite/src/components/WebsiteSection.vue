<script setup lang="ts">
/**
 * "YOUR WEBSITE" IN THE SIDEBAR — ONE ROW PER DOMAIN.
 *
 * ── WHAT THIS REPLACED, AND WHY ────────────────────────────────────────────────────────────────
 *
 * It used to be two numbers and a list of the conversations waiting for a person. That was right when an
 * agent was on one website; it stops being right at three, because the rows are then a queue with no
 * indication of WHERE any of it is happening, and "2 waiting" is the sum of three sites the owner thinks
 * about separately. A domain is the unit a person actually holds in their head — it is the thing they
 * deployed, the thing they are worried about, and the thing they would say out loud.
 *
 * Every conversation those rows used to carry is one press away: the domain opens its visitor list
 * (`SiteVisitors.vue`), which is the same set plus everybody who never typed, and the "Needs a person"
 * segment there is exactly the old list.
 *
 * ── THE NUMBERS, AND THE ZEROS THAT ARE NOT SAID ───────────────────────────────────────────────
 *
 * FOUR WHOLE SENTENCES, each with one placeholder, and a zero is said as NOTHING AT ALL. That is the
 * Languages rule twice over: a translator handed "{n} {thing}" cannot decline the noun, and a row that
 * reads "0 on the site now · 0 today · 2 waiting · 0 errors" makes the owner read three absences to find
 * the one fact. `sessionsToday` and `errorsToday` are zero for a site with no telemetry, which is
 * exactly when they must not be drawn: silence is honest there and "0 visits" is a claim.
 *
 * THE DOT IS ABOUT THIS SITE, not about the connection. The section's heading keeps the connection's own
 * dot; a row's dot pulses when somebody is on THAT site now.
 */
import { computed } from "vue";
import TablerIcon from "./TablerIcon.vue";
import { useT } from "../i18n/vue.js";
import { SIDEBAR_ROWS, ageOf } from "../lib/inbox.js";
import type { SiteListRow } from "../lib/sites.js";
import { online } from "../state/offline.js";
import { inboxLive } from "../state/registry.js";
import { siteList } from "../state/sites.js";

const props = withDefaults(defineProps<{ rail?: boolean }>(), { rail: false });

const emit = defineEmits<{
  /** Show this site's visitors — the whole left column changes (`Sidebar.vue`). */
  (e: "site", origin: string): void;
  /** Settings → Inbox, the archive of everything ever drained. */
  (e: "all"): void;
}>();

const { t, tn } = useT();

/** Capped at the same eight the conversation list was: more than that and the sidebar IS the inbox. */
const rows = computed<SiteListRow[]>(() => siteList.value.slice(0, SIDEBAR_ROWS));
const more = computed(() => siteList.value.length > rows.value.length);
const anyWaiting = computed(() => siteList.value.some((row) => row.waiting > 0));
const listening = computed(() => inboxLive.value && online.value);

/**
 * The row's second line. Built here rather than in `lib/sites.ts` because every piece of it is a key,
 * and `scripts/i18n-keys.mjs` can only see a key where it is written as a literal.
 */
function numbers(row: SiteListRow): string {
  const parts: string[] = [];
  if (row.activeNow) parts.push(tn(row.activeNow, "{n} person on the site now", "{n} people on the site now"));
  if (row.sessionsToday) parts.push(tn(row.sessionsToday, "{n} visit today", "{n} visits today"));
  if (row.waiting) parts.push(tn(row.waiting, "{n} waiting", "{n} waiting"));
  if (row.errorsToday) parts.push(tn(row.errorsToday, "{n} error today", "{n} errors today"));
  return parts.join(" · ");
}

/** "now", "4m", "3h", "2d" — `ageOf` returns the unit, the words are keyed here. */
function age(iso: string | null): string {
  if (!iso) return "";
  const { unit, value } = ageOf(iso, Date.now());
  if (unit === "now") return t("now");
  if (unit === "minutes") return t("{n}m", { n: value });
  if (unit === "hours") return t("{n}h", { n: value });
  return t("{n}d", { n: value });
}
</script>

<template>
  <div class="border-t border-[var(--color-line)] px-2 py-2" :class="props.rail ? 'flex flex-col items-center gap-1' : 'space-y-1'">
    <!-- On the rail there is no room for a sentence: the section becomes one button with the dot on
         it, and pressing it opens the archive where the same numbers are written out. -->
    <template v-if="props.rail">
      <button type="button" class="ia-btn ia-btn-ghost w-9 h-9 relative" :title="t('Your website')" @click="emit('all')">
        <TablerIcon name="world" :size="15" />
        <span
          v-if="anyWaiting"
          class="absolute top-1 end-1 w-1.5 h-1.5 rounded-full"
          :class="listening ? 'ia-pulse' : ''"
          :style="{ background: 'var(--color-phosphor)' }"
        />
      </button>
    </template>

    <template v-else>
      <div class="flex items-center gap-1.5 px-1.5">
        <span class="ia-label">{{ t("Your websites") }}</span>
        <span
          class="w-1.5 h-1.5 rounded-full shrink-0"
          :class="listening ? 'ia-pulse' : ''"
          :style="{ background: listening ? 'var(--color-phosphor)' : 'var(--color-ink-faint)' }"
          :title="listening ? t('Listening for new messages') : t('Not listening right now')"
        />
      </div>

      <p v-if="!rows.length" class="px-1.5 text-[11px] text-[var(--color-ink-dim)] leading-relaxed">
        {{ t("Nothing from your websites yet.") }}
      </p>

      <button
        v-for="row in rows"
        :key="row.host"
        type="button"
        class="w-full text-start rounded-lg px-2 py-1.5 transition-colors text-[var(--color-ink-dim)] hover:bg-[var(--color-panel-2)] hover:text-[var(--color-ink)]"
        @click="emit('site', row.origin)"
      >
        <div class="flex items-center gap-1.5">
          <span
            v-if="row.activeNow"
            class="w-1.5 h-1.5 rounded-full shrink-0 ia-pulse"
            :style="{ background: 'var(--color-phosphor)' }"
            :title="t('Somebody is on this site now')"
          />
          <span class="text-[12.5px] leading-snug truncate font-medium">{{ row.host }}</span>
          <span class="ms-auto shrink-0 text-[10px] text-[var(--color-ink-faint)]">{{ age(row.lastAt) }}</span>
        </div>
        <div v-if="numbers(row)" class="text-[10px] text-[var(--color-ink-faint)] leading-relaxed truncate">
          <span :class="row.waiting ? 'text-[var(--color-phosphor)]' : ''">{{ numbers(row) }}</span>
        </div>
      </button>

      <button
        v-if="rows.length || more"
        type="button"
        class="w-full text-start rounded-lg px-2 py-1 text-[11px] text-[var(--color-ink-faint)] hover:text-[var(--color-ink)] transition-colors"
        @click="emit('all')"
      >
        {{ t("All conversations") }}
      </button>
    </template>
  </div>
</template>
