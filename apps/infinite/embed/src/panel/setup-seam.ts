/**
 * The gear, and what is behind it — `m/setup.js`, fetched on the first press.
 *
 * THE PRESS IS A PERSON, so a request at that moment is honest in a way that a request on load never
 * is. The panel shows a line while it comes and a plain sentence if it does not — an owner opening
 * the gear on a plane is told what happened, not left with a gear that does nothing.
 */

import { SETUP_MODULE, loadModule } from "../modules.js";
import { t } from "../../../src/i18n/i18n.js";
import type { SetupHandle, SetupOptions } from "./setup.js";

/** The shape `m/setup.js` exposes. */
export interface SetupModule {
  renderSetup(container: HTMLElement, opts: SetupOptions): SetupHandle;
}

/** The one line the panel shows while the wizard is on its way. */
export const setupLoading = (): string => t("Opening setup…");
/** And the one it shows instead when it never arrives. Plain, and about what to do next. */
export const setupFailed = (): string =>
  t("Setup could not be opened — this needs a connection the first time. Try again.");

export function loadSetupModule(
  productHost: string,
  onError?: (message: string) => void,
): Promise<SetupModule | null> {
  return loadModule<SetupModule>(productHost, SETUP_MODULE, () => onError?.(setupFailed()));
}
