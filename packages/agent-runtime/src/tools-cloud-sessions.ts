/**
 * HANDING LONG WORK TO A CLOUD SESSION, from 00 Mini.
 *
 * The Mac's session burst (`apps/00d/src/burst.ts`), from a tab: the agent goes to a box in the
 * workspace's cloud for ONE task, keeps working here meanwhile, and the result merges home (files,
 * memory, the cloud's session transcript). Billed to the workspace's hours; a member needs
 * `cloud.burst`, the owner grants it. The wire is the worker's app-surface lease twins,
 * the bundle is the engine's v2 session format (`@00/agent-fs` `exportSessionBundle`).
 *
 * Two tools, the app holding the wire (`apps/infinite/src/runtime/cloud-sessions-bridge.ts`):
 *
 *   cloud_session_start   ASKS the person first (what goes, where it runs, that it costs hours), every
 *                         time and never remembered, then opens the run.
 *   cloud_session_status  reads the runs this browser started, and what came home.
 *
 * Neither exists unless the build carries cloud sessions (`VITE_MINI_CLOUD_SESSIONS`, dark, as the
 * Mac's `cloudAgents` is) and a workspace is connected.
 */
import type { Tool } from "./api.js";

/** One run, as this browser knows it. `status` is the worker's lease status, or a local word. */
export interface CloudRunView {
  leaseId: string;
  prompt: string;
  paths: string[];
  since: string;
  /** pending | running | done | failed | aborted | reclaimed, and `landed` once merged home. */
  status: string;
  /** What the merge applied, or the worker's reason for an end that was not `done`. */
  detail?: string;
}

/** What the person is asked before a run starts. */
export interface CloudRunRequest {
  prompt: string;
  paths: string[];
}

export interface CloudSessionsBridge {
  /** Ask the person. True is a yes and nothing else is. */
  askStart(request: CloudRunRequest): Promise<boolean>;
  /** Open the lease, upload, start. Throws the worker's sentence (no plan, no hours, no grant…). */
  start(request: CloudRunRequest): Promise<{ leaseId: string }>;
  /** The runs this browser started, newest first. */
  list(): Promise<CloudRunView[]>;
}

async function answering(run: () => Promise<string>): Promise<{ output: string; isError?: boolean }> {
  try {
    return { output: await run() };
  } catch (err) {
    return { output: err instanceof Error ? err.message : String(err), isError: true };
  }
}

function pathsArg(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  return value.filter((p): p is string => typeof p === "string" && p.trim().length > 0).map((p) => p.trim().replace(/^\/+|\/+$/g, ""));
}

export function cloudSessionStartTool(bridge: CloudSessionsBridge): Tool {
  return {
    tier: "safe",
    schema: {
      name: "cloud_session_start",
      description:
        "Hand ONE long task to a cloud session: a copy of you (identity, memory, skills, and the " +
        "workspace folders you name) runs it on the connected workspace's cloud, on its hours, while " +
        "you keep working here; the result merges back into this agent when it is done. The person " +
        "is asked first and only their yes starts it. Use it for work that takes long or needs to keep " +
        "going with this tab closed. Folders that are git repositories cannot travel from a browser.",
      parameters: {
        type: "object",
        properties: {
          prompt: { type: "string", description: "The task, complete and self-contained: the copy cannot ask you anything." },
          paths: { type: "array", items: { type: "string" }, description: "Workspace folders to take along, e.g. projects/site." },
        },
        required: ["prompt"],
      },
    },
    async run(args) {
      return answering(async () => {
        const prompt = typeof args.prompt === "string" ? args.prompt.trim() : "";
        if (!prompt) return JSON.stringify({ started: false, reason: "a cloud session needs the task, as prompt" });
        const request = { prompt, paths: pathsArg(args.paths) };
        if (!(await bridge.askStart(request))) return JSON.stringify({ started: false, reason: "declined" });
        const { leaseId } = await bridge.start(request);
        return JSON.stringify({
          started: true,
          leaseId,
          comesBack: "the result merges into this agent while this tab is open; cloud_session_status shows where it is",
        });
      });
    },
  };
}

export function cloudSessionStatusTool(bridge: CloudSessionsBridge): Tool {
  return {
    tier: "safe",
    schema: {
      name: "cloud_session_status",
      description:
        "The cloud sessions this browser started: which are still running, which came home (and what " +
        "merged), and which ended without a result, with the reason.",
      parameters: { type: "object", properties: {} },
    },
    async run() {
      return answering(async () => {
        const runs = await bridge.list();
        return runs.length ? JSON.stringify(runs) : "No cloud sessions from this browser yet.";
      });
    },
  };
}

export function cloudSessionTools(bridge: CloudSessionsBridge): Tool[] {
  return [cloudSessionStartTool(bridge), cloudSessionStatusTool(bridge)];
}

export const CLOUD_SESSION_TOOL_NAMES = ["cloud_session_start", "cloud_session_status"] as const;
