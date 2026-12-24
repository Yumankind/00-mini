/**
 * THE CODE TOUR — which slides, whether it opens, and how `?tour` leaves the address bar.
 *
 * The plan: the landing's Code half opens `/app?tour`, and the app
 * shows five slides over itself WHILE IT BOOTS — the boot is part of the show, not something to wait
 * for. Everything about that which can be decided without a document is decided here, so it can be
 * tested without one.
 *
 * ── THE SLIDES ARE THE REEL'S OWN SCENES ──────────────────────────────────────────────────────
 *
 * Not copies of them, and not new drawings: the reel's `CODE_SCENES`, by id (handed in — see
 * `tourSlides`). A tour that redrew the terminal at
 * a larger size would be an eighth scene to keep in step with the seven, and the first time somebody
 * redrew the reel it would be the tour that quietly stopped matching the page it came from. The
 * scenes are built for this (`scenes/code/SceneFrame.vue`): one `--sc-base` and the whole drawing
 * scales, so "at a larger size" is a CSS variable rather than a second implementation.
 *
 * Five of the seven, in the plan's order: terminal, files, git, move, brains. Phone and face are not
 * in it because the tour is shown INSIDE the app on the device the reader is already holding — a
 * slide telling them it works on their phone, on their phone, is a slide that argues with itself.
 *
 * ── THE SENTENCES ARE NOT HERE ────────────────────────────────────────────────────────────────
 *
 * The tour is PRODUCT UI, not marketing copy, so its sentences are keyed and live in
 * `TourModal.vue`, each one a literal sentence inside a `t()` call. A table of English strings here
 * that the modal then translated would be a runtime key — `scripts/i18n-keys.mjs` reports those and
 * `test/i18n-files.test.ts` fails on them, for the good reason that a key no reader can see in the
 * source is a key no translator is ever given.
 *
 * ── ONCE PER BROWSER ──────────────────────────────────────────────────────────────────────────
 *
 */

import type { Component } from "vue";

/** The five, in order. Ids of `CODE_SCENES`, which is what keeps the two lists from drifting. */
export const TOUR_SLIDE_IDS = ["terminal", "files", "git", "move", "brains"] as const;

export type TourSlideId = (typeof TOUR_SLIDE_IDS)[number];

export interface TourSlide {
  id: TourSlideId;
  /** The scene component, taking `{ progress, active }` like everywhere else it is mounted. */
  component: Component;
  /** The scene's own picture-in-a-sentence, for a reader who cannot see it. English, like the reel's. */
  aria: string;
}

/**
 * The slides, resolved from the reel's scene list — WHICH IS HANDED IN.
 *
 * THIS MODULE IMPORTS NO COMPONENT, and that is a payload decision with a number behind it. `App.vue`
 * imports these helpers at the top level (it reads `?tour` in `onMounted`, before anything is lazy),
 * so anything this file imports lands in the app's ENTRY chunk. When the scene list was imported
 * here, the seven Code scenes moved out of the lazy landing chunk and into the entry — downloaded by
 * every visitor to every screen, to draw a modal most of them never open. `TourModal.vue` is the
 * lazy half, it already has the scenes, and it passes them in.
 *
 * An id with no scene behind it is DROPPED rather than rendered as a hole: the ids are a constant
 * here and the scenes are a constant there, so the only way the two disagree is a rename, and a
 * renamed scene should cost a slide rather than a blank modal over a booting app. The test pins the
 * length, which is what turns that dropped slide into a failure somebody sees.
 */
export function tourSlides(scenes: readonly { id: string; aria: string; component: Component }[]): TourSlide[] {
  return TOUR_SLIDE_IDS.flatMap((id) => {
    const scene = scenes.find((s) => s.id === id);
    return scene ? [{ id, component: scene.component, aria: scene.aria }] : [];
  });
}

/** The query the landing's calls to action carry: `/app?tour`. */
export const TOUR_QUERY = "tour";

/** Where the once-per-browser flag lives. The `00.infinite.` prefix is this app's, as in `install.ts`. */
export const TOUR_SEEN_KEY = "00.infinite.tourSeen";

/** Was the tour asked for by the URL? `?tour`, with or without a value. */
export function tourRequested(search: string): boolean {
  try {
    return new URLSearchParams(search.startsWith("?") ? search.slice(1) : search).has(TOUR_QUERY);
  } catch {
    return false;
  }
}

/**
 * SHOULD IT OPEN? Asked for, and not seen before.
 *
 * Both halves matter and each on its own would be wrong. Without `requested`, every first visit to
 * `/app` — a deep link, a shared conversation, somebody's second device — would open a modal over
 * the app they were trying to reach. Without `seen`, the landing's button would replay the tour
 * every time somebody used it, which is what makes a tour a thing people learn to dismiss.
 */
export function shouldOpenTour(options: { requested: boolean; seen: boolean }): boolean {
  return options.requested && !options.seen;
}

/**
 * The same URL without `?tour` — and without a bare `?` when it was the only query.
 *
 * Pure, and a string in and a string out, so the test does not need a `history`: `App.vue` hands it
 * `location.href` and passes the answer to `replaceState`, exactly as it already does for `?claim`.
 * A query that survived its own answer is a modal that comes back on every reload of a page somebody
 * has bookmarked.
 */
export function stripTour(href: string): string {
  let url: URL;
  try {
    url = new URL(href, "https://0-0.chat");
  } catch {
    return href;
  }
  url.searchParams.delete(TOUR_QUERY);
  const query = url.searchParams.toString();
  return `${url.pathname}${query ? `?${query}` : ""}${url.hash}`;
}

/** Has this browser been shown the tour? False when storage is unavailable — see the header. */
export function tourSeen(): boolean {
  try {
    return localStorage.getItem(TOUR_SEEN_KEY) !== null;
  } catch {
    return false;
  }
}

/** Remember that it has. Called when the tour is CLOSED, however it was closed — Skip counts. */
export function markTourSeen(): void {
  try {
    localStorage.setItem(TOUR_SEEN_KEY, new Date().toISOString());
  } catch {
    /* a browser that will not remember a preference still shows the app */
  }
}

/** Step the slides, wrapping in both directions — the arrows and the dots share this. */
export function stepSlide(index: number, delta: number, count: number): number {
  if (count <= 0) return 0;
  return (((index + delta) % count) + count) % count;
}
