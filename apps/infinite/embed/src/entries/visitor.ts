/**
 * `dist/embed/m/visitor.js` — the website chat's visitor side.
 *
 * THE NINTH LAZY MODULE. Fetched only where the card says the site is linked to a workspace whose
 * worker serves the visitor door (`visitor/seam.ts`): history, the business card and hours, the menu
 * and the basket, the forms, the pinned task strip and the human check. The device key stays in
 * `m/registry.js`; this module is handed a `sign` function inside its door, like `m/overblast.js`.
 */

export { mountVisitor, runHumanCheck } from "../visitor/ui.js";
