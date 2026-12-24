/**
 * THE ELEVEN CALLS OF THE MINI'S SIGN-IN, and the shapes they answer with.
 *
 * ── WHY THE READERS ARE EXPORTED SEPARATELY ────────────────────────────────────────────────────
 *
 * Every response goes through a `read…` function that takes `unknown` and answers a narrow type. A
 * worker can grow a field, degrade a price or answer a 503 that names a missing binding, and this
 * app must not turn any of that into `undefined.toFixed`. Exporting them means the shapes are
 * pinned by a test with no fetch at all, and the fetch functions stay four lines each.
 *
 * ── NO PRICE, NO PACK AND NO PLAN IS NAMED HERE ────────────────────────────────────────────────
 *
 * The house rule (`docs/…/no-hardcoded-business-models`). The packs arrive priced from
 * `ai-credits`, the plan arrives from `compute-usage`, and both are rendered from what came back.
 * A pack whose price the worker could not resolve arrives WITHOUT one, and it is drawn without one
 * rather than with a number this side invented.
 */

/** A refusal from the worker, with the status and the code it named, so a screen can say which. */
export class OverblastApiError extends Error {
  readonly status: number;
  readonly code: string | null;
  /** The refusal body as the worker sent it, for a caller that reads a field beside `code` (e.g. `paths`). */
  readonly body: Record<string, unknown>;
  constructor(message: string, status: number, code: string | null, body: Record<string, unknown> = {}) {
    super(message);
    this.name = "OverblastApiError";
    this.status = status;
    this.code = code;
    this.body = body;
  }
}

export interface CallOptions {
  /**
   * `PUT` joined the two in 2026-09-18's round: `/v1/w/site-config` is a document a workspace owner
   * REPLACES, and a POST that meant "replace" would be the one route here whose verb lied.
   */
  method?: "GET" | "POST" | "PUT" | "PATCH" | "DELETE";
  /** `Authorization: Bearer …`. An `obs_` session for two of the calls, the internal JWT for the rest. */
  bearer?: string;
  body?: unknown;
  /**
   * A RAW TEXT body instead of JSON (2026-09-23): the public agent's persona and business documents
   * are PUT as the document itself (`text/markdown`), because the worker reads `c.req.text()` there.
   * Never together with `body`.
   */
  text?: string;
  /**
   * RAW BYTES instead of JSON (2026-09-24): a collaborative artifact's content-addressed blob is PUT
   * as itself. Never together with `body` or `text`.
   */
  bytes?: Uint8Array;
}

/**
 * One call, and the one place `Content-Type: application/json` is spelled (the contract asks for it
 * on every POST with a body, and on nothing else).
 *
 * EXPORTED for `lib/comms-api.ts`, and for nothing else. The inbox speaks to the same worker with
 * the same header rules and has to turn the same refusal bodies into the same `OverblastApiError` —
 * a second fetch wrapper would be a second place the `{error, code}` shape is read, and the first
 * time the worker added a field only one of them would learn it.
 */
export async function call(origin: string, path: string, options: CallOptions = {}): Promise<unknown> {
  if (!origin) throw new OverblastApiError("This build has no Overblast worker to talk to.", 0, "no_origin");
  const headers: Record<string, string> = { accept: "application/json" };
  if (options.bearer) headers.authorization = `Bearer ${options.bearer}`;
  if (options.body !== undefined) headers["content-type"] = "application/json";
  else if (options.text !== undefined) headers["content-type"] = "text/markdown; charset=utf-8";
  else if (options.bytes !== undefined) headers["content-type"] = "application/octet-stream";
  const res = await fetch(`${origin}${path}`, {
    method: options.method ?? "GET",
    headers,
    ...(options.body !== undefined
      ? { body: JSON.stringify(options.body) }
      : options.text !== undefined
        ? { body: options.text }
        : options.bytes !== undefined
          ? { body: options.bytes as unknown as BodyInit }
          : {}),
  });
  const text = await res.text().catch(() => "");
  let parsed: unknown = null;
  try {
    parsed = text ? JSON.parse(text) : null;
  } catch {
    parsed = null;
  }
  if (!res.ok) throw refusalOf(parsed, res.status);
  return parsed;
}

/**
 * A refusal body as the `OverblastApiError` every screen reads: the worker's SENTENCE as the message
 * (`error`, else `message`), its code, and the whole body beside them. Shared with the lease client
 * (`lib/cloud-lease-api.ts`) so the two cannot read one refusal two ways.
 *
 * Storage full (402 `storage_full`, 2026-09-24) is the case this is pinned for: its sentence says
 * what to do, and it must reach the screen that did the upload whole, never as "the worker answered 402".
 */
export function refusalOf(parsed: unknown, status: number): OverblastApiError {
  const o = (parsed && typeof parsed === "object" && !Array.isArray(parsed) ? parsed : {}) as Record<string, unknown>;
  const said = (v: unknown) => (typeof v === "string" && v.trim() ? v.trim() : "");
  const message = said(o.error) || said(o.message) || `the worker answered ${status}`;
  const code = typeof o.code === "string" && o.code ? o.code : null;
  return new OverblastApiError(message, status, code, o);
}

function str(value: unknown): string {
  return typeof value === "string" ? value : "";
}

function cents(value: unknown): number | null {
  return typeof value === "number" && Number.isFinite(value) ? Math.round(value) : null;
}

// ── 4. The code, redeemed ─────────────────────────────────────────────────────────────────────────

/** The `obs_` session the redemption answers with, and who it belongs to. */
export interface ConnectSession {
  sessionToken: string;
  sessionId: string;
  expiresAt: string | null;
  uid: string;
  email: string;
  name: string;
}

export function readSession(body: unknown): ConnectSession {
  const o = (body ?? {}) as Record<string, unknown>;
  const sessionToken = str(o.sessionToken);
  if (!sessionToken.startsWith("obs_")) {
    throw new OverblastApiError("That sign-in did not come back with a session.", 200, "no_session");
  }
  return {
    sessionToken,
    sessionId: str(o.sessionId),
    expiresAt: str(o.expiresAt) || null,
    uid: str(o.uid),
    email: str(o.email),
    name: str(o.name),
  };
}

export async function redeemCode(
  origin: string,
  input: { clientId: string; code: string; codeVerifier: string; redirectUri: string },
): Promise<ConnectSession> {
  return readSession(await call(origin, "/v1/app-connect/token", { method: "POST", body: input }));
}

// ── 5. The session, traded for the internal JWT ───────────────────────────────────────────────────

/** The JWT every `/api/*` call below carries, and when it stops being one. */
export interface AccessToken {
  token: string;
  /** Epoch ms. Derived from `expiresIn` SECONDS, which is what the worker reports. */
  expiresAt: number;
}

export function readAccessToken(body: unknown, now: number = Date.now()): AccessToken {
  const o = (body ?? {}) as Record<string, unknown>;
  const token = str(o.token);
  if (!token) throw new OverblastApiError("Overblast did not answer with an access token.", 200, "no_token");
  const seconds = typeof o.expiresIn === "number" && Number.isFinite(o.expiresIn) ? o.expiresIn : 3600;
  return { token, expiresAt: now + Math.max(0, seconds) * 1000 };
}

export async function mintAccessToken(origin: string, session: string, now: number = Date.now()): Promise<AccessToken> {
  return readAccessToken(await call(origin, "/auth/access-token", { method: "POST", bearer: session }), now);
}

// ── 5b. The SECOND token, and why one session buys two ────────────────────────────────────────────

/**
 * `POST /v1/session-token` — the HS256 SESSION JWT, which is a DIFFERENT credential from the one
 * above and is not interchangeable with it.
 *
 * ── THE TWO DOORS, AND WHICH KEY EACH TAKES ────────────────────────────────────────────────────
 *
 * The worker has two authentication walls and they verify different tokens:
 *
 * The console says the same thing in its own words (`overblast-webconsole/composables/useApi.ts`:
 * *"The two are not interchangeable, so they get two functions and neither one can accidentally send
 * the other's credential"*), and it keeps `req` and `reqInternal` apart for exactly this reason.
 *
 * So everything the inbox reads — `/v1/conversations`, `/v1/email/*`, `/v1/calls/*`, and
 * `/v1/addons/allowance`, which is on the same wall — takes THIS token, and the wallet and the
 * device mint take the other one. `state/overblast-account.ts` holds both, minted from the one
 * `obs_` session this browser sealed, and the two caches are separate because the two lifetimes are.
 *
 * ── WHY THE `obs_` SESSION IS NOT SENT DIRECTLY ────────────────────────────────────────────────
 *
 * It would be accepted: `firebaseAuthMiddleware` verifies an `obs_` token and sets the caller's uid.
 * But it sets NO `computers` map, so `callerOwnsComputer` falls through to a legacy `profile_sets`
 * lookup that only answers for a workspace with social provisioning — an owner whose workspace has
 * none reads as a stranger, and `resolveWorkspaceProfileSet` (the social message door) refuses
 * outright because it asks the session map and nothing else. The mint is what turns the session
 * into a statement of membership, and it is one cheap call an hour.
 */
export interface SessionJwt {
  token: string;
  /** Epoch ms. Derived from `expiresAt`, which this route reports in absolute epoch SECONDS. */
  expiresAt: number;
}

/**
 * The mint's answer, read defensively.
 *
 * `expiresAt` is ABSOLUTE SECONDS here where `/auth/access-token` reports a RELATIVE `expiresIn` —
 * two routes, two spellings, and reading one with the other's rule would produce a token that looks
 * fifty-six years old or one that is never re-minted. A body with no usable clock is treated as an
 * hour from now, the TTL the route documents, because a token with no expiry is a token this side
 * would hold until the worker started answering 401.
 */
export function readSessionJwt(body: unknown, now: number = Date.now()): SessionJwt {
  const o = (body ?? {}) as Record<string, unknown>;
  const token = str(o.token);
  if (!token) throw new OverblastApiError("Overblast did not answer with a session token.", 200, "no_session_token");
  const seconds = typeof o.expiresAt === "number" && Number.isFinite(o.expiresAt) ? o.expiresAt : 0;
  return { token, expiresAt: seconds > 0 ? seconds * 1000 : now + 3600_000 };
}

export async function mintSessionJwt(origin: string, session: string, now: number = Date.now()): Promise<SessionJwt> {
  return readSessionJwt(await call(origin, "/v1/session-token", { method: "POST", bearer: session }), now);
}

// ── 6 and 7. The workspaces ───────────────────────────────────────────────────────────────────────

export interface Workspace {
  id: string;
  name: string;
  role: string;
  status: string;
}

export function readWorkspaces(body: unknown): Workspace[] {
  const o = (body ?? {}) as Record<string, unknown>;
  const list = Array.isArray(o.workspaces) ? o.workspaces : [];
  const out: Workspace[] = [];
  for (const raw of list) {
    if (!raw || typeof raw !== "object") continue;
    const w = raw as Record<string, unknown>;
    const id = str(w.id);
    if (!id) continue;
    out.push({ id, name: str(w.name) || id, role: str(w.role), status: str(w.status) });
  }
  return out;
}

export async function listWorkspaces(origin: string, jwt: string): Promise<Workspace[]> {
  return readWorkspaces(await call(origin, "/api/account/workspaces", { bearer: jwt }));
}

/** `POST /api/computers {name}` answers `computerId`; `id` is the same value, kept for old callers. */
export function readCreatedWorkspace(body: unknown): string {
  const o = (body ?? {}) as Record<string, unknown>;
  const id = str(o.computerId) || str(o.id);
  if (!id) throw new OverblastApiError("The workspace was made but its id did not come back.", 201, "no_computer_id");
  return id;
}

export async function createWorkspace(origin: string, jwt: string, name: string): Promise<string> {
  return readCreatedWorkspace(await call(origin, "/api/computers", { method: "POST", bearer: jwt, body: { name } }));
}

// ── 8. The balance, and the packs that fill it ────────────────────────────────────────────────────

/** One buyable pack, exactly as the worker priced it. `priceCents` is absent when it could not be. */
export interface CreditPack {
  pack: string;
  priceCents: number | null;
  currency: string | null;
}

/**
 * The worker refuses `POST …/ai-credits-checkout` to anybody but the workspace's owner with a 403
 * carrying this code, and `GET …/ai-credits` says so up front (`canBuyCredits`, `buyRefusal`). The
 * sentence is the worker's own, word for word, and it is the one line every surface here draws.
 */
export const OWNER_ONLY_CREDITS = "owner_only_credits";
export const OWNER_ONLY_CREDITS_LINE = "Only the workspace owner can buy AI credits for this workspace.";

/** Why this caller may not buy, as the worker named it. */
export interface BuyRefusal {
  code: string;
  message: string;
}

export interface CreditsAnswer {
  workspaceCents: number;
  accountCents: number;
  totalCents: number;
  packs: CreditPack[];
  currency: string | null;
  /**
   * May THIS CALLER buy packs for the workspace? Null when the worker said nothing, which is an
   * older build: it is not a yes, and `lib/activate-brain.ts::mayBuyCredits` falls to the role.
   */
  canBuyCredits: boolean | null;
  /** The worker's reason when `canBuyCredits` is false, or null. */
  buyRefusal: BuyRefusal | null;
}

/** Is this the worker's owner-only refusal of a checkout? */
export function isOwnerOnlyCredits(err: unknown): boolean {
  return err instanceof OverblastApiError && err.code === OWNER_ONLY_CREDITS;
}

function readBuyRefusal(value: unknown): BuyRefusal | null {
  if (!value || typeof value !== "object") return null;
  const o = value as Record<string, unknown>;
  const code = str(o.code);
  if (!code) return null;
  return { code, message: str(o.message) || (code === OWNER_ONLY_CREDITS ? OWNER_ONLY_CREDITS_LINE : "") };
}

export function readCredits(body: unknown): CreditsAnswer {
  const o = (body ?? {}) as Record<string, unknown>;
  const balance = (o.aiCreditsBalanceCents ?? {}) as Record<string, unknown>;
  const packs: CreditPack[] = [];
  for (const raw of Array.isArray(o.aiCreditPacks) ? o.aiCreditPacks : []) {
    if (!raw || typeof raw !== "object") continue;
    const p = raw as Record<string, unknown>;
    const pack = str(p.pack);
    if (!pack) continue;
    packs.push({ pack, priceCents: cents(p.priceCents), currency: str(p.currency) || null });
  }
  return {
    workspaceCents: cents(balance.workspace) ?? 0,
    accountCents: cents(balance.account) ?? 0,
    totalCents: cents(balance.total) ?? 0,
    packs,
    currency: str(o.currency) || null,
    canBuyCredits: typeof o.canBuyCredits === "boolean" ? o.canBuyCredits : null,
    buyRefusal: o.canBuyCredits === false ? readBuyRefusal(o.buyRefusal) : null,
  };
}

export async function readCreditsFor(origin: string, jwt: string, cid: string): Promise<CreditsAnswer> {
  return readCredits(await call(origin, `/api/computers/${encodeURIComponent(cid)}/ai-credits`, { bearer: jwt }));
}

// ── 9. The entitlement ────────────────────────────────────────────────────────────────────────────

/**
 * What the workspace is entitled to this period. Every field past `plan` is ABSENT for a plan that
 * does not include it (the contract is explicit: a zero is a number a client would draw), so they
 * are nullable here and the modal draws the line only when there is one.
 */
export interface Entitlement {
  plan: string;
  creditsIncludedCents: number | null;
  creditsRemainingCents: number | null;
  trialEndsAt: string | null;
  /**
   * DOES THE WORKSPACE HOLD WHAT UNLOCKS ITS AI COMMUNICATIONS: the channel gate's own verdict — the Plan, a live trial of it, or a legacy channel
   * package. `null` when the worker could not read the plan, and from a worker that predates the
   * field. Only a real boolean is ever a verdict.
   */
  paid: boolean | null;
  /** The Plan on the workspace's own subscription (a trial included), or null from an older worker. */
  holdsPlan: boolean | null;
}

function bool(value: unknown): boolean | null {
  return typeof value === "boolean" ? value : null;
}

export function readEntitlement(body: unknown): Entitlement {
  const o = (body ?? {}) as Record<string, unknown>;
  return {
    plan: str(o.plan) || "none",
    creditsIncludedCents: cents(o.creditsIncludedCents),
    creditsRemainingCents: cents(o.creditsRemainingCents),
    trialEndsAt: str(o.trialEndsAt) || null,
    paid: bool(o.paid),
    holdsPlan: bool(o.holdsPlan),
  };
}

export async function readEntitlementFor(origin: string, jwt: string, cid: string): Promise<Entitlement> {
  return readEntitlement(await call(origin, `/api/computers/${encodeURIComponent(cid)}/compute-usage`, { bearer: jwt }));
}

// ── 9b. The channels that workspace may use ───────────────────────────────────────────────────────

/**
 * `GET /v1/addons/allowance?computerId=<cid>` is the console's own read of what a workspace may do,
 * on the same origin as the two reads above, which is why the Mini needed no new door for it.
 *
 * IT TAKES THE SESSION JWT, NOT THE INTERNAL ONE, and that is a CORRECTION (2026-09-18). The round
 * that added this call sent `overblastJwt()` — the ES256 token `/api/*` verifies — to a `/v1` path,
 * and `/v1` has no verifier for it: every allowance read this browser ever made was a 401 swallowed
 * by the caller's `.catch`, so the channel line never drew and `activateComms` was permanently null.
 * It looked exactly like a workspace with no channels, which is why nobody saw it. See
 * `mintSessionJwt` above for the two walls and which token each one takes.
 *
 * THE BODY COMES BACK WHOLE AND IS READ ELSEWHERE, the one departure from this file's rule that
 * every answer goes through a `read…` here. The answer carries an account's slots, its credit
 * balance and its promos as well as its features, and the Mini wants two booleans out of it:
 * `lib/workspace-comms.ts::readComms` is that parse, pure and tested on its own, because the feature
 * LIST is where a worker build can surprise us and this call is not.
 *
 * Nothing is ever on its path: a caller swallows the refusal, because a workspace whose allowance
 * could not be read is a card with no channel line, never a sign-in that failed.
 */
export async function readAllowanceFor(origin: string, sessionJwt: string, cid: string): Promise<unknown> {
  return call(origin, `/v1/addons/allowance?computerId=${encodeURIComponent(cid)}`, { bearer: sessionJwt });
}

// ── 10. This browser's own device token ───────────────────────────────────────────────────────────

export interface DeviceToken {
  token: string;
  /** The cid-ful legacy base the worker hands back. Null when `WORKER_URL` is unset there. */
  proxyUrl: string | null;
  models: string[];
  defaultModel: string | null;
}

export function readDeviceToken(body: unknown): DeviceToken {
  const o = (body ?? {}) as Record<string, unknown>;
  const token = str(o.token);
  if (!token) throw new OverblastApiError("The token did not come back, and it is only ever sent once.", 201, "no_token");
  const models = (Array.isArray(o.models) ? o.models : []).filter((m): m is string => typeof m === "string" && !!m);
  return { token, proxyUrl: str(o.proxyUrl) || null, models, defaultModel: str(o.defaultModel) || null };
}

export async function mintDeviceToken(origin: string, jwt: string, cid: string, label: string): Promise<DeviceToken> {
  return readDeviceToken(
    await call(origin, `/api/computers/${encodeURIComponent(cid)}/cloud-brain/devices`, {
      method: "POST",
      bearer: jwt,
      body: { label },
    }),
  );
}

// ── 11. Buying credits ────────────────────────────────────────────────────────────────────────────

export function readCheckoutUrl(body: unknown): string {
  const o = (body ?? {}) as Record<string, unknown>;
  const url = str(o.url);
  if (!url) throw new OverblastApiError("Overblast did not answer with a checkout page.", 200, "no_checkout_url");
  return url;
}

export async function creditsCheckout(
  origin: string,
  jwt: string,
  cid: string,
  input: { pack: string; returnUrl: string },
): Promise<string> {
  let body: unknown;
  try {
    body = await call(origin, `/api/computers/${encodeURIComponent(cid)}/ai-credits-checkout`, {
      method: "POST",
      bearer: jwt,
      body: input,
    });
  } catch (err) {
    // The owner-only refusal keeps its code (a caller recognises it with `isOwnerOnlyCredits`) and
    // always carries the one sentence, whatever wording a given worker build put in `error`.
    if (isOwnerOnlyCredits(err)) {
      throw new OverblastApiError(OWNER_ONLY_CREDITS_LINE, (err as OverblastApiError).status, OWNER_ONLY_CREDITS);
    }
    throw err;
  }
  return readCheckoutUrl(body);
}

// ── Signing out ───────────────────────────────────────────────────────────────────────────────────

/**
 * Revoke the `obs_` session at the worker. A refusal is the caller's to swallow: this browser is
 * forgetting the session either way, and a session it has thrown away is one it cannot use.
 */
export async function appLogout(origin: string, session: string): Promise<void> {
  await call(origin, "/auth/app-logout", { method: "POST", bearer: session });
}

// ── Drawing money ─────────────────────────────────────────────────────────────────────────────────

/**
 * Cents as the reader's own locale spells them. Null in, null out: a pack the worker could not
 * price is drawn with no price rather than with a zero.
 */
export function money(amountCents: number | null, currency: string | null, locale?: string): string | null {
  if (amountCents === null || !currency) return null;
  try {
    return new Intl.NumberFormat(locale, { style: "currency", currency: currency.toUpperCase() }).format(
      amountCents / 100,
    );
  } catch {
    return `${(amountCents / 100).toFixed(2)} ${currency.toUpperCase()}`;
  }
}
