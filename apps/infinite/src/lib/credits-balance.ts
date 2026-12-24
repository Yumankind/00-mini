/**
 * LOW IS ALSO WHAT THE WORKER SAID. A refusal on a request the balance could not cover ("Out of AI
 * credits for this workspace…", or a single render larger than what is left) marks the wallet low
 * until the balance goes UP — a top-up, or credits that landed from elsewhere — or an Overblast
 * answer comes back that is not a refusal (`state/activate-brain.ts`).
 *
 */
import { t } from "../i18n/i18n.js";
import { money } from "./overblast-api.js";

/** The contract's spend floor (`MIN_SPENDABLE_BALANCE_CENTS`): spending doors refuse below it. */
export const SPEND_FLOOR_CENTS = 50;

export interface CreditsFacts {
  /** Workspace + account pool, as the wallet read reported it, or null before any read. */
  totalCents: number | null;
  /** The wallet's billing currency, or null before any read. */
  currency: string | null;
  /** The plan's included credits still unspent, from the entitlement, or null when not read. */
  includedRemainingCents?: number | null;
  /** The worker refused an Overblast request for want of credits, and nothing has changed since. */
  refused?: boolean;
  /** Test seam: the formatting locale. The browser's own when absent. */
  locale?: string;
}

export interface CreditsState {
  /** The balance, formatted in its own currency: `€12.34`, `$0.40`. */
  amount: string;
  /** Too little to run the next request. */
  low: boolean;
}

/** The balance to show, and whether it is too little to run — or null while nothing has been read. */
export function creditsState(facts: CreditsFacts): CreditsState | null {
  const amount = money(facts.totalCents, facts.currency, facts.locale);
  if (!amount || facts.totalCents === null) return null;
  const included = facts.includedRemainingCents ?? 0;
  const low = facts.refused === true || (facts.totalCents < SPEND_FLOOR_CENTS && included <= 0);
  return { amount, low };
}

/** The picker card's full line: "€12.34 of AI credits". */
export function creditsSentence(amount: string): string {
  return t("{amount} of AI credits", { amount });
}

/**
 * IS THIS THE WORKER SAYING THERE IS NOT ENOUGH? The 402's own sentence, its machine code, and the
 * two wordings a per-request refusal arrives in upstream.
 */
const REFUSAL = /out of ai credits|insufficient[_ ]credits|exceeds? your available credits|requires more credits/i;

export function isCreditsRefusal(text: string | null | undefined): boolean {
  return typeof text === "string" && REFUSAL.test(text);
}

/** The way out of a low wallet: the console's credits page, or the owner. */
export type LowCreditsAction = { kind: "add"; href: string } | { kind: "ask" } | null;

/**
 * `knownNotOwner` is only true once the Mini KNOWS (a wallet read or a refused checkout said so, or
 * the workspace list's role): an unknown role still gets the link, and the console answers for it.
 */
export function lowCreditsAction(opts: { knownNotOwner: boolean; creditsHref: string | null }): LowCreditsAction {
  if (opts.knownNotOwner) return { kind: "ask" };
  return opts.creditsHref ? { kind: "add", href: opts.creditsHref } : null;
}
