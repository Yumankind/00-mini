/**
 * THE RULE, in the order it is applied — the first line that matches wins:
 *
 * Pure: same context in, same class out, no clock, no I/O, nothing remembered between calls.
 */
import type { ModelClass } from "@00/agent-models";

/**
 * Longer than this and the first call is planning, not a question.
 *
 * 280 characters is a deliberate borrow: it is the length at which people stop asking and start
 * describing, and it comfortably holds every question the embed was built for ("where do I change my
 * password", "do you ship to Portugal"). It is not tuned against a corpus and does not pretend to
 * be; it is the one number in this file, and it is stated so it can be argued with.
 */
export const SHORT_PROMPT_CHARS = 280;

/**
 * The first five are `LIGHT_TOOL_NAMES` from tools.ts, this package's security-critical allowlist.
 * The rest are the embed's site and page tools, which live in `apps/infinite/embed` and so
 * cannot be imported here; they are listed by name because the contract lists them by name, and
 * because the alternative — a prefix match on `site_`/`page_` — would silently admit whatever the
 * embed adds next. `send_to_owner` is deliberately absent: it is the one tool in that table that
 * leaves the page, and it is `confirm`-tier for the same reason.
 *
 * An unknown name is NOT read-only. A tool this list has never heard of is treated as more than a
 * read, which errs towards the stronger brain — the safe direction (see the module note).
 */
export const READ_ONLY_TOOL_NAMES: readonly string[] = [
  "read",
  "ls",
  "grep",
  "find",
  "read_public",
  // Added with the tool round of 2026-09-10 (B9, B14). Both only look: `stat` answers "does this
  // exist and how big is it", `search_workspace` ranks passages the agent has already written.
  // `list_secrets`, `http_get` and the four mutating file tools are deliberately NOT here — one
  // reads the vault's shape, one leaves the page, and the rest change the disk.
  "stat",
  "search_workspace",
  "site_pages",
  "site_search",
  "site_grep",
  "site_crawl",
  "page_current",
  "page_open",
  "page_scroll_to",
  "page_highlight",
  "page_describe",
];

export function isReadOnlyTool(name: string): boolean {
  return READ_ONLY_TOOL_NAMES.includes(name);
}

/** Everything the rule above needs, and nothing the loop does not already hold. */
export interface BrainCallContext {
  /** Which model call of THIS run is about to be made; 1 is the first. */
  step: number;
  /** True when the last thing in the transcript is a tool result. */
  afterToolResult: boolean;
  /** The tool names actually registered for this run, after `RunOptions.tools` filtering. */
  toolNames: readonly string[];
  /** The person's prompt, in characters. */
  promptChars: number;
  /** `full` is the agent you own, `light` is the agent on someone else's website. */
  trust: "full" | "light";
}

/** The rule stated above, and nothing else. */
export function classifyCall(ctx: BrainCallContext): ModelClass {
  if (ctx.trust === "light" && ctx.toolNames.every(isReadOnlyTool)) return "small";
  if (ctx.afterToolResult) return "strong";
  if (ctx.step <= 1) return ctx.toolNames.length > 0 || ctx.promptChars > SHORT_PROMPT_CHARS ? "strong" : "small";
  return "strong";
}
