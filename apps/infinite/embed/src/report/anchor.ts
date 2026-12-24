/**
 * WHAT THE VISITOR POINTED AT, AS THE FEEDBACK CONTRACT'S `dom` ANCHOR.
 *
 * THE SELECTOR IS THE ONE FIELD THAT NEEDS THOUGHT. The embed prefers a deliberate handle,
 * `button[data-testid="buy"]`, which carries quotes. A value that is a plain CSS name goes in bare
 * (`button[data-testid=buy]`, the same selector); any other attribute part is dropped back to its tag,
 * which still names the right KIND of element, and the anchor's `label` and `rect` say which one. A
 * chain longer than six steps keeps its LAST six, because the end of the chain is the element itself.
 * Pure: no document, no window.
 */

import type { ElementDescriptor } from "../feedback/element.js";

export interface DomAnchor {
  kind: "dom";
  selector: string;
  tag: string;
  role?: string;
  label?: string;
  rect: { x: number; y: number; w: number; h: number };
  viewport: { w: number; h: number };
}

export const ANCHOR_SELECTOR_MAX = 300;
export const ANCHOR_SELECTOR_STEPS = 6;
export const ANCHOR_TAG_MAX = 32;
export const ANCHOR_ROLE_MAX = 32;
export const ANCHOR_LABEL_MAX = 120;

const BARE = /^-?[A-Za-z_][\w-]*$/;
const QUOTES = /["'`]/;

/** One `>` step with its quoted attribute parts made bare, or dropped where they cannot be. */
function unquoteStep(step: string): string {
  if (!QUOTES.test(step)) return step;
  const bare = step.replace(/\[([\w-]+)=(["'])((?:\\.|(?!\2).)*)\2\]/g, (_all, name: string, _q: string, value: string) =>
    BARE.test(value) ? `[${name}=${value}]` : "",
  );
  if (!QUOTES.test(bare) && bare.trim()) return bare;
  // Whatever is left is the tag the step started with, or nothing at all.
  const tag = /^[A-Za-z][\w-]*/.exec(step.trim());
  return tag ? tag[0] : "";
}

/** The descriptor's selector, inside the contract's limits; the tag when nothing of it survives. */
export function anchorSelector(selector: string, tag: string): string {
  let steps = selector
    .split(">")
    .map((s) => unquoteStep(s.trim()))
    .filter(Boolean);
  if (steps.length > ANCHOR_SELECTOR_STEPS) steps = steps.slice(-ANCHOR_SELECTOR_STEPS);
  while (steps.length > 1 && steps.join(" > ").length > ANCHOR_SELECTOR_MAX) steps = steps.slice(1);
  const out = steps.join(" > ");
  if (out && out.length <= ANCHOR_SELECTOR_MAX && !QUOTES.test(out)) return out;
  return tag;
}

const clamp01 = (n: number): number => (Number.isFinite(n) ? Math.min(1, Math.max(0, n)) : 0);
/** Four decimals: a record, not a measurement, and short on the wire. */
const frac = (n: number): number => Math.round(clamp01(n) * 10000) / 10000;

/**
 * The anchor, or null when the descriptor cannot make one the worker would accept: no tag, or a
 * viewport outside 1..20000 a side. A report without an element is still a report.
 */
export function toDomAnchor(d: ElementDescriptor | null | undefined): DomAnchor | null {
  if (!d) return null;
  const tag = (d.tag || "").trim().toLowerCase().slice(0, ANCHOR_TAG_MAX);
  const vw = d.viewport?.w ?? 0;
  const vh = d.viewport?.h ?? 0;
  if (!tag || !/^[a-z][\w-]*$/.test(tag) || !(vw >= 1 && vw <= 20000) || !(vh >= 1 && vh <= 20000)) return null;
  // The visible part of the box: a button half off the screen is still the button, and the contract
  // wants a rectangle inside the viewport.
  const x0 = clamp01(d.rect.x / vw);
  const y0 = clamp01(d.rect.y / vh);
  const x1 = clamp01((d.rect.x + d.rect.w) / vw);
  const y1 = clamp01((d.rect.y + d.rect.h) / vh);
  const anchor: DomAnchor = {
    kind: "dom",
    selector: anchorSelector(d.selector || "", tag),
    tag,
    rect: { x: frac(x0), y: frac(y0), w: frac(x1 - x0), h: frac(y1 - y0) },
    viewport: { w: Math.round(vw), h: Math.round(vh) },
  };
  const role = (d.role || "").trim().slice(0, ANCHOR_ROLE_MAX);
  if (role) anchor.role = role;
  const label = (d.text || "").replace(/\s+/g, " ").trim().slice(0, ANCHOR_LABEL_MAX);
  if (label) anchor.label = label;
  return anchor;
}
