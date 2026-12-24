<script setup lang="ts">
/**
 * ONE LINE, SIX SECONDS — what a visitor's message is allowed to take from somebody who is in the
 * middle of something else, in a tab they are LOOKING at.
 *
 * The app had no transient notice of any kind before this (every other answer in it is a banner in the
 * pane that asked for it), so this is the smallest one that could work: a line at the bottom of the
 * thread column, dismissible, gone on its own.
 *
 * THE SOUND AND THE BROWSER NOTIFICATION ARE ITS SIBLINGS NOW (2026-09-12), not its replacements: this
 * header used to say there would never be either. The split is by where the person's eyes are — a
 * visible tab gets this line, a hidden one gets a notification (`state/notifications.ts`), and the tone
 * is a switch over both. Everything reads the same decision (`lib/notify.ts`) and says the same
 * sentence (`arrivalSentence`), so no two of the three can ever disagree about what arrived.
 *
 * It says nothing about the conversation on screen (`arrivalToast`): a line explaining what a person is
 * already reading is noise with a timer on it. Pressing it — the line, or the Reply beside it — opens
 * the conversation, which is where the composer is.
 */
import { computed } from "vue";
import TablerIcon from "./TablerIcon.vue";
import { useT } from "../i18n/vue.js";
import { arrivalSentence } from "../lib/inbox.js";
import { dismissToast, inboxToast } from "../state/website-thread.js";

const emit = defineEmits<{ (e: "open", deviceId: string): void }>();

const { t } = useT();

/** The sentence lives in `lib/inbox.ts` so the browser notification's title is the same words. */
const line = computed(() => arrivalSentence(inboxToast.value, t));

function open(): void {
  const arrival = inboxToast.value;
  dismissToast();
  if (arrival) emit("open", arrival.deviceId);
}
</script>

<template>
  <div v-if="inboxToast" class="ia-toast ia-rise">
    <button type="button" class="ia-toast-line" @click="open()">
      <TablerIcon name="inbox" :size="13" />
      <span class="truncate">{{ line }}</span>
    </button>
    <!-- The same destination as the line, said as the thing a person wants to do there. It is a
         second control rather than a relabelled line because the line is the NEWS and this is the
         ACTION, and a notice whose only affordance is "press the sentence" is one people do not press. -->
    <button type="button" class="ia-toast-line font-medium text-[var(--color-phosphor)]" @click="open()">
      {{ t("Reply") }}
    </button>
    <button type="button" class="ia-toast-x" :title="t('Dismiss')" @click="dismissToast()">
      <TablerIcon name="x" :size="12" />
    </button>
  </div>
</template>
