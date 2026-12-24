/**
 * What the rest of the app — and `runtime/bootstrap.ts` — reaches for.
 *
 * ONE LINE FOR THE BOOTSTRAP. The engine's full agent gets a real shell; in a browser tab that shell
 * is `BuiltinShell`, and wiring it is a single argument to `fullTools`:
 *
 *     const tools: Tool[] = fullTools({ shell: createBrowserShell(fs) });
 *
 */
import type { AgentFs, GitRemote } from "@00/agent-fs";
import { BuiltinShell, browserLabel, type BuiltinShellOptions } from "./shell.js";
import { createPowerGit } from "./git-bridge.js";

export {
  BuiltinShell,
  DEV_NULL,
  GIT_REMOTE_LINE,
  NO_NODE_LINE,
  NO_PUBLISH_LINE,
  browserLabel,
  expandSet,
  lsLong,
  parse,
  rangeToNumbers,
  strftime,
  tokenize,
} from "./shell.js";
export type {
  ExecResult,
  ShellGit,
  BuiltinShellOptions,
  OutputSink,
  ParsedCommand,
  ParsedStage,
  PublishDoor,
  PublishResult,
  Token,
} from "./shell.js";
export { GIT_UNAVAILABLE, UNSTAGE_UNAVAILABLE, createPowerGit, gitUsable } from "./git-bridge.js";
export type { PowerGit, PowerGitOptions, RepoCommit, RepoStatus } from "./git-bridge.js";
export { MAX_INLINE_BYTES, buildPortPreview, buildPreview, toBase64 } from "./preview.js";
export type { PreviewBuild } from "./preview.js";
/** `bundle` — esbuild over this same filesystem, the one build step a tab has. */
export { bundleProject, esbuildWasmUrl, loadBundler, stopBundler } from "./bundler.js";
export type { BundleOptions, BundleResult } from "./bundler.js";
export {
  DEFAULT_TIMEOUT_MS,
  NO_PACKAGES_LINE,
  STALE_BUILD_LINE,
  WORKER_FAILED_LINE,
  answerFs,
  buildChunkUrls,
  runScript,
  snapshotFolder,
  workerErrorLine,
} from "./js-runner.js";
export type { ChunkFetch, RunScriptOptions, RunScriptResult, Snapshot, WorkerErrorDetail } from "./js-runner.js";
/** The Worker a process becomes, and the in-process twin the node suite drives it with. */
export { createBrowserNodeWorker, createInlineNodeWorker, serveNodeProcess } from "./node-runtime-worker.js";
export type { BootMessage, SyncCallable } from "./node-runtime-worker.js";
export {
  DEFAULT_SERVE_PORT,
  FILES_ROOT,
  PortInUseError,
  answerBridgeMessage,
  folderHandler,
  handleVirtualRequest,
  installServiceWorkerBridge,
  listPorts,
  onPortsChanged,
  portUrl,
  registerPort,
  resetPorts,
  serveFolder,
  setWorkspaceFs,
  unregister,
} from "./virtual-ports.js";
export type { PortEntry, PortHandler, VirtualRequest, VirtualResponse } from "./virtual-ports.js";
export { INDENT, changedUnderneath, gutter, indent, lineCount } from "./editor.js";
export type { EditState } from "./editor.js";

/**
 * The shell the agent's `bash` runs in, with git behind its `git` subcommand.
 *
 * NO NETWORK BY DEFAULT. A script the AGENT starts reaches no host at all unless a caller passes the
 * person's own allow list here — the terminal does (`src/state/terminal.ts`), and until the bootstrap
 * does too, `fetch` inside a script the agent wrote refuses by host name. That direction is the safe
 * one: the agent's `http_get` already asks before it dials, and a script is not a place to lose that.
 */
export function createBrowserShell(
  fs: AgentFs,
  opts: Pick<BuiltinShellOptions, "network" | "npm" | "agent" | "publish" | "macRun"> & {
    gitRemote?: () => GitRemote | null;
  } = {},
): BuiltinShell {
  const { gitRemote, ...rest } = opts;
  return new BuiltinShell(fs, {
    git: createPowerGit(fs, "workspace", gitRemote ? { remote: gitRemote } : {}),
    // `uname` answers with the host and the browser it is in, and this is the only place that knows
    // which browser that is. Read once per shell rather than stored anywhere: it is a label, not a
    // fingerprint we keep.
    browser: browserLabel(typeof navigator === "undefined" ? null : navigator.userAgent),
    ...rest,
  });
}
