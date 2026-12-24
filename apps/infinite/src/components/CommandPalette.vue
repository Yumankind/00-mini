<script setup lang="ts">
/**
 * ⌘K — every door in the app, reachable without finding it.
 *
 * It holds the commands the sidebar holds AND the workspace's files, because the two questions a
 * person asks a palette are "do the thing" and "open that file", and answering only the first is
 * how a palette becomes a menu with extra steps. The matching is `lib/palette.ts` (subsequence, so
 * `idx` finds `index.html`); this is the list, the keys and the actions.
 *
 * Escape closes it, as Escape closes every overlay in this app.
 *
 * IT ASKS FOR THE FILES ITSELF (QA 2026-09-11, G2). `refreshFiles()` used to be called only by the
 * two panes that DRAW a tree, so on a fresh load ⌘K searched an empty array and answered "Nothing
 * matches" under a placeholder promising files. A palette that searches the workspace is a reader of
 * the tree like any other, so it asks for one when it opens — `ensureFiles()`, which walks only when
 * the tree is empty or old — and says "Reading your files…" until it has them rather than reporting
 * an absence it has not finished checking.
 */
import { computed, nextTick, ref, watch } from "vue";
import TablerIcon from "./TablerIcon.vue";
import { useT } from "../i18n/vue.js";
import { rankItems, stepIndex, type PaletteItem } from "../lib/palette.js";
import { contactLine } from "../lib/inbox.js";
import { filesUnder } from "../lib/files-tree.js";
import { registryConversations } from "../state/registry.js";
import { ensureFiles, fileTree, filesLoading, openFile } from "../state/files.js";
import { startNewSession } from "../state/conversation.js";
import { openChip } from "../state/model-choice.js";
import { wantNewTask } from "../state/tasks.js";
import { applyTheme, nextTheme, themeChoice } from "../state/install.js";
import { openWorkspace, setPower, workspaceOpen } from "../state/layout.js";
import { lockNow, vaultState } from "../state/vault.js";

const { t } = useT();

const props = defineProps<{ open: boolean }>();
const emit = defineEmits<{
  (e: "close"): void;
  (e: "go", pane: "chat" | "settings" | "appearance" | "inbox" | "vault" | "move" | "tasks"): void;
  /** A visitor's conversation, opened in the thread column. */
  (e: "conversation", deviceId: string): void;
  /**
   * Replay the Code tour (`src/tour/tour.ts`).
   *
   * It is a COMMAND and not a destination because the tour is a modal over whatever is on screen,
   * and because it is otherwise shown once per browser: the palette is the one door back to it, which
   * is what lets the tour be shown once without being lost for ever.
   */
  (e: "tour"): void;
}>();

const query = ref("");
const cursor = ref(0);
const field = ref<HTMLInputElement | null>(null);

interface Command extends PaletteItem {
  run: () => void;
}

const commands = computed<Command[]>(() => {
  const list: Command[] = [
    {
      id: "new",
      label: t("New thread"),
      section: t("Thread"),
      icon: "message-plus",
      run: () => {
        startNewSession();
        emit("go", "chat");
      },
    },
    {
      id: "model",
      label: t("Choose the brain that answers"),
      section: t("Thread"),
      icon: "brain",
      run: () => {
        emit("go", "chat");
        void nextTick(() => openChip());
      },
    },
    {
      id: "tasks",
      label: t("Tasks: what you owe and what your agent owes"),
      section: t("Tasks"),
      icon: "checklist",
      run: () => emit("go", "tasks"),
    },
    {
      id: "new-task",
      label: t("New task"),
      section: t("Tasks"),
      icon: "plus",
      // The FORM is the pane's, and the flag is how a palette asks for it: the pane is not mounted yet,
      // so there is nothing here to call `openNewTask` on (`state/tasks.ts`, `wantNewTask`).
      run: () => {
        wantNewTask();
        emit("go", "tasks");
      },
    },
    {
      id: "workspace",
      label: workspaceOpen.value ? t("Hide the workspace") : t("Show the workspace"),
      section: t("Workspace"),
      icon: "layout-columns",
      run: () => setPower(!workspaceOpen.value),
    },
    { id: "files", label: t("Open Files"), section: t("Workspace"), icon: "folder", run: () => openWorkspace("files") },
    { id: "git", label: t("Open Git"), section: t("Workspace"), icon: "history", run: () => openWorkspace("git") },
    { id: "terminal", label: t("Open the terminal"), section: t("Workspace"), icon: "terminal-2", run: () => openWorkspace("terminal") },
    { id: "preview", label: t("Open the preview"), section: t("Workspace"), icon: "world", run: () => openWorkspace("preview") },
    {
      id: "theme",
      label: t("Theme: {from} → {to}", { from: themeChoice.value, to: nextTheme(themeChoice.value) }),
      section: t("App"),
      icon: "sun",
      run: () => applyTheme(nextTheme(themeChoice.value)),
    },
    {
      id: "appearance",
      label: t("Looks: the agent's face, name and language"),
      section: t("App"),
      icon: "mood-smile",
      run: () => emit("go", "appearance"),
    },
    { id: "connections", label: t("Connections"), section: t("App"), icon: "plug-connected", run: () => emit("go", "settings") },
    {
      id: "inbox",
      label: t("Inbox: what visitors sent your agent"),
      section: t("App"),
      icon: "inbox",
      run: () => emit("go", "inbox"),
    },
    {
      id: "tour",
      label: t("Show the tour"),
      section: t("App"),
      // An existing glyph: `TablerIcon` inlines path data copied verbatim from @tabler/icons and the
      // house rule is that a new one is FETCHED, never written from memory. A tour is a thing you
      // play, and `player-play` is already in the set.
      icon: "player-play",
      run: () => emit("tour"),
    },
    { id: "vault", label: t("Vault"), section: t("App"), icon: "lock", run: () => emit("go", "vault") },
    { id: "move", label: t("Move & backup"), section: t("App"), icon: "device-laptop", run: () => emit("go", "move") },
  ];
  if (vaultState.value.unlocked) {
    list.push({ id: "lock", label: t("Lock the vault now"), section: t("App"), icon: "lock", run: () => void lockNow() });
  }
  return list;
});

const conversations = computed<Command[]>(() => {
  if (!query.value.trim()) return [];
  return registryConversations.value.slice(0, 200).map((c) => {
    const contact = contactLine(c.contact);
    return {
      id: `conversation:${c.deviceId}`,
      label: t("Website: {title}", { title: c.title }) + (contact ? ` · ${contact}` : c.origin ? ` · ${c.origin}` : ""),
      section: t("Website"),
      icon: "inbox",
      run: () => emit("conversation", c.deviceId),
    };
  });
});

/** Files are only worth listing once something has been typed: the whole tree is not a menu. */
const files = computed<Command[]>(() => {
  if (!query.value.trim()) return [];
  return fileTree.value
    .flatMap((node) => filesUnder(node))
    .slice(0, 400)
    .map((path) => ({
      id: `file:${path}`,
      label: path,
      section: t("File"),
      icon: "file-text",
      run: () => {
        void openFile(path);
        openWorkspace("editor");
        emit("go", "chat");
      },
    }));
});

const results = computed(() =>
  rankItems<Command>([...commands.value, ...conversations.value, ...files.value], query.value).slice(0, 40),
);
/** A typed query with the walk still running is not "nothing matches" — it is "not yet". */
const stillReading = computed(() => Boolean(query.value.trim()) && filesLoading.value && !fileTree.value.length);

watch(
  () => props.open,
  async (open) => {
    if (!open) return;
    query.value = "";
    cursor.value = 0;
    // Started, not awaited: the field must take a keystroke while the workspace is being walked.
    void ensureFiles();
    await nextTick();
    field.value?.focus();
  },
);
watch(results, () => {
  cursor.value = 0;
});

function choose(item: Command | undefined): void {
  if (!item) return;
  emit("close");
  item.run();
}

function onKeydown(event: KeyboardEvent): void {
  if (event.key === "Escape") {
    event.preventDefault();
    emit("close");
    return;
  }
  if (event.key === "ArrowDown" || (event.key === "n" && event.ctrlKey)) {
    event.preventDefault();
    cursor.value = stepIndex(cursor.value, 1, results.value.length);
    return;
  }
  if (event.key === "ArrowUp" || (event.key === "p" && event.ctrlKey)) {
    event.preventDefault();
    cursor.value = stepIndex(cursor.value, -1, results.value.length);
    return;
  }
  if (event.key === "Enter") {
    event.preventDefault();
    choose(results.value[cursor.value]);
  }
}
</script>

<template>
  <div
    v-if="open"
    class="fixed inset-0 z-[60] flex items-start justify-center px-4 pt-[12vh]"
    style="background: rgba(0, 0, 0, 0.45)"
    @click.self="emit('close')"
  >
    <div class="ia-float w-full max-w-lg overflow-hidden ia-rise" role="dialog" :aria-label="t('Commands')">
      <div class="flex items-center gap-2 px-3.5 h-12 border-b border-[var(--color-line)]">
        <TablerIcon name="search" :size="15" class="text-[var(--color-ink-faint)] shrink-0" />
        <input
          ref="field"
          v-model="query"
          type="text"
          class="flex-1 bg-transparent border-0 outline-none text-[14px] text-[var(--color-ink)] placeholder:text-[var(--color-ink-faint)] min-w-0"
          :placeholder="t('Search commands and files…')"
          @keydown="onKeydown"
        />
        <kbd class="text-[10px] text-[var(--color-ink-faint)] border border-[var(--color-line)] rounded px-1.5 py-0.5">esc</kbd>
      </div>

      <div class="max-h-[52vh] ia-scroll py-1.5">
        <p v-if="stillReading" class="px-3.5 py-4 text-[12.5px] text-[var(--color-ink-faint)] ia-pulse">
          {{ t("Reading your files…") }}
        </p>
        <p v-else-if="!results.length" class="px-3.5 py-4 text-[12.5px] text-[var(--color-ink-faint)]">
          {{ t("Nothing matches “{query}”.", { query }) }}
        </p>
        <button
          v-for="(item, index) in results"
          :key="item.id"
          type="button"
          class="w-full flex items-center gap-2.5 px-3.5 py-2 text-left transition-colors"
          :class="index === cursor ? 'bg-[var(--color-panel-2)]' : 'hover:bg-[var(--color-panel)]'"
          @mousemove="cursor = index"
          @click="choose(item)"
        >
          <TablerIcon :name="item.icon ?? 'chevron-right'" :size="14" class="shrink-0 text-[var(--color-ink-faint)]" />
          <span class="text-[13px] truncate" :class="item.section === t('File') ? 'font-mono text-[12px]' : ''">
            {{ item.label }}
          </span>
          <span class="ml-auto text-[11px] text-[var(--color-ink-faint)] shrink-0">{{ item.section }}</span>
        </button>
      </div>
    </div>
  </div>
</template>
