/**
 * THE COMMS INBOX'S CALLS — every worker path the mode knocks on, and nothing that decides anything.
 *
 * Its own module for the reason `lib/overblast-api.ts` is one: the shapes are parsed in
 * `lib/comms-inbox.ts` with no network at all, the sequence is `state/comms-inbox.ts`, and what is
 * here is the table of addresses. It reuses that file's `call` so there is ONE reader of the
 * worker's `{error, code}` refusal body and one place `Content-Type` is spelled — a second fetch
 * wrapper would be a second thing to teach the next time the worker adds a field.
 *
 * ── EVERY CALL HERE CARRIES THE SESSION JWT ────────────────────────────────────────────────────
 *
 * ── AND EVERY ONE NAMES THE WORKSPACE IN THE QUERY ─────────────────────────────────────────────
 *
 * A session caller has no key binding, so `computerId` is how the worker learns which workspace the
 * request is about, and it verifies membership against the token's own `computers` map before
 * answering. It is a parameter and never a claim: naming a workspace this account does not reach is
 * a 403 and not a leak.
 */
import { call } from "./overblast-api.js";

/** `GET /v1/conversations?computerId=&limit=` — the unified list, every channel, newest first. */
export async function listConversations(origin: string, jwt: string, cid: string, limit = 200): Promise<unknown> {
  const query = `?computerId=${encodeURIComponent(cid)}&limit=${encodeURIComponent(String(limit))}`;
  return call(origin, `/v1/conversations${query}`, { bearer: jwt });
}

/**
 * `GET /v1/conversations/unread?computerId=` — the fallback, and only ever the fallback.
 *
 * The whole list answers `503 Conversation list is not available yet` for a workspace still on the
 * worker's legacy inbox fill, and the route's own comment explains that it refuses rather than
 * serving the unread rows as the list, because *"an inbox served as a list is indistinguishable, to
 * a client, from a workspace where every answered conversation has been deleted"*. That is exactly
 * right for a machine. For a PERSON standing in front of an empty screen it is worse than a partial
 * list clearly labelled as one, so this browser asks the narrower question the worker can still
 * answer and says out loud that it is only what is unread.
 */
export async function listUnreadConversations(origin: string, jwt: string, cid: string, limit = 200): Promise<unknown> {
  const query = `?computerId=${encodeURIComponent(cid)}&limit=${encodeURIComponent(String(limit))}`;
  return call(origin, `/v1/conversations/unread${query}`, { bearer: jwt });
}

/**
 * `GET /v1/conversations/changed?since=&computerId=` — what moved, read or not, since a watermark.
 *
 * `since` is REQUIRED by the route, deliberately and by name. The caller holds the cursor
 * (`cursorFor`) and never calls this without one.
 */
export async function changedConversations(
  origin: string,
  jwt: string,
  cid: string,
  since: string,
  limit = 200,
): Promise<unknown> {
  const query =
    `?computerId=${encodeURIComponent(cid)}` +
    `&since=${encodeURIComponent(since)}` +
    `&limit=${encodeURIComponent(String(limit))}`;
  return call(origin, `/v1/conversations/changed${query}`, { bearer: jwt });
}

/**
 * THE WEB CHAT TRANSCRIPT'S OWN DOOR: `GET /v1/w/webchat/conversations/:id/messages?computerId=`.
 *
 * A web chat row used to be read through the social proxy, which forwards what a PROVIDER holds for
 * a conversation and has no provider behind a conversation that happened on the workspace's own
 * website. The worker now serves the stored transcript to a session caller directly, behind the same
 * `computerId` membership check every other `/v1` call on this screen is behind.
 *
 * IT ANSWERS NEWEST FIRST: `{conversationId, messages, relativePosition, …}`, where `messages` holds
 * `getConversationMessages`' own elements in reverse. That is the order a page-by-page reader wants
 * and the opposite of the order a thread reads in, so `readThreadMessages` turns it round, and it is
 * written down in both places because a list that is nearly in the right order is the kind of bug
 * nobody notices until they read an argument backwards.
 *
 * `limit` is 1..50 at the worker and 50 by default; `since` is optional. The route answers `400
 * not_webchat` for an id that is not a `webchat_…` one, which is why `threadDoor` sends it only ids
 * that are, and `502 read_failed` when the store itself fails.
 *
 * THE PATH IS BUILT HERE and used by `lib/comms-inbox.ts::threadDoor`, so this file stays the one
 * table of addresses and that one stays the only place a row is turned into a door.
 */
export const WEBCHAT_THREAD_LIMIT = 50;

/** The prefix the route requires. An id without it is a 400, so this side never sends one. */
export const WEBCHAT_ID_PREFIX = "webchat_";

export function webchatThreadPath(
  cid: string,
  conversationId: string,
  limit: number = WEBCHAT_THREAD_LIMIT,
  since?: string,
): string {
  const asked = Math.trunc(limit) || WEBCHAT_THREAD_LIMIT;
  const capped = Math.min(Math.max(asked, 1), WEBCHAT_THREAD_LIMIT);
  const query =
    `?computerId=${encodeURIComponent(cid)}` +
    `&limit=${encodeURIComponent(String(capped))}` +
    (since ? `&since=${encodeURIComponent(since)}` : "");
  return `/v1/w/webchat/conversations/${encodeURIComponent(conversationId)}/messages${query}`;
}

/** One path this module was handed by `lib/comms-inbox.ts`'s door picker. GET. */
export async function commsGet(origin: string, jwt: string, path: string): Promise<unknown> {
  return call(origin, path, { bearer: jwt });
}

/** One path this module was handed by the door picker, with a body. POST. */
export async function commsPost(origin: string, jwt: string, path: string, body: unknown): Promise<unknown> {
  return call(origin, path, { method: "POST", bearer: jwt, body });
}

// ── Starting a conversation, and the public agent's switches (2026-09-23) ─────────────────────────

/**
 * `POST /v1/email/threads` — a NEW email thread, the door the Mac's Overblast adapter sends a
 * brand-new email through (`apps/00d/src/overblast-client.ts::startEmailThread`).
 *
 * `computerId` rides in the BODY on this route (the email family reads the workspace from the body,
 * `resolveAuthorizedComputer`), and `receivedOnDomain` is left out: a new outbound thread gets the
 * workspace's primary agent domain, which is the worker's rule and not this browser's to choose.
 * The worker's gates apply on its side: the plan (`requireFeatureWrite`), and a member's
 * `email.send` capability, which may PARK the mail for approval rather than send it.
 */
export async function startEmailThread(
  origin: string,
  jwt: string,
  body: { computerId: string; toAddr: string; toName?: string; subject: string; body: string },
): Promise<unknown> {
  return call(origin, "/v1/email/threads", { method: "POST", bearer: jwt, body });
}

/** `GET /v1/auto-reply/computers/:cid/public-agent` — every channel's switch, as the console draws it. */
export async function readPublicAgent(origin: string, jwt: string, cid: string): Promise<unknown> {
  return call(origin, `/v1/auto-reply/computers/${encodeURIComponent(cid)}/public-agent`, { bearer: jwt });
}

/** The per-conversation switch's path. GET answers `{off}`; PUT takes `{off}`. */
export function autoReplyOffPath(cid: string, conversationId: string): string {
  return `/v1/auto-reply/computers/${encodeURIComponent(cid)}/conversations/${encodeURIComponent(conversationId)}/auto-reply-off`;
}

export async function readAutoReplyOff(origin: string, jwt: string, cid: string, conversationId: string): Promise<unknown> {
  return call(origin, autoReplyOffPath(cid, conversationId), { bearer: jwt });
}

/** Owner only (`auto-reply:manage`), refused by the worker for anyone else. */
export async function writeAutoReplyOff(origin: string, jwt: string, cid: string, conversationId: string, off: boolean): Promise<unknown> {
  return call(origin, autoReplyOffPath(cid, conversationId), { method: "PUT", bearer: jwt, body: { off } });
}
