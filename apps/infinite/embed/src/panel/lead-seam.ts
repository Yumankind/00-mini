/**
 * The lead form, and where it comes from — `m/chat.js`, on the trigger.
 *
 * WHY IT IS A SEAM AND NOT A FUNCTION IN THE PANEL: `registry/lead-form.ts` says why the form is
 * not in `e.js`. This is the three lines that fetch it, and the shape it exposes.
 *
 * THE MODULE IS USUALLY ALREADY HERE: it is fetched on the panel's first open, and the form is only ever
 * drawn in an open panel.
 *
 * A MODULE THAT DOES NOT LOAD SHOWS NOTHING, deliberately. Nobody pressed anything: the panel OFFERED,
 * and an offer that cannot be drawn is an offer that was not made. The panel un-marks `asked` so a
 * later trigger in the same visit can try again, and no sentence is printed about a form the visitor
 * never knew was coming.
 */

import { CHAT_MODULE, loadModule } from "../modules.js";
import type { LeadFormOptions } from "../registry/lead-form.js";

/** The half of `m/chat.js` this seam uses. The rest is `chat-seam.ts`'s. */
export interface LeadFormModule {
  renderLeadForm(host: HTMLElement, opts: LeadFormOptions): void;
}

export function loadLeadForm(productHost: string): Promise<LeadFormModule | null> {
  return loadModule<LeadFormModule>(productHost, CHAT_MODULE);
}
