<script setup lang="ts">
/**
 * THE AGENT, DRAWN — the one component that answers "what does this agent look like?".
 *
 * Before this, every surface mounted `PixelFace` directly and the answer was always the 00 mark.
 * The face is a choice now (`avatars/choice.ts`, stored in `profile.json`), so the surfaces mount
 * THIS instead and it reads the choice: the sidebar header, the phone header, the thread's empty
 * state, the boot screen, the floating widget's header and its launcher pill. Change the face in
 * Settings → Appearance and all six repaint at once, because all six are looking at one `computed`.
 *
 * THE BRAND IS NOT THE AGENT. The landing page's logo, the favicon and the app icons stay on the 00
 * face and keep mounting `PixelFace` (or `mini/brand.ts`'s string SVG) directly: the mark is what the
 * product signs with, and an agent wearing a cat must not rename the product.
 *
 * THE PROP NAMES ARE `PixelFace`'s, deliberately. `size`, `state`, `thinking`, `selfAnimate`, `glow`
 * are passed straight through where the choice is a pixel one, so every replacement was one word on
 * one line and nothing about the timing, the blink or the busy shimmer moved.
 *
 * ── WHAT 2026-09-12 ADDED ─────────────────────────────────────────────────────────────────────
 *
 * TWO MORE FAMILIES. `{ kind: "image" }` is a real picture shown round and `{ kind: "icon" }` is the
 * standard chat bubble. Both are `mini/brand.ts`'s string SVG — the same markup the embed draws, so
 * a face chosen in the app and a face chosen in the wizard are one drawing rather than two that look
 * alike — and both are injected as markup the app built, never as anything a caller wrote.
 *
 * AND THE MOOD. With no `mood` prop this face wears the agent's own (`state/mood.ts`), which is what
 * makes the sidebar, the widget and the empty state react to one run together. A picker passes its
 * own instead. The pixel family plays the thirty clips; a bloub maps onto the engine's own states;
 * the image and the icon can do neither, so they show what they honestly can — a ring while the agent
 * is busy, a dot when it needs the person (`moodBadge`), and the picker says so in a sentence.
 */
import { computed } from "vue";
import PixelFace from "./PixelFace.vue";
import BloubAvatar from "../avatars/bloub/BloubAvatar.vue";
import { PIXEL_FACE_CELLS } from "../avatars/catalog.js";
import { customPixelCells, type AvatarChoice } from "../avatars/choice.js";
import { moodBadge, type Mood } from "../avatars/mood.js";
import { iconFaceSvg, imageFaceSvg } from "../mini/brand.js";
import { avatarChoice } from "../state/agent.js";
import { agentMood } from "../state/mood.js";
import { useT } from "../i18n/vue.js";
import type { FaceState } from "../avatars/pixel.js";

const { t } = useT();

const props = withDefaults(
  defineProps<{
    size?: number;
    /** The expression, said outright — `PixelFace`'s own vocabulary, mapped for bloub by `bloub.ts`. */
    state?: FaceState;
    /** The old spelling of `state: "think"`, kept working so the swap was mechanical. */
    thinking?: boolean;
    /** Idle blink on a timer, for the pixel faces. A bloub breathes on its own clock either way. */
    selfAnimate?: boolean;
    glow?: boolean;
    /**
     * A face other than the agent's — a preview tile in a picker. Absent, this IS the agent, and it
     * follows whatever the profile says.
     */
    choice?: AvatarChoice;
    /**
     * What shows THROUGH a bloub's eyes, because they are holes (`BloubAvatar.vue`). The default is
     * the surface most of these sit on; a face on the page's own background passes `--color-void`.
     */
    paper?: string;
    /**
     * Whether a bloub's eyes follow the pointer. On for the agent, because a face that looks at you is
     * the whole point of that family — and OFF for a face that is not the agent (`VisitorFace.vue`):
     * eight strangers' eyes tracking the mouse across a sidebar is a haunted house, and the one face
     * that is alive should be the one answering.
     */
    gaze?: boolean;
    label?: string;
    /**
     * The mood to wear. Absent, this IS the agent and it follows the agent's own (`state/mood.ts`);
     * a picker or a gallery passes one to show a face that is not answering anybody.
     */
    mood?: Mood;
    /** Follow nothing at all — a still tile in a row of sixteen. */
    still?: boolean;
    /** Play a one-shot mood again after a pause. For a picker that is ASKING about it, not reporting it. */
    repeat?: boolean;
  }>(),
  {
    size: 32,
    state: undefined,
    thinking: false,
    selfAnimate: false,
    glow: false,
    choice: undefined,
    paper: "var(--color-panel)",
    gaze: true,
    // Left undefined so the accessible name below can be the TRANSLATED default: a string written
    // here would be fixed in English at the moment a component is created.
    label: undefined,
    mood: undefined,
    still: false,
    repeat: false,
  },
);

const chosen = computed<AvatarChoice>(() => props.choice ?? avatarChoice.value);
const faceState = computed<FaceState>(() => props.state ?? (props.thinking ? "think" : "idle"));

/**
 * The mood in force: the one passed, else the agent's own, else none at all.
 *
 * `still` is how a picker draws sixteen tiles that are not the agent without every one of them
 * reacting to a run happening in another pane — the gallery's board, and the row in Looks.
 */
const mood = computed<Mood | undefined>(() => (props.still ? undefined : (props.mood ?? agentMood.value)));

/** A photograph and a chat bubble cannot smile. What they can do, honestly (`avatars/mood.ts`). */
const badge = computed(() => (mood.value ? moodBadge(mood.value) : "none"));

/**
 * The two flat families, as markup built HERE and never by a caller.
 *
 * `v-html` with a value the component composed from `brand.ts` and a data URL that has already been
 * through `imageDataUrlProblem` — the same trade the wizard's row and the embed's seam make, and the
 * reason it is safe is that nothing in either string comes from free text.
 */
const flatMarkup = computed<string>(() => {
  const choice = chosen.value;
  const opts = { size: props.size, badge: badge.value, label: props.label ?? t("Your agent") };
  if (choice.kind === "image") return imageFaceSvg(choice.dataUrl, opts);
  if (choice.kind === "icon") return iconFaceSvg(opts);
  return "";
});

/**
 * A custom face's own rows, or a named drawing's cells — and NOTHING for the mark.
 *
 * The mark passes no `cells` on purpose: `PixelFace` only blinks, thinks and looks sorry for the
 * face it knows is the 00 face (`expressive`), and handing it the same eight rows as a "custom"
 * grid would trade all four expressions for a drawing it already had.
 */
const pixel = computed<{ cells?: string[]; colors?: Record<string, string> }>(() => {
  const choice = chosen.value;
  if (choice.kind !== "pixel") return {};
  if (choice.face === "custom") {
    const custom = customPixelCells(choice);
    return custom ? { cells: custom.rows, colors: custom.colors } : {};
  }
  return choice.face === "00" ? {} : { cells: PIXEL_FACE_CELLS[choice.face] };
});
</script>

<template>
  <BloubAvatar
    v-if="chosen.kind === 'bloub'"
    :shape="chosen.shape"
    :color="chosen.color"
    :expression="mood?.motion === 'idle' ? mood.expression : chosen.expression"
    :engine-state="mood && mood.motion !== 'idle' ? mood.motion : undefined"
    :size="size"
    :state="faceState"
    :paper="paper"
    :gaze="gaze"
    :label="label ?? t('Your agent')"
  />
  <!-- `{ kind: "none" }` draws nothing at all. Only the embed can choose it; the app's picker does
       not offer it, but a profile that arrived carrying one is honoured rather than overridden. -->
  <template v-else-if="chosen.kind === 'none'" />
  <!-- A photograph and the chat bubble: `brand.ts`'s own markup, so the app and the embed draw one
       face rather than two that resemble each other. The badge inside it is the mood, honestly. -->
  <span
    v-else-if="chosen.kind === 'image' || chosen.kind === 'icon'"
    class="agent-flat-face shrink-0"
    :style="{ width: `${size}px`, height: `${size}px` }"
    v-html="flatMarkup"
  />
  <PixelFace
    v-else
    :size="size"
    :cells="pixel.cells"
    :colors="pixel.colors"
    :state="state"
    :thinking="thinking"
    :mood="mood"
    :repeat="repeat"
    :self-animate="selfAnimate"
    :glow="glow"
  />
</template>

<style scoped>
/**
 * The badge's own motion, in the app's document.
 *
 * `:deep()` because the circles are inside a `v-html` and carry no scope attribute; the same two
 * keyframes live in `mini/mini-css.ts` for the widget's shadow root, which cannot see this sheet.
 * Both stop under `prefers-reduced-motion` and both stay VISIBLE when they do — the ring holds still
 * and the dot stops blinking, because the fact they carry is still true.
 */
.agent-flat-face {
  display: inline-flex;
  color: var(--color-ink);
}
.agent-flat-face :deep(svg) {
  width: 100%;
  height: 100%;
}
.agent-flat-face :deep(.mini-face-ring) {
  transform-origin: 50% 50%;
}
@media (prefers-reduced-motion: no-preference) {
  .agent-flat-face :deep(.mini-face-ring) {
    animation: agent-face-turn 1.1s linear infinite;
  }
  .agent-flat-face :deep(.mini-face-dot) {
    animation: agent-face-blink 1.2s ease-in-out infinite;
  }
}
@keyframes agent-face-turn {
  to {
    transform: rotate(360deg);
  }
}
@keyframes agent-face-blink {
  0%,
  100% {
    opacity: 1;
  }
  50% {
    opacity: 0.25;
  }
}
</style>
