/**
 * WHY THE WHOLE RULE IS PURE AND LIVES HERE. Three facts decide what a person is shown: which class
 * of brain is about to answer, whether the workspace behind it is paying, and when they last said
 * "not now". Each of the three arrives from a different place (the composer's chosen brain, the
 * Overblast side, this browser's localStorage), and a component that read all three itself would be
 * a rule nobody could test with a fixed clock. So the facts are gathered in `state/brain-banner.ts`
 * and the decision is made here, over plain values.
 *
 * ── THE THREE TIERS ────────────────────────────────────────────────────────────────────────────
 *
 * `free` is a brain that costs the person nothing and is capped by that: the local pair and the sponsored pool. `credits` is
 * the Overblast brain, which answers on a workspace's credits. `own` is the two roads where the
 * person already pays somebody directly: their own key, and their own Mac. `own` is never asked for
 * anything, because there is nothing left to sell to somebody who brought their own engine.
 *
 * ── NO PLAN NAME, NO PRICE AND NO ALLOWANCE IS WRITTEN DOWN ────────────────────────────────────
 *
 * The house rule (`docs/…/no-hardcoded-business-models`): this file reads no plan name at all. Whether
 * the workspace is paying is the worker's verdict (`entitlementPaid`), so a ladder that grows a rung
 * needs no change here. What a plan is called and what it costs is the console's to say, on the page
 * the banner's button opens.
 *
 * The same rule covers the SPONSORED pool as of 2026-09-18, and it is worth saying separately
 * because a number is so tempting there. The banner may say what the sponsored option IS — free
 * answers paid for by sponsors, with a line under each answer naming who paid — and it may never
 * say how many. An allowance is the pool's, it differs per person and per day, and a banner that
 * promised "20 free answers" would be this app making a promise on somebody else's balance sheet.
 * The real figure is read from `GET /api/people/me` and drawn on the card that asked for it
 * (`lib/sponsored-api.ts::allowanceLine`), which is the only place in this app a number appears.
 */
import type { BrainId } from "./brains.js";

export type BrainTier = "free" | "credits" | "own" | "unknown";

/** Which banner a state earns, or null for none. */
export type BannerKind = "brain" | "workspace";

export const DISMISS_WINDOW_MS = 72 * 60 * 60 * 1000;

/** A "not now", as it is remembered: the moment it was pressed, and nothing else. */
export interface BannerDismissal {
  at: number;
}

/** What this browser has said "not now" to, per banner. */
export interface BannerDismissals {
  brain?: BannerDismissal | null;
  workspace?: BannerDismissal | null;
}

/**
 * A `Record` over `BrainId` rather than a switch with a default: a sixth peer added to
 * `lib/brains.ts` is then a compile error here, which is the only way this file cannot quietly
 * decide that some new brain is free. The `??` is for a peer read back out of an old settings
 * document that this build no longer has a row for.
 */
const TIER_OF: Record<BrainId, BrainTier> = {
  local: "free",
  sponsored: "free",
  overblast: "credits",
  byok: "own",
  remote: "own",
};

export function brainTier(peer: BrainId | null | undefined): BrainTier {
  if (!peer) return "unknown";
  return TIER_OF[peer] ?? "unknown";
}

/**
 * Is the workspace behind the credits brain paying — for what the banner offers, its AI
 * communications?
 *
 * Read off the workspace's entitlement (`GET …/compute-usage`, the read the Mini already makes for
 * the wallet), and ONLY off the worker's own verdicts, never off a plan's name:
 *
 *   1. `paid` (2026-09-24) is the channel gate's verdict, served for exactly this question: the Plan,
 *      a live trial of it, or a legacy channel package. A boolean there is the answer.
 *   2. A worker that predates `paid` still says `holdsPlan: true` for the Plan (a trial included),
 *      and that is enough to say yes. Its `false` is NOT a no: a legacy channel package holds the
 *      channels without the Plan, and only `paid` can say so.
 *   3. Everything else is `null`, "not told". The plan's NAME is deliberately not read: `cloud-pro`
 *      is hours, not channels, and a name-based rule is the one a new rung would silently break.
 *
 * Null is NOT "no": it is "unknown", and the caller decides what to do with it (`bannerToShow`
 * treats it as unpaid, because the ask is an offer rather than a refusal and the console's own page
 * is where the truth is shown either way).
 */
export function entitlementPaid(
  entitlement: { paid?: boolean | null; holdsPlan?: boolean | null } | null | undefined,
): boolean | null {
  if (!entitlement) return null;
  if (typeof entitlement.paid === "boolean") return entitlement.paid;
  if (entitlement.holdsPlan === true) return true;
  return null;
}

/**
 * Has the 72 hours run out?
 *
 * `now` is passed rather than reached for, so the whole window is testable with a fixed clock and
 * without a fake timer. Two states are due immediately: never dismissed, and a stamp from the
 * FUTURE. The second is a browser whose clock moved, and a stamp that cannot have been made yet is
 * a stamp that cannot be trusted to run out.
 */
export function bannerDue(state: BannerDismissal | null | undefined, now: number): boolean {
  const at = state?.at;
  if (typeof at !== "number" || !Number.isFinite(at)) return true;
  if (at > now) return true;
  return now - at >= DISMISS_WINDOW_MS;
}

export interface BannerInput {
  tier: BrainTier;
  /** The workspace's verdict, as `entitlementPaid` answers it. `null` is unknown and reads as unpaid. */
  paid: boolean | null;
  /**
   * Is there a plans page to send somebody to? A build with no console origin has none
   * (`registry/overblast-link.ts`), and a banner whose button cannot exist is noise.
   */
  canUpgrade: boolean;
  dismissed: BannerDismissals;
  now: number;
}

/**
 * The one decision: which banner, if any.
 *
 * A BEATS B, always. Somebody on a free brain who also has an Overblast workspace to upgrade is
 * being asked two things at once, and the brain is the one that changes what the agent can do this
 * minute. B is only ever reached from the tier where A has nothing left to say.
 *
 * A dismissal is per banner, so saying "not now" to the brain line does not also buy 72 hours of
 * quiet from the workspace line, and vice versa.
 */
export function bannerToShow(input: BannerInput): BannerKind | null {
  if (input.tier === "free") return bannerDue(input.dismissed.brain, input.now) ? "brain" : null;
  if (input.tier !== "credits") return null;
  if (input.paid === true) return null;
  if (!input.canUpgrade) return null;
  return bannerDue(input.dismissed.workspace, input.now) ? "workspace" : null;
}
