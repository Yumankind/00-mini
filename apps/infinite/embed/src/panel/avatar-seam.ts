/**
 * THE FACE THE SITE CHOSE, whichever family it is — and the one place the choice becomes pixels.
 *
 * Five answers, and only two of them cost a request:
 *   · `pixel` — `pixelFaceSvg()` from `src/mini/brand.ts`, a string of `<rect>`s already in `e.js`.
 *     It draws the mark, one of the five named drawings, or a face reduced from a picture.
 *   · `image` — a picture the owner chose, shown round (`imageFaceSvg`). Its bytes are in the site
 *     settings, so it costs no request either.
 *   · `icon`  — the standard chat bubble (`iconFaceSvg`), in whatever ink it is sitting on.
 *   · `none`  — nothing at all. The host element is emptied and hidden, so the launcher is its label
 *     and the header starts at the name. This is the embed's answer alone (`site-config.ts`).
 *   · `bloub` — `m/avatar.js`, fetched on demand. THE PIXEL FACE IS DRAWN FIRST, every time: the
 *     module may be a second away or may never arrive, and a widget that is a blank square while it
 *     is fetched is worse than one that is briefly the mark. If it fails, the mark is what stays.
 *
 * ── THE MOOD, AND THE SECOND LAZY MODULE (2026-09-12) ─────────────────────────────────────────
 *
 * `setMood({ expression, motion })` replaced `setBusy(boolean)`; the old name is kept as a one-line
 * alias so nothing outside this file had to change on the day. What a mood does depends on the family
 * and each one does the honest thing:
 *
 *   · A PIXEL face plays it — thirty hand-drawn clips, one `setTimeout` per frame, paused while
 *     `document.hidden` and reduced to its first frame under `prefers-reduced-motion`. The clips are
 *     `m/faces.js`, fetched on the FIRST NON-IDLE MOOD and never before: a visitor who says nothing
 *     to the widget sees the resting face, and the resting face is `e.js`'s own three frames. Until
 *     it lands `pixelFaceSvg` degrades — `thinking` thinks, everything else is the mark.
 *   · A BLOUB maps onto the engine's own vocabulary, which is where the vocabulary came from.
 *   · AN IMAGE and the ICON cannot smile, so they get a ring while the agent is busy and a corner dot
 *     when it needs the person (`avatars/mood.ts::moodBadge`), and the picker says so in a sentence.
 *
 * WHY THE NAMED PIXEL CELLS ARE HERE. `avatars/catalog.ts` holds them for the app, and importing it
 * would drag `bloub/bloub.ts` and the whole engine into `e.js` through its colour table. Five drawings
 * are forty rows of eight characters; the engine is 50 KB. So the four non-mark faces are repeated
 * here, pinned against the catalogue by `test/embed/site-config.test.ts`.
 */

import { AVATAR_MODULE, FACES_MODULE, loadModule } from "../modules.js";
import type { BloubHandle, BloubMountOptions } from "../avatar/bloub-dom.js";
import {
  hasMoodFrames,
  iconFaceSvg,
  imageFaceSvg,
  moodFrame,
  pixelFaceSvg,
  registerMoodFrames,
  type MoodFrameLookup,
} from "../../../src/mini/brand.js";
import { customPixelCells, type AvatarChoice, type PixelFaceName } from "../../../src/avatars/choice.js";
import { RESTING_MOOD, moodBadge, moodNeedsFrames, sameMood, type Mood } from "../../../src/avatars/mood.js";

/** The shape `m/avatar.js` exposes. */
export interface AvatarModule {
  mountBloub(host: HTMLElement, opts: BloubMountOptions): BloubHandle;
}

export function loadAvatarModule(productHost: string): Promise<AvatarModule | null> {
  return loadModule<AvatarModule>(productHost, AVATAR_MODULE);
}

/** The shape `m/faces.js` exposes: the thirty clips, behind one lookup. */
export interface FacesModule {
  moodFrameLookup: MoodFrameLookup;
}

/**
 * Fetch the emotion table once and hand it to `mini/brand.ts`.
 *
 * ONE IN-FLIGHT PROMISE FOR THE WHOLE PAGE, because there are two faces on it (the header's and the
 * launcher's) and both change mood at the same instant — `loadModule` already caches by URL, and this
 * caches the REGISTRATION, so the second face's first mood costs nothing at all.
 *
 * Answers `true` when the table is there, which is what tells a caller to redraw.
 */
let facesPending: Promise<boolean> | null = null;

export function loadFaceFrames(productHost: string): Promise<boolean> {
  if (hasMoodFrames()) return Promise.resolve(true);
  facesPending ??= loadModule<FacesModule>(productHost, FACES_MODULE).then((mod) => {
    if (!mod?.moodFrameLookup) {
      // A failed fetch is not remembered (`loadModule` forgets it too), so the next mood tries again
      // rather than leaving the widget on the degraded face for the life of the page.
      facesPending = null;
      return false;
    }
    registerMoodFrames(mod.moodFrameLookup);
    return true;
  });
  return facesPending;
}

/** Forget the registration — for a test, which swaps importers between cases. */
export function resetFaceFrames(): void {
  facesPending = null;
  registerMoodFrames(null);
}

/** The four drawings that are not the mark. Copied from `avatars/catalog.ts`; a test pins them. */
const NAMED_CELLS: Record<Exclude<PixelFaceName, "00">, string[]> = {
  cat: ["........", ".#....#.", ".##..##.", "........", ".#....#.", "...##...", "#.#..#.#", "........"],
  robot: ["...##...", "........", ".##..##.", ".##..##.", "........", "..####..", "..#..#..", "........"],
  ghost: ["........", "..####..", ".######.", ".#.##.#.", ".######.", ".######.", ".#.##.#.", "........"],
  heart: ["........", ".##..##.", "########", "########", ".######.", "..####..", "...##...", "........"],
};

/**
 * One face as markup, at one frame of one mood — the whole of the drawing half.
 *
 * A CHOSEN DRAWING OUTRANKS A MOOD, and that is `pixelFaceSvg`'s own rule (its `cells` beats its
 * `mood`): a cat that started winking with the logo's eyelids is a cat nobody recognises. So the four
 * named drawings and a face reduced from a picture hold still, and the MARK is what wears the moods.
 */
export function faceMarkupFor(choice: AvatarChoice, size: number, mood: Mood, step: number, label?: string): string {
  if (choice.kind === "icon") return iconFaceSvg({ size, badge: moodBadge(mood), label });
  if (choice.kind === "image") return imageFaceSvg(choice.dataUrl, { size, badge: moodBadge(mood), label });
  const custom = customPixelCells(choice);
  if (custom) return pixelFaceSvg({ size, cells: custom.rows, colors: custom.colors });
  if (choice.kind === "pixel" && choice.face !== "custom" && choice.face !== "00") {
    return pixelFaceSvg({ size, cells: NAMED_CELLS[choice.face] });
  }
  return pixelFaceSvg({ size, mood, step });
}

/** The old two-word spelling, kept because a test and a reader both still ask this question. */
export function pixelFaceFor(choice: AvatarChoice, size: number, thinking: boolean): string {
  return faceMarkupFor(choice, size, thinking ? { expression: "neutre", motion: "thinking" } : RESTING_MOOD, 0);
}

export interface FaceHandle {
  /** The mood to wear (`src/avatars/mood.ts`). The one door; `setBusy` is a one-line alias of it. */
  setMood(mood: Mood): void;
  /** A turn is in flight. The old spelling: `thinking` when true, the resting face when false. */
  setBusy(busy: boolean): void;
  /** Draw a different choice — what the gear's Done calls, with the settings the owner just saved. */
  set(choice: AvatarChoice): void;
  stop(): void;
}

export interface FaceOptions {
  size: number;
  /** What shows THROUGH a bloub's eyes: the surface this face is drawn on. */
  paper: string;
  productHost: string;
  label?: string;
  /**
   * Play the mood's frames. Off for the wizard's row, where sixteen tiles each holding a timer would
   * be sixteen timers for a screen about choosing a shape.
   */
  animate?: boolean;
}

/**
 * Draw the chosen face into `host` and keep it drawn.
 *
 * Synchronous by design — the caller gets a handle in the same tick and the panel is built without
 * awaiting a network. A bloub replaces the pixel face in place when its module lands.
 */
export function mountFace(host: HTMLElement, choice: AvatarChoice, opts: FaceOptions): FaceHandle {
  let current = choice;
  let mood: Mood = { ...RESTING_MOOD };
  let bloub: BloubHandle | null = null;
  /** Bumped on every `set`, so a module that lands after the owner changed their mind is dropped. */
  let generation = 0;
  /** Which frame of the mood's clip is on screen. Reset by every mood, never by a repaint. */
  let step = 0;
  let timer: ReturnType<typeof setTimeout> | undefined;

  const stopClock = (): void => {
    if (timer !== undefined) clearTimeout(timer);
    timer = undefined;
  };

  /** The visitor's own browser says no. Read at every schedule, never cached: a person may change it. */
  const still = (): boolean =>
    typeof window !== "undefined" && window.matchMedia?.("(prefers-reduced-motion: reduce)").matches === true;

  const paint = (): void => {
    host.innerHTML = faceMarkupFor(current, opts.size, mood, step, opts.label);
  };

  /**
   * ONE `setTimeout` PER FRAME, and only while there is something to play.
   *
   * The three reasons it does not run, all checked here rather than in four callers: this face was
   * asked not to animate (the wizard's row), the browser asked for stillness, or the tab is hidden —
   * a face nobody can see must not hold a timer, and a panel has two faces.
   */
  const tick = (): void => {
    stopClock();
    if (opts.animate === false || still()) return;
    if (typeof document !== "undefined" && document.hidden) return;
    const frame = moodFrame(mood, step);
    if (!frame || frame.ms <= 0) return;
    const more = frame.loop || step + 1 < frame.frames;
    if (!more) return;
    timer = setTimeout(() => {
      step += 1;
      paint();
      tick();
    }, frame.ms);
  };

  /** The tab came back, or went away. One listener for the life of the face. */
  const onVisibility = (): void => {
    if (typeof document !== "undefined" && document.hidden) stopClock();
    else tick();
  };
  if (typeof document !== "undefined") document.addEventListener("visibilitychange", onVisibility);

  const draw = (): void => {
    generation += 1;
    const mine = generation;
    bloub?.stop();
    bloub = null;
    stopClock();
    if (current.kind === "none") {
      host.replaceChildren();
      host.hidden = true;
      return;
    }
    host.hidden = false;
    paint();
    if (current.kind !== "bloub") {
      tick();
      return;
    }
    const wanted = current;
    void loadAvatarModule(opts.productHost).then((mod) => {
      // Late, or for a face nobody is wearing any more: the pixel face already on screen stays.
      if (!mod || mine !== generation) return;
      host.replaceChildren();
      bloub = mod.mountBloub(host, {
        shape: wanted.shape,
        color: wanted.color,
        expression: wanted.expression,
        size: opts.size,
        paper: opts.paper,
        ...(opts.label ? { label: opts.label } : {}),
      });
      applyBloubMood();
    });
  };

  /**
   * A mood, in the bloub renderer's own words.
   *
   * `m/avatar.js` only ever knew `setBusy` — it was built when the vocabulary was four words — so the
   * mapping is here: the motion is the engine's state where the renderer can take one, and `busy` is
   * the honest fallback for the build that shipped before it could.
   */
  const applyBloubMood = (): void => {
    if (!bloub) return;
    bloub.setMood?.(mood);
    if (!bloub.setMood) bloub.setBusy(mood.motion !== "idle");
  };

  /** The one door. A local function and not a method, so a destructured handle still works. */
  const setMood = (next: Mood): void => {
    if (sameMood(next, mood)) return;
    mood = next;
    step = 0;
    if (bloub) {
      applyBloubMood();
      return;
    }
    if (current.kind === "none") return;
    paint();
    // THE FETCH IS HERE AND NOWHERE ELSE: the first mood that is not the resting face is what buys
    // the thirty clips. Until they land the face is already drawn (degraded, never blank), and the
    // redraw below is what upgrades it in place — the same shape as the bloub module above.
    if (moodNeedsFrames(mood) && !hasMoodFrames()) {
      const mine = ++generation;
      void loadFaceFrames(opts.productHost).then((ok) => {
        if (!ok || mine !== generation || current.kind === "none") return;
        paint();
        tick();
      });
      return;
    }
    tick();
  };

  draw();

  return {
    setMood,
    setBusy(next) {
      setMood(next ? { expression: mood.expression, motion: "thinking" } : { ...RESTING_MOOD });
    },
    set(next) {
      current = next;
      draw();
    },
    stop() {
      generation += 1;
      stopClock();
      if (typeof document !== "undefined") document.removeEventListener("visibilitychange", onVisibility);
      bloub?.stop();
      bloub = null;
    },
  };
}
