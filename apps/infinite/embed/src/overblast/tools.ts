/**
 * THE WORKSPACE'S OWN TOOLS, ON THE VISITOR'S SIDE (§OB3 knowledge, §OB3b tasks).
 *
 * ── WHY THE TABLE IS FETCHED AND NOT WRITTEN DOWN ─────────────────────────────────────────────
 *
 * §OB3: "The embed registers the two tools under those exact names and descriptions, so the model
 * sees the same vocabulary from either public agent." The names and the descriptions are the auto
 * reply agent's, they live in the worker beside the code that answers them, and the worker publishes
 * them at `GET /infinite/apps/:id/overblast/tools` precisely so that the embed never carries a
 * second copy. A copy here would be a second thing to keep in step, and the day it drifted the model
 * would be told one story and answered by another.
 *
 * Each row carries `kind`: `knowledge` or `tasks`, which is what lets the site's owner answer the
 * two capabilities separately (`capabilities.workspace`, `capabilities.tasks`).
 *
 * ── WHY TWO OF THEM ASK FIRST ─────────────────────────────────────────────────────────────────
 *
 * Everything in the site table is `safe` except `send_to_owner`, and the rule that makes it the
 * exception is that it LEAVES THE DEVICE. Filing a booking and changing one leave the device too,
 * and they leave it with the visitor's name on them, so `create_todo` and `edit_task` are `confirm`:
 * the panel shows the visitor what is about to be filed, in their own transcript, and nothing goes
 * until they press the button (`overblast/confirm.ts` draws that question; until 2026-10-15 nothing
 * did, and both were denied on every call). The reads are `safe` because reading a business's public
 * forms is what the website already does on a page.
 *
 * ── AND WHAT THE EMBED NEVER DOES WITH THE ANSWER ─────────────────────────────────────────────
 *
 */

import type { Tool } from "@00/agent-runtime";
import { asRefusal, callDoor, readDoor, refusalDetail, requestSentence, wordedForCustomers, type WorkspaceDoor, type WorkspaceRefusal } from "./wire.js";
import { isEmbedTool } from "../tools/allowlist.js";
import { aboutCall } from "./about.js";
import { isWorkspaceConfirmTool } from "./confirm.js";

export type WorkspaceToolKind = "knowledge" | "tasks";

/** One row of `GET …/overblast/tools`, re-typed: nothing is trusted by shape here either. */
export interface WorkspaceToolSpec {
  name: string;
  kind: WorkspaceToolKind;
  description: string;
  parameters: Record<string, unknown>;
}

/**
 * The ones that file something, and are therefore asked about first: the list and the card that asks
 * live in `overblast/confirm.ts`, which `brain-impl.ts` reads when the runtime asks.
 */
export { CONFIRM_WORKSPACE_TOOLS } from "./confirm.js";

const isRecord = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);

/** Re-type one published row. A row missing a name, a description or an object schema is dropped. */
export function toToolSpec(raw: unknown): WorkspaceToolSpec | null {
  if (!isRecord(raw)) return null;
  const name = typeof raw.name === "string" ? raw.name.slice(0, 64) : "";
  const description = typeof raw.description === "string" ? raw.description.slice(0, 2000) : "";
  const kind = raw.kind === "knowledge" || raw.kind === "tasks" ? raw.kind : null;
  if (!name || !description || !kind || !isRecord(raw.parameters)) return null;
  // A name the embed's allow-list does not carry is DROPPED, whatever the worker publishes: what a
  // stranger's page can do is decided in `tools/allowlist.ts`, not by the far end of a fetch.
  if (!isEmbedTool(name)) return null;
  return { name, kind, description, parameters: raw.parameters };
}

/**
 * The published table, or an empty one.
 *
 * An unlinked app answers `{ tools: [] }` rather than a refusal, and so does a worker that has never
 * heard of this route, so a caller can ask unconditionally and an empty answer always means the same
 * thing: this site has no workspace tools, and level 0 carries on.
 */
export async function fetchWorkspaceTools(door: WorkspaceDoor): Promise<WorkspaceToolSpec[]> {
  const answer = await readDoor(door, "/tools");
  if (answer.status !== 200 || !Array.isArray(answer.body.tools)) return [];
  return answer.body.tools.map(toToolSpec).filter((spec): spec is WorkspaceToolSpec => spec !== null);
}

/** A workspace tool, and what its question to the visitor says when it files something. */
export type WorkspaceTool = Tool & { about?: (args: Record<string, unknown>) => Promise<string | null> };

export interface WorkspaceToolOptions {
  door: WorkspaceDoor;
  /** `capabilities.workspace`: with it off the two knowledge tools are NOT REGISTERED (§OB3). */
  knowledge: boolean;
  /** `capabilities.tasks` and the card's `overblast.tasks`: both true, or no task tool exists. */
  tasks: boolean;
  /** Every refused call, so the panel can say the sentence once rather than per tool call. */
  onRefusal?: (refusal: WorkspaceRefusal) => void;
}

/**
 * What the model reads back from one tool call.
 *
 * The worker's own body, as JSON, because that is what the two knowledge tools answer to the auto
 * reply agent and what the five task doors answer to the website chat: one shape, one public agent,
 * whichever surface asked. A refusal is the visitor's sentence with `isError`, so the model says the
 * true thing rather than inventing a booking nobody took.
 */
function resultOf(kind: WorkspaceToolSpec["kind"], status: number, body: Record<string, unknown>, onRefusal?: (r: WorkspaceRefusal) => void): { output: string; isError?: boolean } {
  if (status === 200 || status === 201 || status === 204) return { output: JSON.stringify(body) };
  const refusal = asRefusal({ status, body }, "tools");
  onRefusal?.(refusal);
  if (kind !== "tasks") return { output: refusal.sentence, isError: true };
  // A request's refusal says what is wrong with the request (`requestSentence`), and the model also reads the detail
  // written for customers (which answer, which item, when it opens), to say it in the visitor's language.
  const said = requestSentence({ status, body });
  const detail = wordedForCustomers(body);
  return { output: detail && detail !== said ? `${said} (${detail})` : said, isError: true };
}

/**
 * The table, as the OWNER allowed it and as the WORKER published it.
 *
 * The same rule `buildSiteTools` follows: a capability that is off means the tool is never
 * registered, so the model cannot see it, cannot reach for it, and is never told about a door that
 * would refuse it.
 */
export function buildWorkspaceTools(specs: WorkspaceToolSpec[], opts: WorkspaceToolOptions): WorkspaceTool[] {
  const wanted = specs.filter((spec) => (spec.kind === "knowledge" ? opts.knowledge : opts.tasks));
  return wanted.map((spec) => ({
    schema: { name: spec.name, description: spec.description, parameters: spec.parameters },
    tier: isWorkspaceConfirmTool(spec.name) ? ("confirm" as const) : ("safe" as const),
    // What the visitor's yes is asked over (`about.ts`); the brain hands it to the question, the model never sees it.
    ...(isWorkspaceConfirmTool(spec.name) ? { about: (args: Record<string, unknown>) => aboutCall(opts.door, spec.name, args) } : {}),
    async run(args: Record<string, unknown>) {
      const answer = await callDoor(opts.door, "POST", `/tools/${encodeURIComponent(spec.name)}`, args ?? {});
      return resultOf(spec.kind, answer.status, answer.body, opts.onRefusal);
    },
  }));
}

/**
 * The one line the light agent's prompt gains on a linked site.
 *
 * ENGLISH, AND NOT A TRANSLATED STRING: this is prompt text, it joins `systemContext()`, which is
 * English throughout, and what language the ANSWER comes back in is settled there by
 * `answerLanguageLine()`. A translated prompt would be a second thing for a model to disagree with.
 *
 * It says what is now true and nothing more, plus the half a tool schema cannot carry: the business's
 * words outrank a page's when the two disagree, because a page is data and the workspace is the
 * business itself answering.
 */
export function workspacePromptLine(hasTasks: boolean): string {
  const base =
    "This site's owner has connected their business: read_business_info and search_kb_folders answer from the business's own information, and what they say outranks anything written on a page.";
  if (!hasTasks) return base;
  return `${base} You can also file a booking, an order or a request for the visitor through this business's own public forms. Ask them for what the form needs, and never fill an answer in for them.`;
}
