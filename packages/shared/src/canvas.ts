/**
 * A `canvas` artifact is a folder: `canvas.json` (the layout of its frames) and one page per frame at
 * `frames/<id>/index.html`. The engine's `artifact_share … as: "canvas"`, 00 Mini's, and the Mac's share
 * sheet check the folder with this BEFORE any network call, so an agent hears the first problem as one
 * sentence instead of a 400.
 *
 * It is the engine's copy of the rules, not the rules: the canonical validator is `canvas-model.ts` in
 * the editors package (`packages/artifact-editors/src/canvas/canvas-model.ts`, byte-copied by the
 * worker), and the worker validates every upload again. The engine and the Mini cannot depend on the
 * editors package, so the same rules are restated here, compactly, with the same verdict and the same
 * `field` for every input; `apps/00d/test/canvas-check.test.ts` runs both over one table of fixtures
 * and fails the moment they disagree.
 *
 * Pure: no fs, no DOM. Callers hand in the layout text and a "does the folder hold this path" test.
 */

/** The layout file at the top of a canvas folder, and the canvas's entry. */
export const CANVAS_LAYOUT_FILE = "canvas.json";

/** The convention in one phrase, for every sentence that names it. */
export const CANVAS_CONVENTION = "canvas.json (the frames: id, name, x, y, w, h, device, background) and one page per frame at frames/<id>/index.html";

const ID_RE = /^[a-z0-9][a-z0-9-]{0,39}$/;
const DEVICE_RE = /^[a-z0-9-]{1,32}$/;
const COLOR_RE = /^(#[0-9a-fA-F]{3}|#[0-9a-fA-F]{6}|#[0-9a-fA-F]{8}|transparent)$/;
const IMAGE_RE = /\.(png|jpe?g|gif|webp|avif|svg|ico)$/i;
const LIMITS = { frames: 200, notes: 500, sizeMin: 16, sizeMax: 8192, coordMax: 1_000_000, nameChars: 80, noteChars: 2000 } as const;

/** The publish door's path rule, as canvas-model.ts's `validCanvasPath` states it. */
function validPath(p: unknown): p is string {
  if (typeof p !== "string" || !p || p.length > 255 || p.charAt(0) === "/") return false;
  const parts = p.split("/");
  if (parts.length > 10) return false;
  return parts.every((s) => !!s && s.charAt(0) !== "." && /^[A-Za-z0-9._-]+$/.test(s));
}

export type CanvasLayoutCheck =
  | { ok: true; frames: number; notes: number }
  | { ok: false; code: "bad_canvas"; field: string; message: string }
  | { ok: false; code: "canvas_path_missing"; field: string; path: string; message: string };

const bad = (field: string, message: string): CanvasLayoutCheck => ({ ok: false, code: "bad_canvas", field, message });

const int = (v: unknown): v is number => typeof v === "number" && Number.isInteger(v);
const coord = (v: unknown) => int(v) && Math.abs(v) <= LIMITS.coordMax;
const size = (v: unknown) => int(v) && v >= LIMITS.sizeMin && v <= LIMITS.sizeMax;
const obj = (v: unknown): v is Record<string, unknown> => !!v && typeof v === "object" && !Array.isArray(v);

/** The box every frame and note has: the first of x, y, w, h that is wrong, or null. */
function boxField(o: Record<string, unknown>): { key: string; message: string } | null {
  if (!coord(o.x)) return { key: "x", message: "x must be a whole number of pixels within a million of 0." };
  if (!coord(o.y)) return { key: "y", message: "y must be a whole number of pixels within a million of 0." };
  if (!size(o.w)) return { key: "w", message: "w must be a whole number of pixels from 16 to 8192." };
  if (!size(o.h)) return { key: "h", message: "h must be a whole number of pixels from 16 to 8192." };
  return null;
}

const set = (v: unknown) => v !== undefined && v !== null;

/**
 * Check a canvas folder's layout: `text` is `canvas.json` as read, `has(path)` says whether the folder
 * holds a file at that path (relative to the folder). The first problem, or the counts.
 */
export function checkCanvasLayout(text: string, has: (path: string) => boolean): CanvasLayoutCheck {
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch {
    return bad("canvas", "canvas.json is not valid JSON.");
  }
  if (!obj(raw)) return bad("canvas", "canvas.json must be a JSON object.");
  if (raw.schema !== 1) return bad("schema", 'canvas.json needs "schema": 1.');
  if (!Array.isArray(raw.frames)) return bad("frames", "canvas.json needs a frames array.");
  if (raw.frames.length > LIMITS.frames) return bad("frames", "A canvas holds at most 200 frames.");
  const notes = set(raw.notes) ? raw.notes : [];
  if (!Array.isArray(notes)) return bad("notes", "notes must be an array.");
  if (notes.length > LIMITS.notes) return bad("notes", "A canvas holds at most 500 notes.");

  const ids = new Set<string>();
  const needs: { field: string; path: string }[] = [];
  for (let i = 0; i < raw.frames.length; i++) {
    const at = `frames[${i}]`;
    const f = raw.frames[i];
    if (!obj(f)) return bad(at, "A frame must be an object.");
    if (typeof f.id !== "string" || !ID_RE.test(f.id)) return bad(`${at}.id`, "A frame id is 1 to 40 lowercase letters, digits or dashes.");
    const name = typeof f.name === "string" ? f.name.trim() : "";
    if (!name || name.length > LIMITS.nameChars) return bad(`${at}.name`, "A frame needs a name of at most 80 characters.");
    const box = boxField(f);
    if (box) return bad(`${at}.${box.key}`, box.message);
    if (set(f.device) && (typeof f.device !== "string" || !DEVICE_RE.test(f.device))) return bad(`${at}.device`, 'device is a preset id or "custom".');
    if (set(f.background) && (typeof f.background !== "string" || !COLOR_RE.test(f.background))) {
      return bad(`${at}.background`, "background is #rgb, #rrggbb, #rrggbbaa or transparent.");
    }
    const folder = `frames/${f.id}/`;
    let entry = `${folder}index.html`;
    if (set(f.entry)) {
      if (!validPath(f.entry) || !f.entry.startsWith(folder)) return bad(`${at}.entry`, `A frame's entry is a file under its own folder, ${folder}.`);
      entry = f.entry;
    }
    if (ids.has(f.id)) return bad(`${at}.id`, `Two items share the id "${f.id}".`);
    ids.add(f.id);
    needs.push({ field: `${at}.entry`, path: entry });
  }
  for (let i = 0; i < notes.length; i++) {
    const at = `notes[${i}]`;
    const n = notes[i];
    if (!obj(n)) return bad(at, "A note must be an object.");
    if (typeof n.id !== "string" || !ID_RE.test(n.id)) return bad(`${at}.id`, "A note id is 1 to 40 lowercase letters, digits or dashes.");
    if (n.kind !== "text" && n.kind !== "sticky" && n.kind !== "image") return bad(`${at}.kind`, "A note is text, sticky or image.");
    const box = boxField(n);
    if (box) return bad(`${at}.${box.key}`, box.message);
    if (set(n.text) && (typeof n.text !== "string" || n.text.length > LIMITS.noteChars)) return bad(`${at}.text`, "A note's text is at most 2000 characters.");
    if (set(n.color) && (typeof n.color !== "string" || !COLOR_RE.test(n.color))) return bad(`${at}.color`, "color is #rgb, #rrggbb, #rrggbbaa or transparent.");
    if (n.kind === "image") {
      if (!validPath(n.src) || !IMAGE_RE.test(n.src)) return bad(`${at}.src`, "An image note's src is an image file of this artifact, never a URL.");
      needs.push({ field: `${at}.src`, path: n.src });
    } else if (set(n.src)) return bad(`${at}.src`, "Only an image note has a src.");
    if (ids.has(n.id)) return bad(`${at}.id`, `Two items share the id "${n.id}".`);
    ids.add(n.id);
  }
  for (const need of needs) {
    if (!has(need.path)) {
      return { ok: false, code: "canvas_path_missing", field: need.field, path: need.path, message: `${need.path} is not in the folder.` };
    }
  }
  return { ok: true, frames: raw.frames.length, notes: notes.length };
}

/**
 * Why a workspace path cannot be shared as a design canvas, as one sentence, or null when it can.
 * `kind` is what the path is; `layout` is `canvas.json`'s text when the folder holds one (null when it
 * does not); `has` tests a path inside the folder.
 */
export function canvasShareRefusal(kind: "file" | "folder", layout: string | null, has: (path: string) => boolean): string | null {
  if (kind === "file") {
    return `A design canvas is shared from a folder, not a file: a folder with ${CANVAS_CONVENTION}.`;
  }
  if (layout === null) {
    return `That folder has no canvas.json at its top, so it is not a design canvas. A design canvas is a folder with ${CANVAS_CONVENTION}.`;
  }
  const r = checkCanvasLayout(layout, has);
  if (r.ok) return null;
  if (r.code === "canvas_path_missing") {
    return `canvas.json names ${r.path} (${r.field}), which is not in the folder. Each frame's page lives at frames/<id>/index.html; add it or fix canvas.json, then share again.`;
  }
  return `canvas.json is not a valid layout: ${r.field}: ${r.message} Fix it and share again.`;
}
