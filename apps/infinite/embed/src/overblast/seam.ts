/**
 * THE SEAM THE WORKSPACE IS BEHIND, and the reason `e.js` has no Overblast code in it at all.
 *
 * The same bargain `brain.ts` and `panel/avatar-seam.ts` already make: what stays in
 * the loader is the types, the two sentences a visitor may read before the module is in the browser,
 * and one function that fetches `m/overblast.js` the moment the CARD says this app is linked and the
 * owner's document says the workspace may be used. Not one page load earlier: the card itself is
 * only read when somebody opens the panel, so a site with no workspace never learns that this
 * module exists.
 *
 * WHAT IS LEFT HERE MAY ONLY EVER BE `import type` OF THE FOLDER'S OWN FILES.
 * `test/embed/bundle-budget.test.ts` walks the import graph from `loader.ts` and fails on a value
 * import of `overblast/session.ts` and its three neighbours, exactly as it does for `brain-impl.ts`.
 */

import type { SiteCapabilities } from "../site-config.js";
import type { OverblastCard } from "../registry/client.js";
import type { OpenWorkspaceOptions, WorkspaceSession } from "./session.js";
import { OVERBLAST_MODULE, loadModule } from "../modules.js";
import { t } from "../../../src/i18n/i18n.js";

/** The shape `m/overblast.js` exposes. Named here so the dynamic import is typed rather than `any`. */
export interface OverblastModule {
  openWorkspace(opts: OpenWorkspaceOptions): Promise<WorkspaceSession>;
}

export type { OpenWorkspaceOptions, WorkspaceSession };

/** What a card says when nothing has been read yet, or when the read failed (the worker's own shape). */
export const UNLINKED_CARD: OverblastCard = {
  linked: false,
  workspaceName: null,
  brain: false,
  knowledge: false,
  tasks: false,
  visitor: false,
  humanCheck: null,
};

/**
 * Is there anything to fetch a module for?
 *
 * Both halves, and in this order: the worker says there is a live link (§OB1's two consents), and
 * the owner's document says this site may use it. Either one false is a site that stays exactly as
 * it was, which is a working product and not a degraded one.
 */
export function workspaceWanted(card: OverblastCard, capabilities: Pick<SiteCapabilities, "workspace">): boolean {
  return card.linked && capabilities.workspace;
}

/**
 * A PERSON HAS THE CONVERSATION (§OB4).
 *
 * The console's per-conversation switch is on, the poll says `agentPaused`, and the agent stops
 * answering. The visitor is told, because a panel that simply went quiet would read as broken, and
 * their own lines still reach the team through the transcript door with no answer attached.
 *
 * It does NOT name the workspace, though the card carries the name. A name in this sentence would be
 * a `{placeholder}` in 32 language files and a Latin-script word inside a right-to-left line, for a
 * fact the visitor already has: they came to this business's website and somebody from it is typing.
 */
export function personAnsweringLine(): string {
  return t("Someone from this business is answering you now, so I will let them. Anything you write goes straight to them.");
}

export function loadOverblastModule(
  productHost: string,
  onError?: (message: string) => void,
): Promise<OverblastModule | null> {
  return loadModule<OverblastModule>(productHost, OVERBLAST_MODULE, onError);
}
