/**
 * The lead form, and where it comes from — `m/registry.js`, on the trigger.
 *
 * WHY IT IS A SEAM AND NOT A FUNCTION IN THE PANEL: `registry/lead-form.ts` says why the form lives
 * in the registry module. This is the three lines that fetch it, and the shape it exposes.
 *
 * THE MODULE IS USUALLY ALREADY HERE. Triggers (a) and (b) both follow a message the visitor sent,
 * which went through the client in that very module, so the form draws with no request at all.
 * Trigger (c) — the agent could not answer — can be the first thing that needs it, and then this is
 * one fetch on a panel a person is looking at.
 *
 * A MODULE THAT DOES NOT LOAD SHOWS NOTHING, deliberately. Nobody pressed anything: the panel OFFERED,
 * and an offer that cannot be drawn is an offer that was not made. The panel un-marks `asked` so a
 * later trigger in the same visit can try again, and no sentence is printed about a form the visitor
 * never knew was coming.
 */

import { REGISTRY_MODULE, loadModule } from "../modules.js";
import type { LeadFormOptions } from "../registry/lead-form.js";

/** The half of `m/registry.js` this seam uses. The client half is `registry/gate.ts`'s. */
export interface LeadFormModule {
  renderLeadForm(host: HTMLElement, opts: LeadFormOptions): void;
}

export function loadLeadForm(productHost: string): Promise<LeadFormModule | null> {
  return loadModule<LeadFormModule>(productHost, REGISTRY_MODULE);
}
