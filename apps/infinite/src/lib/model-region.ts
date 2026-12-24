/**
 * WHERE IT APPLIES: only to the Overblast brain, the one on AI credits. The region is a property of a
 * request to the platform's proxy (`X-Region: eu|us`, `packages/agent-models/src/providers.ts`). A BYOK
 * key talks to its vendor directly and an on-device model never leaves the browser, so neither has a
 * region, and the control says so rather than pretending to govern them.
 *
 * WHAT THE ROWS SAY: `regions` is the proxy's own answer (`[]` = global only). An ABSENT list means
 * the platform could not say: such a row stays in the list, marked, and the proxy is the final judge.
 */
import { MODEL_REGION_SETTINGS, modelRegionFit, pinnedModelRegion, type ModelRegionSetting } from "@00/shared";

/** The three choices, in the order the control draws them. The labels are names, not sentences. */
export const REGION_CHOICES: readonly { id: ModelRegionSetting; label: string }[] = MODEL_REGION_SETTINGS.map((id) => ({
  id,
  label: id === "global" ? "Global" : id.toUpperCase(),
}));

/** The stored setting as a choice: absent (or anything unreadable) is global. */
export function regionOf(profile: { modelRegion?: unknown } | null | undefined): ModelRegionSetting {
  return pinnedModelRegion(profile?.modelRegion) ?? "global";
}

/** A row with the region fit it has under a setting: `unknown` rows stay, `unavailable` ones do not. */
export interface RegionFitRow<T> {
  row: T;
  unknown: boolean;
}

/** The rows a picker offers under a region. Global offers all. */
export function modelsForRegion<T extends { regions?: readonly string[] }>(rows: readonly T[], setting: unknown): RegionFitRow<T>[] {
  const out: RegionFitRow<T>[] = [];
  for (const row of rows) {
    const fit = modelRegionFit(row.regions, setting);
    if (fit === "unavailable") continue;
    out.push({ row, unknown: fit === "unknown" });
  }
  return out;
}

/**
 * What choosing `next` means, given the Overblast model in use:
 *   `noop`    nothing changes;
 *   `save`    save it (global, or the region serves the model, or cannot say);
 *   `repick`  the region is KNOWN not to serve the model: pick one it serves first, never a pair that
 *             would fail every turn with `model_not_in_region`.
 */
export function planRegionChange(input: {
  current: ModelRegionSetting;
  next: ModelRegionSetting;
  model?: string | null;
  catalog: readonly { id: string; regions?: readonly string[] }[];
}): "noop" | "save" | "repick" {
  if (input.next === input.current) return "noop";
  if (input.next === "global" || !input.model) return "save";
  const row = input.catalog.find((m) => m.id === input.model);
  return modelRegionFit(row?.regions, input.next) === "unavailable" ? "repick" : "save";
}
