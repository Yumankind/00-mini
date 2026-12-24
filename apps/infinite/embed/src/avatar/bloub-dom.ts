/**
 * `m/avatar.js` — THE BLOUB FACE, DRAWN WITHOUT VUE, FOR A SITE THAT ASKED FOR ONE.
 *
 * WHY IT IS A LAZY MODULE AT ALL. The vendored engine (`src/avatars/bloub/engine/`) is ~50 KB of
 * measured animation, and `e.js` is one script fetched on every page load of every site running the
 * embed, with a 60 KB gzipped budget for the WHOLE product at level 0. A face the majority of
 * sites never choose cannot be in it. So the loader carries the pixel face — which is a string of
 * `<rect>`s in `src/mini/brand.ts` and costs nothing — and fetches this module only when the site's
 * settings actually say `{ kind: "bloub" }` (`panel/avatar-seam.ts`).
 *
 * WHY IT IS NOT `BloubAvatar.vue`. The embed has no framework and `vite.modules.config.ts` has no
 * Vue plugin; adding one would put ~60 KB of runtime behind a face. So this is the same drawing,
 * built imperatively: upstream's mask (the eyes are HOLES punched through the body, which is what
 * makes them clip themselves against the silhouette) over the same opaque backing path.
 *
 * WHAT IT DELIBERATELY DOES NOT DRAW. The engine's fourteen states carry orbit rings, burst
 * particles, a travelling "!" and a notification dot. The embed only ever asks for `idle` — the one
 * state that wears the chosen body AND the chosen face and follows the pointer — so `arcs`, `dots`,
 * `notif` and `notch` are always empty here and there is no code for them. A busy turn changes the
 * EXPRESSION (to `curieux`, exactly as `bloub.ts`'s table says `think` does) rather than starting an
 * animation, which reads at 22 px in a launcher pill where a spinning ring does not.
 *
 * ONE rAF FOR THE WHOLE PAGE. The panel mounts two of these (the header and the launcher). Two loops
 * would drift out of phase with each other and cost twice as much, so the clock below is shared and
 * it stops itself when the last face is unmounted.
 */

import {
  BotEngine,
  DEMI_VIEWBOX,
  EXPRESSION_BY_ID,
  RAYON,
  SHAPE_BY_ID,
  TURN_TIME,
  clamp,
  easings,
  type BotFrame,
} from "../../../src/avatars/bloub/engine/index.js";
import {
  asBloubState,
  pointerLook,
  resolveBloubColor,
  resolveBloubExpression,
  resolveBloubShape,
} from "../../../src/avatars/bloub/bloub.js";
import { eyeColorFor } from "../../../src/avatars/choice.js";

const NS = "http://www.w3.org/2000/svg";
const VB = DEMI_VIEWBOX;

/** The instant a frozen face is sampled at — past every morph, short of the first blink (1.4 s). */
const STILL_T = 1;
/** A morph that resolves inside one frame: how a look is applied when the clock is not moving. */
const STILL_MORPH = 1 / 60;

export interface BloubMountOptions {
  /** One of the eight English names, or upstream's own French id. */
  shape: string;
  /** A hex, or one of upstream's twelve colour ids. */
  color: string;
  /** One of the sixteen rest expressions. */
  expression?: string;
  size: number;
  /**
   * The surface this face is drawn on. Kept for the caller's sake — it is no longer what shows
   * through the eyes, which is derived from the BODY instead (`eye`, and `choice.ts::eyeColorFor`).
   */
  paper: string;
  /** What shows through the eyes, if the caller knows better than the body does. Rarely passed. */
  eye?: string;
  label?: string;
}

export interface BloubHandle {
  /** A turn is in flight: the face wears `curieux`, which is what `think` means in this family. */
  setBusy(busy: boolean): void;
  /**
   * THE WHOLE VOCABULARY (2026-09-12) — one of the sixteen expressions, one of the fourteen motions.
   *
   * This family is where the vocabulary came from (`src/avatars/mood.ts` says so at length), so there
   * is no mapping to do: the motion IS an engine state and the expression IS an engine expression.
   * The engine's own rule applies and is the reason `idle` is special here too — only `idle` carries
   * `baseFace`, so only `idle` wears the expression.
   *
   * OPTIONAL ON THE INTERFACE, because `m/avatar.js` is fetched from the product host and a browser
   * may hold a cached copy of the build that shipped before this existed. The seam falls back to
   * `setBusy` when it is missing, which is what that build understood.
   */
  setMood?(mood: { expression: string; motion: string }): void;
  /** Take it down: the element is removed and the shared clock stops with the last face. */
  stop(): void;
}

// ── The shared clock ──────────────────────────────────────────────────────────────────────────────

type Tick = (t: number) => void;
const ticks = new Set<Tick>();
let raf = 0;
let started = 0;

function frameLoop(now: number): void {
  raf = requestAnimationFrame(frameLoop);
  const t = (now - started) / 1000;
  for (const tick of [...ticks]) tick(t);
}

function joinClock(tick: Tick): () => void {
  ticks.add(tick);
  if (!raf) {
    started = performance.now();
    raf = requestAnimationFrame(frameLoop);
  }
  return () => {
    ticks.delete(tick);
    if (!ticks.size && raf) {
      cancelAnimationFrame(raf);
      raf = 0;
    }
  };
}

// ── The shared pointer ────────────────────────────────────────────────────────────────────────────

/**
 * One listener for the page, whatever the panel mounted. `pointermove` fires far faster than the
 * screen refreshes, so the coordinate is written to a variable and read by the draw loop — the same
 * rule as the app's `avatars/pointer.ts`, without its Vue refs.
 */
let pointer: { x: number; y: number } | null = null;
let listeners = 0;
const onPointer = (e: Event): void => {
  const p = e as PointerEvent;
  if (typeof p.clientX !== "number") return;
  pointer = { x: p.clientX, y: p.clientY };
};

function watchPointer(): () => void {
  if (++listeners === 1) {
    window.addEventListener("pointermove", onPointer, { passive: true, capture: true });
    window.addEventListener("pointerdown", onPointer, { passive: true, capture: true });
  }
  return () => {
    if (--listeners === 0) {
      window.removeEventListener("pointermove", onPointer, true);
      window.removeEventListener("pointerdown", onPointer, true);
    }
  };
}

// ── One face ──────────────────────────────────────────────────────────────────────────────────────

let uid = 0;

function svgEl<K extends keyof SVGElementTagNameMap>(tag: K, attrs: Record<string, string> = {}): SVGElementTagNameMap[K] {
  const node = document.createElementNS(NS, tag);
  for (const [k, v] of Object.entries(attrs)) node.setAttribute(k, v);
  return node;
}

/**
 * Draw one bloub into `host`, replacing whatever was there.
 *
 * Returns a handle rather than the element: the caller's whole vocabulary is "it is busy now" and
 * "take it away", and everything else — the clock, the pointer, the mask ids — is this module's.
 */
export function mountBloub(host: HTMLElement, opts: BloubMountOptions): BloubHandle {
  const id = `bl${++uid}`;
  const shape = SHAPE_BY_ID.get(resolveBloubShape(opts.shape))?.radii ?? null;
  const ink = resolveBloubColor(opts.color);
  const rest = resolveBloubExpression(opts.expression);
  const engine = new BotEngine(RAYON, "idle", shape, EXPRESSION_BY_ID.get(rest) ?? null);

  const svg = svgEl("svg", {
    width: String(opts.size),
    height: String(opts.size),
    viewBox: `${-VB} ${-VB} ${VB * 2} ${VB * 2}`,
    role: "img",
    "aria-label": opts.label ?? "avatar",
  });
  const mask = svgEl("mask", {
    id,
    maskUnits: "userSpaceOnUse",
    x: String(-VB),
    y: String(-VB),
    width: String(VB * 2),
    height: String(VB * 2),
  });
  const maskBody = svgEl("path", { fill: "#fff" });
  mask.append(maskBody);
  const defs = svgEl("defs");
  defs.append(mask);
  // The opaque backing: a hole shows whatever is behind it, and what is behind a widget's header is
  // the host page, so without this the eyes would be see-through. The body covers all of it EXCEPT
  // the holes, which is why its colour is the eyes' colour and not the surface's — black on a light
  // body, white on a dark one (`choice.ts::eyeColorFor`, and the same rule in `BloubAvatar.vue`).
  // A widget on a stranger's page has no way to measure what it is sitting on; this needs none.
  const backing = svgEl("path", { fill: opts.eye ?? eyeColorFor(ink) });
  const inked = svgEl("g", { mask: `url(#${id})` });
  inked.append(
    svgEl("rect", { x: String(-VB), y: String(-VB), width: String(VB * 2), height: String(VB * 2), fill: ink }),
  );
  // One hairline of the reader's own ink, so a body the colour of the host's page is still a face.
  const ring = svgEl("path", {
    fill: "none",
    stroke: "color-mix(in srgb, currentColor 18%, transparent)",
    "stroke-width": String((VB * 2) / Math.max(1, opts.size)),
  });
  svg.append(defs, backing, inked, ring);
  host.replaceChildren(svg);

  const eyes: SVGPathElement[] = [];
  function paint(frame: BotFrame): void {
    maskBody.setAttribute("d", frame.bodyPath);
    backing.setAttribute("d", frame.bodyPath);
    ring.setAttribute("d", frame.bodyPath);
    svg.setAttribute("opacity", String(frame.bodyAlpha));
    for (let i = 0; i < frame.eyes.length; i++) {
      let eye = eyes[i];
      if (!eye) {
        eye = svgEl("path", { fill: "#000" });
        eyes.push(eye);
        mask.append(eye);
      }
      const drawn = frame.eyes[i]!;
      eye.setAttribute("d", drawn.d);
      eye.setAttribute("transform", drawn.matrix);
      eye.setAttribute("opacity", String(drawn.alpha));
    }
    for (let i = frame.eyes.length; i < eyes.length; i++) eyes[i]!.setAttribute("opacity", "0");
  }

  const still = typeof window !== "undefined" && !!window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;

  /**
   * Aim at the pointer. Normalised on the HALF-WINDOW and not on the face's own size, so that the
   * gaze saturates when the cursor reaches the edge of the screen whatever room the face takes up —
   * upstream's rule, re-centred by `pointerLook` for a face with no settings panel to look at.
   */
  let turnSince: number | null = null;
  function aim(t: number): void {
    const box = svg.getBoundingClientRect();
    if (!box.width || !box.height) return;
    if (turnSince === null) turnSince = t;
    const halfWidth = Math.max(1, window.innerWidth / 2);
    const halfHeight = Math.max(1, window.innerHeight / 2);
    const p = pointer;
    engine.setLook(
      pointerLook({
        nx: p ? clamp((p.x - (box.left + box.width / 2)) / halfWidth, -1, 1) : 0,
        ny: p ? clamp((p.y - (box.top + box.height / 2)) / halfHeight, -1, 1) : 0,
        tour: still ? 1 : easings.easeOutQuint(clamp((t - turnSince) / TURN_TIME)),
        pointer: p !== null,
      }),
      t,
      still ? STILL_MORPH : undefined,
    );
  }

  const stopPointer = watchPointer();
  let stopClock: (() => void) | null = null;
  /** The last instant drawn — what a mood change has to be dated at, or it morphs from the future. */
  let lastT = STILL_T;

  if (still) {
    // A frozen clock IS "no animation" — the engine is a pure function of time, so the breath, the
    // blink schedule and the drift all stop by construction. The gaze still works: it is the content
    // of this family, not its decoration, so a pointer move redraws the one frame.
    const redraw = (): void => {
      aim(STILL_T - STILL_MORPH);
      paint(engine.sample(STILL_T));
    };
    redraw();
    window.addEventListener("pointermove", redraw, { passive: true, capture: true });
    stopClock = () => window.removeEventListener("pointermove", redraw, true);
  } else {
    stopClock = joinClock((t) => {
      lastT = t;
      aim(t);
      paint(engine.sample(t));
    });
  }

  /** The one instant a change is dated at. A frozen clock has to morph from BEFORE its own frame. */
  const now = (): number => (still ? STILL_T - STILL_MORPH : lastT);

  return {
    setBusy(busy) {
      const next = busy ? "curieux" : rest;
      engine.setExpression(EXPRESSION_BY_ID.get(next) ?? null, now());
      if (still) paint(engine.sample(STILL_T));
    },
    setMood(mood) {
      // The motion is an engine state, and an id this build does not know leaves the face where it
      // is rather than throwing it to the default — `asBloubState` is the same guard every other
      // caller of a relayed state id uses.
      const state = asBloubState(mood.motion);
      if (state) engine.setState(state, now());
      // Only `idle` carries `baseFace`, so only `idle` wears a mood. The others have an expression of
      // their own, relieved off the reference video, and it is precisely what they exist to show.
      const wanted = mood.motion === "idle" ? resolveBloubExpression(mood.expression) : rest;
      engine.setExpression(EXPRESSION_BY_ID.get(wanted) ?? null, now());
      if (still) paint(engine.sample(STILL_T));
    },
    stop() {
      stopClock?.();
      stopClock = null;
      stopPointer();
      svg.remove();
    },
  };
}
