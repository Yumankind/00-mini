<script setup lang="ts">
/**
 * "WORKS WITH ANY WEBSITE" — eleven platforms, one script tag, and the trademark line.
 *
 * EVERYTHING IS `currentColor`. No `--half-*` variable is read except the focus ring's accent, and
 * that one has a fallback — which is what lets the same markup sit in the Websites palette on `/`
 * (where it inherits warm paper and near-black ink, light and dark) and in a 420 px slide-over on
 * `/demo` (where it inherits the app's) without either surface declaring a palette for the other.
 * It is also the reason the marks are monochrome: eleven brand colours in a strip is a sticker
 * sheet, and a sticker sheet of OTHER PEOPLE'S marks reads as a partnership, which is the one thing
 * the disclaimer under it says this is not.
 *
 * THE HINT HAS ONE PLACE TO LAND, under the row rather than inside the tile. A tile is 88 px wide at
 * 375 px and a menu path is eight words; revealed in place it would either clip or push four rows of
 * logos down the page every time a thumb passed over one. So the row is a list of buttons, hovering
 * or focusing one writes its hint into a slot that is always two lines tall, and pressing one pins
 * it there — which is the only version that works on a phone, where there is no hover at all. The
 * hint is ALSO in each button as visually-hidden text, so a screen reader gets it from the button
 * itself rather than from a slot it would have to go looking for.
 */
import { computed, ref } from "vue";
import { PROVIDERS, PROVIDERS_DISCLAIMER, PROVIDERS_MARKS_CREDIT } from "./providers.js";

const props = withDefaults(
  defineProps<{
    /** The heading line. English default; `/demo` passes a translated one. */
    heading?: string;
    /** The one sentence under it. */
    sentence?: string;
    /**
     * The paid-plan note. `{platforms}` is filled from the data, so the sentence cannot name a
     * platform whose row stopped saying it — the one way this note could quietly become a lie.
     */
    planNote?: string;
    /** The trademark line. Defaults to the string both surfaces share. */
    disclaimer?: string;
  }>(),
  {
    heading: "Works with any website.",
    sentence: "One script tag, pasted once. No plugin, no build step.",
    planNote: "",
    disclaimer: PROVIDERS_DISCLAIMER,
  },
);

/** The platforms whose OWN help page says custom code needs a paying plan (`providers.ts`). */
const paidNames = computed(() => PROVIDERS.filter((p) => p.paid).map((p) => p.name).join(", "));
const planLine = computed(() =>
  props.planNote
    ? props.planNote
    : `Custom code needs a paid plan on ${paidNames.value} — each one says so on its own row.`,
);

/** Pinned by a press; cleared by pressing the same one again. */
const pinned = ref("");
/** Pointed at by a hover or a focus. The slot shows this, and falls back to the pin. */
const pointed = ref("");
const shownHint = computed(() => {
  const slug = pointed.value || pinned.value;
  return PROVIDERS.find((p) => p.slug === slug)?.hint ?? "";
});

function toggle(slug: string): void {
  pinned.value = pinned.value === slug ? "" : slug;
}
</script>

<template>
  <div class="providers">
    <h2 class="providers-title">{{ heading }}</h2>
    <p class="providers-line">{{ sentence }}</p>

    <ul class="providers-row">
      <li v-for="p in PROVIDERS" :key="p.slug">
        <button
          type="button"
          class="providers-item"
          :class="{ 'is-pinned': pinned === p.slug }"
          :title="p.hint"
          :aria-expanded="pinned === p.slug"
          @click="toggle(p.slug)"
          @mouseenter="pointed = p.slug"
          @mouseleave="pointed = pointed === p.slug ? '' : pointed"
          @focus="pointed = p.slug"
          @blur="pointed = pointed === p.slug ? '' : pointed"
        >
          <!-- The mark is decoration: the platform's NAME is right under it in text, and a screen
               reader reading "WordPress" twice learns nothing the second time. -->
          <svg
            class="providers-mark"
            :class="{ 'is-stroked': p.stroked }"
            :viewBox="p.box"
            width="28"
            height="28"
            aria-hidden="true"
            focusable="false"
          >
            <path :d="p.path" />
          </svg>
          <span class="providers-name">{{ p.name }}</span>
          <!-- Always in the accessibility tree, never on the screen: the slot below is a visual
               convenience, and a reader who cannot see it still gets the path from the button. -->
          <span class="providers-sr">{{ p.hint }}</span>
        </button>
      </li>
    </ul>

    <!-- Two lines tall whether or not anything is in it, so passing a pointer over the row never
         moves the paragraph under it. `aria-hidden`: every hint it can show is already inside the
         button that shows it. -->
    <p class="providers-hint" aria-hidden="true">{{ shownHint }}</p>

    <p class="providers-plan">{{ planLine }}</p>
    <p class="providers-note">{{ disclaimer }}</p>
    <p class="providers-credit">{{ PROVIDERS_MARKS_CREDIT }}</p>
  </div>
</template>

<style scoped>
.providers-title {
  margin: 0;
  max-width: 22rem;
  font-size: clamp(28px, 3.6vw, 44px);
  line-height: 1.08;
  font-weight: 600;
  letter-spacing: -0.03em;
}
.providers-line {
  margin: 16px 0 0;
  max-width: 34rem;
  font-size: 15px;
  line-height: 1.7;
  opacity: 0.74;
}

/* Six across on a desktop band (eleven platforms and the HTML row make two clean rows of six),
   four on a tablet or a slide-over, three at 375 px. Written out rather than left to `auto-fit`,
   because `auto-fit` on a 56 rem band with an 88 px minimum lays out NINE and the strip stops
   reading as a set of platforms and starts reading as a wall. */
.providers-row {
  display: grid;
  grid-template-columns: repeat(6, minmax(0, 1fr));
  gap: 10px;
  margin: 28px 0 0;
  padding: 0;
  list-style: none;
}
@media (max-width: 780px) {
  .providers-row {
    grid-template-columns: repeat(4, minmax(0, 1fr));
  }
}
@media (max-width: 460px) {
  .providers-row {
    grid-template-columns: repeat(3, minmax(0, 1fr));
  }
}

.providers-item {
  position: relative;
  display: flex;
  width: 100%;
  flex-direction: column;
  align-items: center;
  gap: 8px;
  border: 1px solid color-mix(in srgb, currentColor 12%, transparent);
  border-radius: 14px;
  padding: 14px 6px 12px;
  background: color-mix(in srgb, currentColor 3%, transparent);
  color: inherit;
  font: inherit;
  cursor: pointer;
  transition:
    background 140ms ease-out,
    border-color 140ms ease-out;
}
.providers-item:hover,
.providers-item.is-pinned {
  background: color-mix(in srgb, currentColor 8%, transparent);
  border-color: color-mix(in srgb, currentColor 26%, transparent);
}
.providers-item:focus-visible {
  outline: 2px solid var(--half-accent, currentColor);
  outline-offset: 2px;
}
.providers-mark {
  display: block;
  flex: none;
  fill: currentColor;
}
/* Tabler's `code` is drawn with a stroke, and the ten brand marks are filled. One flag rather than
   two components: the difference is two attributes. */
.providers-mark.is-stroked {
  fill: none;
  stroke: currentColor;
  stroke-width: 2;
  stroke-linecap: round;
  stroke-linejoin: round;
}
.providers-name {
  font-size: 11.5px;
  line-height: 1.3;
  text-align: center;
  opacity: 0.82;
}

/* The slot. Two lines at this size, always, so the page below it never jumps. */
.providers-hint {
  margin: 14px 0 0;
  min-height: 2.6em;
  max-width: 34rem;
  font-size: 12.5px;
  line-height: 1.3;
  opacity: 0.78;
}
.providers-plan,
.providers-note,
.providers-credit {
  margin: 10px 0 0;
  max-width: 38rem;
  font-size: 11.5px;
  line-height: 1.55;
  opacity: 0.66;
}
.providers-note {
  border-inline-start: 2px solid color-mix(in srgb, currentColor 22%, transparent);
  padding-inline-start: 10px;
}
.providers-credit {
  opacity: 0.5;
}

/* "In the tree, off the screen". `clip-path` rather than `display: none` or a zero size, both of
   which take the text out of the accessibility tree as well — which is the one thing this span is
   for. It is absolute against the button (`position: relative` above), not against the page. */
.providers-sr {
  position: absolute;
  width: 1px;
  height: 1px;
  margin: -1px;
  padding: 0;
  overflow: hidden;
  clip-path: inset(50%);
  white-space: nowrap;
  border: 0;
}

@media (prefers-reduced-motion: reduce) {
  .providers-item {
    transition: none;
  }
}
</style>
