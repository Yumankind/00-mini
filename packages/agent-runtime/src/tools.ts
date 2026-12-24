/**
 * THE TWO TOOL SETS, and the boundary between them.
 *
 * `fullTools()` is the agent you own: your workspace, your shell, your memory, your repos.
 * `lightTools()` is the agent on someone else's website: read-only, inside ONE conversation's
 * folder, plus `read_public` — which is the only thing it can see of the operator's workspace
 *.
 *
 */
import type { AgentFs } from "@00/agent-fs";
import type { NetworkPolicy, SecretsAccess, Tool } from "./api.js";
import { createWorkspaceIndex, type WorkspaceIndex } from "./retrieval/workspace-index.js";
import {
  SeenFiles,
  copyTool,
  deleteTool,
  editTool,
  findTool,
  grepTool,
  lsTool,
  moveTool,
  readTool,
  statTool,
  writeTool,
} from "./tools-fs.js";
import { gitTools, type GitOps } from "./tools-git.js";
import { rememberTool } from "./tools-memory.js";
import { httpGetTool, httpPostTool } from "./tools-net.js";
import { finishOnboardingTool } from "./tools-onboarding.js";
import { searchWorkspaceTool } from "./tools-search.js";
import { listSecretsTool } from "./tools-secrets.js";
import { bashTool, type Shell } from "./tools-shell.js";
import { overblastTaskTool, type TaskToolOptions } from "./tools-tasks.js";

export interface FullToolsOptions {
  /**
   * The shell, when this host HAS one. Absent (or a `Shell` whose `available` is false) means no
   * `bash` tool at all — see the box above.
   */
  shell?: Shell;
  /** Absent = no git tools at all, rather than five tools that fail. */
  git?: GitOps;
  /** Share it with the runtime so a new session starts with a clean read-before-overwrite guard. */
  seen?: SeenFiles;
  /**
   * Retrieval. Pass the index the host also feeds `file_changed` to; pass `false` for no
   * `search_workspace` at all. Absent builds one over `workspace`, because an agent that cannot
   * search its own memory is the gap this closed (B14) and a default of "off" would leave it open.
   */
  index?: WorkspaceIndex | false;
  /** The filesystem the default index walks. Ignored when `index` is given. */
  fs?: AgentFs;
  /** Where `search_workspace` looks; the agent's sandbox by default. */
  workspace?: string;
  /** Wire the vault and `list_secrets` appears. Values are still resolved by the loop, not here. */
  secrets?: SecretsAccess;
  /**
   * Wire a policy (even an empty one) and `http_get` AND `http_post` appear. Absent = no network
   * tools at all. The two arrive together deliberately: they share the policy object, and a host
   * that registered only the reader would be a host whose agent can be asked to send and has to say
   * it cannot — while a host that registered only the sender would have no way to read the answer.
   * What each of them may reach is the policy's business (`allow` and `allowPost`), not the table's.
   */
  network?: NetworkPolicy;
  /** For a test, or a host whose fetch is not the global one. Only used with `network`. */
  fetch?: typeof globalThis.fetch;
  /** `false` leaves `finish_onboarding` out; it is on by default, and harmless once setup is done. */
  onboarding?: boolean;
  /**
   * Wire WHO THE AGENT IS and `overblast_task` appears — the engine's task tool, over this agent's own
   * `workspace/tasks/` folders (`tools-tasks.ts`, `tasks-store.ts`).
   *
   * It is opt-in for the same reason `git` and `secrets` are: the identity is not this package's to
   * invent. `assignedToId` on a task is the agent's own profile id, so a tool built without one could
   * not tell its own work from the person's — and "unassigned means a human does it" would then quietly
   * become "unassigned means nobody knows".
   */
  tasks?: TaskToolOptions;
  now?: () => Date;
}

export function fullTools(opts: FullToolsOptions = {}): Tool[] {
  const seen = opts.seen ?? new SeenFiles();
  const shell = opts.shell;
  const index =
    opts.index === false
      ? null
      : (opts.index ?? (opts.fs ? createWorkspaceIndex(opts.fs, { root: opts.workspace ?? "workspace" }) : null));
  return [
    readTool(seen),
    writeTool(seen),
    editTool(seen),
    lsTool(),
    grepTool(),
    findTool(),
    statTool(),
    deleteTool(),
    moveTool(),
    copyTool(),
    ...(shell?.available ? [bashTool(shell)] : []),
    rememberTool({ now: opts.now }),
    ...(opts.tasks ? [overblastTaskTool({ ...(opts.now ? { now: opts.now } : {}), ...opts.tasks })] : []),
    ...(index ? [searchWorkspaceTool(index)] : []),
    ...(opts.secrets ? [listSecretsTool()] : []),
    ...(opts.network
      ? [
          httpGetTool({ policy: opts.network, ...(opts.fetch ? { fetch: opts.fetch } : {}) }),
          httpPostTool({ policy: opts.network, ...(opts.fetch ? { fetch: opts.fetch } : {}) }),
        ]
      : []),
    ...(opts.onboarding === false ? [] : [finishOnboardingTool()]),
    ...(opts.git ? gitTools(opts.git) : []),
  ];
}

/**
 * The light table lives in `tools-light.ts` since 2026-09-23, so a host that needs ONLY it (the
 * website embed's lazy brain) can import it without naming this module — whose imports reach the
 * shell, the network, git, the vault's names and the task store. Re-exported here so every existing
 * caller keeps its import.
 */
export { LIGHT_TOOL_NAMES, lightTools, type LightToolsOptions } from "./tools-light.js";
