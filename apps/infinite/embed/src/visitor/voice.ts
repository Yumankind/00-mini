/**
 * `m/voice.js` — A VISITOR'S VOICE NOTE, RECORDED AND PLAYED.
 *
 * Fetched by `m/visitor.js` on the first press of the microphone, or when the history holds a voice note;
 * never by `e.js`. Three things:
 *
 *   · THE RECORDER (`recordVoice`): tap to start, tap to stop. The browser asks for the microphone on that
 *     first press and never before; the recording stops by itself at two minutes; `getUserMedia` and
 *     `MediaRecorder` are arguments, so the suite drives it with fakes.
 *   · THE CONTROLLER (`voiceController`): the microphone becomes the red stop button, a bar in the tools
 *     row shows the elapsed time and a Cancel; Escape cancels too. On stop the note goes up through the
 *     visitor door's upload, which answers its transcript; the transcript becomes the visitor's line (the
 *     model is told it was spoken), the recording rides beside it, and the line is asked the way a typed
 *     one is (`VisitorSurface.ask`).
 *   · THE PLAYER (`voiceBubble`): a play button, a progress bar and the length, in the visitor's line and
 *     in the history (`decorateHistory`). The length is the recorder's own, because a browser recording
 *     often carries none.
 */

import { t } from "../../../src/i18n/i18n.js";
import type { VisitorSurface } from "../panel/panel.js";
import type { DoorAnswer } from "../overblast/wire.js";
import { fileToUpload, ok, sentenceOf } from "./door.js";
import { pickVoiceType, voiceClock, voiceFilename, voiceNoteForModel, voiceRefusal, VOICE_MAX_MS, type RecorderClass } from "./voice-model.js";

// Tabler icons, fetched with `curl -L` from @tabler/icons 3.48.0 (outline): player-stop, trash,
// player-play, player-pause. The microphone itself is drawn by `m/visitor.js` (`ui.ts`).
const SVG = (paths: string[], size = 15): string =>
  `<svg width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">` +
  paths.map((d) => `<path d="${d}"/>`).join("") +
  "</svg>";
export const STOP_SVG = SVG(["M5 7a2 2 0 0 1 2 -2h10a2 2 0 0 1 2 2v10a2 2 0 0 1 -2 2h-10a2 2 0 0 1 -2 -2l0 -10"]);
export const TRASH_SVG = SVG(["M4 7l16 0", "M10 11l0 6", "M14 11l0 6", "M5 7l1 12a2 2 0 0 0 2 2h8a2 2 0 0 0 2 -2l1 -12", "M9 7v-3a1 1 0 0 1 1 -1h4a1 1 0 0 1 1 1v3"], 14);
export const PLAY_SVG = SVG(["M7 4v16l13 -8l-13 -8"], 14);
export const PAUSE_SVG = SVG(["M6 6a1 1 0 0 1 1 -1h2a1 1 0 0 1 1 1v12a1 1 0 0 1 -1 1h-2a1 1 0 0 1 -1 -1l0 -12", "M14 6a1 1 0 0 1 1 -1h2a1 1 0 0 1 1 1v12a1 1 0 0 1 -1 1h-2a1 1 0 0 1 -1 -1l0 -12"], 14);

/** The panel's own tokens, so the recorder and the player wear the composer's clothes in both themes. */
export const VOICE_CSS = `
.mv-voice { display: flex; align-items: center; gap: 8px; width: 100%; font: 500 12.5px/1.2 var(--mini-font); color: var(--mini-ink); font-variant-numeric: tabular-nums; }
.mv-voice[hidden] { display: none; }
.mv-voice-dot { width: 8px; height: 8px; border-radius: 50%; background: var(--mini-red); flex: none; animation: mv-voice-pulse 1.2s ease-in-out infinite; }
@keyframes mv-voice-pulse { 50% { opacity: .35; } }
@media (prefers-reduced-motion: reduce) { .mv-voice-dot { animation: none; } }
.mv-voice-max { color: var(--mini-dim); flex: 1; }
.mv-voice-cancel { display: inline-flex; align-items: center; gap: 5px; border: 1px solid var(--mini-line); border-radius: 999px; padding: 4px 10px; background: transparent; color: var(--mini-ink); font: 600 12px/1.2 var(--mini-font); cursor: pointer; }
.mv-voice-cancel:hover { background: var(--mini-panel); }
.mv-vn { display: flex; align-items: center; gap: 8px; margin-top: 6px; min-width: 180px; white-space: normal; }
.mv-vn-play { flex: none; width: 28px; height: 28px; border-radius: 50%; border: 0; display: inline-grid; place-items: center; background: var(--mini-ink); color: var(--mini-void); cursor: pointer; }
.mv-vn-track { flex: 1; height: 4px; border-radius: 2px; background: var(--mini-line); overflow: hidden; }
.mv-vn-fill { display: block; height: 100%; width: 0; background: var(--mini-ink); }
.mv-vn-time { flex: none; font: 500 11.5px/1 var(--mini-font); color: var(--mini-dim); font-variant-numeric: tabular-nums; }
`;

export function injectVoiceCss(shadow: ShadowRoot): void {
  if (shadow.querySelector("style[data-mini-voice]")) return;
  const style = document.createElement("style");
  style.setAttribute("data-mini-voice", "1");
  style.textContent = VOICE_CSS;
  shadow.append(style);
}

// ── the recorder ──────────────────────────────────────────────────────────────────────────────────

export interface RecorderLike {
  state: string;
  mimeType?: string;
  ondataavailable: ((ev: { data: Blob }) => void) | null;
  onstop: (() => void) | null;
  start(timeslice?: number): void;
  stop(): void;
}

export interface RecordDeps {
  getUserMedia: ((c: MediaStreamConstraints) => Promise<MediaStream>) | undefined;
  MediaRecorder: (RecorderClass & (new (stream: MediaStream, options?: { mimeType?: string; audioBitsPerSecond?: number }) => RecorderLike)) | undefined;
  now?: () => number;
  setInterval?: (fn: () => void, ms: number) => unknown;
  clearInterval?: (id: unknown) => void;
}

export interface RecordedNote {
  blob: Blob;
  type: string;
  durationMs: number;
}

export interface Recording {
  /** Settles once recording started or could not. */
  ready: Promise<void>;
  /** Stop and send. */
  stop(): void;
  /** Stop and throw away. */
  cancel(): void;
  recording(): boolean;
}

/** Speech at 32 kbit/s: two minutes is under half a megabyte. */
export const VOICE_BITRATE = 32_000;

export function recordVoice(
  deps: RecordDeps,
  cb: { onTick?: (ms: number) => void; onDone: (note: RecordedNote) => void; onError?: (err: unknown) => void },
): Recording {
  const now = deps.now ?? (() => Date.now());
  const every = deps.setInterval ?? ((fn: () => void, ms: number) => setInterval(fn, ms));
  const stopEvery = deps.clearInterval ?? ((id: unknown) => clearInterval(id as ReturnType<typeof setInterval>));
  const type = pickVoiceType(deps.MediaRecorder);
  let recorder: RecorderLike | null = null;
  let stream: MediaStream | null = null;
  let started = 0;
  let timer: unknown = null;
  let cancelled = false;
  let done = false;

  const release = (): void => {
    if (timer !== null) stopEvery(timer);
    timer = null;
    stream?.getTracks().forEach((track) => {
      try {
        track.stop();
      } catch {
        /* gone */
      }
    });
  };
  const stop = (cancel: boolean): void => {
    if (done) return;
    cancelled = cancel;
    if (recorder && recorder.state !== "inactive") recorder.stop();
    else {
      done = true;
      release();
    }
  };

  const ready = (async () => {
    try {
      if (!type || !deps.getUserMedia || !deps.MediaRecorder) throw Object.assign(new Error("unsupported"), { name: "unsupported" });
      stream = await deps.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true }, video: false });
      if (cancelled) {
        done = true;
        release();
        return;
      }
      const chunks: Blob[] = [];
      const rec = new deps.MediaRecorder(stream, { mimeType: type, audioBitsPerSecond: VOICE_BITRATE });
      recorder = rec;
      rec.ondataavailable = (ev) => {
        if (ev?.data?.size) chunks.push(ev.data);
      };
      rec.onstop = () => {
        const ms = Math.min(now() - started, VOICE_MAX_MS);
        done = true;
        release();
        if (cancelled || !chunks.length) return;
        const mime = rec.mimeType || type;
        cb.onDone({ blob: new Blob(chunks, { type: mime }), type: mime, durationMs: Math.max(ms, 1) });
      };
      started = now();
      rec.start(1000);
      timer = every(() => {
        const ms = now() - started;
        cb.onTick?.(ms);
        if (ms >= VOICE_MAX_MS) stop(false);
      }, 250);
      cb.onTick?.(0);
    } catch (err) {
      done = true;
      release();
      cb.onError?.(err);
    }
  })();

  return { ready, stop: () => stop(false), cancel: () => stop(true), recording: () => !done && recorder !== null };
}

// ── the player ────────────────────────────────────────────────────────────────────────────────────

/** A voice note in a line: play or pause, how far it is, and how long it is. */
export function voiceBubble(url: string, durationMs: number | null | undefined): HTMLElement {
  const total = durationMs && durationMs > 0 ? durationMs : 0;
  const wrap = document.createElement("div");
  wrap.className = "mv-vn";
  const play = document.createElement("button");
  play.type = "button";
  play.className = "mv-vn-play";
  const track = document.createElement("span");
  track.className = "mv-vn-track";
  const fill = document.createElement("span");
  fill.className = "mv-vn-fill";
  track.append(fill);
  const time = document.createElement("span");
  time.className = "mv-vn-time";
  const audio = document.createElement("audio");
  audio.preload = "none";
  audio.src = /^https:\/\//.test(url) ? url : "";
  const lengthWords = total ? voiceClock(total) : "";
  const paint = (playing: boolean): void => {
    play.innerHTML = playing ? PAUSE_SVG : PLAY_SVG;
    play.setAttribute("aria-label", playing ? t("Pause the voice note") : lengthWords ? t("Play the voice note, {length}", { length: lengthWords }) : t("Play the voice note"));
  };
  const progress = (): void => {
    const known = total / 1000 || (Number.isFinite(audio.duration) ? audio.duration : 0);
    const at = audio.currentTime || 0;
    fill.style.width = known ? `${Math.min(100, (at / known) * 100)}%` : "0";
    time.textContent = at > 0 ? voiceClock(at * 1000) : lengthWords || voiceClock(0);
  };
  play.addEventListener("click", () => {
    if (audio.paused) void audio.play().catch(() => paint(false));
    else audio.pause();
  });
  audio.addEventListener("play", () => paint(true));
  audio.addEventListener("pause", () => paint(false));
  audio.addEventListener("timeupdate", progress);
  audio.addEventListener("ended", () => {
    paint(false);
    audio.currentTime = 0;
    progress();
  });
  paint(false);
  progress();
  wrap.append(play, track, time, audio);
  return wrap;
}

/** The history's voice notes (`m/visitor.js` pairs each line with its row as it is drawn). */
export function decorateHistory(rows: Array<{ node: Element; attachments?: Array<{ url: string; type: string; durationMs?: number }> }>): void {
  for (const row of rows) {
    if (row.node.querySelector(".mv-vn")) continue;
    for (const a of row.attachments ?? []) {
      if (a.type === "audio" && /^https:\/\//.test(a.url)) row.node.append(voiceBubble(a.url, a.durationMs ?? null));
    }
  }
}

// ── the controller ────────────────────────────────────────────────────────────────────────────────

export interface VoiceHost {
  surface: VisitorSurface;
  /** The microphone `m/visitor.js` drew in the composer. */
  mic: HTMLButtonElement;
  /** An empty place in the tools row for the recording bar. */
  slot: HTMLElement;
  upload(file: { name: string; type: string; data: string; durationMs: number }): Promise<DoorAnswer>;
  /** The chip's one line (null clears it). */
  say(text: string | null): void;
  /** The tools row changed: paint it again. */
  paint(): void;
  /** The microphone will not work on this visit: take it away. */
  off(): void;
  /** Recorder dependencies; the browser's own when absent. */
  deps?: RecordDeps;
}

export interface VoiceController {
  toggle(): void;
  cancel(): void;
  recording(): boolean;
}

export function voiceController(host: VoiceHost): VoiceController {
  const { surface, mic, slot } = host;
  const micIcon = mic.innerHTML;
  const micTitle = mic.title;
  let rec: Recording | null = null;

  const clock = document.createElement("span");
  const cancelBtn = document.createElement("button");
  cancelBtn.type = "button";
  cancelBtn.className = "mv-voice-cancel";
  cancelBtn.innerHTML = TRASH_SVG;
  const cancelWord = document.createElement("span");
  cancelWord.textContent = t("Cancel");
  cancelBtn.append(cancelWord);
  const dot = document.createElement("span");
  dot.className = "mv-voice-dot";
  dot.setAttribute("aria-hidden", "true");
  const max = document.createElement("span");
  max.className = "mv-voice-max";
  max.textContent = `/ ${voiceClock(VOICE_MAX_MS)}`;
  slot.className = "mv-voice";
  slot.setAttribute("role", "status");
  slot.replaceChildren(dot, clock, max, cancelBtn);

  const paint = (on: boolean): void => {
    mic.innerHTML = on ? STOP_SVG : micIcon;
    mic.className = on ? "mini-stop" : "mini-attach";
    mic.title = on ? t("Stop and send the voice note") : micTitle;
    mic.setAttribute("aria-label", mic.title);
    mic.setAttribute("aria-pressed", on ? "true" : "false");
    slot.hidden = !on;
    clock.textContent = voiceClock(0);
    host.paint();
  };

  const deps = (): RecordDeps =>
    host.deps ?? {
      getUserMedia: navigator.mediaDevices?.getUserMedia ? (c) => navigator.mediaDevices.getUserMedia(c) : undefined,
      MediaRecorder: (window as unknown as { MediaRecorder?: RecordDeps["MediaRecorder"] }).MediaRecorder,
    };

  const send = async (note: RecordedNote): Promise<void> => {
    mic.disabled = true;
    host.say(t("Sending your voice note…"));
    let answer: DoorAnswer;
    try {
      const file = await fileToUpload({ name: voiceFilename(note.type), type: note.type, arrayBuffer: () => note.blob.arrayBuffer() });
      answer = await host.upload({ ...file, durationMs: Math.round(note.durationMs) });
    } catch {
      answer = { status: 0, body: {} } as DoorAnswer;
    }
    mic.disabled = false;
    if (!ok(answer)) {
      if ((answer.body as { code?: unknown }).code === "attachments_off") host.off();
      host.say(answer.status ? sentenceOf(answer) : t("The voice note didn’t send. Try again."));
      return;
    }
    const stored = answer.body.file as { url: string; durationMs?: number };
    const transcript = typeof answer.body.transcript === "string" && answer.body.transcript.trim() ? answer.body.transcript.trim() : null;
    host.say(null);
    submitLine(surface, { url: stored.url, durationMs: stored.durationMs ?? note.durationMs, transcript }, host.say);
  };

  const start = (): void => {
    host.say(null);
    const r = recordVoice(deps(), {
      onTick: (ms) => {
        clock.textContent = voiceClock(ms);
      },
      onDone: (note) => {
        rec = null;
        paint(false);
        void send(note);
      },
      onError: (err) => {
        rec = null;
        paint(false);
        const why = voiceRefusal(err);
        if (why.hide) host.off();
        host.say(why.text);
      },
    });
    rec = r;
    void r.ready.then(() => {
      if (rec === r && r.recording()) paint(true);
    });
  };

  const cancel = (): void => {
    if (!rec) return;
    const r = rec;
    rec = null;
    r.cancel();
    paint(false);
    mic.focus();
  };

  cancelBtn.addEventListener("click", cancel);
  surface.shadow.addEventListener("keydown", (e) => {
    if ((e as KeyboardEvent).key === "Escape" && rec) {
      e.preventDefault();
      e.stopPropagation();
      cancel();
    }
  });
  slot.hidden = true;

  return {
    toggle: () => {
      if (rec) rec.stop();
      else start();
    },
    cancel,
    recording: () => rec !== null,
  };
}

/**
 * THE LINE, SENT THE WAY A TYPED ONE IS: the recording rides as the line's attachment (drawn as the
 * player), its transcript is the line's words, and the panel asks it exactly as if it had been typed
 * (`VisitorSurface.ask`) — so the unsent and retry rules, the transcript poster and the brain all see an
 * ordinary line. While an answer is still arriving the panel takes nothing: the note waits, attached and
 * with its words in the field, for the visitor's own Send.
 */
export function submitLine(
  surface: VisitorSurface,
  note: { url: string; durationMs: number | null; transcript: string | null },
  say: (text: string | null) => void,
): void {
  const input = surface.composer.querySelector<HTMLInputElement | HTMLTextAreaElement>(".mini-input");
  const typed = input?.value ?? "";
  let taken = false;
  surface.attach({
    url: note.url,
    note: voiceNoteForModel(note.transcript),
    node: voiceBubble(note.url, note.durationMs),
    sent: () => {
      taken = true;
    },
  });
  surface.ask(note.transcript ?? "");
  if (taken) {
    // `ask` empties the field; what the visitor had typed before recording is theirs, and stays.
    if (input) input.value = typed;
    return;
  }
  if (input) input.value = [typed, note.transcript ?? ""].filter((s) => s.trim()).join(" ");
  say(t("Your voice note is ready. Press send."));
}
