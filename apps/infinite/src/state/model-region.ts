/**
 * THE AGENT'S AI MODEL REGION, as the Overblast brain's screens use it.
 *
 * The setting is the agent's own, in `profile.json` (`modelRegion`, the Mac's field, so it travels in
 * the `.00agent` bundle both ways). The Overblast brain reads it on every request (`X-Region`). What
 * lives here is the choosing:
 *
 *   · the rows the pickers offer are the region's (`modelsForRegion`): a model the region is KNOWN not
 *     to serve is not offered, and one the platform could not place is offered with a mark;
 *   · a change that would leave the agent on a model the region does not serve is NOT saved: the
 *     region waits as `pendingRegion`, the list shows that region's models, and picking one saves both
 *     (the Mac's "don't keep an invalid pair");
 *   · global clears the pin.
 *
 * Only the Overblast brain has a region. On-device models never leave the browser and a BYOK key talks
 * to its vendor directly: the control's note says so, in the Mac's words.
 */
import { computed, ref, watch } from "vue";
import type { ModelRegionSetting } from "@00/shared";
import { filterModels, type ActivateModel } from "../lib/activate-brain.js";
import { modelsForRegion, planRegionChange, regionOf, type RegionFitRow } from "../lib/model-region.js";
import { t } from "../i18n/i18n.js";
import { activateAllModels, activateChosen, activateFilter, ensureCloudModels } from "./activate-brain.js";
import { agent } from "./agent.js";
import { settings } from "./connections.js";

const pending = ref<ModelRegionSetting | null>(null);
/**
 * Bumped on every save. The owned agent's `profile` object is updated IN PLACE by `updateProfile`
 * (bootstrap.ts), and `agent` is a shallow ref, so this is what tells the computed below to read it
 * again. Only `agent` is read from `state/agent.ts`, the one export every screen already depends on.
 */
const version = ref(0);
const note = ref<string | null>(null);
const saving = ref(false);

/** The region the agent is pinned to, from its profile. */
export const modelRegion = computed<ModelRegionSetting>(() => {
  void version.value;
  return regionOf(agent.value?.profile);
});
/** A region chosen but not yet saved, because the model in use is not served there. */
export const pendingRegion = computed(() => pending.value);
/** The sentence that says why it waits. */
export const regionNote = computed(() => note.value);
export const regionSaving = computed(() => saving.value);

/** The region the LIST is drawn for: the pending one while a re-pick is under way. */
const listRegion = computed<ModelRegionSetting>(() => pending.value ?? modelRegion.value);

/** The Overblast models the pickers offer, under the region, with the "could not place" mark. */
export const regionModels = computed<RegionFitRow<ActivateModel>[]>(() => modelsForRegion(activateAllModels.value, listRegion.value));

/** The same, through the activation modal's filter box. */
export const regionShownModels = computed<ActivateModel[]>(() =>
  filterModels(
    regionModels.value.map((r) => r.row),
    activateFilter.value,
  ),
);

async function save(next: ModelRegionSetting): Promise<void> {
  const owned = agent.value;
  if (!owned) return;
  saving.value = true;
  try {
    // `updateProfile` writes profile.json and rebuilds the brains, so the next request carries it.
    await owned.updateProfile({ modelRegion: next });
    version.value += 1;
    pending.value = null;
    note.value = null;
  } catch {
    // Said, not thrown into an unhandled rejection: the region stays what it was.
    note.value = t("The region could not be saved. Try again.");
  } finally {
    saving.value = false;
  }
}

function modelInUse(): { id: string | null; name: string | null } {
  const chosen = activateChosen.value;
  const saved = settings.value.overblast?.model ?? null;
  const id = chosen?.id ?? saved;
  const row = id ? activateAllModels.value.find((m) => m.id === id) : undefined;
  return { id: id ?? null, name: chosen?.name ?? row?.name ?? id ?? null };
}

/** The person pressed Global, EU or US. */
export async function chooseModelRegion(next: ModelRegionSetting): Promise<void> {
  if (pending.value && next === modelRegion.value) {
    // Back to where it was: the re-pick is abandoned and nothing was saved.
    pending.value = null;
    note.value = null;
    return;
  }
  // The catalogue must be known to judge the pair; with none read yet, `planRegionChange` would find no
  // row for the model and save blind.
  if (next !== "global") await ensureCloudModels().catch(() => undefined);
  const inUse = modelInUse();
  const plan = planRegionChange({
    current: modelRegion.value,
    next,
    model: inUse.id,
    catalog: activateAllModels.value,
  });
  if (plan === "noop") return;
  if (plan === "save") return save(next);
  pending.value = next;
  const model = inUse.name ?? "";
  const region = next.toUpperCase();
  note.value = t("{model} isn't available in the {region}. Pick a model served in the {region} to switch this agent to the {region} region.", {
    model,
    region,
  });
}

// Picking a model the pending region serves completes the switch: the pair is valid, so both land.
watch(
  () => activateChosen.value?.id,
  (id) => {
    if (!pending.value || !id) return;
    const next = pending.value;
    if (planRegionChange({ current: modelRegion.value, next, model: id, catalog: activateAllModels.value }) === "save") void save(next);
  },
);

/** Test seam. */
export function resetModelRegion(): void {
  pending.value = null;
  note.value = null;
  saving.value = false;
}
