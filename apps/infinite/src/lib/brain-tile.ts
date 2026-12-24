/**
 * WHAT A BRAIN TILE NAMES — the one line inside the tile that says which model that brain is set to.
 *
 * IT IS PURE, AND IT INVENTS NOTHING. Every answer is null when the fact behind it is missing: a
 * sponsored pool that has not been asked for its catalogue yet publishes no model, a workspace with
 * no catalogue read yet has an id and no name, a Mac that has not been chosen has no agent. A tile with nothing to say says nothing and keeps its status line, because a
 * placeholder model name is a screen lying about which brain answers.
 *
 * The names it does use are `lib/model-chip.ts`'s — `VENDOR_NAME` for a key's vendor, `shortModelName`
 * for a local row's label — rather than a second spelling of either.
 */
import { t } from "../i18n/i18n.js";
import type { BrainId } from "./brains.js";
import { shortModelName, VENDOR_NAME } from "./model-chip.js";

/** Everything the five tiles can know, gathered by `state/brain-tiles.ts` and nothing else. */
export interface TileFacts {
  /** The local row's own label, as the picker's list prints it. */
  localModel?: string | null;
  /** The model id in the connection settings: what the workspace's credits actually run. */
  overblastModel?: string | null;
  /** That id's name in the proxy's catalogue, when a catalogue has been read. */
  overblastModelName?: string | null;
  /**
   * WHAT THE WORKSPACE HOLDS, already formatted in its own currency (`state/activate-brain.ts`).
   *
   * Beside the model and not instead of it, because "which brain answers" and "can it still pay" are
   * two questions somebody has at once when they open the picker mid-sentence. Null until something
   * has read a wallet, and nothing reads one to paint this: the balance arrives after an Overblast
   * answer or when the card is opened, so a first paint never waits on a request.
   */
  overblastCredits?: string | null;
  /**
   * WHICH OF THE POOL'S ROWS ANSWERS, already stripped of its `sponsored/` prefix.
   *
   * The prefix is how the pool's door is told to spend the PUBLIC pool rather than money of the
   * caller's own, so it rides on every id this app sends and on nothing it shows
   * (`lib/sponsored-models.ts`). The stripping is `state/brain-tiles.ts`'s, beside the formatting of
   * the other three sponsored facts, so this rule stays pure and this file never spells the prefix.
   */
  sponsoredModel?: string | null;
  /** WHO is signed in at sponsoredtokens, as the site's own display name for them. */
  sponsoredPerson?: string | null;
  /** What is left, already said in the pool's own unit (`lib/sponsored-api.ts::allowanceLine`). */
  sponsoredAllowance?: string | null;
  /**
   * The person's OWN tokens, already said (`paidBalanceLine`), for the apps that allow them.
   *
   * It is on the one-line tile because it is money somebody bought: an allowance running out reads
   * as "nothing left" unless the line also says what they still hold of their own.
   */
  sponsoredPaid?: string | null;
  byokVendor?: string | null;
  byokModel?: string | null;
  /** The Mac's own name for itself, as the relay row carries it. */
  macMachine?: string | null;
  /** The far agent's display name on that Mac. */
  macAgent?: string | null;
}

/** The model line for one tile, or null when nothing is known about that brain's model. */
export function tileModelLine(peer: BrainId, facts: TileFacts): string | null {
  switch (peer) {
    case "local": {
      const label = facts.localModel?.trim();
      return label ? shortModelName(label) : null;
    }
    case "overblast": {
      const id = facts.overblastModel?.trim();
      if (!id) return null;
      // The catalogue's name when it has been read, and the id when it has not: `anthropic/claude-opus-5`
      // is what that model is called on its invoice, so it is never worse than silence.
      const name = facts.overblastModelName?.trim() || id;
      // And what is left in the workspace, when a wallet has been read. Same shape as the Settings
      // card's Credits line, from the same formatted value, so the two cannot disagree by a rounding.
      const credits = facts.overblastCredits?.trim();
      return credits ? `${name} · ${credits}` : name;
    }
    case "byok": {
      const vendor = facts.byokVendor?.trim();
      if (!vendor) return null;
      const name = VENDOR_NAME[vendor] ?? vendor;
      const model = facts.byokModel?.trim();
      return model ? `${name} · ${model}` : name;
    }
    case "remote": {
      const agent = facts.macAgent?.trim();
      const machine = facts.macMachine?.trim();
      if (agent && machine) return `${agent} · ${machine}`;
      return agent || machine || null;
    }
    default: {
      /**
       * THE SPONSORED TILE NAMES A PERSON AND AN ALLOWANCE, not a model.
       *
       * The pool DOES publish a model to this browser (`lib/sponsored-models.ts` reads the list the
       * person's own token resolves to), but it is the least of what somebody wants here: since
       * 2026-09-18 the pool also publishes the two facts they actually came for, which is who is
       * signed in and how much of the public pool is left to them. So the model is the fallback.
       *
       * Both are optional and either may stand alone, a `/me` that answered a name and no
       * allowance is a real state, and so is the reverse — and a browser that has signed in to
       * nothing falls through to the model line, which names the row without its prefix.
       *
       * Since the balance headers of 2026-09-18 a third fact can stand here: the person's OWN
       * tokens, where the app allows them. WHEN it comes back is when the pool's allowance is
       * running low, so a line that named only the allowance would say "nothing left" to somebody
       * holding money. The reset time is deliberately NOT on this line: it is the longest of the
       * four and the least urgent, and this line is one line, it is drawn in full inside the tile
       * (`SponsoredSetup.vue`), which is where somebody reading about their allowance already is.
       */
      const parts = [facts.sponsoredPerson, facts.sponsoredAllowance, facts.sponsoredPaid]
        .map((part) => part?.trim())
        .filter((part): part is string => Boolean(part));
      if (parts.length) return parts.join(" · ");
      return facts.sponsoredModel?.trim() || null;
    }
  }
}

/**
 * `200K context` — a window in the catalogue's own number, rounded to the unit people quote.
 *
 * Null for a row that carries none, which is most of the floor: a context length invented here would
 * be a promise about somebody else's model. Zero is not a window either.
 */
export function contextLine(tokens: number | undefined | null): string | null {
  if (typeof tokens !== "number" || !Number.isFinite(tokens) || tokens <= 0) return null;
  const short =
    tokens >= 1_000_000 ? `${Math.round(tokens / 1_000_000)}M` : tokens >= 1000 ? `${Math.round(tokens / 1000)}K` : `${Math.round(tokens)}`;
  return t("{tokens} context", { tokens: short });
}
