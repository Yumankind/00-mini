// THE PHONE'S SCREENS (`00screen/1`) — the wire, minus the video and the crypto.
//
// A tenant of the live channel (`live-channel-wire.ts`), beside the terminal (`00term/1`). The phone
// watches — and, when the operator allows it at the Mac, controls — the live screens an agent uses: its
// browser, the computer-use desktop, each running iOS simulator and Android emulator.
//
// THREE PATHS, one protocol:
//   VIDEO   a WebRTC video track per open screen (the engine encodes VP8 with werift + ffmpeg), peer to
//           peer when the network allows and through Cloudflare TURN otherwise. Its SIGNALLING (offer,
//           answer, ICE) rides the live channel's own `signal` message, sealed like everything else.
//   INPUT   a WebRTC data channel ("input") while the video is connected, and control JSON over the live
//           channel otherwise — the same event either way.
//   FALLBACK when WebRTC cannot connect, JPEG frames on the screen's own live-channel channel: only when
//           the picture changed, downscaled, and rate-capped, so a screen always shows something.
//
// EACH WINDOW. On a Linux desktop with a window manager (a cloud box), every app
// window is a surface of its own, `window:<xid>`, listed under the desktop when the viewer asks
// (`screen.list {windows: true}`): its title, its app (the X class), where it is, whether it is in front and
// whether any of it shows. Its picture is the desktop's capture cropped to the window, following it as it
// moves; `screen.window.front` brings it forward. A Mac exposes no desktop windows, by design.
//
// Channels on a live link are shared by the tenants: 0 control JSON (both tenants' messages, each
// ignoring the other's), 1..127 terminal shells, 128..254 screens' fallback frames, 255 signalling.

export const SCREENS_VERSION = "00screen/1";
export const SCREEN_CHANNEL_FIRST = 128;
export const SCREEN_CHANNEL_LAST = 254;
export const TERMINAL_CHANNEL_LAST = 127;

export type ScreenKind = "browser" | "desktop" | "simulator" | "android" | "window";

/** A window's place on its desktop, in the desktop's pixels (origin top-left). */
export interface ScreenGeometry {
  x: number;
  y: number;
  width: number;
  height: number;
}

/** One live surface as the phone lists it. `id` is stable while the surface lives. */
export interface ScreenSurface {
  /** `browser`, `desktop`, `sim:<udid>`, `android:<id>`, `window:<xid>`. */
  id: string;
  kind: ScreenKind;
  title: string;
  /** Who is driving it right now, as the Mac's own panel shows it. */
  control?: { by: "agent" | "operator"; name?: string };
  /** A browser's page address, and which browser it is ("Google Chrome", "Brave"…); a window's app class. */
  url?: string;
  app?: string;
  /** A window: the surface it is listed under (`desktop`), where it is, and how it stands. */
  parent?: "desktop";
  geometry?: ScreenGeometry;
  /** The window in front (the one the desktop's keyboard goes to). */
  focused?: boolean;
  /** False when nothing of it shows: minimised, off the screen, or covered by a window above it. */
  visible?: boolean;
}

/**
 * An X window id as a window surface carries it: `0x` and one to eight lower-case hex digits, no leading
 * zero (what `xprop` prints). One spelling per window, so a surface id compares as a string.
 */
export const SCREEN_WINDOW_XID_RE = /^0x[1-9a-f][0-9a-f]{0,7}$/;

export function surfaceId(kind: ScreenKind, deviceId?: string): string {
  if (kind === "simulator") return `sim:${deviceId}`;
  if (kind === "android") return `android:${deviceId}`;
  if (kind === "window") return `window:${deviceId}`;
  return kind;
}

export function parseSurfaceId(id: string): { kind: ScreenKind; deviceId?: string } | null {
  if (id === "browser" || id === "desktop") return { kind: id };
  if (id.startsWith("window:")) {
    const xid = id.slice(7);
    return SCREEN_WINDOW_XID_RE.test(xid) ? { kind: "window", deviceId: xid } : null;
  }
  const m = /^(sim|android):([A-Za-z0-9._:-]{1,128})$/.exec(id);
  if (!m) return null;
  return { kind: m[1] === "sim" ? "simulator" : "android", deviceId: m[2] };
}

/**
 * One gesture from the phone. Coordinates are NORMALISED (0..1 of the picture the phone shows), so the
 * phone never needs a surface's point or pixel geometry; the engine maps them onto each surface's own
 * input route (browser and desktop: page/screen pixels; iOS: points; Android: pixels).
 */
export type ScreenInput =
  | { type: "tap"; x: number; y: number; long?: boolean }
  | { type: "double-tap"; x: number; y: number }
  | { type: "swipe"; x: number; y: number; toX: number; toY: number; ms?: number }
  | { type: "scroll"; x: number; y: number; dx: number; dy: number }
  | { type: "text"; text: string }
  /** A named key: Enter, Backspace, Tab, Escape, ArrowUp/Down/Left/Right, Home, Back. */
  | { type: "key"; key: string }
  /** Hardware buttons a phone or emulator has and a page does not. `app-switcher` and `wake` on both;
   *  `swipe-to-home` (an iPhone without a Home button: the swipe up, which also unlocks a simulator) on
   *  iOS; `menu` (which dismisses Android's insecure lock screen) on Android. */
  | { type: "press"; button: ScreenButton }
  /** Turn the DEVICE (simulator or emulator), not the phone's view of it. */
  | { type: "orientation"; value: ScreenOrientation }
  /** A browser: go to an address (http or https only), or move through its history. */
  | { type: "navigate"; url: string }
  | { type: "history"; go: "back" | "forward" | "reload" };

export const SCREEN_BUTTONS = ["home", "back", "lock", "volume-up", "volume-down", "app-switcher", "swipe-to-home", "wake", "menu"] as const;
export type ScreenButton = (typeof SCREEN_BUTTONS)[number];
export const SCREEN_ORIENTATIONS = ["portrait", "landscape-left", "portrait-upside-down", "landscape-right"] as const;
export type ScreenOrientation = (typeof SCREEN_ORIENTATIONS)[number];

export const SCREEN_KEYS = ["Enter", "Backspace", "Tab", "Escape", "ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight", "Home", "Back"] as const;

/** Shape-check an input from the wire. Refused, never repaired: it is about to drive a real screen. */
export function validScreenInput(v: unknown): v is ScreenInput {
  if (!v || typeof v !== "object") return false;
  const e = v as Record<string, unknown>;
  const unit = (n: unknown) => typeof n === "number" && Number.isFinite(n) && n >= 0 && n <= 1;
  switch (e.type) {
    case "tap":
    case "double-tap":
      return unit(e.x) && unit(e.y);
    case "swipe":
      return unit(e.x) && unit(e.y) && unit(e.toX) && unit(e.toY) && (e.ms === undefined || (typeof e.ms === "number" && e.ms >= 0 && e.ms <= 5000));
    case "scroll":
      return unit(e.x) && unit(e.y) && typeof e.dx === "number" && typeof e.dy === "number" && Math.abs(e.dx) <= 10 && Math.abs(e.dy) <= 10;
    case "text":
      return typeof e.text === "string" && e.text.length > 0 && e.text.length <= 2000;
    case "key":
      return typeof e.key === "string" && (SCREEN_KEYS as readonly string[]).includes(e.key);
    case "press":
      return (SCREEN_BUTTONS as readonly string[]).includes(e.button as string);
    case "orientation":
      return (SCREEN_ORIENTATIONS as readonly string[]).includes(e.value as string);
    case "navigate":
      return typeof e.url === "string" && e.url.length <= 2048 && /^https?:\/\/[^\s]+$/i.test(e.url);
    case "history":
      return e.go === "back" || e.go === "forward" || e.go === "reload";
    default:
      return false;
  }
}

/**
 * The quality ladder, best first. The phone picks its starting rung from its network (Wi-Fi 1, cellular
 * 2) and steps down on loss or a starved bitrate, up after a stretch of clean seconds; the engine
 * re-encodes at the rung it is told. Width is the picture's, height follows the aspect.
 */
export const SCREEN_LADDER = [
  { maxWidth: 1280, fps: 15, kbps: 1500 },
  { maxWidth: 960, fps: 12, kbps: 800 },
  { maxWidth: 720, fps: 10, kbps: 450 },
  { maxWidth: 480, fps: 8, kbps: 220 },
] as const;
export const SCREEN_LEVELS = SCREEN_LADDER.length;

/** The fallback: JPEG frames only when the picture changed, at most this often and this wide. */
export const SCREEN_FALLBACK = { maxFps: 4, maxWidth: 720, partBytes: 48 * 1024, maxFrameBytes: 900 * 1024 } as const;

/** A fallback frame's part header: frame seq (u32) ‖ part index (u16) ‖ part count (u16). */
export const SCREEN_PART_HEADER = 8;

export function encodePartHeader(frame: number, part: number, parts: number): Uint8Array {
  const out = new Uint8Array(SCREEN_PART_HEADER);
  const v = new DataView(out.buffer);
  v.setUint32(0, frame >>> 0);
  v.setUint16(4, part);
  v.setUint16(6, parts);
  return out;
}

export function decodePartHeader(b: Uint8Array): { frame: number; part: number; parts: number } | null {
  if (b.length < SCREEN_PART_HEADER) return null;
  const v = new DataView(b.buffer, b.byteOffset, b.byteLength);
  const parts = v.getUint16(6);
  const part = v.getUint16(4);
  if (!parts || part >= parts) return null;
  return { frame: v.getUint32(0), part, parts };
}

/** Split one picture into parts that each fit a live-channel chunk. */
export function splitFrame(frame: number, bytes: Uint8Array, partBytes: number = SCREEN_FALLBACK.partBytes): Uint8Array[] {
  const parts = Math.max(1, Math.ceil(bytes.length / partBytes));
  const out: Uint8Array[] = [];
  for (let i = 0; i < parts; i++) {
    const body = bytes.subarray(i * partBytes, Math.min(bytes.length, (i + 1) * partBytes));
    const m = new Uint8Array(SCREEN_PART_HEADER + body.length);
    m.set(encodePartHeader(frame, i, parts), 0);
    m.set(body, SCREEN_PART_HEADER);
    out.push(m);
  }
  return out;
}

// ── POINTING AND COMMENTS ──────────────────────────────────────────────────
//
// A person watching a screen marks it — a click is a pin, a drag a box, an optional pen draws a stroke —
// in the same NORMALISED coordinates as a gesture (0..1 of the picture, origin top-left), gives each mark its
// own comment (the mark's `text`), and may write a sentence besides. Since 2026-11-01 the clients offer pin,
// box and pen; `arrow` and `text` stay valid for older clients and saved comments. The engine keeps
// that as a COMMENT on the surface, with the frame it was made on and the marks burned in
// (`apps/00d/src/screen-comments.ts`), and a prompt may carry the screen and the marks so the agent's next
// turn sees the annotated picture. Validation is shared with the worker's, which checks the same shapes before relaying them.

export const SCREEN_MARK_KINDS = ["pin", "box", "pen", "arrow", "text"] as const;
export type ScreenMarkKind = (typeof SCREEN_MARK_KINDS)[number];

/**
 * One mark. `box`: two opposite corners in either order; `pen`: a freehand stroke, its points in drawing
 * order; `arrow`: from (x, y) to its head at (x2, y2). `text` is the person's comment on the mark (required
 * on `text` marks): 1..500 characters, no control character.
 */
export type ScreenMark =
  | { kind: "pin" | "text"; x: number; y: number; text?: string }
  | { kind: "box" | "arrow"; x: number; y: number; x2: number; y2: number; text?: string }
  | { kind: "pen"; points: Array<[number, number]>; text?: string };

export const SCREEN_MARKS_MAX = 20;
/** A mark's comment (200 before 2026-11-01, when each mark got its own comment). */
export const SCREEN_MARK_TEXT_MAX = 500;
/** A pen stroke's points, and how many strokes one message carries among its marks. */
export const SCREEN_PEN_POINTS_MAX = 500;
export const SCREEN_PEN_MARKS_MAX = 10;
export const SCREEN_COMMENT_TEXT_MAX = 2000;
/** A `screen.comment` frame's JSON, at most: it holds over the per-mark bounds (the worker refuses past it). */
export const SCREEN_COMMENT_FRAME_MAX = 60 * 1024;

/** A saved comment as the thread lists it (`screen.comments`, `screen.comment.added`). */
export interface ScreenComment {
  id: string;
  surfaceId: string;
  /** The annotated picture's id, or null when no picture could be had. */
  frameId: string | null;
  marks: ScreenMark[];
  text: string;
  clientId: string;
  /** Who made it: the relay's actor, or the paired device's name. */
  by: string;
  at: number;
  /** The agent's live conversation when it was made (a comment belongs to a surface and a turn). */
  sessionId?: string;
  /** False when the picture is kept without the marks drawn on it (no image tool on the machine). */
  burned: boolean;
  /** On a window surface: the window's title and app when the comment was made. */
  window?: { title: string; app?: string };
}

/** The screen a prompt is about (`prompt.screen`); `frameId` a saved comment's picture. */
export interface PromptScreen {
  surfaceId: string;
  frameId?: string;
}

const CLIENT_ID_RE = /^[A-Za-z0-9_-]{1,64}$/;
const FRAME_REF_RE = /^[A-Za-z0-9_-]{1,32}:\d{1,10}$/;
export const SCREEN_FRAME_ID_RE = /^sf_[A-Za-z0-9_-]{6,40}$/;
// eslint-disable-next-line no-control-regex
const CONTROL_RE = /[\u0000-\u001f\u007f]/;
// eslint-disable-next-line no-control-regex
const CONTROL_BUT_NEWLINE_RE = /[\u0000-\u0009\u000b-\u001f\u007f]/;

const unitNumber = (n: unknown): n is number => typeof n === "number" && Number.isFinite(n) && n >= 0 && n <= 1;

/** A pen stroke's points, each pair rebuilt, or null. */
function validPenPoints(v: unknown): Array<[number, number]> | null {
  if (!Array.isArray(v) || v.length < 2 || v.length > SCREEN_PEN_POINTS_MAX) return null;
  const out: Array<[number, number]> = [];
  for (const p of v) {
    if (!Array.isArray(p) || p.length !== 2 || !unitNumber(p[0]) || !unitNumber(p[1])) return null;
    out.push([p[0], p[1]]);
  }
  return out;
}

/** One mark from the wire, rebuilt from its listed fields, or null: refused, never repaired. */
export function validScreenMark(v: unknown): ScreenMark | null {
  if (!v || typeof v !== "object" || Array.isArray(v)) return null;
  const m = v as Record<string, unknown>;
  if (typeof m.kind !== "string" || !(SCREEN_MARK_KINDS as readonly string[]).includes(m.kind)) return null;
  const kind = m.kind as ScreenMarkKind;
  let text: string | undefined;
  if (m.text !== undefined) {
    if (typeof m.text !== "string" || m.text.length < 1 || m.text.length > SCREEN_MARK_TEXT_MAX || CONTROL_RE.test(m.text)) return null;
    text = m.text;
  }
  const words = text !== undefined ? { text } : {};
  if (kind === "pen") {
    const points = validPenPoints(m.points);
    return points ? { kind, points, ...words } : null;
  }
  if (!unitNumber(m.x) || !unitNumber(m.y)) return null;
  if (kind === "box" || kind === "arrow") {
    if (!unitNumber(m.x2) || !unitNumber(m.y2)) return null;
    return { kind, x: m.x, y: m.y, x2: m.x2, y2: m.y2, ...words };
  }
  if (kind === "text" && text === undefined) return null;
  return { kind, x: m.x, y: m.y, ...words };
}

/** 0..20 marks (at most 10 pen strokes), each rebuilt, or null when any one is refused. */
export function validScreenMarks(v: unknown): ScreenMark[] | null {
  if (!Array.isArray(v) || v.length > SCREEN_MARKS_MAX) return null;
  const out: ScreenMark[] = [];
  let pens = 0;
  for (const m of v) {
    const ok = validScreenMark(m);
    if (!ok) return null;
    if (ok.kind === "pen" && ++pens > SCREEN_PEN_MARKS_MAX) return null;
    out.push(ok);
  }
  return out;
}

export interface ScreenCommentRequest {
  surfaceId: string;
  frameRef?: { sid: string; frame: number };
  marks: ScreenMark[];
  text: string;
  clientId: string;
}

/** A `screen.comment` message's fields, checked, or null (`comment-invalid`). */
export function validScreenCommentRequest(v: Record<string, unknown>): ScreenCommentRequest | null {
  if (typeof v.surfaceId !== "string" || !parseSurfaceId(v.surfaceId)) return null;
  if (typeof v.clientId !== "string" || !CLIENT_ID_RE.test(v.clientId)) return null;
  let frameRef: ScreenCommentRequest["frameRef"];
  if (v.frameRef !== undefined) {
    if (typeof v.frameRef !== "string" || !FRAME_REF_RE.test(v.frameRef)) return null;
    const i = v.frameRef.lastIndexOf(":");
    const frame = Number(v.frameRef.slice(i + 1));
    if (!Number.isInteger(frame) || frame > 0xffffffff) return null;
    frameRef = { sid: v.frameRef.slice(0, i), frame };
  }
  const marks = validScreenMarks(v.marks ?? []);
  if (!marks) return null;
  const text = v.text ?? "";
  if (typeof text !== "string" || text.length > SCREEN_COMMENT_TEXT_MAX || CONTROL_BUT_NEWLINE_RE.test(text)) return null;
  if (marks.length === 0 && text.trim() === "") return null;
  return { surfaceId: v.surfaceId, ...(frameRef ? { frameRef } : {}), marks, text, clientId: v.clientId };
}

/** A prompt's `screen` and `marks`, checked: null when absent or malformed (the engine then ignores both). */
export function validPromptScreen(screen: unknown, marks: unknown): { screen: PromptScreen; marks: ScreenMark[] } | null {
  if (!screen || typeof screen !== "object" || Array.isArray(screen)) return null;
  const s = screen as Record<string, unknown>;
  if (typeof s.surfaceId !== "string" || !parseSurfaceId(s.surfaceId)) return null;
  if (s.frameId !== undefined && (typeof s.frameId !== "string" || !SCREEN_FRAME_ID_RE.test(s.frameId))) return null;
  const list = marks === undefined ? [] : validScreenMarks(marks);
  if (!list) return null;
  return { screen: { surfaceId: s.surfaceId, ...(s.frameId !== undefined ? { frameId: s.frameId as string } : {}) }, marks: list };
}
