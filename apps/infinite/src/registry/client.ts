/**
 * THE OWNER'S HALF OF THE REGISTRY WIRE — every call this browser makes to `/infinite/apps/*`.
 *
 * ── WHAT IS NOT HERE, AND WHY ──────────────────────────────────────────────────────────────────
 *
 * `POST /apps/register` is missing on purpose. Registration is THE SITE'S call, made by the loader
 * in a visitor's browser on the site's own origin, because the worker reads the origin from the
 * request's `Origin` header and never from a body. If this app registered, every app in the
 * registry would claim to live at the product origin, and the whole allow-list would be one entry
 * long and wrong. The owner's first act is therefore the CLAIM, which is why `claim()` is the
 * first function below and why it is the only unauthenticated one: the signature IS the credential.
 *
 * Device registration and the visitor's poll are missing for the same kind of reason — they belong
 * to the embed, on the visitor's side, with a P-256 key of their own.
 *
 * ── EVERY REFUSAL IS A VALUE, NEVER A THROW ────────────────────────────────────────────────────
 *
 * ── THE BASE IS `infiniteApiBase()`, THE ONE THE ROOMS USE ─────────────────────────────────────
 *
 * `transfer/config.ts` already owns that constant, its `.invalid` placeholder and its
 * `VITE_INFINITE_API_BASE` override, and the registry lives behind the same `INFINITE_ENABLED` flag
 * in the same worker module. A second constant would be a second thing to point at a deployment.
 */
import { infiniteApiBase, roomsConfigured } from "../transfer/config.js";
import { claimMessage, signedHeaders } from "./signed.js";

// ── Results ─────────────────────────────────────────────────────────────────────────────────────

export interface Refusal {
  ok: false;
  /** The worker's own code, or `unreachable` / `not_configured` / `bad_response` from this side. */
  code: string;
  message: string;
  /** 0 when the request never reached a server. */
  status: number;
  retryAfter?: number;
  maxBytes?: number;
  /** `ref_registered` carries the app that already holds the ref. */
  appId?: string;
}

export type RegistryResult<T> = { ok: true; value: T } | Refusal;

export function isRefusal<T>(result: RegistryResult<T>): result is Refusal {
  return result.ok === false;
}

// ── The wire's shapes, as the worker sends them ─────────────────────────────────────────────────

export type AppStatus = "dev" | "unclaimed" | "claimed" | "killed";
export type OriginStatus = "allowed" | "requested" | "verified" | "blocked" | "unknown";
/** What an owner may SET. `verified` is earned by the site file and answers `bad_status` if typed. */
export type SettableOriginStatus = "allowed" | "requested" | "blocked";

export interface AppCard {
  appId: string;
  ref: string;
  status: AppStatus;
  hasPublicBundle: boolean;
  /** Null when the caller sent neither `Origin` nor `Referer` — which a `fetch` from a page never does. */
  origin: { origin: string; status: OriginStatus } | null;
  /**
   * The `applicationServerKey` a browser must pass to `PushManager.subscribe()`.
   *
   * A FIELD RATHER THAN AN OMISSION, on the worker's side: `vapidPublicKey: null` is "this host sets
   * no key", and it is what every host answers today. ABSENT is a different fact — a worker older
   * than the field — so it is optional here and `push.ts` falls back to the build's env var for it.
   */
  push?: { vapidPublicKey: string | null } | null;
  ownerOnline?: boolean;
  ownerSeenAt?: string | null;
  retention?: Retention;
  retentionHours?: number;
}

export interface OriginRow {
  origin: string;
  status: Exclude<OriginStatus, "unknown">;
  addedBy: "registration" | "claim" | "owner" | "visitor";
  addedAt: string;
  verifiedAt: string | null;
}

export interface ClaimAnswer {
  status: AppStatus;
  claimedAt: string | null;
  originVerified: boolean;
}

export type VerifyAnswer = { verified: true; origin: string } | { verified: false; reason: string };

/** 48 hours without a purse, 30 days with one. The worker's word, never this app's assumption. */
export type Retention = "free" | "paid";

export interface InboxItem {
  mid: string;
  deviceId: string;
  kind: "message" | "lead" | "task";
  text: string;
  /**
   * WHAT THE VISITOR GAVE — an object since the conversations round, a bare string before it.
   *
   * Both are in the type because both are on disk: an agent that has been running against the first
   * worker has `escalations/*.json` holding the string form, and narrowing this field would make
   * every one of those items a type error on the way back in. `lib/inbox.ts::contactOf` is the one
   * reader; nothing else in the app touches the raw field.
   */
  contact: { name?: string; email?: string; phone?: string } | string | null;
  /**
   * The visitor's own conversation with the embed, as the panel kept it — its rows serialised, or
   * whatever else the worker was handed (`lib/inbox.ts::transcriptRows` reads both). OPTIONAL: an
   * older worker sends no such field, and an item without one is a message with no context, not a bug.
   */
  transcript?: string | null;
  /** The website the item came from, as an origin. Optional for the same reason. */
  origin?: string | null;
  /** The page the visitor was on when they wrote. A path, as the embed saw it. */
  page?: string | null;
  /**
   * WHAT THE VISITOR POINTED AT (`capabilities.feedback`, 2026-09-12).
   *
   * The embed's pointer sends a short record of one element — a selector, its role, the words a person
   * recognises it by, and where on the screen it was — and this is that record as the worker hands it
   * back. OPTIONAL and OFTEN ABSENT: every item sent before this field existed has none, every message
   * that is not feedback has none, and feedback about a whole page has none either.
   *
   * `unknown` RATHER THAN THE SHAPE, and `lib/inbox.ts::elementOf` is the one reader. The field crosses
   * a wire this app does not control, an older worker may hand back the JSON as a string, and narrowing
   * it here would make every `escalations/*.json` on disk a type error on the way back in — which is
   * exactly the lesson `contact` taught when it went from a string to an object.
   */
  element?: unknown;
  createdAt: string;
  drainedAt: string | null;
  repliedAt: string | null;
  reply: string | null;
}

export interface InboxPage {
  items: InboxItem[];
  /** The `createdAt` of the last item — hand it back as `since` on the next drain. */
  cursor: string | null;
  /** Which tier this app is on, and therefore which retention sentence the pane says. Optional. */
  retention?: Retention;
  retentionHours?: number;
}

// EVERY FIELD IS OPTIONAL AT THE READER even where it is required at the writer, and the module may be
// OFF: the worker answers 404 `not_found`, or the app is pointed at a build that predates the routes.
// `lib/sites.ts` is what turns whatever comes back into rows, and `null`/absent has to read there as
// "this host does not say" rather than as a zero, which is a different fact about a website.

/** One website, as `GET /apps/:id/sites` summarises today on it. */
export interface SiteRow {
  origin: string;
  sessionsToday: number;
  activeNow: number;
  errorsToday: number;
  waiting: number;
  lastAt: string | null;
}

/** The sites, with the retention tier the drain and the public card also carry. */
export interface SitesAnswer {
  sites: SiteRow[];
  retention?: Retention;
  retentionHours?: number;
}

/** One visit — a tab on one website, from the first page to the last thing it did. */
export interface VisitorSession {
  sessionId: string;
  /** The visitor's device, which is the SAME key the inbox groups conversations by (`lib/inbox.ts`). */
  deviceId: string;
  origin: string;
  startedAt: string;
  lastAt: string;
  viewport?: { w: number; h: number } | null;
  lang?: string | null;
  referrerHost?: string | null;
  pages?: number;
  clicks?: number;
  errors?: number;
  hasChat?: boolean;
  hasOpenInbox?: boolean;
  lastPath?: string | null;
  /** The worker dropped events off the end of this session: the journey is not the whole journey. */
  truncated?: boolean;
}

export interface SessionsPage {
  sessions: VisitorSession[];
  cursor: string | null;
}

/** What happened, one line of a journey. Everything but `t` and `k` depends on which `k` it is. */
export interface SessionEvent {
  t: string;
  k: "page" | "click" | "scroll" | "resize" | "error" | "warn" | "chat" | "hidden" | "visible";
  path?: string;
  sel?: string;
  role?: string;
  text?: string;
  depth?: number;
  w?: number;
  h?: number;
  msg?: string;
  src?: string;
  line?: number;
  hash?: string;
  who?: "visitor" | "agent";
}

export type SessionDetail = VisitorSession & { events: SessionEvent[] };

/** One error SIGNATURE — a message that happened `count` times, not one occurrence of it. */
export interface ErrorRow {
  hash: string;
  message: string;
  source?: string | null;
  line?: number | null;
  count: number;
  firstAt: string;
  lastAt: string;
  lastPath?: string | null;
  sampleSessionId?: string | null;
  day?: string;
}

export interface PushRow {
  appId: string;
  endpoint: string;
  createdAt: string;
}

/** `sending: false` is the worker saying that storing a subscription is all that happens this round. */
export interface PushList {
  subscriptions: PushRow[];
  sending: boolean;
}

export interface LinkAnswer {
  appId: string;
  stAppId: string | null;
  /** The worker still answers it, and this side only ever reads it: §OB1 took away the field that set it. */
  overblastCid: string | null;
}

/**
 * §OB1's link to an Overblast workspace, as `GET /apps/:id/overblast` answers it. An expired offer and
 * a revoked link are both `none` there, which is the worker's word and not a guess made here;
 * `registry/overblast-link.ts` turns this into the state the owner panel draws.
 */
export interface OverblastLinkAnswer {
  status: "none" | "offered" | "active";
  workspaceName: string | null;
  /** The offer's id, which is what the accept is made with. Null on every other status. */
  linkId: string | null;
  /** When the offer stops being acceptable — offers live 30 minutes. Null on every other status. */
  expiresAt: string | null;
}

export interface OverblastAccepted {
  status: "active";
  workspaceName: string | null;
  acceptedAt: string | null;
}

/**
 * "MOVE THIS AGENT TO MY WORKSPACE" (website chat phase 2), as the worker answers it: the app is now the
 * workspace's website chat, with the SAME id and ref, so `snippet` is the short tag for this very app and
 * the one already on the site keeps working. Only the fields this side reads.
 */
export interface OverblastAdopted {
  appId: string;
  name: string | null;
  snippet: string | null;
}

// ── THE PUBLISH DOOR: a folder, at a lasting URL under this agent's own ref ─────────────────────
//
// `PUT /apps/<id>/publish/<slug>` with `{ files: [{ path, contentType?, base64 }] }`, `DELETE` on the
// same path, and `GET /apps/<id>/publish` for the list. The worker writes one R2 key per file at `publish/<ref>/<slug>/<path>`, under
// the app's OWN ref, never one from a body, and the site Worker serves them back at
// `<embedOrigin>/p/<ref>/<slug>/` (apps/infinite-site/src/publish-site.ts). `registry/publish.ts`
// builds the manifest and owns the caps; this is only the wire.
//
// THE PATH SEGMENT IS THE APP ID, WITH THE REF RETRIED. The three owner routes are keyed on the app
// exactly as every other owner route here is, and the ref appears only in what comes back. The door
// was first described to this side with the ref in the path, so a 404, and only a 404, which is what
// a host answers for a segment it cannot resolve, is tried once more with the ref, rather than a
// publish failing over a spelling this side cannot check. The signature does not care either way: it
// covers whatever path is actually sent, and `X-Infinite-App` names the app.

/**
 * One file on its way up. `base64` is that file's bytes; `path` is relative to the folder's root.
 *
 * `contentType` IS OPTIONAL AND THIS APP DOES NOT SEND IT. The worker derives the served type from
 * the extension against a closed allow-list and CHECKS a declared one against it (400
 * `content_type_mismatch`), so a value here can only ever agree or break the publish, and the two
 * sides' spellings of `application/json` are not worth a refused upload. `registry/publish.ts` still
 * derives the type locally, to refuse a file the allow-list has no entry for before 25 MB travel.
 */
export interface PublishFilePayload {
  path: string;
  contentType?: string;
  base64: string;
}

/** What the door answers a PUT with: where the folder now lives, and what it holds. */
export interface PublishAnswer {
  url: string;
  slug: string;
  files: number;
  bytes: number;
}

/** One published folder, as the list names it. `updatedAt` is null when the host does not say. */
export interface PublishedSite {
  slug: string;
  url: string;
  files: number;
  bytes: number;
  updatedAt: string | null;
}

/** The list, with the standing quota: `bytes` is everything this ref has up, `quotaBytes` the ceiling. */
export interface PublishList {
  sites: PublishedSite[];
  bytes: number;
  /** Null when the host does not say, an older worker, or one that publishes no ceiling. */
  quotaBytes: number | null;
}

// ── The client ──────────────────────────────────────────────────────────────────────────────────

export interface RegistryClientOptions {
  appId: string;
  /** Signs the canonical string with the agent's link key. See `link-key.ts`. */
  sign(message: string): Promise<string>;
  fetchImpl?: typeof fetch;
  /** Overridden only by a test; production always answers `infiniteApiBase()`. */
  base?: string;
  now?: () => number;
  /** A fixed nonce, for a test that pins a canonical string. */
  nonce?: string;
  /**
   * This agent's PUBLIC REF, when the caller knows it, the path segment the publish door is
   * addressed by (see the block above). Absent means the three publish routes use the app id, which
   * is also what they fall back to.
   */
  ref?: string | null;
}

type Body = { json: unknown } | { bytes: Uint8Array; contentType: string } | undefined;

/** One request, as `call` takes it. Named so a caller can BUILD one and hand it over (`publishCall`). */
interface CallInput<T> {
  method: "GET" | "POST" | "PUT" | "DELETE";
  path: string;
  /**
   * `path` is on the registry's ORIGIN rather than under its `/infinite` base: the one call that needs
   * it is the move to a workspace (`/api/computers/:cid/infinite/apps/:id/adopt`), which lives with the
   * workspace's routes because it also needs a signed-in person.
   */
  onOrigin?: boolean;
  /** Extra headers, signed or not: the move's `Authorization` (the person's session). Never the key. */
  headers?: Record<string, string>;
  query?: Record<string, string | undefined>;
  body?: Body;
  signed: boolean;
  read: (res: Response) => Promise<T>;
}

const NOT_CONFIGURED: Refusal = {
  ok: false,
  code: "not_configured",
  message: "This build is not pointed at the registry yet. Set VITE_INFINITE_API_BASE when it is deployed.",
  status: 0,
};

function refusalFrom(status: number, payload: unknown, retryAfterHeader: string | null): Refusal {
  const body = (payload ?? {}) as Record<string, unknown>;
  const code = typeof body.code === "string" ? body.code : status === 404 ? "not_found" : "bad_response";
  const message = typeof body.error === "string" ? body.error : `The registry answered ${status}.`;
  const retryAfter =
    typeof body.retryAfter === "number"
      ? body.retryAfter
      : retryAfterHeader && Number.isFinite(Number(retryAfterHeader))
        ? Number(retryAfterHeader)
        : undefined;
  return {
    ok: false,
    code,
    message,
    status,
    ...(retryAfter === undefined ? {} : { retryAfter }),
    ...(typeof body.maxBytes === "number" ? { maxBytes: body.maxBytes } : {}),
    ...(typeof body.appId === "string" ? { appId: body.appId } : {}),
  };
}

export interface RegistryClient {
  readonly appId: string;
  /** The app id is the client's; `origin` is the app's REGISTRATION origin, `nonce` its claimNonce. */
  claim(input: { ref: string; origin: string; nonce: string }): Promise<RegistryResult<ClaimAnswer>>;
  getApp(): Promise<RegistryResult<AppCard>>;
  listOrigins(): Promise<RegistryResult<OriginRow[]>>;
  setOrigin(origin: string, status: SettableOriginStatus): Promise<RegistryResult<OriginRow[]>>;
  verifyOrigin(origin: string): Promise<RegistryResult<VerifyAnswer>>;
  putPublicBundle(bytes: Uint8Array, contentType?: string): Promise<RegistryResult<{ etag: string | null }>>;
  /**
   * `null` is "nothing is published", which is the 404 this route answers, and it is deliberately
   * not a refusal: an agent that has never published is the commonest state there is, and the save
   * that merges the website settings into this bundle (`registry/site-settings.ts`) has to tell that
   * apart from a host it could not reach. Every other status stays a refusal, because overwriting a
   * bundle nobody could read is how a published persona disappears.
   */
  getPublicBundle(): Promise<RegistryResult<Uint8Array | null>>;
  /**
   * `GET /apps/:id/site-config`, PUBLIC and unsigned (2026-09-18): the settings document in force
   * for this app, with `source` naming where the worker got it from (a workspace saved it, or it
   * came out of the signed bundle's own `site.json`).
   *
   * `null` is "this host has no such route, or nothing is published", which is a 404 here for the
   * same reason it is on the bundle: a form reading its own settings back must tell that apart from
   * a host it could not reach, and must not overwrite what it could not see.
   */
  getSiteConfig(): Promise<RegistryResult<{ config: unknown; source: string } | null>>;
  deletePublicBundle(): Promise<RegistryResult<Record<string, never>>>;
  drainInbox(opts?: {
    since?: string | null;
    includeDrained?: boolean;
    /** One kind only. The pane does not pass it — see the note over the method. */
    kind?: InboxItem["kind"];
    /** Seconds to hold the request open, the worker clamping it to 25. `0` is the old behaviour. */
    wait?: number;
  }): Promise<RegistryResult<InboxPage>>;
  listSites(): Promise<RegistryResult<SitesAnswer>>;
  listSessions(opts?: {
    origin?: string;
    since?: string | null;
    limit?: number;
    wait?: number;
  }): Promise<RegistryResult<SessionsPage>>;
  getSession(sessionId: string): Promise<RegistryResult<SessionDetail>>;
  listErrors(opts?: { since?: string | null; limit?: number }): Promise<RegistryResult<ErrorRow[]>>;
  presence(): Promise<RegistryResult<Record<string, never>>>;
  reply(mid: string, reply: string): Promise<RegistryResult<{ mid: string; repliedAt: string }>>;
  subscribePush(subscription: unknown): Promise<RegistryResult<{ endpoint: string; replaced: boolean; sending: boolean }>>;
  listPush(): Promise<RegistryResult<PushList>>;
  deletePush(endpoint: string): Promise<RegistryResult<Record<string, never>>>;
  link(input: { stAppId?: string | null }): Promise<RegistryResult<LinkAnswer>>;
  /** §OB1. What a workspace has offered this agent, or the link that is active. */
  getOverblast(): Promise<RegistryResult<OverblastLinkAnswer>>;
  /** §OB1. Say yes to one offer, by its id. The second of two consents and never the first. */
  acceptOverblast(linkId: string): Promise<RegistryResult<OverblastAccepted>>;
  /** §OB1. Decline a pending offer or unlink an active workspace — the same door, 204 either way. */
  unlinkOverblast(): Promise<RegistryResult<Record<string, never>>>;
  /**
   * Website chat phase 2: "Move this agent to my workspace". Signed with THIS agent's link key AND sent
   * with the signed-in person's internal JWT (`Authorization`), because the worker wants both owners in
   * one act: the agent's (the key) and the workspace's (the session). A key-only or session-only call is
   * refused there by name.
   */
  adoptToWorkspace(computerId: string, jwt: string): Promise<RegistryResult<OverblastAdopted>>;

  /** The publish door: put a folder at `<embedOrigin>/p/<ref>/<slug>/`, one JSON body, all of it signed. */
  putPublish(slug: string, files: PublishFilePayload[]): Promise<RegistryResult<PublishAnswer>>;
  /** Take one published folder down. A 204 and a 404 are both "it is not there any more". */
  deletePublish(slug: string): Promise<RegistryResult<Record<string, never>>>;
  /** What this agent has published, in the host's own order, with the standing quota beside it. */
  listPublish(): Promise<RegistryResult<PublishList>>;
  /**
   * `GET /config`, PUBLIC and UNSIGNED, the worker's own one-line answer (`{ embedOrigin }`). It is
   * on the client because the publish door needs the origin BEFORE it sends anything: the person is
   * asked "publish 12 files at <url>?", and a URL guessed from a constant is a URL that could be
   * wrong on a self-hosted deployment. `null` when the host does not say.
   */
  embedOrigin(): Promise<RegistryResult<string | null>>;
}

export function createRegistryClient(opts: RegistryClientOptions): RegistryClient {
  const base = (opts.base ?? infiniteApiBase()).replace(/\/+$/, "");
  const doFetch = opts.fetchImpl ?? ((...args: Parameters<typeof fetch>) => fetch(...args));
  const configured = opts.base !== undefined || roomsConfigured();

  /**
   * One request. `signed` is what decides whether the four headers are built at all — the claim is
   * the only route here that is not owner-signed, and it must not carry them: `readSignedHeaders`
   * would see a partial set and refuse before the claim was ever read.
   */
  async function call<T>(input: CallInput<T>): Promise<RegistryResult<T>> {
    if (!configured) return NOT_CONFIGURED;
    const url = new URL(input.onOrigin ? `${new URL(base).origin}${input.path}` : `${base}${input.path}`);
    for (const [k, v] of Object.entries(input.query ?? {})) if (v !== undefined) url.searchParams.set(k, v);

    let payload: string | Uint8Array | undefined;
    const headers: Record<string, string> = { ...(input.headers ?? {}) };
    if (input.body && "json" in input.body) {
      payload = JSON.stringify(input.body.json);
      headers["Content-Type"] = "application/json";
    } else if (input.body && "bytes" in input.body) {
      payload = input.body.bytes;
      headers["Content-Type"] = input.body.contentType;
    }

    if (input.signed) {
      try {
        Object.assign(
          headers,
          await signedHeaders({
            appId: opts.appId,
            method: input.method,
            // The full URL, query included: the worker rebuilds PATH as pathname + search.
            url: url.toString(),
            ...(payload === undefined ? {} : { body: payload }),
            sign: opts.sign,
            ...(opts.now ? { now: opts.now } : {}),
            ...(opts.nonce ? { nonce: opts.nonce } : {}),
          }),
        );
      } catch (err) {
        // A browser with no Ed25519, or a key this browser no longer holds. Either way there is
        // nothing to send, and saying which is the difference between "use another browser" and
        // "this agent's registry identity is gone".
        return {
          ok: false,
          code: err instanceof Error && "code" in err ? String((err as { code: unknown }).code) : "cannot_sign",
          message: err instanceof Error ? err.message : "This browser could not sign the request.",
          status: 0,
        };
      }
    }

    let res: Response;
    try {
      res = await doFetch(url.toString(), {
        method: input.method,
        headers,
        ...(payload === undefined
          ? {}
          : { body: typeof payload === "string" ? payload : (payload as unknown as BodyInit) }),
      });
    } catch (err) {
      return {
        ok: false,
        code: "unreachable",
        message: err instanceof Error ? err.message : "The registry could not be reached.",
        status: 0,
      };
    }

    if (!res.ok) {
      let body: unknown = null;
      try {
        body = await res.json();
      } catch {
        /* a 502 from a proxy is HTML; the status is what matters */
      }
      return refusalFrom(res.status, body, res.headers.get("Retry-After"));
    }
    try {
      return { ok: true, value: await input.read(res) };
    } catch (err) {
      return {
        ok: false,
        code: "bad_response",
        message: err instanceof Error ? err.message : "The registry's answer could not be read.",
        status: res.status,
      };
    }
  }

  const json = <T>(res: Response) => res.json() as Promise<T>;
  const nothing = async (): Promise<Record<string, never>> => ({});

  /**
   * A publish call, addressed by the APP ID and retried once with the REF (see the block over
   * `PublishFilePayload`). Only a 404-shaped refusal is retried: that is what a host answers for a
   * path segment it cannot resolve, and every other refusal, a bad signature, a stale clock, a
   * quota, means the same thing whichever id was in the path, so retrying it would only ask the
   * person's browser to be refused twice.
   */
  function publishCall<T>(build: (id: string) => CallInput<T>): Promise<RegistryResult<T>> {
    const ref = opts.ref ?? null;
    return call<T>(build(opts.appId)).then((result) => {
      if (result.ok || !ref || ref === opts.appId) return result;
      const unresolved = result.status === 404 || result.code === "not_found" || result.code === "bad_ref";
      return unresolved ? call<T>(build(ref)) : result;
    });
  }

  return {
    appId: opts.appId,

    /**
     * The signature is built HERE rather than taken as an argument, so no caller can sign the wrong
     * string. `claimMessage` is the worker's `` `${app.id}${origin}${nonce}` ``, and the claimNonce
     * never appears in the body — the worker reads it from KV and compares.
     */
    async claim(input) {
      let sig: string;
      try {
        sig = await opts.sign(claimMessage(opts.appId, input.origin, input.nonce));
      } catch (err) {
        return {
          ok: false,
          code: err instanceof Error && "code" in err ? String((err as { code: unknown }).code) : "cannot_sign",
          message: err instanceof Error ? err.message : "This browser could not sign the claim.",
          status: 0,
        };
      }
      return call<ClaimAnswer>({
        method: "POST",
        path: `/apps/${opts.appId}/claim`,
        body: { json: { ref: input.ref, sig } },
        signed: false,
        read: json,
      });
    },

    getApp: () =>
      call<AppCard>({ method: "GET", path: `/apps/${opts.appId}`, signed: false, read: json }),

    listOrigins: () =>
      call<{ origins: OriginRow[] }>({
        method: "GET",
        path: `/apps/${opts.appId}/origins`,
        signed: true,
        read: json,
      }).then((r) => (r.ok ? { ok: true as const, value: r.value.origins } : r)),

    setOrigin: (origin, status) =>
      call<{ origins: OriginRow[] }>({
        method: "POST",
        path: `/apps/${opts.appId}/origins`,
        body: { json: { origin, status } },
        signed: true,
        read: json,
      }).then((r) => (r.ok ? { ok: true as const, value: r.value.origins } : r)),

    verifyOrigin: (origin) =>
      call<VerifyAnswer>({
        method: "POST",
        path: `/apps/${opts.appId}/origins/verify`,
        body: { json: { origin } },
        signed: true,
        read: json,
      }),

    putPublicBundle: (bytes, contentType = "application/json") =>
      call<{ etag: string | null }>({
        method: "PUT",
        path: `/apps/${opts.appId}/public-bundle`,
        body: { bytes, contentType },
        signed: true,
        read: async (res) => ({ etag: res.headers.get("ETag") }),
      }),

    /**
     * The same key, read. UNSIGNED, because the bundle is public by design and a GET that carried a
     * partial set of owner headers would be refused before it was ever read.
     *
     * A 404 becomes `null` rather than a refusal (see the note on the interface): "nothing is
     * published" is an answer, and the settings save needs it to be one.
     */
    getPublicBundle: () =>
      call<Uint8Array | null>({
        method: "GET",
        path: `/apps/${opts.appId}/public-bundle`,
        signed: false,
        read: async (res) => new Uint8Array(await res.arrayBuffer()),
      }).then((result) =>
        result.ok || (result.status !== 404 && result.code !== "not_found")
          ? result
          : { ok: true as const, value: null },
      ),

    /**
     * The workspace-authored document first, the bundle's own `site.json` second: which of the two
     * it was is the worker's `source`, and this side only ever reports it.
     *
     * A body that is not an object reads as `null` rather than as a document, because the one thing
     * that must not happen here is a form showing a host's error page as somebody's settings.
     */
    getSiteConfig: () =>
      call<{ config: unknown; source: string } | null>({
        method: "GET",
        path: `/apps/${opts.appId}/site-config`,
        signed: false,
        read: async (res) => {
          const body = ((await res.json()) ?? {}) as Record<string, unknown>;
          const document = body.config !== undefined ? body.config : body;
          if (!document || typeof document !== "object" || Array.isArray(document)) return null;
          return { config: document, source: typeof body.source === "string" ? body.source : "" };
        },
      }).then((result) =>
        result.ok || (result.status !== 404 && result.code !== "not_found")
          ? result
          : { ok: true as const, value: null },
      ),

    deletePublicBundle: () =>
      call<Record<string, never>>({
        method: "DELETE",
        path: `/apps/${opts.appId}/public-bundle`,
        signed: true,
        read: nothing,
      }),

    /**
     * `wait` is the conversations round's held request: the worker keeps it open until something lands
     * and answers 200 with an empty list when the hold times out. `lib/inbox-live.ts` owns the loop.
     *
     * `kind` IS OFFERED AND THE PANE DOES NOT USE IT. There is one cursor per app, and a drain
     * narrowed to `lead` would move that cursor over the messages and tasks in the same page without
     * handing them over — they would be behind the cursor and never read. The chips therefore filter
     * what has been drained (`filterConversations`), and this parameter waits for the day the wire
     * carries a cursor per kind.
     */
    drainInbox: (o = {}) =>
      call<InboxPage>({
        method: "GET",
        path: `/apps/${opts.appId}/inbox`,
        query: {
          ...(o.since ? { since: o.since } : {}),
          ...(o.includeDrained ? { includeDrained: "1" } : {}),
          ...(o.kind ? { kind: o.kind } : {}),
          ...(o.wait ? { wait: String(o.wait) } : {}),
        },
        signed: true,
        read: json,
      }),

    /**
     * `drainInbox` marks every item it hands over, which is why there may only ever be one of it in
     * flight (`lib/inbox-live.ts`). These are ordinary reads of a rolling window the worker keeps for
     * the retention period, so two tabs, a reload and a held poll can all ask at once and none of them
     * takes anything from the others. The one rule the STORE still keeps is a single held request per
     * open site — not for correctness but because a held request is a held connection.
     *
     * THE ANSWER IS READ TOLERANTLY. `/sites` is specified as a bare array with the retention fields
     * beside it, which is not a shape JSON has: it is read as `{ sites: […] }` and as a bare array,
     * because a worker being built in parallel may spell it either way and a sidebar that drew nothing
     * would be indistinguishable here from a website with no visitors.
     */
    listSites: () =>
      call<SitesAnswer>({
        method: "GET",
        path: `/apps/${opts.appId}/sites`,
        signed: true,
        read: async (res) => {
          const body = (await res.json()) as unknown;
          if (Array.isArray(body)) return { sites: body as SiteRow[] };
          const value = (body ?? {}) as Partial<SitesAnswer>;
          return {
            sites: Array.isArray(value.sites) ? value.sites : [],
            ...(value.retention ? { retention: value.retention } : {}),
            ...(typeof value.retentionHours === "number" ? { retentionHours: value.retentionHours } : {}),
          };
        },
      }),

    /**
     * `wait` is the drain's own held request, on a route that delivers nothing — so the 25-second
     * ceiling is the WORKER's and this side simply sends what it was asked for. `since` is a cursor
     * the last page handed back, and the store throws it away whenever the question changes
     * (`state/sites.ts`): a cursor answers "what is new since the page I already have", and a page
     * assembled for another site or another filter is not that page.
     */
    listSessions: (o = {}) =>
      call<SessionsPage>({
        method: "GET",
        path: `/apps/${opts.appId}/sessions`,
        query: {
          ...(o.origin ? { origin: o.origin } : {}),
          ...(o.since ? { since: o.since } : {}),
          ...(o.limit ? { limit: String(o.limit) } : {}),
          ...(o.wait ? { wait: String(o.wait) } : {}),
        },
        signed: true,
        read: async (res) => {
          const body = ((await res.json()) ?? {}) as Partial<SessionsPage>;
          return { sessions: Array.isArray(body.sessions) ? body.sessions : [], cursor: body.cursor ?? null };
        },
      }),

    getSession: (sessionId) =>
      call<SessionDetail>({
        method: "GET",
        path: `/apps/${opts.appId}/sessions/${encodeURIComponent(sessionId)}`,
        signed: true,
        read: async (res) => {
          // The worker answers `{ session: {…} }`; a bare session is read
          // too, so a fake or an older host cannot hand this pane an empty journey by envelope alone.
          const raw = ((await res.json()) ?? {}) as { session?: SessionDetail } & SessionDetail;
          const body = (raw.session ?? raw) as SessionDetail;
          return { ...body, events: Array.isArray(body.events) ? body.events : [] };
        },
      }),

    listErrors: (o = {}) =>
      call<ErrorRow[]>({
        method: "GET",
        path: `/apps/${opts.appId}/errors`,
        query: {
          ...(o.since ? { since: o.since } : {}),
          ...(o.limit ? { limit: String(o.limit) } : {}),
        },
        signed: true,
        read: async (res) => {
          const body = (await res.json()) as unknown;
          if (Array.isArray(body)) return body as ErrorRow[];
          const rows = (body as { errors?: unknown })?.errors;
          return Array.isArray(rows) ? (rows as ErrorRow[]) : [];
        },
      }),

    /**
     * "The owner is here." A 204 with nothing in it, signed like everything else, and the body it
     * signs is the literal `{}` — the worker hashes the body it was sent, so an empty body would be a
     * different canonical string and `bad_signature`.
     *
     * The answer is deliberately not read for a value: what the beat is FOR is the public card's
     * `ownerOnline`, which the embed reads on the visitor's side, and there is nothing here to learn.
     */
    presence: () =>
      call<Record<string, never>>({
        method: "POST",
        path: `/apps/${opts.appId}/presence`,
        body: { json: {} },
        signed: true,
        read: nothing,
      }),

    reply: (mid, reply) =>
      call<{ mid: string; repliedAt: string }>({
        method: "POST",
        path: `/apps/${opts.appId}/inbox/${mid}/reply`,
        body: { json: { reply } },
        signed: true,
        read: json,
      }),

    subscribePush: (subscription) =>
      call<{ endpoint: string; replaced: boolean; sending: boolean }>({
        method: "POST",
        path: `/apps/${opts.appId}/push-subscriptions`,
        body: { json: { subscription } },
        signed: true,
        read: json,
      }),

    listPush: () =>
      call<PushList>({ method: "GET", path: `/apps/${opts.appId}/push-subscriptions`, signed: true, read: json }),

    // The DELETE carries a body, and the body is signed like any other: the endpoint is the name of
    // the thing being forgotten and a signature that did not cover it would forget the wrong browser.
    deletePush: (endpoint) =>
      call<Record<string, never>>({
        method: "DELETE",
        path: `/apps/${opts.appId}/push-subscriptions`,
        body: { json: { endpoint } },
        signed: true,
        read: nothing,
      }),

    /**
     * THE WORKSPACE IS NOT SENT. It used to be the second field in this body, and the deployed worker
     * now refuses any value that differs from the column it already holds (`409 link_needs_workspace`,
     * §OB1) — a workspace is offered from the console and accepted through the three calls below.
     * Leaving the field out entirely is what the worker reads as "no opinion".
     */
    link: (input) =>
      call<LinkAnswer>({
        method: "POST",
        path: `/apps/${opts.appId}/link`,
        body: { json: { stAppId: input.stAppId ?? null } },
        signed: true,
        read: json,
      }),

    /**
     * §OB1's three doors, all signed with the link key — the second consent lives in the one browser
     * that holds it.
     *
     * The read is TOLERANT of a status it does not know: a host older than §OB1 has no route here and
     * answers 404, which is a refusal the panel already knows how to print, but a host answering some
     * later status must not become a card that claims a workspace is linked. Anything but the three
     * words is read as `none`.
     */
    getOverblast: () =>
      call<OverblastLinkAnswer>({
        method: "GET",
        path: `/apps/${opts.appId}/overblast`,
        signed: true,
        read: async (res) => {
          const body = ((await res.json()) ?? {}) as Partial<OverblastLinkAnswer>;
          const status = body.status === "offered" || body.status === "active" ? body.status : "none";
          return {
            status,
            workspaceName: typeof body.workspaceName === "string" ? body.workspaceName : null,
            linkId: typeof body.linkId === "string" ? body.linkId : null,
            expiresAt: typeof body.expiresAt === "string" ? body.expiresAt : null,
          };
        },
      }),

    // The id is inside the signed body, as the endpoint is on `deletePush`: a signature that did not
    // cover it would say yes to whichever offer happened to be pending when the request landed.
    acceptOverblast: (linkId) =>
      call<OverblastAccepted>({
        method: "POST",
        path: `/apps/${opts.appId}/overblast/accept`,
        body: { json: { linkId } },
        signed: true,
        read: async (res) => {
          const body = ((await res.json()) ?? {}) as Partial<OverblastAccepted>;
          return {
            status: "active",
            workspaceName: typeof body.workspaceName === "string" ? body.workspaceName : null,
            acceptedAt: typeof body.acceptedAt === "string" ? body.acceptedAt : null,
          };
        },
      }),

    // The body is `{}` and it is what is signed; the WORKSPACE is in the signed path, so the key's
    // consent names the one workspace it moves to and cannot be replayed onto another.
    adoptToWorkspace: (computerId, jwt) =>
      call<OverblastAdopted>({
        method: "POST",
        path: `/api/computers/${encodeURIComponent(computerId)}/infinite/apps/${opts.appId}/adopt`,
        onOrigin: true,
        headers: { Authorization: `Bearer ${jwt}` },
        body: { json: {} },
        signed: true,
        read: async (res) => {
          const body = ((await res.json()) ?? {}) as Partial<OverblastAdopted>;
          return {
            appId: typeof body.appId === "string" ? body.appId : opts.appId,
            name: typeof body.name === "string" ? body.name : null,
            snippet: typeof body.snippet === "string" ? body.snippet : null,
          };
        },
      }),

    // NO BODY, so the canonical string is signed over the empty one — which is the body the worker
    // reads on this route. There is nothing to name: an agent has at most one link.
    unlinkOverblast: () =>
      call<Record<string, never>>({
        method: "DELETE",
        path: `/apps/${opts.appId}/overblast`,
        signed: true,
        read: nothing,
      }),

    /**
     * A 413 is a refusal like any other and carries the host's own sentence about quota, this side
     * does not invent one, because only the host knows what the person has already used.
     */
    putPublish: (slug, files) =>
      publishCall<PublishAnswer>((id) => ({
        method: "PUT",
        path: `/apps/${id}/publish/${encodeURIComponent(slug)}`,
        body: { json: { files } },
        signed: true,
        read: async (res) => {
          const body = ((await res.json().catch(() => ({}))) ?? {}) as Partial<PublishAnswer>;
          return {
            // The host's URL when it gives one; `publishedUrl()` fills the gap for a host that
            // answers 204 or forgets the field, so the caller always has something to print.
            url: typeof body.url === "string" ? body.url : "",
            slug: typeof body.slug === "string" ? body.slug : slug,
            files: typeof body.files === "number" ? body.files : files.length,
            bytes: typeof body.bytes === "number" ? body.bytes : 0,
          };
        },
      })),

    deletePublish: (slug) =>
      publishCall<Record<string, never>>((id) => ({
        method: "DELETE",
        path: `/apps/${id}/publish/${encodeURIComponent(slug)}`,
        signed: true,
        read: nothing,
      })),

    /**
     * TOLERANT IN THREE SHAPES, for the reason `listSites` is: the worker answers
     * `{ sites, bytes, quotaBytes }`, an earlier draft of the door said `{ slugs }`, and a bare array
     * is what a host that lost its envelope would send. A pane drawing nothing would be
     * indistinguishable here from an agent that has published nothing, which is a different fact.
     */
    listPublish: () =>
      publishCall<PublishList>((id) => ({
        method: "GET",
        path: `/apps/${id}/publish`,
        signed: true,
        read: async (res) => {
          const body = ((await res.json()) ?? {}) as unknown;
          const envelope = (Array.isArray(body) ? {} : body) as { sites?: unknown; slugs?: unknown; bytes?: unknown; quotaBytes?: unknown };
          const raw = Array.isArray(body) ? body : Array.isArray(envelope.sites) ? envelope.sites : envelope.slugs;
          const rows = Array.isArray(raw) ? raw : [];
          return {
            sites: rows
              .filter((row): row is Record<string, unknown> => !!row && typeof row === "object")
              .map((row) => ({
                slug: String(row.slug ?? ""),
                url: typeof row.url === "string" ? row.url : "",
                files: typeof row.files === "number" ? row.files : 0,
                bytes: typeof row.bytes === "number" ? row.bytes : 0,
                updatedAt: typeof row.updatedAt === "string" ? row.updatedAt : null,
              }))
              .filter((row) => row.slug !== ""),
            bytes: typeof envelope.bytes === "number" ? envelope.bytes : 0,
            quotaBytes: typeof envelope.quotaBytes === "number" ? envelope.quotaBytes : null,
          };
        },
      })),

    embedOrigin: () =>
      call<string | null>({
        method: "GET",
        path: "/config",
        signed: false,
        read: async (res) => {
          const body = ((await res.json()) ?? {}) as { embedOrigin?: unknown };
          return typeof body.embedOrigin === "string" && body.embedOrigin ? body.embedOrigin : null;
        },
      }),
  };
}
