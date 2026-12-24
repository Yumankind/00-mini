/**
 * `dist/embed/m/setup.js` — the OWNER's setup wizard, fetched when the gear is pressed.
 *
 * The panel reaches this through `panel/setup-seam.ts`, which shows a loading line while it comes
 * and a plain sentence if it does not.
 */

export { renderSetup } from "../panel/setup.js";
export type { AdminFlow, LocalAiCard, SetupHandle, SetupOptions } from "../panel/setup.js";
