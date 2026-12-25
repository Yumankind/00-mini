/**
 * THE REGISTRY, AS THE VISITOR'S BROWSER TALKS TO IT — and NOT ONE BYTE BEFORE IT IS
 * REACHED FOR.
 *
 *   · the first `send_to_owner` — a visitor is trying to reach the owner;
 *   · the admin flow's Register — the owner is at step 5 of their own setup;
 *   · the stronger-brain card — somebody asked for a brain the site has to pay for.
 *
 * Until one of those happens this module is unreferenced code, the site has made no call to us, and
 * a website owner who reads their network tab sees their own origin and nothing else.
 *
 * ── EVERY REFUSAL IS TYPED ─────────────────────────────────────────────────────────────────────
 *
 * No exception escapes, no `null` stands in for six different reasons, and the worker's own `code`
 * is carried through with its sentence. The panel shows the sentence; the code is what the tests
 * and the branches read. A code this build has never heard of arrives as `unexpected` WITH the
 * server's own words, because a registry that grew a refusal is not a client that should crash.
 *
 * ── WHAT IT DOES NOT DO ────────────────────────────────────────────────────────────────────────
 *
 */

import type { Store } from "../index/store.js";
import { infiniteApiBase } from "./api-base.js";
import { DEFAULT_INBOX_CAPS, toInboxCaps, type InboxCaps } from "./caps.js";
import type { LeadContact } from "./leads.js";
import { clipDescriptor, type ElementDescriptor } from "../feedback/element.js";
import { EMPTY_BUNDLE, parsePublicBundle, type PublicBundle } from "./bundle.js";
import { bundleKey, claimUrlFor, readCachedBundle, type CachedBundle } from "./local.js";
import { deviceKeyKey, devicePublicJwk, ensureDeviceKey, signedHeaders, toBase64Url } from "./device.js";
import { assertFeedbackCanonical, feedbackSignError } from "../report/sign.js";
import { solveChallenge } from "./pow.js";
import { drawTeamFiles, filesLine, teamFiles } from "./team-files.js";
import { isBot } from "../bot.js";
import {
  createRegistryState,
  type AppStatus,
  type OriginStanding,
  type RegistryState,
  type RegistryStateStore,
} from "./state.js";

/** Every refusal this client can answer with: its own, and the worker's, in one union. */
export type RefusalCode =
  // this build, before any call is made
  | "not_connected"
  | "no_link_pub"
  | "not_registered"
  | "no_claim_nonce"
  | "dev_mode"
  | "network"
  | "bad_response"
  | "bundle_unreadable"
  | "no_bundle"
  | "origin_required"
  | "bad_request"
  | "bad_ref"
  | "bad_link_pub"
  | "ref_registered"
  | "ip_limited"
  | "already_claimed"
  | "origin_not_allowed"
  | "bad_public_key"
  | "app_not_available"
  | "device_limited"
  // the device challenge
  | "app_device_limited"
  | "challenge_required"
  | "bad_challenge"
  | "expired_challenge"
  | "replayed_challenge"
  | "challenge_failed"
  | "bot"
  | "bad_kind"
  | "text_required"
  | "text_too_long"
  | "contact_too_long"
  | "contact_required"
  | "transcript_too_long"
  | "page_too_long"
  | "inbox_full"
  | "rate_limited"
  // the journey route (2026-09-12)
  | "bad_session"
  | "bad_event"
  | "batch_too_large"
  | "too_many_events"
  // the signature, per the worker's `devices.ts`
  | "signature_required"
  | "signature_headers_incomplete"
  | "app_mismatch"
  | "stale_signature"
  | "unknown_device"
  | "device_blocked"
  | "bad_signature"
  | "replayed_signature"
  // the shapes every route can answer with
  | "not_found"
  | "unexpected";

export interface Refusal {
  ok: false;
  code: RefusalCode;
  /** A sentence for a person. The worker's own where there is one, ours where there is not. */
  message: string;
  /** `ip_limited`, `device_limited`, `rate_limited` — seconds. */
  retryAfter?: number;
  /** `ref_registered` carries the app that already holds this ref. */
  appId?: string;
  /** The server's `code` when it is one this build does not know. */
  serverCode?: string;
}

const KNOWN_CODES = new Set<string>([
  "origin_required", "bad_request", "bad_ref", "bad_link_pub", "ref_registered", "ip_limited",
  "already_claimed",
  "origin_not_allowed", "bad_public_key", "app_not_available", "device_limited",
  "app_device_limited", "challenge_required", "bad_challenge", "expired_challenge", "replayed_challenge", "bot",
  "bad_kind", "text_required", "text_too_long", "contact_too_long", "contact_required",
  "transcript_too_long", "page_too_long", "inbox_full", "rate_limited",
  "bad_session", "bad_event", "batch_too_large", "too_many_events",
  "signature_required", "signature_headers_incomplete", "app_mismatch", "stale_signature",
  "unknown_device", "device_blocked", "bad_signature", "replayed_signature",
]);

const refuse = (code: RefusalCode, message: string, extra: Partial<Refusal> = {}): Refusal => ({
  ok: false,
  code,
  message,
  ...extra,
});

// ── What each call answers with ─────────────────────────────────────────────────────────────────

export interface RegisteredApp {
  ok: true;
  appId: string;
  status: AppStatus;
  /** Only the browser that registered holds one; a browser that merely learned the id has null. */
  claimNonce: string | null;
  originStanding: OriginStanding;
  /** True when THIS call created the app, false when it was already there. */
  fresh: boolean;
}

/**
 * WHAT THE CARD SAYS ABOUT A LINKED OVERBLAST WORKSPACE (§OB1, in the worker's own words).
 *
 * `linked` is the two consents of §OB1 both having happened with nobody having revoked since. The
 * other three say which of the workspace's doors THIS host serves, so a newer embed meeting an older
 * worker reads false and stays at the level it has rather than calling a route that answers 404.
 *
 * THERE IS NO `cid` HERE AND THERE NEVER WILL BE. The workspace's id is the key to its public
 * `/social/webchat/:cid/*` routes, and the embed does not need it: every call it makes goes through
 * `/infinite/apps/:id/overblast/*`, where the app in the path is what the worker reads the link from.
 */
export interface OverblastCard {
  linked: boolean;
  /** Shown to a visitor when a person takes the conversation over. Null on an older worker. */
  workspaceName: string | null;
  brain: boolean;
  knowledge: boolean;
  tasks: boolean;
  /**
   * The host serves the visitor door: history, the card, the menu, the
   * forms and the task strip. False on an older worker, which is a site that stays as it was.
   */
  visitor: boolean;
  /** The Turnstile site key the brain door asks for on a device's first send, or null. */
  humanCheck: string | null;
  /**
   * The host makes per-page suggested questions. Absent or false on an older worker,
   * which is a site whose chips stay the owner's own.
   */
  suggestions?: boolean;
}

export interface AppCard {
  ok: true;
  appId: string;
  ref: string;
  status: AppStatus;
  hasPublicBundle: boolean;
  originStanding: OriginStanding;
  /**
   * IS THE OWNER THERE? Seen within 120 s, as the WORKER decides it — this side never
   * computes presence from `ownerSeenAt`, because the window is the worker's rule and two places that
   * both know it are one place that will disagree. `null` on a worker that does not answer it yet,
   * and `null` is the answer the panel shows no presence row for.
   */
  ownerOnline: boolean | null;
  ownerSeenAt: string | null;
  /** `free` (48 h) or `paid` (720 h), and the hours themselves, which is what the visitor is told. */
  retention: "free" | "paid" | null;
  retentionHours: number | null;
  /** §OB1. Always present on this side: a worker that says nothing about it is a site with no link. */
  overblast: OverblastCard;
}

/** A fresh claim code, minted for this browser because it holds none. */
export interface ReissuedClaim {
  ok: true;
  appId: string;
  status: AppStatus;
  claimNonce: string;
  /** The app's REGISTRATION origin — what the claim signature is taken over, so nothing guesses it. */
  origin: string;
}

export interface RegisteredDevice {
  ok: true;
  deviceId: string;
  /** Read, never hardcoded: `registry/caps.ts` holds the shape and the fallbacks, and says why. */
  caps: InboxCaps;
}

export interface PostedItem {
  ok: true;
  mid: string;
  createdAt: string;
}

/** One item of this device's own conversation with the owner, and the owner's reply if it came. */
export interface VisitorMessage {
  mid: string;
  kind: string;
  text: string;
  createdAt: string;
  reply: string | null;
  repliedAt: string | null;
}

/**
 * WHAT A LINKED APP'S POLL ALSO ANSWERS (§OB4) — the workspace's half of the same request.
 *
 * `team` is every outgoing message on this device's website chat that the embed did not write: a
 * person on the team, typing in the console, the Mac or the phone. `agentPaused` is that team having
 * taken the conversation over (the console's per-conversation switch), which the embed obeys by not
 * calling the brain at all. `engineOnline` is the second half of "somebody is there" for a linked
 * app: the workspace's own 00 engine is connected even though the owner's 00 Mini is closed.
 *
 * Absent on a site with no link, which is how the panel tells "no workspace" from "nobody there".
 */
export interface TeamReply {
  id: string;
  /** What they wrote; the files' names where they wrote nothing. */
  text: string;
  createdAt: string | null;
  by: string | null;
  /** Its files, put into the row that shows it (`team-files.ts`); absent when there are none. */
  draw?: (row: HTMLElement, drawn?: boolean) => void;
}

export interface WorkspacePoll {
  team: TeamReply[];
  agentPaused: boolean;
  engineOnline: boolean;
}

export interface Messages {
  ok: true;
  messages: VisitorMessage[];
  /** §OB4, on a linked app only. */
  workspace?: WorkspacePoll;
  /**
   * The card's `ownerOnline`, RE-READ AFTER THE HOLD. A long poll may have been parked for 25 s, and
   * the whole reason this field rides on the answer rather than being fetched again is that gap.
   * `undefined` on a worker that does not send it at all.
   */
  ownerOnline?: boolean | null;
}

export interface LoadedBundle {
  ok: true;
  bundle: PublicBundle;
  etag: string | null;
  /** True when the worker answered 304 and this is the copy already in IndexedDB. */
  cached: boolean;
}

export type RegisterResult = RegisteredApp | Refusal;
export type AppCardResult = AppCard | Refusal;
export type ClaimNonceResult = ReissuedClaim | Refusal;
export type DeviceResult = RegisteredDevice | Refusal;
export type InboxResult = PostedItem | Refusal;
export type MessagesResult = Messages | Refusal;
export type BundleResult = LoadedBundle | Refusal;

export interface InboxInput {
  kind: "message" | "lead" | "task";
  text: string;
  /**
   * The wire's OBJECT, not a string. A `lead` that carries a contact object must carry
   * an email or a phone in it or the worker answers `contact_required`; a `lead` with NO contact field
   * at all is accepted, which is what a visitor who declined the form still sends.
   */
  contact?: LeadContact;
  /**
   * The conversation, so the owner's inbox shows a chat and not a bare line. Clipped on THIS side —
   * the worker answers `transcript_too_long` rather than truncating, and the visitor is told when the
   * earliest lines were left out (`registry/leads.ts`, `renderTranscript`).
   */
  transcript?: string;
  /** `location.pathname + location.search`. The ORIGIN is never sent: the worker reads it off Origin. */
  page?: string;
  /**
   * WHAT THE VISITOR POINTED AT.
   *
   * A record of one element on the page — a selector the owner can paste, the role and words a person
   * recognises it by, and where on the screen it was (`feedback/element.ts`). Absent on every other
   * kind of item, and absent on feedback about a page rather than a thing on it.
   *
   * It is clipped to `ELEMENT_JSON_MAX` characters of JSON by `postInbox` below, which is where the
   * body is built — the same reasoning as the transcript's clip, one field along. THE WORKER IS GAINING
   * THIS FIELD IN A PARALLEL CHANGE; until it lands the route ignores unknown fields, so it is sent now
   * and the item simply arrives without it.
   */
  element?: ElementDescriptor | null;
  /**
   * THE PROBLEM REPORT THIS MESSAGE ALSO FILED (2026-10-15; `report/own.ts`), so the owner's inbox can draw
   * the pick as a link to the task. The worker's inbox route reads only the fields it knows today, so this
   * is accepted and dropped until it learns it.
   */
  reportId?: string;
}

/**
 * ONE BATCH OF JOURNEY, as `POST /apps/:id/telemetry` takes it (2026-09-12).
 *
 * The shape is the wire's and is built by `journey/telemetry.ts`; this module's only job is to sign it
 * and to report what came back. It is typed `unknown[]` for the events on purpose — the batcher owns
 * the event shape, and a second copy of it here would be a second thing to keep in step.
 */
export interface TelemetryPost {
  sessionId: string;
  startedAt: string;
  viewport?: { w: number; h: number };
  lang?: string;
  referrerHost?: string;
  events: unknown[];
}

/**
 * What the route answered. `status` is carried because it is what the batcher branches on: 429 is a
 * later, 400 is a never, and everything else is "try the next cycle".
 */
export interface TelemetryPosted {
  ok: boolean;
  status: number;
  sampled?: boolean;
  retentionHours?: number | null;
  code?: string;
  message?: string;
}

/** A signed batch, ready for `fetch(..., { keepalive: true })` with no `await` in front of it. */
export interface PreparedPost {
  url: string;
  body: string;
  headers: Record<string, string>;
  count: number;
}

export interface ClientOptions {
  origin: string;
  ref: string;
  store: Store;
  fetchImpl: typeof fetch;
  linkPub: () => string | null;
  base?: string;
  nowMs?: () => number;
  /**
   * The state store the caller has already read (`registry/gate.ts` holds one, because the loader
   * reads this browser's record at level 0 without ever fetching this module). Absent ⇒ one is made
   * here, which is what a test that builds the client directly does.
   */
  state?: RegistryStateStore;
}

export interface RegistryClient {
  configured(): boolean;
  /** The state as last read or written, with no round trip. */
  state(): RegistryState;
  /** Read the persisted record. No network, ever — the loader calls this at level 0. */
  load(): Promise<RegistryState>;
  register(): Promise<RegisterResult>;
  /** A fresh claim code for THIS browser, on the site's own door. See the implementation. */
  requestClaimNonce(): Promise<ClaimNonceResult>;
  getApp(appId: string): Promise<AppCardResult>;
  registerDevice(): Promise<DeviceResult>;
  /**
   * REGISTER IN THE BACKGROUND (2026-09-27), so the chat is ready when the visitor clicks: the device
   * challenge is solved and the device registered in idle time after the page loads. Once per page:
   * a second call answers the first one's promise. `details` sends the opt-in visitor details once per
   * tab after it (only when the site's `visitorDetails` is on; the loader decides).
   */
  prewarm(opts?: { details?: boolean }): Promise<DeviceResult>;
  /** Prove a challenge for a device older than the challenge (`device_unverified`). True when verified. */
  verifyDevice(): Promise<boolean>;
  /**
   * "CLEAR MEMORY", ON THE WORKER (2026-09-27): `POST overblast/visitor/forget`, so this device's website
   * chat history starts over there too. True when the
   * worker recorded it. Never registers a device: a browser with none has no history to hide.
   */
  forgetVisitor(): Promise<boolean>;
  /**
   * "FORGET ME ON THIS DEVICE": the worker marks this device forgotten (every door
   * then refuses its key, `403 forgotten`), and this browser drops the key and the device id whatever the
   * worker said, so the next visit is a new visitor. `true` when the worker recorded it; `false` when only
   * this browser forgot (an older worker without the door, no device yet, or no network).
   */
  forgetMe(): Promise<boolean>;
  postInbox(input: InboxInput): Promise<InboxResult>;
  /**
   * ONE BATCH OF JOURNEY (2026-09-12). Device-signed like the inbox, and answering the route's own
   * `{ ok, sampled, retentionHours }` rather than this module's usual union — the batcher in
   * `m/telemetry.js` branches on the STATUS (429 waits, 400 drops), which a `Refusal` erases.
   */
  postTelemetry(batch: TelemetryPost): Promise<TelemetryPosted>;
  /** Sign one batch and hand it back ready to issue, for the unload path. See `journey/telemetry.ts`. */
  prepareTelemetry(batch: TelemetryPost): Promise<PreparedPost | null>;
  /** Issue a pre-signed batch with `keepalive`, synchronously. True when the request went out. */
  fireTelemetry(prepared: PreparedPost): boolean;
  /** `wait` in seconds makes this a long poll; the worker clamps it (`registry/poll.ts`). */
  pollMessages(since?: string | null, wait?: number): Promise<MessagesResult>;
  /**
   * The five device headers for one request of somebody else's (§OB2, §OB3, §OB4). `null` where this
   * browser has no device yet. `m/overblast.js` is handed this rather than a key; see the body.
   */
  signFor(input: { method: string; url: string; body: string }): Promise<Record<string, string> | null>;
  /**
   * SIGN A FEEDBACK REPORT'S CANONICAL STRING FOR THE FEEDBACK LIBRARY (2026-10-15; `report/sign.ts`):
   * base64url raw r‖s over its UTF-8, and only for `overblast-feedback-v1\n<this device>\n<ms>\n<nonce>\n<hash>`.
   * Throws `FeedbackSignError` (`forgotten`, `no_device`, `bad_prefix`, `bad_shape`, `foreign_device`).
   */
  signFeedback(canonical: string): Promise<string>;
  /** The caps the last device registration answered with, or `registry/caps.ts`'s fallbacks. */
  caps(): InboxCaps;
  getPublicBundle(): Promise<BundleResult>;
  /** The bundle already in IndexedDB, or null. No network — this is what carrier 1 reads on load. */
  cachedBundle(): Promise<CachedBundle | null>;
  /** `<product origin>/?claim=<appId>&nonce=…&origin=…`, or null when this browser cannot claim. */
  claimUrl(productOrigin: string): string | null;
}

export type { CachedBundle };

interface Answer {
  status: number;
  body: Record<string, unknown>;
  retryAfter: number | undefined;
}

export function createRegistryClient(opts: ClientOptions): RegistryClient {
  const base = (opts.base ?? infiniteApiBase()).replace(/\/+$/, "");
  const now = opts.nowMs ?? Date.now;
  const state: RegistryStateStore =
    opts.state ?? createRegistryState({ store: opts.store, origin: opts.origin, ref: opts.ref });
  /** Set once a conditional GET has been refused by CORS preflight — see `getPublicBundle`. */
  let conditionalGetWorks = true;
  /**
   * The caps the worker last answered a device registration with.
   *
   */
  let lastCaps: InboxCaps = DEFAULT_INBOX_CAPS;

  const notConnected = (): Refusal =>
    refuse(
      "not_connected",
      "This agent is not connected to a registry yet, so there is nothing to register with and no inbox to send to.",
    );

  /**
   * One call, with the worker's refusal shapes read once.
   *
   */
  const call = async (
    method: string,
    path: string,
    init: { body?: string; headers?: Record<string, string> } = {},
  ): Promise<Answer | Refusal> => {
    let res: Response;
    try {
      res = await opts.fetchImpl(`${base}${path}`, {
        method,
        mode: "cors",
        // NEVER credentials: the worker answers `Access-Control-Allow-Origin: <origin>` and a device
        // signature is the only credential in this module. A cookie here would be an identity the
        // plan says a visitor does not have.
        credentials: "omit",
        headers: { ...(init.body ? { "content-type": "application/json" } : {}), ...init.headers },
        ...(init.body === undefined ? {} : { body: init.body }),
      });
    } catch (err) {
      return refuse("network", `The registry could not be reached (${String(err)}).`);
    }
    const retryAfterHeader = Number(res.headers.get("retry-after"));
    let body: Record<string, unknown> = {};
    try {
      const text = await res.text();
      const parsed: unknown = text ? JSON.parse(text) : {};
      body = parsed && typeof parsed === "object" && !Array.isArray(parsed) ? (parsed as Record<string, unknown>) : {};
    } catch {
      if (res.ok) return refuse("bad_response", `The registry answered ${res.status} with something that is not JSON.`);
    }
    return {
      status: res.status,
      body,
      retryAfter: Number.isFinite(retryAfterHeader) && retryAfterHeader > 0 ? retryAfterHeader : undefined,
    };
  };

  const isRefusal = (v: Answer | Refusal): v is Refusal => "ok" in v && v.ok === false;

  /** The worker's `{ error, code }` turned into ours, with its sentence kept. */
  const fromAnswer = (answer: Answer): Refusal => {
    const serverCode = typeof answer.body.code === "string" ? answer.body.code : "";
    const message =
      typeof answer.body.error === "string" && answer.body.error
        ? answer.body.error
        : `The registry answered ${answer.status}.`;
    const retryAfter =
      answer.retryAfter ?? (typeof answer.body.retryAfter === "number" ? answer.body.retryAfter : undefined);
    if (answer.status === 404 && !KNOWN_CODES.has(serverCode)) {
      return refuse("not_found", "This agent is not registered here.", { ...(serverCode ? { serverCode } : {}) });
    }
    if (KNOWN_CODES.has(serverCode)) {
      return refuse(serverCode as RefusalCode, message, {
        ...(retryAfter === undefined ? {} : { retryAfter }),
        ...(typeof answer.body.appId === "string" ? { appId: answer.body.appId } : {}),
      });
    }
    return refuse("unexpected", message, {
      ...(serverCode ? { serverCode } : {}),
      ...(retryAfter === undefined ? {} : { retryAfter }),
    });
  };

  const readStanding = (value: unknown): OriginStanding => {
    const status = (value as { status?: unknown } | null)?.status;
    return status === "allowed" || status === "requested" || status === "verified" || status === "blocked"
      ? status
      : "unknown";
  };

  const asStatus = (value: unknown): AppStatus | null =>
    value === "dev" || value === "unclaimed" || value === "claimed" ? value : null;

  /**
   * The card's workspace block, re-typed key by key (§OB1).
   *
   * Same rule as everything else this file reads off a wire, with one extra reason: this block is
   * what decides whether a visitor's questions are sent to a third party at all, so a field that is
   * not a boolean reads as false. An absent block, which is what every worker without this round
   * answers, is a site with no workspace, which is the site the embed has always been.
   */
  const toOverblastCard = (value: unknown): OverblastCard => {
    const v = (typeof value === "object" && value !== null && !Array.isArray(value) ? value : {}) as Record<string, unknown>;
    const linked = v.linked === true;
    return {
      linked,
      workspaceName: typeof v.workspaceName === "string" && v.workspaceName ? v.workspaceName.slice(0, 120) : null,
      // A door is only open on a site that HAS a workspace: `linked` gates the other three here, so
      // no caller has to remember to ask both questions.
      brain: linked && v.brain === true,
      knowledge: linked && v.knowledge === true,
      tasks: linked && v.tasks === true,
      visitor: linked && v.visitor === true,
      humanCheck: linked && typeof v.humanCheck === "string" && /^[A-Za-z0-9_-]{4,100}$/.test(v.humanCheck) ? v.humanCheck : null,
      ...(linked && v.suggestions === true ? { suggestions: true } : {}),
    };
  };


  /**
   * Register this site's app, on first need.
   *
   * NOTE what a browser does not learn this way: the CLAIM NONCE is minted once, at registration,
   * and handed only to the browser that registered. A second browser therefore gets
   * `claimNonce: null` here — and then asks for one of its own through `requestClaimNonce`, which is
   * the site's door rather than this call's answer.
   *
   * ── THE 200, AND WHY THE 409 ROAD STAYS (2026-09-25) ───────────────────────────────────────────
   *
   * The 409 above was the answer for every visitor after a site's first, and the browser prints a
   * 409 red in the console whatever this code then makes of it: a working page on every site,
   * mini.0-0.chat's own landing included, looked broken to anyone who opened devtools. The worker now
   * answers the site's own next visitor (an origin that is `allowed` or `verified` for the app)
   * `200 { appId, status, origin, originStanding, hasPublicBundle, registered: true }` — the same
   * conclusion the card read below reaches, given directly, with no card read after it. `origin` is
   * the REGISTRATION origin, the string a claim is signed over, exactly as in the 201.
   *
   */
  const register = async (): Promise<RegisterResult> => {
    if (base.includes(".invalid")) return notConnected();
    const known = state.current();
    if (known.appId && known.status) {
      return {
        ok: true,
        appId: known.appId,
        status: known.status,
        claimNonce: known.claimNonce,
        originStanding: known.originStanding,
        fresh: false,
      };
    }
    const linkPub = opts.linkPub();
    if (!linkPub) {
      return refuse(
        "no_link_pub",
        "This snippet does not carry the owner's agent key yet, so it cannot be registered. Add `linkPub` to the site settings from the 00 Mini app.",
      );
    }

    const answer = await call("POST", "/apps/register", {
      body: JSON.stringify({ ref: opts.ref, origin: opts.origin, linkPub, mode: "auto" }),
    });
    if (isRefusal(answer)) return answer;

    if (answer.status === 201) {
      const status = asStatus(answer.body.status);
      const appId = typeof answer.body.appId === "string" ? answer.body.appId : "";
      if (!appId || !status) return refuse("bad_response", "The registry created an app it did not name.");
      const claimNonce = typeof answer.body.claimNonce === "string" ? answer.body.claimNonce : null;
      await state.write({
        appId,
        status,
        claimNonce,
        originStanding: "allowed",
        // The worker echoes the REGISTRATION origin, which is the string the claim is signed over.
        // `www.shop.example` running a snippet registered at `shop.example` must not sign its own.
        ...(typeof answer.body.origin === "string" ? { claimOrigin: answer.body.origin } : {}),
      });
      return { ok: true, appId, status, claimNonce, originStanding: "allowed", fresh: true };
    }

    if (answer.status === 200) {
      // The site's own next visitor, answered quietly. Written exactly as the allowed/verified branch
      // of the 409 road writes it, so nothing downstream can tell which worker it met — plus the
      // registration origin, which that road never learned and a later claim link wants.
      const status = asStatus(answer.body.status);
      const appId = typeof answer.body.appId === "string" ? answer.body.appId : "";
      const standing = answer.body.originStanding;
      // Only the two standings a 200 may carry are believed: a 200 claiming `requested` would be a
      // worker contradicting itself, and the honest reading of that is a malformed answer, not a pass.
      if (!appId || !status || (standing !== "allowed" && standing !== "verified")) {
        return refuse("bad_response", "The registry said this app is registered without saying which, or for whom.");
      }
      await state.write({
        appId,
        status,
        originStanding: standing,
        claimNonce: null,
        ...(typeof answer.body.hasPublicBundle === "boolean" ? { hasPublicBundle: answer.body.hasPublicBundle } : {}),
        ...(typeof answer.body.origin === "string" ? { claimOrigin: answer.body.origin } : {}),
      });
      return { ok: true, appId, status, claimNonce: null, originStanding: standing, fresh: false };
    }

    const refusal = fromAnswer(answer);
    if (refusal.code !== "ref_registered" || !refusal.appId) return refusal;

    const card = await getApp(refusal.appId);
    if (!card.ok) return refusal;
    if (card.originStanding === "allowed" || card.originStanding === "verified") {
      await state.write({
        appId: card.appId,
        status: card.status,
        originStanding: card.originStanding,
        hasPublicBundle: card.hasPublicBundle,
      });
      return {
        ok: true,
        appId: card.appId,
        status: card.status,
        claimNonce: null,
        originStanding: card.originStanding,
        fresh: false,
      };
    }
    await state.write({ originStanding: card.originStanding });
    return { ...refusal, retryAfter: undefined, appId: card.appId };
  };

  /** The loader's card: public, thin, and the one call that needs no identity of any kind. */
  async function getApp(appId: string): Promise<AppCardResult> {
    if (base.includes(".invalid")) return notConnected();
    const answer = await call("GET", `/apps/${encodeURIComponent(appId)}`);
    if (isRefusal(answer)) return answer;
    if (answer.status !== 200) return fromAnswer(answer);
    const status = asStatus(answer.body.status);
    const id = typeof answer.body.appId === "string" ? answer.body.appId : "";
    if (!id || !status) return refuse("bad_response", "The registry described an app it did not name.");
    const retention = answer.body.retention;
    return {
      ok: true,
      appId: id,
      ref: typeof answer.body.ref === "string" ? answer.body.ref : opts.ref,
      status,
      hasPublicBundle: answer.body.hasPublicBundle === true,
      originStanding: readStanding(answer.body.origin),
      // Re-typed rather than cast: a card that says `"ownerOnline": "yes"` is a card that knows
      // nothing, and `null` is the reading the panel shows no presence row for.
      ownerOnline: typeof answer.body.ownerOnline === "boolean" ? answer.body.ownerOnline : null,
      ownerSeenAt: typeof answer.body.ownerSeenAt === "string" ? answer.body.ownerSeenAt : null,
      retention: retention === "free" || retention === "paid" ? retention : null,
      retentionHours:
        typeof answer.body.retentionHours === "number" && Number.isFinite(answer.body.retentionHours)
          ? Math.trunc(answer.body.retentionHours)
          : null,
      overblast: toOverblastCard(answer.body.overblast),
    };
  }

  /**
   * WHY THE DOOR IS THE SITE'S AND NOT A SIGNATURE. The unclaimed app is exactly the one whose owner
   * cannot prove anything yet, so there is nothing to sign with. The call is therefore
   * UNAUTHENTICATED and ORIGIN-GATED: the worker answers only a browser standing on an origin the
   * app already answers (`allowed` or `verified`), which is this very admin flow. That gives nothing
   * away — the nonce is not a credential on its own, and claiming still takes an ed25519 signature
   * under the link key, which nobody on the site's origin has.
   *
   * NO BODY AND NO SIGNATURE, deliberately: a partial header set is `signature_headers_incomplete`
   * at the worker, refused before the call is ever looked at.
   *
   * The new nonce REPLACES the stored one at the worker — two live nonces would be two live claims —
   * so the old one stops verifying, and this browser overwrites its own copy in the same breath.
   * `origin` comes back from the worker rather than being assumed, because it is the app's
   * REGISTRATION origin and the claim signature is taken over that string.
   */
  const requestClaimNonce = async (): Promise<ClaimNonceResult> => {
    if (base.includes(".invalid")) return notConnected();
    const appId = state.current().appId;
    if (!appId) {
      return refuse("not_registered", "This site has no agent registered here yet, so there is no claim to re-issue.");
    }
    const answer = await call("POST", `/apps/${encodeURIComponent(appId)}/claim-nonce`);
    if (isRefusal(answer)) return answer;

    if (answer.status === 200) {
      const claimNonce = typeof answer.body.claimNonce === "string" ? answer.body.claimNonce : "";
      if (!claimNonce) return refuse("bad_response", "The registry issued a claim code it did not send.");
      const status = asStatus(answer.body.status) ?? state.current().status ?? "unclaimed";
      const origin = typeof answer.body.origin === "string" ? answer.body.origin : opts.origin;
      await state.write({ claimNonce, status, claimOrigin: origin });
      return { ok: true, appId, status, claimNonce, origin };
    }

    const refusal = fromAnswer(answer);
    if (refusal.code === "already_claimed") {
      // The answer is not an error to argue with: somebody has claimed this app since this browser
      // last looked. Re-read the card so the panel shows what is true now rather than a dead button,
      // and drop the nonce this browser was holding — it can never be spent.
      const card = await getApp(appId);
      if (card.ok) {
        await state.write({
          status: card.status,
          originStanding: card.originStanding,
          hasPublicBundle: card.hasPublicBundle,
          claimNonce: null,
        });
      }
    }
    return refusal;
  };

  /** The app id, registering first if this browser has not got one. */
  const ensureApp = async (): Promise<{ appId: string } | Refusal> => {
    const known = state.current();
    if (known.appId) return { appId: known.appId };
    const registered = await register();
    return registered.ok ? { appId: registered.appId } : registered;
  };


  /**
   * THE DEVICE CHALLENGE (2026-09-27): `GET /apps/:id/challenge`, solved here (`pow.ts`). `null` when the
   * host asks for none (`{ required: false }`); a `Refusal` when it will not hand one out (a robot, a
   * network that asked too often) or the solve failed.
   */
  const solvedChallenge = async (
    appId: string,
  ): Promise<{ challenge: { challengeId: string; nonce: string }; solveMs: number; inWorker: boolean } | null | Refusal> => {
    const answer = await call("GET", `/apps/${encodeURIComponent(appId)}/challenge`);
    if (isRefusal(answer)) return answer;
    // A worker older than the challenge has no such door: register as before, and it asks for none.
    if (answer.status === 404 && answer.body.code === undefined) return null;
    if (answer.status !== 200) return fromAnswer(answer);
    if (answer.body.required === false) return null;
    const { challengeId, salt, difficulty } = answer.body;
    if (typeof challengeId !== "string" || typeof salt !== "string" || typeof difficulty !== "number") {
      return refuse("bad_response", "The registry handed out a check this browser cannot read.");
    }
    try {
      const solved = await solveChallenge({ salt, difficulty }, now);
      return { challenge: { challengeId, nonce: solved.nonce }, solveMs: solved.ms, inWorker: solved.inWorker };
    } catch (err) {
      return refuse("challenge_failed", `This browser could not finish the check (${String(err)}).`);
    }
  };

  /** One registration at a time: the background one and a click never mint two devices. */
  let registering: Promise<DeviceResult> | null = null;

  const registerDevice = (): Promise<DeviceResult> => {
    registering ??= registerDeviceNow().finally(() => {
      registering = null;
    });
    return registering;
  };

  const registerDeviceNow = async (): Promise<DeviceResult> => {
    if (base.includes(".invalid")) return notConnected();
    // A ROBOT REGISTERS NOTHING (`../bot.ts`), whichever loader brought it here.
    if (isBot(typeof navigator === "undefined" ? undefined : navigator)) return refuse("bot", "Automated browsers do not chat.");
    const app = await ensureApp();
    if ("ok" in app) return app;
    const pair = await ensureDeviceKey(opts.store, opts.origin, opts.ref);
    let devicePub;
    try {
      devicePub = await devicePublicJwk(pair);
    } catch (err) {
      return refuse("bad_public_key", `This browser could not mint a device key (${String(err)}).`);
    }
    const solved = await solvedChallenge(app.appId);
    if (solved && "ok" in solved) return solved;
    const answer = await call("POST", `/apps/${encodeURIComponent(app.appId)}/devices`, {
      body: JSON.stringify({ devicePub, ...(solved ?? {}) }),
    });
    if (isRefusal(answer)) return answer;
    if (answer.status !== 201) return fromAnswer(answer);
    const deviceId = typeof answer.body.deviceId === "string" ? answer.body.deviceId : "";
    if (!deviceId) return refuse("bad_response", "The registry registered a device it did not name.");
    // The caps the wire answered with, kept for the panel: a transcript is clipped to the length the
    // WORKER named, and `caps.ts` is the only place any of these numbers is written down.
    lastCaps = toInboxCaps(answer.body.caps);
    await state.write({ deviceId });
    return { ok: true, deviceId, caps: lastCaps };
  };

  /** A device older than the challenge proves one, in place (`POST /apps/:id/devices/me/verify`). */
  const verifyDevice = async (): Promise<boolean> => {
    const known = state.current();
    if (!known.appId || !known.deviceId || base.includes(".invalid")) return false;
    const solved = await solvedChallenge(known.appId);
    if (solved && "ok" in solved) return false;
    const signed = await signedCall("POST", `/apps/${encodeURIComponent(known.appId)}/devices/me/verify`, JSON.stringify(solved ?? {}));
    return !("ok" in signed) && signed.answer.status === 204;
  };

  const forgetVisitor = async (): Promise<boolean> => {
    const known = state.current();
    // The guard `signedCall` does not have: it would register a device to sign with, and a clear is not
    // the moment to spend a device row on a browser that never had a conversation to forget.
    if (!known.appId || !known.deviceId || base.includes(".invalid")) return false;
    const signed = await signedCall("POST", `/apps/${encodeURIComponent(known.appId)}/overblast/visitor/forget`, "");
    return !("ok" in signed) && signed.answer.status === 200;
  };

  const forgetMe = async (): Promise<boolean> => {
    const known = state.current();
    let recorded = false;
    if (known.appId && known.deviceId && !base.includes(".invalid")) {
      try {
        const signed = await signedCall("POST", `/apps/${encodeURIComponent(known.appId)}/overblast/visitor/forget-me`, "");
        recorded = !("ok" in signed) && signed.answer.status === 200;
      } catch {
        recorded = false;
      }
    }
    // The browser's half happens whatever the worker answered: the key and the device it signs for go.
    try {
      await opts.store.del(deviceKeyKey(opts.origin, opts.ref));
    } catch {
      /* a store that will not delete held nothing it could hand back */
    }
    // `forgotten` for the rest of the page: the feedback page API lends no device after this (`report/api.ts`).
    await state.write({ deviceId: null, forgotten: true });
    // The background registration's answer was about that device: a later call must not be handed it again.
    prewarmed = null;
    return recorded;
  };

  /**
   * THE OPT-IN VISITOR DETAILS: what
   * the browser says of itself, once per tab. Only called when the site's `visitorDetails` is on, and
   * the worker stores nothing when it is not. The browser, OS and device come from the User-Agent header
   * the request carries anyway; the address is never read by anything here.
   */
  const sendDetails = async (): Promise<void> => {
    const known = state.current();
    const key = `00mini:details:${opts.ref}`;
    try {
      if (!known.appId || sessionStorage.getItem(key)) return;
      sessionStorage.setItem(key, "1");
    } catch {
      // No session storage: send once for this page, which is what the flag was for.
    }
    const nav = typeof navigator === "undefined" ? undefined : navigator;
    let referrerHost = "";
    try {
      const r = document.referrer ? new URL(document.referrer) : null;
      referrerHost = r && r.host !== location.host ? r.hostname : "";
    } catch {
      /* no referrer */
    }
    let timezone = "";
    try {
      timezone = Intl.DateTimeFormat().resolvedOptions().timeZone || "";
    } catch {
      /* no Intl */
    }
    const body = JSON.stringify({
      timezone,
      language: nav?.language ?? "",
      screen: typeof screen === "undefined" ? "" : `${screen.width}x${screen.height}`,
      referrerHost,
      landingPath: location.pathname,
      touch: nav?.maxTouchPoints ?? 0,
    });
    await signedCall("POST", `/apps/${encodeURIComponent(known.appId!)}/devices/me/details`, body);
  };

  let prewarmed: Promise<DeviceResult> | null = null;
  const prewarm = (p: { details?: boolean } = {}): Promise<DeviceResult> => {
    prewarmed ??= (async (): Promise<DeviceResult> => {
      const known = state.current();
      const result: DeviceResult = known.deviceId ? { ok: true, deviceId: known.deviceId, caps: lastCaps } : await registerDevice();
      if (result.ok && p.details) await sendDetails().catch(() => undefined);
      return result;
    })();
    // A failure is not kept: the next call (Retry, or the visitor's click) tries again.
    void prewarmed.then((r) => {
      if (!r.ok) prewarmed = null;
    });
    return prewarmed;
  };

  const ensureDevice = async (): Promise<{ appId: string; deviceId: string; pair: CryptoKeyPair } | Refusal> => {
    const app = await ensureApp();
    if ("ok" in app) return app;
    const known = state.current();
    if (!known.deviceId) {
      const registered = await registerDevice();
      if (!registered.ok) return registered;
    }
    const deviceId = state.current().deviceId;
    if (!deviceId) return refuse("bad_response", "This browser has no device id after registering one.");
    return { appId: app.appId, deviceId, pair: await ensureDeviceKey(opts.store, opts.origin, opts.ref) };
  };

  /**
   * The workspace block of a poll answer (§OB4), re-typed, or null where there was none.
   *
   * A row with neither words nor files is dropped rather than shown as an empty bubble. Files alone are a line
   * (2026-12-25), and say their names; a server that sends none answers exactly what it did.
   */
  const toWorkspacePoll = (value: unknown): WorkspacePoll | null => {
    if (typeof value !== "object" || value === null || Array.isArray(value)) return null;
    const v = value as Record<string, unknown>;
    const rows = Array.isArray(v.team) ? (v.team as unknown[]) : [];
    const team: TeamReply[] = [];
    for (const item of rows) {
      const row = (typeof item === "object" && item !== null ? item : {}) as Record<string, unknown>;
      const text = typeof row.text === "string" ? row.text : "";
      const wordless = !text.trim();
      const files = teamFiles(row.files);
      if (wordless && !files.length) continue;
      team.push({
        id: typeof row.id === "string" ? row.id : "",
        text: wordless ? filesLine(files) : text,
        ...(files.length ? { draw: (node, drawn) => drawTeamFiles(node, files, wordless, drawn) } : {}),
        createdAt: typeof row.createdAt === "string" ? row.createdAt : null,
        by: typeof row.by === "string" ? row.by : null,
      });
    }
    return { team, agentPaused: v.agentPaused === true, engineOnline: v.engineOnline === true };
  };

  /**
   * SIGN ONE REQUEST FOR SOMEBODY ELSE (§OB2, §OB3, §OB4).
   *
   * `m/overblast.js` calls four doors of its own and must not hold a key to do it: the private half
   * is a non-extractable `CryptoKey` in this module's own store, and what that module gets is this
   * function. It takes the WHOLE url because the signature is over the pathname AND the query, and
   * the exact body string because a re-serialised object is not guaranteed to be the same bytes.
   *
   * `null` means this browser has no device yet and the caller should not send at all. Registering
   * one is deliberately NOT done here: a device costs a row against the app's daily cap, and the
   * moment to spend it is a person reaching for the agent, which is the caller's business to know.
   */
  const signFor = async (input: { method: string; url: string; body: string }): Promise<Record<string, string> | null> => {
    /**
     * AFTER "FORGET ME" THE CHAT GOES ON, AS SOMEBODY NEW (2026-12-25). The device is gone, so every question was
     * refused before it left the browser and the chat was dead until a reload. What the visitor DOES next (a
     * question, a request: a POST) registers a new device with a new key. A background read never does, and nor does
     * the team's copy of what was said (`/transcript`) or the site's word on who they are: that is what they left behind.
     */
    if (state.current().forgotten && !state.current().deviceId && input.method !== "GET" && !/\/(transcript|visitor\/identity)$/.test(input.url)) await registerDevice();
    const known = state.current();
    if (!known.appId || !known.deviceId) return null;
    return signedHeaders({
      pair: await ensureDeviceKey(opts.store, opts.origin, opts.ref),
      appId: known.appId,
      deviceId: known.deviceId,
      method: input.method,
      url: input.url,
      body: input.body,
      nowMs: now(),
    });
  };

  /**
   * THE FEEDBACK LIBRARY'S SIGNATURE (2026-10-15). The refusal is applied HERE, beside the key, as well as
   * in the page API that calls this: whatever reaches the gate, the key signs a feedback string for this
   * device and nothing else, and never one of the embed's own requests (those start with a METHOD).
   */
  const signFeedback = async (canonical: string): Promise<string> => {
    const known = state.current();
    if (known.forgotten) throw feedbackSignError("forgotten", "This visitor asked this device to forget them.");
    if (!known.deviceId) throw feedbackSignError("no_device", "This browser has no device registered yet.");
    assertFeedbackCanonical(canonical, known.deviceId);
    const pair = await ensureDeviceKey(opts.store, opts.origin, opts.ref);
    const raw = await crypto.subtle.sign({ name: "ECDSA", hash: "SHA-256" }, pair.privateKey, new TextEncoder().encode(canonical));
    return toBase64Url(new Uint8Array(raw));
  };

  /** One device-signed call: the five headers over METHOD\nPATH\nTIMESTAMP\nsha256(body)\nNONCE. */
  const signedCall = async (
    method: string,
    path: string,
    body: string,
  ): Promise<{ answer: Answer } | Refusal> => {
    const device = await ensureDevice();
    if ("ok" in device) return device;
    const headers = await signedHeaders({
      pair: device.pair,
      appId: device.appId,
      deviceId: device.deviceId,
      method,
      url: `${base}${path}`,
      body,
      nowMs: now(),
    });
    const answer = await call(method, path, { ...(body ? { body } : {}), headers });
    if (isRefusal(answer)) return answer;
    return { answer };
  };

  const postInbox = async (input: InboxInput): Promise<InboxResult> => {
    if (base.includes(".invalid")) return notConnected();
    const app = await ensureApp();
    if ("ok" in app) return app;
    const body = JSON.stringify({
      kind: input.kind,
      text: input.text,
      // Each of the three is OMITTED when it is empty rather than sent blank: a `lead` whose contact
      // object is `{}` is refused as `contact_required`, and a lead with no contact field at all is
      // accepted — which is the difference between "they declined" and "they gave us nothing usable".
      ...(input.contact && Object.keys(input.contact).length ? { contact: input.contact } : {}),
      ...(input.transcript ? { transcript: input.transcript } : {}),
      ...(input.page ? { page: input.page } : {}),
      // Clipped HERE, at the one place a body is built, so the 1024-character guarantee belongs to the
      // door rather than to whichever caller happened to build the record (`feedback/element.ts`).
      ...(input.element ? { element: clipDescriptor(input.element) } : {}),
      ...(input.reportId ? { reportId: input.reportId } : {}),
    });
    const sent = await signedCall("POST", `/apps/${encodeURIComponent(app.appId)}/inbox`, body);
    if ("ok" in sent) return sent;
    if (sent.answer.status !== 201) return fromAnswer(sent.answer);
    const mid = typeof sent.answer.body.mid === "string" ? sent.answer.body.mid : "";
    if (!mid) return refuse("bad_response", "The registry accepted a message it did not name.");
    return {
      ok: true,
      mid,
      createdAt: typeof sent.answer.body.createdAt === "string" ? sent.answer.body.createdAt : new Date(now()).toISOString(),
    };
  };

  // ── the journey route (2026-09-12) ────────────────────────────────────────────────────────────

  const telemetryPath = (appId: string): string => `/apps/${encodeURIComponent(appId)}/telemetry`;

  /**
   * One batch, signed and posted.
   *
   * IT DOES NOT ANSWER A `Refusal`, and that is the one thing worth reading here. Every other call in
   * this module turns a bad answer into a code and a sentence for a person; nobody reads this one. What
   * reads it is a loop that has to tell three refusals apart — wait (429), drop (400), retry (anything
   * else) — and a union that erased the status would make all three the same. So the status comes back
   * whole, and the code comes with it for the tests.
   */
  const postTelemetry = async (batch: TelemetryPost): Promise<TelemetryPosted> => {
    if (base.includes(".invalid")) return { ok: false, status: 0, code: "not_connected" };
    const app = await ensureApp();
    if ("ok" in app) return { ok: false, status: 0, code: app.code, message: app.message };
    const sent = await signedCall("POST", telemetryPath(app.appId), JSON.stringify(batch));
    if ("ok" in sent) return { ok: false, status: 0, code: sent.code, message: sent.message };
    const { status, body } = sent.answer;
    if (status !== 200 && status !== 201 && status !== 202) {
      return {
        ok: false,
        status,
        ...(typeof body.code === "string" ? { code: body.code } : {}),
        ...(typeof body.error === "string" ? { message: body.error } : {}),
      };
    }
    return {
      ok: true,
      status,
      ...(typeof body.sampled === "boolean" ? { sampled: body.sampled } : {}),
      ...(typeof body.retentionHours === "number" ? { retentionHours: body.retentionHours } : {}),
    };
  };

  /**
   * Sign a batch now and hand it back whole, for a `pagehide` that has no time to await crypto.
   *
   * `journey/telemetry.ts`'s header argues the choice at length; the short of it is that `sendBeacon`
   * cannot set a header and this wire's credential IS five headers, so the unload path is a keepalive
   * `fetch` and a keepalive `fetch` has to be issued, not awaited.
   */
  const prepareTelemetry = async (batch: TelemetryPost): Promise<PreparedPost | null> => {
    if (base.includes(".invalid")) return null;
    const device = await ensureDevice();
    if ("ok" in device) return null;
    const body = JSON.stringify(batch);
    const url = `${base}${telemetryPath(device.appId)}`;
    const headers = await signedHeaders({
      pair: device.pair,
      appId: device.appId,
      deviceId: device.deviceId,
      method: "POST",
      url,
      body,
      nowMs: now(),
    });
    return { url, body, headers: { ...headers, "content-type": "application/json" }, count: batch.events.length };
  };

  /** No `await` anywhere: the request is handed to the browser and the document may go immediately. */
  const fireTelemetry = (prepared: PreparedPost): boolean => {
    try {
      void opts.fetchImpl(prepared.url, {
        method: "POST",
        mode: "cors",
        credentials: "omit",
        keepalive: true,
        headers: prepared.headers,
        body: prepared.body,
      }).catch(() => undefined);
      return true;
    } catch {
      return false;
    }
  };

  /**
   * This device's own conversation. There is no parameter in which to ask for somebody else's — the
   * device id comes from the SIGNATURE, which is the point of the path being `devices/me/messages`.
   *
   * `since` HERE IS A `repliedAt`, not a `createdAt` — this route's cursor is the only one in the
   * module that is. The visitor's cursor moves forward as they SEE things, so an item posted an hour
   * ago is behind it long before the owner answers; compared against `createdAt` the poll would hide
   * that item, and its reply whenever it landed, for ever. An item with no reply yet is returned
   * whatever the cursor says, which is what lets the page still show a person their own open
   * question.
   *
   * The poller sends none anyway: the device's items are capped at twenty an hour and the page at a
   * hundred, so re-reading its own short list is cheap, and dedupe by `mid` is what decides a reply
   * has been shown once. The parameter is here for a caller that wants the narrower read.
   */
  const pollMessages = async (since?: string | null, wait?: number): Promise<MessagesResult> => {
    if (base.includes(".invalid")) return notConnected();
    const known = state.current();
    if (!known.appId || !known.deviceId) {
      return refuse("not_registered", "This browser has not sent anything to this site's owner yet.");
    }
    // The query is part of the PATH the signature is taken over, so it is built once and used twice.
    const params: string[] = [];
    if (since) params.push(`since=${encodeURIComponent(since)}`);
    if (typeof wait === "number" && Number.isFinite(wait) && wait > 0) params.push(`wait=${Math.trunc(wait)}`);
    const query = params.length ? `?${params.join("&")}` : "";
    const got = await signedCall("GET", `/apps/${encodeURIComponent(known.appId)}/devices/me/messages${query}`, "");
    if ("ok" in got) return got;
    if (got.answer.status !== 200) return fromAnswer(got.answer);
    const raw = Array.isArray(got.answer.body.messages) ? (got.answer.body.messages as unknown[]) : [];
    const messages: VisitorMessage[] = [];
    for (const item of raw) {
      const row = item as Record<string, unknown>;
      if (typeof row.mid !== "string") continue;
      messages.push({
        mid: row.mid,
        kind: typeof row.kind === "string" ? row.kind : "message",
        text: typeof row.text === "string" ? row.text : "",
        createdAt: typeof row.createdAt === "string" ? row.createdAt : "",
        reply: typeof row.reply === "string" ? row.reply : null,
        repliedAt: typeof row.repliedAt === "string" ? row.repliedAt : null,
      });
    }
    const workspace = toWorkspacePoll(got.answer.body.workspace);
    return {
      ok: true,
      messages,
      // Only where the worker actually said so: `undefined` means "this build was told nothing",
      // which is a different fact from "the owner is away" and the panel reads them differently.
      ...(typeof got.answer.body.ownerOnline === "boolean" ? { ownerOnline: got.answer.body.ownerOnline } : {}),
      ...(workspace ? { workspace } : {}),
    };
  };


  const cachedBundle = (): Promise<CachedBundle | null> => readCachedBundle(opts.store, opts.origin, opts.ref);

  /**
   * Fetch it, conditionally, and keep the copy.
   *
   * `If-None-Match` is NOT a CORS-safelisted request header, so a conditional GET is a PREFLIGHT,
   * and a preflight whose `Access-Control-Allow-Headers` omits it fails inside the browser where no
   * log of ours can see it — every visitor of every site would then re-download up to 256 KB. The
   * worker now names `if-none-match` in that list and exposes `ETag` in
   * `Access-Control-Expose-Headers` (both halves are needed: a browser cannot read a response header
   * it was not told it may), so the FIRST attempt is conditional again whenever there is an etag.
   *
   * THE FALLBACK STAYS, because a worker deployed before that change is still a worker somebody is
   * pointing at: the first refusal at the network layer permanently drops this page back to an
   * unconditional GET. Correctness first, bytes second — losing the 304 must never mean losing the
   * bundle.
   */
  const getPublicBundle = async (): Promise<BundleResult> => {
    if (base.includes(".invalid")) return notConnected();
    const app = state.current().appId;
    if (!app) return refuse("not_registered", "This site's agent is not registered, so it has no public bundle.");
    const held = await cachedBundle();
    const url = `${base}/apps/${encodeURIComponent(app)}/public-bundle`;

    const attempt = async (conditional: boolean): Promise<{ res: Response } | Refusal> => {
      try {
        return {
          res: await opts.fetchImpl(url, {
            method: "GET",
            mode: "cors",
            credentials: "omit",
            ...(conditional && held?.etag ? { headers: { "if-none-match": held.etag } } : {}),
          }),
        };
      } catch (err) {
        return refuse("network", `The public bundle could not be fetched (${String(err)}).`);
      }
    };

    let got = await attempt(conditionalGetWorks && !!held?.etag);
    if (!("res" in got)) {
      if (!conditionalGetWorks || !held?.etag) return got;
      conditionalGetWorks = false;
      got = await attempt(false);
      if (!("res" in got)) return got;
    }
    const response = got.res;

    if (response.status === 304 && held) {
      return {
        ok: true,
        bundle: { ...EMPTY_BUNDLE, siteFile: held.siteFile, files: held.files },
        etag: held.etag,
        cached: true,
      };
    }
    if (response.status === 404) {
      await state.write({ hasPublicBundle: false });
      return refuse("no_bundle", "This agent has not published a public bundle.");
    }
    if (!response.ok) return refuse("unexpected", `The public bundle answered ${response.status}.`);

    let bundle: PublicBundle;
    try {
      bundle = parsePublicBundle(new Uint8Array(await response.arrayBuffer()));
    } catch (err) {
      return refuse("bundle_unreadable", `This agent's public bundle could not be read (${String(err)}).`);
    }
    const etag = response.headers.get("etag");
    await opts.store.set(bundleKey(opts.origin, opts.ref), {
      etag,
      siteFile: bundle.siteFile,
      files: bundle.files,
      at: now(),
    } satisfies CachedBundle);
    await state.write({ hasPublicBundle: true });
    return { ok: true, bundle, etag, cached: false };
  };

  return {
    configured: () => !base.includes(".invalid"),
    state: () => state.current(),
    load: () => state.read(),
    register,
    requestClaimNonce,
    getApp,
    registerDevice,
    prewarm,
    verifyDevice,
    forgetVisitor,
    forgetMe,
    postInbox,
    postTelemetry,
    prepareTelemetry,
    fireTelemetry,
    pollMessages,
    signFor,
    signFeedback,
    caps: () => lastCaps,
    getPublicBundle,
    cachedBundle,
    // The REGISTRATION origin when the worker has named it, this page's origin only as a last
    // resort — `local.ts` holds the rule, because the loader can build this link without this file.
    claimUrl: (productOrigin: string) => claimUrlFor(state.current(), opts.origin, productOrigin),
  };
}
