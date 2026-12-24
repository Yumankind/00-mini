<script setup lang="ts">
/**
 * SETTINGS → LOOKS — one panel: the face, its colour, its name, and the language it speaks.
 *
 * THE ROW IS SHARED WITH THE EMBED, model and pixels both: the order, the wrap and the five slots are
 * `avatars/looks.ts`, and the class names and CSS are `mini/mini-css.ts`'s `LOOKS_CSS` — the same
 * string the wizard's shadow root carries, injected here into the app's own document because the
 * widget's sheet lives in a shadow root this pane cannot reach.
 *
 * WHAT IT WRITES: `profile.json`, and only `displayName` and `avatar` (`state/agent.ts::saveProfile`
 * → `OwnedAgent.updateProfile`, a read-modify-write so nothing else in the document is lost). The
 * language is not the agent's at all — it is this reader's, in this browser's own settings store
 * (`state/language.ts`), and it travels with nothing.
 *
 * WHY A DRAFT AND A BUTTON. Arrowing through fifteen faces would otherwise write the profile fifteen
 * times on the way to one face. So the row picks, the centre shows what is picked at the size the
 * sidebar will draw it, and "Use this face" is the single write.
 */
import { computed, onBeforeUnmount, onMounted, ref, watch } from "vue";
import AgentFace from "./AgentFace.vue";
import TablerIcon from "./TablerIcon.vue";
import { avatarChoice, profile, saveProfile } from "../state/agent.js";
import {
  customFaceFromCells,
  defaultAvatarChoice,
  imageDataUrlProblem,
  isHexColor,
  sameAvatarChoice,
  type AvatarChoice,
} from "../avatars/choice.js";
import {
  imageProblemLine,
  looksCarousel,
  looksChoiceFor,
  looksGlyph,
  looksIndexOf,
  looksItems,
  type LooksItem,
} from "../avatars/looks.js";
import { RESTING_MOOD, type Mood } from "../avatars/mood.js";
import { BLOUB_COLORS } from "../avatars/catalog.js";
import { imageToCells } from "../avatars/pixel.js";
import { decodePicture, squarePictureDataUrl } from "../avatars/picture.js";
import { LOOKS_CSS } from "../mini/mini-css.js";
import { PICKABLE_LANGUAGES } from "../i18n/languages.js";
import { chooseLanguage, languagePreference } from "../state/language.js";
import { useT } from "../i18n/vue.js";

const { t } = useT();

/** The three sizes of the row, from DESIGN.md's pickers: the one you are on, its neighbours, a hint. */
const BIG = 96;
const NEAR = 56;
const FAR = 34;

/**
 * What the swatches hold for a face that carries no colour of its own — the phosphor mint, AS A HEX.
 *
 * `BLOUB_COLORS` keys this app's six accents as `00-mint` and upstream's twelve as their own ids, and
 * only the second kind is something `resolveBloubColor` can resolve: `00-mint` falls through to the
 * engine's default ink, which is near-black, which is what the whole bloub half of the row was drawn
 * in the first time it was looked at (the live check, 2026-09-11).
 */
const DEFAULT_SWATCH = BLOUB_COLORS.find((c) => c.id === "00-mint")?.hex ?? "#4ade9b";

/**
 * The shared pixels, in the app's document.
 *
 * `MiniWidget` puts the whole sheet inside a shadow root, which is exactly what an embeddable widget
 * wants and exactly what a pane in this app cannot read. So the one block both surfaces share is
 * exported on its own and injected here, once, keyed by an attribute so a second mount is free.
 */
function ensureLooksCss(): void {
  if (typeof document === "undefined" || document.querySelector("style[data-looks]")) return;
  const style = document.createElement("style");
  style.setAttribute("data-looks", "");
  style.textContent = LOOKS_CSS;
  document.head.append(style);
}
ensureLooksCss();
onMounted(ensureLooksCss);

// ── The row ───────────────────────────────────────────────────────────────────────────────────────
/**
 * The app's row has no "no face" entry: a sidebar whose agent has no face is a row of text where a
 * person looks for their agent. `{ kind: "none" }` is the embed's answer, where the owner is deciding
 * about their own website's furniture.
 */
const items = computed<LooksItem[]>(() => looksItems());
const at = ref(0);
const view = computed(() => looksCarousel(items.value, at.value));

/** The colour the swatches hold. Kept apart from the face, so walking past a pixel face loses nothing. */
const color = ref(storedColor(avatarChoice.value));
/** A picture, once somebody has dropped one in. The one entry in the row that has to be supplied. */
const picture = ref<AvatarChoice | null>(null);
/** A photograph, kept as a photograph — the other entry that has to be supplied (2026-09-12). */
const photo = ref<AvatarChoice | null>(null);

/**
 * The colour to hold for a face that has none of its own.
 *
 * THE HEX AND NOT THE CATALOGUE ID. `BLOUB_COLORS` keys this app's six accents as `00-mint` and the
 * rest as upstream's own ids, and only the second kind is something `resolveBloubColor` can resolve:
 * `00-mint` falls through to the engine's default ink, which is near-black, which is what the whole
 * bloub half of the row was drawn in the first time it was looked at.
 */
function storedColor(choice: AvatarChoice): string {
  return choice.kind === "bloub" ? choice.color : DEFAULT_SWATCH;
}

/**
 * What goes IN the profile for one swatch: upstream's own id where the colour has one, the hex where
 * it is one of this app's accents. `resolveBloubColor` reads both, and an upstream colour stored as
 * the word it is survives a future change to that word's value.
 */
function swatchValue(entry: (typeof BLOUB_COLORS)[number]): string {
  return entry.from === "bloub" ? entry.id : entry.hex;
}
const swatchHex = (value: string): string =>
  isHexColor(value) ? value : (BLOUB_COLORS.find((c) => swatchValue(c) === value)?.hex ?? value);

/** A hex the browser's own picker gave us, or the one to show it when it opens. */
const customHex = computed(() => (isHexColor(color.value) ? color.value.slice(0, 7) : "#4ade9b"));

/** The face the row is offering — `null` only for the picture entry before there is a picture. */
const draft = computed<AvatarChoice | null>(() => {
  const item = view.value.current;
  return item ? looksChoiceFor(item, color.value, picture.value, photo.value) : null;
});
const shown = computed<AvatarChoice>(() => draft.value ?? avatarChoice.value);
const applied = computed(() => !!draft.value && sameAvatarChoice(draft.value, avatarChoice.value));
const isBloub = computed(() => view.value.current?.kind === "bloub");
const isPicture = computed(() => view.value.current?.kind === "picture");
const isPhoto = computed(() => view.value.current?.kind === "image");
/** The two families that cannot smile, and therefore the two that get the honest sentence. */
const isFlat = computed(() => view.value.current?.kind === "image" || view.value.current?.kind === "icon");

/** Open on the face the agent is wearing, and follow it if something else changes it underneath. */
function openOnCurrent(): void {
  at.value = looksIndexOf(items.value, avatarChoice.value);
  color.value = storedColor(avatarChoice.value);
  if (avatarChoice.value.kind === "pixel" && avatarChoice.value.face === "custom") picture.value = avatarChoice.value;
  // The photograph in force comes back too, so the row re-opens ON it rather than on the glyph that
  // means "choose one" — the same rule the picture entry has followed since it existed.
  if (avatarChoice.value.kind === "image") photo.value = avatarChoice.value;
}
openOnCurrent();
watch(avatarChoice, openOnCurrent);

function go(next: number): void {
  at.value = looksCarousel(items.value, next).index;
}

/** A swipe is the same two answers as the arrows. Horizontal only, and 32 px before it counts. */
let touchFrom: number | null = null;
function onTouchStart(event: TouchEvent): void {
  touchFrom = event.touches[0]?.clientX ?? null;
}
function onTouchEnd(event: TouchEvent): void {
  const from = touchFrom;
  touchFrom = null;
  const to = event.changedTouches[0]?.clientX;
  if (from === null || to === undefined || Math.abs(to - from) < 32) return;
  go(to < from ? view.value.nextIndex : view.value.prevIndex);
}

function faceFor(item: LooksItem): AvatarChoice | null {
  return looksChoiceFor(item, color.value, picture.value, photo.value);
}

/**
 * The five places, in the order they are drawn. Built here rather than in the template so the two
 * "near" slots and the two "far" ones are one list with one set of rules, and so `vue-tsc` has
 * something to check: a slot is an item, a position, a size and where a click goes.
 */
interface LooksSlot {
  key: string;
  item: LooksItem;
  pos: "far" | "near" | "current";
  size: number;
  index: number;
}
const slots = computed<LooksSlot[]>(() => {
  const v = view.value;
  const wanted: [LooksItem | null, LooksSlot["pos"], number, number][] = [
    [v.beforePrev, "far", FAR, v.prevIndex - 1],
    [v.prev, "near", NEAR, v.prevIndex],
    [v.current, "current", BIG, v.index],
    [v.next, "near", NEAR, v.nextIndex],
    [v.afterNext, "far", FAR, v.nextIndex + 1],
  ];
  return wanted.flatMap(([item, pos, size, index], slot) =>
    item ? [{ key: `${slot}-${item.id}`, item, pos, size, index }] : [],
  );
});

// ── The write ─────────────────────────────────────────────────────────────────────────────────────
const applying = ref(false);
const faceError = ref("");

async function useThis(): Promise<void> {
  const choice = draft.value;
  if (!choice) return;
  applying.value = true;
  faceError.value = "";
  try {
    await saveProfile({ avatar: choice });
  } catch (err) {
    faceError.value = err instanceof Error ? err.message : String(err);
  } finally {
    applying.value = false;
  }
}

function backTo00(): void {
  go(looksIndexOf(items.value, defaultAvatarChoice()));
}

// ── From a picture ────────────────────────────────────────────────────────────────────────────────
const pictureError = ref("");
const pictureName = ref("");
const invert = ref(false);

async function readFile(file: File): Promise<void> {
  pictureError.value = "";
  try {
    const { image } = await decodePicture(file);
    const made = customFaceFromCells(imageToCells(image, 8, { invert: invert.value }));
    if (!made) throw new Error(t("that picture reduced to nothing a face can hold"));
    picture.value = made;
    pictureName.value = file.name;
  } catch (err) {
    pictureError.value = t("Could not read that picture — {reason}", {
      reason: (err as Error)?.message ?? t("unknown"),
    });
  }
}

function onPick(event: Event): void {
  const file = (event.target as HTMLInputElement).files?.[0];
  if (file) void readFile(file);
}
function onDrop(event: DragEvent): void {
  event.preventDefault();
  const file = event.dataTransfer?.files?.[0];
  if (file) void readFile(file);
}

// ── A photograph, kept as one (2026-09-12) ────────────────────────────────────────────────────────
/**
 * The other picture door, and the one that writes BYTES into `profile.json`.
 *
 * `squarePictureDataUrl` centre-crops to 128 × 128 and re-encodes before anything is stored, so the
 * profile stays a profile (`avatars/choice.ts` argues the cap at length). Anything that is still over
 * it afterwards is REFUSED with the sentence, never trimmed into a broken `<img>`.
 */
const photoError = ref("");
const photoName = ref("");

async function readPhoto(file: File): Promise<void> {
  photoError.value = "";
  try {
    const dataUrl = await squarePictureDataUrl(file);
    const problem = imageDataUrlProblem(dataUrl);
    if (problem) throw new Error(imageProblemLine(problem));
    photo.value = { kind: "image", dataUrl };
    photoName.value = file.name;
  } catch (err) {
    photoError.value = t("Could not read that picture — {reason}", {
      reason: (err as Error)?.message ?? t("unknown"),
    });
  }
}

function onPickPhoto(event: Event): void {
  const file = (event.target as HTMLInputElement).files?.[0];
  if (file) void readPhoto(file);
}
function onDropPhoto(event: DragEvent): void {
  event.preventDefault();
  const file = event.dataTransfer?.files?.[0];
  if (file) void readPhoto(file);
}

// ── The preview face is alive (2026-09-12) ────────────────────────────────────────────────────────
/**
 * A SHORT DEMO LOOP UNDER THE ROW — curious, a wink, and back to resting.
 *
 * The row itself holds STILL: five tiles each playing their own clip is a fairground, and the
 * question that row is asking is "which shape", not "how does it move". So the one face that moves is
 * the small one beside "Use this face", which is the face at the size the sidebar will actually draw
 * it — and what it demonstrates is that the family is alive at all, which is the one thing a still
 * picker cannot say.
 *
 * A `setTimeout` chain and not an interval, because the three beats are three different lengths; it
 * stops on unmount and never starts under `prefers-reduced-motion`, where a face that changed by
 * itself would be exactly what the person asked not to see.
 */
const DEMO: { mood: Mood; ms: number }[] = [
  { mood: { expression: "curieux", motion: "idle" }, ms: 1600 },
  { mood: { expression: "neutre", motion: "wink" }, ms: 1100 },
  { mood: { ...RESTING_MOOD }, ms: 2600 },
];
const demoAt = ref(0);
const demoMood = computed<Mood>(() => DEMO[demoAt.value % DEMO.length]?.mood ?? RESTING_MOOD);
let demoTimer: ReturnType<typeof setTimeout> | undefined;

function stepDemo(): void {
  demoAt.value = (demoAt.value + 1) % DEMO.length;
  demoTimer = setTimeout(stepDemo, DEMO[demoAt.value]?.ms ?? 2000);
}

onMounted(() => {
  const still = typeof window !== "undefined" && window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
  if (!still) demoTimer = setTimeout(stepDemo, DEMO[0].ms);
});
onBeforeUnmount(() => {
  if (demoTimer) clearTimeout(demoTimer);
});

// ── The name ──────────────────────────────────────────────────────────────────────────────────────
const name = ref(profile.value?.displayName ?? "");
const nameSaving = ref(false);
const nameSaved = ref(false);
const nameError = ref("");
watch(profile, (next) => {
  if (!nameSaving.value) name.value = next?.displayName ?? "";
});
const nameChanged = computed(() => name.value.trim() !== (profile.value?.displayName ?? "") && !!name.value.trim());

async function saveName(): Promise<void> {
  const next = name.value.trim();
  if (!next) return;
  nameSaving.value = true;
  nameError.value = "";
  try {
    await saveProfile({ displayName: next });
    nameSaved.value = true;
    setTimeout(() => (nameSaved.value = false), 2000);
  } catch (err) {
    nameError.value = err instanceof Error ? err.message : String(err);
  } finally {
    nameSaving.value = false;
  }
}

// ── The language ──────────────────────────────────────────────────────────────────────────────────
function pickLanguage(event: Event): void {
  void chooseLanguage((event.target as HTMLSelectElement).value);
}
</script>

<template>
  <div class="h-full ia-scroll">
    <div class="max-w-2xl mx-auto px-4 py-6">
      <section class="panel p-4">
        <h2 class="text-[14px] font-semibold tracking-tight">{{ t("Its face") }}</h2>
        <p class="mt-1 text-[12.5px] text-[var(--color-ink-dim)]">
          {{ t("Drawn everywhere this agent is: the sidebar, the header, an empty thread and the widget on the landing page. It is kept in the profile, so it travels with the agent.") }}
        </p>

        <!-- ── the row ─────────────────────────────────────────────────────────────────────── -->
        <div class="mini-looks mt-4">
          <div
            class="mini-looks-row"
            role="group"
            :aria-label="t('Its face')"
            @keydown.left.prevent="go(view.prevIndex)"
            @keydown.right.prevent="go(view.nextIndex)"
            @touchstart.passive="onTouchStart"
            @touchend="onTouchEnd"
          >
            <button type="button" class="mini-looks-arrow" :aria-label="t('The face before')" @click="go(view.prevIndex)">‹</button>
            <div class="mini-looks-track">
              <button
                v-for="slot in slots"
                :key="slot.key"
                type="button"
                class="mini-looks-item"
                :data-pos="slot.pos"
                :aria-current="slot.pos === 'current' ? 'true' : undefined"
                :aria-label="slot.item.label"
                @click="go(slot.index)"
              >
                <span class="mini-looks-face" :style="{ width: `${slot.size}px`, height: `${slot.size}px` }">
                  <!-- The picture entry before there is a picture: a photograph's own glyph, the same
                       markup the wizard draws (`avatars/looks.ts`). -->
                  <span v-if="slot.item.kind === 'picture' && !picture" v-html="looksGlyph('picture', slot.size)" />
                  <!-- The photo entry before anybody has chosen one: the head-and-shoulders glyph. -->
                  <span v-else-if="slot.item.kind === 'image' && !photo" v-html="looksGlyph('photo', slot.size)" />
                  <!-- `still`: the row is asking which SHAPE, so five tiles do not each play a clip. -->
                  <AgentFace v-else still :size="slot.size" :choice="faceFor(slot.item) ?? undefined" :label="slot.item.label" />
                </span>
              </button>
            </div>
            <button type="button" class="mini-looks-arrow" :aria-label="t('The face after')" @click="go(view.nextIndex)">›</button>
          </div>
          <p class="mini-looks-name">
            {{ view.current?.label }}
            <span class="mini-looks-of">{{ t("{n} of {total}", { n: view.index + 1, total: view.count }) }}</span>
          </p>
        </div>

        <!-- ── (a) the colour, for a bloub ─────────────────────────────────────────────────── -->
        <div v-if="isBloub" class="mt-4">
          <h3 class="ia-label">{{ t("Colour") }}</h3>
          <p class="mt-1 text-[12px] text-[var(--color-ink-faint)]">
            {{ t("The eyes are holes in the body, so they take the colour that reads against it — white on a dark face, black on a light one.") }}
          </p>
          <div class="mini-looks-swatches mt-2">
            <button
              v-for="c in BLOUB_COLORS"
              :key="c.id"
              type="button"
              class="mini-looks-swatch"
              :data-on="color === swatchValue(c) ? '1' : '0'"
              :style="{ background: c.hex }"
              :title="c.name"
              :aria-label="c.name"
              :aria-pressed="color === swatchValue(c)"
              @click="color = swatchValue(c)"
            />
            <label
              class="mini-looks-swatch mini-looks-pick"
              :data-on="isHexColor(color) && !BLOUB_COLORS.some((c) => swatchValue(c) === color) ? '1' : '0'"
              :style="{ background: customHex }"
              :title="t('A colour of your own')"
            >
              <input type="color" :value="customHex" :aria-label="t('A colour of your own')" @input="color = ($event.target as HTMLInputElement).value" />
            </label>
            <span class="mini-looks-hex">{{ swatchHex(color) }}</span>
          </div>
        </div>

        <!-- the picture entry's own door -->
        <div v-if="isPicture" class="ap-drop mt-4" @dragover.prevent @drop="onDrop">
          <div class="flex flex-wrap items-center gap-3">
            <input type="file" accept="image/*" class="text-[12px]" :aria-label="t('Choose a picture')" @change="onPick" />
            <label class="flex items-center gap-1.5 text-[12px] text-[var(--color-ink-dim)]">
              <input v-model="invert" type="checkbox" /> {{ t("invert") }}
            </label>
            <span v-if="pictureName" class="text-[12px] text-[var(--color-ink-faint)]">{{ pictureName }}</span>
          </div>
          <p v-if="pictureError" class="mt-2 text-[12px] text-[var(--color-red)]">{{ pictureError }}</p>
          <p v-else class="mt-2 text-[12px] text-[var(--color-ink-faint)]">
            {{ t("Drop an image here, or choose one.") }}
            {{ t("Any image, box-averaged down to eight squares and lit where it is brighter than the picture's own threshold. It is stored as the picture's cells, not as the picture.") }}
          </p>
        </div>

        <!-- the photo entry's own door: a picture kept as a picture -->
        <div v-if="isPhoto" class="ap-drop mt-4" @dragover.prevent @drop="onDropPhoto">
          <div class="flex flex-wrap items-center gap-3">
            <input
              type="file"
              accept="image/png,image/jpeg,image/webp"
              class="text-[12px]"
              :aria-label="t('Choose a picture')"
              @change="onPickPhoto"
            />
            <span v-if="photoName" class="text-[12px] text-[var(--color-ink-faint)]">{{ photoName }}</span>
          </div>
          <p v-if="photoError" class="mt-2 text-[12px] text-[var(--color-red)]">{{ photoError }}</p>
          <p v-else class="mt-2 text-[12px] text-[var(--color-ink-faint)]">
            {{ t("Drop an image here, or choose one.") }}
            {{ t("A square picture reads best. It is stored in the profile, so it is shrunk to 128 pixels first.") }}
          </p>
        </div>

        <!-- the honest sentence, on the two families that have no expressions -->
        <p v-if="isFlat" class="mt-3 text-[12px] text-[var(--color-ink-faint)]">
          {{ t("This face has no expressions; it shows a dot when the agent is busy or needs you.") }}
        </p>

        <!-- ── the one write ───────────────────────────────────────────────────────────────── -->
        <div class="mt-4 pt-4 border-t border-[var(--color-line)] flex flex-wrap items-center gap-3">
          <!-- The one face on this screen that MOVES: a short demo loop, so the owner can see the
               family is alive before they commit to it. -->
          <AgentFace :size="32" :choice="shown" :mood="demoMood" repeat />
          <div class="min-w-0 text-[12px] text-[var(--color-ink-faint)]">
            {{ applied ? t("Everything on screen is already wearing it.") : t("Nothing has changed yet — press Use this face.") }}
          </div>
          <div class="ml-auto flex items-center gap-2">
            <button
              type="button"
              class="ia-btn ia-btn-ghost h-9 px-3 text-[12.5px]"
              :disabled="view.current?.id === 'pixel-00'"
              @click="backTo00()"
            >
              {{ t("Back to 00") }}
            </button>
            <button
              type="button"
              class="ia-btn ia-btn-primary h-9 px-3 text-[12.5px]"
              :disabled="applied || applying || !draft"
              @click="useThis()"
            >
              {{ applying ? t("Saving…") : t("Use this face") }}
            </button>
          </div>
        </div>
        <p v-if="faceError" class="mt-2 text-[12px] text-[var(--color-red)]">{{ faceError }}</p>

        <!-- ── (b) the name ────────────────────────────────────────────────────────────────── -->
        <div class="mt-5 pt-4 border-t border-[var(--color-line)]">
          <h3 class="ia-label">{{ t("Its name") }}</h3>
          <p class="mt-1 text-[12px] text-[var(--color-ink-faint)]">
            {{ t("What you call this agent. It is in the header, in a bundle's filename, and in the prompt the agent reads about itself.") }}
          </p>
          <div class="mt-2 flex flex-wrap items-center gap-2">
            <input
              v-model="name"
              class="ia-input h-9 px-2.5 text-[13px] flex-1 min-w-[12rem]"
              maxlength="64"
              :aria-label="t('The agent\'s name')"
              @keydown.enter="saveName()"
            />
            <button type="button" class="ia-btn h-9 px-3 text-[12.5px]" :disabled="!nameChanged || nameSaving" @click="saveName()">
              {{ nameSaving ? t("Saving…") : t("Save") }}
            </button>
            <span v-if="nameSaved" class="text-[12px] text-[var(--color-phosphor)] flex items-center gap-1">
              <TablerIcon name="check" :size="13" /> {{ t("Saved") }}
            </span>
          </div>
          <p v-if="nameError" class="mt-2 text-[12px] text-[var(--color-red)]">{{ nameError }}</p>
        </div>

        <!-- ── (c) the language ────────────────────────────────────────────────────────────── -->
        <div class="mt-5 pt-4 border-t border-[var(--color-line)]">
          <h3 class="ia-label">{{ t("Language") }}</h3>
          <select
            class="ia-input text-[12px] h-8 mt-2"
            :value="languagePreference"
            :aria-label="t('Language')"
            @change="pickLanguage"
          >
            <option value="auto">{{ t("Automatic (browser)") }}</option>
            <option v-for="row in PICKABLE_LANGUAGES" :key="row.code" :value="row.code">{{ row.native }}</option>
          </select>
          <p class="mt-2 text-[11px] text-[var(--color-ink-dim)] leading-relaxed">
            {{ t("The words this app uses. They are fetched when you pick a language and kept for offline — nothing but English is in the app itself.") }}
          </p>
        </div>

        <!-- The attribution IS the link: two whole sentences, never a fragment, because word order
             moves between languages. -->
        <p class="mt-5 text-[11px] text-[var(--color-ink-faint)]">
          {{ t("One filled shape with two eyes punched through it, following the pointer.") }}
          <a href="https://github.com/jeremy-prt/bloub" target="_blank" rel="noreferrer" class="underline">
            {{ t("After bloub, by Jérémy Perret, MIT.") }}
          </a>
        </p>
      </section>
    </div>
  </div>
</template>

<style scoped>
.ap-drop {
  border: 1px dashed var(--color-line);
  border-radius: 12px;
  padding: 12px;
}
</style>
