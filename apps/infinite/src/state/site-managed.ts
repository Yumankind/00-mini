/**
 * IS A WEBSITE CHAT CONTROLLED BY ITS WORKSPACE, as two pure functions with no state
 * behind them, so the rule is a unit test and `state/site-settings.ts` (which stands on the agent
 * runtime) only feeds it the read.
 */

/**
 * Yes when the settings door answered a WORKSPACE document (`source: "workspace"`), or when the
 * document says a workspace owns the agent (`ownerKind: "workspace"`, §OB9). A connected workspace that
 * has never saved a document leaves the 00 Mini in charge: the worker's answer decides, not a guess.
 */
export function managedBy(answered: string | null, document: unknown): boolean {
  if (answered === "workspace") return true;
  return !!document && typeof document === "object" && (document as { ownerKind?: unknown }).ownerKind === "workspace";
}

/** Where a workspace-controlled chat is edited: the console's workspace Settings, its Website chat tab. */
export function workspaceSettingsUrl(base: string): string {
  return `${base.replace(/\/+$/, "")}/settings#website-chat`;
}
