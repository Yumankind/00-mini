<script setup lang="ts">
/**
 * THE THREAD — the conversation, and the composer under it.
 *
 * The column is capped at 44rem and centred whatever the pane is wide, because a line of prose that
 * runs the width of a 27-inch display is a line nobody finishes. A person's message is a soft bubble
 * on the right; the agent's is rendered markdown at full width with no bubble at all, which is what
 * makes a long answer with code in it readable — a bubble around a code block is a box in a box.
 *
 * THE SCROLL FOLLOWS THE ANSWER, UNTIL IT DOES NOT. Sticking to the bottom is right while a person
 * is watching an answer arrive and wrong the moment they scroll up to re-read something: the pin is
 * dropped as soon as they leave the bottom and picked up again when they come back, and a button
 * appears meanwhile rather than yanking the view.
 */
import { computed, nextTick, onMounted, ref, watch } from "vue";
import ActivityCard from "./ActivityCard.vue";
import AnswersCard from "./AnswersCard.vue";
import AskForm from "./AskForm.vue";
import Composer from "./Composer.vue";
import FileCard from "./FileCard.vue";
import FileTile from "./FileTile.vue";
import FileViewer from "./FileViewer.vue";
import MarkdownBlock from "./MarkdownBlock.vue";
import SponsorLine from "./SponsorLine.vue";
import AgentFace from "./AgentFace.vue";
import TablerIcon from "./TablerIcon.vue";
import { useT } from "../i18n/vue.js";
import { fileViews, foldActivity } from "../lib/activity.js";
import { answersMessage, answersOf, askViews, type AskAnswer } from "../lib/ask-form.js";
import { answeredByLine } from "../lib/model-chip.js";
import { busy, rows, send } from "../state/conversation.js";
import { brainNames, openChip, primeBrains } from "../state/model-choice.js";
import { sponsoredRotate, startSponsoredTopUp } from "../state/sponsored.js";

withDefaults(defineProps<{ compact?: boolean }>(), { compact: false });

const { t, tn } = useT();

/**
 * Four openings that are true of this agent: a workspace, a terminal, a preview and a memory.
 *
 * TRANSLATED, AND THEY ARE ALSO WHAT GETS SENT. A chip fills the composer with its own words, so a
 * Portuguese reader sends a Portuguese sentence — which is what they would have typed, and what the
 * agent is already being told to answer in (src/i18n/i18n.ts, `answerLanguageLine`).
 */
const SUGGESTIONS = computed(() => [
  t("Make a small web page and show me the preview"),
  t("What is in your workspace right now?"),
  t("Run `ls -l` and tell me what you see"),
  t("Write down what I should know about you"),
]);

const scroller = ref<HTMLElement | null>(null);
const composer = ref<InstanceType<typeof Composer> | null>(null);
const pinned = ref(true);

const view = computed(() => foldActivity(rows.value));
const empty = computed(() => rows.value.length === 0);

/**
 * THE AGENT'S FORMS, AND WHERE EACH STANDS (2026-09-24). An answer that carries a ```00-ask block
 * (or an untagged fence with the whole ask shape) is drawn as its prose plus `AskForm`; the state —
 * open, answered, passed by — is read off the next thing the person said (`lib/ask-form.ts`).
 */
const asks = computed(() => askViews(rows.value));

/** The form's answers go as an ordinary message: the block the agent reads, the card the person sees. */
function submitAnswers(answers: AskAnswer[]): void {
  void send(answersMessage(answers));
}

/**
 * THE ONE LINE THAT MAY TURN: the newest answer that has a sponsor under it.
 *
 * It is the last SPONSORED answer and not simply the last row, because a turn of tool work after an
 * answer would otherwise stop the wheel that is already going round under it. Empty when no answer
 * in view was paid for by anybody, which is every thread on a brain that is not the sponsored one.
 */
const lastSponsored = computed(() => {
  for (let i = view.value.length - 1; i >= 0; i -= 1) {
    const row = view.value[i]!;
    if (row.kind === "agent" && row.sponsor) return row.id;
  }
  return "";
});

function onScroll(): void {
  const el = scroller.value;
  if (!el) return;
  pinned.value = el.scrollHeight - el.scrollTop - el.clientHeight < 80;
}

function toBottom(): void {
  const el = scroller.value;
  if (!el) return;
  el.scrollTop = el.scrollHeight;
  pinned.value = true;
}

function suggest(text: string): void {
  composer.value?.fill(text);
}

// The chip names the brain that answers next, so it needs readiness before the first message —
// asked once here, at the speed of four cache lookups, and never on a timer from this pane.
onMounted(() => void primeBrains());

watch(
  // The LENGTH of the last row's text as well as the row count: an answer streaming into one bubble
  // grows the page without adding a row, and a thread that only followed row counts would sit still
  // while the answer ran off the bottom.
  () => [rows.value.length, rows.value[rows.value.length - 1]?.kind === "agent" ? rows.value[rows.value.length - 1] : null],
  async () => {
    if (!pinned.value) return;
    await nextTick();
    const el = scroller.value;
    if (el) el.scrollTop = el.scrollHeight;
  },
  { deep: true },
);

/**
 * PUT THE CURSOR IN THE COMPOSER — the one thing another screen may ask this pane to do.
 *
 * The tour's last slide says **Start**, and a tour that closed onto an idle page ended badly: the
 * reader has just been told what the agent can do and the next thing they want is the field. The
 * chain is deliberate and shallow — `App.vue` holds the ref to this pane, this pane holds the ref to
 * the composer, and the composer already exposes `focus` (it is how drafting returns the cursor).
 * Nothing here reaches across a store, and no module grows a "focus wanted" flag.
 */
defineExpose({ focus: () => composer.value?.focus() });
</script>

<template>
  <div class="h-full flex flex-col min-h-0 relative">
    <div ref="scroller" class="flex-1 ia-scroll px-4 sm:px-6 py-6" @scroll.passive="onScroll">
      <!-- Nothing said yet: the face, the question, and four ways to start. -->
      <div v-if="empty" class="h-full flex flex-col items-center justify-center text-center gap-5 px-2">
        <AgentFace :size="56" self-animate glow paper="var(--color-void)" />
        <div>
          <h1 class="text-[22px] font-semibold tracking-tight">{{ t("What are we building?") }}</h1>
          <p class="mt-1.5 text-[13px] text-[var(--color-ink-dim)] max-w-sm mx-auto leading-relaxed">
            {{ t("00 Mini has a workspace, a terminal, Git and a memory — all of it inside this browser.") }}
          </p>
        </div>
        <div class="flex flex-wrap justify-center gap-2 max-w-xl">
          <button
            v-for="text in SUGGESTIONS"
            :key="text"
            type="button"
            class="ia-btn h-8 px-3 text-[12px] rounded-full text-[var(--color-ink-dim)]"
            @click="suggest(text)"
          >
            {{ text }}
          </button>
        </div>
      </div>

      <div v-else class="max-w-[44rem] mx-auto space-y-5">
        <template v-for="row in view" :key="row.id">
          <!-- A person's turn: right-aligned, soft, and carrying its pictures. -->
          <div v-if="row.kind === 'user'" class="flex justify-end">
            <div class="max-w-[85%] min-w-0">
              <div v-if="row.images?.length" class="flex flex-wrap gap-2 justify-end mb-1.5">
                <img
                  v-for="picture in row.images"
                  :key="picture.path"
                  :src="picture.url"
                  :alt="picture.path"
                  :title="picture.path"
                  class="w-24 h-24 object-cover rounded-xl border border-[var(--color-line)]"
                />
              </div>
              <!-- Answers to the agent's form: the questions and what came back, never the JSON. -->
              <AnswersCard
                v-if="answersOf(row.text)"
                :answers="answersOf(row.text)!.answers"
                :remainder="answersOf(row.text)!.remainder"
              />
              <div
                v-else
                class="rounded-2xl rounded-ee-md px-3.5 py-2.5 text-[14px] whitespace-pre-wrap break-words"
                :style="{ background: 'var(--color-panel)' }"
              >
                {{ row.text }}
              </div>
            </div>
          </div>

          <!-- The agent's turn: no bubble, rendered markdown, the receipt under it. -->
          <div v-else-if="row.kind === 'agent'" class="min-w-0">
            <!-- A message that asks: its prose, then the form in place of the block that carried it. -->
            <template v-if="asks[row.id]">
              <MarkdownBlock v-if="asks[row.id]!.remainder" :text="asks[row.id]!.remainder" :streaming="row.streaming" :small="compact" />
              <AskForm
                :block="asks[row.id]!.block"
                :state="asks[row.id]!.state"
                :answers="asks[row.id]!.answers"
                :disabled="busy"
                @submit="submitAnswers"
              />
            </template>
            <MarkdownBlock v-else :text="row.text" :streaming="row.streaming" :small="compact" />
            <span
              v-if="row.streaming"
              class="inline-block w-[7px] h-[15px] align-[-2px] bg-[var(--color-phosphor)] ia-pulse"
            />
            <!-- B20: which brain wrote this, from `model_started`. Under the answer, quiet, and
                 never fed back to the model — it is the reader's receipt, not context. -->
            <div v-if="row.by" class="mt-1.5 text-[11px] font-mono text-[var(--color-ink-faint)]">
              {{ answeredByLine(row.by, brainNames) }}
            </div>
            <!-- WHO PAID FOR IT. Beside the brain's own receipt, because they answer the two
                 halves of one question, and nothing at all is drawn when the answer came with no
                 sponsor. The line itself is `SponsorLine`, shared with the widget: the name and the
                 handle are each a link when an address for them is known, each opening in a tab of
                 its own, and the underline waits for the pointer so a receipt stays a receipt.

                 ONLY THE LAST ONE TURNS (2026-09-19). Every line reports its own paid sponsor, and
                 the newest answer's line is the only one allowed to cycle through the pool's other
                 sponsors: a thread of ten answers all changing names would be a wall of advertising
                 rather than ten receipts. -->
            <div
              v-if="row.sponsor"
              class="mt-0.5 text-[11px] text-[var(--color-ink-faint)] italic [&_a:hover]:underline"
            >
              <SponsorLine
                :sponsor="row.sponsor"
                :row-id="row.id"
                placement="thread"
                :rotate="sponsoredRotate && row.id === lastSponsored"
              />
            </div>
          </div>

          <!-- A6: the wait, made visible. It is replaced by the answer rather than pushed above it. -->
          <div v-else-if="row.kind === 'status'" class="space-y-1.5">
            <div class="flex items-center gap-2 text-[12px] text-[var(--color-cyan)]">
              <TablerIcon name="download" :size="13" class="shrink-0 ia-pulse" />
              <span class="truncate">{{ row.text }}</span>
            </div>
            <div v-if="row.percent !== null" class="h-1 rounded-full bg-[var(--color-line)] overflow-hidden max-w-xs">
              <div
                class="h-full bg-[var(--color-cyan)] transition-[width] duration-500"
                :style="{ width: `${row.percent}%` }"
              />
            </div>
          </div>

          <!-- Everything the agent DID between two sentences, folded into one card — and, under it,
               the DOCUMENTS that run produced or read. A turn that wrote an email shows the email
               here rather than leaving it in a filesystem the person has to go and find. -->
          <div v-else-if="row.kind === 'activity'" class="space-y-2">
            <ActivityCard :row="row" />
            <!-- A file WRITTEN or EDITED is a card with its first lines; a file only READ is one line
                 that opens the viewer. Consecutive reads stay consecutive lines.
                 Keyed by path AND stamp: a file written again later in the run is read again. -->
            <template v-for="view in fileViews(row.files).shown" :key="`${view.file.path}:${view.file.stamp ?? 0}`">
              <FileCard v-if="view.look === 'card'" :file="view.file" />
              <FileTile v-else :file="view.file" />
            </template>
            <p v-if="fileViews(row.files).more" class="text-[11px] text-[var(--color-ink-faint)] ps-1">
              {{ tn(fileViews(row.files).more, "and {n} more file in the workspace", "and {n} more files in the workspace") }}
            </p>
          </div>

          <div v-else-if="row.kind === 'footer'" class="text-[11px] text-[var(--color-ink-faint)] italic">
            {{ row.text }}
          </div>

          <div
            v-else
            class="flex items-start gap-2.5 rounded-xl px-3 py-2.5 text-[13px]"
            :style="{
              background: 'color-mix(in srgb, var(--color-red) 8%, transparent)',
              border: '1px solid color-mix(in srgb, var(--color-red) 30%, transparent)',
            }"
          >
            <TablerIcon name="alert-triangle" :size="15" class="mt-0.5 shrink-0 text-[var(--color-red)]" />
            <div class="min-w-0">
              <p class="text-[var(--color-red)] leading-relaxed">{{ row.text }}</p>
              <!-- The one error a person can fix from here: the chip is two lines below. -->
              <button v-if="row.openChip" type="button" class="ia-btn mt-2 h-7 px-2.5 text-[12px]" @click="openChip()">
                {{ t("Choose a brain") }}
              </button>
              <!-- THE OTHER ONE: the sponsored pool could not pay and this person may pay for
                   themself. It leaves this tab for the site and comes back to it, which is why it is
                   a press on the store rather than a link a person has to find their way home from. -->
              <button
                v-if="row.topUp"
                type="button"
                class="ia-btn mt-2 h-7 px-2.5 text-[12px] inline-flex items-center gap-1.5"
                @click="startSponsoredTopUp()"
              >
                {{ t("Top up on sponsoredtokens.com") }}
                <TablerIcon name="external-link" :size="12" />
              </button>
            </div>
          </div>
        </template>

        <div v-if="busy && view[view.length - 1]?.kind !== 'agent'" class="flex items-center gap-2 text-[12px] text-[var(--color-ink-faint)]">
          <AgentFace :size="16" thinking paper="var(--color-void)" />
          <span class="ia-pulse">{{ t("Thinking…") }}</span>
        </div>
      </div>
    </div>

    <!-- Left the bottom while an answer is arriving: come back, without the view being yanked. -->
    <button
      v-if="!pinned && !empty"
      type="button"
      class="ia-btn absolute left-1/2 -translate-x-1/2 bottom-[7.5rem] w-8 h-8 rounded-full z-10"
      :style="{ background: 'var(--color-panel)', boxShadow: 'var(--shadow-float)' }"
      :title="t('Jump to the newest message')"
      @click="toBottom()"
    >
      <TablerIcon name="arrow-down" :size="15" />
    </button>

    <div class="shrink-0 px-4 sm:px-6 pb-4 pt-2" :style="{ background: 'var(--color-void)' }">
      <div class="max-w-[44rem] mx-auto">
        <Composer ref="composer" :compact="compact" />
      </div>
    </div>

    <!-- The full-screen reader a FileCard opens. It teleports to the body, so it is over everything
         whatever this pane is nested in. -->
    <FileViewer />
  </div>
</template>
