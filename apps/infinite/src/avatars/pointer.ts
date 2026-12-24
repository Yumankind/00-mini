/**
 * ONE POINTER, HOWEVER MANY EYES — a single window listener the whole gallery shares.
 *
 * The SVG avatars all look at the same cursor, so thirty of them must not mean thirty `mousemove`
 * handlers: `mousemove` fires far faster than the screen refreshes, and thirty handlers each doing
 * their own arithmetic is thirty times the work for one picture. So this module keeps ONE listener,
 * writes the raw coordinate into a variable, and publishes it to the reactive ref at most once per
 * animation frame. Everything downstream is a `computed`, which Vue already batches.
 *
 * TOUCH IS A POINTER TOO. On a phone there is no hover, so the last place a finger touched is the
 * thing the eyes look at — which turns out to be the right behaviour: the face looks where you just
 * tapped. `pointerdown`/`pointermove` cover both without a second code path, and `pointerType` is
 * not consulted at all.
 *
 * GEOMETRY IS PUBLISHED SEPARATELY. An avatar needs its own centre in client coordinates, which is a
 * `getBoundingClientRect()` — a layout read. Doing one per avatar per frame would thrash layout, so
 * instead the module bumps `viewportEpoch` when the page scrolls or resizes and each avatar
 * re-measures then, which is the only time its centre can have moved.
 *
 * The listener is reference-counted: it attaches when the first avatar mounts and detaches when the
 * last one unmounts, so a page with no avatars on it pays nothing.
 */
import { onBeforeUnmount, onMounted, readonly, ref, type Ref } from "vue";

/**
 * A place on the screen, in client coordinates. It used to be imported from `eyes.ts`, which was the
 * SVG family's geometry; that family is gone (2026-09-11) and the bloub faces are the only readers
 * left, so the two-number type lives here rather than in a module kept alive for it.
 */
export interface Point {
  x: number;
  y: number;
}

/** The subset of `window` this module touches — small enough that a test can be the window. */
export interface PointerTarget {
  addEventListener(type: string, listener: (event: unknown) => void, options?: unknown): void;
  removeEventListener(type: string, listener: (event: unknown) => void, options?: unknown): void;
}

export interface PointerHost {
  target: PointerTarget;
  requestFrame(callback: () => void): number;
  cancelFrame(handle: number): void;
}

const pointerRef = ref<Point | null>(null);
const epochRef = ref(0);

/** Where the pointer last was, in client coordinates. `null` until something moves. */
export const pointerPoint = readonly(pointerRef) as Readonly<Ref<Point | null>>;
/** Bumped whenever an avatar's own position on screen may have changed. */
export const viewportEpoch = readonly(epochRef) as Readonly<Ref<number>>;

let host: PointerHost | null = null;
let listeners = 0;
let frame = 0;
let pending: Point | null = null;
let epochFrame = 0;

function defaultHost(): PointerHost | null {
  if (typeof window === "undefined") return null;
  return {
    target: window as unknown as PointerTarget,
    requestFrame: (cb) => window.requestAnimationFrame(cb),
    cancelFrame: (h) => window.cancelAnimationFrame(h),
  };
}

function flush(): void {
  frame = 0;
  if (pending) pointerRef.value = pending;
  pending = null;
}

function onPointer(event: unknown): void {
  const e = event as { clientX?: number; clientY?: number };
  if (typeof e.clientX !== "number" || typeof e.clientY !== "number") return;
  pending = { x: e.clientX, y: e.clientY };
  // At most one publish per frame: `pointermove` outruns the display by a wide margin.
  if (!frame && host) frame = host.requestFrame(flush);
}

function onGeometry(): void {
  if (epochFrame || !host) return;
  epochFrame = host.requestFrame(() => {
    epochFrame = 0;
    epochRef.value += 1;
  });
}

/**
 * Attach the shared listeners, or join the ones already attached. Returns the detach for THIS
 * caller; the real listeners go away when the last caller has released.
 */
export function startPointerTracking(custom?: PointerHost): () => void {
  const resolved = custom ?? host ?? defaultHost();
  if (!resolved) return () => {};
  if (listeners === 0) {
    host = resolved;
    host.target.addEventListener("pointermove", onPointer, { passive: true });
    host.target.addEventListener("pointerdown", onPointer, { passive: true });
    host.target.addEventListener("scroll", onGeometry, { passive: true, capture: true });
    host.target.addEventListener("resize", onGeometry, { passive: true });
  }
  listeners += 1;
  let released = false;
  return () => {
    if (released) return;
    released = true;
    listeners -= 1;
    if (listeners > 0 || !host) return;
    host.target.removeEventListener("pointermove", onPointer);
    host.target.removeEventListener("pointerdown", onPointer);
    host.target.removeEventListener("scroll", onGeometry, { capture: true });
    host.target.removeEventListener("resize", onGeometry);
    if (frame) host.cancelFrame(frame);
    if (epochFrame) host.cancelFrame(epochFrame);
    frame = 0;
    epochFrame = 0;
    pending = null;
    host = null;
  };
}

/** Test seam: forget the pointer and the epoch between cases. */
export function resetPointerTracking(): void {
  pointerRef.value = null;
  epochRef.value = 0;
  listeners = 0;
  frame = 0;
  epochFrame = 0;
  pending = null;
  host = null;
}

/** The component-facing half: join on mount, release on unmount, read two refs. */
export function usePointer(): { point: Readonly<Ref<Point | null>>; epoch: Readonly<Ref<number>> } {
  let stop: (() => void) | null = null;
  onMounted(() => {
    stop = startPointerTracking();
  });
  onBeforeUnmount(() => {
    stop?.();
    stop = null;
  });
  return { point: pointerPoint, epoch: viewportEpoch };
}
