/**
 * THE OLD DOOR, KEPT OPEN — this module is now a re-export of `lib/tones.ts` (2026-09-12).
 *
 * Nothing moved for the sake of moving. The name `createArrivalSound` is still what a caller that
 * only wants the arrival tick asks for, the constants a test pinned are still exported, and the
 * arrival motif is note-for-note what it was (E5 → A5, 90 ms each, gain 0.045). A file that imported
 * this one keeps working; a file that wants any of the other seven imports `lib/tones.js`.
 */
export {
  createTonePlayer as createArrivalSound,
  SOUND_GAP_MS,
  soundAllowed,
  TONES,
  type ToneContext,
  type ToneGain,
  type ToneNode,
  type ToneOscillator,
  type TonePlayer as ArrivalSound,
} from "./tones.js";

import { TONES } from "./tones.js";

/** Two sine notes: E5 then A5 — up, not down, because down is the sound of something failing. */
export const TONE_HZ: readonly number[] = TONES.arrival.notes.map(([hz]) => hz);
/** Each note, and so the whole tone at 2 × 90 ms. Short enough to be a tick. */
export const NOTE_MS = TONES.arrival.notes[0][1];
/** Quiet. A notification tone at full gain is a tone that gets switched off within the hour. */
export const TONE_GAIN = TONES.arrival.gain;
