/**
 * THE LIE THIS REPLACES. The three peers that spend a sealed credential (Overblast's device token,
 * a BYOK key, the sponsored person's token) and the Mac's relay key all said "unlock your vault"
 * whenever the vault was not open — including when there was NO vault at all. Seen live on
 * mini.0-0.chat: the Overblast and "Your key" cards both printed "unlock your vault" while Settings →
 * Vault said "No vault yet", and the Overblast token they were waiting for was gone, so unlocking
 * (had it been possible) would have made nothing ready. The true next step was a sign-in.
 *
 * So "what is missing" is three different answers, and each is a different control:
 *
 *   - `unlock-vault` — a vault exists, it is shut, and the credential IS sealed in it. Opening it is
 *     the whole of what stands between this brain and the next answer.
 *   - `create-vault` — there is no vault, and the credential is one the person pastes (a key, a relay
 *     key): somewhere sealed has to exist before it can be given.
 *   - `sign-in` — the credential itself is missing (or the vault it lived in is), and the road to one
 *     is a sign-in that makes the vault on its own way through (the Overblast connect flow does,
 *     at its step 5; the sponsored one seals on return).
 *
 * Pure, so the three cases are unit tests; `runtime/bootstrap.ts` and `mac/transport.ts` are the two
 * callers that read the vault and ask.
 */
import { t } from "../i18n/i18n.js";
import type { BrainId } from "./brains.js";

export type BrainNeed = "unlock-vault" | "create-vault" | "sign-in";

/** What the vault can say about itself while it is shut: whether it exists, and the names inside. */
export interface VaultFacts {
  exists: boolean;
  unlocked: boolean;
  sealed: readonly string[];
}

/**
 * The next step for a peer whose credential lives in the vault under `secret`, asked only when that
 * peer has nothing to answer with. `missing` is what the peer needs when the credential is simply not
 * there — `sign-in` for a peer whose credential comes from a sign-in, `null` for one whose credential
 * is pasted (the card's own form is then the step, as it always was).
 */
export function sealedNeed(vault: VaultFacts, secret: string, missing: BrainNeed | null): BrainNeed | null {
  // No vault: a signed-in credential is gone with it, so the sign-in is the step (and it makes the
  // vault on its way through); a pasted one needs somewhere sealed to go first.
  if (!vault.exists) return missing === "sign-in" ? "sign-in" : "create-vault";
  // Shut, and the credential is in there: unlocking is the whole step.
  if (!vault.unlocked && secret && vault.sealed.includes(secret)) return "unlock-vault";
  // Open, or shut with nothing of this peer's inside: unlocking would make nothing ready.
  return missing;
}

/**
 * The readiness `detail` for a need — the status line's tail, in the same lower-case English every
 * other provider detail is written in (`lib/readiness.ts::readinessPhrase` prints it verbatim).
 */
export function needDetail(peer: BrainId, need: BrainNeed): string {
  switch (need) {
    case "unlock-vault":
      return "unlock your vault";
    case "create-vault":
      return peer === "remote" ? "create a vault for your relay key" : "create a vault for your key";
    case "sign-in":
      if (peer === "overblast") return "sign in to your 00 workspace";
      if (peer === "sponsored") return "sign in to sponsored tokens again";
      return "needs a sign-in";
  }
}

/** The button a card draws for its need: the words, and a Tabler icon the app already carries. */
export function needAction(peer: BrainId, need: BrainNeed): { label: string; icon: string } {
  switch (need) {
    case "unlock-vault":
      return { label: t("Unlock your vault"), icon: "lock" };
    case "create-vault":
      return { label: t("Create your vault"), icon: "shield-lock" };
    case "sign-in":
      return peer === "sponsored"
        ? { label: t("Sign in with sponsored tokens"), icon: "external-link" }
        : { label: t("Sign in to your 00 workspace"), icon: "external-link" };
  }
}

/** Whether a need is answered by the vault modal (rather than by a sign-in page). */
export function needsVaultModal(need: BrainNeed | null | undefined): need is "unlock-vault" | "create-vault" {
  return need === "unlock-vault" || need === "create-vault";
}

/**
 * The chip's second half when the chosen brain cannot answer and another one is: why, in four words
 * with the chosen brain's name in them. `Overblast needs your vault`, never a brain that is not
 * ready printed as though it were the one answering.
 */
export function fallbackNote(need: BrainNeed | null | undefined, brain: string): string {
  switch (need) {
    case "unlock-vault":
      return t("{brain} needs your vault", { brain });
    case "create-vault":
      return t("{brain} needs a vault", { brain });
    case "sign-in":
      return t("{brain} needs a sign-in", { brain });
    default:
      return t("{brain} is not ready", { brain });
  }
}
