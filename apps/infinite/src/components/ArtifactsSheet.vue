<script setup lang="ts">
/**
 * SHARED FOR REVIEW, IN 00 MINI — the sheet the Files pane's share button opens: share the focused workspace file or folder as a copy people view and comment on, make
 * its link or invite people, and see the workspace's list with open-comment counts. Opening a row is a
 * new tab through the handoff.
 *
 * People view or comment from here: a level or preset is offered only when the server's lists name it
 * (`linkLevels`, `grantPresets`), and the Mini offers no edit access of its own. The link's expiry list is
 * the server's. Every anchor to an artifact carries rel="nofollow noreferrer noopener".
 *
 * A design canvas is listed with its own glyph and the words "Design canvas", and opens on the
 * collab page like every kind (the Mini renders none of them itself). A folder holding `canvas.json`
 * may be shared "as a design canvas" only while the workspace's config lists `canvas` as creatable.
 *
 * "Publish as website" sits on the artifact just shared and on each row, only where it can
 * succeed (`mayPublishKind`: the sites read answered, this person may publish, a kind a site serves).
 * It opens WebsitePublishSheet in this sheet's place (this one steps aside, so the two never stack).
 */
import { computed, onMounted, ref } from "vue";
import TablerIcon from "./TablerIcon.vue";
import WebsitePublishSheet from "./WebsitePublishSheet.vue";
import { useT } from "../i18n/vue.js";
import type { MiniArtifact } from "../lib/artifacts-api.js";
import {
  artifactKindGlyph,
  artifactRows,
  artifactsCanvasOn,
  artifactsConfigNow,
  hasCanvasLayout,
  invitePeople,
  makeLink,
  mayPublishKind,
  openArtifactTab,
  refreshArtifactList,
  refreshArtifactSites,
  shareFromWorkspace,
  sharedFromPath,
  updateFromWorkspace,
} from "../state/artifacts.js";

const props = defineProps<{ path?: string }>();
const emit = defineEmits<{ close: [] }>();
const { t, tn } = useT();

/** The rel every anchor to an artifact carries. */
const REL = "nofollow noreferrer noopener";

const rel = computed(() => (props.path ?? "").replace(/^workspace\/?/, ""));
const busy = ref(false);
const error = ref("");
const made = ref<{ id: string; url: string } | null>(null);
/** An artifact this browser already shared FROM this path: "Update shared copy" targets it and only it. */
const earlier = ref<string | null>(null);
const linkUrl = ref("");
const emails = ref("");
const perms = ref<"view" | "comment">("comment");
const level = ref<"read" | "comment">("comment");
const expiry = ref("7d");
const note = ref("");
const copied = ref("");
const canvasHere = ref(false);
const asCanvas = ref(false);
const canCanvas = computed(() => artifactsCanvasOn.value && canvasHere.value);

/** "Publish as website" is open for this artifact, in this sheet's place. */
const publishFor = ref<MiniArtifact | null>(null);
/** The artifact just shared, as the list knows it (its kind decides whether it may be published). */
const madeRow = computed(() => (made.value ? (artifactRows.value.find((r) => r.id === made.value?.id) ?? null) : null));

const cfg = computed(() => artifactsConfigNow.value);
const expiries = computed(() => cfg.value?.linkExpiryOptions ?? []);
/** The server's lists: a level or preset this sheet has words for is shown only when they name it. */
const levels = computed(() => cfg.value?.linkLevels ?? []);
const presets = computed(() => (cfg.value?.grantPresets ?? []).map((p) => p.id));

onMounted(() => {
  const def = cfg.value?.linkExpiryOptions?.find((o) => o.default);
  if (def) expiry.value = def.id;
  void refreshArtifactList().catch(() => undefined);
  void refreshArtifactSites();
  if (rel.value) void sharedFromPath(rel.value).then((id) => (earlier.value = id));
  if (rel.value) void hasCanvasLayout(rel.value).then((yes) => (canvasHere.value = yes));
});

async function act(fn: () => Promise<void>): Promise<void> {
  if (busy.value) return;
  busy.value = true;
  error.value = "";
  try {
    await fn();
  } catch (e) {
    error.value = (e as Error).message;
  } finally {
    busy.value = false;
  }
}

const share = () =>
  act(async () => {
    const r = await shareFromWorkspace({ path: rel.value, ...(asCanvas.value && canCanvas.value ? { as: "canvas" as const } : {}) });
    made.value = { id: r.artifactId, url: r.url };
    void refreshArtifactList().catch(() => undefined);
  });

const update = (id: string) =>
  act(async () => {
    const r = await updateFromWorkspace({ id, path: rel.value });
    note.value = `v${r.version}`;
  });

const link = () =>
  act(async () => {
    if (!made.value) return;
    linkUrl.value = await makeLink(made.value.id, level.value, expiry.value);
  });

const invite = () =>
  act(async () => {
    if (!made.value) return;
    const list = emails.value.split(/[\s,;]+/).map((e) => e.trim()).filter(Boolean);
    if (!list.length) return;
    const r = await invitePeople(made.value.id, list, perms.value);
    emails.value = "";
    note.value = r.skipped.length ? r.skipped.join(", ") : `✓ ${r.invited}`;
  });

function open(id: string): void {
  void openArtifactTab(id).catch((e: Error) => (error.value = e.message));
}

async function copy(what: string, text: string): Promise<void> {
  try {
    await navigator.clipboard.writeText(text);
    copied.value = what;
    setTimeout(() => (copied.value = ""), 1500);
  } catch {
    /* the text is on screen to copy by hand */
  }
}
</script>

<template>
  <Teleport to="body">
    <div
      v-show="!publishFor"
      class="fixed inset-0 z-[70] flex items-end sm:items-center justify-center p-0 sm:p-6"
      style="background: rgba(0, 0, 0, 0.55)"
      @mousedown.self="emit('close')"
      @keydown.esc="emit('close')"
    >
      <div class="ia-float ia-rise w-full max-w-md max-h-[85vh] overflow-y-auto p-4 space-y-3 rounded-b-none sm:rounded-2xl" role="dialog" aria-modal="true">
        <div class="flex items-center gap-2">
          <TablerIcon name="user-share" :size="14" />
          <span class="ia-label font-pixel flex-1">{{ t("Shared for review") }}</span>
          <button type="button" class="ia-btn ia-btn-ghost w-7 h-7" :title="t('Close')" @click="emit('close')">
            <TablerIcon name="x" :size="12" />
          </button>
        </div>

        <section v-if="rel" class="space-y-2">
          <p class="text-[12px] text-[var(--color-ink-dim)] leading-relaxed">
            {{ t("Share {path} as a copy people can view and comment on. Later edits stay here until you update it.", { path: rel }) }}
          </p>
          <label v-if="!made && canCanvas" class="flex items-center gap-1.5 text-[11px] text-[var(--color-ink-dim)]">
            <input v-model="asCanvas" type="checkbox" />
            <TablerIcon name="artboard" :size="11" />
            {{ t("Share as a design canvas") }}
          </label>
          <div v-if="!made" class="flex gap-2">
            <button type="button" class="ia-btn" :disabled="busy || cfg?.paused" @click="share">{{ t("Make a shared copy") }}</button>
            <button v-if="earlier" type="button" class="ia-btn ia-btn-ghost" :disabled="busy || cfg?.paused" @click="update(earlier)">{{ t("Update shared copy") }}</button>
          </div>
          <template v-else>
            <div class="flex items-center gap-2">
              <a :href="made.url" target="_blank" :rel="REL" class="font-mono text-[11px] break-all flex-1" @click.prevent="open(made.id)">{{ made.url }}</a>
              <button type="button" class="ia-btn ia-btn-ghost h-7 px-2 text-[11px]" @click="copy('page', made.url)">
                {{ copied === "page" ? t("Copied") : t("Copy link") }}
              </button>
            </div>
            <button v-if="madeRow && mayPublishKind(madeRow.kind)" type="button" class="ia-btn ia-btn-ghost h-7 px-2 text-[11px] inline-flex items-center gap-1" @click="publishFor = madeRow">
              <TablerIcon name="world" :size="11" />{{ t("Publish as website") }}
            </button>
            <div class="flex items-center gap-1.5 flex-wrap">
              <select v-model="level" class="ia-input h-7 text-[11px]">
                <option v-if="levels.includes('read')" value="read">{{ t("can view") }}</option>
                <option v-if="levels.includes('comment')" value="comment">{{ t("can comment") }}</option>
              </select>
              <select v-model="expiry" class="ia-input h-7 text-[11px]">
                <option v-for="o in expiries" :key="o.id" :value="o.id">{{ o.id }}</option>
              </select>
              <button type="button" class="ia-btn h-7 text-[11px]" :disabled="busy || cfg?.paused" @click="link">{{ t("Make a link people sign in with") }}</button>
            </div>
            <div v-if="linkUrl" class="space-y-1">
              <div class="font-mono text-[11px] break-all">{{ linkUrl }}</div>
              <button type="button" class="ia-btn ia-btn-ghost h-7 px-2 text-[11px]" @click="copy('link', linkUrl)">
                {{ copied === "link" ? t("Copied") : t("Copy link") }}
              </button>
              <span class="text-[11px] text-[var(--color-ink-dim)]">{{ t("Shown once. Copy it now.") }}</span>
            </div>
            <div class="flex items-center gap-1.5">
              <input v-model="emails" class="ia-input h-7 flex-1 min-w-0 text-[11px]" :placeholder="t('Invite by email')" @keydown.enter="invite" />
              <select v-model="perms" class="ia-input h-7 text-[11px]">
                <option v-if="presets.includes('view')" value="view">{{ t("can view") }}</option>
                <option v-if="presets.includes('comment')" value="comment">{{ t("can comment") }}</option>
              </select>
              <button type="button" class="ia-btn h-7 text-[11px]" :disabled="busy || !emails.trim() || cfg?.paused" @click="invite">{{ t("Invite") }}</button>
            </div>
          </template>
        </section>

        <section class="space-y-1 pt-2 border-t border-[var(--color-line)]">
          <p v-if="!artifactRows.length" class="text-[12px] text-[var(--color-ink-dim)]">{{ t("Nothing shared yet.") }}</p>
          <div v-for="r in artifactRows" :key="r.id" class="flex items-center gap-2 text-[12px]">
            <TablerIcon :name="artifactKindGlyph(r.kind)" :size="12" class="shrink-0" />
            <a :href="r.url" target="_blank" :rel="REL" class="truncate flex-1" @click.prevent="open(r.id)">{{ r.title || r.id }}</a>
            <span v-if="r.kind === 'canvas'" class="shrink-0 text-[11px] text-[var(--color-ink-dim)]">{{ t("Design canvas") }}</span>
            <span v-if="r.openComments" class="shrink-0 text-[11px] text-[var(--color-ink-dim)]">{{ tn(r.openComments, "{n} open comment", "{n} open comments", { n: r.openComments }) }}</span>
            <button v-if="mayPublishKind(r.kind)" type="button" class="ia-btn ia-btn-ghost w-6 h-6" :title="t('Publish as website')" @click="publishFor = r">
              <TablerIcon name="world" :size="11" />
            </button>
            <button type="button" class="ia-btn ia-btn-ghost w-6 h-6" :title="t('Open')" @click="open(r.id)">
              <TablerIcon name="external-link" :size="11" />
            </button>
          </div>
        </section>

        <p v-if="note" class="text-[11px] text-[var(--color-ink-dim)]">{{ note }}</p>
        <p v-if="error" class="text-[11px] text-[var(--color-red)]">{{ error }}</p>
      </div>
    </div>
  </Teleport>
  <WebsitePublishSheet v-if="publishFor" :artifact="publishFor" @close="publishFor = null" />
</template>
