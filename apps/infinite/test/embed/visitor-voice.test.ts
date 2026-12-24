/**
 * A VISITOR'S VOICE NOTE ON THE EMBED.
 *
 *   · The decisions (`voice-model.ts`, in `m/visitor.js`): the format a browser records in, whether it can
 *     at all, the clock, the refusal lines (and which take the microphone away), what the model is told.
 *   · The recorder (`voice.ts`, the lazy `m/voice.js`), driven with a fake `getUserMedia` and
 *     `MediaRecorder`: the microphone is asked for on the press and never before, stop hands over the
 *     note with its length, cancel hands over nothing, two minutes stops by itself.
 *   · The line and the player, against a small fake document (the suite runs in node): the note rides as
 *     the line's attachment with its player, its transcript is the line's words, the panel asks it as if it
 *     had been typed, and while an answer is arriving it waits for Send; the controller uploads with the
 *     length and the history gets its players.
 *   · Source pins for what only a browser runs: the microphone behind the owner's switch, the lazy module,
 *     the history pairing, and the handful of bytes `e.js` carries (`pic.node`).
 */
import { readFileSync } from "node:fs";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  pickVoiceType,
  voiceClock,
  voiceFilename,
  voiceNoteForModel,
  voiceRefusal,
  voiceSupported,
  VOICE_MAX_MS,
  VOICE_MODULE,
  VOICE_TYPES,
} from "../../embed/src/visitor/voice-model.js";
import { lineAttachments } from "../../embed/src/visitor/model.js";
import { decorateHistory, recordVoice, submitLine, voiceBubble, voiceController, VOICE_BITRATE, type RecordDeps } from "../../embed/src/visitor/voice.js";

const read = (p: string) => readFileSync(new URL(`../../embed/src/${p}`, import.meta.url), "utf8");

// ── a small fake document ────────────────────────────────────────────────────────────────────────────

type Listener = (ev: { key?: string; preventDefault(): void; stopPropagation(): void }) => void;

class FakeEl {
  tagName: string;
  className = "";
  type = "";
  title = "";
  hidden = false;
  disabled = false;
  value = "";
  textContent = "";
  innerHTML = "";
  src = "";
  preload = "";
  paused = true;
  currentTime = 0;
  duration = Number.NaN;
  style: Record<string, string> = {};
  children: FakeEl[] = [];
  parent: FakeEl | null = null;
  attrs = new Map<string, string>();
  listeners = new Map<string, Listener[]>();
  focused = false;
  constructor(tag: string) {
    this.tagName = tag.toUpperCase();
  }
  setAttribute(k: string, v: string) {
    this.attrs.set(k, v);
  }
  getAttribute(k: string) {
    return this.attrs.get(k) ?? null;
  }
  append(...nodes: FakeEl[]) {
    for (const n of nodes) {
      n.parent = this;
      this.children.push(n);
    }
  }
  replaceChildren(...nodes: FakeEl[]) {
    this.children = [];
    this.append(...nodes);
  }
  get lastElementChild(): FakeEl | null {
    return this.children[this.children.length - 1] ?? null;
  }
  addEventListener(type: string, fn: Listener) {
    this.listeners.set(type, [...(this.listeners.get(type) ?? []), fn]);
  }
  fire(type: string, ev: Partial<{ key: string }> = {}) {
    for (const fn of this.listeners.get(type) ?? []) fn({ ...ev, preventDefault() {}, stopPropagation() {} });
  }
  focus() {
    this.focused = true;
  }
  play() {
    this.paused = false;
    this.fire("play");
    return Promise.resolve();
  }
  pause() {
    this.paused = true;
    this.fire("pause");
  }
  get classList() {
    return { contains: (c: string) => this.className.split(/\s+/).includes(c) };
  }
  /** `.a`, `tag.a`, `tag[type="x"].a` — what these modules ask. */
  matches(selector: string): boolean {
    const m = /^([a-z]+)?(?:\[type="([^"]+)"\])?((?:\.[\w-]+)*)$/.exec(selector);
    if (!m) return false;
    if (m[1] && this.tagName !== m[1].toUpperCase()) return false;
    if (m[2] && this.type !== m[2]) return false;
    return (m[3] ?? "").split(".").filter(Boolean).every((c) => this.classList.contains(c));
  }
  querySelector(selector: string): FakeEl | null {
    for (const c of this.children) {
      if (selector.split(",").some((s) => c.matches(s.trim()))) return c;
      const deep = c.querySelector(selector);
      if (deep) return deep;
    }
    return null;
  }
  querySelectorAll(selector: string): FakeEl[] {
    const out: FakeEl[] = [];
    for (const c of this.children) {
      if (c.matches(selector)) out.push(c);
      out.push(...c.querySelectorAll(selector));
    }
    return out;
  }
}

beforeEach(() => {
  vi.stubGlobal("document", { createElement: (tag: string) => new FakeEl(tag) });
});
afterEach(() => {
  vi.unstubAllGlobals();
});

// ── the decisions ────────────────────────────────────────────────────────────────────────────────────

describe("voice-model", () => {
  it("picks Opus in WebM first, then Ogg, then Safari's MP4, and nothing without a recorder", () => {
    const only = (list: string[]) => ({ isTypeSupported: (t: string) => list.includes(t) });
    expect(pickVoiceType(only([...VOICE_TYPES]))).toBe("audio/webm;codecs=opus");
    expect(pickVoiceType(only(["audio/ogg;codecs=opus", "audio/mp4"]))).toBe("audio/ogg;codecs=opus");
    expect(pickVoiceType(only(["audio/mp4"]))).toBe("audio/mp4");
    expect(pickVoiceType(only([]))).toBe("");
    expect(pickVoiceType(undefined)).toBe("");
    expect(pickVoiceType({ isTypeSupported: () => { throw new Error("no"); } })).toBe("");
  });

  it("is supported on a secure page with getUserMedia and a recorder with a format", () => {
    const rec = { isTypeSupported: (t: string) => t === "audio/mp4" };
    const nav = { mediaDevices: { getUserMedia: () => undefined } };
    expect(voiceSupported({ isSecureContext: true, navigator: nav, MediaRecorder: rec })).toBe(true);
    expect(voiceSupported({ isSecureContext: false, navigator: nav, MediaRecorder: rec })).toBe(false);
    expect(voiceSupported({ isSecureContext: true, navigator: {}, MediaRecorder: rec })).toBe(false);
    expect(voiceSupported({ isSecureContext: true, navigator: nav })).toBe(false);
  });

  it("the clock, the file name, and what the model is told", () => {
    expect(voiceClock(0)).toBe("0:00");
    expect(voiceClock(7400)).toBe("0:07");
    expect(voiceClock(65_000)).toBe("1:05");
    expect(voiceClock(10 * 60_000)).toBe("2:00");
    expect(VOICE_MAX_MS).toBe(120_000);
    expect(voiceFilename("audio/webm;codecs=opus")).toBe("voice-note.webm");
    expect(voiceFilename("audio/ogg;codecs=opus")).toBe("voice-note.ogg");
    expect(voiceFilename("audio/mp4")).toBe("voice-note.m4a");
    expect(voiceNoteForModel("hello")).toMatch(/voice note; the words above are its transcription/);
    // The worker's own apology instruction, word for word (`voice-notes.ts::VOICE_TRANSCRIPTION_FAILED_NOTE`).
    expect(voiceNoteForModel(null)).toMatch(/^\[System: The customer sent a voice message but we were unable to listen to it/);
    expect(VOICE_MODULE).toBe("/m/voice.js");
  });

  it("a refused or missing microphone takes the button away with one line; a busy one keeps it", () => {
    for (const name of ["NotAllowedError", "SecurityError", "NotFoundError", "unsupported"]) {
      const r = voiceRefusal({ name });
      expect(r.hide, name).toBe(true);
      expect(r.text).toMatch(/You can still type\.$/);
    }
    expect(voiceRefusal({ name: "NotReadableError" }).hide).toBe(false);
    expect(voiceRefusal(null)).toEqual({ text: "Recording didn’t start. Try again, or type your message.", hide: false });
  });
});

// ── the recorder ─────────────────────────────────────────────────────────────────────────────────────

function fakes(opts: { refuse?: string } = {}) {
  const log = { asked: 0, released: 0, options: null as unknown, constraints: null as unknown };
  let clock = 5_000;
  let tick: (() => void) | null = null;
  class FakeRecorder {
    static isTypeSupported(t: string) {
      return t === "audio/webm;codecs=opus";
    }
    state = "inactive";
    mimeType: string;
    ondataavailable: ((ev: { data: Blob }) => void) | null = null;
    onstop: (() => void) | null = null;
    constructor(_s: unknown, options: { mimeType: string }) {
      this.mimeType = options.mimeType;
      log.options = options;
    }
    start() {
      this.state = "recording";
    }
    stop() {
      this.state = "inactive";
      this.ondataavailable?.({ data: new Blob([new Uint8Array([9, 9, 9, 9])]) });
      this.onstop?.();
    }
  }
  const deps: RecordDeps = {
    MediaRecorder: FakeRecorder as unknown as RecordDeps["MediaRecorder"],
    getUserMedia: async (c) => {
      log.asked++;
      log.constraints = c;
      if (opts.refuse) throw Object.assign(new Error("no"), { name: opts.refuse });
      return { getTracks: () => [{ stop: () => void log.released++ }] } as unknown as MediaStream;
    },
    now: () => clock,
    setInterval: (fn) => {
      tick = fn;
      return 1;
    },
    clearInterval: () => {
      tick = null;
    },
  };
  return {
    deps,
    log,
    advance(ms: number) {
      clock += ms;
      tick?.();
    },
  };
}

describe("recordVoice", () => {
  it("asks for the microphone on the press, and stop hands over the note with its length", async () => {
    const f = fakes();
    const ticks: number[] = [];
    let note: { blob: Blob; type: string; durationMs: number } | null = null;
    expect(f.log.asked).toBe(0);
    const r = recordVoice(f.deps, { onTick: (ms) => ticks.push(ms), onDone: (n) => (note = n) });
    await r.ready;
    expect(f.log.asked).toBe(1);
    expect(f.log.constraints).toEqual({ audio: { echoCancellation: true, noiseSuppression: true }, video: false });
    expect(f.log.options).toEqual({ mimeType: "audio/webm;codecs=opus", audioBitsPerSecond: VOICE_BITRATE });
    expect(r.recording()).toBe(true);
    f.advance(7_400);
    expect(ticks).toEqual([0, 7_400]);
    r.stop();
    expect(note).toMatchObject({ type: "audio/webm;codecs=opus", durationMs: 7_400 });
    expect(note!.blob.size).toBe(4);
    expect(f.log.released).toBe(1);
    expect(r.recording()).toBe(false);
  });

  it("cancel hands over nothing and releases the microphone; two minutes stops by itself", async () => {
    const f = fakes();
    let sent = 0;
    const r = recordVoice(f.deps, { onDone: () => void sent++ });
    await r.ready;
    r.cancel();
    expect(sent).toBe(0);
    expect(f.log.released).toBe(1);

    const g = fakes();
    let note: { durationMs: number } | null = null;
    await recordVoice(g.deps, { onDone: (n) => (note = n) }).ready;
    g.advance(VOICE_MAX_MS + 250);
    expect(note!.durationMs).toBe(VOICE_MAX_MS);
  });

  it("a refused microphone, or no format at all, ends in onError and never asks twice", async () => {
    const f = fakes({ refuse: "NotAllowedError" });
    let err: { name?: string } | null = null;
    await recordVoice(f.deps, { onDone: () => expect.unreachable(), onError: (e) => (err = e as { name: string }) }).ready;
    expect(err!.name).toBe("NotAllowedError");

    const g = fakes();
    g.deps.MediaRecorder = { isTypeSupported: () => false } as unknown as RecordDeps["MediaRecorder"];
    err = null;
    await recordVoice(g.deps, { onDone: () => expect.unreachable(), onError: (e) => (err = e as { name: string }) }).ready;
    expect(err!.name).toBe("unsupported");
    expect(g.log.asked).toBe(0);
  });
});

// ── the line and the player ──────────────────────────────────────────────────────────────────────────

/** The panel's composer and its `ask`, as `panel.ts` behaves: a busy panel takes nothing; else the line
 *  takes the attachment (`sent`) and the field is emptied. */
function composer(answering = false) {
  const form = new FakeEl("form");
  const input = new FakeEl("input");
  input.className = "mini-input";
  form.append(input);
  const attached: Array<Record<string, unknown>> = [];
  const asked: string[] = [];
  const said: Array<string | null> = [];
  let picture: Record<string, unknown> | null = null;
  const surface = {
    composer: form,
    shadow: new FakeEl("div"),
    attach: (p: Record<string, unknown> | null) => {
      picture = p;
      if (p) attached.push(p);
    },
    ask: (text: string) => {
      if (answering) return;
      asked.push(text);
      (picture as { sent?: () => void } | null)?.sent?.();
      picture = null;
      input.value = "";
    },
  } as unknown as Parameters<typeof submitLine>[0];
  return { form, input, attached, asked, said, surface, say: (t: string | null) => void said.push(t) };
}

describe("submitLine", () => {
  it("asks the transcript as the line, the recording as its player, and puts back what was typed", () => {
    const c = composer();
    c.input.value = "half a sentence";

    submitLine(c.surface, { url: "https://brain.test/r2/a/1-voice-note.webm", durationMs: 7400, transcript: "Do you deliver?" }, c.say);

    expect(c.asked).toEqual(["Do you deliver?"]);
    expect(c.attached).toHaveLength(1);
    expect(c.attached[0]).toMatchObject({ url: "https://brain.test/r2/a/1-voice-note.webm" });
    expect(String(c.attached[0]!.note)).toMatch(/transcription/);
    const node = c.attached[0]!.node as FakeEl;
    expect(node.className).toBe("mv-vn");
    expect(node.querySelector(".mv-vn-time")!.textContent).toBe("0:07");
    expect(node.querySelector(".mv-vn-play")!.getAttribute("aria-label")).toBe("Play the voice note, 0:07");
    expect(c.input.value).toBe("half a sentence");
    expect(c.said).toEqual([]);
  });

  it("while an answer is arriving the panel takes nothing: the note waits, attached, for Send", () => {
    const c = composer(true);
    submitLine(c.surface, { url: "https://brain.test/r2/a/1-voice-note.webm", durationMs: 3000, transcript: "Hi" }, c.say);
    expect(c.asked).toEqual([]);
    expect(c.attached).toHaveLength(1);
    expect(c.input.value).toBe("Hi");
    expect(c.said).toEqual(["Your voice note is ready. Press send."]);
  });

  it("a note that could not be heard is sent with no words and the apology instruction for the model", () => {
    const c = composer();
    submitLine(c.surface, { url: "https://brain.test/r2/a/1-voice-note.webm", durationMs: 3000, transcript: null }, c.say);
    expect(c.asked).toEqual([""]);
    expect(String(c.attached[0]!.note)).toMatch(/^\[System: The customer sent a voice message/);
  });
});

describe("voiceBubble and the history", () => {
  it("plays and pauses with a labelled button, and never points at a non-https address", () => {
    const b = voiceBubble("https://brain.test/r2/a/1-voice-note.webm", 65_000) as unknown as FakeEl;
    const play = b.querySelector(".mv-vn-play")!;
    const audio = b.children.find((c) => c.tagName === "AUDIO")!;
    expect(audio.preload).toBe("none");
    expect(audio.src).toBe("https://brain.test/r2/a/1-voice-note.webm");
    play.fire("click");
    expect(audio.paused).toBe(false);
    expect(play.getAttribute("aria-label")).toBe("Pause the voice note");
    play.fire("click");
    expect(play.getAttribute("aria-label")).toBe("Play the voice note, 1:05");
    const bad = voiceBubble("javascript:alert(1)", null) as unknown as FakeEl;
    expect(bad.children.find((c) => c.tagName === "AUDIO")!.src).toBe("");
    expect(bad.querySelector(".mv-vn-play")!.getAttribute("aria-label")).toBe("Play the voice note");
  });

  it("the history keeps a voice note's length (and only a voice note's)", () => {
    const url = "https://brain.test/r2/a/1-voice-note.webm";
    expect(lineAttachments([{ url, type: "audio", durationMs: 4000 }, { url, type: "image", durationMs: 5 }, { url, type: "audio", durationMs: "x" }])).toEqual([
      { url, type: "audio", durationMs: 4000 },
      { url, type: "image" },
      { url, type: "audio" },
    ]);
  });

  it("gives each history row with a voice note its player, once", () => {
    const row = new FakeEl("div");
    const other = new FakeEl("div");
    const rows = [
      { node: row as unknown as Element, attachments: [{ url: "https://brain.test/r2/a/1-voice-note.webm", type: "audio", durationMs: 4000 }] },
      { node: other as unknown as Element, attachments: [{ url: "https://brain.test/r2/a/1-cake.png", type: "image" }] },
    ];
    decorateHistory(rows);
    decorateHistory(rows);
    expect(row.querySelectorAll(".mv-vn")).toHaveLength(1);
    expect(other.querySelectorAll(".mv-vn")).toHaveLength(0);
  });
});

describe("voiceController", () => {
  it("records on the press, uploads the note with its length, and sends the transcript as the line", async () => {
    const c = composer();
    const mic = new FakeEl("button");
    mic.className = "mini-attach";
    mic.title = "Record a voice note";
    mic.innerHTML = "<svg mic/>";
    const slot = new FakeEl("span");
    const f = fakes();
    const uploads: Array<Record<string, unknown>> = [];
    let off = 0;
    const ctl = voiceController({
      surface: c.surface,
      mic: mic as unknown as HTMLButtonElement,
      slot: slot as unknown as HTMLElement,
      upload: async (file) => {
        uploads.push(file);
        return { status: 201, body: { file: { url: "https://brain.test/r2/a/1-voice-note.webm", durationMs: 7400 }, transcript: "Do you deliver?" } } as never;
      },
      say: c.say,
      paint: () => {},
      off: () => void off++,
      deps: f.deps,
    });
    expect(slot.hidden).toBe(true);

    ctl.toggle();
    await Promise.resolve();
    await Promise.resolve();
    await Promise.resolve();
    expect(ctl.recording()).toBe(true);
    expect(mic.className).toBe("mini-stop");
    expect(mic.getAttribute("aria-pressed")).toBe("true");
    expect(mic.getAttribute("aria-label")).toBe("Stop and send the voice note");
    expect(slot.hidden).toBe(false);
    f.advance(7_400);

    ctl.toggle();
    await vi.waitFor(() => expect(c.asked).toEqual(["Do you deliver?"]));
    expect(uploads[0]).toMatchObject({ name: "voice-note.webm", type: "audio/webm;codecs=opus", durationMs: 7400 });
    expect(typeof uploads[0]!.data).toBe("string");
    expect(mic.className).toBe("mini-attach");
    expect(mic.innerHTML).toBe("<svg mic/>");
    expect(slot.hidden).toBe(true);
    expect(off).toBe(0);
  });

  it("Escape cancels: nothing is uploaded; a refused microphone takes the button away", async () => {
    const c = composer();
    const mic = new FakeEl("button");
    const slot = new FakeEl("span");
    const f = fakes();
    let uploads = 0;
    const host = {
      surface: c.surface,
      mic: mic as unknown as HTMLButtonElement,
      slot: slot as unknown as HTMLElement,
      upload: async () => {
        uploads++;
        return { status: 201, body: {} } as never;
      },
      say: c.say,
      paint: () => {},
      off: () => {},
      deps: f.deps,
    };
    const ctl = voiceController(host);
    ctl.toggle();
    await vi.waitFor(() => expect(ctl.recording()).toBe(true));
    (c.surface.shadow as unknown as FakeEl).fire("keydown", { key: "Escape" });
    expect(ctl.recording()).toBe(false);
    expect(uploads).toBe(0);
    expect(mic.focused).toBe(true);

    let off = 0;
    const refused = voiceController({ ...host, deps: fakes({ refuse: "NotAllowedError" }).deps, off: () => void off++ });
    refused.toggle();
    await vi.waitFor(() => expect(off).toBe(1));
    expect(c.said.at(-1)).toBe("Microphone access was blocked, so voice notes are off. You can still type.");
  });
});

// ── what only a browser runs ─────────────────────────────────────────────────────────────────────────

describe("the wiring", () => {
  const ui = read("visitor/ui.ts");
  const panel = read("panel/panel.ts");

  it("draws the microphone behind the owner's switch, a browser that records, and no refusal this visit", () => {
    expect(ui).toMatch(/if \(!voiceCtl\?\.recording\(\)\) mic\.hidden = !uploadsAllowed\(\) \|\| voiceOff \|\| !canRecord;/);
    // The row shows while anything in it does (2026-10-15: the report entry from `m/report.js` lives there too).
    expect(ui).toMatch(/surface\.tools\.hidden = !\[\.\.\.surface\.tools\.children\]\.some\(\(c\) => !\(c as HTMLElement\)\.hidden\);/);
    expect(ui).toMatch(/mic\.setAttribute\("aria-pressed", "false"\);/);
    // The unsupported line: once per browser and site, and once per page even with storage blocked.
    expect(ui).toMatch(/if \(voiceUnsupportedSaid \|\| storageGet\(key\)\) return;/);
  });

  it("fetches `m/voice.js` on the first press or for a history that holds a note, never before", () => {
    expect(ui).toMatch(/loadModule<VoiceModule>\(o\.productHost, VOICE_MODULE\)/);
    expect(ui).toMatch(/if \(!lines\.length \|\| !lines\.some\(\(l\) => l\.attachments\?\.some\(\(a\) => a\.type === "audio"\)\)\) return;/);
    expect(ui).toMatch(/const drawn = \[\.\.\.surface\.shadow\.querySelectorAll\("\[data-history\]"\)\]\.slice\(-lines\.length\);/);
    expect(read("entries/voice.ts")).toMatch(/export \{ decorateHistory, injectVoiceCss, voiceBubble, voiceController \} from "\.\.\/visitor\/voice\.js";/);
    const modules = readFileSync(new URL("../../embed/vite.modules.config.ts", import.meta.url), "utf8");
    expect(modules).toMatch(/voice: "embed\/src\/entries\/voice\.ts",/);
  });

  it("`e.js` carries one conditional: a line's attachment may bring its own node", () => {
    expect(panel).toMatch(/pic\.node \? mine\.append\(pic\.node\) : pics\(mine, \[\{ url: pic\.url, type: "image" \}\]\);/);
    expect(panel).toMatch(/node\?: HTMLElement;/);
  });

  it("the icons are Tabler's, verbatim", () => {
    const voice = read("visitor/voice.ts");
    expect(ui).toContain('<path d="M9 5a3 3 0 0 1 3 -3a3 3 0 0 1 3 3v5a3 3 0 0 1 -3 3a3 3 0 0 1 -3 -3l0 -5" /><path d="M5 10a7 7 0 0 0 14 0" />');
    expect(voice).toContain('"M5 7a2 2 0 0 1 2 -2h10a2 2 0 0 1 2 2v10a2 2 0 0 1 -2 2h-10a2 2 0 0 1 -2 -2l0 -10"');
    expect(voice).toContain('"M4 7l16 0", "M10 11l0 6", "M14 11l0 6"');
    expect(voice).toContain('"M7 4v16l13 -8l-13 -8"');
    // Both themes: the panel's tokens only, and no one-sided coloured border.
    expect(voice.match(/VOICE_CSS = `([\s\S]*?)`;/)![1]).not.toMatch(/#[0-9a-f]{3,6}\b/i);
    expect(voice).not.toMatch(/border-(left|right|top|bottom|inline-start|inline-end)(-color)?\s*:/);
  });
});
