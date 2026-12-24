/**
 * `dist/embed/m/chat.js` — the chat's extras, fetched on the panel's first open (2026-09-27).
 *
 * The page guide, the transcript cards, the human tool lines and the phone sheet's scroll lock. WHY it is
 * not in `e.js`: `e.js` was at 59,999 of its 60,000 gzipped bytes, and none of this is needed before a
 * visitor has reached for the widget. `panel/chat-seam.ts` says what the core keeps instead.
 *
 * It takes its language from the panel through getters (`ChatHost.language`, `.translations`) rather than
 * a copy, like `m/feedback.js` takes its table, because this module outlives a language landing.
 */

export { mountChat } from "../chat/mount.js";
