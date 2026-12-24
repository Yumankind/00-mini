/**
 * WHAT THIS PERSON MAY DO IN A WORKSPACE, as the worker itself wrote it into the session token.
 *
 * WHAT THIS IS FOR, AND WHAT IT IS NOT. The Mini uses it to decide which OWNER-ONLY tools and
 * switches to show: editing the public agent's knowledge (`auto-reply:manage`,
 * `business-data:update`) and the per-conversation auto-reply switch (`auto-reply:manage`). It is
 * never the authority. The token is decoded, not verified (this browser holds no key to verify it
 * with, and does not need one: the worker verifies it on every call). A tampered token here hides or
 * shows a button, and the worker still refuses the call.
 *
 */

/** One workspace's entry in the token, narrowed to what the Mini reads. */
export interface SessionWorkspaceClaim {
  scopes: string[];
  ownerId: string | null;
}

function base64UrlDecode(part: string): string {
  const padded = part.replace(/-/g, "+").replace(/_/g, "/").padEnd(Math.ceil(part.length / 4) * 4, "=");
  const binary = atob(padded);
  const bytes = Uint8Array.from(binary, (c) => c.charCodeAt(0));
  return new TextDecoder().decode(bytes);
}

/** The token's `computers` map, or an empty one for anything that does not read as a session token. */
export function sessionClaims(jwt: string): Record<string, SessionWorkspaceClaim> {
  const parts = jwt.split(".");
  if (parts.length !== 3) return {};
  let payload: unknown;
  try {
    payload = JSON.parse(base64UrlDecode(parts[1]!));
  } catch {
    return {};
  }
  const computers = (payload as { computers?: unknown })?.computers;
  if (!computers || typeof computers !== "object" || Array.isArray(computers)) return {};
  const out: Record<string, SessionWorkspaceClaim> = {};
  for (const [cid, raw] of Object.entries(computers as Record<string, unknown>)) {
    if (!raw || typeof raw !== "object") continue;
    const entry = raw as { scopes?: unknown; ownerId?: unknown };
    const scopes = Array.isArray(entry.scopes) ? entry.scopes.filter((s): s is string => typeof s === "string") : [];
    out[cid] = { scopes, ownerId: typeof entry.ownerId === "string" ? entry.ownerId : null };
  }
  return out;
}

/** The worker's `hasScope`, verbatim in behaviour. */
export function hasScope(scopes: readonly string[], required: string): boolean {
  if (scopes.includes(`-${required}`)) return false;
  const [parent] = required.split(":");
  if (parent !== required && scopes.includes(`-${parent}`)) return false;
  if (scopes.includes("*")) return true;
  if (scopes.includes(required)) return true;
  if (parent !== required && scopes.includes(parent!)) return true;
  return false;
}

/** Does the token grant `scope` on workspace `cid`? False for a workspace the token does not name. */
export function tokenCovers(jwt: string, cid: string, scope: string): boolean {
  const claim = sessionClaims(jwt)[cid];
  return claim ? hasScope(claim.scopes, scope) : false;
}

/** The two scopes the public agent's knowledge is written under (worker `auto-reply-settings.ts`). */
export const PERSONA_WRITE_SCOPE = "auto-reply:manage";
export const BUSINESS_WRITE_SCOPE = "business-data:update";
/** And the per-conversation auto-reply switch. */
export const AUTO_REPLY_SWITCH_SCOPE = "auto-reply:manage";
