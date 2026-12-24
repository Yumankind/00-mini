/**
 * `dist/embed/m/report.js` — problem reports in the chat.
 *
 * Fetched in idle time on a site whose app this browser already knows (`loader.ts`), because the page
 * API it puts on `window.InfiniteAgent.feedback` is how the feedback library finds this embed's device,
 * and the library cannot be asked to wait for a click. It is small on purpose: the page API, the
 * capabilities, the prompt line and the tool's schema. The card (`report/card.ts`), the filing and its
 * door (`report/own.ts`, `report/door.ts`, `report/anchor.ts`) and the pointer's overlay
 * (`feedback/pick.ts`) are chunks fetched on first use.
 *
 * WHAT IS *NOT* IN HERE: the device key, and the refusal that guards it. `sign` reaches `m/registry.js`
 * through the gate, and the key signs there, beside `report/sign.ts`.
 */

export { mount } from "../report/mount.js";
export type { ReportModule } from "../report/mount.js";
export type { FeedbackCapabilities } from "../report/caps.js";
export type { FeedbackOpenOptions, FeedbackOpenResult, FeedbackOpener, FeedbackPageApi, InfiniteReadyDetail } from "../report/api.js";
