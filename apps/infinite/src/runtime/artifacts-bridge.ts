/**
 * THE ARTIFACT TOOLS' APP HALF: the wire through
 * `state/artifacts.ts`, and the gate that decides the tools exist.
 *
 * They exist only while `artifactsGate` is `ready`: signed in, a workspace selected, and that
 * workspace's worker answering the artifacts config read (a 404 is the feature dark). A registered tool
 * is a claim of ability, so a Mini with no workspace, or on a worker without the feature, never sees
 * them. 00 Mini for websites never reaches this file: the embed builds its table from the light
 * runtime and its allow-list forbids every `artifact_*` name (test/embed/tool-allowlist.test.ts).
 */
import { watch } from "vue";
import { artifactTools, type ArtifactsBridge, type Tool } from "@00/agent-runtime";
import { activateWorkspaceId } from "../state/activate-brain.js";
import {
  artifactsCanvasOn,
  artifactsEditingOn,
  artifactsGate,
  pullIntoWorkspace,
  readThreads,
  refreshArtifactList,
  refreshArtifactsGate,
  replyInThread,
  shareFromWorkspace,
  updateFromWorkspace,
} from "../state/artifacts.js";
import { overblastSignedIn } from "../state/overblast-account.js";
import { setExtraToolSource } from "./extra-tools.js";

export function createArtifactsBridge(): ArtifactsBridge {
  return {
    share: (req) => shareFromWorkspace(req),
    update: (req) => updateFromWorkspace(req),
    comments: (req) => readThreads(req.id, req.state),
    reply: (req) => replyInThread(req),
    pull: (req) => pullIntoWorkspace(req),
  };
}

/** Keep the table in step with the gate, through `setExtraToolSource` (runtime/extra-tools.ts). */
export function installArtifactTools(runtime: unknown, bridge: ArtifactsBridge = createArtifactsBridge()): () => void {
  const host = runtime as { setExtraTools?: (tools: Tool[]) => unknown } | null;
  if (!host || typeof host.setExtraTools !== "function") return () => {};
  // The config is re-read whenever the workspace or the sign-in changes; the list follows it.
  const stopConfig = watch(
    [activateWorkspaceId, overblastSignedIn],
    () => void refreshArtifactsGate().then(() => refreshArtifactList().catch(() => undefined)),
    { immediate: true },
  );
  // Rebuilt when live editing flips: `as: "document"`, the merge wording and live pulls are
  // offered only while the workspace's config says editing is on; `as: "canvas"` only while it lists
  // `canvas` as creatable.
  const stopTools = watch(
    [artifactsGate, artifactsEditingOn, artifactsCanvasOn],
    ([gate, editing, canvas]) => setExtraToolSource(runtime, "artifacts", gate === "ready" ? artifactTools(bridge, { editing, canvas }) : []),
    { immediate: true },
  );
  return () => {
    stopConfig();
    stopTools();
  };
}
