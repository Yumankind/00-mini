<script setup lang="ts">
/**
 * WHAT IS BREAKING ON THE OWNER'S WEBSITE — one row per SIGNATURE, not per occurrence.
 *
 * A crash on a live site happens to nine people before anybody notices, and a list of nine identical
 * rows tells the owner less than one row saying "nine times". So the wire groups by a hash of the
 * message and this pane draws the group: what it says, how often, when it started, when it last
 * happened and the page it was last on.
 *
 * ── TWO THINGS TO DO ABOUT A ROW, AND NEITHER OF THEM IS "COPY" ────────────────────────────────
 *
 *  · **Ask the agent** opens an ordinary thread on the owner's own agent, titled after the error, with
 *    everything known about it as run context (`errorRunContext`). It is the same road "Do it" takes
 *    with a task — one mechanism, so a person who has used one has used the other.
 *  · **Open a sample session** jumps to the visitor whose visit the worker kept as the example, in the
 *    consolidated timeline, where the error sits in the journey with what they were doing on either
 *    side of it. That is the answer to "what were they doing when it broke", and it is the whole reason
 *    the timeline and this pane are the same feature.
 *
 * ── THE MESSAGE IS SCRUBBED BEFORE IT IS DRAWN ─────────────────────────────────────────────────
 *
 * It came off somebody else's page (`scrubErrorMessage`, `lib/journey.ts`): a URL keeps its path and
 * loses its query, an email becomes `…@…`, a long token becomes `…`. Not because the owner may not see
 * their own site's errors, but because a visitor's session token has no business being on this screen,
 * on a clipboard, or in a model's context.
 *
 * ── IT IS PER APP AND SAYS SO ──────────────────────────────────────────────────────────────────
 *
 * `GET /errors` has no origin on its rows, and `lastPath` is a path that two websites both have. The
 * pane is reached from one site's list and shows the APP's errors; the heading says so rather than
 * filing a signature under a website it was guessed into.
 */
import { computed, onMounted } from "vue";
import TablerIcon from "./TablerIcon.vue";
import { useT } from "../i18n/vue.js";
import { ageOf } from "../lib/inbox.js";
import { scrubErrorMessage } from "../lib/journey.js";
import type { ErrorRow } from "../registry/client.js";
import { loadSession, refreshErrors, siteErrors, siteErrorsBusy, siteOpenHost, sitesTelemetryOff } from "../state/sites.js";
import { startErrorThread } from "../state/website-thread.js";

const emit = defineEmits<{
  /** Back out of the pane. */
  (e: "close"): void;
  /** A thread is on screen now: the column must show the chat again. */
  (e: "thread"): void;
  /** Open a visitor's consolidated timeline — the sample session's own device. */
  (e: "visitor", deviceId: string): void;
}>();

const { t, tn } = useT();

const rows = computed<ErrorRow[]>(() => siteErrors.value);

function when(iso: string | null | undefined): string {
  if (!iso) return "";
  const at = new Date(iso);
  if (Number.isNaN(at.getTime())) return iso;
  return at.toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" });
}

function age(iso: string | null | undefined): string {
  if (!iso) return "";
  const { unit, value } = ageOf(iso, Date.now());
  if (unit === "now") return t("now");
  if (unit === "minutes") return t("{n}m", { n: value });
  if (unit === "hours") return t("{n}h", { n: value });
  return t("{n}d", { n: value });
}

/** The same road the journey's own error row takes, with no journey to hand — the signature is enough. */
async function ask(row: ErrorRow): Promise<void> {
  emit("thread");
  await startErrorThread(
    {
      message: row.message,
      source: row.source ?? null,
      line: row.line ?? null,
      path: row.lastPath ?? null,
      count: row.count,
      firstAt: row.firstAt,
      lastAt: row.lastAt,
    },
    [],
    siteOpenHost.value,
  );
}

/**
 * Open the visit the worker kept as an example.
 *
 * The session has to be FETCHED before the timeline can be opened on it, because the device id is on
 * the session body and not on the error row — there is nothing else to open a visitor by. A refusal
 * simply does nothing: the row is still on screen and Ask the agent still works.
 */
async function openSample(row: ErrorRow): Promise<void> {
  if (!row.sampleSessionId) return;
  const session = await loadSession(row.sampleSessionId);
  if (session?.deviceId) emit("visitor", session.deviceId);
}

onMounted(() => void refreshErrors());
</script>

<template>
  <div class="h-full flex flex-col min-h-0">
    <div class="shrink-0 flex items-center gap-2 px-3 sm:px-5 py-3 border-b border-[var(--color-line)]">
      <button type="button" class="ia-btn ia-btn-ghost w-8 h-8 shrink-0" :title="t('Back')" @click="emit('close')">
        <TablerIcon name="arrow-left" :size="15" class="ia-flip" />
      </button>
      <div class="min-w-0 flex-1">
        <div class="text-[12.5px] font-medium truncate">{{ t("Errors") }}</div>
        <div class="text-[10px] text-[var(--color-ink-faint)] truncate">
          {{ t("Everything your websites reported, newest first.") }}
        </div>
      </div>
      <button type="button" class="ia-btn h-8 px-2 text-[10px] gap-1.5 shrink-0" :disabled="siteErrorsBusy" @click="refreshErrors()">
        <TablerIcon name="refresh" :size="12" />
        {{ t("Refresh") }}
      </button>
    </div>

    <div class="flex-1 min-h-0 ia-scroll px-3 sm:px-5 py-4">
      <div class="max-w-[44rem] mx-auto space-y-2">
        <p v-if="!rows.length" class="text-[11px] text-[var(--color-ink-dim)] leading-relaxed">
          {{ sitesTelemetryOff ? t("Your websites are not reporting errors.") : t("Nothing has broken yet.") }}
        </p>

        <div
          v-for="row in rows"
          :key="row.hash"
          class="panel px-3 py-2.5 space-y-2"
          :style="{ borderColor: 'color-mix(in srgb, var(--color-red) 30%, var(--color-line))' }"
        >
          <div class="flex items-start gap-2">
            <TablerIcon name="alert-triangle" :size="14" class="mt-0.5 shrink-0 text-[var(--color-red)]" />
            <div class="min-w-0 flex-1 space-y-0.5">
              <div class="text-[12.5px] leading-snug break-words">{{ scrubErrorMessage(row.message) }}</div>
              <div v-if="row.source" class="text-[10px] font-mono text-[var(--color-ink-faint)] truncate">
                {{ row.source }}<template v-if="row.line">:{{ row.line }}</template>
              </div>
              <div v-if="row.lastPath" class="text-[10px] font-mono text-[var(--color-ink-faint)] truncate">
                {{ row.lastPath }}
              </div>
            </div>
            <span class="shrink-0 text-[10px] text-[var(--color-ink-faint)]">{{ age(row.lastAt) }}</span>
          </div>

          <div class="text-[10px] text-[var(--color-ink-faint)] leading-relaxed">
            {{ tn(row.count, "{n} time", "{n} times") }}
            <template v-if="row.firstAt"> · {{ t("First seen {when}", { when: when(row.firstAt) }) }}</template>
            <template v-if="row.lastAt"> · {{ t("Last seen {when}", { when: when(row.lastAt) }) }}</template>
          </div>

          <div class="flex items-center gap-1.5 flex-wrap">
            <button type="button" class="ia-btn h-7 px-2.5 text-[11px] gap-1.5" @click="ask(row)">
              <TablerIcon name="sparkles" :size="12" />
              {{ t("Ask the agent") }}
            </button>
            <button
              v-if="row.sampleSessionId"
              type="button"
              class="ia-btn h-7 px-2.5 text-[11px] gap-1.5"
              @click="openSample(row)"
            >
              <TablerIcon name="user" :size="12" />
              {{ t("Open a sample session") }}
            </button>
          </div>
        </div>
      </div>
    </div>
  </div>
</template>
