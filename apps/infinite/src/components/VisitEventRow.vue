<script setup lang="ts">
/**
 * ONE THING A VISITOR DID, as a line — the row two surfaces both needed (2026-09-18).
 *
 * ── THE WORDS ARE KEYED HERE, AT THE CALL SITE ─────────────────────────────────────────────────
 *
 * `lib/journey.ts::journeyLine` builds the same lines for a MODEL and is deliberately not keyed (the
 * Languages section says why translating a model's context makes it worse). What a PERSON reads is
 * built with `t()` where the literal can be seen by `scripts/i18n-keys.mjs`, which is the same
 * division `VisitorTimeline.vue` already makes and the same four sentences it already ships.
 *
 * ── AND AN ERROR IS SCRUBBED BEFORE IT IS DRAWN ────────────────────────────────────────────────
 *
 * The message came off somebody else's page and can carry a session token or an email address in it
 * (`scrubErrorMessage` argues it in full). The journey door is a different road to the same text, so
 * it goes through the same scrubber.
 */
import { computed } from "vue";
import TablerIcon from "./TablerIcon.vue";
import { useT } from "../i18n/vue.js";
import { roleWord } from "../lib/inbox.js";
import { scrubErrorMessage } from "../lib/journey.js";
import type { VisitEvent } from "../lib/site-stats.js";

const props = defineProps<{ event: VisitEvent }>();

const { t } = useT();

const GLYPHS: Record<string, string> = {
  page: "file-text",
  click: "pointer",
  scroll: "arrow-down",
  resize: "layout-columns",
  error: "alert-triangle",
  warn: "alert-triangle",
  chat: "message-2",
  feedback: "pointer",
  hidden: "external-link",
  visible: "arrow-back-up",
  other: "history",
};

const glyph = computed(() => GLYPHS[props.event.kind] ?? "history");

/** What was pointed at, in the words a person recognises it by, falling back to the selector. */
const what = computed(() => {
  const event = props.event;
  const words = [event.role ? roleWord(event.role, t) : "", (event.label ?? "").trim()].filter(Boolean);
  return words.length ? words.join(" · ") : (event.selector ?? "");
});

/** The line itself. One literal key per kind, which is the only shape the extractor can read. */
const line = computed(() => {
  const event = props.event;
  switch (event.kind) {
    case "page":
      return event.path || "";
    case "click":
      return t("Clicked {what}", { what: what.value });
    case "scroll":
      return t("Scrolled {depth}% down", { depth: Math.round(event.depth ?? 0) });
    case "resize":
      return t("Window {w}×{h}", { w: event.w ?? 0, h: event.h ?? 0 });
    case "error":
    case "warn":
      return scrubErrorMessage(event.text ?? "");
    case "chat":
      return (event.text ?? "").trim();
    case "feedback":
      return event.path ? t("Feedback on {path}", { path: event.path }) : (event.text ?? "");
    case "hidden":
      return t("Left the tab");
    case "visible":
      return t("Came back to the tab");
    default:
      return event.path || (event.text ?? "");
  }
});

/** The second line, where the kind has one: feedback says what the visitor wrote under the page. */
const under = computed(() => (props.event.kind === "feedback" ? (props.event.text ?? "").trim() : ""));

const clock = computed(() => {
  const value = Date.parse(props.event.at);
  if (!Number.isFinite(value)) return "";
  try {
    return new Date(value).toLocaleTimeString(undefined, { timeStyle: "short" });
  } catch {
    return "";
  }
});

const loud = computed(() => props.event.kind === "error" || props.event.kind === "warn");
</script>

<template>
  <div class="flex items-start gap-2 text-[11px]" :class="loud ? 'text-[var(--color-red)]' : 'text-[var(--color-ink-faint)]'">
    <TablerIcon :name="glyph" :size="11" class="shrink-0 mt-0.5" />
    <span class="min-w-0 flex-1">
      <span class="block truncate" :class="event.kind === 'page' ? 'font-mono' : ''">{{ line }}</span>
      <span v-if="under" class="block text-[10px] text-[var(--color-ink-dim)] break-words">{{ under }}</span>
      <!-- WHAT THEY POINTED AT, under the feedback itself: a selector is not a sentence, so it is the
           last line rather than the first, and it is there because it is the thing an owner pastes
           into their own dev tools. -->
      <span v-if="event.kind === 'feedback' && (event.label || event.selector)" class="block text-[10px] font-mono truncate opacity-70">
        {{ event.label || event.selector }}
      </span>
    </span>
    <span v-if="clock" class="shrink-0 text-[10px]">{{ clock }}</span>
  </div>
</template>
