<script setup lang="ts">
/**
 * THE MIRROR'S ROWS — every local brain this device is offered, as cards.
 *
 * It was the bottom half of `ModelPicker.vue` until 2026-09-18, and it moved out for the reason the
 * tiles arrived: the picker's brain rows became disclosures, so the local rows had to be drawable
 * INSIDE one of them, and the Local AI card in Settings still draws exactly the same list. A template
 * cannot be mounted in two places without being a component, and a copy of this markup in each place
 * is how the two lists start disagreeing about a licence line or a remove button.
 *
 * Nothing about the list changed in the move: the same `shownLocalRows`, the same per-row licence
 * before the download, the same crash latch, the same Remove.
 */
import { ref } from "vue";
import TablerIcon from "./TablerIcon.vue";
import { useT } from "../i18n/vue.js";
import type { ModelRole } from "@00/agent-models";
import {
  fallthroughLocalRow,
  forgetLocalRow,
  localCatalogSource,
  localGate,
  localHost,
  localOnnxBlocked,
  localRowsBusy,
  localRowsError,
  localToolGap,
  loadLocalRows,
  retryCrashedRow,
  shownLocalRows,
  type LocalModelRow,
} from "../state/local-models.js";
import { pendingNote, pickLocalRow, preloadBusy, preloadError } from "../state/model-choice.js";

const { t } = useT();

/**
 * The three role words, as FUNCTIONS for the reason `brainTiers()` is one: a const would be built
 * when this module is imported, which is before any translation has landed.
 */
const ROLE_WORD: Record<ModelRole, () => string> = {
  agent: () => t("agent"),
  vision: () => t("vision"),
  chat: () => t("chat"),
};

/**
 * THE ROWS THIS LIST DRAWS — the list, or the one row a deploy with no weights still has.
 *
 */
const shownRows = shownLocalRows;

/** "Try once more" — the press that puts a twice-crashed row back in play. Never automatic. */
function tryOnceMore(id: string): void {
  void retryCrashedRow(id);
}

const removing = ref<string | null>(null);
function removeRow(entry: LocalModelRow): void {
  if (removing.value) return;
  removing.value = entry.row.id;
  void forgetLocalRow(entry.row).finally(() => (removing.value = null));
}
</script>

<template>
  <div class="text-[12px]">
    <div class="flex items-center justify-between mt-2 mb-1.5">
      <span class="ia-label font-pixel">{{ t("local models") }}</span>
      <button
        type="button"
        class="text-[10px] text-[var(--color-ink-dim)] hover:text-[var(--color-ink)]"
        :disabled="localRowsBusy"
        @click="loadLocalRows(true)"
      >
        {{ localRowsBusy ? t("checking…") : t("refresh") }}
      </button>
    </div>

    <!-- THE MEMORY GATE'S SENTENCE (2026-09-12), and it comes FIRST — before "this deployment serves
         no weights", which is a true sentence about a deploy and the wrong answer to a person whose
         device is the thing being refused. An iPhone's tab is killed far below what the phone has,
         and the only row `hosts` offers a phone needs about twice its 0.67 GB at the peak, so this
         device is offered nothing and is told where to go instead of being handed a download that
         ends in "A problem repeatedly occurred". -->
    <p v-if="localGate === 'ios'" class="text-[11px] text-[var(--color-amber)] leading-relaxed">
      {{ t("No local brain fits an iPhone's memory yet. Use a stronger brain, your own keys, or 00 on your Mac.") }}
    </p>
    <p v-else-if="localGate === 'phone'" class="text-[11px] text-[var(--color-amber)] leading-relaxed">
      {{ t("No local brain fits this phone's memory yet. Use a stronger brain, your own keys, or 00 on your Mac.") }}
    </p>
    <template v-else>
      <!-- ONE ROW IS STILL A CARD. This deploy serves no weights of its own, so
           the only local brain is the router's web-llm fallthrough — and it is DRAWN, below, by the
           same loop that draws seven of them. All this line does now is say why the list is short;
           it used to BE the list, which is the thing that was wrong with it. -->
      <p v-if="fallthroughLocalRow" class="text-[11px] text-[var(--color-amber)] leading-relaxed mb-1.5">
        {{ t("This deployment serves no model weights of its own, so there is one local brain.") }}
      </p>
      <p v-else-if="localHost === 'browser-phone'" class="text-[11px] text-[var(--color-ink-dim)] leading-relaxed mb-1.5">
        {{ t("These are the models that fit a phone. Bigger ones are offered on a computer.") }}
      </p>
      <!-- The catalogue's own chatter — hushed while the fallthrough card is the list, because a
           deploy with no mirror has nothing to say about the mirror being unreachable. -->
      <p v-if="localRowsError && !fallthroughLocalRow" class="text-[11px] text-[var(--color-red)]">{{ localRowsError }}</p>
      <p v-else-if="localCatalogSource === 'offline' && !fallthroughLocalRow" class="text-[11px] text-[var(--color-amber)]">
        {{ t("The model list could not be reached, so these are the ones this app was built knowing.") }}
      </p>
      <p v-else-if="localRowsBusy && !shownRows.length" class="text-[11px] text-[var(--color-ink-dim)]">
        {{ t("Asking the mirror what it serves…") }}
      </p>

      <div class="space-y-1.5">
        <button
          v-for="entry in shownRows"
          :key="entry.row.id"
          type="button"
          class="w-full text-left px-2.5 py-2 rounded-lg border"
          :class="
            entry.selected
              ? 'border-[var(--color-phosphor)] bg-[color-mix(in_srgb,var(--color-phosphor)_8%,transparent)]'
              : 'border-[var(--color-line)] hover:bg-[var(--color-panel-2)]'
          "
          @click="pickLocalRow(entry.row)"
        >
          <div class="flex items-center gap-1.5 flex-wrap">
            <span class="text-[12px] font-medium">{{ entry.row.label }}</span>
            <TablerIcon v-if="entry.selected" name="check" :size="12" class="text-[var(--color-phosphor)]" />
            <span class="text-[11px] text-[var(--color-ink-dim)]">{{ entry.size }}</span>
            <!-- WHAT IT COSTS, beside what it weighs (2026-09-18). Every other brain's rows name a
                 price per million tokens, and the honest price of a model running on this device's
                 own GPU is nothing: the only thing it costs is the download beside this word. -->
            <span class="text-[10px] px-1 rounded bg-[var(--color-line)] text-[var(--color-ink-dim)]">{{ t("free") }}</span>
            <!-- WHAT THE ROW IS GOOD FOR (2026-09-17). `small` and `strong` are a size tier, and a
                 size is not what a person choosing a brain is choosing: `agent` calls tools the way
                 its own template asks and can therefore do the work, `vision` can be shown a
                 picture, `chat` can talk. Marked rather than merely worded for `agent`, because it
                 is the one that decides whether the agent loop works at all. -->
            <span
              class="text-[10px] px-1 rounded"
              :class="
                entry.role === 'agent'
                  ? 'bg-[color-mix(in_srgb,var(--color-phosphor)_20%,transparent)] text-[var(--color-phosphor)]'
                  : 'bg-[var(--color-line)]'
              "
            >
              {{ ROLE_WORD[entry.role]() }}
            </span>
            <!-- A row that acts AND sees keeps both facts; a `vision` row already said it above. -->
            <span v-if="entry.vision && entry.role !== 'vision'" class="text-[10px] px-1 rounded bg-[var(--color-line)]">{{ t("vision") }}</span>
            <!-- WHICH RUNTIME LOADS IT (2026-09-13). Three of them reach this list now and they do
                 not behave alike — an ONNX row is refused on Safari, a web-llm download reports no
                 byte count — so the row says which one it is. A product name, not a translated word;
                 see `LocalModelRow.runtimeTag`. -->
            <span class="text-[10px] px-1 rounded bg-[var(--color-line)] text-[var(--color-ink-dim)]">{{ entry.runtimeTag }}</span>
            <!-- `phoneTrial`: offered, and honest that it is a try. The line under the row is the
                 whole of what that means; this is the mark that makes it findable. -->
            <span v-if="entry.trial" class="text-[10px] px-1 rounded bg-[color-mix(in_srgb,var(--color-amber)_20%,transparent)] text-[var(--color-amber)]">{{ t("trial") }}</span>
            <span v-if="entry.downloaded" class="text-[10px] text-[var(--color-phosphor)]">{{ t("on this device") }}</span>
          </div>
          <!-- What a trial actually costs, said before the download rather than after the crash: the
               row fits the budget on paper, no page can check a phone's real ceiling, and the latch
               of 2026-09-12 is what stops a second visit walking into the same load. -->
          <div v-if="entry.trial" class="text-[11px] text-[var(--color-amber)] mt-0.5">
            {{ t("On a phone this one is a trial: it may not fit. If the tab closes, it will not be loaded again by itself.") }}
          </div>
          <!-- A row that is here only because this person chose it before it was withdrawn
               (`hidden`, 2026-09-12). It still runs, and the line is what tells them it is a dead end
               rather than leaving them to wonder why nobody else has it. -->
          <div v-if="entry.retired" class="text-[11px] text-[var(--color-amber)] mt-0.5">{{ t("No longer offered — pick another") }}</div>
          <!-- Twice is the end of automatic (2026-09-12): loading this row killed the tab, the tab
               came back, it killed it again. Nothing loads or resumes it now without this press. -->
          <div v-if="entry.crashed" class="text-[11px] text-[var(--color-red)] mt-0.5">
            {{ t("Loading this model crashed this browser twice, so it is no longer loaded automatically.") }}
            <button type="button" class="underline ml-1" @click.stop="tryOnceMore(entry.row.id)">{{ t("Try once more") }}</button>
          </div>
          <!-- The runtime's own caveat, from the package's row: why this one sees pictures and what
               that costs, or (since 2026-09-13) that Llama 3.2 1B's window is too narrow for a long
               first message. Only the rows that carry a `note` show a line at all. -->
          <div v-if="entry.runtimeNote" class="text-[11px] text-[var(--color-amber)] mt-0.5">{{ entry.runtimeNote }}</div>
          <div v-if="entry.downloaded || entry.retired || entry.crashed" class="text-[11px] mt-0.5">
            <button
              type="button"
              class="underline text-[var(--color-ink-dim)] hover:text-[var(--color-ink)] disabled:opacity-50"
              :disabled="removing !== null"
              @click.stop="removeRow(entry)"
            >
              {{ removing === entry.row.id ? t("Removing…") : t("Remove from this device") }}
            </button>
          </div>
          <div class="text-[11px] text-[var(--color-ink-dim)] mt-0.5">
            <a class="underline" :href="entry.licenseUrl" target="_blank" rel="noopener" @click.stop>{{ entry.licenseName }}</a>
            <template v-if="entry.useRestrictionsUrl">
              ·
              <a class="underline" :href="entry.useRestrictionsUrl" target="_blank" rel="noopener" @click.stop>{{ t("use restrictions") }}</a>
            </template>
            <template v-if="entry.termsCopyUrl">
              ·
              <a class="underline" :href="entry.termsCopyUrl" target="_blank" rel="noopener" @click.stop>{{ t("copy") }}</a>
            </template>
            <span v-if="entry.estimated"> · {{ t("size estimated") }}</span>
            <template v-if="entry.attribution"> · {{ entry.attribution }}</template>
          </div>
        </button>
      </div>
      <!-- WHY THIS BROWSER'S LIST IS SHORTER (2026-09-13). ONNX Runtime Web's WebGPU backend leaks on
           WebKit 26 (onnxruntime#26827) and takes the tab with it, so the ONNX rows are withdrawn on
           desktop Safari and on every iOS browser. Said out loud, because a person comparing this
           screen with the one on their Chrome would otherwise think the list was broken. -->
      <p v-if="localOnnxBlocked" class="text-[11px] text-[var(--color-ink-dim)] leading-relaxed mt-1.5">
        {{ t("ONNX brains are off on Safari until WebKit's runtime bug is fixed.") }}
      </p>
      <!-- THE BRAIN THAT CANNOT FINISH THE SETUP, SAID BEFORE IT FAILS (2026-09-17). Writing its own
           identity file is a tool call, and a row on the prompt fallback may never make one: on
           Gemma 4 E2B it produces a call with no arguments and never a `write`. Two sentences,
           because a device with an `agent` row in the list has an answer on this screen and a device
           without one does not. -->
      <p v-if="localToolGap === 'weak'" class="text-[11px] text-[var(--color-amber)] leading-relaxed mt-1.5">
        {{ t("This brain chats, but it cannot call tools, so it cannot finish your agent's setup. Pick one marked agent.") }}
      </p>
      <p v-else-if="localToolGap === 'none'" class="text-[11px] text-[var(--color-amber)] leading-relaxed mt-1.5">
        {{ t("No local brain here can call tools, so finishing setup needs a cloud brain.") }}
      </p>
      <p v-if="pendingNote" class="text-[11px] text-[var(--color-ink-dim)] mt-1.5">{{ pendingNote }}.</p>
      <p v-if="preloadBusy" class="text-[11px] text-[var(--color-cyan)] mt-1.5">
        {{ t("Downloading — you can keep typing; the answer waits for it.") }}
      </p>
      <p v-if="preloadError" class="text-[11px] text-[var(--color-red)] mt-1.5">{{ preloadError }}</p>
    </template>
  </div>
</template>
