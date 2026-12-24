/**
 * THE FIVE TILES' OWN STATE — which model each brain is set to, and which tile is open.
 *
 * WHY THE FACTS ARE GATHERED HERE. The five model names live in five different places — the boot's
 * local choice, the connection settings, the proxy's catalogue, the Mac relay's rows — and both
 * screens that draw tiles need all five. Gathering them in each component is how the composer's chip
 * ends up naming a workspace's brain by its id while Settings names it by its catalogue name. The
 * RULE for turning the facts into a line is pure and lives in `lib/brain-tile.ts`; this is only the
 * wiring, plus one ref.
 *
 * THE OPEN TILE IS THE COMPOSER'S PICKER ONLY. Settings has its own disclosure (`BrainCards.vue`
 * opens one card at a time, and something else can ask it to open a particular one), and sharing one
 * ref between the two would mean opening the Overblast tile mid-sentence and finding Settings already
 * scrolled to it later. Two screens, two disclosures, one set of facts.
 */
import { computed, ref } from "vue";
import { tileModelLine, type TileFacts } from "../lib/brain-tile.js";
import type { BrainId } from "../lib/brains.js";
import { allowanceLine, paidBalanceLine } from "../lib/sponsored-api.js";
import { chosenMacLabel, chosenMacMachine } from "../mac/transport.js";
import { activateAllModels, activateBalance } from "./activate-brain.js";
import { settings } from "./connections.js";
import { localChoice } from "./local-models.js";
import { sponsoredAllowance, sponsoredModelLabel, sponsoredPaid, sponsoredPerson } from "./sponsored.js";

const opened = ref<BrainId | null>(null);

/** The tile whose options are showing, or null while every tile is a one-line summary. */
export const openTile = computed(() => opened.value);

export function openBrainTile(id: BrainId): void {
  opened.value = id;
}

/** A second press on the same tile shuts it, which is what a disclosure is. */
export function toggleBrainTile(id: BrainId): void {
  opened.value = opened.value === id ? null : id;
}

export function closeBrainTiles(): void {
  opened.value = null;
}

/**
 * EVERY FACT THE TILES STAND ON, read live.
 *
 * `localChoice` before the raw setting for `names.localModel`'s reason (`state/model-choice.ts`): the
 * boot's own answer is the one that survives a row being gated or replaced, and the setting is the
 * fallback for the tick before the first sync.
 */
export const tileFacts = computed<TileFacts>(() => ({
  localModel: localChoice.value?.label ?? settings.value.localModel?.label ?? null,
  overblastModel: settings.value.overblast?.model ?? null,
  overblastModelName: activateAllModels.value.find((m) => m.id === settings.value.overblast?.model)?.name ?? null,
  // The wallet as the Settings card prints it, when one has been read. `state/activate-brain.ts`
  // re-reads it after every Overblast answer, so this line is the balance of a minute ago at worst.
  overblastCredits: activateBalance.value,
  byokVendor: settings.value.byok?.vendor ?? null,
  byokModel: settings.value.byok?.model ?? null,
  macMachine: chosenMacMachine() ?? null,
  macAgent: chosenMacLabel() ?? null,
  // The live sign-in first and the settings row behind it, for `localModel`'s reason above: the
  // store's own answer is the one that survives a disconnect, and the row is what a freshly booted
  // tab has before `/api/people/me` has been asked anything.
  sponsoredPerson: sponsoredPerson.value?.displayName ?? settings.value.sponsored?.person?.name ?? null,
  sponsoredAllowance: allowanceLine(sponsoredAllowance.value),
  // The person's own tokens, where the app allows them. The allowance's unit is what formats it, so
  // a pool whose money has not been named yet prints a number rather than an invented currency.
  sponsoredPaid: paidBalanceLine(sponsoredPaid.value, sponsoredAllowance.value),
  // The pool's row, as a person reads it. `sponsoredModelLabel` is the id the brain actually sends
  // with its `sponsored/` prefix taken off (`lib/sponsored-models.ts`): the prefix names the purse
  // the pool spends from and is a routing instruction, not something to put in a tile.
  sponsoredModel: sponsoredModelLabel.value || null,
}));

/** The model line per peer, for the two screens that draw a tile. Null where nothing is known. */
export const tileModels = computed<Record<BrainId, string | null>>(() => {
  const facts = tileFacts.value;
  return {
    local: tileModelLine("local", facts),
    sponsored: tileModelLine("sponsored", facts),
    overblast: tileModelLine("overblast", facts),
    byok: tileModelLine("byok", facts),
    remote: tileModelLine("remote", facts),
  };
});

/** Test seam: a browser that has opened no tile. */
export function resetBrainTiles(): void {
  opened.value = null;
}
