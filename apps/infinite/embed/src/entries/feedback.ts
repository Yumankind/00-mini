/**
 * `dist/embed/m/feedback.js` — the pointer, the ring and the bubble, fetched on the press and not
 * before.
 *
 * WHY IT IS NOT IN `e.js`. Every other lazy module is here because a PERSON decided something — the
 * visitor pressed "Load local AI", the owner pressed the gear, somebody wrote to the owner. This one is
 * the same rule read one step further: `capabilities.feedback` defaults OFF, so on the majority of
 * sites this file is never fetched at all, and on a site that turned it on it is fetched the first time
 * a visitor presses the pointer. What the loader carries is the button, the link beside it, and the
 * three lines of `panel/feedback-seam.ts` that reach this.
 *
 * IT TAKES ITS OWN COPY OF THE i18n TABLE, like `m/registry.js` and `m/setup.js` before it: a separate
 * bundle is a separate module graph and therefore a separate empty table in `src/i18n/i18n.ts`. The
 * panel hands over the one it is already speaking rather than making this one fetch the same file a
 * second time (`PickDeps.translations`).
 */

export { openPageBubble, startPick } from "../feedback/pick.js";
export type { PickDeps, PickHandle } from "../feedback/pick.js";

/**
 * AND THE RECORD ITSELF. `feedback/element.ts` is pure — the selector chain, the six roles, the label
 * and the 1024-character clip — and it is exported here so the module's shape is the whole feature:
 * what was pointed at, and the screen that asks about it.
 */
export { clipDescriptor, describeElement, elementLabel, pageLabel, roleWord } from "../feedback/element.js";
export type { ElementDescriptor, ElementRole } from "../feedback/element.js";
