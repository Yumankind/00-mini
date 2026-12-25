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

/**
 * AND THE CONTACT FORM. It is only ever drawn in
 * an open panel, where this module already is, and a site that is only monitored fetches the registry client
 * without it. `panel/lead-seam.ts` is the door.
 */
export { renderLeadForm } from "../registry/lead-form.js";
export type { LeadFormOptions } from "../registry/lead-form.js";
