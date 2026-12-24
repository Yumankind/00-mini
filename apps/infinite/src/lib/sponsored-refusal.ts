/**
 * WHY THE POOL SAID NO, CARRIED TO THE SCREEN, AND SAID IN ONE SENTENCE.
 *
 * ── THE SEAM, WHICH IS `lib/sponsored-balance.ts` TWICE ────────────────────────────────────────
 *
 * The refusal is an HTTP answer inside the sponsored transport, and the thing that must act on it is
 * `state/sponsored.ts`, two modules that may not import each other (the store imports
 * `state/agent.ts`, which imports the bootstrap that builds the provider). So this leaf sits between
 * them exactly as the balance seam does: the bootstrap posts, the store listens, and neither knows
 * the other exists.
 *
 * NOT THE RUNTIME'S EVENT. `@00/agent-runtime` turns a thrown provider error into
 * `{ type: "error", message: "model failed: <what the provider said>" }`, and what the provider said
 * is the pool's own paragraph about connected apps and public pools. Matching on that prose would be
 * this app parsing somebody else's worker, and rewording the runtime's event for one provider would
 * be a contract change for a UI decision. The CODE travels beside the contract instead.
 *
 * ── AND THE SENTENCES ──────────────────────────────────────────────────────────────────────────
 *
 * The rule below is pure and takes everything it needs as values, because it is drawn in two places
 * at once, the failed turn in the thread, and the sponsored tile's status, and a sentence written
 * in one component is a sentence the other copy can disagree with.
 */
import type { SponsoredRefusal } from "@00/agent-models";
import { t } from "../i18n/i18n.js";
import { MODEL_NOT_ALLOWED_CODE, NO_MODEL_POLICY_CODE, POOL_ONLY_CODE } from "./brains.js";

export type { SponsoredRefusal };

/**
 * THE FOUR SHORTAGES, IN THE POOL'S OWN WORDS.
 *
 * All four mean the same thing to a person, there is no free money left for this answer, and they
 * differ only in WHOSE limit ran out (this person's week, this person's day, the app's ceiling, the
 * pool itself). None of that is a person's problem to solve, so they get one sentence; what changes
 * the sentence is whether the person may pay for the answer themself.
 */
export const SPONSORED_SHORTAGE_CODES = ["weekly_budget", "daily_cap", "global_cap", "pool_empty"] as const;

/**
 * The pool's refusal for an id that is not one of its own (`lib/brains.ts` spells it, once).
 *
 * Since the prefix rule of `lib/sponsored-models.ts` this should not happen at all, and it is still
 * read here for the one reason a fixed bug is worth a line: the day it happens anyway, a worker
 * that changes its spelling, a settings row from a build older than both, a person should read a
 * sentence rather than a paragraph about connected apps. It is grouped with the shortages because
 * the honest answer is the same one: the free road could not pay for this.
 */
export { POOL_ONLY_CODE };

/**
 * THE APP'S MODEL POLICY, refused (2026-09-19). Both are `lib/brains.ts`'s words, re-exported here
 * for the reason `POOL_ONLY_CODE` is: this module is where a REFUSAL is turned into something a
 * screen does, and a store that imported half its vocabulary from one file and half from another
 * would be two files to keep in step. Neither is a shortage: there is money, and the id was wrong.
 */
export { MODEL_NOT_ALLOWED_CODE, NO_MODEL_POLICY_CODE };

/** True for a refusal this module has a sentence for. Everything else is left in the pool's words. */
export function isSponsoredShortage(refusal: SponsoredRefusal | null | undefined): boolean {
  if (!refusal) return false;
  const code = (refusal.code ?? "").trim();
  if (refusal.status === 403) return code === POOL_ONLY_CODE || code === "";
  if (refusal.status !== 402) return false;
  return code === "" || (SPONSORED_SHORTAGE_CODES as readonly string[]).includes(code);
}

/** Everything the sentence needs, gathered by `state/sponsored.ts` from what `/me` last said. */
export interface SponsoredShortageFacts {
  /** `paid.allowed`: whether this app lets a person spend their OWN balance here at all. */
  paidAllowed: boolean;
  /** `paid.balanceCents`: what they hold of their own. Null when nobody has said. */
  balanceCents: number | null;
  /** `app.paysExtras`: whether the app's purse pays past the allowance. */
  paysExtras: boolean;
  /** `allowance.resetsAt`, ISO: when the free allowance comes back. */
  resetsAt: string | null;
}

/**
 * WHAT A PERSON IS TOLD WHEN THE FREE ROAD CANNOT PAY.
 *
 * Three sentences, and which one is true depends on a fact this app does not own: whether the APP
 * lets this person spend their own balance (`paid.allowed` on `GET /api/people/me`).
 *
 *   · It does, and they already hold something → the worker will pay from that balance, so the
 *     refusal was a moment and not a wall. "Send it again" is the whole of the news.
 *   · It does, and they hold nothing → the shop is the way on, and the tile's existing
 *     "Buy tokens on sponsoredtokens.com" link is beside this sentence.
 *   · It does not → there is no shop to send anybody to, and a top-up link would be a LIE: money
 *     bought under that link could not be spent here. So the sentence is the reset instead, and the
 *     app's own purse is named when the app has one, because "the app pays for extras" is a promise
 *     somebody may have read on the way in.
 *
 * The reset is drawn in the person's own locale for `allowanceResetLine`'s reason, and left out
 * entirely when the stamp is missing or unreadable rather than printed as `Invalid Date`.
 */
export function sponsoredShortageLine(facts: SponsoredShortageFacts): string {
  if (facts.paidAllowed) {
    if (facts.balanceCents !== null && facts.balanceCents > 0) {
      return t("Your free allowance is used up. The next answer is paid from your own tokens, so send it again.");
    }
    return t("Your free allowance is used up. Add credits to your own balance on sponsoredtokens.com and the next answer is paid from it.");
  }
  const when = resetWhen(facts.resetsAt);
  const first = when
    ? t("Your free allowance is used up. It resets {when}.", { when })
    : t("Your free allowance is used up.");
  return facts.paysExtras ? `${first} ${t("The app's purse could not pay either.")}` : first;
}

/** The reset stamp in this browser's own locale, or null for one that cannot be read. */
function resetWhen(raw: string | null): string | null {
  if (!raw) return null;
  const at = new Date(raw);
  if (Number.isNaN(at.getTime())) return null;
  return at.toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" });
}

// ── The wire ──────────────────────────────────────────────────────────────────────────────────────

export type SponsoredRefusalListener = (refusal: SponsoredRefusal | null) => void;

/**
 * ONE LISTENER, and the last one registered wins, `onSponsoredBalance`'s reason, word for word:
 * there is one sponsored store in a tab and one screen drawing its news, so a list of subscribers
 * would be a queue with one thing in it forever.
 */
let listener: SponsoredRefusalListener | null = null;

/** Take the refusal of every sponsored answer from now on. Pass null to stop. */
export function onSponsoredRefusal(next: SponsoredRefusalListener | null): void {
  listener = next;
}

/**
 * The pool refused, or, with null, answered. Nothing it throws may reach the turn.
 *
 * The null is as much of a message as the refusal: an answer that the pool paid for is what takes a
 * shortage off the tile, and nothing else in the app can know that it happened.
 */
export function noteSponsoredRefusal(refusal: SponsoredRefusal | null): void {
  try {
    listener?.(refusal);
  } catch {
    /* the turn is already decided; a listener that failed is nobody's sentence */
  }
}
