/**
 * MAY ANY OF THIS LEAVE THE DEVICE — three answers, in the order they outrank each other.
 *
 * The journey buffer runs at level 0 and sends nothing (`journey/journey.ts`). This file is the gate in
 * front of the one thing that does: `capabilities.telemetry`, the batcher in `m/telemetry.js`.
 *
 * ── THE BROWSER'S SIGNAL OUTRANKS EVERYTHING, INCLUDING A YES ─────────────────────────────────────
 *
 * ── THE OWNER'S BANNER CAN ONLY EVER SAY NO FASTER ────────────────────────────────────────────────
 *
 * `window.__00mini.consent(false)` stops sending and DROPS THE QUEUE — whatever was buffered and not
 * yet sent is gone, because a batch collected before the person declined is exactly the batch they were
 * declining. `consent(true)` says "my banner asked and they agreed", which lifts nothing that was not
 * already allowed: it is the answer for an owner whose own compliance flow wants an explicit yes before
 * anything moves, and it cannot beat the browser signal above.
 *
 * The hook is on `window` and not on `InfiniteAgent` because it is called by the SITE's cookie banner,
 * which is a script the owner pasted from somebody else and which has to find it by a name they were
 * given. It is documented in the wizard's row and in the handoff.
 *
 * ── AND THE FOOTER SAYS WHICH ONE IT IS ───────────────────────────────────────────────────────────
 *
 * "on your device only" is the panel's oldest sentence and it must not be said on a site that is
 * shipping the conversation to its owner. `footerNote` is the switch, it is keyed, and it says the
 * TRUE thing rather than the reassuring one — honesty over reassurance, which is the only way a footer
 * like this is worth anything at all.
 */

import { t } from "../../../src/i18n/i18n.js";

// The rule itself (`privacySignal`, `telemetryAllowed`) is `consent-rule.ts` since 2026-09-25, so the
// monitoring loader can ask it without the translation layer the footer below needs.
export { privacySignal, telemetryAllowed, type ConsentInput, type PrivacySignalSource } from "./consent-rule.js";

/**
 * The footer's second half.
 *
 * `shared` is `telemetryAllowed(...)` and NOT `capabilities.telemetry`: a site that turned telemetry on
 * and whose visitor has Do Not Track set is a site sending nothing, and telling that visitor their
 * conversation is shared would be a lie in the other direction.
 */
export function footerNote(shared: boolean): string {
  return shared
    ? t("shared with the site owner")
    : t("on your device only");
}
