/**
 * Until today the Overblast and "Your key" tiles printed an orange "unlock your vault" that was plain
 * text: a press on it did nothing, a press on the tile's header only folded the tile, and the one
 * screen that could unlock anything was Settings → Vault. Now a card whose `need`
 * (`lib/brain-need.ts`) is the vault opens a modal right where the person is, with the SAME form the
 * gate and the vault pane draw (`VaultInline.vue`: the passkey where this browser will do it, the
 * password one click away), and a card whose need is a sign-in starts that sign-in.
 *
 * WHY A STORE AND NOT A PROP ON THE PICKER. The picker lives inside the composer chip's floating
 * panel, which closes on any press outside it and unmounts what it holds; a modal drawn inside it
 * would vanish the moment somebody clicked into its password field. So the modal is mounted once by
 * `App.vue`, beside the activation modal, and this ref is how the card three components away says
 * "open it, for this brain".
 *
 * NOTHING ABOUT THE VAULT IS HERE. `unlock` and `createVaultWith` in `state/vault.ts` are the calls,
 * and they already run `rebuildBrains()` on success — which is what turns the card green and hands the
 * runtime the brain. What this adds after it is only the picker's half: keep the brain the person had
 * chosen, and show the next step when the vault was not the last one.
 */
import { computed, ref } from "vue";
import { needsVaultModal } from "../lib/brain-need.js";
import type { BrainId } from "../lib/brains.js";
import { openOverblastDoor } from "./activate-brain.js";
import { openBrainTile } from "./brain-tiles.js";
import { cards, chooseBrain, selectedBrain, type BrainCard } from "./connections.js";
import { startSponsoredSignIn } from "./sponsored.js";

const target = ref<BrainId | null>(null);

/** The brain the vault modal was opened for, or null while it is shut. */
export const vaultModalFor = computed(() => target.value);
export const vaultModalOpen = computed(() => target.value !== null);

export function openVaultModal(peer: BrainId): void {
  target.value = peer;
}

export function closeVaultModal(): void {
  target.value = null;
}

/**
 * THE PRESS ON A CARD'S NEED BUTTON. The vault's two needs open the modal; a sign-in starts the
 * sign-in that peer already has (the Overblast connect flow, which makes or opens the vault on its
 * own at step 5, or the sponsored tokens site); anything else opens the tile, whose own form is the
 * step. Answers what it did, for the test and for nobody else.
 */
export async function pressBrainNeed(card: Pick<BrainCard, "peer" | "need">): Promise<"vault" | "sign-in" | "tile" | null> {
  const need = card.need;
  if (!need) return null;
  const peer = card.peer.id;
  if (needsVaultModal(need)) {
    openVaultModal(peer);
    return "vault";
  }
  if (peer === "overblast") {
    await openOverblastDoor();
    return "sign-in";
  }
  if (peer === "sponsored") {
    await startSponsoredSignIn("app");
    return "sign-in";
  }
  openBrainTile(peer);
  return "tile";
}

/**
 * THE VAULT OPENED (or was made) FROM A CARD. The modal closes, the rows are already rebuilt, and:
 *
 *   - THE BRAIN THE PERSON HAD CHOSEN STAYS CHOSEN, under the provider id the fresh handle carries
 *     (`byok:openai` rather than the bare `byok` a card may have saved before the key existed), so the
 *     tick and the router agree about which one it is. `Automatic` is left alone: it was a choice too,
 *     and it now finds the brain on its own.
 *   - A BRAIN THAT STILL CANNOT ANSWER opens its tile, because the vault was only the first step for
 *     it (a vault made for a key that has not been pasted yet) and the tile is where the next one is.
 */
export async function vaultModalDone(): Promise<void> {
  const peer = target.value;
  target.value = null;
  if (!peer) return;
  const card = cards.value.find((c) => c.peer.id === peer);
  if (!card) return;
  if (card.plan.action === "select") {
    const id = card.handle?.id ?? peer;
    const chosen = selectedBrain.value;
    if (chosen !== "auto" && card.selected && chosen !== id) await chooseBrain(id);
    return;
  }
  openBrainTile(peer);
}

/** Test seam. */
export function resetBrainNeed(): void {
  target.value = null;
}
