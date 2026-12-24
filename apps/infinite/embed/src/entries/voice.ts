/**
 * `dist/embed/m/voice.js` — a visitor's voice note: the recorder, the bar and
 * the player. Fetched by `m/visitor.js` on the first press of the microphone, or when the history holds a
 * voice note; never by `e.js`.
 */

export { decorateHistory, injectVoiceCss, voiceBubble, voiceController } from "../visitor/voice.js";
