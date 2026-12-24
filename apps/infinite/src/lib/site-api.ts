/**
 * THE WEBSITE DOORS ON THE WORKSPACE SIDE — the addresses, and nothing that decides anything.
 *
 * Its own module for the reason `lib/comms-api.ts` is one: the shapes are read in
 * `lib/site-stats.ts` with no network at all, the sequence is `state/site-stats.ts`, and what is
 * here is the table of addresses. It reuses `overblast-api.ts::call` so there is ONE reader of the
 * worker's `{error, code}` refusal body, exactly as the comms inbox does.
 *
 * ── EVERY CALL CARRIES THE SESSION JWT AND NAMES THE WORKSPACE ─────────────────────────────────
 *
 * All of it is `/v1`, so the credential is `mintSessionJwt`'s token and never the internal one
 * (`lib/comms-api.ts` has both walls written out), and `computerId` is how a session caller says
 * which workspace the question is about. It is a parameter and never a claim: the worker checks the
 * token's own `computers` map before it answers, so naming a workspace this account does not reach
 * is a 403 and not a leak.
 *
 * ── THE PATHS ARE BUILT HERE AND PINNED BY A TEST ──────────────────────────────────────────────
 *
 * A query string assembled at three call sites is a query string spelled three ways, and the one
 * that is wrong answers 400 on somebody else's deployment. The builders are exported, the test reads
 * them, and the four fetchers below stay two lines each.
 */
import { call } from "./overblast-api.js";

const q = (value: string): string => encodeURIComponent(value);

/** `GET /v1/w/site-stats?computerId=&days=` — the summary the Stats page is built of. */
export function siteStatsPath(cid: string, days: number): string {
  return `/v1/w/site-stats?computerId=${q(cid)}&days=${q(String(Math.trunc(days)))}`;
}

/** `GET /v1/w/site-sessions?computerId=` — the recent visits, newest first. */
export function siteSessionsPath(cid: string, limit?: number): string {
  return `/v1/w/site-sessions?computerId=${q(cid)}${limit ? `&limit=${q(String(Math.trunc(limit)))}` : ""}`;
}

/** `GET /v1/w/site-sessions/:sid?computerId=` — one visit with its whole journey. */
export function siteSessionPath(cid: string, sid: string): string {
  return `/v1/w/site-sessions/${q(sid)}?computerId=${q(cid)}`;
}

/**
 * `GET /v1/w/conversations/:id/journey?computerId=` — the visitor's timeline behind one thread.
 *
 * The worker answers `404 not_embed_conversation` for a conversation that did not come from an
 * embedded agent, which is why `isEmbedConversation` is asked first: a plain webchat thread has no
 * journey and must show nothing extra rather than a refusal under every message.
 */
export function conversationJourneyPath(cid: string, conversationId: string): string {
  return `/v1/w/conversations/${q(conversationId)}/journey?computerId=${q(cid)}`;
}

/** `GET /v1/w/site-feedback?computerId=` — what visitors sent about a page or an element on it. */
export function siteFeedbackPath(cid: string): string {
  return `/v1/w/site-feedback?computerId=${q(cid)}`;
}

/**
 * `GET/PUT /v1/w/site-config?computerId=&appId=` — the settings the workspace holds for one site.
 *
 * THIS IS THE SAVE, wherever a workspace is connected and the app is linked to it, because a
 * workspace CANNOT sign the app's public bundle: that signature is the owner's link key and it lives
 * in one browser. The owner-signed bundle stays the road for a claimed link with no workspace behind
 * it (`registry/site-settings.ts` writes both rules down). The PUT's body is `{ config }` and the
 * document travels whole, unknown keys and all.
 */
export function siteConfigPath(cid: string, appId: string): string {
  return `/v1/w/site-config?computerId=${q(cid)}&appId=${q(appId)}`;
}

export async function fetchSiteStats(origin: string, jwt: string, cid: string, days: number): Promise<unknown> {
  return call(origin, siteStatsPath(cid, days), { bearer: jwt });
}

export async function fetchSiteSessions(origin: string, jwt: string, cid: string, limit?: number): Promise<unknown> {
  return call(origin, siteSessionsPath(cid, limit), { bearer: jwt });
}

export async function fetchSiteSession(origin: string, jwt: string, cid: string, sid: string): Promise<unknown> {
  return call(origin, siteSessionPath(cid, sid), { bearer: jwt });
}

export async function fetchConversationJourney(
  origin: string,
  jwt: string,
  cid: string,
  conversationId: string,
): Promise<unknown> {
  return call(origin, conversationJourneyPath(cid, conversationId), { bearer: jwt });
}

export async function fetchSiteFeedback(origin: string, jwt: string, cid: string): Promise<unknown> {
  return call(origin, siteFeedbackPath(cid), { bearer: jwt });
}

export async function fetchWorkspaceSiteConfig(
  origin: string,
  jwt: string,
  cid: string,
  appId: string,
): Promise<unknown> {
  return call(origin, siteConfigPath(cid, appId), { bearer: jwt });
}

/** The whole document, as the route takes it: `{ config }`, owner only, unknown keys passed through. */
export async function putWorkspaceSiteConfig(
  origin: string,
  jwt: string,
  cid: string,
  appId: string,
  config: unknown,
): Promise<unknown> {
  return call(origin, siteConfigPath(cid, appId), { method: "PUT", bearer: jwt, body: { config } });
}
