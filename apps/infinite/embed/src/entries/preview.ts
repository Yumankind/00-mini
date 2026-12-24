/**
 * `m/preview.js` — THE FACE PREVIEW, for pages that are not ours to draw faces in.
 *
 * The Overblast console edits a website chat's face (`appearance.avatar`) in the workspace's Settings,
 * and a face picker with no face in it is a list of words. The console must not carry a second copy of
 * the renderer (the pixel cells, the bloub engine, the eye rule), so it frames `/face-preview.html` on
 * this origin in a sandboxed iframe, and this module draws the choice with the embed's OWN renderer
 * (`panel/avatar-seam.ts::mountFace`, the same call the launcher and the panel header make). What the
 * owner sees in the console is therefore exactly what a visitor will see.
 *
 * THE WIRE, both directions, plain data:
 *   · parent → here: `{ type: "00mini:face-preview", avatar, launcher?, label?, theme? }`, by
 *     `postMessage`, or once as `?c=<base64url JSON of the same object>` for a first paint;
 *   · here → parent: `{ type: "00mini:face-preview-ready" }` on load, so the parent knows when to send,
 *     and `{ type: "00mini:face-preview-drawn", valid }` after each draw.
 *
 * Only messages from `window.parent` are read, and a choice is drawn only after `parseAvatarChoice`
 * accepts it (the validator the embed runs on every page load): anything else draws the mark and says
 * `valid: false`. Nothing here stores, fetches or submits anything; the one request it can make is
 * `m/avatar.js`, this origin's own module, for a bloub.
 */

import { defaultAvatarChoice, parseAvatarChoice, type AvatarChoice } from "../../../src/avatars/choice.js";
import { mountFace, type FaceHandle } from "../panel/avatar-seam.js";

export const PREVIEW_MESSAGE = "00mini:face-preview";
export const PREVIEW_READY = "00mini:face-preview-ready";
export const PREVIEW_DRAWN = "00mini:face-preview-drawn";

export type PreviewLauncher = "face-label" | "face" | "label";

export interface PreviewRequest {
  avatar: AvatarChoice;
  valid: boolean;
  launcher: PreviewLauncher;
  label: string;
  theme: "light" | "dark" | "auto";
}

const LAUNCHERS: readonly PreviewLauncher[] = ["face-label", "face", "label"];

/** Anything in, a request out. Never throws: a message is somebody else's data. */
export function readPreviewRequest(raw: unknown): PreviewRequest | null {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null;
  const r = raw as Record<string, unknown>;
  if (r.type !== undefined && r.type !== PREVIEW_MESSAGE) return null;
  const parsed = parseAvatarChoice(r.avatar);
  const label = typeof r.label === "string" ? r.label.trim().slice(0, 32) : "";
  return {
    avatar: parsed ?? defaultAvatarChoice(),
    valid: r.avatar === undefined || parsed !== null,
    launcher: LAUNCHERS.includes(r.launcher as PreviewLauncher) ? (r.launcher as PreviewLauncher) : "face-label",
    label: label || "Ask us",
    theme: r.theme === "light" || r.theme === "dark" ? r.theme : "auto",
  };
}

/** `?c=` — base64url of the JSON request. Null for anything that is not one. */
export function decodePreviewQuery(search: string): PreviewRequest | null {
  const c = new URLSearchParams(search).get("c");
  if (!c) return null;
  try {
    const b64 = c.replace(/-/g, "+").replace(/_/g, "/");
    const bin = atob(b64 + "=".repeat((4 - (b64.length % 4)) % 4));
    return readPreviewRequest(JSON.parse(new TextDecoder().decode(Uint8Array.from(bin, (ch) => ch.charCodeAt(0)))));
  } catch {
    return null;
  }
}

export const GRID_MESSAGE = "00mini:face-grid";
export const GRID_PICK = "00mini:face-pick";
export const GRID_SIZE = "00mini:face-grid-size";

export type GridKind = "bloub" | "pixel";

export interface GridRequest {
  kind: GridKind;
  color: string;
  selected: string;
  /** Each tile: the stored value and the name a screen reader says. Only ones the embed can draw. */
  options: { value: string; label: string; choice: AvatarChoice }[];
  theme: "light" | "dark" | "auto";
  disabled: boolean;
}

/** The face one tile draws, or null for a value the embed cannot draw (the validator decides). */
export function gridChoice(kind: GridKind, value: string, color: string): AvatarChoice | null {
  return parseAvatarChoice(kind === "bloub" ? { kind: "bloub", shape: value, color } : { kind: "pixel", face: value });
}

/** A grid message, re-typed. Never throws; at most sixteen tiles. */
export function readGridRequest(raw: unknown): GridRequest | null {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null;
  const r = raw as Record<string, unknown>;
  if (r.type !== GRID_MESSAGE || (r.kind !== "bloub" && r.kind !== "pixel") || !Array.isArray(r.options)) return null;
  const kind = r.kind;
  const color = typeof r.color === "string" ? r.color : "";
  const options: GridRequest["options"] = [];
  for (const o of r.options.slice(0, 16)) {
    const value = o && typeof o === "object" && typeof (o as { value?: unknown }).value === "string" ? (o as { value: string }).value : "";
    const label = o && typeof o === "object" && typeof (o as { label?: unknown }).label === "string" ? (o as { label: string }).label.slice(0, 40) : value;
    const choice = value ? gridChoice(kind, value, color) : null;
    if (choice) options.push({ value, label: label || value, choice });
  }
  return {
    kind,
    color,
    selected: typeof r.selected === "string" ? r.selected : "",
    options,
    theme: r.theme === "light" || r.theme === "dark" ? r.theme : "auto",
    disabled: r.disabled === true,
  };
}

/** Where an arrow key moves the selection in a row that wraps: one step, round the ends. */
export function gridStep(index: number, count: number, key: string): number {
  if (count <= 0) return -1;
  if (key === "ArrowRight" || key === "ArrowDown") return (index + 1) % count;
  if (key === "ArrowLeft" || key === "ArrowUp") return (index - 1 + count) % count;
  if (key === "Home") return 0;
  if (key === "End") return count - 1;
  return index;
}

/** The surface a bloub's eyes show, per theme: the page's own background token. */
function paperFor(root: HTMLElement): string {
  return getComputedStyle(root).getPropertyValue("--paper").trim() || "#ffffff";
}

/** Draw the page. Exported for the test; the page calls `start()`. */
export function startPreview(doc: Document = document, win: Window = window): { draw(req: PreviewRequest): void } {
  const root = doc.documentElement;
  const big = doc.getElementById("face") as HTMLElement;
  const pill = doc.getElementById("pill") as HTMLElement;
  const pillFace = doc.getElementById("pill-face") as HTMLElement;
  const pillLabel = doc.getElementById("pill-label") as HTMLElement;
  // From the URL, not `location.origin`: the frame is sandboxed to an opaque origin.
  const productHost = new URL(win.location.href).origin;
  let faces: FaceHandle[] = [];

  const draw = (req: PreviewRequest): void => {
    if (req.theme === "auto") delete root.dataset.theme;
    else root.dataset.theme = req.theme;
    for (const face of faces) face.stop();
    const paper = paperFor(root);
    faces = [
      mountFace(big, req.avatar, { size: 96, paper, productHost, animate: false }),
      mountFace(pillFace, req.avatar, { size: 22, paper, productHost, animate: false }),
    ];
    // The launcher as the widget draws it: a face, a word, or both (`appearance.launcher`). No face at
    // all (`kind: "none"`) is the word alone, whatever the mode says, which is the embed's own rule.
    const noFace = req.avatar.kind === "none";
    pill.dataset.launcher = noFace ? "label" : req.launcher;
    pillLabel.textContent = req.label;
    big.hidden = noFace;
    root.dataset.valid = req.valid ? "1" : "0";
    if (win.parent !== win) win.parent.postMessage({ type: PREVIEW_DRAWN, valid: req.valid }, "*");
  };

  win.addEventListener("message", (event: MessageEvent) => {
    if (event.source !== win.parent) return;
    const req = readPreviewRequest(event.data);
    if (req) draw(req);
  });

  draw(decodePreviewQuery(win.location.search) ?? readPreviewRequest({})!);
  if (win.parent !== win) win.parent.postMessage({ type: PREVIEW_READY }, "*");
  return { draw };
}

/** The grid page: every face of one family as a radio group of tiles. Exported for the test. */
export function startGrid(doc: Document = document, win: Window = window): { draw(req: GridRequest): void } {
  const root = doc.documentElement;
  const grid = doc.getElementById("grid") as HTMLElement;
  const productHost = new URL(win.location.href).origin;
  let faces: FaceHandle[] = [];
  let current: GridRequest | null = null;
  const tell = (message: unknown): void => {
    if (win.parent !== win) win.parent.postMessage(message, "*");
  };
  // The tiles' own height, not the page's: the page is as tall as the frame, which is what is being asked.
  const gridHeight = (): number => Math.ceil(grid.getBoundingClientRect().height) + 2;
  const pick = (value: string): void => {
    if (!current || current.disabled) return;
    // Drawn at once so the press is felt; the parent's answer (`selected`) is what stays.
    for (const tile of grid.querySelectorAll<HTMLElement>("[role=radio]")) tile.setAttribute("aria-checked", String(tile.dataset.value === value));
    tell({ type: GRID_PICK, kind: current.kind, value });
  };

  const draw = (req: GridRequest): void => {
    current = req;
    if (req.theme === "auto") delete root.dataset.theme;
    else root.dataset.theme = req.theme;
    for (const face of faces) face.stop();
    faces = [];
    grid.replaceChildren();
    grid.setAttribute("aria-disabled", String(req.disabled));
    const paper = paperFor(root);
    const focusAt = Math.max(0, req.options.findIndex((o) => o.value === req.selected));
    req.options.forEach((option, i) => {
      const tile = doc.createElement("button");
      tile.type = "button";
      tile.className = "tile";
      tile.setAttribute("role", "radio");
      tile.setAttribute("aria-checked", String(option.value === req.selected));
      tile.setAttribute("aria-label", option.label);
      tile.title = option.label;
      tile.dataset.value = option.value;
      tile.tabIndex = i === focusAt ? 0 : -1;
      const host = doc.createElement("span");
      host.className = "tile-face";
      tile.append(host);
      tile.addEventListener("click", () => pick(option.value));
      grid.append(tile);
      faces.push(mountFace(host, option.choice, { size: 44, paper, productHost, animate: false }));
    });
    tell({ type: GRID_SIZE, height: gridHeight() });
  };

  grid.addEventListener("keydown", (event: KeyboardEvent) => {
    const tiles = [...grid.querySelectorAll<HTMLButtonElement>("[role=radio]")];
    const at = tiles.indexOf(doc.activeElement as HTMLButtonElement);
    const next = gridStep(at < 0 ? 0 : at, tiles.length, event.key);
    if (next === at || next < 0) return;
    event.preventDefault();
    tiles.forEach((tile, i) => (tile.tabIndex = i === next ? 0 : -1));
    tiles[next]!.focus();
    pick(tiles[next]!.dataset.value ?? "");
  });

  win.addEventListener("message", (event: MessageEvent) => {
    if (event.source !== win.parent) return;
    const req = readGridRequest(event.data);
    if (req) draw(req);
  });
  if (typeof ResizeObserver !== "undefined") {
    new ResizeObserver(() => tell({ type: GRID_SIZE, height: gridHeight() })).observe(grid);
  }
  const first = new URLSearchParams(win.location.search).get("c");
  let initial: GridRequest | null = null;
  if (first) {
    try {
      const b64 = first.replace(/-/g, "+").replace(/_/g, "/");
      const bin = atob(b64 + "=".repeat((4 - (b64.length % 4)) % 4));
      initial = readGridRequest(JSON.parse(new TextDecoder().decode(Uint8Array.from(bin, (ch) => ch.charCodeAt(0)))));
    } catch {
      initial = null;
    }
  }
  if (initial) draw(initial);
  tell({ type: PREVIEW_READY });
  return { draw };
}

// The page loads this module for its side effect; the test imports it with no page around it.
if (typeof document !== "undefined" && document.getElementById("grid")) {
  const mode = new URLSearchParams(location.search);
  if (mode.get("mode") === "grid") {
    document.documentElement.dataset.mode = "grid";
    startGrid();
  } else {
    // `view=button`: the launcher alone, the small preview beside the console's grid.
    if (mode.get("view") === "button") document.documentElement.dataset.view = "button";
    startPreview();
  }
}
