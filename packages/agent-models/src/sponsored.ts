/**
 * THE SPONSORED PEER — a `fetch` that signs, and an OpenAI-compatible provider over it.
 *
 * TWO THINGS THIS FILE REFUSES TO DO:
 *
 *   · It never sends an `Authorization` header. A bearer on a signed call would be an app key in a
 *     browser, which is the thing device keys exist so that nobody has to ship.
 *   · It never signs a stream body. `fetch` can take a `ReadableStream`, and a stream cannot be
 *     hashed and then sent — so a body that is not a string or bytes is refused BY NAME rather than
 *     signed as the empty string, which would be a signature over content the server never saw.
 *
 * TWO ROADS, ONE DOOR (2026-09-18). There are now two kinds of caller at `/api/v1/*`, and they are
 * credentialled differently because they are different people:
 *
 *   · AN APP registers this browser as a device of itself and signs (the two refusals above). No
 *     bearer, ever, because an app key in a browser is the thing device keys exist to avoid.
 *   · A PERSON signs in at sponsoredtokens.com with the sign-ins that site already has, and spends
 *     the PUBLIC pool under its own allowance rules. What they come back with is a token minted for
 *     THEM (`sk-stp-…`), held by this browser and revocable by them, and it travels as a plain
 *     `Authorization: Bearer`. There is nothing to sign: the credential is already one-to-one with
 *     the person, so a signature over it would add a second secret and no second fact.
 *
 * The person road therefore does NOT inherit the "never send a bearer" rule above: that rule is
 * about an app's key, and a person's own token is not one. What both roads share is everything
 * below the transport — the same provider, the same catalogue, the same footer.
 *
 * The `Sponsored-By` response header is the same fact in a second place (CORS-exposed by
 * `attribution.ts::sponsorHeaders`); it is used only to confirm a footer exists, never to write one
 * the text did not carry.
 */

import { DEVICE_MESSAGE, SPONSOREDTOKENS_ORIGIN, CONNECT_DEVICE_PATH, generateDeviceKeypair, signedHeaders } from "./device-key.js";
import type { DeviceKeyStore, StoredDevice } from "./device-key.js";
import { ProviderError, parseErrorBody } from "./errors.js";
import { OpenAICompatibleProvider } from "./openai-compatible.js";
import type { FetchLike, FooterContext, Readiness } from "./openai-compatible.js";
import type { ModelInfo, Sponsor, SponsoredBalance, SponsoredPayer, SponsoredRefusal } from "./types.js";

export const SPONSOR_FOOTER_LEAD = "— sponsored by ";

/** The base a device-signed caller dials. `/chat/completions` is appended to it. */
export const SPONSOREDTOKENS_API_BASE = `${SPONSOREDTOKENS_ORIGIN}/api/v1`;

export interface SponsoredDeviceTransportOptions {
  appId: string;
  store: DeviceKeyStore;
  /** The transport underneath the signature. Defaults to the global `fetch`. */
  fetch?: FetchLike;
  subtle?: SubtleCrypto;
  /** Injected so a test pins the signed string rather than the clock. Unix MILLIseconds. */
  now?: () => number;
}

/**
 * `fetch`, with the four `X-Sponsoredtokens-*` headers on it.
 *
 * A browser with no registered device is a `credential` refusal rather than an unsigned call: an
 * unsigned call to `/api/v1/*` would be refused by the pool anyway, and the router's rule for
 * "this peer cannot answer for you" is the code, not the status it would have come back with.
 */
export class SponsoredDeviceTransport {
  readonly appId: string;
  private readonly opts: SponsoredDeviceTransportOptions;

  constructor(opts: SponsoredDeviceTransportOptions) {
    this.opts = opts;
    this.appId = opts.appId;
    this.fetch = this.fetch.bind(this);
  }

  /** The device this browser holds for the app, or null. */
  async device(): Promise<StoredDevice | null> {
    return this.opts.store.get(this.appId);
  }

  async readiness(): Promise<Readiness> {
    const nav = (globalThis as { navigator?: { onLine?: boolean } }).navigator;
    if (nav && nav.onLine === false) return { ready: false, reason: "offline" };
    const device = await this.device();
    if (!device) {
      return { ready: false, reason: "credential", detail: "This browser is not registered as a device of the app yet." };
    }
    return { ready: true };
  }

  async fetch(input: string, init: RequestInit = {}): Promise<Response> {
    const device = await this.device();
    if (!device) {
      throw new ProviderError({
        status: 401,
        code: "credential",
        message: "This browser has no registered sponsoredtokens device. Connect one to use the sponsored brain.",
        providerId: "sponsored",
        vendorCode: "no_device",
      });
    }
    const method = (init.method ?? "GET").toUpperCase();
    const body = init.body;
    if (body !== undefined && body !== null && typeof body !== "string" && !(body instanceof Uint8Array)) {
      throw new ProviderError({
        status: 0,
        code: "bad_request",
        message: "A device-signed request takes a string or a Uint8Array body.",
        providerId: "sponsored",
        vendorCode: "unsupported_body",
      });
    }
    const headers = new Headers(init.headers ?? {});
    const signed = await signedHeaders({
      appId: this.appId,
      deviceId: device.deviceId,
      privateKey: device.privateKey,
      method,
      url: input,
      body: body ?? null,
      timestamp: this.opts.now ? Math.floor(this.opts.now() / 1000) : undefined,
      subtle: this.opts.subtle,
    });
    for (const [name, value] of Object.entries(signed)) headers.set(name, value);
    // NO BEARER, ever. See this file's header.
    headers.delete("Authorization");
    const send = this.opts.fetch ?? ((url: string, opts?: RequestInit) => globalThis.fetch(url, opts));
    return send(input, { ...init, method, headers });
  }
}

// ── The person's own token ──────────────────────────────────────────────────────────────────────

/** Where a person's token comes from: the token itself, or something that reads it when asked. */
export type PersonTokenSource = string | (() => string | null | undefined | Promise<string | null | undefined>);

export interface SponsoredPersonTransportOptions {
  /** `sk-stp-…`, or a reader for it: the vault it is sealed in may open after this is built. */
  personToken: PersonTokenSource;
  /** The transport underneath the bearer. Defaults to the global `fetch`. */
  fetch?: FetchLike;
}

/**
 * `fetch`, with the person's own bearer on it and nothing else.
 *
 * NO SIGNATURE, and that is not an omission. A device signature proves "this browser is the one the
 * app registered" because an app's key may not be shipped to a browser at all; a person's token IS
 * the person, minted for them, held by them and revoked by them at `DELETE /api/people/token`. There
 * is no second secret to sign with and nothing a signature would add.
 *
 * A browser holding no token is a `credential` refusal rather than an unsigned call, for the reason
 * the device road refuses: the pool would answer 401 anyway, and "this peer cannot answer for you"
 * is the router's code, not the status it would have come back with.
 */
export class SponsoredPersonTransport {
  private readonly opts: SponsoredPersonTransportOptions;

  constructor(opts: SponsoredPersonTransportOptions) {
    this.opts = opts;
    this.fetch = this.fetch.bind(this);
  }

  /** The token this browser holds for the person, or null. Re-read on every call, never cached. */
  async token(): Promise<string | null> {
    const source = this.opts.personToken;
    const raw = typeof source === "function" ? await source() : source;
    const value = typeof raw === "string" ? raw.trim() : "";
    return value || null;
  }

  async readiness(): Promise<Readiness> {
    const nav = (globalThis as { navigator?: { onLine?: boolean } }).navigator;
    if (nav && nav.onLine === false) return { ready: false, reason: "offline" };
    const token = await this.token();
    if (!token) {
      return { ready: false, reason: "credential", detail: "Sign in with sponsored tokens to use this brain." };
    }
    return { ready: true };
  }

  async fetch(input: string, init: RequestInit = {}): Promise<Response> {
    const token = await this.token();
    if (!token) {
      throw new ProviderError({
        status: 401,
        code: "credential",
        message: "This browser holds no sponsored tokens sign-in. Sign in to use the sponsored brain.",
        providerId: "sponsored",
        vendorCode: "no_person_token",
      });
    }
    const headers = new Headers(init.headers ?? {});
    headers.set("Authorization", `Bearer ${token}`);
    const send = this.opts.fetch ?? ((url: string, opts?: RequestInit) => globalThis.fetch(url, opts));
    return send(input, { ...init, headers });
  }
}

// ── Registration: the popup handshake ───────────────────────────────────────────────────────────

/** Just enough `window` to run the handshake, so the flow is testable without a DOM. */
export interface WindowLike {
  open(url: string, target?: string, features?: string): { postMessage(data: unknown, targetOrigin: string): void; closed?: boolean } | null;
  addEventListener(type: "message", handler: (event: MessageEvent) => void): void;
  removeEventListener(type: "message", handler: (event: MessageEvent) => void): void;
  setTimeout(handler: () => void, ms: number): number;
  clearTimeout(id: number): void;
}

export class DeviceRegistrationError extends Error {
  readonly code: string;
  constructor(message: string, code: string) {
    super(message);
    this.name = "DeviceRegistrationError";
    this.code = code;
  }
}

export interface RegisterDeviceOptions {
  appId: string;
  /** Where the popup lives. Defaults to the pool's own `/apps/connect/device`. */
  popupUrl?: string;
  /**
   * The origin the handshake is held with — the popup's, which is the pool's.
   *
   * It is BOTH the target of our `postMessage` and the filter on theirs, and it is passed in rather
   * than read off the popup because a page CANNOT read an opened window's origin: the two documents
   * are cross-origin and the browser gives neither a property naming the other. Targeting one origin
   * and ignoring every other message is the only thing a page can do, and it is enough: the key
   * exchange is with that origin or with nobody. The real gate is the worker's, which checks
   * `Origin` against the app's registered one before it writes a row.
   */
  origin?: string;
  store: DeviceKeyStore;
  /** Injected for tests; defaults to the real `window`. */
  window?: WindowLike;
  subtle?: SubtleCrypto;
  timeoutMs?: number;
}

/**
 * Register this browser as a device of `appId`, or answer with the one it already holds.
 *
 * Idempotent by design: a page that calls this on every load and only sometimes opens a popup must
 * behave the same either way, and a browser that already has a device costs no Turnstile and no
 * row against the per-address cap.
 *
 * MUST BE CALLED FROM A CLICK. A window opened outside a user gesture is blocked, and the refusal
 * looks exactly like a network failure — hence `popup_blocked` by name.
 *
 * The exchange, in order:
 *   1. this page generates the keypair and opens `/apps/connect/device?app_id=…` on the pool;
 *   2. the popup says `ready`;
 *   3. this page answers with the PUBLIC JWK, targeted at that origin and no other;
 *   4. the popup runs Turnstile, POSTs `/api/apps/:id/devices`, and says `registered` with the id.
 * The private half never crosses that boundary, and never could: it is not extractable.
 */
export async function registerDevice(options: RegisterDeviceOptions): Promise<StoredDevice> {
  const existing = await options.store.get(options.appId);
  if (existing) return existing;

  const popupUrl = options.popupUrl ?? `${SPONSOREDTOKENS_ORIGIN}${CONNECT_DEVICE_PATH}`;
  const origin = options.origin ?? new URL(popupUrl).origin;
  const maybeWindow = options.window ?? (globalThis as { window?: WindowLike }).window;
  if (!maybeWindow) throw new DeviceRegistrationError("Device registration needs a browser window.", "no_window");
  const win: WindowLike = maybeWindow;

  const subtle = options.subtle ?? globalThis.crypto.subtle;
  const pair = await generateDeviceKeypair(subtle);
  const publicKeyJwk = await subtle.exportKey("jwk", pair.publicKey);

  const separator = popupUrl.includes("?") ? "&" : "?";
  const maybePopup = win.open(`${popupUrl}${separator}app_id=${encodeURIComponent(options.appId)}`, "sponsoredtokens-device", "width=460,height=620,noopener=no");
  if (!maybePopup) throw new DeviceRegistrationError("The browser blocked the sponsoredtokens window. Allow pop-ups and try again.", "popup_blocked");
  const popup = maybePopup;

  const deviceId = await new Promise<string>((resolve, reject) => {
    const timer = win.setTimeout(() => {
      finish();
      reject(new DeviceRegistrationError("The sponsoredtokens window did not answer in time.", "timeout"));
    }, options.timeoutMs ?? 120_000);

    function finish(): void {
      win.clearTimeout(timer);
      win.removeEventListener("message", onMessage);
    }

    function onMessage(event: MessageEvent): void {
      // ONLY THAT ORIGIN. A message from any other window is somebody else's page talking, and the
      // public key is not posted to it.
      if (event.origin !== origin) return;
      const data = event.data as { type?: unknown; deviceId?: unknown; message?: unknown; error?: unknown } | null;
      if (!data || typeof data.type !== "string") return;
      if (data.type === DEVICE_MESSAGE.ready) {
        popup.postMessage({ type: DEVICE_MESSAGE.key, appId: options.appId, publicKeyJwk }, origin);
        return;
      }
      if (data.type === DEVICE_MESSAGE.registered && typeof data.deviceId === "string") {
        finish();
        resolve(data.deviceId);
        return;
      }
      if (data.type === DEVICE_MESSAGE.error) {
        finish();
        reject(
          new DeviceRegistrationError(
            typeof data.message === "string" ? data.message : "sponsoredtokens refused this device.",
            typeof data.error === "string" ? data.error : "refused",
          ),
        );
      }
    }

    win.addEventListener("message", onMessage);
  });

  const record: StoredDevice = {
    appId: options.appId,
    deviceId,
    privateKey: pair.privateKey,
    publicKeyJwk,
    createdAt: new Date().toISOString(),
  };
  await options.store.put(record);
  return record;
}

// ── The provider ────────────────────────────────────────────────────────────────────────────────

/**
 * Lift the sponsor's credit line out of an answer.
 *
 * Text first, because the text is where the pipeline actually writes it. The `Sponsored-By` header
 * is only a corroboration: a footer the header names but the text does not carry is a footer this
 * turn did not get (a tool-call turn passes through byte-identical, by that file's first rule), and
 * inventing one here would put words in the assistant's mouth.
 */
export function sponsoredFooterExtractor(_json: unknown, ctx: FooterContext): string | undefined {
  const at = ctx.content.lastIndexOf(SPONSOR_FOOTER_LEAD);
  if (at === -1) return undefined;
  return ctx.content.slice(at).trim();
}

/**
 * THE SAME LINE, READ: who paid, and where they point.
 *
 * The footer is prose written by somebody else's pipeline, so this is deliberately forgiving and
 * deliberately incurious. Everything after the lead is the credit, the credit is its `·`-separated
 * parts, and the FIRST part is who paid. Four spellings are understood, because all four are things
 * a credit line is written as:
 *
 * NOTHING IS INVENTED. No url is guessed from a name or a handle, a url that is not `http(s)` is
 * dropped rather than rendered as a link somebody's browser would refuse, and a footer with no name
 * after the lead answers null, which is what "there is no sponsor to draw" has to look like, since
 * the caller draws nothing at all for it.
 */
export function parseSponsorFooter(footer: string | null | undefined): Sponsor | null {
  const text = typeof footer === "string" ? footer : "";
  const at = text.lastIndexOf(SPONSOR_FOOTER_LEAD);
  if (at === -1) return null;
  const credit = text.slice(at + SPONSOR_FOOTER_LEAD.length).trim();
  if (!credit) return null;

  const parts = credit.split(" · ").map((part) => part.trim());
  const first = parts[0] ?? "";
  const rest = parts.slice(1).filter(Boolean);

  const who = whoPaid(first);
  if (!who) return null;
  const handle = rest.find((part) => !isCost(part));
  const cost = rest.find(isCost);
  return { ...who, ...(handle ? { handle } : {}), ...(cost ? { cost } : {}) };
}

/** The first part of a credit, as a name and the link it may be written with. Null when it is neither. */
function whoPaid(first: string): Sponsor | null {
  const markdown = /^\[([^\]]+)\]\((\S+?)\)/.exec(first);
  if (markdown) {
    const name = cleanName(markdown[1] ?? "");
    return name ? withUrl({ name }, markdown[2]) : null;
  }
  const link = /(https?:\/\/[^\s)\]]+)/.exec(first);
  const name = cleanName(link ? first.slice(0, link.index) : first);
  if (!name) return null;
  return link ? withUrl({ name }, link[1]) : { name };
}

/**
 * A TRAILER PART THAT IS A PRICE AND NOT A PERSON: a currency mark, digits, and at most a short word.
 *
 * It is the test that tells `$0.02` from `X @youfoundbruno` without this package holding an opinion
 * about either: a handle has letters where a price has digits, and that is the whole of it. A part
 * this does not recognise is treated as the handle, because a line the pool grows a third part in
 * should print that part beside the name rather than disappear it.
 */
function isCost(part: string): boolean {
  return /^\p{Sc}?\s*\d[\d.,]*\s*\p{L}{0,6}$/u.test(part.trim());
}

// ── What is left, read off the answer's own headers ─────────────────────────────────────────────

/**
 * THE HEADERS THE POOL PUTS ON EVERY SPONSORED ANSWER, spelled once.
 *
 * They are CORS-exposed by the pool on purpose, because the alternative is a second request after
 * every turn: a browser that had to ask `/api/people/me` to learn what a message cost would make two
 * calls per sentence, and the number on screen would be a moment behind the one that was just spent.
 *
 * Lower case, because `Headers.get` is case-insensitive and one spelling is easier to grep for than
 * two. Absence is ORDINARY here, an older pool, a proxy that strips unknown headers, a turn that
 * did not spend, and is never read as a zero: see `readSponsoredBalance`.
 */
export const SPONSORED_BALANCE_HEADERS = {
  remaining: "x-sponsored-remaining-cents",
  budget: "x-sponsored-budget-cents",
  resets: "x-sponsored-resets-at",
  paid: "x-sponsored-paid-cents",
  paidBy: "x-sponsored-paid-by",
  sponsor: "x-sponsored-sponsor",
  sponsorUrl: "x-sponsored-sponsor-url",
  /**
   * WHICH SPONSOR ROW THAT NAME BELONGS TO (2026-09-19), and why a name was not enough.
   *
   * The pool counts what each sponsor was shown for, and a count kept against a NAME is a count two
   * sponsors called the same thing share and a renamed sponsor loses. So the row's own id travels
   * beside the name, and it is the key every impression this client reports is filed under
   * (`apps/infinite/src/lib/sponsored-impressions.ts`). An answer that carries no id is reported
   * against nothing at all rather than against a name, because a miscount is worse than a gap.
   */
  sponsorId: "x-sponsored-sponsor-id",
  /**
   * THE PROFILE HALF (2026-09-19), sent only for a sponsor credited on an account rather than a site.
   *
   * `handle` is the label and the account as the footer prints them (`X @youfoundbruno`) and
   * `profile` is where that account lives. They are two headers because they are a text and an
   * address: a client that draws a link needs both, and a client that draws text needs one.
   */
  sponsorHandle: "x-sponsored-sponsor-handle",
  sponsorProfile: "x-sponsored-sponsor-profile",
  /**
   * WHICH MODEL WROTE IT (2026-09-19), and the one question only this header can answer.
   *
   * An app may hold a model policy whose auto rule the client asks for by name (`sponsored/auto`),
   * and what auto BECAME is decided upstream, after the request left. So it rides back on the answer
   * exactly as the money does: no second call, and no client guessing from the prose.
   *
   * It is the bare upstream id and it is read as WORDS rather than as a number, because an id is a
   * text a pool may percent-encode like any other, see `headerText`.
   */
  model: "x-sponsored-model",
} as const;

/** The three purses, checked rather than cast: a word the pool invents later is `null`, not a line. */
export function asSponsoredPayer(raw: string | null | undefined): SponsoredPayer | null {
  const value = (raw ?? "").trim().toLowerCase();
  return value === "pool" || value === "app" || value === "person" ? value : null;
}

/** A header that should be a number of cents, or null. `""`, `"-"` and `"abc"` are all null. */
function headerCents(raw: string | null | undefined): number | null {
  const text = (raw ?? "").trim();
  if (!text) return null;
  const value = Number(text);
  return Number.isFinite(value) ? value : null;
}

/**
 * WHAT IS LEFT, off the response of the spend itself, or `undefined` when this answer said nothing.
 *
 * `undefined` and not an empty object, because the caller's two cases are genuinely different: a
 * balance is drawn, and NO balance is a client that should go and ask `/api/people/me` instead. A
 * partial answer is kept as it came (nulls and all) for the same reason the `/me` readers keep
 * theirs: a missing figure is a line the screen leaves out, and a zero invented here would tell
 * somebody their allowance was gone.
 */
export function readSponsoredBalance(headers: Headers | null | undefined): SponsoredBalance | undefined {
  if (!headers || typeof headers.get !== "function") return undefined;
  const H = SPONSORED_BALANCE_HEADERS;
  const said = Object.values(H).some((name) => headers.get(name) !== null);
  if (!said) return undefined;
  const balance: SponsoredBalance = {
    remainingCents: headerCents(headers.get(H.remaining)),
    budgetCents: headerCents(headers.get(H.budget)),
    resetsAt: headers.get(H.resets)?.trim() || null,
    paidCents: headerCents(headers.get(H.paid)),
    paidBy: asSponsoredPayer(headers.get(H.paidBy)),
  };
  const name = headerText(headers.get(H.sponsor));
  if (name) {
    let sponsor = withUrl({ name }, headerUrl(headers.get(H.sponsorUrl)));
    // The row's own id, decoded like the name for the reason the name is: it is a text a pool may
    // percent-encode like any other. Set only when there is one, so a client counting impressions
    // can tell "this sponsor is sp_123" from "this pool does not say ids yet".
    const id = headerText(headers.get(H.sponsorId));
    if (id) sponsor = { ...sponsor, id };
    const handle = headerText(headers.get(H.sponsorHandle));
    if (handle) sponsor = { ...sponsor, handle };
    const profile = headerUrl(headers.get(H.sponsorProfile));
    if (profile && /^https?:\/\//i.test(profile)) sponsor = { ...sponsor, profileUrl: profile };
    balance.sponsor = sponsor;
  }
  // The model the pool actually used, when it said. Set only when there is one, for the reason every
  // optional field here is optional: a `""` would be a client being told a model with no name.
  const model = headerText(headers.get(H.model));
  if (model) balance.model = model;
  return balance;
}

/**
 * A HEADER THAT CARRIES WORDS, and the one thing that can have happened to them on the way.
 *
 * A header field is bytes, so a pool with a `✌️` or a non-Latin name in it percent-encodes the value
 * rather than sending something a proxy may mangle. Decoding is therefore ATTEMPTED and never
 * insisted on: a name that is honestly `50% Off Inc` is not an encoding error, and what comes back
 * from a failed decode is the text exactly as it arrived.
 */
function headerText(raw: string | null | undefined): string {
  const text = (raw ?? "").trim();
  if (!text.includes("%")) return text;
  try {
    return decodeURIComponent(text);
  } catch {
    return text;
  }
}

/**
 * The same, for a header that carries an ADDRESS, where decoding is the exception and not the rule.
 *
 * A url is already percent-encoded on purpose (`https://x.com/%E6%97%A5%E6%9C%AC` is the address,
 * not a mangling of one), so what arrives looking like a url is kept byte for byte. Only a value
 * that does NOT look like one is decoded, which is the pool having encoded the whole thing, and only
 * when decoding turns it into a url. `withUrl` still has the final say on what a browser will open.
 */
function headerUrl(raw: string | null | undefined): string | undefined {
  const text = (raw ?? "").trim();
  if (!text || /^https?:\/\//i.test(text)) return text || undefined;
  const decoded = headerText(text);
  return /^https?:\/\//i.test(decoded) ? decoded : text;
}

/** The credit minus its trailer, its brackets and the punctuation a link left behind. */
function cleanName(raw: string): string {
  const head = raw.split(" · ")[0] ?? "";
  return head.replace(/[([\u2014\u2013,:;.\s-]+$/u, "").trim();
}

/** A url on a sponsor, but only when it is one a browser will actually open. */
function withUrl(sponsor: Sponsor, raw: string | undefined): Sponsor {
  const value = (raw ?? "").replace(/[).,]+$/, "");
  if (!/^https?:\/\//i.test(value)) return sponsor;
  return { ...sponsor, url: value };
}

export interface SponsoredProviderOptions {
  /**
   * THE PERSON'S OWN TOKEN, and the road it chooses.
   *
   * Given (and not empty), the brain is the PERSON's: a plain bearer, the public pool, that person's
   * allowance. Absent, the brain is the APP's: `appId` plus `deviceKeyStore`, signed. It is first in
   * this list and first in the code because it is the road a reader of the Mini will meet.
   */
  personToken?: PersonTokenSource;
  /** The app the device road registers under. Required for that road, unused by the person road. */
  appId?: string;
  deviceKeyStore?: DeviceKeyStore;
  /** Defaults to `https://sponsoredtokens.com/api/v1`. */
  baseUrl?: string;
  catalog: ModelInfo[];
  defaultModel?: string;
  /** The transport underneath the signature or the bearer. */
  fetch?: FetchLike;
  id?: string;
  now?: () => number;
  subtle?: SubtleCrypto;
  /**
   * TOLD AFTER EVERY ANSWER WHAT IS LEFT, and told `null` when the answer said nothing.
   *
   * `ChatResponse.sponsoredBalance` is where the fact belongs and it is filled either way; this is
   * beside it because the thing that wants the number is a SCREEN, and the screen is several layers
   * above the one call that holds the response (the runtime's event carries a footer and a usage,
   * not a purse). The `null` matters as much as the number: it is how a client knows to go and ask
   * `/api/people/me` rather than leave a stale figure under somebody's name.
   *
   * It is called once per answer on both roads, streamed and not, and anything it throws is the
   * caller's problem and not the turn's, a listener that fails must not fail the sentence.
   */
  onBalance?: (balance: SponsoredBalance | null) => void;
  /**
   * TOLD WHY THE POOL SAID NO, and told `null` on the answer that worked (2026-09-19).
   *
   * The twin of `onBalance`, and it is here for the same reason that one is: a refusal from the pool
   * is a fact about THIS transport, a weekly budget that is spent, a cap, an empty pool, and the
   * thing that must say what a person can do about it is a screen, not the turn. What the runtime
   * emits instead is `model failed: <the worker's paragraph>`, and a client matching on that prose
   * would break the first time somebody reworded it.
   *
   * It fires once per call at the spending door, BEFORE the provider turns that response into a
   * thrown `ProviderError`, so a listener has always been told by the time the runtime words the
   * failure. The `null` matters as much as the refusal: it is how a screen knows the shortage it is
   * showing is over. Anything it throws is the caller's problem and never the turn's.
   */
  onRefusal?: (refusal: SponsoredRefusal | null) => void;
}

/**
 * The sponsored brain: one OpenAI-compatible provider over whichever of the two transports the
 * caller is credentialled for.
 *
 * ONLY THE TRANSPORT DIFFERS. The catalogue, the base, the footer and the sponsor it is read into
 * are the same on both roads, because they are properties of the pool and not of the caller — and a
 * second provider for the second credential is how the person road would quietly stop lifting the
 * footer the day the device road's extractor changed.
 */
export function sponsoredProvider(options: SponsoredProviderOptions): OpenAICompatibleProvider {
  const transport = personRoad(options)
    ? new SponsoredPersonTransport({ personToken: options.personToken as PersonTokenSource, fetch: options.fetch })
    : new SponsoredDeviceTransport({
        appId: options.appId ?? "",
        store: requireStore(options),
        fetch: options.fetch,
        now: options.now,
        subtle: options.subtle,
      });
  const catalog = options.catalog;
  return new OpenAICompatibleProvider({
    id: options.id ?? "sponsored",
    baseUrl: options.baseUrl ?? SPONSOREDTOKENS_API_BASE,
    fetch: watchedFetch(transport.fetch, options.onRefusal),
    catalog,
    defaultModel: options.defaultModel ?? catalog[0]?.id ?? "",
    requiresApiKey: false,
    readiness: () => transport.readiness(),
    extractFooter: sponsoredFooterExtractor,
    footerLead: SPONSOR_FOOTER_LEAD,
    sponsorOf: (footer) => parseSponsorFooter(footer) ?? undefined,
    // ONE READ, TWO CONSUMERS. The provider puts what comes back on the response; `onBalance` is the
    // same answer handed to whoever is drawing it. The listener is called inside the read rather than
    // after it so that the `null` case, an answer with no balance headers on it at all, is reported
    // too, which is the case a client has to react to.
    balanceOf: (headers) => {
      const balance = readSponsoredBalance(headers);
      try {
        options.onBalance?.(balance ?? null);
      } catch {
        /* a listener that threw is not a turn that failed */
      }
      return balance;
    },
  });
}

/**
 * THE REFUSAL, READ OFF THE ANSWER BEFORE ANYBODY TURNS IT INTO A SENTENCE.
 *
 * It wraps the TRANSPORT rather than the provider's `chat`/`stream`, and that is the whole reason
 * this seam is honest: the transport is the one place where the pool's own HTTP answer still exists
 * as itself, with its status and its `{ "code": … }` body on it. One layer up it is a
 * `ProviderError` whose message the runtime is about to prefix with `model failed:`, and one layer
 * above that it is prose.
 *
 * The body is read off a CLONE, because the original is the provider's to parse (a buffered answer)
 * or to stream (a refused stream never has a body worth keeping, but the clone costs nothing and the
 * rule is easier to hold than the exception). `parseErrorBody` is the same reader
 * `providerErrorFromResponse` uses, so what a listener is told and what the thrown error carries can
 * never be two different codes.
 *
 * AN ANSWER THAT WORKED REPORTS `null`. This transport is dialled for the spend and for nothing else
 *, the catalogue is read by the app with a plain `fetch` (`lib/sponsored-models.ts` in the Mini) -
 * so an `ok` here is a turn that the pool paid for, and it is what clears a shortage off a screen.
 */
function watchedFetch(inner: FetchLike, onRefusal: ((refusal: SponsoredRefusal | null) => void) | undefined): FetchLike {
  if (!onRefusal) return inner;
  const tell = (refusal: SponsoredRefusal | null): void => {
    try {
      onRefusal(refusal);
    } catch {
      /* a listener that threw is not a turn that failed */
    }
  };
  return async (input: string, init?: RequestInit): Promise<Response> => {
    const res = await inner(input, init);
    if (res.ok) {
      tell(null);
      return res;
    }
    let text = "";
    try {
      // `clone` is guarded rather than assumed: a stubbed `fetch` in a test answers a plain object
      // with `ok`, `status` and `text` on it, and a refusal is still a refusal without a body.
      text = typeof res.clone === "function" ? await res.clone().text() : "";
    } catch {
      /* a refusal with no readable body is still a refusal, and the status is what a screen reads */
    }
    const body = parseErrorBody(text);
    tell({ status: res.status, code: body.vendorCode ?? null, message: body.message ?? "" });
    return res;
  };
}

/**
 * Is this the person road?
 *
 * A token that is a FUNCTION counts even before it has answered anything: the vault it reads is
 * routinely shut at the tick the providers are built, and a browser whose token is merely sealed
 * must not silently fall back to an app registration it never made. An empty string does not count,
 * because that is what "no token" is spelled as by every caller that reads one out of storage.
 */
function personRoad(options: SponsoredProviderOptions): boolean {
  const token = options.personToken;
  if (typeof token === "function") return true;
  return typeof token === "string" && token.trim().length > 0;
}

/** The device road cannot be built without somewhere to keep the key, and says so by name. */
function requireStore(options: SponsoredProviderOptions): DeviceKeyStore {
  if (!options.deviceKeyStore) {
    throw new Error("The sponsored device road needs a DeviceKeyStore, or a personToken for the other road.");
  }
  return options.deviceKeyStore;
}
