/**
 * The pointer's module, and where it comes from — `m/feedback.js`, on the press.
 *
 * WHY A SEAM AND NOT A FUNCTION IN THE PANEL: `feedback/pick.ts` says why the overlay and the bubble
 * live in a module of their own. This is the four lines that fetch it, and the shape it exposes.
 *
 * A MODULE THAT DOES NOT LOAD SHOWS NOTHING, and says so — which is the one place this differs from
 * `panel/lead-seam.ts`. A lead form is an OFFER: an offer that cannot be drawn was not made, and saying
 * "the form did not load" about a form nobody asked for is noise. The pointer is a BUTTON A PERSON
 * PRESSED, and a button that does nothing at all is the worst answer there is, so the panel prints the
 * loader's own sentence in the transcript exactly as the gear does.
 */

import { FEEDBACK_MODULE, loadModule } from "../modules.js";
import type { PickDeps, PickHandle } from "../feedback/pick.js";

/** The half of `m/feedback.js` this seam uses. The record's own builders are the module's too. */
export interface FeedbackModule {
  startPick(deps: PickDeps): PickHandle;
  openPageBubble(deps: PickDeps): PickHandle;
}

export function loadFeedbackModule(
  productHost: string,
  onError?: (message: string) => void,
): Promise<FeedbackModule | null> {
  return loadModule<FeedbackModule>(productHost, FEEDBACK_MODULE, onError);
}
