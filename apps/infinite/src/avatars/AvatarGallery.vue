<script setup lang="ts">
/**
 * `/avatars` — EVERY AVATAR AND EVERY ANIMATION ON ONE PAGE, AND THE LONG WAY TO CHOOSE ONE.
 *
 * It began as a review surface with nothing wired to it. Since the face became a choice that lives in
 * the profile (`choice.ts`, 2026-09-11) this page is also the LONG-FORM PICKER: every tile carries
 * "Use this face", which writes `profile.json` exactly as Settings → Appearance does. The short
 * picker is the one in Settings; this is the one for somebody who wants to see all forty-eight bloub
 * combinations moving at four sizes in both themes before they decide.
 *
 * It is reached by URL only (`src/mini/nav.ts`), nothing links to it, and it is loaded as its own
 * chunk so that a page nobody visits costs the app nothing. It still starts NO agent on load
 * (`Root.vue`) — the first press of "Use this face" boots one, because that press is a person.
 *
 * THE DEMO IS THE POINTER. The bloub faces all track the same cursor through one shared listener
 * (`pointer.ts`); moving the mouse across the grid is the argument for the family, and it is the
 * reason the page shows them all at once instead of one at a time.
 *
 */
import { computed, onBeforeUnmount, onMounted, ref } from "vue";
import PixelFace from "../components/PixelFace.vue";
import BloubAvatar from "./bloub/BloubAvatar.vue";
import { AVATAR_COLORS, BLOUB_AVATARS, BLOUB_GRID_COLORS, PIXEL_AVATARS, sampleImage } from "./catalog.js";
import { BLOUB_EXPRESSION_LABELS, BLOUB_SHAPES } from "./bloub/bloub.js";
import { EXPRESSIONS, POSES, SEQUENCE, STATE_BY_ID } from "./bloub/engine/index.js";
import { MOOD_EXPRESSIONS, MOOD_MOTIONS, type Expression, type Mood, type Motion } from "./mood.js";
import { FRAMES, GRID_SIZES, imageToCells, noiseFrame, type FaceState, type GridSize, type ImageLike } from "./pixel.js";
import {
  customFaceFromCells,
  sameAvatarChoice,
  type AvatarBloubShape,
  type AvatarChoice,
} from "./choice.js";
import { decodePicture, imageLikeToDataUrl } from "./picture.js";
import { avatarChoice, profile, setAvatarChoice } from "../state/agent.js";
import { applyTheme, themeChoice } from "../state/install.js";
import { goTo } from "../mini/nav.js";

// ── The controls ──────────────────────────────────────────────────────────────────────────────────
const STATES: FaceState[] = ["idle", "busy", "think", "error"];
const SIZES = [24, 32, 48, 96];

const state = ref<FaceState>("idle");
const size = ref(48);
const baseColor = ref(AVATAR_COLORS[0].hex);
const invert = ref(false);

function toggleTheme(): void {
  applyTheme(themeChoice.value === "light" ? "dark" : "light");
}

// ── Section 1: the frames of the mark ─────────────────────────────────────────────────────────────
/**
 * The five noise samples are drawn from a FIXED sequence rather than `Math.random`, so the row is the
 * same five pictures on every render and a reviewer can point at one of them. The live shimmer next
 * to it is the real thing; these are stills of it.
 */
function seeded(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 0x100000000;
  };
}
const NOISE_STILLS = [7, 23, 91, 404, 1337].map((seed) => noiseFrame(0.6, seeded(seed)));
const MARK_FRAMES = [
  { name: "idle", cells: FRAMES.idle },
  { name: "blink", cells: FRAMES.blink },
  { name: "think", cells: FRAMES.think },
  { name: "error · aw", cells: FRAMES.error },
];

// ── Section 2: a picture in the face ──────────────────────────────────────────────────────────────
const picture = ref<ImageLike | null>(null);
const pictureUrl = ref<string | null>(null);
const pictureName = ref<string>("");
const pictureError = ref<string>("");

const pictureCells = computed<Record<GridSize, string[]> | null>(() => {
  const image = picture.value;
  if (!image) return null;
  return {
    8: imageToCells(image, 8, { invert: invert.value }),
    12: imageToCells(image, 12, { invert: invert.value }),
    16: imageToCells(image, 16, { invert: invert.value }),
  };
});

/** The sample is arithmetic (`catalog.ts`), so the section works with no file and no canvas. */
function useSample(): void {
  pictureError.value = "";
  pictureName.value = "the built-in sample";
  const image = sampleImage(96);
  picture.value = image;
  pictureUrl.value = imageLikeToDataUrl(image);
}

/** Decode a chosen file to pixels. The decode itself is `picture.ts`, shared with Settings. */
async function readFile(file: File): Promise<void> {
  pictureError.value = "";
  try {
    const decoded = await decodePicture(file);
    picture.value = decoded.image;
    pictureUrl.value = decoded.url;
    pictureName.value = file.name;
  } catch (error) {
    pictureError.value = `Could not read that picture — ${(error as Error)?.message ?? "unknown"}`;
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

// ── Section 3: the bloub faces ────────────────────────────────────────────────────────────────────
/**
 * `think` and `error` still wear theirs, through `bloub.ts`'s table, which is where they belong.
 */

/**
 * The live sequence, beside the frozen board: one avatar walking the fourteen states, each held for
 * its own measured duration. A `setTimeout` chain and not one interval, because the durations differ
 * (0.9 s for `sleep`, 2.4 s for `alert`) and averaging them is exactly the thing a reviewer would be
 * unable to un-see.
 */
const liveState = ref<string>(SEQUENCE[0]);
let sequenceTimer: ReturnType<typeof setTimeout> | undefined;

function stepSequence(): void {
  const at = SEQUENCE.indexOf(liveState.value as (typeof SEQUENCE)[number]);
  const next = SEQUENCE[(at + 1) % SEQUENCE.length];
  liveState.value = next;
  const hold = STATE_BY_ID.get(next)?.duration ?? 2;
  sequenceTimer = setTimeout(stepSequence, hold * 1000);
}

onMounted(() => {
  // Reduced motion stops the sequence with everything else: the avatar itself freezes its clock, and
  // a state that changes under a frozen clock is a slideshow nobody asked for.
  const reduce = typeof window !== "undefined" && window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
  if (!reduce) sequenceTimer = setTimeout(stepSequence, 2000);
});
onBeforeUnmount(() => {
  if (sequenceTimer) clearTimeout(sequenceTimer);
});

// ── Choosing one ──────────────────────────────────────────────────────────────────────────────────
/**
 * "Use this face", on every tile. It writes `profile.json` through `state/agent.ts::setAvatarChoice`,
 * which BOOTS the agent if this page is the first thing the browser opened — the gallery starts none
 * on load (`Root.vue`), and a press is the moment it becomes reasonable to.
 *
 * One error line and one "applied" flash for the whole page rather than per tile: forty-eight tiles
 * each holding their own two states is forty-eight things to keep right, and only one of them can be
 * the answer at a time anyway.
 */
const applying = ref<string | null>(null);
const applyError = ref("");

async function apply(choice: AvatarChoice, key: string): Promise<void> {
  applying.value = key;
  applyError.value = "";
  try {
    await setAvatarChoice(choice);
  } catch (err) {
    applyError.value = err instanceof Error ? err.message : String(err);
  } finally {
    applying.value = null;
  }
}

/**
 * Lit when the agent is already wearing exactly this.
 *
 * NOTHING is lit until an agent has actually been read. This page starts none (`Root.vue`), so
 * before the first press `avatarChoice` is the DEFAULT rather than the truth — and a tile saying
 * "this is its face" about the mark, on a page opened by somebody whose agent wears a bloub, would
 * be the one false statement on a screen whose whole job is showing what things look like.
 */
function isWorn(choice: AvatarChoice): boolean {
  return profile.value !== null && sameAvatarChoice(choice, avatarChoice.value);
}

function bloubChoice(shape: string, color: string): AvatarChoice {
  return { kind: "bloub", shape: shape as AvatarBloubShape, color };
}

/** The picture, as a stored face: `#` translated to the Mac's palette spelling (`choice.ts`). */
const pictureChoice = computed<AvatarChoice | null>(() => {
  const cells = pictureCells.value?.[8];
  return cells ? customFaceFromCells(cells) : null;
});

// ── Section 4: the moods, both families on one row each (2026-09-12) ─────────────────────────────
/**
 * THE REVIEW SURFACE FOR THE WHOLE EMOTION VOCABULARY — the pixel face beside the bloub, sixteen
 * expressions and fourteen motions, one row per emotion.
 *
 * Side by side and not in two boards, because the question this page exists to answer is *does the
 * pixel family say the same thing the bloub family says* — and two boards a scroll apart is a
 * question nobody can answer. `avatars/pixel-emotions.ts` is the thirty hand-drawn clips; the bloub
 * tiles play the engine's own.
 *
 * THE SELECT AT THE TOP DRIVES EVERY FACE ON THE PAGE AT ONCE, including the tiles in the other
 * sections: seeing a `wink` on one avatar is a drawing, and seeing it on all forty-eight bloub
 * combinations and all five pixel drawings at the same instant is the thing that shows whether the
 * mood survives every face it can be worn on.
 */
const MOOD_NONE = "—";
const pageMoodId = ref<string>(MOOD_NONE);

/** `null` means "leave every face alone", which is where the page opens. */
const pageMood = computed<Mood | null>(() => {
  const id = pageMoodId.value;
  if (id === MOOD_NONE) return null;
  if ((MOOD_MOTIONS as readonly string[]).includes(id)) return { expression: "neutre", motion: id as Motion };
  return { expression: id as Expression, motion: "idle" };
});

const expressionMoods = computed<{ id: Expression; mood: Mood }[]>(() =>
  MOOD_EXPRESSIONS.map((id) => ({ id, mood: { expression: id, motion: "idle" as Motion } })),
);
const motionMoods = computed<{ id: Motion; mood: Mood }[]>(() =>
  MOOD_MOTIONS.map((id) => ({ id, mood: { expression: "neutre" as Expression, motion: id } })),
);

// ── Section 5: the three sizes, in context ────────────────────────────────────────────────────────
/** Which family the three mockups are drawn with. Two exclusive choices, so a segment and not two
 *  checkboxes that can both be on. */
const PREVIEW_FAMILIES = ["pixel", "bloub"] as const;
const previewFamily = ref<(typeof PREVIEW_FAMILIES)[number]>("pixel");
const previewIsBloub = computed(() => previewFamily.value === "bloub");
const previewBloubShape = ref(BLOUB_SHAPES[0]);
</script>

<template>
  <div class="av-page text-[var(--color-ink)]" :style="{ background: 'var(--color-void)' }">
    <!-- ── The header ───────────────────────────────────────────────────────────────────────── -->
    <header class="av-head">
      <div class="flex items-center gap-3 flex-wrap">
        <PixelFace :size="30" self-animate />
        <div class="min-w-0">
          <h1 class="text-[19px] font-semibold tracking-tight leading-tight">Avatars — pick the one your agent wears</h1>
          <p class="text-[12.5px] text-[var(--color-ink-dim)] mt-0.5">
            Every style and every animation, at the sizes they are really drawn. "Use this face" writes
            it into the agent's profile, and every face in the app changes at once.
          </p>
        </div>
        <div class="ml-auto flex items-center gap-2">
          <button type="button" class="ia-btn h-8 px-3 text-[12px]" @click="goTo('/')">Landing</button>
          <button type="button" class="ia-btn h-8 px-3 text-[12px]" @click="goTo('/app')">The app</button>
        </div>
      </div>

      <!-- ── The controls ──────────────────────────────────────────────────────────────────── -->
      <div class="av-controls">
        <div class="av-control">
          <span class="ia-label">State</span>
          <div class="av-seg">
            <button
              v-for="s in STATES"
              :key="s"
              type="button"
              class="av-seg-btn"
              :class="{ 'av-on': state === s }"
              @click="state = s"
            >
              {{ s }}
            </button>
          </div>
        </div>

        <div class="av-control">
          <span class="ia-label">Size</span>
          <div class="av-seg">
            <button
              v-for="s in SIZES"
              :key="s"
              type="button"
              class="av-seg-btn"
              :class="{ 'av-on': size === s }"
              @click="size = s"
            >
              {{ s }}
            </button>
          </div>
        </div>

        <div class="av-control">
          <span class="ia-label">Theme</span>
          <button type="button" class="ia-btn h-8 px-3 text-[12px]" @click="toggleTheme()">
            {{ themeChoice === "light" ? "Light" : themeChoice === "dark" ? "Dark" : "System" }} — switch
          </button>
        </div>

        <div class="av-control">
          <span class="ia-label">Base colour</span>
          <div class="av-swatches">
            <button
              v-for="c in AVATAR_COLORS"
              :key="c.id"
              type="button"
              class="av-swatch"
              :class="{ 'av-on': baseColor === c.hex }"
              :style="{ background: c.hex }"
              :title="c.name"
              :aria-label="c.name"
              @click="baseColor = c.hex"
            />
            <input
              type="color"
              class="av-swatch av-swatch-input"
              :value="baseColor"
              aria-label="A colour of your own"
              @input="baseColor = ($event.target as HTMLInputElement).value"
            />
          </div>
        </div>
      </div>
    </header>

    <main class="av-main">
      <!-- ── Pixel faces ───────────────────────────────────────────────────────────────────── -->
      <section class="av-section">
        <h2 class="av-h2">Pixel faces</h2>
        <p class="av-sub">
          The 8 × 8 screen the mark already is, wearing a different drawing. Busy is the Mac client's
          noise, copied exactly: a fresh grid at 60 % density every 100 ms, each cell lighting in
          0.04 s and fading over 0.55 s.
        </p>
        <div class="av-grid">
          <figure v-for="entry in PIXEL_AVATARS" :key="entry.id" class="av-tile">
            <!-- THE MARK PASSES NO `cells`, so it is the one tile in this row that can wear a mood:
                 a chosen drawing outranks one (`PixelFace`'s header), which is why the cat holds
                 still when the select below is turned. That is the rule, shown rather than stated. -->
            <PixelFace
              :size="size"
              :cells="entry.face === '00' ? undefined : entry.cells"
              :grid="entry.grid"
              :state="state"
              :mood="pageMood ?? undefined"
              repeat
              self-animate
            />
            <figcaption>
              <span class="av-name">{{ entry.name }}</span>
              <span class="av-note">{{ entry.note }}</span>
            </figcaption>
            <!-- The "from a picture" row has no name to store, so it offers its button down in that
                 section instead, where the picture that would be stored is on screen. -->
            <button
              v-if="entry.face"
              type="button"
              class="av-use"
              :class="{ 'av-worn': isWorn({ kind: 'pixel', face: entry.face }) }"
              :disabled="applying !== null"
              @click="apply({ kind: 'pixel', face: entry.face }, entry.id)"
            >
              {{ isWorn({ kind: "pixel", face: entry.face }) ? "This is its face" : "Use this face" }}
            </button>
          </figure>
        </div>

        <h3 class="av-h3">Every frame of the 00 face</h3>
        <div class="av-frames">
          <figure v-for="f in MARK_FRAMES" :key="f.name" class="av-frame">
            <PixelFace :size="56" :cells="f.cells" />
            <figcaption>{{ f.name }}</figcaption>
          </figure>
          <figure v-for="(cells, i) in NOISE_STILLS" :key="`n${i}`" class="av-frame">
            <PixelFace :size="56" :cells="cells" />
            <figcaption>noise {{ i + 1 }}</figcaption>
          </figure>
          <figure class="av-frame">
            <PixelFace :size="56" state="busy" />
            <figcaption>busy, live</figcaption>
          </figure>
        </div>
      </section>

      <!-- ── From a picture ────────────────────────────────────────────────────────────────── -->
      <section class="av-section">
        <h2 class="av-h2">From a picture</h2>
        <p class="av-sub">
          Any image becomes a face: the picture is box-averaged down to the grid and each cell lights
          when it is brighter than the picture's own mean. That threshold is what makes an arbitrary
          photograph produce a silhouette rather than a black square.
        </p>

        <div
          class="av-drop"
          @dragover.prevent
          @drop="onDrop"
        >
          <div class="flex flex-wrap items-center gap-3">
            <input type="file" accept="image/*" class="av-file" aria-label="Choose a picture" @change="onPick" />
            <button type="button" class="ia-btn h-8 px-3 text-[12px]" @click="useSample()">Use the sample</button>
            <label class="flex items-center gap-1.5 text-[12px] text-[var(--color-ink-dim)]">
              <input v-model="invert" type="checkbox" /> invert
            </label>
            <span v-if="pictureName" class="text-[12px] text-[var(--color-ink-faint)]">{{ pictureName }}</span>
          </div>
          <p v-if="pictureError" class="mt-2 text-[12px] text-[var(--color-red)]">{{ pictureError }}</p>
          <p v-else class="mt-2 text-[12px] text-[var(--color-ink-faint)]">Drop an image here, or choose one.</p>
        </div>

        <div v-if="pictureCells" class="av-frames mt-4">
          <figure v-if="pictureUrl" class="av-frame">
            <img :src="pictureUrl" alt="the picture" class="av-source" />
            <figcaption>the picture</figcaption>
          </figure>
          <figure v-for="g in GRID_SIZES" :key="g" class="av-frame">
            <PixelFace :size="96" :cells="pictureCells[g]" :grid="g" />
            <figcaption>{{ g }} × {{ g }}</figcaption>
          </figure>
        </div>
        <!-- Eight is the grid that is STORED: the Mac writes eight rows and reads eight rows, and a
             face has to be one both products can draw (`choice.ts`). Twelve and sixteen are here to
             look at. -->
        <button
          v-if="pictureChoice"
          type="button"
          class="av-use av-use-wide mt-3"
          :class="{ 'av-worn': isWorn(pictureChoice) }"
          :disabled="applying !== null"
          @click="apply(pictureChoice, 'picture')"
        >
          {{ isWorn(pictureChoice) ? "This is its face" : "Use this face (8 × 8)" }}
        </button>
      </section>

      <!-- ── bloub faces ───────────────────────────────────────────────────────────────────── -->
      <section class="av-section">
        <h2 class="av-h2">bloub faces</h2>
        <p class="av-sub">
          One filled shape that morphs between fourteen measured states, with two eyes punched
          <em>through</em> it as holes in a mask — which is why they clip themselves against the
          silhouette when they slide towards the edge, and why they compress as they go round: the
          eyes live on a sphere and each one carries its own tangent frame. Everything below is one
          pure function of time, so the state board is still frames and not fourteen paused animations.
        </p>
        <p class="av-credit">
          after <a href="https://github.com/jeremy-prt/bloub" target="_blank" rel="noreferrer">bloub</a>
          by Jérémy Perret, MIT — the engine is ported, not rewritten
          (<code>src/avatars/bloub/engine/</code>).
        </p>

        <p class="av-sub">
          Every tile here is at rest and neutral: the mood picker is gone (2026-09-11) and the eyes now
          take their colour from the body — white on a dark face, black on a light one — so a face is a
          face on either theme and on any surface.
        </p>

        <div v-for="shape in BLOUB_SHAPES" :key="`bl-${shape}`" class="av-row">
          <div class="av-row-name">{{ shape }}</div>
          <div class="av-row-items">
            <figure v-for="c in BLOUB_GRID_COLORS" :key="`${shape}-${c.id}`" class="av-tile av-tile-tight">
              <BloubAvatar
                :shape="shape"
                :color="c.hex"
                :size="size"
                :state="state"
                :expression="pageMood && pageMood.motion === 'idle' ? pageMood.expression : undefined"
                :engine-state="pageMood && pageMood.motion !== 'idle' ? pageMood.motion : undefined"
                :label="`${c.name} ${shape}`"
              />
              <figcaption><span class="av-name">{{ c.name }} {{ shape }}</span></figcaption>
              <button
                type="button"
                class="av-use"
                :class="{ 'av-worn': isWorn(bloubChoice(shape, c.from === 'bloub' ? c.id : c.hex)) }"
                :disabled="applying !== null"
                @click="apply(bloubChoice(shape, c.from === 'bloub' ? c.id : c.hex), `${shape}-${c.id}`)"
              >
                {{ isWorn(bloubChoice(shape, c.from === "bloub" ? c.id : c.hex)) ? "Worn" : "Use this face" }}
              </button>
            </figure>
          </div>
        </div>

        <h3 class="av-h3">The sixteen rest expressions</h3>
        <p class="av-sub">
          The face is two capsules, so a mood is four levers: where the head points, how far apart the
          eyes sit, their proportions, and each eye's own tilt. That last one is what makes anger and
          sadness possible — they need MIRRORED tilts, which a head roll cannot do.
        </p>
        <div class="av-frames">
          <figure v-for="e in EXPRESSIONS" :key="e.id" class="av-frame">
            <BloubAvatar :size="64" :expression="e.id" :label="BLOUB_EXPRESSION_LABELS[e.id]" />
            <figcaption>{{ BLOUB_EXPRESSION_LABELS[e.id] }}</figcaption>
          </figure>
        </div>

        <h3 class="av-h3">The fourteen states</h3>
        <p class="av-sub">
          Frozen at the instant upstream's own state board uses, so each one is caught where it reads.
          The last tile is the same fourteen played in order, each held for its measured duration.
        </p>
        <div class="av-frames">
          <figure v-for="id in SEQUENCE" :key="`st-${id}`" class="av-frame">
            <BloubAvatar :size="64" :engine-state="id" :frozen-at="POSES[id]" :gaze="false" :label="id" />
            <figcaption>{{ id }}</figcaption>
          </figure>
          <figure class="av-frame av-frame-live">
            <BloubAvatar :size="96" :engine-state="liveState" :gaze="false" label="the fourteen states, in order" />
            <figcaption>live · {{ liveState }}</figcaption>
          </figure>
        </div>

        <h3 class="av-h3">The chosen base, big</h3>
        <div class="av-frames">
          <figure v-for="shape in BLOUB_SHAPES" :key="`bigb-${shape}`" class="av-frame">
            <BloubAvatar :shape="shape" :color="baseColor" :size="96" :state="state" :label="shape" />
            <figcaption>{{ shape }}</figcaption>
          </figure>
        </div>
        <p class="av-sub mt-2">
          The catalogue is {{ BLOUB_AVATARS.length }} named combinations — eight shapes by six of the
          eighteen colours (upstream's twelve, plus this app's six accents).
        </p>
      </section>

      <!-- ── Moods: both families, one row per emotion ─────────────────────────────────────── -->
      <section class="av-section">
        <h2 class="av-h2">Moods</h2>
        <p class="av-sub">
          One vocabulary for every face (<code>src/avatars/mood.ts</code>): the bloub engine's sixteen
          rest expressions and its fourteen states, ids verbatim. The pixel face draws each of the
          thirty by hand in the 8 × 8 grid (<code>src/avatars/pixel-emotions.ts</code>); the bloub
          plays the engine's own. They are side by side so the two families can be compared on the
          same emotion rather than a scroll apart.
        </p>
        <p class="av-sub">
          The expression is worn only while the motion is <code>idle</code> — the engine's own rule
          (<code>baseFace</code>), and the reason a face mid-orbit is doing something rather than
          feeling something.
        </p>
        <p class="av-sub">
          The select drives every face on the page that <em>can</em> wear a mood: the mark, the
          forty-eight bloub combinations, and the rows below. A chosen drawing — the cat, the robot, a
          face reduced from a picture — holds still, because a drawing somebody picked must not start
          winking with the logo's eyelids.
        </p>

        <div class="av-controls">
          <div class="av-control">
            <span class="ia-label">Mood, on every face that can wear one</span>
            <select v-model="pageMoodId" class="ia-input text-[12px] h-8">
              <option :value="MOOD_NONE">— leave every face alone</option>
              <optgroup label="expressions">
                <option v-for="id in MOOD_EXPRESSIONS" :key="`pm-${id}`" :value="id">{{ id }}</option>
              </optgroup>
              <optgroup label="motions">
                <option v-for="id in MOOD_MOTIONS" :key="`pmm-${id}`" :value="id">{{ id }}</option>
              </optgroup>
            </select>
          </div>
        </div>

        <h3 class="av-h3">The sixteen expressions</h3>
        <div class="av-moods">
          <div v-for="row in expressionMoods" :key="`ex-${row.id}`" class="av-mood-row">
            <span class="av-mood-name">{{ row.id }}</span>
            <span class="av-mood-face"><PixelFace :size="56" :mood="row.mood" repeat /></span>
            <span class="av-mood-face">
              <BloubAvatar :size="56" :expression="row.id" :gaze="false" :label="BLOUB_EXPRESSION_LABELS[row.id]" />
            </span>
            <span class="av-mood-note">{{ BLOUB_EXPRESSION_LABELS[row.id] }}</span>
          </div>
        </div>

        <h3 class="av-h3">The fourteen motions</h3>
        <div class="av-moods">
          <div v-for="row in motionMoods" :key="`mo-${row.id}`" class="av-mood-row">
            <span class="av-mood-name">{{ row.id }}</span>
            <span class="av-mood-face"><PixelFace :size="56" :mood="row.mood" repeat /></span>
            <span class="av-mood-face">
              <BloubAvatar :size="56" :engine-state="row.id" :gaze="false" :label="row.id" />
            </span>
            <span class="av-mood-note">
              {{ row.id === "thinking" ? "the Mac client's phosphor noise" : row.id === "egg" || row.id === "hexagon" ? "a silhouette — the mark gives way" : "" }}
            </span>
          </div>
        </div>
      </section>

      <!-- ── Where they would go ───────────────────────────────────────────────────────────── -->
      <section class="av-section">
        <h2 class="av-h2">Where they would go</h2>
        <p class="av-sub">
          The three sizes that actually exist in the product, drawn with the real components. These
          three are mockups — the live ones are in the app, wearing whatever was chosen above.
        </p>
        <div class="flex flex-wrap items-center gap-3 mb-4">
          <span class="ia-label">Family</span>
          <div class="av-seg">
            <button
              v-for="f in PREVIEW_FAMILIES"
              :key="f"
              type="button"
              class="av-seg-btn"
              :class="{ 'av-on': previewFamily === f }"
              @click="previewFamily = f"
            >
              {{ f }}
            </button>
          </div>
          <select v-if="previewIsBloub" v-model="previewBloubShape" class="ia-input h-8 text-[12px] px-2">
            <option v-for="shape in BLOUB_SHAPES" :key="shape" :value="shape">{{ shape }}</option>
          </select>
        </div>

        <div class="av-mocks">
          <!-- The sidebar header, 26 px. -->
          <div class="av-mock">
            <div class="av-mock-label">Sidebar header · 26 px</div>
            <div class="av-mock-body av-mock-sidebar">
              <div class="flex items-center gap-2.5 px-3 h-14">
                <BloubAvatar v-if="previewIsBloub" :shape="previewBloubShape" :color="baseColor" :size="26" :state="state" />
                <PixelFace v-else :size="26" :state="state" self-animate />
                <div class="min-w-0 flex-1">
                  <div class="text-[13px] font-semibold tracking-tight leading-tight">00 Mini</div>
                  <div class="text-[11px] text-[var(--color-ink-faint)] truncate">Your agent</div>
                </div>
              </div>
              <div class="px-2.5 pb-2.5">
                <div class="ia-btn h-8 w-full text-[12px] justify-start px-2.5 text-[var(--color-ink-dim)]">+ New thread</div>
              </div>
            </div>
          </div>

          <!-- The launcher pill, 22 px. -->
          <div class="av-mock">
            <div class="av-mock-label">Launcher pill · 22 px</div>
            <div class="av-mock-body av-mock-launcher">
              <div class="av-launcher">
                <BloubAvatar v-if="previewIsBloub" :shape="previewBloubShape" :color="baseColor" :size="22" :state="state" />
                <PixelFace v-else :size="22" :state="state" self-animate />
                <span>00 Mini</span>
              </div>
            </div>
          </div>

          <!-- The thread's empty state, 56 px. -->
          <div class="av-mock av-mock-wide">
            <div class="av-mock-label">Thread, empty · 56 px</div>
            <div class="av-mock-body av-mock-thread">
              <BloubAvatar v-if="previewIsBloub" :shape="previewBloubShape" :color="baseColor" :size="56" :state="state" />
              <PixelFace v-else :size="56" :state="state" self-animate glow />
              <h3 class="text-[22px] font-semibold tracking-tight mt-4">What are we building?</h3>
              <p class="mt-1.5 text-[13px] text-[var(--color-ink-dim)] max-w-sm">
                00 Mini has a workspace, a terminal, Git and a memory — all of it inside this browser.
              </p>
            </div>
          </div>
        </div>
      </section>

      <footer class="av-foot">
        Pressing "Use this face" writes the choice into this agent's <code>profile.json</code>, beside
        its name — so it travels in every bundle and every move. The default is still the 00 face.
        <span v-if="applyError" class="text-[var(--color-red)]"> · {{ applyError }}</span>
      </footer>
    </main>
  </div>
</template>
