/**
 * A workspace that can send a DM, publish a post or take a phone call is a workspace whose agent can
 * do more than answer in a tab, and until today the Mini had no way of saying so. `GET
 * /v1/addons/allowance?computerId=<cid>` already answers it for the console, feature by feature, so
 * this is a READ and never a claim: the Mini shows what the worker reported and offers no way to
 * change it. Turning a channel on is the console's page, at the other end of a chip.
 *
 * ── WHY THE PARSE IS ITS OWN MODULE ────────────────────────────────────────────────────────────
 *
 * The body is a list of rows, not an object with two booleans: `{features: [{feature, active,
 * status, planExpiresAt}], …}`, and the list carries whatever features that worker build knows
 * about. A component reading it inline would be a component that has to decide what an unknown row
 * means, what a missing list means and what a 403 means — three decisions worth a test each and
 * none of them worth a fetch. So the shape lands here, the calls stay in `lib/overblast-api.ts`, and
 * the state module holds the answer beside the balance and the plan it was read with.
 *
 * ── TWO FEATURES, AND WHAT THEY ARE CALLED HERE ────────────────────────────────────────────────
 *
 * The contract's names are `social` and `phone`. Neither word says what it unlocks to somebody who has not read the
 * contract, so the chips say it in the person's words: messaging and posting, and phone calls. The
 * names on the wire are never shown.
 *
 * NOTHING HERE NAMES A PLAN OR A PRICE (`docs/…/no-hardcoded-business-models`). A chip says on or
 * off and links to the console; what a channel costs and which plan carries it is that page's to
 * say.
 */
import { t } from "../i18n/i18n.js";
import { CONSOLE_PLANS_PATH, CONSOLE_SOCIAL_PATH, consoleOrigin, consoleUrl } from "../registry/overblast-link.js";

/** The two features this side knows how to name. A worker that grows a third is simply not drawn. */
export type CommsFeature = "social" | "phone";

/** The order the chips are drawn in, and the only feature names read out of the answer. */
export const COMMS_FEATURES: readonly CommsFeature[] = ["social", "phone"];

/** What the workspace can do right now. Both false is a real answer; `null` is "nothing was read". */
export interface WorkspaceComms {
  social: boolean;
  phone: boolean;
}

/**
 * The allowance body, read into the two facts.
 *
 * DEFENSIVELY, like every other reader on this side: a body with no list, a row that is not an
 * object, a feature nobody here knows, an `active` that is a string rather than a boolean — all of
 * them read as "not active", because the only thing a client may do with an uncertain entitlement is
 * fail to advertise it. `active === true` and nothing else is active.
 */
export function readComms(body: unknown): WorkspaceComms {
  const o = (body ?? {}) as Record<string, unknown>;
  const rows = Array.isArray(o.features) ? o.features : [];
  const out: WorkspaceComms = { social: false, phone: false };
  for (const raw of rows) {
    if (!raw || typeof raw !== "object") continue;
    const row = raw as Record<string, unknown>;
    const name = typeof row.feature === "string" ? row.feature : "";
    if (name !== "social" && name !== "phone") continue;
    if (row.active === true) out[name] = true;
  }
  return out;
}

/** Is there anything to draw at all? Both off is worth a line; nothing read is not. */
export function hasAnyComms(comms: WorkspaceComms | null): boolean {
  return Boolean(comms && (comms.social || comms.phone));
}

/** One chip: which feature, whether it is on, and where pressing it goes. */
export interface CommsChip {
  id: CommsFeature;
  active: boolean;
  /** The console page for it, or null on a build with no console — the chip is then plain text. */
  href: string | null;
}

/**
 * The two chips, in `COMMS_FEATURES` order, or none at all when nothing has been read.
 *
 * AN ACTIVE CHIP GOES WHERE THE CHANNEL IS USED and an inactive one goes where it is turned on:
 * `/social` and `/features` (`registry/overblast-link.ts`). Phone has no page of its own on the
 * console yet, so both of its states point at `/features`, which is the page that says what a phone
 * number needs — a link to a page that does not exist would be worse than the honest one.
 *
 */
export function commsChips(
  comms: WorkspaceComms | null,
  computerId?: string | null,
  base: string = consoleOrigin(),
): CommsChip[] {
  if (!comms) return [];
  return COMMS_FEATURES.map((id) => ({
    id,
    active: comms[id],
    href: commsHref(id, comms[id], computerId, base),
  }));
}

function commsHref(
  id: CommsFeature,
  active: boolean,
  computerId: string | null | undefined,
  base: string,
): string | null {
  const path = active && id === "social" ? CONSOLE_SOCIAL_PATH : CONSOLE_PLANS_PATH;
  return consoleUrl(path, computerId, base);
}

/**
 * What a chip is CALLED, in the person's words rather than the wire's.
 *
 * Two literal `t()` calls and not a table, for the reason `ActivateBrainModal.vue` writes its rail
 * out one call at a time: `scripts/i18n-keys.mjs` reads literals out of the source, and a key built
 * from a feature name is a key no translator is ever given.
 */
export function commsLabel(id: CommsFeature): string {
  return id === "social" ? t("Messaging and posting") : t("Phone calls");
}
