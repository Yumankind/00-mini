<script setup lang="ts">
/**
 * The minimal flow the Mac's publish sheet has at its core: choose one of the workspace's websites, or
 * (the owner) claim a new free address with a live availability check; choose the version (the newest
 * by default); publish; the live address with Copy. The Mini publishes DIRECTLY on its session JWT
 * (state/artifacts.ts `publishArtifactToSite`). Rollback, domains and history stay on the Mac and the
 * console.
 *
 * WHAT IT NEVER CARRIES: a price, a product, an interval, a name rule, a reserved name or a refusal
 * sentence. A refusal is shown as the server's `error`; the sheet branches only on the code
 * (`site_serves_other` asks "Replace?", `hosting_required` offers the console to the owner).
 */
import { computed, onMounted, onUnmounted, ref } from "vue";
import { nameChecker, siteAddress, type SiteNameCheck } from "@00/shared";
import TablerIcon from "./TablerIcon.vue";
import { useT } from "../i18n/vue.js";
import type { MiniArtifact, MiniSite } from "../lib/artifacts-api.js";
import {
  PublishRefusal,
  artifactSitesNow,
  checkSiteAddress,
  claimSiteAddress,
  publishArtifactToSite,
  refreshArtifactSites,
  siteHostingUrl,
} from "../state/artifacts.js";

const props = defineProps<{ artifact: MiniArtifact }>();
const emit = defineEmits<{ close: [] }>();
const { t } = useT();

const REL = "nofollow noreferrer noopener";

const busy = ref(false);
const error = ref("");
const chosen = ref("");
const version = ref<number | null>(props.artifact.headVersion || null);
const newName = ref("");
const nameResult = ref<SiteNameCheck | null>(null);
/** The address just published to. */
const live = ref<MiniSite | null>(null);
/** `hosting_required` for the owner: the console page that sets hosting up for that site. */
const hostingUrl = ref("");
const copied = ref(false);

const read = computed(() => artifactSitesNow.value);
const sites = computed(() => read.value?.sites ?? []);
const isOwner = computed(() => read.value?.you.isOwner === true);

const checker = nameChecker(
  (name) => checkSiteAddress(name),
  (r) => (nameResult.value = r),
);

function showing(s: MiniSite): string {
  if (s.liveVersion === null || !s.sourceArtifactId) return "";
  return s.sourceArtifactId === props.artifact.id ? t("shows this artifact") : t("shows another artifact");
}

function pickDefault(): void {
  if (chosen.value && sites.value.some((s) => s.siteId === chosen.value)) return;
  const here = sites.value.find((s) => s.sourceArtifactId === props.artifact.id);
  chosen.value = (here ?? sites.value[0])?.siteId ?? "";
}

onMounted(async () => {
  if (!read.value) await refreshArtifactSites();
  pickDefault();
});
onUnmounted(() => checker.cancel());

async function act(fn: () => Promise<void>): Promise<void> {
  if (busy.value) return;
  busy.value = true;
  error.value = "";
  hostingUrl.value = "";
  try {
    await fn();
  } catch (e) {
    error.value = (e as Error).message;
  } finally {
    busy.value = false;
  }
}

async function send(site: MiniSite, replace: boolean): Promise<void> {
  const versionN = version.value && version.value > 0 ? version.value : undefined;
  try {
    live.value = (await publishArtifactToSite(props.artifact.id, site.siteId, { versionN, replace })) ?? site;
  } catch (e) {
    if (e instanceof PublishRefusal && e.code === "site_serves_other" && !replace) {
      if (window.confirm(t("{address} shows another artifact. Replace it?", { address: siteAddress(site) }))) return send(site, true);
      return;
    }
    if (e instanceof PublishRefusal && e.code === "hosting_required" && e.owner) hostingUrl.value = siteHostingUrl(site.siteId);
    throw e;
  }
}

const publish = () =>
  act(async () => {
    const site = sites.value.find((s) => s.siteId === chosen.value);
    if (!site) return;
    live.value = null;
    await send(site, false);
  });

const claim = () =>
  act(async () => {
    const name = newName.value.trim().toLowerCase();
    if (!name) return;
    const site = await claimSiteAddress(name);
    chosen.value = site.siteId;
    newName.value = "";
    nameResult.value = null;
  });

async function copy(text: string): Promise<void> {
  try {
    await navigator.clipboard.writeText(text);
    copied.value = true;
    setTimeout(() => (copied.value = false), 1500);
  } catch {
    /* the address is on screen to copy by hand */
  }
}
</script>

<template>
  <Teleport to="body">
    <div
      class="fixed inset-0 z-[70] flex items-end sm:items-center justify-center p-0 sm:p-6"
      style="background: rgba(0, 0, 0, 0.55)"
      @mousedown.self="emit('close')"
      @keydown.esc="emit('close')"
    >
      <div class="ia-float ia-rise w-full max-w-md max-h-[85vh] overflow-y-auto p-4 space-y-3 rounded-b-none sm:rounded-2xl" role="dialog" aria-modal="true">
        <div class="flex items-center gap-2">
          <TablerIcon name="world" :size="14" />
          <span class="ia-label font-pixel flex-1 truncate">{{ t("Publish as website") }}</span>
          <button type="button" class="ia-btn ia-btn-ghost w-7 h-7" :title="t('Close')" @click="emit('close')">
            <TablerIcon name="x" :size="12" />
          </button>
        </div>
        <p class="text-[12px] text-[var(--color-ink-dim)] leading-relaxed">
          {{ t("Puts a copy on a website anyone can open. Later edits stay here until you publish again.") }}
        </p>

        <p v-if="!sites.length" class="text-[12px] text-[var(--color-ink-dim)]">
          {{ isOwner ? t("No website yet. Claim a free address below.") : t("No website yet. The workspace owner creates them.") }}
        </p>
        <div v-else class="space-y-1">
          <label v-for="s in sites" :key="s.siteId" class="flex items-center gap-2 text-[12px]">
            <input v-model="chosen" type="radio" name="website" :value="s.siteId" />
            <span class="font-mono truncate flex-1">{{ siteAddress(s) }}</span>
            <span v-if="showing(s)" class="shrink-0 text-[11px] text-[var(--color-ink-dim)]">{{ showing(s) }}</span>
          </label>
          <div class="flex items-center gap-2 pt-1">
            <label class="text-[11px] text-[var(--color-ink-dim)]">{{ t("Version") }}</label>
            <input
              v-model.number="version"
              type="number"
              min="1"
              :max="props.artifact.headVersion || undefined"
              class="ia-input h-7 w-20 text-[11px]"
            />
            <span class="flex-1"></span>
            <button type="button" class="ia-btn h-7 text-[11px]" :disabled="busy || !chosen" @click="publish">{{ t("Publish") }}</button>
          </div>
        </div>

        <div v-if="isOwner" class="space-y-1 pt-2 border-t border-[var(--color-line)]">
          <span class="ia-label font-pixel">{{ t("New address") }}</span>
          <div class="flex items-center gap-1.5">
            <input
              v-model="newName"
              maxlength="63"
              autocomplete="off"
              spellcheck="false"
              class="ia-input h-7 flex-1 min-w-0 text-[11px] font-mono"
              @input="checker.input(newName)"
            />
            <span v-if="read?.domain" class="shrink-0 font-mono text-[11px] text-[var(--color-ink-dim)]">.{{ read.domain }}</span>
            <button type="button" class="ia-btn h-7 text-[11px]" :disabled="busy || nameResult?.available !== true" @click="claim">{{ t("Claim") }}</button>
          </div>
          <p v-if="nameResult?.available" class="text-[11px] text-[var(--color-ink-dim)]">{{ t("{host} is available", { host: nameResult.host ?? nameResult.name }) }}</p>
          <p v-else-if="nameResult?.error" class="text-[11px] text-[var(--color-ink-dim)]">{{ nameResult.error }}</p>
        </div>

        <div v-if="live?.url" class="space-y-1 pt-2 border-t border-[var(--color-line)]">
          <div class="flex items-center gap-2">
            <a :href="live.url" target="_blank" :rel="REL" class="font-mono text-[11px] break-all flex-1">{{ live.url }}</a>
            <button type="button" class="ia-btn ia-btn-ghost h-7 px-2 text-[11px]" @click="copy(live.url)">{{ copied ? t("Copied") : t("Copy link") }}</button>
          </div>
        </div>

        <p v-if="error" class="text-[11px] text-[var(--color-red)]">{{ error }}</p>
        <a v-if="hostingUrl" :href="hostingUrl" target="_blank" rel="noopener noreferrer" class="ia-btn h-7 text-[11px] inline-flex items-center">
          {{ t("Set up hosting in the console") }}
        </a>
      </div>
    </div>
  </Teleport>
</template>
