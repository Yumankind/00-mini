/**
 * THE CLOUD-SESSION TOOLS' APP HALF: the person, the wire through
 * `state/cloud-sessions.ts`, and the gate that decides the tools exist.
 *
 * They exist only while `cloudSessionsGate` is `ready`: the build carries cloud sessions
 * (`VITE_MINI_CLOUD_SESSIONS=on`, dark by default like the Mac's `cloudAgents`) AND a workspace is
 * connected. A registered tool is a claim of ability (the A5 rule), so an agent in a build without
 * them never sees them. The plan, the hours and `cloud.burst` are the worker's to answer, in its own
 * words, when the run is opened.
 *
 * The start is asked about ONCE, every time (`askOnce`): what goes, where it runs, what it costs.
 */
import { watch } from "vue";
import { cloudSessionTools, type CloudRunView, type CloudSessionsBridge, type Tool } from "@00/agent-runtime";
import { askOnce } from "../state/approvals.js";
import { cloudRuns, cloudSessionsGate, startCloudRun } from "../state/cloud-sessions.js";
import { activateWorkspaceName } from "../state/activate-brain.js";
import { setExtraToolSource } from "./extra-tools.js";

export function createCloudSessionsBridge(): CloudSessionsBridge {
  return {
    async askStart({ prompt, paths }) {
      return askOnce({
        name: "cloud_session_start",
        args: {
          task: prompt,
          travels: ["the agent itself (identity, memory, skills)", ...paths.map((p) => `workspace/${p}`)].join(", "),
          runsOn: `${activateWorkspaceName.value || "the connected workspace"}'s cloud, billed to its hours`,
          comesBack: "merged into this agent while this tab is open",
        },
      });
    },
    async start(request) {
      const run = await startCloudRun(request);
      return { leaseId: run.leaseId };
    },
    async list(): Promise<CloudRunView[]> {
      return cloudRuns.value.map((r) => ({
        leaseId: r.leaseId,
        prompt: r.prompt,
        paths: r.paths,
        since: r.since,
        status: r.status,
        ...(r.detail ? { detail: r.detail } : {}),
      }));
    },
  };
}

export function buildCloudSessionTools(bridge: CloudSessionsBridge = createCloudSessionsBridge()): Tool[] {
  return cloudSessionTools(bridge);
}

/** Keep the table in step with the gate, through `setExtraToolSource` (runtime/extra-tools.ts). */
export function installCloudSessionTools(runtime: unknown, bridge: CloudSessionsBridge = createCloudSessionsBridge()): () => void {
  const host = runtime as { setExtraTools?: (tools: Tool[]) => unknown } | null;
  if (!host || typeof host.setExtraTools !== "function") return () => {};
  const tools = buildCloudSessionTools(bridge);
  return watch(cloudSessionsGate, (gate) => setExtraToolSource(runtime, "cloud-sessions", gate === "ready" ? tools : []), {
    immediate: true,
  });
}
