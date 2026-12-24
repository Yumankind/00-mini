/**
 * A VISITOR'S VOICE NOTE — THE DECISIONS.
 *
 * The small half that `m/visitor.js` carries: whether this browser can record at all (so the microphone
 * is drawn or not), the sentences said when it cannot, the words the MODEL is told beside a transcript,
 * and the clock. The recorder, the bar and the player are the lazy `m/voice.js` (`voice.ts`), fetched on
 * the first press of the microphone or when the history holds a voice note; `e.js` carries none of it.
 *
 * The note itself goes up through the visitor door's upload (behind the owner's `attachments` switch, the
 * same as pictures), which transcribes it with the workspace's own step before answering: the words become
 * the visitor's line, the recording rides beside it, and the team plays it in their inbox.
 */

import { t } from "../../../src/i18n/i18n.js";

/** The lazy recorder, bar and player (`entries/voice.ts`), fetched from the product host by the visitor module. */
export const VOICE_MODULE = "/m/voice.js";

/** The formats tried, best first: Opus in WebM (Chrome, Edge, Firefox) or Ogg (Firefox), AAC in MP4 (Safari). */
export const VOICE_TYPES = ["audio/webm;codecs=opus", "audio/webm", "audio/ogg;codecs=opus", "audio/mp4"] as const;

/** Two minutes, the worker's cap. */
export const VOICE_MAX_MS = 120_000;

export interface RecorderClass {
  isTypeSupported?: (type: string) => boolean;
}

export function pickVoiceType(Recorder: RecorderClass | undefined): string {
  if (!Recorder || typeof Recorder.isTypeSupported !== "function") return "";
  for (const type of VOICE_TYPES) {
    try {
      if (Recorder.isTypeSupported(type)) return type;
    } catch {
      /* not this one */
    }
  }
  return "";
}

/** A secure page, getUserMedia, and a MediaRecorder with a format this list knows. */
export function voiceSupported(win: { isSecureContext?: boolean; navigator?: { mediaDevices?: { getUserMedia?: unknown } }; MediaRecorder?: RecorderClass }): boolean {
  return win.isSecureContext !== false && typeof win.navigator?.mediaDevices?.getUserMedia === "function" && !!pickVoiceType(win.MediaRecorder);
}

/** `m:ss`, never negative, at most the cap. */
export function voiceClock(ms: number): string {
  const s = Math.max(0, Math.min(Math.round((ms || 0) / 1000), VOICE_MAX_MS / 1000));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
}

/** The line said when recording cannot start, and whether the microphone should go (it should when it never can). */
export function voiceRefusal(err: unknown): { text: string; hide: boolean } {
  const name = (err as { name?: string } | null)?.name ?? "";
  if (name === "NotAllowedError" || name === "SecurityError") return { text: t("Microphone access was blocked, so voice notes are off. You can still type."), hide: true };
  if (name === "NotFoundError" || name === "OverconstrainedError") return { text: t("No microphone was found, so voice notes are off. You can still type."), hide: true };
  if (name === "unsupported") return { text: t("Voice notes don’t work in this browser. You can still type."), hide: true };
  if (name === "NotReadableError") return { text: t("The microphone is busy in another app. Close it there and try again."), hide: false };
  return { text: t("Recording didn’t start. Try again, or type your message."), hide: false };
}

/**
 * What the MODEL is told beside a voice note, in the auto-reply's own words (the worker's
 * `voice-notes.ts`): the line IS the transcription, or it could not be heard and the visitor should be
 * asked, in their language, to type instead.
 */
export function voiceNoteForModel(transcript: string | null): string {
  if (transcript) return "(This message was a voice note; the words above are its transcription.)";
  return (
    "[System: The customer sent a voice message but we were unable to listen to it due to a temporary technical issue. " +
    "Apologize to the customer in their language (detect from conversation history) and let them know you cannot process voice messages right now. " +
    "Ask them to please send a text message instead.]"
  );
}

/** The file name the upload is given; its extension says the format. */
export function voiceFilename(mime: string): string {
  const m = mime.toLowerCase();
  if (m.includes("mp4") || m.includes("aac")) return "voice-note.m4a";
  if (m.includes("ogg")) return "voice-note.ogg";
  return "voice-note.webm";
}
