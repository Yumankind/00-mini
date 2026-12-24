<script setup lang="ts">
/**
 * THE BRAIN CHIP IN THE COMPOSER — what will answer the next message, and how far its download got.
 *
 * WHY IT LIVES BESIDE THE TEXTAREA AND NOT IN A SETTINGS PANE. Choosing a brain is a decision about
 * the message being typed, not about the app: on the 00 Mac client the same decision is a chip in
 * the composer's own control row (packages/web-vue/src/components/ComposerCreditsChip.vue and the
 * model picker beside it), and this is that shape, with the one thing a browser adds — the model is
 * not somewhere else, it is two gigabytes that have to arrive here first. So the chip is also the
 * download: the bar is IN it, in bytes and percent, and the picker starts the download on the click
 * that chooses the row rather than leaving it for the next message.
 *
 * The panel opens through the store rather than a local ref, because the conversation's "no brain
 * can answer" row has a button that opens this exact panel from the other end of the pane.
 */
import { computed, nextTick, onBeforeUnmount, ref, watch } from "vue";
import TablerIcon from "./TablerIcon.vue";
import ModelPicker from "./ModelPicker.vue";
import { useT } from "../i18n/vue.js";
import { panelOffset } from "../lib/model-chip.js";
import { chip, chipOpen, closeChip, download, pendingNote, pressChip } from "../state/model-choice.js";

const { t } = useT();

const root = ref<HTMLElement | null>(null);

/**
 * THE PANEL WAS CUT OFF ON THE RIGHT.
 *
 * The panel is anchored to the chip's own left edge (`left-0` on a `relative` root), and on a phone
 * the chip sits 65 px in — after the composer's attach button — so a 336 px panel started at 65 and
 * ended at 401 on a 375 px screen. `panelOffset` slides it left by exactly what hangs off the right,
 * and by nothing at all when it already fits (the rule that keeps a 599 px window's panel on its
 * chip instead of parked against the window edge); the width cap `max-w-[calc(100vw-2rem)]` does the
 * rest on a screen too narrow to hold it between both margins.
 *
 * MEASURED, NOT GUESSED, and re-measured while it is open: the chip's position depends on whether
 * the attach button is there, how wide the sidebar is and which way the phone is held. It is still
 * `position: absolute` and deliberately not `fixed` — the composer moves with the iOS keyboard, and
 * a fixed panel would part company with the chip the moment the keyboard opened.
 */
const shift = ref(0);
const panel = ref<HTMLElement | null>(null);
const panelStyle = computed(() => ({ left: `${shift.value}px` }));

function measure(): void {
  // THE ROOT, not the panel, is what the left edge is read off — and that is what makes this safe to
  // re-run: the panel is absolutely positioned INSIDE the root, so the root's own left does not move
  // when the offset changes and a second measurement gives the same answer as the first.
  const rect = root.value?.getBoundingClientRect();
  // The panel's own width, because `w-[21rem]` is capped by `max-w-[calc(100vw-2rem)]` and on a
  // narrow screen the rendered width is the cap rather than the 336 px the class asks for. Measuring
  // it is the difference between an offset that is right and one that is right at one breakpoint.
  const width = panel.value?.getBoundingClientRect().width ?? 0;
  shift.value = rect && width ? panelOffset(rect.left, width, window.innerWidth) : 0;
}

watch(chipOpen, (open) => {
  if (!open) return;
  // After the paint, so the panel is measured against a composer that has finished laying out.
  void nextTick(measure);
});

const TONE_CLASS = {
  ok: "text-[var(--color-phosphor)]",
  busy: "text-[var(--color-cyan)]",
  warn: "text-[var(--color-amber)]",
  off: "text-[var(--color-ink-dim)]",
} as const;
const DOT_CLASS = {
  ok: "bg-[var(--color-phosphor)]",
  busy: "bg-[var(--color-cyan)]",
  warn: "bg-[var(--color-amber)]",
  off: "bg-[var(--color-ink-dim)]",
} as const;

function onDocPointer(event: MouseEvent): void {
  // A modal the picker opened (the vault, 2026-09-24) is the person answering the picker, not leaving
  // it: it marks itself `data-keeps-chip`, and the panel stays open behind it so the card they came
  // from is what they see turn green.
  const target = event.target as Element | null;
  if (target?.closest?.("[data-keeps-chip]")) return;
  if (root.value && !root.value.contains(target as Node)) closeChip();
}
watch(chipOpen, (open) => {
  if (open) {
    document.addEventListener("mousedown", onDocPointer);
    // A rotation or a keyboard is a new viewport, and the panel is open across both.
    window.addEventListener("resize", measure);
    window.addEventListener("orientationchange", measure);
  } else {
    document.removeEventListener("mousedown", onDocPointer);
    window.removeEventListener("resize", measure);
    window.removeEventListener("orientationchange", measure);
  }
});
onBeforeUnmount(() => {
  document.removeEventListener("mousedown", onDocPointer);
  window.removeEventListener("resize", measure);
  window.removeEventListener("orientationchange", measure);
});
</script>

<template>
  <div ref="root" class="relative min-w-0">
    <button
      type="button"
      class="max-w-full h-7 flex items-center gap-1.5 rounded-lg px-2 text-[12px] transition-colors hover:bg-[var(--color-panel-2)]"
      :class="TONE_CLASS[chip.tone]"
      :title="download?.text ?? pendingNote ?? t('{brain} — click to choose the brain that answers next', { brain: chip.text })"
      @click="pressChip()"
    >
      <span class="w-1.5 h-1.5 rounded-full shrink-0" :class="[DOT_CLASS[chip.tone], download ? 'ia-pulse' : '']"></span>
      <span class="truncate">{{ download ? download.text : chip.text }}</span>
      <TablerIcon name="chevron-down" :size="11" class="shrink-0 opacity-60" />
    </button>

    <!-- The bar, out of the TYPED progress of the 2026-09-10 contract revision. A host that sent no
         Content-Length gives bytes and no percent: the line above still moves, and no bar is drawn
         rather than one that guesses. -->
    <div v-if="download && download.percent !== null" class="h-[3px] mx-2 rounded-full bg-[var(--color-line)] overflow-hidden">
      <div class="h-full bg-[var(--color-cyan)] transition-[width] duration-500" :style="{ width: `${download.percent}%` }"></div>
    </div>

    <!-- Upwards, because the composer sits on the bottom edge of the screen. Capped and scrolling:
         four brains and seven model rows do not fit above a composer on a 375px phone. The `left` is
         INLINE and measured (`panelOffset`) rather than a class, because how far in the chip sits is
         a fact about the composer beside it and not a breakpoint — see the script. -->
    <div
      v-if="chipOpen"
      ref="panel"
      :style="panelStyle"
      class="absolute bottom-full mb-2 z-30 w-[21rem] max-w-[calc(100vw-2rem)] max-h-[60vh] overflow-auto ia-scroll ia-float p-3 ia-rise"
    >
      <ModelPicker section="all" />
    </div>
  </div>
</template>
