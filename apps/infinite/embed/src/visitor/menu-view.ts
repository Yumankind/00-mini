/**
 * THE VISUAL MENU, DRAWN (the chat links' `chat-menu.js` `slideHtml` / `controlHtml` / `mount`, inside the
 * panel's sheet). `menu.ts` decides the slides; this draws them and wires three things:
 *
 *  · an IntersectionObserver on the scroller marks the chip of the slide on screen (`aria-current`),
 *    scrolls that chip into the bar, and plays only the clip on screen;
 *  · a chip jumps to its section's first slide;
 *  · ↑/↓, Page Up/Down, Home and End step the slides; ←/→ step a focused gallery. Reduced motion jumps
 *    instead of gliding.
 *
 * Images load lazily and decode asynchronously, except the first slide's first picture; each fades in
 * once loaded, and one that will not load leaves the slide's own ground. No text is ever set as HTML:
 * names, prices and descriptions are the workspace's, and they go in as text.
 */
import { galleryIndex, listSize, menuSlides, sectionOfSlide, stepKey, type MenuModel, type MenuPhoto, type MenuSlide } from "./menu.js";
import { svg } from "./icons.js";
import type { MenuItem } from "./model.js";

export interface MenuViewContext {
  items: MenuItem[];
  /** The name of a section the catalogue left unnamed. */
  fallbackSection: string;
  /** An item's price line ("€4.50", or the business's own note), or "". */
  price(item: MenuItem): string;
  /** The lines under the price: its window while it is closed, its minimum, its automatic extras (`itemNotes`). */
  notes(item: MenuItem): string[];
  /** False where the business takes no orders in the chat: the list is to read, with no control on it. */
  canOrder: boolean;
  /** How many are in the basket with no options (the stepper's count). */
  qty(item: MenuItem): number;
  /** +1 or −1 of an item with no options. The view repaints that control. */
  step(item: MenuItem, delta: 1 | -1): void;
  /** An item with options: the options sheet. */
  choose(item: MenuItem): void;
  words: {
    add: string;
    choose: string;
    /** The control of an item outside its window. */
    unavailable: string;
    sections: string;
    menu: string;
    addOne(name: string): string;
    oneMore(name: string): string;
    oneFewer(name: string): string;
    chooseFor(name: string): string;
    inBasket(n: number): string;
    photo(name: string, k: number, n: number): string;
    photosOf(name: string): string;
  };
  reduced(): boolean;
}

export interface MenuHandle {
  goTo(index: number): void;
  /** The slide on screen. */
  at(): number;
  /** Redraw one item's control (after the basket changed), or all of them. */
  repaint(itemId?: string): void;
  destroy(): void;
}

const el = <K extends keyof HTMLElementTagNameMap>(tag: K, props: Partial<HTMLElementTagNameMap[K]> = {}, children: (Node | string)[] = []): HTMLElementTagNameMap[K] => {
  const node = document.createElement(tag);
  Object.assign(node, props);
  for (const c of children) node.append(c);
  return node;
};

/** A control: Choose (options), Add, or the stepper once it is in the basket. */
function control(item: MenuItem, ctx: MenuViewContext): HTMLElement {
  const box = el("div", { className: "mm-ctl" });
  box.dataset.ctl = item.id;
  if (!ctx.canOrder) return box;
  // OUTSIDE ITS WINDOW: on the menu, and not added. One already in a restored basket
  // keeps its stepper, so it can be taken out.
  if (item.availableNow === false && !ctx.qty(item)) {
    box.append(el("button", { type: "button", className: "mv-btn mm-btn", disabled: true, textContent: ctx.words.unavailable }));
    return box;
  }
  if (item.modifierGroups?.length) {
    const b = el("button", { type: "button", className: "mv-btn mv-primary mm-btn", textContent: ctx.words.choose });
    b.setAttribute("aria-label", ctx.words.chooseFor(item.name));
    b.addEventListener("click", () => ctx.choose(item));
    box.append(b);
    return box;
  }
  const n = ctx.qty(item);
  if (!n) {
    const b = el("button", { type: "button", className: "mv-btn mv-primary mm-btn" });
    b.innerHTML = svg("plus");
    b.append(ctx.words.add);
    b.setAttribute("aria-label", ctx.words.addOne(item.name));
    b.addEventListener("click", () => ctx.step(item, 1));
    box.append(b);
    return box;
  }
  const minus = el("button", { type: "button", innerHTML: svg("minus") });
  minus.setAttribute("aria-label", ctx.words.oneFewer(item.name));
  minus.addEventListener("click", () => ctx.step(item, -1));
  const plus = el("button", { type: "button", innerHTML: svg("plus") });
  plus.setAttribute("aria-label", ctx.words.oneMore(item.name));
  plus.addEventListener("click", () => ctx.step(item, 1));
  const count = el("span", { className: "mm-count", textContent: String(n) });
  count.setAttribute("aria-live", "polite");
  count.setAttribute("aria-label", ctx.words.inBasket(n));
  box.append(el("span", { className: "mm-stepper" }, [minus, count, plus]));
  return box;
}

/** An item's pictures as a snap gallery, or the one picture; `dots` is the row of dots for more than one. */
export function photoStage(photos: MenuPhoto[], name: string, words: Pick<MenuViewContext["words"], "photo" | "photosOf">, eager: boolean): { stage: HTMLElement; dots: HTMLElement | null } {
  const alt = (k: number): string => (photos.length > 1 ? words.photo(name, k + 1, photos.length) : name);
  if (photos.length === 1) return { stage: el("div", { className: "mm-wrap" }, [media(photos[0]!, alt(0), eager)]), dots: null };
  // MORE THAN ONE PHOTO: a horizontal snap gallery inside the vertical slide (native nested snap).
  const gallery = el("div", { className: "mm-gallery", tabIndex: 0 });
  gallery.setAttribute("role", "group");
  gallery.setAttribute("aria-roledescription", "gallery");
  gallery.setAttribute("aria-label", words.photosOf(name));
  gallery.dataset.gallery = "1";
  photos.forEach((p, k) => gallery.append(el("div", { className: "mm-frame" }, [media(p, alt(k), eager && k === 0)])));
  const dots = el("div", { className: "mm-dots" });
  dots.setAttribute("aria-hidden", "true");
  photos.forEach((_, k) => dots.append(el("span", { className: k ? "" : "on" })));
  return { stage: gallery, dots };
}

/** The dot of the picture on screen. */
export function markDot(gallery: HTMLElement, dots: Element | null | undefined): void {
  const at = galleryIndex(gallery.scrollLeft, gallery.clientWidth, gallery.childElementCount);
  dots?.querySelectorAll("span").forEach((d, k) => ((d as HTMLElement).className = k === at ? "on" : ""));
}

function media(photo: MenuPhoto, alt: string, eager: boolean): HTMLElement {
  const node =
    photo.type === "video"
      ? el("video", { className: "mm-media", src: photo.url, muted: true, loop: true, playsInline: true, preload: "metadata" })
      : el("img", { className: "mm-media", src: photo.url, alt, decoding: "async", loading: eager ? "eager" : "lazy" });
  if (photo.type === "video") node.setAttribute("aria-label", alt);
  const on = (): void => node.classList.add("on");
  node.addEventListener(photo.type === "video" ? "loadeddata" : "load", on);
  if (photo.type !== "video" && (node as HTMLImageElement).complete) on();
  return node;
}

function slideNode(slide: MenuSlide, index: number, model: MenuModel, ctx: MenuViewContext): HTMLElement {
  const h = `mm-h-${index}`;
  const art = el("article", { className: slide.kind === "item" ? "mm-slide" : "mm-slide mm-list", id: `mm-s-${index}` });
  art.dataset.slide = String(index);
  art.setAttribute("aria-labelledby", h);
  if (slide.kind === "item") {
    const it = slide.item;
    const { stage, dots } = photoStage(slide.photos, it.name, ctx.words, index === 0);
    art.append(stage);
    const scrim = el("div", { className: "mm-scrim" });
    if (dots) scrim.append(dots);
    const title = el("h4", { id: h, textContent: it.name });
    title.dir = "auto";
    scrim.append(title);
    const price = ctx.price(it);
    if (price) scrim.append(el("p", { className: "mm-price", textContent: price }));
    if (it.description) {
      const d = el("p", { className: "mm-desc", textContent: it.description });
      d.dir = "auto";
      scrim.append(d);
    }
    for (const n of ctx.notes(it)) scrim.append(el("p", { className: "mm-note", textContent: n }));
    scrim.append(control(it, ctx));
    art.append(scrim);
    return art;
  }
  const head = el("h4", { id: h, textContent: model.sections[slide.section]?.name ?? ctx.fallbackSection });
  head.dir = "auto";
  if (slide.part > 1) head.append(el("span", { className: "mm-part", textContent: ` · ${slide.part}` }));
  const list = el("ul");
  for (const it of slide.items) {
    const name = el("span", { className: "mm-row-name", textContent: it.name });
    name.dir = "auto";
    const text = el("div", { className: "mm-row-text" }, [name]);
    if (it.description) {
      const d = el("span", { className: "mm-row-desc", textContent: it.description });
      d.dir = "auto";
      text.append(d);
    }
    for (const n of ctx.notes(it)) text.append(el("span", { className: "mm-note", textContent: n }));
    const row = el("li", { className: "mm-row" }, [text]);
    const p = ctx.price(it);
    if (p) row.append(el("span", { className: "mm-row-price", textContent: p }));
    row.append(control(it, ctx));
    list.append(row);
  }
  art.append(head, list);
  return art;
}

/**
 * Draw the menu into `host` (the sheet's body, emptied), sized to it: the list slides hold as many rows
 * as fit the scroller's height, measured once it is on screen.
 */
export function mountMenu(host: HTMLElement, ctx: MenuViewContext): MenuHandle {
  host.replaceChildren();
  host.classList.add("mm-host");
  const chips = el("div", { className: "mm-chips" });
  chips.setAttribute("role", "navigation");
  chips.setAttribute("aria-label", ctx.words.sections);
  const scroller = el("div", { className: "mm-scroll", tabIndex: 0 });
  scroller.setAttribute("role", "region");
  scroller.setAttribute("aria-label", ctx.words.menu);
  host.append(chips, scroller);

  const perList = listSize(scroller.clientHeight || host.clientHeight - 44 || 480);
  const model = menuSlides(ctx.items, perList, ctx.fallbackSection);
  model.sections.forEach((s, i) => {
    const c = el("button", { type: "button", className: "mm-chip", textContent: s.name });
    c.dataset.chip = String(i);
    c.dir = "auto";
    chips.append(c);
  });
  chips.hidden = model.sections.length < 2;
  model.slides.forEach((s, i) => scroller.append(slideNode(s, i, model, ctx)));

  const slides = [...scroller.querySelectorAll<HTMLElement>(".mm-slide")];
  let index = 0;
  const behavior = (): ScrollBehavior => (ctx.reduced() ? "auto" : "smooth");
  const mark = (section: number): void => {
    for (const c of chips.querySelectorAll<HTMLElement>("[data-chip]")) {
      const on = Number(c.dataset.chip) === section;
      if (on) c.setAttribute("aria-current", "true");
      else c.removeAttribute("aria-current");
      if (on && chips.scrollWidth > chips.clientWidth) chips.scrollTo({ left: Math.max(0, c.offsetLeft - 12), behavior: behavior() });
    }
  };
  const goTo = (i: number): void => {
    if (!slides.length) return;
    index = Math.min(Math.max(0, i), slides.length - 1);
    scroller.scrollTo({ top: slides[index]!.offsetTop, behavior: behavior() });
    mark(sectionOfSlide(model.slides, index));
  };

  let io: IntersectionObserver | null = null;
  if (typeof IntersectionObserver === "function") {
    io = new IntersectionObserver(
      (entries) => {
        for (const e of entries) {
          const v = e.target.querySelector("video");
          if (e.isIntersecting && e.intersectionRatio >= 0.6) {
            index = Number((e.target as HTMLElement).dataset.slide);
            mark(sectionOfSlide(model.slides, index));
            if (v && !ctx.reduced()) void v.play().catch(() => {});
          } else v?.pause();
        }
      },
      { root: scroller, threshold: [0, 0.6] },
    );
    for (const s of slides) io.observe(s);
  }
  const onChip = (ev: Event): void => {
    const c = (ev.target as Element | null)?.closest<HTMLElement>("[data-chip]");
    const sec = c ? model.sections[Number(c.dataset.chip)] : undefined;
    if (sec) goTo(sec.first);
  };
  const onGallery = (ev: Event): void => {
    const g = ev.target as HTMLElement;
    if (!g?.dataset?.gallery) return;
    markDot(g, g.parentElement?.querySelector(".mm-dots"));
  };
  const onKey = (ev: KeyboardEvent): void => {
    const target = ev.target as HTMLElement;
    if (target.closest("input, textarea, select")) return;
    if (target.dataset?.gallery && (ev.key === "ArrowLeft" || ev.key === "ArrowRight")) {
      ev.preventDefault();
      const rtl = getComputedStyle(target).direction === "rtl" ? -1 : 1;
      target.scrollBy({ left: (ev.key === "ArrowRight" ? 1 : -1) * rtl * target.clientWidth, behavior: behavior() });
      return;
    }
    const to = stepKey(ev.key, index, slides.length);
    if (to === null) return;
    ev.preventDefault();
    goTo(to);
  };
  chips.addEventListener("click", onChip);
  scroller.addEventListener("keydown", onKey);
  scroller.addEventListener("scroll", onGallery, { capture: true, passive: true });
  mark(sectionOfSlide(model.slides, 0));

  return {
    goTo,
    at: () => index,
    repaint: (itemId) => {
      for (const box of scroller.querySelectorAll<HTMLElement>(".mm-ctl")) {
        if (itemId && box.dataset.ctl !== itemId) continue;
        const item = ctx.items.find((i) => i.id === box.dataset.ctl);
        if (!item) continue;
        const hadFocus = box.contains(host.getRootNode() instanceof ShadowRoot ? (host.getRootNode() as ShadowRoot).activeElement : null);
        const next = control(item, ctx);
        box.replaceWith(next);
        // A keyboard visitor on the stepper stays on it: the + they pressed, or Add's replacement.
        if (hadFocus) (next.querySelector<HTMLElement>("button:last-of-type") ?? next.querySelector<HTMLElement>("button"))?.focus({ preventScroll: true });
      }
    },
    destroy: () => {
      io?.disconnect();
      scroller.querySelectorAll("video").forEach((v) => v.pause());
    },
  };
}
