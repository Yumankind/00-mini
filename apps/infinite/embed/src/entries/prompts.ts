/**
 * `dist/embed/m/prompts.js` — page prompts (2026-09-27): the line the chat says by itself on this page and
 * its 1-to-5 question. Fetched by `loader.ts` only when this page's address carries `?obp=` or the registry
 * stamped `pagePrompts: true` into the app's settings (`prompts/start.ts` says why, and which doors).
 */

export { start, startPagePrompts } from "../prompts/start.js";
