<script setup lang="ts">
/**
 * "CUSTOMISE" ON `/demo` — the wizard's two blocks, live on the demo's own widget.
 *
 * ── THE TWO BLOCKS, AND WHERE THEY COME FROM ───────────────────────────────────────────────────
 *
 * **Looks** is `src/avatars/looks.ts`'s row — the same `looksItems` / `looksCarousel` / `looksChoiceFor`
 * the app's Looks pane and the embed's wizard both drive, so the faces on offer here are the faces the
 * product offers and cannot drift from them. **Where it sits** is `embed/src/site-config.ts`'s own
 * vocabulary, by its own names: `MINI_POSITIONS`, `MINI_SIZES`, `MINI_THEMES`, `MINI_LAUNCHERS`,
 * `MINI_PANELS`. Nothing here invents a control.
 *
 * ── WHY THE WIDGET IS RESTARTED AND NOT POKED ──────────────────────────────────────────────────
 *
 * Every choice writes a new SITE FILE (`customise.ts`), and the widget reads its settings from the
 * carrier when it starts (`embed/src/loader.ts`). So applying a change means: store it, tear the
 * widget down, start it again. That is one line slower than reaching into the panel and moving the
 * pill, and it is the only version that is true — an owner's change to their own `site.json` takes
 * effect on the visitor's next load, and this is that, at demo speed.
 *
 * `AgentFace` is the app's own face component and it is used here with an explicit `choice`, so what
 * the preview draws and what the widget will wear are the same drawing rather than two.
 *
 * Every word a person reads in this panel is KEYED: it is product UI.
 */
import { computed, ref, watch } from "vue";
import AgentFace from "../components/AgentFace.vue";
import { useT } from "../i18n/vue.js";
import { looksCarousel, looksChoiceFor, looksGlyph, looksIndexOf, looksItems, type LooksItem } from "../avatars/looks.js";
import type { AvatarChoice } from "../avatars/choice.js";
import {
  MINI_LAUNCHERS,
  MINI_PANELS,
  MINI_POSITIONS,
  MINI_SIZES,
  MINI_THEMES,
  defaultAppearance,
  type MiniLauncher,
  type MiniPanelStyle,
  type MiniPosition,
  type MiniSize,
  type MiniTheme,
  type SiteAppearance,
} from "../../embed/src/site-config.js";
import { demoSiteConfig } from "./site-config.js";
import { storeAppearance, storedAppearance } from "./customise.js";

const emit = defineEmits<{ (e: "apply"): void }>();
const { t } = useT();

/** The document's own block, with whatever this visit already chose over it. */
const base: SiteAppearance = { ...defaultAppearance(), ...demoSiteConfig().appearance };
const chosen = ref<SiteAppearance>({ ...base, ...(storedAppearance() ?? {}) });

/** The face row. `includeNone: true` because a launcher with no face at all is a real answer here. */
const items = looksItems({ includeNone: true });
const faceIndex = ref(Math.max(0, looksIndexOf(items, chosen.value.avatar)));
/**
 * The five slots the row draws, as `looksCarousel` hands them back. Flattened into a list here purely
 * so the template is a `v-for` and not five near-identical blocks; the ARITHMETIC — which wraps, and
 * why the outer hints vanish on a short row — stays in `avatars/looks.ts` where both other surfaces
 * read it from.
 */
const slots = computed(() => {
  const view = looksCarousel(items, faceIndex.value);
  const count = items.length;
  const step = (n: number): number => ((view.index + n) % count + count) % count;
  return [
    { item: view.beforePrev, index: step(-2), size: 26 },
    { item: view.prev, index: view.prevIndex, size: 40 },
    { item: view.current, index: view.index, size: 64 },
    { item: view.next, index: view.nextIndex, size: 40 },
    { item: view.afterNext, index: step(2), size: 26 },
  ].filter((slot) => slot.item !== null);
});
const centre = computed(() => items[faceIndex.value] ?? null);

/** The accents the demo offers. Studio Vela's teal first, because it is the shop's own colour. */
const ACCENTS: { id: string; hex: string }[] = [
  { id: "teal", hex: "#2c8f8a" },
  { id: "coral", hex: "#f0555f" },
  { id: "amber", hex: "#ecc36b" },
  { id: "violet", hex: "#8b5cf6" },
  { id: "graphite", hex: "#3a3f52" },
];

/**
 * What one row entry would be worn as, at the colour that is chosen.
 *
 * `null` for exactly two entries — "a picture" and "a photo" — because neither can be worn until
 * somebody has supplied one, and the demo supplies neither (an upload control on a page whose whole
 * subject is somebody else's website would be a fourth thing to explain). They draw their glyph and
 * choosing them keeps the face that is on, which is the product's own behaviour for an empty slot.
 */
function choiceFor(item: LooksItem | null): AvatarChoice | null {
  return item ? looksChoiceFor(item, chosen.value.accent ?? ACCENTS[0]!.hex, null, null) : null;
}

function pickFace(index: number): void {
  const count = items.length;
  faceIndex.value = ((Math.trunc(index) % count) + count) % count;
  const worn = choiceFor(items[faceIndex.value] ?? null);
  if (worn) chosen.value = { ...chosen.value, avatar: worn };
}

function set<K extends keyof SiteAppearance>(key: K, value: SiteAppearance[K]): void {
  chosen.value = { ...chosen.value, [key]: value };
}

/**
 * The colour is TWO things and they move together: the widget's accent, and — when the face is a
 * bloub — the bloub's own ink. They are separate fields in the document (`appearance.accent` and
 * `appearance.avatar.color`), and a swatch that changed only one of them would leave a teal pill with
 * a coral face and no way to say why.
 */
function pickAccent(hex: string): void {
  const avatar = chosen.value.avatar;
  chosen.value = {
    ...chosen.value,
    accent: hex,
    ...(avatar.kind === "bloub" ? { avatar: { ...avatar, color: hex } } : {}),
  };
}

/**
 * APPLIED AS YOU CHOOSE, not behind a button.
 *
 * The app's Looks pane has "Use this face" because arrowing through fifteen faces would write
 * `profile.json` fifteen times. Nothing is written to disk here — one `sessionStorage` key and one
 * widget restart — and the whole point of the panel is that the reader SEES the pill move. A button
 * between the choice and the movement would be a button between the promise and the proof.
 */
watch(
  chosen,
  (next) => {
    storeAppearance(next);
    emit("apply");
  },
  { deep: true },
);

function reset(): void {
  faceIndex.value = Math.max(0, looksIndexOf(items, base.avatar));
  chosen.value = { ...base };
}
</script>

<template>
  <div class="demo-cust">
    <!-- ── the face ────────────────────────────────────────────────────────────────────────── -->
    <section class="demo-cust-block">
      <h3 class="demo-cust-h">{{ t("Looks") }}</h3>
      <p class="demo-cust-note">{{ t("The face the companion wears on this website.") }}</p>

      <div class="demo-cust-row">
        <button type="button" class="demo-cust-arrow" :aria-label="t('Previous')" @click="pickFace(faceIndex - 1)">‹</button>
        <div class="demo-cust-stage">
          <button
            v-for="(slot, n) in slots"
            :key="`${slot.index}-${n}`"
            type="button"
            class="demo-cust-slot"
            :class="{ 'is-on': slot.index === faceIndex }"
            :aria-label="slot.item?.label ?? ''"
            @click="pickFace(slot.index)"
          >
            <AgentFace
              v-if="choiceFor(slot.item)"
              :choice="choiceFor(slot.item)!"
              :size="slot.size"
              :gaze="false"
              still
              paper="var(--color-panel)"
            />
            <!-- The two entries nobody has supplied a picture for. `looksGlyph` is the product's own
                 placeholder, built by this app and never by anything a caller wrote. -->
            <span
              v-else
              class="demo-cust-glyph"
              v-html="looksGlyph(slot.item?.kind === 'none' ? 'none' : slot.item?.kind === 'image' ? 'photo' : 'picture', slot.size)"
            />
          </button>
        </div>
        <button type="button" class="demo-cust-arrow" :aria-label="t('Next')" @click="pickFace(faceIndex + 1)">›</button>
      </div>
      <p class="demo-cust-face-name">{{ centre?.label }}</p>

      <div class="demo-cust-swatches" role="group" :aria-label="t('Colour')">
        <button
          v-for="accent in ACCENTS"
          :key="accent.id"
          type="button"
          class="demo-cust-swatch"
          :class="{ 'is-on': chosen.accent === accent.hex }"
          :style="{ background: accent.hex }"
          :aria-label="t('Colour')"
          @click="pickAccent(accent.hex)"
        />
      </div>
    </section>

    <!-- ── where it sits ───────────────────────────────────────────────────────────────────── -->
    <section class="demo-cust-block">
      <h3 class="demo-cust-h">{{ t("Where it sits") }}</h3>
      <p class="demo-cust-note">{{ t("A corner is furniture on somebody's page, so it is physical: left means left in every language.") }}</p>

      <p class="demo-cust-label">{{ t("Corner") }}</p>
      <div class="demo-cust-chips">
        <button
          v-for="position in MINI_POSITIONS"
          :key="position"
          type="button"
          class="demo-cust-chip"
          :class="{ 'is-on': chosen.position === position }"
          @click="set('position', position as MiniPosition)"
        >{{ position }}</button>
      </div>

      <p class="demo-cust-label">{{ t("Size") }}</p>
      <div class="demo-cust-chips">
        <button
          v-for="size in MINI_SIZES"
          :key="size"
          type="button"
          class="demo-cust-chip"
          :class="{ 'is-on': chosen.size === size }"
          @click="set('size', size as MiniSize)"
        >{{ size }}</button>
      </div>

      <p class="demo-cust-label">{{ t("Launcher") }}</p>
      <div class="demo-cust-chips">
        <button
          v-for="launcher in MINI_LAUNCHERS"
          :key="launcher"
          type="button"
          class="demo-cust-chip"
          :class="{ 'is-on': chosen.launcher === launcher }"
          @click="set('launcher', launcher as MiniLauncher)"
        >{{ launcher }}</button>
      </div>

      <p class="demo-cust-label">{{ t("Panel") }}</p>
      <div class="demo-cust-chips">
        <button
          v-for="panel in MINI_PANELS"
          :key="panel"
          type="button"
          class="demo-cust-chip"
          :class="{ 'is-on': chosen.panel === panel }"
          @click="set('panel', panel as MiniPanelStyle)"
        >{{ panel }}</button>
      </div>

      <p class="demo-cust-label">{{ t("Theme") }}</p>
      <div class="demo-cust-chips">
        <button
          v-for="theme in MINI_THEMES"
          :key="theme"
          type="button"
          class="demo-cust-chip"
          :class="{ 'is-on': chosen.theme === theme }"
          @click="set('theme', theme as MiniTheme)"
        >{{ theme }}</button>
      </div>
    </section>

    <p class="demo-cust-foot">
      {{ t("Kept for this visit only, in this tab. Your own site's settings live in one file you control.") }}
      <button type="button" class="demo-cust-reset" @click="reset">{{ t("Put it back") }}</button>
    </p>
  </div>
</template>
