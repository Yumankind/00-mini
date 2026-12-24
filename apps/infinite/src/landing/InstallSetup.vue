<script setup lang="ts">
/**
 * THE SETUP JOURNEY: three steps that end on the tag.
 *
 * *"when setting up the mini for websites, the settings of the public agent should be asked before
 * copying the embedded (or just with minimal settings) - promote to use a smarter cloud LLM brain,
 * user journey, stats, etc by connecting to a overblast workspace - then whats happening in the
 * website can be seen in a connected 00 mini app, or in the mac os app; the free version should be
 * the most simple version"*.
 *
 * ── THREE THINGS THIS COMPONENT MUST NOT DO, AND DOES NOT ──────────────────────────────────────
 *
 *  1. **It never gates the snippet.** Step 3 is open from the first frame, the copy button works the
 *     moment the mint lands, and steps 1 and 2 can be walked past without a keystroke. The one thing
 *     that ever disables the copy is the mint not having run yet, which is the rule `#install` has
 *     always kept: `ia_….js` is not a ref any loader will take, and a person who pasted the
 *     placeholder would get silence on their own website with nothing to tell them why.
 *  2. **It never changes the tag.** The settings of step 1 live in the SITE FILE, which is a
 *     different document served from the person's own origin, so two people with two different
 *     answers copy the same string. That is the property the tests pin, and it is what makes the
 *     file safe to change afterwards: editing it never means pasting again.
 *  3. **It makes no call of its own.** The mint is offline (`registry/ref.ts`), the recommended brain
 *     is read off the shipped floor rather than fetched (`install-setup.ts::recommendedBrainName`),
 *     and the only network in here is the sign-in the person presses, which is the activation modal's
 *     own `startOverblastSignIn`. `refreshFacts` is asked once, when the state arrives, and on a page
 *     that boots no agent it answers "not signed in" without leaving the browser.
 *
 * ── AND IT IMPORTS NO STATE MODULE (2026-09-25) ────────────────────────────────────────────────
 *
 * The registry, the activation and the site-settings state all stand on the agent runtime, so they
 * are reached through `install-setup.ts::installState`, which is filled by ONE dynamic import when
 * `#install` nears the viewport (or at once, for `autoMint`). Until then every read below falls back
 * to exactly what the panel showed before the mint landed — the placeholder tag with the copy held
 * back, the offer to connect, no save door — and the moment the state arrives the same computeds
 * read the same refs they always read. `install-setup.ts` says why; the landing's entry pin says
 * that it stays this way.
 *
 * ── WHY STEP 2 IS A PANEL AND NOT A STEP OF A WIZARD ───────────────────────────────────────────
 *
 * Connecting a workspace is a promotion, and the ruling says the free version is the most simple
 * version. So it states what the free one already does beside what the connected one adds, offers
 * one button, and carries a link that continues without it. No price is named on this side: the
 * console's own page prices a workspace, and `plansPageUrl` is how a reader reaches it.
 *
 * ── THE WORDS ARE ENGLISH, AND THEY ARE OVERRIDABLE ────────────────────────────────────────────
 *
 * The landing is English on purpose. The copy therefore arrives from `install-setup.ts` as data, and a surface where
 * this is the PRODUCT speaking rather than marketing passes its own keyed sentences through `copy`,
 * the arrangement `ProvidersStrip.vue` already has for the `#anywhere` band.
 */
import { computed, onMounted, ref, watch } from "vue";
import TablerIcon from "../components/TablerIcon.vue";
import { PICKABLE_LANGUAGES } from "../i18n/languages.js";
import { consoleOrigin, plansPageUrl } from "../registry/overblast-link.js";
import {
  INSTALL_CONNECTED,
  INSTALL_COPY,
  INSTALL_FALLBACK,
  INSTALL_FREE,
  SITE_FILE_DOWNLOAD_NAME,
  defaultInstallSettings,
  filledInstallSettings,
  installSiteFile,
  installSiteFileText,
  installState,
  introLineFor,
  loadInstallState,
  managedSummary,
  recommendedBrainName,
  settingsFromSiteConfig,
  type InstallCopy,
  type InstallSettings,
} from "./install-setup.js";

/**
 * THE STATE, READ THROUGH THE LAZY SLOT. Each of these is the ref the component always read, once
 * `installState` has landed, and the value that ref holds before anything has been minted, signed in
 * or saved until then — so the first frame after the load is the first frame it always drew.
 */
const registry = computed(() => installState.value?.registry ?? null);
const activate = computed(() => installState.value?.activate ?? null);
const siteState = computed(() => installState.value?.siteSettings ?? null);
const readySnippet = computed(() => registry.value?.readySnippet.value ?? "");
const agentRef = computed(() => registry.value?.agentRef.value ?? null);
const linkPublicKey = computed(() => registry.value?.linkPublicKey.value ?? null);
const NOT_SIGNED_IN = { signedIn: false, workspaceId: null as string | null };
const activateFacts = computed(() => activate.value?.activateFacts.value ?? NOT_SIGNED_IN);

const props = defineProps<{
  /** Step 1's starting answers. Absent is the free version, which is every field unanswered. */
  initial?: Partial<InstallSettings>;
  /** Sentences to use instead of the landing's English, field by field. */
  copy?: Partial<InstallCopy>;
  /**
   * Mint on mount rather than waiting to be told.
   *
   * The `#install` band owns its own gate (a person who never scrolls to it never mints a key they
   * will not use), so it leaves this false and calls `loadRegistry` itself when the band is seen. A
   * panel somebody deliberately opened has no such question to ask.
   */
  autoMint?: boolean;
}>();

const words = computed<InstallCopy>(() => ({ ...INSTALL_COPY, ...(props.copy ?? {}) }));

const settings = ref<InstallSettings>({ ...defaultInstallSettings(), ...(props.initial ?? {}) });
const filled = computed(() => filledInstallSettings(settings.value));

/** The suggestion the website address makes, which is also what the file takes when the box is blank. */
const linePlaceholder = computed(() => introLineFor(settings.value.siteUrl) || INSTALL_FALLBACK.line);

/**
 * WHICH STEPS ARE OPEN. All three, from the first frame.
 *
 * `v-show` and not `v-if`, so a collapsed step is still in the document: a reader who collapsed step
 * 1 and used the browser's own find should still land in it, and the agent floating over this page
 * reads the DOM.
 */
const shown = ref<Record<number, boolean>>({ 1: true, 2: true, 3: true });
function toggle(step: number): void {
  shown.value = { ...shown.value, [step]: !shown.value[step] };
}

// ── step 2 ────────────────────────────────────────────────────────────────────────────────────

const recommended = recommendedBrainName();
// Before the state lands, the same rule `state/activate-brain.ts::activateHasConsole` is, read off the
// same function — so the button does not appear and then vanish on a deployment with no console.
const hasConsole = computed(() => activate.value?.activateHasConsole.value ?? consoleOrigin() !== "");
const connected = computed(() => activateFacts.value.signedIn && !!activateFacts.value.workspaceId);
const workspace = computed(() => activate.value?.activateWorkspaceName.value ?? "");
const brain = computed(() => activate.value?.activateChosenName.value || recommended);
const terms = computed(() => plansPageUrl(activateFacts.value.workspaceId));
const signingIn = ref(false);

async function connect(): Promise<void> {
  if (signingIn.value) return;
  signingIn.value = true;
  try {
    const state = await loadInstallState();
    await state.activate.startOverblastSignIn();
  } finally {
    signingIn.value = false;
  }
}

/** "Not now, keep it simple": the panel folds away and the tag is the next thing on the screen. */
function keepItSimple(): void {
  shown.value = { ...shown.value, 2: false, 3: true };
}

// ── step 3 ────────────────────────────────────────────────────────────────────────────────────

const origin = typeof location === "undefined" ? "https://mini.0-0.chat" : location.origin;
// `<\/script>` so the string cannot close this block.
const snippet = computed(() => readySnippet.value || `<script async src="${origin}/e/ia_….js"><\/script>`);
const minted = computed(() => !!readySnippet.value);

const copied = ref(false);
async function copySnippet(): Promise<void> {
  if (!minted.value) return;
  try {
    await navigator.clipboard.writeText(snippet.value);
    copied.value = true;
    setTimeout(() => (copied.value = false), 1600);
  } catch {
    /* the block is selectable either way */
  }
}

/**
 * ── THE SAVE ───────────────────────────────────────────────────────────────
 *
 * *"the settings of the website agent should be saved in the workspace (in a public config file or
 * endpoint)"*. There are two doors and `state/site-settings.ts` argues both: a connected workspace
 * saves through `PUT /v1/w/site-config`, and a tag claimed in this browser saves `site.json` into
 * the app's own signed public bundle. Either way the document ends up where the WIDGET looks first
 *, so this is the public config the ruling asks for and not a fourth place a setting can
 * live.
 *
 * IT NEEDS ONE OF TWO THINGS, and `state/site-settings.ts` writes both of them out: a connected
 * WORKSPACE, which saves through `PUT /v1/w/site-config` because no workspace can sign this app's
 * bundle; or a tag CLAIMED IN THIS BROWSER, which saves into the signed public bundle where the
 * widget reads `site.json` as carrier 1. With neither there is no button at all, one sentence says
 * why, and the download is the whole offer — which is what `#install` did before this round and
 * still does for everybody who never connects anything.
 */
/**
 * MANAGED IN THE WORKSPACE: a workspace document is in force, so step 1's
 * boxes become a read-only summary with a link to the console's Settings, and step 3 offers neither the
 * save nor the site file, which nothing would read. `state/site-settings.ts::siteSettingsManaged` is
 * the rule; the worker's `source` is its input.
 */
const managed = computed(() => siteState.value?.siteSettingsManaged.value ?? false);
const managedRows = computed(() => (managed.value ? managedSummary(siteState.value?.siteSettingsLive.value ?? null) : []));
const managedUrl = computed(() => siteState.value?.workspaceSettingsUrl(consoleOrigin()) ?? "");
const savable = computed(() => !managed.value && (siteState.value?.canSaveSiteSettings.value ?? false));
const saving = computed(() => siteState.value?.siteSettingsSaving.value ?? false);
const savedAt = computed(() => siteState.value?.siteSettingsSavedAt.value ?? null);
const saveError = computed(() => siteState.value?.siteSettingsError.value ?? null);

async function saveSettings(): Promise<void> {
  const door = siteState.value;
  if (!door || !savable.value || saving.value) return;
  await door.saveSiteSettings(installSiteFile(settings.value, { ref: agentRef.value, linkPub: linkPublicKey.value }));
}

/**
 * WHAT IS LIVE, BACK IN THE FORM.
 *
 * Only over fields NOBODY HAS TYPED IN: a person who opened the page and started answering must not
 * have their sentence replaced a second later by a read that was already in flight. So the saved
 * document fills a form that is still untouched, and is ignored the moment there is anything in it.
 */
async function readBackLiveSettings(state: NonNullable<typeof installState.value>): Promise<void> {
  const document = await state.siteSettings.loadLiveSiteSettings();
  if (!document || filledInstallSettings(settings.value)) return;
  const saved = settingsFromSiteConfig(document);
  if (saved) settings.value = { ...settings.value, ...saved };
}

const downloaded = ref(false);
/**
 * The file, made in the browser and handed straight to the download.
 *
 * No server is involved and none could be: the `ref` and the link public key in it are THIS
 * browser's, minted in IndexedDB, and the document is built by the owner wizard's own builder
 * (`install-setup.ts`).
 */
function downloadSiteFile(): void {
  if (typeof document === "undefined" || typeof URL.createObjectURL !== "function") return;
  const text = installSiteFileText(settings.value, { ref: agentRef.value, linkPub: linkPublicKey.value });
  const url = URL.createObjectURL(new Blob([text], { type: "application/json" }));
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = SITE_FILE_DOWNLOAD_NAME;
  document.body.append(anchor);
  anchor.click();
  anchor.remove();
  URL.revokeObjectURL(url);
  downloaded.value = true;
  setTimeout(() => (downloaded.value = false), 1600);
}

/**
 * WHAT USED TO RUN ON MOUNT NOW RUNS WHEN THE STATE ARRIVES — once, whoever brought it. On a panel
 * that mounts after the band already loaded it, that is immediately, which is the old behaviour.
 */
let started = false;
function onState(state: NonNullable<typeof installState.value>): void {
  if (started) return;
  started = true;
  // What is true about a workspace, asked once. On a page with no agent this never leaves the
  // browser: `loadOverblastSession` answers null without a vault, and the panel draws the offer.
  void state.activate.refreshFacts();
  // AND WHAT IS LIVE ON THE WEBSITE, which is a public read and therefore costs an unclaimed browser
  // nothing: `siteSettingsDoor()` answers null without a claim and this returns having asked nobody.
  void readBackLiveSettings(state);
}

onMounted(() => {
  if (props.autoMint) {
    void loadInstallState()
      .then((state) => {
        if (!state.registry.registryReady.value) void state.registry.loadRegistry();
      })
      .catch(() => undefined);
  }
  watch(installState, (state) => state && onState(state), { immediate: true });
});
</script>

<template>
  <div class="setup">
    <!-- ── 1. the agent ──────────────────────────────────────────────────────────────────────── -->
    <section class="setup-step">
      <button type="button" class="setup-head" :aria-expanded="shown[1]" @click="toggle(1)">
        <span class="setup-n">1</span>
        <span class="setup-title">{{ words.stepOneTitle }}</span>
        <TablerIcon :name="shown[1] ? 'chevron-up' : 'chevron-down'" :size="15" />
      </button>
      <div v-show="shown[1]" class="setup-body">
        <!-- MANAGED IN THE WORKSPACE: the settings in force, read-only, and where they are edited. -->
        <div v-if="managed" class="setup-managed" data-managed="workspace">
          <p class="setup-linked-row"><TablerIcon name="lock" :size="15" /><b>{{ words.managedTitle }}</b></p>
          <p class="setup-lead">{{ words.managedLead }}</p>
          <dl class="setup-summary">
            <template v-for="row in managedRows" :key="row.label">
              <dt>{{ row.label }}</dt>
              <dd>{{ row.value }}</dd>
            </template>
          </dl>
          <a v-if="managedUrl" :href="managedUrl" target="_blank" rel="noopener noreferrer" class="setup-cta setup-managed-link">
            <TablerIcon name="settings" :size="15" />{{ words.managedLink }}<TablerIcon name="external-link" :size="12" />
          </a>
        </div>
        <p v-if="!managed" class="setup-lead">{{ words.stepOneLead }}</p>
        <div v-if="!managed" class="setup-grid">
          <label class="setup-field">
            <span class="setup-label">{{ words.nameLabel }}</span>
            <input v-model="settings.name" class="setup-input" type="text" :placeholder="INSTALL_FALLBACK.name" />
          </label>
          <label class="setup-field">
            <span class="setup-label">{{ words.launcherLabel }}</span>
            <input
              v-model="settings.launcherLabel"
              class="setup-input"
              type="text"
              :placeholder="INSTALL_FALLBACK.launcherLabel"
            />
          </label>
          <label class="setup-field">
            <span class="setup-label">{{ words.languageLabel }}</span>
            <select v-model="settings.language" class="setup-input">
              <option value="auto">{{ words.autoLanguage }}</option>
              <option v-for="language in PICKABLE_LANGUAGES" :key="language.code" :value="language.code">
                {{ language.native }}
              </option>
            </select>
          </label>
          <label class="setup-field setup-wide">
            <span class="setup-label">{{ words.lineLabel }}</span>
            <input v-model="settings.line" class="setup-input" type="text" :placeholder="linePlaceholder" />
          </label>
          <label class="setup-field setup-wide">
            <span class="setup-label">{{ words.siteUrlLabel }}</span>
            <input v-model="settings.siteUrl" class="setup-input" type="url" placeholder="https://example.com" />
            <span class="setup-hint">{{ words.siteUrlHint }}</span>
          </label>
        </div>
      </div>
    </section>

    <!-- ── 2. the promotion ──────────────────────────────────────────────────────────────────── -->
    <section class="setup-step">
      <button type="button" class="setup-head" :aria-expanded="shown[2]" @click="toggle(2)">
        <span class="setup-n">2</span>
        <span class="setup-title">{{ words.stepTwoTitle }}</span>
        <TablerIcon :name="shown[2] ? 'chevron-up' : 'chevron-down'" :size="15" />
      </button>
      <div v-show="shown[2]" class="setup-body">
        <p class="setup-lead">{{ words.stepTwoLead }}</p>

        <div class="setup-two">
          <article class="setup-card">
            <h4 class="setup-card-h">{{ words.freeTitle }}</h4>
            <ul class="setup-list">
              <li v-for="line in INSTALL_FREE" :key="line"><TablerIcon name="check" :size="14" />{{ line }}</li>
            </ul>
          </article>
          <article class="setup-card setup-card-lit">
            <h4 class="setup-card-h">{{ words.connectedTitle }}</h4>
            <ul class="setup-list">
              <li v-for="line in INSTALL_CONNECTED" :key="line"><TablerIcon name="sparkles" :size="14" />{{ line }}</li>
            </ul>
            <!-- The recommendation is READ (the shipped floor's mark), never typed here: see
                 `install-setup.ts::recommendedBrainName`. With nothing marked, nothing is claimed. -->
            <p v-if="recommended" class="setup-hint setup-rec">{{ words.recommendedLabel }}: {{ recommended }}</p>
          </article>
        </div>

        <div v-if="connected" class="setup-linked">
          <p class="setup-linked-row">
            <TablerIcon name="circle-check" :size="15" />
            <span>{{ words.connectedTo }} <b>{{ workspace }}</b></span>
          </p>
          <p class="setup-linked-row">
            <TablerIcon name="brain" :size="15" />
            <span>{{ words.brainInUse }} <b>{{ brain }}</b></span>
          </p>
        </div>
        <div v-else class="setup-actions">
          <button v-if="hasConsole" type="button" class="setup-cta" :disabled="signingIn" @click="connect">
            <TablerIcon name="cloud" :size="15" />
            {{ words.connect }}
          </button>
          <p v-else class="setup-hint">{{ words.noConsole }}</p>
          <button type="button" class="setup-quiet" @click="keepItSimple">{{ words.notNow }}</button>
        </div>

        <p class="setup-hint setup-terms">
          {{ words.terms }}
          <a v-if="terms" :href="terms" target="_blank" rel="noopener noreferrer" class="setup-link">
            {{ words.termsLink }}<TablerIcon name="external-link" :size="12" />
          </a>
        </p>
      </div>
    </section>

    <!-- ── 3. the tag ────────────────────────────────────────────────────────────────────────── -->
    <section class="setup-step">
      <button type="button" class="setup-head" :aria-expanded="shown[3]" @click="toggle(3)">
        <span class="setup-n">3</span>
        <span class="setup-title">{{ words.stepThreeTitle }}</span>
        <TablerIcon :name="shown[3] ? 'chevron-up' : 'chevron-down'" :size="15" />
      </button>
      <div v-show="shown[3]" class="setup-body">
        <p class="setup-lead">{{ words.stepThreeLead }}</p>

        <!-- The landing's own code block, by its own classes: this is the same tag in the same box it
             has always been in, and the band around it owns those rules (`LandingPage.vue`). -->
        <div class="landing-code">
          <div class="landing-code-bar">
            <span class="font-mono text-[11px] landing-muted">{{ minted ? words.ready : words.minting }}</span>
            <button
              type="button"
              class="landing-copy"
              :class="{ 'opacity-40 cursor-not-allowed': !minted }"
              :disabled="!minted"
              @click="copySnippet"
            >
              <TablerIcon :name="copied ? 'check' : 'copy'" :size="13" />
              {{ copied ? words.copied : words.copy }}
            </button>
          </div>
          <pre class="landing-pre"><code class="select-all">{{ snippet }}</code></pre>
        </div>

        <!-- ── THE SETTINGS, SAVED WHERE THE WIDGET LOOKS FIRST ──────────────────────────────────
             The button is here rather than in step 1 because this is where a person is finishing:
             the tag is in front of them, and the two ways of getting the settings onto their site
             belong side by side. The download NEVER goes away — it is the fallback for a browser
             that cannot sign, a site whose owner would rather hold the file themselves, and every
             free install. -->
        <div v-if="savable" class="setup-file">
          <button type="button" class="setup-cta" :disabled="saving" @click="saveSettings">
            <TablerIcon :name="savedAt ? 'circle-check' : 'cloud-upload'" :size="15" />
            {{ saving ? words.saving : savedAt ? words.saved : words.save }}
          </button>
          <p class="setup-hint">{{ words.savedWhere }}</p>
        </div>
        <p v-else-if="managed" class="setup-hint setup-terms">{{ words.managedFile }}</p>
        <p v-else-if="filled" class="setup-hint setup-terms">{{ words.saveWhyNot }}</p>
        <p v-if="saveError" class="setup-hint setup-error">{{ saveError }}</p>

        <div v-if="filled && !managed" class="setup-file">
          <button type="button" class="setup-cta" @click="downloadSiteFile">
            <TablerIcon :name="downloaded ? 'check' : 'download'" :size="15" />
            {{ words.download }}
          </button>
          <p class="setup-hint">{{ words.downloadWhere }}</p>
        </div>
      </div>
    </section>
  </div>
</template>

<style scoped>
/* Scoped, and built out of `currentColor` rather than out of the landing's `--half-*` tokens: the
   band supplies the colour, and a panel that named the landing's variables could not be mounted
   anywhere else. The code block in step 3 is the exception and says so where it is written. */
.setup {
  display: flex;
  flex-direction: column;
  gap: 10px;
}
.setup-step {
  border: 1px solid color-mix(in srgb, currentColor 14%, transparent);
  border-radius: 12px;
  overflow: hidden;
}
.setup-head {
  display: flex;
  align-items: center;
  gap: 10px;
  width: 100%;
  padding: 12px 14px;
  background: transparent;
  border: 0;
  color: inherit;
  cursor: pointer;
  text-align: left;
}
.setup-n {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 20px;
  height: 20px;
  border-radius: 999px;
  border: 1px solid color-mix(in srgb, currentColor 26%, transparent);
  font: 600 11px/1 var(--font-mono);
}
.setup-title {
  flex: 1;
  font-size: 14px;
  font-weight: 600;
  letter-spacing: -0.01em;
}
.setup-body {
  padding: 0 14px 14px;
}
.setup-lead {
  margin: 0 0 12px;
  font-size: 12.5px;
  line-height: 1.55;
  opacity: 0.72;
}
.setup-grid {
  display: grid;
  grid-template-columns: repeat(3, minmax(0, 1fr));
  gap: 10px;
}
.setup-wide {
  grid-column: 1 / -1;
}
@media (max-width: 720px) {
  .setup-grid {
    grid-template-columns: 1fr;
  }
}
.setup-field {
  display: flex;
  flex-direction: column;
  gap: 5px;
}
.setup-label {
  font-size: 11px;
  font-weight: 600;
  letter-spacing: 0.02em;
  opacity: 0.66;
}
.setup-input {
  width: 100%;
  border: 1px solid color-mix(in srgb, currentColor 18%, transparent);
  border-radius: 9px;
  padding: 8px 10px;
  background: color-mix(in srgb, currentColor 4%, transparent);
  color: inherit;
  font: 400 13px/1.4 inherit;
}
.setup-input:focus-visible {
  outline: 2px solid color-mix(in srgb, currentColor 40%, transparent);
  outline-offset: 1px;
}
.setup-hint {
  font-size: 11.5px;
  line-height: 1.5;
  opacity: 0.6;
}
.setup-two {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 10px;
}
@media (max-width: 720px) {
  .setup-two {
    grid-template-columns: 1fr;
  }
}
.setup-card {
  border: 1px solid color-mix(in srgb, currentColor 12%, transparent);
  border-radius: 10px;
  padding: 12px;
}
.setup-card-lit {
  background: color-mix(in srgb, currentColor 5%, transparent);
}
.setup-card-h {
  margin: 0 0 8px;
  font-size: 12.5px;
  font-weight: 600;
}
.setup-list {
  display: flex;
  flex-direction: column;
  gap: 7px;
  margin: 0;
  padding: 0;
  list-style: none;
}
.setup-list li {
  display: flex;
  gap: 7px;
  align-items: flex-start;
  font-size: 12px;
  line-height: 1.5;
  opacity: 0.82;
}
.setup-list li :deep(svg) {
  flex: none;
  margin-top: 2px;
}
.setup-actions,
.setup-file {
  display: flex;
  align-items: center;
  gap: 12px;
  flex-wrap: wrap;
  margin-top: 12px;
}
.setup-cta {
  display: inline-flex;
  align-items: center;
  gap: 7px;
  border: 1px solid color-mix(in srgb, currentColor 30%, transparent);
  border-radius: 9px;
  padding: 8px 13px;
  background: color-mix(in srgb, currentColor 8%, transparent);
  color: inherit;
  cursor: pointer;
  font: 600 12.5px/1.2 inherit;
}
.setup-cta:disabled {
  opacity: 0.45;
  cursor: not-allowed;
}
.setup-quiet {
  border: 0;
  background: transparent;
  color: inherit;
  cursor: pointer;
  font: 400 12.5px/1.2 inherit;
  opacity: 0.65;
  text-decoration: underline;
  text-underline-offset: 3px;
}
.setup-linked {
  display: flex;
  flex-direction: column;
  gap: 6px;
  margin-top: 12px;
  border: 1px solid color-mix(in srgb, currentColor 16%, transparent);
  border-radius: 10px;
  padding: 10px 12px;
}
.setup-linked-row {
  display: flex;
  align-items: center;
  gap: 8px;
  margin: 0;
  font-size: 12.5px;
}
.setup-terms {
  margin-top: 10px;
}
.setup-rec {
  margin: 8px 0 0;
}
.setup-link {
  display: inline-flex;
  align-items: center;
  gap: 3px;
  color: inherit;
  text-decoration: underline;
  text-underline-offset: 3px;
}
.setup-file .setup-hint {
  flex: 1;
  min-width: 220px;
}
/* The read-only summary of a workspace-controlled chat: a quiet box, two columns of words. */
.setup-managed {
  display: flex;
  flex-direction: column;
  gap: 8px;
  border: 1px solid color-mix(in srgb, currentColor 16%, transparent);
  border-radius: 10px;
  padding: 12px;
}
.setup-managed .setup-lead {
  margin: 0;
}
.setup-summary {
  display: grid;
  grid-template-columns: max-content minmax(0, 1fr);
  gap: 4px 14px;
  margin: 0;
  font-size: 12.5px;
}
.setup-summary dt {
  opacity: 0.62;
}
.setup-summary dd {
  margin: 0;
  overflow-wrap: anywhere;
}
.setup-managed-link {
  align-self: flex-start;
  text-decoration: none;
}
/* The worker's own sentence when a save was refused. Louder than a hint and quieter than a banner:
   the tag above it still works, and so does the download under it. */
.setup-error {
  margin-top: 8px;
  opacity: 0.95;
  font-weight: 600;
}
</style>
