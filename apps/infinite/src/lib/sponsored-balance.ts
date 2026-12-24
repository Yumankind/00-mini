/**
 * THE ONE WIRE BETWEEN A SPONSORED ANSWER AND THE SCREEN THAT DRAWS WHAT IS LEFT.
 *
 * The pool reports the remaining allowance and the person's own paid balance on the RESPONSE of the
 * spend (`@00/agent-models/src/sponsored.ts`), and the provider hands them to an `onBalance`
 * listener. The provider is built in `runtime/bootstrap.ts`; the thing that wants the number is
 * `state/sponsored.ts`. Those two may not import each other, the store imports `state/agent.ts`,
 * which imports the bootstrap, and `runtime/comms-bridge.ts` carries the same note about the same
 * cycle, so this leaf module sits between them: the bootstrap posts, the store listens, and neither
 * knows the other exists.
 *
 * WHY NOT THE RUNTIME'S EVENT BUS. `model_completed` carries a provider id, a usage and a footer,
 * and that list is the frozen contract of `@00/agent-runtime`; a purse is not one of its fields and
 * adding one for a line on a settings card would be a contract change for a UI decision. The balance
 * is a fact about the SPONSORED transport and about nothing else, so it travels beside the contract
 * rather than through it.
 *
 * `null` IS A MESSAGE, not the absence of one: it means an answer arrived carrying no balance
 * headers at all, which is the case the store answers by asking `/api/people/me` instead.
 */
import type { Sponsor, SponsoredBalance } from "@00/agent-models";
import type { SponsorLinks } from "./conversation.js";

export type SponsoredBalanceListener = (balance: SponsoredBalance | null) => void;

/**
 * ONE LISTENER, and the last one registered wins.
 *
 * There is exactly one sponsored store in a tab and exactly one screen drawing its numbers, so a
 * list of subscribers would be a queue with one thing in it forever, and, worse, a tab that
 * re-imported the store under a test would quietly get two writers of the same ref.
 */
let listener: SponsoredBalanceListener | null = null;

/** Take the balance of every sponsored answer from now on. Pass null to stop. */
export function onSponsoredBalance(next: SponsoredBalanceListener | null): void {
  listener = next;
}

/**
 * An answer arrived: this is what it said is left, or null when it said nothing.
 *
 * Nothing it throws may reach the turn, which is why the provider's own call is wrapped too: a
 * screen that blew up while drawing a balance must not take the sentence down with it.
 */
export function noteSponsoredBalance(balance: SponsoredBalance | null): void {
  if (balance?.sponsor) {
    headerSponsor = balance.sponsor;
    seen += 1;
  }
  if (balance?.model) headerModel = balance.model;
  try {
    listener?.(balance);
  } catch {
    /* the answer is already written; a listener that failed is nobody's sentence */
  }
}

// ── WHERE THAT ANSWER'S SPONSOR POINTS (2026-09-19) ─────────────────────────────────────────────

/**
 * THE SECOND THING THE HEADERS KNOW, kept here for the same reason the balance travels this way.
 *
 * The thread draws its sponsor line from the FOOTER, which is the only place the handle is worded,
 * and a footer has no addresses in it. The addresses are on the headers of the same answer, and they
 * arrive EARLIER: the transport reads them while the response is still a response, and the runtime
 * words `model_completed` after that. So the last sponsor seen when a footer lands is that answer's
 * own. `lib/conversation.ts::linkSponsor` is what does something with the pair, and it refuses to
 * link a sponsor whose name does not match unless `sole` says there was only one to confuse it.
 */
let headerSponsor: Sponsor | null = null;
let seen = 0;

/**
 * AND WHICH MODEL WROTE IT, which arrives on the same headers and at the same moment (2026-09-19).
 *
 * An app's model policy lets a client ask for the app's own rule by name (`sponsored/auto`), so the
 * id this browser SENT is not the name of anything a person could read; what actually answered is
 * `x-sponsored-model` on the response, and nowhere else. It travels this road for the same reason
 * the addresses do: the transport reads it while the response is still a response, and the runtime
 * words `model_completed` after that, so the last model seen when an answer is finalised is that
 * answer's own.
 *
 * It is SPENT rather than kept, unlike the sponsor above: a sponsor is a fact about a pool that is
 * true until it changes, and this is a fact about one answer. An answer that named none must fall
 * back to the id it asked for, not inherit the model of the answer before it.
 */
let headerModel: string | null = null;

/**
 * What the headers knew about the answer being worded now: who paid, and what wrote it.
 *
 * Spends the count and the model, keeps the sponsor's name. See each field above for why.
 */
export function takeSponsorLinks(): SponsorLinks {
  const links: SponsorLinks = { sponsor: headerSponsor, sole: seen === 1, model: headerModel };
  seen = 0;
  headerModel = null;
  return links;
}

/** Test seam: a tab that has seen no sponsored answer at all. */
export function forgetSponsorLinks(): void {
  headerSponsor = null;
  headerModel = null;
  seen = 0;
}
