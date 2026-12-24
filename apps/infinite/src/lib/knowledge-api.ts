/**
 * THE PUBLIC AGENT'S TWO DOCUMENTS, as the worker serves them.
 *
 * The same doors the Mac's knowledge sync uses (`apps/00d/src/overblast-client.ts`,
 * `getSystemPrompt` / `putSystemPrompt` / `getBusinessInfo` / `putBusinessInfo`), on the `/v1` mount
 * with the SESSION JWT, where `requireScope` checks the person's own scopes on every call:
 *
 *   GET  /v1/auto-reply/computers/:cid/system-prompt          auto-reply:read      → {content}
 *   PUT  /v1/auto-reply/computers/:cid/system-prompt          auto-reply:manage    raw text, 50 KB
 *   GET  /v1/auto-reply/computers/:cid/business-info?raw=1    business-data:read   → {content}
 *   PUT  /v1/auto-reply/computers/:cid/business-info          business-data:update raw text, 100 KB,
 *                                                                                  versioned (50 kept)
 *
 * `?raw=1` on the business read is load-bearing, for the Mac's reason: without it the worker rewrites
 * `kb://` references into signed URLs that expire, and the PUT refuses a document carrying them. A
 * read-edit-write through the rendered form would be a 400 no retry could clear.
 */
import { call } from "./overblast-api.js";
import type { PublicKnowledgePart } from "@00/agent-runtime";

function docPath(cid: string, part: PublicKnowledgePart): string {
  const base = `/v1/auto-reply/computers/${encodeURIComponent(cid)}`;
  return part === "persona" ? `${base}/system-prompt` : `${base}/business-info`;
}

/** The document as stored, or "" when there is none. */
export async function readKnowledge(origin: string, jwt: string, cid: string, part: PublicKnowledgePart): Promise<string> {
  const path = part === "business" ? `${docPath(cid, part)}?raw=1` : docPath(cid, part);
  const body = (await call(origin, path, { bearer: jwt })) as { content?: unknown } | null;
  return typeof body?.content === "string" ? body.content : "";
}

/** Replace the document. The business answer carries the new version number. */
export async function writeKnowledge(
  origin: string,
  jwt: string,
  cid: string,
  part: PublicKnowledgePart,
  text: string,
): Promise<{ version?: number }> {
  const body = (await call(origin, docPath(cid, part), { method: "PUT", bearer: jwt, text })) as { version?: unknown } | null;
  return typeof body?.version === "number" ? { version: body.version } : {};
}
