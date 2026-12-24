/**
 * THE PUBLIC AGENT'S KNOWLEDGE TOOLS' APP HALF: the wire, the person, and the switch that decides
 * they exist.
 *
 * `packages/agent-runtime/src/tools-public-knowledge.ts` declares `public_knowledge_read` and
 * `public_knowledge_edit` over a `PublicKnowledgeBridge`. This is that bridge, over the doors in
 * `lib/knowledge-api.ts`, with the session JWT from `state/overblast-account.ts`.
 *
 * ── THE TOOLS EXIST ONLY FOR SOMEBODY WHO MAY WRITE ────────────────────────────────────────────
 *
 * A connected workspace AND a session token whose own scopes for it cover `auto-reply:manage` (the
 * persona) or `business-data:update` (the business document). Those are the scopes the worker checks
 * on the PUT, and today only an owner's `*` covers them (no member permission maps to either). A
 * member's agent therefore never sees the tools, the same A5 rule every tool here follows: a
 * registered tool is a claim of ability.
 *
 * The claims are read from a token minted for the purpose (`ensureWorkspaceClaims`) whenever the
 * workspace changes, so an owner who connects gets the tools on the next turn without opening the
 * inbox first.
 */
import { watch } from "vue";
import { publicKnowledgeTools, type PublicKnowledgeBridge, type PublicKnowledgePart, type Tool } from "@00/agent-runtime";
import { readKnowledge, writeKnowledge } from "../lib/knowledge-api.js";
import { BUSINESS_WRITE_SCOPE, PERSONA_WRITE_SCOPE } from "../lib/session-scopes.js";
import { relayOrigin } from "../mac/config.js";
import { activateWorkspaceId } from "../state/activate-brain.js";
import { askOnce } from "../state/approvals.js";
import { ensureWorkspaceClaims, overblastClaims, overblastScopeCovers, overblastSessionJwt } from "../state/overblast-account.js";
import { OverblastApiError } from "../lib/overblast-api.js";
import { setExtraToolSource } from "./extra-tools.js";

/** Which parts the signed-in person may write in the connected workspace. */
export function writableParts(cid: string | null | undefined = activateWorkspaceId.value): PublicKnowledgePart[] {
  const parts: PublicKnowledgePart[] = [];
  if (overblastScopeCovers(cid, PERSONA_WRITE_SCOPE)) parts.push("persona");
  if (overblastScopeCovers(cid, BUSINESS_WRITE_SCOPE)) parts.push("business");
  return parts;
}

/** The worker's sentence, unchanged, the rule `state/comms-inbox.ts::sentence` keeps. */
function raised(err: unknown): Error {
  if (err instanceof OverblastApiError) return new Error(err.message);
  return err instanceof Error ? err : new Error(String(err));
}

function workspace(): string {
  const cid = activateWorkspaceId.value;
  if (!cid) throw new Error("No workspace is connected here.");
  return cid;
}

export function createPublicKnowledgeBridge(): PublicKnowledgeBridge {
  return {
    parts: () => writableParts(),

    async read(part) {
      try {
        return await readKnowledge(relayOrigin(), await overblastSessionJwt(), workspace(), part);
      } catch (err) {
        throw raised(err);
      }
    },

    /**
     * THE QUESTION, with the diff in front of the person. `askOnce`: the same queue as every other
     * question, and no "always" (`ApprovalsModal.vue` draws `args.diff` as a diff, not as JSON).
     */
    async askApply({ part, diff, summary }) {
      return askOnce({
        name: "public_knowledge_edit",
        args: {
          document: part === "persona" ? "Public agent: persona" : "Public agent: business information",
          summary,
          diff,
        },
      });
    },

    async write(part, text) {
      try {
        return await writeKnowledge(relayOrigin(), await overblastSessionJwt(), workspace(), part, text);
      } catch (err) {
        throw raised(err);
      }
    },
  };
}

/** The tools for the current person, or none. Exported for the test. */
export function buildPublicKnowledgeTools(bridge: PublicKnowledgeBridge = createPublicKnowledgeBridge()): Tool[] {
  return publicKnowledgeTools(bridge);
}

/**
 * Keep the agent's table in step with the workspace and the person's scopes, for the life of the app.
 * Through `setExtraToolSource`, never `setExtraTools` (runtime/extra-tools.ts).
 */
export function installPublicKnowledgeTools(runtime: unknown, bridge: PublicKnowledgeBridge = createPublicKnowledgeBridge()): () => void {
  const host = runtime as { setExtraTools?: (tools: Tool[]) => unknown } | null;
  if (!host || typeof host.setExtraTools !== "function") return () => {};
  const stopClaims = watch(
    activateWorkspaceId,
    (cid) => {
      if (cid) void ensureWorkspaceClaims();
    },
    { immediate: true },
  );
  const stopTools = watch(
    [activateWorkspaceId, overblastClaims],
    () => setExtraToolSource(runtime, "public-knowledge", buildPublicKnowledgeTools(bridge)),
    { immediate: true },
  );
  return () => {
    stopClaims();
    stopTools();
  };
}
