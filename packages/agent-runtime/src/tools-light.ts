/**
 * THE LIGHT TABLE, in a module of its own.
 *
 * `lightTools()` is the agent on someone else's website: read-only, inside ONE conversation's
 * folder, plus `read_public`. It used to live in `tools.ts` beside `fullTools()`, and that file's
 * imports reach the shell, the network, git, the vault's names and the task store. Tree-shaking kept
 * those out of the embed's `m/brain.js`, but nothing would have noticed the day it stopped doing so.
 * So the table moved here, and this module imports `tools-fs.ts` and nothing else from the package.
 *
 * The embed imports it through `@00/agent-runtime/light` (`light.ts`), and
 * `apps/infinite/test/embed/runtime-import-graph.test.ts` walks that import graph and fails if a
 * full-tool module becomes reachable from it.
 *
 * The list stays a SECURITY-CRITICAL ALLOWLIST, in the engine's words (light-tools.ts): never add
 * shell, write, memory, git, secrets or anything that reaches another conversation.
 */
import type { Tool } from "./api.js";
import { findTool, grepTool, lsTool, readPublicTool, readTool } from "./tools-fs.js";

export interface LightToolsOptions {
  /** Where `workspace/public/` lives; only a test moves it. */
  publicDir?: string;
}

export function lightTools(opts: LightToolsOptions = {}): Tool[] {
  return [readTool(), lsTool(), grepTool(), findTool(), readPublicTool(opts.publicDir)];
}

/** The light allowlist as NAMES, so a caller can assert on it without building the tools. */
export const LIGHT_TOOL_NAMES = ["read", "ls", "grep", "find", "read_public"] as const;
