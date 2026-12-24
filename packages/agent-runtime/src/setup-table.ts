/**
 * THE SETUP TABLE, AND WHO GETS IT (2026-09-24).
 *
 * While first-run setup is pending, an ON-DEVICE brain (Granite, Gemma, SmolLM, Qwen, Llama —
 * `ModelInfo.local`) is offered only the tools the interview needs: the file tools it writes the
 * answers with and the one call that ends setup. A CLOUD brain (Overblast, a BYOK key, the sponsored
 * pool) is offered its whole table from the first turn.
 *
 * WHY THE SPLIT, and why it is by brain rather than for everyone. The narrow table was measured into
 * existence on 2026-09-17 with Gemma 4 E2B on LiteRT: about thirty tool signatures in front of a 2B
 * brain whose whole job that turn is to ask somebody's name are a third of a 4096-token cache, and
 * a small model reads a long menu as an instruction to pick from it rather than to talk. That
 * finding is real and it still holds for every on-device row, so they keep it.
 *
 * THE LINE IS `ModelInfo.local`, the same one the first-run interview's shape is drawn on, so an
 * agent is never told "ask with a form" and "you only have five tools" by two rules that disagree
 * about which brain it is.
 */
import type { ModelProvider } from "@00/agent-models";

/**
 * The only tools an ON-DEVICE brain is offered while setup is pending. Names that are not in the
 * registry (a host without `write`, a host that built `fullTools({ onboarding: false })`) simply do
 * not appear: this is a filter over the run's table, never a demand for a tool that is absent.
 */
export const SETUP_TOOL_NAMES: readonly string[] = ["read", "write", "edit", "ls", "mkdir", "finish_onboarding"];

/**
 * Does this brain run ON THIS DEVICE — and so get the setup table while setup is pending?
 *
 * The answering row is identified the way `contextTokensOf` identifies it: the model the router
 * named, else the id a provider fixed to one model carries. When neither identifies a row, the
 * answer is "on-device" unless EVERY row the provider lists is a cloud one — an empty catalogue, a
 * mixed one, or one that throws keeps the narrow table, because the narrow table works on every
 * brain and the wide one was measured to fail on the small ones.
 */
export async function onDeviceBrain(provider: ModelProvider, model?: string): Promise<boolean> {
  try {
    const rows = await provider.models();
    const loaded = (provider as { modelId?: unknown }).modelId;
    const named =
      (model ? rows.find((row) => row.id === model) : undefined) ??
      (typeof loaded === "string" ? rows.find((row) => row.id === loaded) : undefined);
    if (named) return named.local !== false;
    return !(rows.length > 0 && rows.every((row) => row.local === false));
  } catch {
    return true;
  }
}

/** The table a brain is offered: the whole run table, or its setup subset. */
export function setupTableOf(toolNames: readonly string[], narrow: boolean): string[] {
  return narrow ? toolNames.filter((n) => SETUP_TOOL_NAMES.includes(n)) : toolNames.slice();
}
