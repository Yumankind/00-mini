<script setup lang="ts">
/**
 * SCENE 2 — THE OWNER'S VIEW. The same conversation, in the owner's own sidebar, live.
 *
 * The row reads *"1 talking now"*, and under it the visitor arrives with a NAME AND A FACE — both of
 * them the product's real answer, not a drawing invented for an advertisement: `visitorIdentity`
 * (`src/lib/visitor.ts`) is the pure function that turns a device id into a handle and a bloub, and
 * this scene calls it on a fixed id so what the reel shows is exactly what the sidebar would show.
 *
 * WHY THE BLOUB IS DRAWN HERE AND NOT MOUNTED. `VisitorFace` → `AgentFace` → `BloubAvatar` pulls in
 * the vendored ~50 KB bloub engine, which the embed itself fetches lazily (`m/avatar.js`) precisely
 * so that a page that does not need it never carries it. The landing has a 60 KB gz budget for the
 * whole chunk, so this scene takes the IDENTITY — the shape, the colour and the handle,
 * which is the part that has to be right — and draws the silhouette in six lines of SVG. The eyes are
 * holes in the body, as upstream's are. The face that is really a bloub is the one on `/demo`.
 *
 * The contract: `{ progress, active }`, no external state, no timer.
 */
import { computed } from "vue";
import { visitorIdentity } from "../../../lib/visitor.js";
import { at, eased, pulse } from "./timing.js";

const props = defineProps<{ progress: number; active: boolean }>();

/**
 * A FIXED DEVICE ID, so the reel shows the same stranger every loop. It is the shape of the real
 * thing (`iad_…`, the embed's own spelling) and it belongs to nobody: the identity is a pure function
 * of the string and the string was typed here.
 */
const VISITOR = "iad_reel_demo_visitor";

/** The six colours `lib/visitor.ts` deals from, by id — copied rather than imported for the reason above. */
const BLOUB_HEX: Record<string, string> = {
  brun: "#8b5e3c",
  rouge: "#e8483f",
  violet: "#8b5cf6",
  rose: "#e152b0",
};

const QUIET_VISITORS = ["iad_reel_quiet_0", "iad_reel_quiet_1"] as const;

const who = computed(() => visitorIdentity(VISITOR));
const quiet = QUIET_VISITORS.map((id) => visitorIdentity(id));

/** The colour a sidebar row paints a bloub in: a named palette colour, or the hex it already is. */
function inkOf(color: string | undefined): string {
  return BLOUB_HEX[color ?? ""] ?? color ?? "#8b8b96";
}
const ink = computed(() => inkOf(who.value.avatar.color));

/** One flat body per shape — the family's silhouettes, at the size a sidebar row draws them. */
const BODY: Record<string, string> = {
  circle: "M12 2a10 10 0 1 1 0 20 10 10 0 0 1 0-20z",
  pebble: "M12 2c6 0 11 4 11 9 0 6-5 11-11 11S1 17 1 11C1 6 6 2 12 2z",
  squircle: "M12 1c8 0 11 3 11 11s-3 11-11 11S1 20 1 12 4 1 12 1z",
  capsule: "M8 2h8a6 6 0 0 1 6 6v8a6 6 0 0 1-6 6H8a6 6 0 0 1-6-6V8a6 6 0 0 1 6-6z",
  triangle: "M12 2l11 19a3 3 0 0 1-2 2H3a3 3 0 0 1-2-2z",
  hexagon: "M12 1l9.5 5.5v11L12 23l-9.5-5.5v-11z",
  cloud: "M7 20a5 5 0 0 1-1-9.9A6 6 0 0 1 17.6 9 4.5 4.5 0 0 1 17 20z",
  droplet: "M12 1c5 6 8 9 8 13a8 8 0 1 1-16 0c0-4 3-7 8-13z",
};
/** The silhouette a sidebar row draws for a shape, the circle for one this table does not know. */
function bodyOf(shape: string | undefined): string {
  return BODY[shape ?? "circle"] ?? BODY.circle!;
}
const body = computed(() => bodyOf(who.value.avatar.shape));

/**
 * THE FIRST BEAT IS INSIDE THE DISSOLVE, and phase D moved it there.
 *
 * The cross-fade hands a scene the stage 15 % into its own turn (`reel.ts::ReelFrame.play`): the
 * scene is mounted and fading in over the one before it for the whole of that window, so whatever it
 * opens with is what the dissolve is dissolving INTO. This scene's row used to arrive at 0.18 — three
 * hundredths after the fade had finished — so what a reader saw arriving was a header line and an
 * empty sidebar, and the dissolve had nothing to do. Every window below is the same shape it was,
 * moved twelve hundredths earlier; the finished frame simply lasts longer, which is the frame the
 * scene fades out on anyway.
 */
const rowIn = computed(() => eased(props.progress, 0.06, 0.22));
const secondIn = computed(() => eased(props.progress, 0.3, 0.44));
const thirdIn = computed(() => eased(props.progress, 0.4, 0.54));
/** The counter turns over from nothing to "1 talking now" once the row is there. */
const counting = computed(() => at(props.progress, 0.2, 0.26));
/** The live dot breathes twice in the scene's turn rather than on a timer of its own. */
const beat = computed(() => 0.45 + 0.55 * pulse(props.progress, 0.24, 0.98, 0.1));
</script>

<template>
  <div class="reel-stage-inner reel-wide" :data-active="active ? 'yes' : 'no'">
    <div class="reel-owner">
      <p class="reel-owner-head">
        <span class="reel-live-dot" :style="{ opacity: beat }" />
        studiovela.com
        <span class="reel-owner-now" :style="{ opacity: counting }">· 1 talking now</span>
      </p>

      <div class="reel-owner-row is-live" :style="{ opacity: rowIn, transform: `translateY(${(1 - rowIn) * 6}px)` }">
        <svg class="reel-owner-face" viewBox="0 0 24 24" aria-hidden="true">
          <path :d="body" :fill="ink" />
          <circle cx="8.6" cy="11" r="2.1" fill="var(--half-ground)" />
          <circle cx="15.4" cy="11" r="2.1" fill="var(--half-ground)" />
        </svg>
        <span class="reel-owner-who">
          <b>{{ who.label }}</b>
          <em>/sessions · typing</em>
        </span>
        <span class="reel-owner-badge">now</span>
      </div>

      <div class="reel-owner-row" :style="{ opacity: secondIn * 0.72 }">
        <svg class="reel-owner-face" viewBox="0 0 24 24" aria-hidden="true">
          <path :d="bodyOf(quiet[0]!.avatar.shape)" :fill="inkOf(quiet[0]!.avatar.color)" />
          <circle cx="8.6" cy="11" r="2.1" fill="var(--half-ground)" />
          <circle cx="15.4" cy="11" r="2.1" fill="var(--half-ground)" />
        </svg>
        <span class="reel-owner-who"><b>{{ quiet[0]!.label }}</b><em>/prices</em></span>
        <span class="reel-owner-age">6m</span>
      </div>
      <div class="reel-owner-row" :style="{ opacity: thirdIn * 0.5 }">
        <svg class="reel-owner-face" viewBox="0 0 24 24" aria-hidden="true">
          <path :d="bodyOf(quiet[1]!.avatar.shape)" :fill="inkOf(quiet[1]!.avatar.color)" />
          <circle cx="8.6" cy="11" r="2.1" fill="var(--half-ground)" />
          <circle cx="15.4" cy="11" r="2.1" fill="var(--half-ground)" />
        </svg>
        <span class="reel-owner-who"><b>{{ quiet[1]!.label }}</b><em>/faq</em></span>
        <span class="reel-owner-age">21m</span>
      </div>
    </div>
  </div>
</template>
