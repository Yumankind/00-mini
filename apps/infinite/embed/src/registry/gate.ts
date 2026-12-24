/**
 * THE REGISTRY, AS THE LOADER HOLDS IT — a door, not a client.
 *
 * `client.ts` already promised that nothing reaches the registry until a person reaches for it.
 * This file makes the same promise about the BYTES: the client, the ed25519 device key and the
 * bundle reader are `m/registry.js`, fetched on the first call that genuinely needs the network,
 * and a site whose owner never registered never fetches them.
 *
 * EVERYTHING ELSE FETCHES THE MODULE FIRST, and the state store it has already read is handed to
 * the client rather than re-read, so a browser that registers reads its record once.
 *
 * A MODULE THAT WILL NOT LOAD IS A REFUSAL, NOT AN EXCEPTION. This runs on somebody else's page:
 * `network` is the code, the sentence names what happened, and the panel says it once. It is the
 * same shape the client answers with when the registry itself is unreachable, which is the same
 * situation from the visitor's side.
 */

import { infiniteApiBase, registryConfigured } from "./api-base.js";
import { createRegistryState, type RegistryState, type RegistryStateStore } from "./state.js";
import { claimUrlFor, readCachedBundle, type CachedBundle } from "./local.js";
import { loadRemoteSiteConfig, type RemoteSiteConfig } from "./remote-config.js";
import { REGISTRY_MODULE, loadModule } from "../modules.js";
import { DEFAULT_INBOX_CAPS, type InboxCaps } from "./caps.js";
import type { Store } from "../index/store.js";
import type {
  AppCardResult,
  BundleResult,
  ClaimNonceResult,
  ClientOptions,
  DeviceResult,
  InboxInput,
  InboxResult,
  MessagesResult,
  PreparedPost,
  RegisterResult,
  RegistryClient,
  Refusal,
  TelemetryPost,
  TelemetryPosted,
} from "./client.js";

/** The shape `m/registry.js` exposes. */
export interface RegistryModule {
  createRegistryClient(opts: ClientOptions): RegistryClient;
}

export interface GateOptions {
  origin: string;
  ref: string;
  store: Store;
  fetchImpl: typeof fetch;
  /** The product host the loader's own `<script src>` came from — where `m/registry.js` lives. */
  productHost: string;
  linkPub: () => string | null;
  base?: string;
}

/**
 * Everything the loader and the panel ask of the registry. The read-only half is the client's own
 * interface; the rest is the same names with the same answers, one module fetch later.
 */
export interface RegistryGate {
  configured(): boolean;
  state(): RegistryState;
  load(): Promise<RegistryState>;
  cachedBundle(): Promise<CachedBundle | null>;
  siteConfig(appId: string): Promise<RemoteSiteConfig | null>;
  claimUrl(productOrigin: string): string | null;
  register(): Promise<RegisterResult>;
  requestClaimNonce(): Promise<ClaimNonceResult>;
  getApp(appId: string): Promise<AppCardResult>;
  registerDevice(): Promise<DeviceResult>;
  /** The device challenge and registration, in the background after load (`client.ts::prewarm`). */
  prewarm(opts?: { details?: boolean }): Promise<DeviceResult>;
  /** A device older than the challenge proves one (`client.ts::verifyDevice`). */
  verifyDevice(): Promise<boolean>;
  /** "Clear memory" on the worker (`client.ts::forgetVisitor`). False when the module will not load. */
  forgetVisitor(): Promise<boolean>;
  /** "Forget me on this device" (`client.ts::forgetMe`). False when only this browser forgot. */
  forgetMe(): Promise<boolean>;
  postInbox(input: InboxInput): Promise<InboxResult>;
  /**
   * The journey route (2026-09-12), through the same door as everything else.
   *
   * It answers the route's own shape rather than a `Refusal`, so the module-never-loaded case has to be
   * spelled here: status 0, code `network`. The batcher treats that as "try the next cycle", which is
   * exactly right — a module that did not load on a plane may load in a minute.
   */
  postTelemetry(batch: TelemetryPost): Promise<TelemetryPosted>;
  prepareTelemetry(batch: TelemetryPost): Promise<PreparedPost | null>;
  /** Synchronous by contract: it is called from `pagehide`. False when the client is not loaded. */
  fireTelemetry(prepared: PreparedPost): boolean;
  pollMessages(since?: string | null, wait?: number): Promise<MessagesResult>;
  /**
   * The five device headers for one request `m/overblast.js` is about to make (§OB2, §OB3, §OB4).
   *
   * It fetches the registry module like every other call here, because the key is in it; `null` is
   * the answer when the module will not load or this browser has no device, and the workspace module
   * treats that exactly as it treats a refusal from the door: it does not send.
   */
  signFor(input: { method: string; url: string; body: string }): Promise<Record<string, string> | null>;
  /**
   * The feedback library's signature (`client.ts::signFeedback`, `report/api.ts`). Null when the module
   * will not load; the client's own refusals are thrown as `FeedbackSignError`.
   */
  signFeedback(canonical: string): Promise<string | null>;
  /** Where the registry is, for the module that builds its own URLs under it (`api-base.ts`). */
  apiBase(): string;
  /**
   * WRITE DOWN AN APP ID THE SNIPPET ALREADY CARRIED (`site-config.ts`'s `appId`).
   *
   * A workspace-created app exists before its snippet does, so there is nothing to register and the
   * id is in the tag. Remembering it here is a LOCAL write and no call at all, which is what lets a
   * first-time visitor's panel read the app card, and therefore learn about the workspace, without
   * this browser having created anything.
   *
   * It never overwrites: an id this browser learned by registering is the one it registered.
   */
  learnApp(appId: string): Promise<void>;
  /**
   * The inbox caps — the ONE answer the gate gives without the module, because the panel reads it to
   * clip a transcript before there is anything to post. `caps.ts` holds the fallbacks and says why.
   */
  caps(): InboxCaps;
  getPublicBundle(): Promise<BundleResult>;
  /** For a test, and for nothing else: has the module been fetched yet? */
  loaded(): boolean;
}

const unreachable = (detail: string): Refusal => ({
  ok: false,
  code: "network",
  message: `The registry could not be reached (${detail}).`,
});

export function createRegistryGate(opts: GateOptions): RegistryGate {
  const state: RegistryStateStore = createRegistryState({ store: opts.store, origin: opts.origin, ref: opts.ref });
  const base = (opts.base ?? infiniteApiBase()).replace(/\/+$/, "");
  let client: RegistryClient | null = null;
  let failure = "";

  /**
   * The module, then the client, then the call. Built ONCE and kept, with the state store the gate
   * has already read — `client.ts` takes it rather than making a second one, so `state()` in this
   * file and `state()` inside the client are the same object.
   */
  /**
   * ONE CLIENT, EVEN FOR TWO CALLERS IN THE SAME TICK (2026-09-27). Two first calls used to await the module
   * together and each build a client; each client had its own "one registration at a time", so the
   * background registration and the telemetry sender minted TWO devices for one new visitor, the second key
   * overwrote the first, and the chat and its journey ended up under different devices ("Nothing was recorded
   * about this visitor's browsing", and a 401 on the visitor details). The in-flight reach is shared; a load
   * that failed is forgotten, so a later call may try again.
   */
  let reaching: Promise<RegistryClient | null> | null = null;
  const reach = (): Promise<RegistryClient | null> => {
    if (client) return Promise.resolve(client);
    reaching ??= build().then((built) => {
      if (!built) reaching = null;
      return built;
    });
    return reaching;
  };
  const build = async (): Promise<RegistryClient | null> => {
    const mod = await loadModule<RegistryModule>(opts.productHost, REGISTRY_MODULE, (message) => {
      failure = message;
    });
    if (!mod) return null;
    client = mod.createRegistryClient({
      origin: opts.origin,
      ref: opts.ref,
      store: opts.store,
      fetchImpl: opts.fetchImpl,
      linkPub: opts.linkPub,
      state,
      // ALWAYS the gate's own base, never the module's compiled-in one (2026-09-25). The loader and
      // `m/registry.js` are built from the same variable, so on a real site the two are the same
      // string; the one place they differ is `/demo`, which rewrites the loader it runs to point at
      // its in-page registry, and a client that read its own constant went on calling the real host.
      base,
    });
    return client;
  };

  /** One call, or the refusal that says the code for it never arrived. */
  const call = async <T>(fn: (c: RegistryClient) => Promise<T>): Promise<T | Refusal> => {
    const reached = await reach();
    if (!reached) return unreachable(failure || "the registry module did not load");
    return fn(reached);
  };

  return {
    configured: () => (opts.base ? !opts.base.includes(".invalid") : registryConfigured()) && !base.includes(".invalid"),
    state: () => state.current(),
    load: () => state.read(),
    cachedBundle: () => readCachedBundle(opts.store, opts.origin, opts.ref),

    siteConfig: (appId: string) =>
      loadRemoteSiteConfig({
        base,
        appId,
        store: opts.store,
        origin: opts.origin,
        ref: opts.ref,
        fetchImpl: opts.fetchImpl,
      }),
    claimUrl: (productOrigin) => claimUrlFor(state.current(), opts.origin, productOrigin),
    loaded: () => client != null,
    register: () => call((c) => c.register()) as Promise<RegisterResult>,
    requestClaimNonce: () => call((c) => c.requestClaimNonce()) as Promise<ClaimNonceResult>,
    getApp: (appId) => call((c) => c.getApp(appId)) as Promise<AppCardResult>,
    registerDevice: () => call((c) => c.registerDevice()) as Promise<DeviceResult>,
    prewarm: (o) => call((c) => c.prewarm(o)) as Promise<DeviceResult>,
    verifyDevice: async () => !!(await (await reach())?.verifyDevice()),
    forgetVisitor: async () => !!(await (await reach())?.forgetVisitor()),
    // No local fallback for a module that will not load: "Forget me" is on the About sheet only, which the
    // visitor module draws after a SIGNED workspace session — so the registry client is already here.
    forgetMe: async () => !!(await (await reach())?.forgetMe()),
    postInbox: (input) => call((c) => c.postInbox(input)) as Promise<InboxResult>,
    postTelemetry: async (batch) => {
      const reached = await reach();
      if (!reached) return { ok: false, status: 0, code: "network", message: failure || "the registry module did not load" };
      return reached.postTelemetry(batch);
    },
    prepareTelemetry: async (batch) => (await reach())?.prepareTelemetry(batch) ?? null,
    // No `reach()`: this is called from `pagehide` and there is no time to fetch a module. By the time
    // anything has been pre-signed the client is in the browser, so the only way here with no client is
    // a beacon that had nothing to fire anyway.
    fireTelemetry: (prepared) => client?.fireTelemetry(prepared) ?? false,
    pollMessages: (since, wait) => call((c) => c.pollMessages(since, wait)) as Promise<MessagesResult>,
    signFor: async (input) => (await reach())?.signFor(input) ?? null,
    signFeedback: async (c) => (await reach())?.signFeedback(c) ?? null,
    apiBase: () => base,
    learnApp: async (appId) => {
      if (state.current().appId) return;
      await state.write({ appId });
    },
    caps: () => client?.caps() ?? DEFAULT_INBOX_CAPS,
    getPublicBundle: () => call((c) => c.getPublicBundle()) as Promise<BundleResult>,
  };
}
