<script setup lang="ts">
/**
 * THE COMPOSER — one rounded card: what you are about to say, what will answer it, and what is
 * attached to it.
 *
 * The shape is the 00 Mac client's (packages/web-vue/src/components/SessionThread.vue and the chip
 * beside it): the textarea is the card, and the controls live INSIDE its bottom edge rather than in
 * a toolbar above it — a person's eye is on the words they are typing and every control they may
 * want is on the same object.
 *
 * PICTURES COME IN THREE WAYS because a person has three habits: the button, ⌘V over the field, and
 * a file dropped anywhere on the card. All three land in the same list, shrunk to 1568px on the
 * longest side (lib/attachments.ts says why), thumbnailed here and again in the sent row.
 */
import { computed, nextTick, onBeforeUnmount, ref, watch } from "vue";
import ModelChip from "./ModelChip.vue";
import ComposerCredits from "./ComposerCredits.vue";
import TablerIcon from "./TablerIcon.vue";
import { useT } from "../i18n/vue.js";
import { imageFilesOf, readAttachment, type Attachment } from "../lib/attachments.js";
import { FILE_NOTE, SELECTION_NOTE, lineRangeLabel, selectionBlock, textSelectionBlock } from "../power/inspector-context.js";
import { conversationTitle } from "../lib/inbox.js";
import { busy, composerError, send, stop } from "../state/conversation.js";
import { noteMood } from "../state/mood.js";
import { loadInFlight, runBlockedReason } from "../state/model-choice.js";
import { visionNoteLine } from "../state/model-choice.js";
import { clearSelection, selection, selectionChip } from "../state/preview.js";
import { noteTyping } from "../state/notifications.js";
import { registryBusy, registryError } from "../state/registry.js";
import {
  draftBrainName,
  draftRefusal,
  draftReply,
  isDrafting,
  sendWebsiteReply,
  websiteAnswering,
  websiteDevice,
} from "../state/website-thread.js";
import {
  clearViewerSelection,
  viewerOpen,
  viewerPath,
  viewerSelection,
  viewerSelectionChip,
  viewerTotalLines,
} from "../state/viewer.js";

const { t } = useT();

/**
 * `anchored` is the file viewer's reading of this same composer (FileViewer.vue): the card sits on
 * the overlay's bottom edge, the chips say the FILE and the selected text rather than a picked
 * element, and the hint line says where the answer will appear — because the thread it appears in is
 * behind the overlay. It is a mode and not a twin on purpose: a second composer would be a second
 * attach flow, a second Stop button and a second error line to keep in step with this one.
 */
/**
 * `mode="reply"` is the VISITOR TIMELINE's reading of the same composer (VisitorTimeline.vue): what is
 * typed goes to a visitor through `replyToItem` instead of to a model, so there is no attach button
 * (the wire takes text), no model chip (no model answers), and no Stop (nothing is running — a reply
 * is one request, and it is already optimistic in the thread). A twin component would be a second
 * Enter rule, a second growing textarea and a second error line to keep in step with this one.
 */
const props = withDefaults(defineProps<{ compact?: boolean; anchored?: boolean; mode?: "chat" | "reply" }>(), {
  compact: false,
  anchored: false,
  mode: "chat",
});

const draft = ref("");
const pictures = ref<Attachment[]>([]);
const attachError = ref<string | null>(null);
const dropping = ref(false);
const field = ref<HTMLTextAreaElement | null>(null);
const picker = ref<HTMLInputElement | null>(null);

const replying = computed(() => props.mode === "reply");
/** Which item this reply answers, by name — the line the Inbox pane's live check put there. */
const answeringLine = computed(() =>
  websiteAnswering.value ? t("Answering “{text}”", { text: conversationTitle(websiteAnswering.value.text) }) : "",
);

/**
 * "DRAFT WITH THE AGENT" (2026-09-12) — the owner's own agent writes the first version of this reply.
 *
 * Beside Send, not instead of it: the draft streams into this field, the field stays editable the whole
 * time, and nothing is sent until the owner presses Send. A second press re-drafts; while it runs the
 * button is a Stop, because a draft is a run and `stop()` is what stops a run in this app.
 *
 * The refusal is `runBlockedReason` — the same sentence the thread's composer shows when a message
 * cannot be sent, naming every brain and what each one needs. There is no second wording of it here.
 */
const draftBlocked = computed(() => (isDrafting.value ? null : runBlockedReason.value));
const draftLine = computed(() => {
  if (draftBlocked.value) return draftBlocked.value;
  if (draftRefusal.value) return draftRefusal.value;
  if (isDrafting.value) return t("Drafting…");
  return draftBrainName.value ? t("Drafted by {brain}", { brain: draftBrainName.value }) : "";
});

/** Streamed straight into the field: `draft` is the `v-model`, so the person can edit mid-stream. */
async function draftWithAgent(): Promise<void> {
  if (isDrafting.value) {
    stop();
    return;
  }
  await draftReply((text) => {
    draft.value = text;
    void nextTick(resize);
  });
  field.value?.focus();
}

const canSend = computed(() => {
  // A reply is text and nothing else, and only when there is something left to answer: every item in
  // the conversation having an answer is not an error, it is a thread that is up to date.
  if (replying.value) return Boolean(draft.value.trim() && websiteAnswering.value && !registryBusy.value);
  // Anchored, the path alone is a message: "this one" about the file on screen is a real thing to
  // send, and the agent can ask what about it.
  return Boolean(draft.value.trim() || selection.value || pictures.value.length || (props.anchored && viewerOpen.value));
});

/** The whole block the viewer's chips stand for, shown as their tooltip — nothing travels unseen. */
const fileBlock = computed(() =>
  viewerPath.value
    ? textSelectionBlock({
        path: viewerPath.value,
        ...(viewerSelection.value ? { text: viewerSelection.value.text, lines: viewerSelection.value.lines } : {}),
        total: viewerTotalLines.value,
      })
    : "",
);

const selectedRange = computed(() =>
  lineRangeLabel(viewerSelection.value?.lines ?? null, viewerTotalLines.value),
);

/**
 * A DRAFT BELONGS TO ONE VISITOR (found live, 2026-09-11).
 *
 * This component is not re-created when the thread column changes which conversation it is showing —
 * only the props under it change — so half a sentence typed to one visitor was still in the box over
 * the next one's thread, one keystroke from being sent to a stranger it was not written for. Changing
 * conversation empties it.
 */
watch(websiteDevice, () => {
  if (!replying.value) return;
  draft.value = "";
  void nextTick(resize);
});

/** Grow with the text and stop at a third of the screen, after which the field scrolls. */
function resize(): void {
  const el = field.value;
  if (!el) return;
  el.style.height = "auto";
  el.style.height = `${Math.min(el.scrollHeight, props.compact ? 140 : 220)}px`;
}
watch(draft, () => void nextTick(resize));

async function attach(files: File[]): Promise<void> {
  attachError.value = null;
  for (const file of files) {
    try {
      pictures.value = [...pictures.value, await readAttachment(file)];
    } catch (err) {
      attachError.value = err instanceof Error ? err.message : String(err);
    }
  }
}

function drop(picture: Attachment): void {
  URL.revokeObjectURL(picture.url);
  pictures.value = pictures.value.filter((p) => p.id !== picture.id);
}

function onPaste(event: ClipboardEvent): void {
  const files = imageFilesOf(event.clipboardData?.items ?? null);
  if (!files.length) return;
  // Only when there IS a picture: a pasted paragraph must still land in the textarea.
  event.preventDefault();
  void attach(files);
}

function onDrop(event: DragEvent): void {
  dropping.value = false;
  const files = imageFilesOf(event.dataTransfer?.files ?? null);
  if (files.length) void attach(files);
}

/**
 * A message can be nothing but a picture, or nothing but a selection: "this one" is a real thing to
 * say, and the agent can ask what about it.
 */
async function submit(): Promise<void> {
  if (busy.value || !canSend.value) return;
  if (replying.value) {
    // CLEARED ONLY ON SUCCESS, unlike a message to the agent: a reply the worker refused has to still
    // be in the box, because the person wrote it for a stranger and nothing else in the app has a copy.
    const answer = draft.value;
    if (await sendWebsiteReply(answer)) {
      draft.value = "";
      await nextTick(resize);
    }
    return;
  }
  const text = draft.value;
  const attachments = pictures.value;
  draft.value = "";
  pictures.value = [];
  await nextTick(resize);
  await send(text, attachments);
  // The blob URLs stay alive: the sent row draws the same thumbnails, and they are released when
  // the thread is replaced (a new session, or a reload).
}

/** Enter sends, Shift+Enter is a newline — the composer rule everywhere else in 00. */
/**
 * A KEYSTROKE IS FOCUS — the one fact the tone rule cannot work out for itself (2026-09-12).
 *
 * `@input` rather than `@keydown`, deliberately: it fires for a paste and for an IME commit too, and
 * it does NOT fire when `draftWithAgent` streams text into `draft` programmatically — which is
 * exactly right, because a person watching a draft arrive is not a person typing. The five seconds
 * and the "is there anything in the field" test both live in `state/notifications.ts::noteTyping`,
 * so there is one rule and this is one call.
 */
function onKeydown(event: KeyboardEvent): void {
  if (event.key === "Enter" && !event.shiftKey && !event.isComposing) {
    event.preventDefault();
    void submit();
  }
}

defineExpose({ focus: () => field.value?.focus(), fill: (text: string) => {
  draft.value = text;
  void nextTick(() => {
    resize();
    field.value?.focus();
  });
} });

onBeforeUnmount(() => {
  for (const picture of pictures.value) URL.revokeObjectURL(picture.url);
});
</script>

<template>
  <div class="w-full">
    <p v-if="composerError" class="mb-2 text-[12px] text-[var(--color-red)]">{{ composerError }}</p>
    <p v-if="attachError" class="mb-2 text-[12px] text-[var(--color-amber)]">{{ attachError }}</p>

    <div
      class="relative border transition-colors focus-within:border-[color-mix(in_srgb,var(--color-phosphor)_45%,transparent)]"
      :class="dropping ? 'border-[var(--color-phosphor)]' : 'border-[var(--color-line)]'"
      :style="{
        background: 'var(--color-card)',
        borderRadius: 'var(--radius-composer)',
        boxShadow: 'var(--shadow-card)',
      }"
      @dragover.prevent="dropping = true"
      @dragleave="dropping = false"
      @drop.prevent="onDrop"
    >
      <!-- What is attached, before it is sent: a strip of thumbnails with an ✕ on each. -->
      <div v-if="pictures.length && !replying" class="flex flex-wrap gap-2 px-3 pt-3">
        <div v-for="picture in pictures" :key="picture.id" class="relative">
          <img
            :src="picture.url"
            :alt="picture.name"
            class="w-16 h-16 object-cover rounded-lg border border-[var(--color-line)]"
          />
          <button
            type="button"
            class="absolute -top-1.5 -end-1.5 w-5 h-5 rounded-full flex items-center justify-center border border-[var(--color-line)]"
            :style="{ background: 'var(--color-panel)' }"
            :title="t('Do not send this picture')"
            @click="drop(picture)"
          >
            <TablerIcon name="x" :size="11" />
          </button>
        </div>
      </div>

      <!-- ANCHORED TO THE FILE VIEWER: what the message will carry about the document on screen —
           the path always, the selection only while something is highlighted. It is a row of its own
           above the field rather than a chip in the control strip, because on a phone the strip is
           already an attach button, a model chip and a send button wide and a path truncated to
           three characters tells nobody anything. -->
      <div v-if="anchored && viewerPath && !replying" class="flex items-center gap-1.5 px-3 pt-2.5 min-w-0">
        <div
          class="min-w-0 h-6 flex items-center gap-1 rounded-lg px-2 text-[11px] text-[var(--color-ink-dim)]"
          :style="{ background: 'var(--color-panel)' }"
          :title="`${FILE_NOTE}\n\n${fileBlock}`"
        >
          <TablerIcon name="file-text" :size="11" class="shrink-0" />
          <span class="truncate font-mono">{{ viewerPath }}</span>
        </div>
        <div
          v-if="viewerSelectionChip"
          class="min-w-0 h-6 flex items-center gap-1 rounded-lg px-2 text-[11px] text-[var(--color-phosphor)]"
          :style="{ background: 'color-mix(in srgb, var(--color-phosphor) 12%, transparent)' }"
          :title="`${FILE_NOTE}\n\n${fileBlock}`"
        >
          <span class="truncate">{{ viewerSelectionChip }}<template v-if="selectedRange"> · {{ selectedRange }}</template></span>
          <button
            type="button"
            class="shrink-0 opacity-70 hover:opacity-100"
            :title="t('Do not send this selection')"
            @click="clearViewerSelection()"
          >
            <TablerIcon name="x" :size="11" />
          </button>
        </div>
      </div>

      <textarea
        ref="field"
        v-model="draft"
        rows="1"
        class="w-full resize-none bg-transparent border-0 outline-none px-4 pt-3.5 pb-1 text-[14px] leading-[1.55] text-[var(--color-ink)] placeholder:text-[var(--color-ink-faint)] ia-scroll"
        :placeholder="
          replying
            ? t('Reply to the visitor')
            : busy
              ? t('Your agent is working…')
              : anchored
                ? t('Ask about this file')
                : t('Ask 00 Mini anything')
        "
        @keydown="onKeydown"
        @input="noteTyping(draft); noteMood('typing')"
        @paste="onPaste"
      />

      <div class="flex items-center gap-1.5 px-2.5 pb-2.5 pt-1 min-w-0">
        <input
          v-if="!replying"
          ref="picker"
          type="file"
          accept="image/*"
          multiple
          class="hidden"
          @change="attach(imageFilesOf(($event.target as HTMLInputElement).files)); (($event.target as HTMLInputElement).value = '')"
        />
        <button
          v-if="!replying"
          type="button"
          class="ia-btn ia-btn-ghost w-8 h-8 rounded-full shrink-0"
          :title="t('Attach a picture')"
          @click="picker?.click()"
        >
          <TablerIcon name="paperclip" :size="15" />
        </button>

        <ModelChip v-if="!replying" />
        <!-- The workspace's AI credits beside the chip whenever that brain spends them (2026-09-24). -->
        <ComposerCredits v-if="!replying" />

        <!-- DRAFT WITH THE AGENT, beside Send and never instead of it. While it runs it is a Stop,
             because a draft is a run. Disabled when no brain can start, and the reason is the line
             under the field — the same sentence the thread's composer shows. -->
        <button
          v-if="replying"
          type="button"
          class="ia-btn h-8 px-2.5 text-[11px] gap-1.5 min-w-0"
          :class="isDrafting ? 'ia-btn-danger' : ''"
          :disabled="!isDrafting && (!websiteAnswering || Boolean(draftBlocked))"
          :title="draftBlocked ?? (isDrafting ? t('Stop') : t('Draft with the agent'))"
          @click="draftWithAgent()"
        >
          <TablerIcon :name="isDrafting ? 'player-stop' : 'sparkles'" :size="13" class="shrink-0" />
          <!-- THE LABEL STAYS AT EVERY WIDTH. A reply composer's strip holds this button and Send and
               nothing else — no attach, no model chip — so there is room for the words on a phone, and
               a lone sparkle is a button nobody presses because nobody knows what it does. It truncates
               rather than wraps if a translation is very long. -->
          <span class="truncate">{{ isDrafting ? t("Stop") : t("Draft with the agent") }}</span>
        </button>

        <!-- What was picked in the preview pane, and the ✕ that un-picks it. The whole block that
             will be sent is the tooltip, so nothing travels that the person has not been shown. -->
        <div
          v-if="selectionChip && !replying"
          class="min-w-0 h-7 flex items-center gap-1 rounded-lg px-2 text-[11px] text-[var(--color-cyan)]"
          :style="{ background: 'color-mix(in srgb, var(--color-cyan) 12%, transparent)' }"
          :title="`${SELECTION_NOTE}\n\n${selection ? selectionBlock(selection) : ''}`"
        >
          <TablerIcon name="world" :size="11" class="shrink-0" />
          <span class="truncate">{{ selectionChip }}</span>
          <button type="button" class="shrink-0 opacity-70 hover:opacity-100" :title="t('Do not send this element')" @click="clearSelection()">
            <TablerIcon name="x" :size="11" />
          </button>
        </div>

        <div class="ms-auto shrink-0">
          <!-- A REPLY HAS NO STOP: there is nothing running. One request goes out, the answer is
               already in the thread (optimistically), and a refusal takes it back off. -->
          <button
            v-if="!replying && (busy || loadInFlight)"
            type="button"
            class="ia-btn ia-btn-danger w-9 h-9 rounded-full"
            :title="t('Stop')"
            @click="stop()"
          >
            <TablerIcon name="player-stop" :size="15" />
          </button>
          <button
            v-else
            type="button"
            class="ia-btn ia-btn-primary w-9 h-9 rounded-full"
            :disabled="!canSend"
            :title="replying ? t('One answer per message. The visitor sees it the next time their page asks.') : t('Send')"
            @click="submit()"
          >
            <TablerIcon name="arrow-up" :size="16" />
          </button>
        </div>
      </div>

      <div
        v-if="dropping && !replying"
        class="absolute inset-0 flex items-center justify-center text-[12px] text-[var(--color-phosphor)] pointer-events-none"
        :style="{ background: 'color-mix(in srgb, var(--color-phosphor) 10%, transparent)', borderRadius: 'var(--radius-composer)' }"
      >
        {{ t("Drop a picture to attach it") }}
      </div>
    </div>

    <!-- REPLYING: which item this answers, and the worker's one-reply rule under it. The refusal is
         the registry's own (a 409 `already_replied`, a rate limit), shown here because this is where
         the person pressed the button. -->
    <template v-if="replying">
      <p v-if="registryError" class="mt-1.5 text-[11px] text-[var(--color-amber)] leading-relaxed">
        {{ registryError.message }}
      </p>
      <p v-else-if="answeringLine" class="mt-1.5 text-[11px] text-[var(--color-ink-faint)] leading-relaxed truncate">
        {{ answeringLine }}
      </p>
      <p v-else class="mt-1.5 text-[11px] text-[var(--color-ink-faint)] leading-relaxed">
        {{ t("Every message here has been answered. The next one can be answered when it arrives.") }}
      </p>
      <!-- Who wrote the draft, or why nobody could. Under the field, where the person is looking. -->
      <p
        v-if="draftLine"
        class="mt-1 text-[11px] leading-relaxed"
        :class="draftBlocked || draftRefusal ? 'text-[var(--color-amber)]' : 'text-[var(--color-ink-faint)]'"
      >
        {{ draftLine }}
      </p>
    </template>

    <p v-else-if="pictures.length && visionNoteLine" class="mt-1.5 text-[11px] text-[var(--color-amber)]">
      {{ visionNoteLine }}
    </p>
    <p v-else-if="anchored" class="mt-1.5 text-[11px] text-[var(--color-ink-faint)]">
      {{ t("The reply arrives in the thread behind this · Esc closes") }}
    </p>
    <p v-else-if="!compact" class="mt-1.5 text-[11px] text-[var(--color-ink-faint)]">
      {{ t("Enter sends · Shift + Enter for a new line · ⌘K for commands") }}
    </p>
  </div>
</template>
