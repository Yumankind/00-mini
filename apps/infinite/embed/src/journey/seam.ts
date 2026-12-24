/**
 * The batcher's module, and where it comes from — `m/telemetry.js`, on the first flush (2026-09-12).
 *
 * WHY A SEAM AND NOT A FUNCTION IN THE LOADER: `journey/telemetry.ts` says why the loop lives in a
 * module of its own — `capabilities.telemetry` is off by default and the majority of sites must
 * download none of it. This is the four lines that fetch it, and the shape it exposes.
 *
 * A MODULE THAT DOES NOT LOAD SAYS NOTHING AT ALL, which is the opposite of `panel/feedback-seam.ts`
 * and for a reason that is the whole design of this feature: nobody pressed anything. The visitor did
 * not ask for telemetry and is not waiting on it; a line in the transcript about a background upload
 * that failed would be the widget talking about itself on somebody else's website. The journey buffer
 * keeps buffering, the triggers keep firing, and the batch is simply never sent.
 */

import { TELEMETRY_MODULE, loadModule } from "../modules.js";
import type { Batcher, BatcherOptions } from "./telemetry.js";

/** The half of `m/telemetry.js` this seam uses. */
export interface TelemetryModule {
  createBatcher(opts: BatcherOptions): Batcher;
}

export function loadTelemetryModule(productHost: string): Promise<TelemetryModule | null> {
  return loadModule<TelemetryModule>(productHost, TELEMETRY_MODULE);
}
