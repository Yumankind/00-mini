/**
 *  · An item WITH a picture is one full-bleed slide; more than one picture (`media[]`) is a horizontal
 *    snap gallery inside it, with dots.
 *  · Items WITHOUT a picture, consecutive within a section, share list slides of `perList` rows, sized
 *    so a list never scrolls inside its slide. A section with no pictures is only list slides.
 *  · Sections keep the catalogue's order and are the chips of the sticky bar: a chip jumps to its
 *    section's first slide, and the active chip follows the slide on screen.
 *
 * This file is the PURE half, ported rule for rule and tested (`test/embed/visitor-menu.test.ts`);
 * `menu-view.ts` draws it inside the panel's sheet.
 */
import type { MenuItem } from "./model.js";

/** A picture or a clip the slide can show: `https:` only, at most twelve, in the catalogue's order. */
export interface MenuPhoto {
  url: string;
  type: "image" | "video";
}

export type MenuSlide =
  | { kind: "item"; section: number; item: MenuItem; photos: MenuPhoto[] }
  | { kind: "list"; section: number; items: MenuItem[]; part: number };

export interface MenuModel {
  sections: Array<{ name: string; first: number }>;
  slides: MenuSlide[];
}

/** An item's pictures (the storefront core's `itemHasMedia`, read the embed's way: `https:` or nothing). */
export function photosOf(item: MenuItem): MenuPhoto[] {
  return (item.media ?? [])
    .filter((m) => !!m && typeof m.url === "string" && /^https:\/\//.test(m.url) && (m.type === "image" || m.type === "video"))
    .slice(0, 12)
    .map((m) => ({ url: m.url, type: m.type as "image" | "video" }));
}

/** The slides for a catalogue. `fallbackSection` names a section the catalogue left unnamed. */
export function menuSlides(items: MenuItem[], perList: number, fallbackSection = "Menu"): MenuModel {
  const per = Math.max(1, Math.floor(perList) || 1);
  const order: string[] = [];
  const by = new Map<string, MenuItem[]>();
  for (const it of Array.isArray(items) ? items : []) {
    if (!it || typeof it !== "object") continue;
    const name = it.section || fallbackSection;
    if (!by.has(name)) {
      by.set(name, []);
      order.push(name);
    }
    by.get(name)!.push(it);
  }
  const sections: MenuModel["sections"] = [];
  const slides: MenuSlide[] = [];
  order.forEach((name, si) => {
    const first = slides.length;
    let run: MenuItem[] = [];
    let part = 0;
    const flush = (): void => {
      for (let i = 0; i < run.length; i += per) slides.push({ kind: "list", section: si, items: run.slice(i, i + per), part: ++part });
      run = [];
    };
    for (const it of by.get(name)!) {
      const photos = photosOf(it);
      if (photos.length) {
        flush();
        slides.push({ kind: "item", section: si, item: it, photos });
      } else run.push(it);
    }
    flush();
    sections.push({ name, first });
  });
  return { sections, slides };
}

/** How many list rows fit a slide of `height` px with no inner scroll (a heading on top, rows of `row`). */
export function listSize(height: number, row = 60, chrome = 64): number {
  const n = Math.floor((height - chrome) / row);
  return Math.max(3, Math.min(10, Number.isFinite(n) ? n : 3));
}

/** The section a slide belongs to, or -1 for an empty menu. */
export function sectionOfSlide(slides: MenuSlide[], index: number): number {
  if (!slides.length) return -1;
  return slides[Math.min(Math.max(0, index | 0), slides.length - 1)]!.section;
}

/** The slide a key moves to, or null for a key the menu does not take. No wrapping. */
export function stepKey(key: string, index: number, count: number): number | null {
  if (count <= 0) return null;
  const to =
    key === "ArrowDown" || key === "PageDown"
      ? index + 1
      : key === "ArrowUp" || key === "PageUp"
        ? index - 1
        : key === "Home"
          ? 0
          : key === "End"
            ? count - 1
            : null;
  return to === null ? null : Math.min(Math.max(0, to), count - 1);
}

/** Which photo of a gallery is showing, from its horizontal scroll (either direction). */
export function galleryIndex(scrollLeft: number, width: number, count: number): number {
  if (count <= 0) return 0;
  return Math.min(count - 1, Math.max(0, Math.round(Math.abs(scrollLeft) / Math.max(1, width))));
}

/** How many of this item are in the basket with NO options (the stepper's count; an optioned line is "Choose"). */
export function plainQuantity(cart: Array<{ catalogItemId: string; quantity: number; options: unknown[] }>, itemId: string): number {
  const line = cart.find((l) => l.catalogItemId === itemId && !l.options.length);
  return line ? line.quantity : 0;
}
