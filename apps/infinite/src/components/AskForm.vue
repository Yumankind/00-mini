<script setup lang="ts">
/**
 * One question per step, because six questions on one screen is a form to fill and one question is
 * a conversation: the progress line says where the person is ("Question 2 of 6"), Back and Next move,
 * and Enter moves on (Shift+Enter is a new line in a free answer). A single choice is radios, a
 * multiple choice is checkboxes, and both carry a "something else" field, because the options are the
 * agent's guesses and the person's answer may not be among them. Next reads "Skip" while nothing is
 * given, so skipping is a visible choice rather than an accident.
 *
 * Every rule about what a press DOES is `lib/ask-form.ts` and tested there; this draws a draft and
 * swaps it for the next one. Submitting emits the answers, and the thread sends them as an ordinary
 * message (`answersMessage`) — after which the same block renders here as `answered`, read-only.
 *
 * On a phone the card is the column's width and nothing in it is wider than its text: options wrap,
 * the free answer is a textarea that grows downwards, and the two buttons share one row.
 */
import { computed, nextTick, ref, watch } from "vue";
import TablerIcon from "./TablerIcon.vue";
import { useT } from "../i18n/vue.js";
import {
  backStep,
  collectAnswers,
  isAnswered,
  isLastStep,
  newDraft,
  nextStep,
  setOther,
  summaryLines,
  toggleOption,
  type AskAnswer,
  type AskBlock,
} from "../lib/ask-form.js";

const props = withDefaults(
  defineProps<{
    block: AskBlock;
    state?: "open" | "answered" | "closed";
    answers?: AskAnswer[] | null;
    /** A run is in flight: the form is drawn, and nothing in it can be sent until the run ends. */
    disabled?: boolean;
  }>(),
  { state: "open", answers: null, disabled: false },
);
const emit = defineEmits<{ submit: [answers: AskAnswer[]] }>();

const { t, tn } = useT();

const questions = computed(() => props.block.questions);
const draft = ref(newDraft(props.block.questions));
const q = computed(() => questions.value[draft.value.step]!);
const last = computed(() => isLastStep(questions.value, draft.value));
const given = computed(() => isAnswered(draft.value, draft.value.step));
const sent = ref(false);
const lines = computed(() => summaryLines(props.answers ?? [], questions.value));
const field = ref<HTMLTextAreaElement | null>(null);
/** A name per form, so two forms in one thread never share a radio group. */
const group = `ask-${(formCount += 1)}`;

// The question changed: the cursor goes where the answer is typed, so a keyboard never has to hunt.
watch(
  () => draft.value.step,
  async () => {
    await nextTick();
    if (q.value.kind === "text") field.value?.focus();
  },
);

function toggle(option: string): void {
  if (props.disabled) return;
  draft.value = toggleOption(questions.value, draft.value, option);
}

function type(text: string): void {
  draft.value = setOther(questions.value, draft.value, text);
}

function back(): void {
  draft.value = backStep(draft.value);
}

function next(): void {
  if (!last.value) {
    draft.value = nextStep(questions.value, draft.value);
    return;
  }
  if (props.disabled || sent.value) return;
  sent.value = true;
  emit("submit", collectAnswers(questions.value, draft.value));
}

/** Enter moves on; Shift+Enter is a new line; an IME still composing a word is left alone. */
function onKey(event: KeyboardEvent): void {
  if (event.key !== "Enter" || event.shiftKey || event.isComposing) return;
  // A focused button already does what Enter means on it (Back is Back).
  if ((event.target as HTMLElement | null)?.closest?.("button")) return;
  event.preventDefault();
  next();
}
</script>

<script lang="ts">
/** Counts the forms drawn in this tab, for their radio-group names. */
let formCount = 0;
</script>

<template>
  <!-- ANSWERED OR PASSED BY: the questions stay where they were asked, read-only, with what came back. -->
  <div
    v-if="state !== 'open'"
    class="ask-form rounded-xl border border-[var(--color-line)] px-3.5 py-3 mt-2"
    :style="{ background: 'var(--color-card)' }"
  >
    <div class="flex items-center gap-2 text-[12px]">
      <TablerIcon
        :name="state === 'answered' ? 'circle-check' : 'checklist'"
        :size="14"
        class="shrink-0"
        :class="state === 'answered' ? 'text-[var(--color-phosphor)]' : 'text-[var(--color-ink-faint)]'"
      />
      <span class="font-medium text-[var(--color-ink-dim)]">{{ state === "answered" ? t("Answered") : t("Not answered") }}</span>
      <span class="text-[var(--color-ink-faint)]">· {{ tn(questions.length, "{n} question", "{n} questions") }}</span>
    </div>
    <p v-if="block.intro" class="mt-1.5 text-[12.5px] text-[var(--color-ink-dim)] break-words">{{ block.intro }}</p>
    <ol class="mt-2 space-y-1.5">
      <li v-for="line in lines" :key="line.id" class="text-[12.5px] leading-snug min-w-0">
        <span class="text-[var(--color-ink-dim)] break-words">{{ line.prompt }}</span>
        <span v-if="state === 'answered'" class="block break-words" :class="line.skipped ? 'text-[var(--color-ink-faint)] italic' : 'text-[var(--color-ink)]'">
          {{ line.skipped ? t("Skipped") : line.value }}
        </span>
      </li>
    </ol>
  </div>

  <!-- THE LIVE FORM: one question, its answers, and the way on. -->
  <section
    v-else
    class="ask-form rounded-xl border border-[var(--color-line)] px-3.5 py-3 mt-2"
    :style="{ background: 'var(--color-card)' }"
    :aria-label="block.intro || t('Questions')"
    @keydown="onKey"
  >
    <p v-if="block.intro && draft.step === 0" class="mb-2 text-[13px] text-[var(--color-ink-dim)] break-words">{{ block.intro }}</p>

    <div class="flex items-center gap-2">
      <span class="text-[11px] text-[var(--color-ink-faint)] tabular-nums" aria-live="polite">
        {{ t("Question {n} of {total}", { n: draft.step + 1, total: questions.length }) }}
      </span>
      <span class="flex-1 h-1 rounded-full bg-[var(--color-line)] overflow-hidden" aria-hidden="true">
        <span
          class="block h-full bg-[var(--color-phosphor)] transition-[width] duration-150"
          :style="{ width: `${((draft.step + 1) / questions.length) * 100}%` }"
        />
      </span>
    </div>

    <fieldset class="mt-2.5 min-w-0" :disabled="disabled">
      <legend class="text-[14px] font-medium leading-snug break-words">{{ q.prompt }}</legend>

      <div v-if="q.kind !== 'text' && q.options?.length" class="mt-2 flex flex-col gap-1.5">
        <label
          v-for="option in q.options"
          :key="option"
          class="ask-option flex items-start gap-2.5 rounded-[10px] border px-3 py-2 text-[13px] cursor-pointer transition-colors"
          :class="
            draft.picked[draft.step]?.includes(option)
              ? 'border-[var(--color-ink-dim)] bg-[var(--color-panel)] text-[var(--color-ink)]'
              : 'border-[var(--color-line)] text-[var(--color-ink-dim)] hover:bg-[var(--color-panel)]'
          "
        >
          <input
            :type="q.kind === 'multi' ? 'checkbox' : 'radio'"
            :name="`${group}-${draft.step}`"
            :value="option"
            :checked="draft.picked[draft.step]?.includes(option) ?? false"
            class="mt-[3px] shrink-0 accent-[var(--color-ink)]"
            @change="toggle(option)"
          />
          <span class="min-w-0 break-words">{{ option }}</span>
        </label>
      </div>

      <textarea
        ref="field"
        :value="draft.other[draft.step]"
        rows="2"
        class="ia-input mt-2 text-[13px] leading-relaxed resize-y min-h-[2.75rem]"
        :placeholder="q.kind === 'text' || !q.options?.length ? t('Type your answer') : t('Something else…')"
        :aria-label="q.kind === 'text' || !q.options?.length ? q.prompt : t('Something else…')"
        @input="type(($event.target as HTMLTextAreaElement).value)"
      />
    </fieldset>

    <div class="mt-2.5 flex items-center gap-2">
      <button v-if="draft.step > 0" type="button" class="ia-btn h-8 px-3 text-[12.5px]" @click="back()">
        <TablerIcon name="arrow-left" :size="13" />
        {{ t("Back") }}
      </button>
      <span class="flex-1" />
      <button
        type="button"
        class="ia-btn h-8 px-3.5 text-[12.5px]"
        :class="given || last ? 'ia-btn-primary' : ''"
        :disabled="last && (disabled || sent)"
        @click="next()"
      >
        <template v-if="last">
          {{ t("Send answers") }}
          <TablerIcon name="send" :size="13" />
        </template>
        <template v-else>
          {{ given ? t("Next") : t("Skip") }}
          <TablerIcon name="chevron-right" :size="13" />
        </template>
      </button>
    </div>
  </section>
</template>
