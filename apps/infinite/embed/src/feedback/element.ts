/**
 * WHAT THE VISITOR POINTED AT, AS A RECORD — the pure half of website feedback.
 *
 * *"by clicking on an element, it opens a bubble input nearby to send to the chat / give feedback"*.
 * An owner reading that feedback next week needs to know WHICH element, on a page they may have
 * redesigned since, and the only honest answer is a short record: a selector they can paste into their
 * own console, the role and words a person would recognise it by, and where on the screen it was.
 *
 * EVERY FUNCTION HERE IS PURE, and that is not a style preference — it is what makes a selector
 * builder testable. `document` is a global the embed's suite does not have (vitest.config.ts runs in
 * node on purpose), so nothing here touches one: an element is read through `ElementLike`, which a
 * plain object satisfies, and the three facts only a browser knows — is this selector unique, what is
 * the element's rectangle, how far is the page scrolled — arrive as ARGUMENTS from `feedback/pick.ts`.
 *
 * THIS FILE IS NOT IN `e.js`. It rides in `m/feedback.js` with the pick mode that builds a descriptor
 * and in `m/registry.js` with the client that posts one (`registry/client.ts` clips at the door).
 * `test/embed/bundle-budget.test.ts` pins that the loader cannot reach it.
 */

import { t } from "../../../src/i18n/i18n.js";
import { labelOf, roleOf, tagOf, type ElementLike, type ElementRole } from "./read.js";

/**
 * THE TWO PURE READERS LIVE NEXT DOOR NOW (2026-09-12).
 *
 * `roleOf` and `labelOf` — and the `ElementLike` view they read through — moved to `feedback/read.ts`
 * when the JOURNEY BUFFER started needing them. The journey runs at level 0, in `e.js`, and this file
 * is `m/feedback.js`: two copies of "is a `<summary>` a button?" would be two answers to it. They are
 * re-exported here so every caller and every test still reads them where they always did, and what is
 * left in this file is everything a DESCRIPTOR needs and a click entry does not — the selector chain,
 * the 1024-character clip, and the six role words in the visitor's own language.
 */
export {
  ELEMENT_ROLES,
  TEXT_MAX,
  labelOf,
  roleOf,
  tagOf,
  type ElementLike,
  type ElementRole,
} from "./read.js";

/**
 * The descriptor, as it travels: to the owner's inbox as the item's `element` field, and to the model
 * as one line of run context.
 *
 * `role` and `tag` are the MACHINE words (lower case, English, untranslated) because they are fields
 * of a record an owner greps — the same reasoning that keeps `visitor:`/`agent:` out of the transcript
 * translation (`registry/leads.ts`). The word a VISITOR reads is `roleWord`, below.
 */
export interface ElementDescriptor {
  /** A short CSS path that resolves in the owner's own console. Never carries text content. */
  selector: string;
  /** `button`, `a`, `h2` — the tag as written, lower case. */
  tag: string;
  role: ElementRole;
  /** The words a person would recognise it by, ≤ `TEXT_MAX`. Empty when it has none. */
  text: string;
  /** Viewport coordinates, rounded: where the ring was when they clicked. */
  rect: { x: number; y: number; w: number; h: number };
  viewport: { w: number; h: number };
  scrollY: number;
}

/** How deep the nth-of-type chain may go before it stops being a selector anybody can read. */
export const SELECTOR_LEVELS = 6;
/** `JSON.stringify(descriptor).length` may not exceed this on the wire. */
export const ELEMENT_JSON_MAX = 1024;

/** An id or class that can go into a selector as itself, rather than as a quoted attribute. */
const BARE_NAME = /^[A-Za-z_][\w-]*$/;

/** A value inside `[attr="…"]`. Only two characters can end the quoted run. */
const quote = (value: string): string => value.replace(/\\/g, "\\\\").replace(/"/g, '\\"');

/**
 * THE ATTRIBUTES WORTH NAMING AN ELEMENT BY, in order of how deliberate they are.
 *
 * A `data-testid` was written so that something could be addressed; a `name` is part of a form's
 * contract; an `aria-label` is the accessible name. All three survive a redesign that renumbers every
 * `<div>`, which is the whole point of preferring them to a positional chain.
 */
const NAMING_ATTRIBUTES = ["data-testid", "data-test-id", "data-test", "data-qa", "name", "aria-label"] as const;

/** How long an attribute value may be before a selector built from it stops being short. */
const ATTRIBUTE_CHARS = 80;

/**
 * ONE ELEMENT, AS A CSS PATH — short where it can be, positional where it must be, and NEVER text.
 *
 * `:has-text()` and `:contains()` are not CSS, the owner's console would refuse them, and a selector
 * built out of a visitor-facing sentence breaks the day that sentence is translated. So the words go
 * in `text` where they belong, and the selector is structure only.
 *
 * `isUnique` is injected because uniqueness is a question about a document and this file has none:
 * `feedback/pick.ts` passes `(s) => document.querySelectorAll(s).length === 1`. A builder that could
 * not ask would have to emit the full chain every time, and `#buy-now` is the answer an owner wants.
 *
 * The four steps, in order, each stopping as soon as it has something unique:
 *   1. `#id`, when the id is a bare name and no second element answers it;
 *   2. `tag[data-testid="…"]` and its siblings above — deliberate handles, redesign-proof;
 *   3. a `>` chain of `tag:nth-of-type(n)` segments, lengthened one ancestor at a time and tested at
 *      every length, so the shortest unique path wins and a page with ids high up gets `#main > …`;
 *   4. the chain as far as it got. NOT unique, and that is the honest answer: an owner pasting it gets
 *      the right KIND of element in the right place, and the descriptor's `text` and `rect` say which.
 */
export function cssPathFor(el: ElementLike, isUnique: (selector: string) => boolean): string {
  const id = (el.getAttribute("id") ?? "").trim();
  if (id && BARE_NAME.test(id) && isUnique(`#${id}`)) return `#${id}`;

  const tag = tagOf(el);
  for (const name of NAMING_ATTRIBUTES) {
    const value = (el.getAttribute(name) ?? "").trim();
    if (!value || value.length > ATTRIBUTE_CHARS) continue;
    const selector = `${tag}[${name}="${quote(value)}"]`;
    if (isUnique(selector)) return selector;
  }

  const segments: string[] = [];
  let node: ElementLike | null = el;
  for (let level = 0; node && level < SELECTOR_LEVELS; level++) {
    segments.unshift(segmentFor(node));
    const path = segments.join(" > ");
    if (isUnique(path)) return path;
    const parent: ElementLike | null = node.parentElement;
    // An ancestor with an id of its own roots the chain in one hop, which is both shorter and stabler
    // than four more levels of counting.
    if (parent) {
      const parentId = (parent.getAttribute("id") ?? "").trim();
      if (parentId && BARE_NAME.test(parentId) && isUnique(`#${parentId}`)) return `#${parentId} > ${path}`;
    }
    node = parent;
  }
  return segments.join(" > ");
}

/**
 * `button:nth-of-type(3)`, or `button` when it is the only one of its tag among its siblings.
 *
 * `nth-of-type` counts elements of the same TAG, which is what makes the index survive a sibling of
 * another tag being added beside it — `nth-child` would not.
 */
function segmentFor(el: ElementLike): string {
  const tag = tagOf(el);
  const parent = el.parentElement;
  if (!parent) return tag;
  let index = 0;
  let total = 0;
  for (let i = 0; i < parent.children.length; i++) {
    const sibling = parent.children[i]!;
    if (tagOf(sibling) !== tag) continue;
    total++;
    if (sibling === el) index = total;
  }
  if (total <= 1 || index === 0) return tag;
  return `${tag}:nth-of-type(${index})`;
}

export interface DescribeContext {
  isUnique: (selector: string) => boolean;
  /** `getBoundingClientRect()`, as the caller read it. Viewport coordinates. */
  rect: { left: number; top: number; width: number; height: number };
  viewport: { w: number; h: number };
  scrollY: number;
}

/** Every number in a descriptor is a whole pixel: a record, not a measurement. */
const px = (n: number): number => (Number.isFinite(n) ? Math.round(n) : 0);

/**
 * The whole record, from a live element and the three facts a browser knows.
 *
 * It is CLIPPED here rather than at the door only as far as `text` goes; `clipDescriptor` is what
 * guarantees the wire's 1024 characters, and `registry/client.ts` calls it on the way out so that the
 * guarantee belongs to the one place a body is built.
 */
export function describeElement(el: ElementLike, ctx: DescribeContext): ElementDescriptor {
  return {
    selector: cssPathFor(el, ctx.isUnique),
    tag: tagOf(el),
    role: roleOf(el),
    text: labelOf(el),
    rect: { x: px(ctx.rect.left), y: px(ctx.rect.top), w: px(ctx.rect.width), h: px(ctx.rect.height) },
    viewport: { w: px(ctx.viewport.w), h: px(ctx.viewport.h) },
    scrollY: px(ctx.scrollY),
  };
}

/**
 * THE 1024-CHARACTER GUARANTEE.
 *
 * Only two fields can be long, and they are shortened in the order that costs the owner least: the
 * visible text first (the descriptor already carries `role` and `rect`, and a hundred characters of a
 * heading says what forty does), then the selector, which is the field an owner actually pastes and so
 * is the last thing given up. Everything else is a number.
 *
 * It never throws and it never drops a field: an oversized descriptor becomes a shorter descriptor,
 * because a record with `text` missing reads as an element with no words, which is a different fact.
 */
export function clipDescriptor(descriptor: ElementDescriptor): ElementDescriptor {
  let out = descriptor;
  if (JSON.stringify(out).length <= ELEMENT_JSON_MAX) return out;
  const overhead = JSON.stringify({ ...out, text: "", selector: "" }).length;
  const room = ELEMENT_JSON_MAX - overhead;
  if (room <= 0) return { ...out, text: "", selector: "" };
  // Two thirds of what is left to the selector, because that is the field with a job to do.
  const forSelector = Math.min(out.selector.length, Math.max(0, Math.floor((room * 2) / 3)));
  out = { ...out, selector: out.selector.slice(0, forSelector) };
  out = { ...out, text: out.text.slice(0, Math.max(0, room - forSelector)) };
  // JSON escapes (a quote in a selector, a backslash in a label) can still push it over; trim the text
  // a character at a time rather than guessing at an escape budget.
  while (out.text && JSON.stringify(out).length > ELEMENT_JSON_MAX) {
    out = { ...out, text: out.text.slice(0, -1) };
  }
  while (out.selector && JSON.stringify(out).length > ELEMENT_JSON_MAX) {
    out = { ...out, selector: out.selector.slice(0, -1) };
  }
  return out;
}

// ── the words a person reads ────────────────────────────────────────────────────────────────────

/**
 * The role, as a visitor's own language says it.
 *
 * Six keys and a `switch` rather than a table, because `test/i18n-files.test.ts` refuses a key built
 * at runtime: a `Record<ElementRole, string>` built at module load would hold English for ever, and
 * translating a lookup into that table would hand the extractor a key no translator can see.
 */
export function roleWord(role: ElementRole): string {
  switch (role) {
    case "button":
      return t("Button");
    case "link":
      return t("Link");
    case "heading":
      return t("Heading");
    case "image":
      return t("Image");
    case "input":
      return t("Field");
    default:
      return t("Text");
  }
}

/**
 * "Button · Buy now" — what the bubble says it is about, and what the owner's card repeats.
 *
 * An element with no words of its own is its role alone, because "Image · " with nothing after it
 * reads as a label that failed to load rather than as a picture nobody named.
 */
export function elementLabel(descriptor: ElementDescriptor): string {
  const text = descriptor.text.trim();
  return text ? t("{role} · {text}", { role: roleWord(descriptor.role), text }) : roleWord(descriptor.role);
}

/** What the label says when the feedback is about the whole page and not a thing on it. */
export function pageLabel(): string {
  return t("This page");
}

/**
 * The line the MODEL is told is deliberately NOT here: it is `feedback/prompt.ts`, which the loader can
 * reach and this file cannot be. `systemContext()` lives in `e.js` and builds it on every turn, so the
 * one sentence that names a descriptor has to be in the core while the builders above stay in
 * `m/feedback.js`. That file's header argues it, and the bundle-budget test pins it.
 */
