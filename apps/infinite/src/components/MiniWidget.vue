<script setup lang="ts">
/**
 * THE FLOATING 00 MINI — one session, minimalist, over the landing page (DESIGN.md).
 *
 * IT IS THE SAME AGENT AS `/app`, NOT A DEMO OF ONE. The stores are singletons, so the thread
 * started here is the thread the full app opens when the expand button is pressed: nothing is
 * transferred, because nothing was ever separate. That is the whole argument for the landing page
 * living inside the PWA — the widget in the corner is the product, running.
 *
 * WHY NO ATTACH BUTTON YET. The composer's send path (`state/conversation.ts`) takes a string, and
 * nothing in the app can carry image parts into a run today. The class is in the stylesheet and the
 * button appears the day that path grows parts; a control that cannot work is worse than no control.
 */
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from "vue";
import { renderMarkdown } from "../lib/markdown-lite.js";
import { toolRowLabel, toolRowState } from "../lib/conversation.js";
import { busy, composerError, rows, send, setRunContext, startNewSession, stop } from "../state/conversation.js";
import { chip, download, loadInFlight, openChip } from "../state/model-choice.js";
import { profile, ready } from "../state/agent.js";
import { needsUnlock } from "../state/vault.js";
import { sponsoredRotate } from "../state/sponsored.js";
import { themeChoice } from "../state/install.js";
import { MINI_CSS } from "../mini/mini-css.js";
import { MINI_NAME } from "../mini/brand.js";
import AgentFace from "./AgentFace.vue";
import SponsorLine from "./SponsorLine.vue";
import { goTo } from "../mini/nav.js";
import { useT } from "../i18n/vue.js";
import { languageDirection } from "../i18n/languages.js";
import { languageInForce } from "../state/language.js";
import { landingContext } from "../mini/page-tools.js";

const props = withDefaults(defineProps<{ expandable?: boolean; pageContext?: boolean }>(), {
  expandable: true,
  /** The landing page tells its agent where it is standing; a widget elsewhere does not. */
  pageContext: true,
});

const { t } = useT();

const OPEN_KEY = "00.mini.open";

/**
 * The shadow root the widget renders into, made synchronously so <Teleport> has a target at mount.
 * `null` where there is no document (a test in node), and the template then renders nothing.
 */
const shadow: ShadowRoot | null = (() => {
  if (typeof document === "undefined") return null;
  const host = document.createElement("div");
  host.setAttribute("data-mini-host", "");
  const root = host.attachShadow({ mode: "open" });
  const style = document.createElement("style");
  style.textContent = MINI_CSS;
  root.append(style);
  document.body.append(host);
  return root;
})();
/** The app's own theme, carried onto the root: `system` leaves it to prefers-color-scheme. */
const theme = computed(() => (themeChoice.value === "system" ? undefined : themeChoice.value));
/**
 * WHICH WAY THIS WIDGET RUNS, carried onto `.mini` for the same reason the theme is: the widget
 * lives in a shadow root, and `mini-css.ts` pins `direction: ltr` on `.mini` so that a host page
 * cannot hand its own down. Nothing inherits through that, so the attribute is written here — the
 * same one `panel.ts` writes on the embed's copy of this element.
 */
const dir = computed(() => languageDirection(languageInForce.value));

const open = ref(false);
const draft = ref("");
const input = ref<HTMLTextAreaElement | null>(null);
const bodyEl = ref<HTMLElement | null>(null);
/**
 * THE WIDGET WEARS THE AGENT'S FACE (2026-09-11), not the mark.
 *
 * It used to paste `pixelFaceSvg()` in as markup and run its own blink timer. The face is a choice
 * now and one of the choices is a bloub, which is a live SVG with a clock and a gaze rather than a
 * string — so the header and the launcher mount `AgentFace` and the idle loop is `PixelFace`'s own.
 * `paper` is the panel's own background token, because a bloub's eyes are holes and this widget
 * lives in a shadow root where the app's `--color-*` tokens do not reach.
 */
const FACE_PAPER = "var(--mini-card)";
const LAUNCHER_PAPER = "var(--mini-void)";

/** One line under the name: what is answering, or what it is waiting for. */
const subline = computed(() => {
  if (needsUnlock.value) return t("Locked — unlock it in the app");
  if (!ready.value) return t("Waking up…");
  const d = download.value;
  if (d) return d.percent === null ? d.text : `${d.text}`;
  return chip.value.text;
});

const canSend = computed(() => draft.value.trim().length > 0 && !busy.value && !needsUnlock.value);

/**
 * THE ONE LINE THAT MAY TURN, by the thread's own rule (`ThreadPane.vue`): the newest answer that
 * has a sponsor. The widget draws the raw rows rather than the folded view, and the answer is what
 * matters either way: a tool row after it has no sponsor and so cannot be this.
 */
const lastSponsored = computed(() => {
  for (let i = rows.value.length - 1; i >= 0; i -= 1) {
    const row = rows.value[i]!;
    if (row.kind === "agent" && row.sponsor) return row.id;
  }
  return "";
});

function remember(value: boolean): void {
  try {
    localStorage.setItem(OPEN_KEY, value ? "1" : "0");
  } catch {
    /* a browser that will not remember a preference still shows the widget */
  }
}

function setOpen(next: boolean): void {
  open.value = next;
  remember(next);
  if (next) void nextTick(() => input.value?.focus());
}

function grow(): void {
  const el = input.value;
  if (!el) return;
  el.style.height = "auto";
  el.style.height = `${Math.min(120, el.scrollHeight)}px`;
}

async function submit(): Promise<void> {
  const text = draft.value.trim();
  if (!text || busy.value) return;
  draft.value = "";
  void nextTick(grow);
  // WHERE IT IS STANDING IS CONTEXT, NOT THE VISITOR'S WORDS. Set per turn rather than once at
  // mount: `/app` shares this agent and must not inherit a section map for a page it is not on.
  setRunContext(props.pageContext ? landingContext() : null);
  await send(text);
}

function onKeydown(event: KeyboardEvent): void {
  if (event.key !== "Enter" || event.shiftKey || event.isComposing) return;
  event.preventDefault();
  void submit();
}

function newThread(): void {
  startNewSession();
  draft.value = "";
  void nextTick(() => input.value?.focus());
}

function expand(): void {
  goTo("/app");
}

function onEscape(event: KeyboardEvent): void {
  if (event.key === "Escape" && open.value) setOpen(false);
}

onMounted(() => {
  try {
    open.value = localStorage.getItem(OPEN_KEY) === "1";
  } catch {
    open.value = false;
  }
  window.addEventListener("keydown", onEscape);
});

onBeforeUnmount(() => {
  window.removeEventListener("keydown", onEscape);
  shadow?.host.remove();
});

// A new row means something to read: the transcript follows it, as a chat window should.
watch(
  () => rows.value.length,
  () => void nextTick(() => {
    const el = bodyEl.value;
    if (el) el.scrollTop = el.scrollHeight;
  }),
);
</script>

<template>
  <Teleport v-if="shadow" :to="shadow">
  <div class="mini" :data-theme="theme" :dir="dir">
    <!-- The panel is BEFORE the launcher in the DOM: the stylesheet hides the launcher with a
         sibling selector, so there is no state to keep in two places. -->
    <div
      class="mini-panel"
      :data-open="open ? '1' : '0'"
      role="dialog"
      :aria-label="MINI_NAME"
      :aria-hidden="open ? 'false' : 'true'"
    >
      <div class="mini-header">
        <span class="mini-face"><AgentFace :size="26" :thinking="busy" self-animate :paper="FACE_PAPER" /></span>
        <div class="mini-heading">
          <div class="mini-title">{{ MINI_NAME }}</div>
          <div class="mini-sub">{{ subline }}</div>
        </div>
        <div class="mini-actions">
          <button type="button" class="mini-icon" :title="t('New thread')" :aria-label="t('New thread')" @click="newThread">＋</button>
          <button
            v-if="props.expandable"
            type="button"
            class="mini-icon"
            :title="t('Open the full app')"
            :aria-label="t('Open the full app')"
            @click="expand"
          >
            ⤢
          </button>
          <button type="button" class="mini-icon" :title="t('Close')" :aria-label="t('Close')" @click="setOpen(false)">✕</button>
        </div>
      </div>

      <div ref="bodyEl" class="mini-body">
        <div v-if="needsUnlock" class="mini-ask">
          <p>{{ t("This agent's vault is locked. It opens in the full app, with your passkey or your password.") }}</p>
          <button type="button" class="yes" @click="expand">{{ t("Unlock") }}</button>
        </div>

        <div v-else-if="!rows.length" class="mini-row them">
          <div class="mini-md">
            <p>
              {{ profile?.displayName ? t("{name} is here.", { name: profile.displayName }) : t("It is already running.") }}
              {{ t("Ask it something — about this page, or about anything else.") }}
            </p>
          </div>
        </div>

        <template v-for="row in rows" :key="row.id">
          <!-- What the person typed, and only that: the page's context travels as run context. -->
          <div v-if="row.kind === 'user'" class="mini-row me">{{ row.text }}</div>

          <div v-else-if="row.kind === 'agent'" class="mini-row them">
            <div class="mini-md" v-html="renderMarkdown(row.text)" />
            <!--
                 The wheel of 2026-09-19 is the thread's rule word for word: the newest sponsored
                 answer's line may cycle, the ones above it stay with the sponsor who paid. -->
            <div v-if="row.sponsor" class="mini-row footer">
              <SponsorLine
                :sponsor="row.sponsor"
                :row-id="row.id"
                placement="widget"
                :rotate="sponsoredRotate && row.id === lastSponsored"
              />
            </div>
          </div>

          <div v-else-if="row.kind === 'status'" class="mini-row status">
            <span>{{ row.text }}</span>
            <span v-if="row.percent !== null" class="mini-bar"><i :style="{ width: `${row.percent}%` }" /></span>
          </div>

          <div v-else-if="row.kind === 'tool'" class="mini-row tool" :data-state="toolRowState(row)">
            <span class="mini-dot" />
            <span>{{ toolRowLabel(row) }}</span>
          </div>

          <div v-else-if="row.kind === 'footer'" class="mini-row footer">{{ row.text }}</div>

          <div v-else class="mini-row error">
            {{ row.text }}
            <button v-if="row.openChip" type="button" @click="openChip()">{{ t("Choose a brain") }}</button>
          </div>
        </template>

        <div v-if="composerError" class="mini-row error">{{ composerError }}</div>
      </div>

      <form class="mini-composer" @submit.prevent="submit">
        <textarea
          ref="input"
          v-model="draft"
          class="mini-input"
          rows="1"
          :placeholder="needsUnlock ? t('Unlock the vault to talk') : t('Ask 00 Mini')"
          :disabled="needsUnlock"
          :aria-label="t('Message')"
          @input="grow"
          @keydown="onKeydown"
        />
        <button v-if="busy || loadInFlight" type="button" class="mini-stop" :title="t('Stop')" :aria-label="t('Stop')" @click="stop()">■</button>
        <button v-else type="submit" class="mini-send" :title="t('Send')" :aria-label="t('Send')" :disabled="!canSend">↑</button>
      </form>

      <div class="mini-footer">
        <span>{{ t("on your device only") }}</span>
        <button v-if="props.expandable" type="button" class="mini-sponsor" @click="expand">{{ t("Open the full app →") }}</button>
      </div>
    </div>

    <button type="button" class="mini-launcher" :aria-expanded="open ? 'true' : 'false'" @click="setOpen(true)">
      <span class="mini-face"><AgentFace :size="22" :thinking="busy" :paper="LAUNCHER_PAPER" /></span>
      <span>{{ MINI_NAME }}</span>
    </button>
  </div>
  </Teleport>
</template>
