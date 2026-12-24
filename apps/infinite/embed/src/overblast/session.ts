/**
 * ONE CALL, AND THE LINKED SITE HAS ITS WORKSPACE (§OB2, §OB3, §OB3b, §OB4).
 *
 * The loader knows four things and should not have to know a fifth: the app's id, how to sign as
 * this device, what the card said, and what the owner allowed. It hands them here and gets back the
 * brain, the extra tools, the line the prompt gains and the thing that writes the conversation into
 * the workspace's inbox. Everything in this folder is behind this one function, so `e.js` carries a
 * seam and a type and not a single byte of the four doors.
 *
 * ── WHAT IS DECIDED HERE, AND NOWHERE ELSE ────────────────────────────────────────────────────
 *
 *   · A DEAD LINK IS AN EMPTY SESSION. `linked: false` on the card, or `capabilities.workspace` off
 *     in the owner's document, and nothing is built: no provider, no tools, no transcript. Level 0
 *     is not a fallback here, it is what the site already is.
 *   · THE TWO ANSWERS ARE SEPARATE. The card says which doors THIS worker serves and the document
 *     says which the OWNER wants; a tool is registered only where both agree, which is what lets a
 *     newer embed meet an older worker without calling a route that answers 404.
 *   · THE TASKS NEED BOTH AND THEN SOME. `overblast.tasks` false means the workspace publishes no
 *     public form, and `capabilities.tasks` false means the owner does not want them taken here.
 */

import type { Tool } from "@00/agent-runtime";
import type { ModelProvider } from "@00/agent-models";
import type { OverblastCard } from "../registry/client.js";
import { createOverblastEmbedProvider } from "./provider.js";
import { buildWorkspaceTools, fetchWorkspaceTools, workspacePromptLine } from "./tools.js";
import { createTranscriptPoster, createTurnJoiner, type TurnJoiner } from "./transcript.js";
import type { WorkspaceDoor, WorkspaceRefusal } from "./wire.js";
import { createSuggester, type SuggestStorage } from "./suggest.js";
import { createHinter, type HintPage } from "./hints.js";
import { pagePromptLine } from "../prompts/engage.js";

export interface OpenWorkspaceOptions {
  door: WorkspaceDoor;
  /** The app card's `overblast` block, read afresh by the caller on every open of the panel. */
  card: OverblastCard;
  /** The owner's two answers (`site-config.ts`). */
  capabilities: { workspace: boolean; tasks: boolean };
  /** Where the visitor is standing, read per turn: a `page_open` moves them mid-conversation. */
  page?: () => string | undefined;
  /** Every refusal from any of the four doors, with the sentence the visitor should read. */
  onRefusal?: (refusal: WorkspaceRefusal) => void;
  /** A device older than the challenge proves one (`provider.ts`, `device_unverified`). */
  verify?: () => Promise<boolean>;
  now?: () => number;
  turnId?: () => string;
  /** Where the per-page questions are kept for the tab; `sessionStorage` when absent. */
  suggestStorage?: SuggestStorage | null;
  /** This page's origin, the only one a freshness hint may name (`hints.ts`); `location.origin` when absent. */
  origin?: string;
}

export interface WorkspaceSession {
  /** The workspace brain, or null where the card says this host has none to forward to. */
  provider: ModelProvider | null;
  /** The knowledge and task tools, already filtered by both answers. Empty is a normal outcome. */
  tools: Tool[];
  /** The one paragraph the light agent's prompt gains, or "" when there is nothing to say. */
  promptLine: string;
  /** Where each exchange goes (§OB4). Its `flush` is the visit ending with a question in flight. */
  turns: TurnJoiner;
  /**
   * QUESTIONS FOR THE PAGE NOW SHOWING, or null where the card says this host makes
   * none. `[]` means "none for this page": the caller then shows the general starters.
   */
  suggest: ((path: string, doc: Document) => Promise<string[]>) | null;
  /**
   * "THIS PUBLIC PAGE CHANGED" (2026-09-28, `hints.ts`): tell the workspace which pages this browser's
   * refresh found changed, as a URL and a hash, never the text. Null where the host serves no visitor door.
   */
  hint?: ((pages: HintPage[]) => Promise<number>) | null;
}

/** The empty answer: a site that is not linked, or an owner who turned the workspace off. */
function noSession(): WorkspaceSession {
  return { provider: null, tools: [], promptLine: "", turns: createTurnJoiner({ poster: { post: async () => ({ ok: true }) } }), suggest: null, hint: null };
}

export async function openWorkspace(opts: OpenWorkspaceOptions): Promise<WorkspaceSession> {
  if (!opts.card.linked || !opts.capabilities.workspace) return noSession();

  const knowledge = opts.card.knowledge;
  const tasks = opts.card.tasks && opts.capabilities.tasks;
  const specs = knowledge || tasks ? await fetchWorkspaceTools(opts.door) : [];
  const tools = buildWorkspaceTools(specs, {
    door: opts.door,
    knowledge,
    tasks,
    ...(opts.onRefusal ? { onRefusal: opts.onRefusal } : {}),
  });

  const provider = opts.card.brain
    ? createOverblastEmbedProvider({
        door: opts.door,
        brainReady: () => opts.card.brain,
        ...(opts.onRefusal ? { onRefusal: opts.onRefusal } : {}),
        ...(opts.verify ? { verify: opts.verify } : {}),
      })
    : null;

  const poster = createTranscriptPoster({
    door: opts.door,
    ...(opts.now ? { now: opts.now } : {}),
    ...(opts.turnId ? { turnId: opts.turnId } : {}),
  });
  const turns = createTurnJoiner({
    poster,
    ...(opts.page ? { page: opts.page } : {}),
    ...(opts.onRefusal ? { onRefusal: opts.onRefusal } : {}),
  });

  const toolLine = tools.length ? workspacePromptLine(tools.some((tool) => tool.schema.name === "create_todo")) : "";
  return {
    provider,
    tools,
    // A GETTER, read per turn by the loader's `systemContext`: the page prompt's line (`prompts/engage.ts`)
    // joins the tools' line once the bubble has been shown, and not a turn before.
    get promptLine() {
      return [toolLine, pagePromptLine()].filter(Boolean).join("\n");
    },
    turns,
    suggest: opts.card.suggestions
      ? createSuggester(opts.door, opts.suggestStorage === undefined ? (typeof sessionStorage === "undefined" ? null : sessionStorage) : opts.suggestStorage).forPage
      : null,
    hint: opts.card.visitor ? createHinter(opts.door, opts.origin ?? (typeof location === "undefined" ? "" : location.origin)) : null,
  };
}
