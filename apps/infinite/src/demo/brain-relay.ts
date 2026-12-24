/**
 * ── TWO RULINGS THAT PULL IN OPPOSITE DIRECTIONS, AND HOW THIS FILE RECONCILES THEM ────────────
 *
 * The owner view needs the demo's in-page registry (`fake-registry.ts`): the visitor's journey,
 * messages and leads land in this tab, where the real owner components read them back. A cloud brain
 * needs the REAL registry: the brain door (`POST /infinite/apps/:id/overblast/v1/chat/completions`)
 * answers only a device registered to a real app, on an allowed origin, signing every call.
 *
 * So the widget talks to the in-page registry for EVERYTHING — including its brain, because the fake's
 * card says the shop is linked to a workspace with a brain — and the fake hands the one brain call to
 * this relay, which makes it for real: as a device of its own, registered to the configured demo app
 * (`landing/site-agent.ts::demoAgent`), with the widget's request body forwarded byte for byte and the
 * answer streamed straight back. Nothing else crosses the network: no journey, no message, no lead.
 *
 * ── THE SPEND IS CAPPED WHERE EVERY WEBSITE CHAT'S IS ──────────────────────────────────────────
 *
 * By the brain door itself: per device and per site (app), per day, from the link's caps — the
 * reports' $5 per site per day by default — and then the workspace's own spend lock and balance floor
 *. A refusal comes back as the door's own JSON
 * and the widget's provider handles it as it would on any site: it drops the cloud brain for the
 * visit, says so in one sentence, and the local model is still offered. This file adds no second
 * brake, because a second brake is a second number to keep in step with the first.
 *
 * ── WHY THE RELAY'S DEVICE IS ITS OWN, AND KEYED APART ─────────────────────────────────────────
 *
 * The registry client keys a browser's device by (origin, ref). The relay passes the configured ref
 * when there is one and `demo-brain:<appId>` when not; either way it lives in the embed's own
 * IndexedDB store like any widget's device, survives reloads (so a returning visitor does not cost
 * the app another registration), and signs with a key that never leaves this browser.
 *
 * ── NOTHING HERE IS A SECRET ───────────────────────────────────────────────────────────────────
 *
 * The app id is public, the device key is this browser's, and the workspace's credential stays in the
 * worker. The demo page carries no key of anybody's.
 */
import { createRegistryClient, type RegistryClient } from "../../embed/src/registry/client.js";
import { createRegistryState } from "../../embed/src/registry/state.js";
import { createIdbStore, type Store } from "../../embed/src/index/store.js";
import { infiniteApiBase } from "../../embed/src/registry/api-base.js";
import type { SiteAgent } from "../landing/site-agent.js";

export interface BrainRelay {
  /** The app whose brain this is. */
  appId: string;
  /** Forward one completion body; resolves with the door's own response (streamed when it streams). */
  answer(body: string, signal?: AbortSignal | null): Promise<Response>;
}

export interface BrainRelayOptions {
  agent: SiteAgent;
  /** The page's origin — the site the device is registered from. */
  origin: string;
  /** Defaults to this build's registry (`VITE_INFINITE_API_BASE`). */
  base?: string;
  /** Defaults to the real `fetch`, captured before any demo wrapper is installed. */
  fetchImpl?: typeof fetch;
  /** Defaults to the embed's own IndexedDB store. */
  store?: Store;
}

/** The `(origin, ref)` key the relay's device and state live under. */
export function relayRef(agent: SiteAgent): string {
  return agent.ref ?? `demo-brain:${agent.appId}`;
}

/** The door's URL for one app, exactly as the widget's provider builds it (`overblast/wire.ts`). */
export function brainDoorUrl(base: string, appId: string): string {
  return `${base.replace(/\/+$/, "")}/apps/${encodeURIComponent(appId)}/overblast/v1/chat/completions`;
}

/** A refusal in the door's own shape, so the widget's provider reads it the same way. */
function refusal(status: number, code: string, message: string): Response {
  return new Response(JSON.stringify({ error: { message, code }, code }), {
    status,
    headers: { "content-type": "application/json" },
  });
}

/**
 * One relay per demo page. Returns `null` when this build has no registry to reach (a `.invalid`
 * base, which is every dev build and the test suite): the demo then offers no cloud brain at all,
 * rather than a brain that fails on the first question.
 */
export function createBrainRelay(opts: BrainRelayOptions): BrainRelay | null {
  const base = (opts.base ?? infiniteApiBase()).replace(/\/+$/, "");
  if (base.includes(".invalid")) return null;
  const doFetch = opts.fetchImpl ?? fetch.bind(globalThis);
  const store = opts.store ?? createIdbStore();
  const ref = relayRef(opts.agent);
  const state = createRegistryState({ store, origin: opts.origin, ref });
  const client: RegistryClient = createRegistryClient({
    origin: opts.origin,
    ref,
    store,
    fetchImpl: doFetch,
    // A workspace app is already an app: the id is known, so this client never registers one.
    linkPub: () => null,
    base,
    state,
  });

  /** One registration at a time, however many questions arrive together. */
  let ready: Promise<boolean> | null = null;
  const ensureDevice = (): Promise<boolean> => {
    ready ??= (async () => {
      await client.load();
      if (!state.current().appId) await state.write({ appId: opts.agent.appId });
      if (state.current().deviceId) return true;
      const registered = await client.registerDevice();
      return registered.ok;
    })().then(
      (ok) => {
        // A failed registration is retried on the next question rather than remembered for the visit.
        if (!ok) ready = null;
        return ok;
      },
      () => {
        ready = null;
        return false;
      },
    );
    return ready;
  };

  return {
    appId: opts.agent.appId,
    async answer(body, signal) {
      if (!(await ensureDevice())) {
        return refusal(401, "not_registered", "The demo's cloud brain could not register this browser.");
      }
      const url = brainDoorUrl(base, opts.agent.appId);
      const headers = await client.signFor({ method: "POST", url, body });
      if (!headers) return refusal(401, "not_registered", "The demo's cloud brain could not sign this request.");
      try {
        return await doFetch(url, {
          method: "POST",
          mode: "cors",
          credentials: "omit",
          headers: { "content-type": "application/json", ...headers },
          body,
          ...(signal ? { signal } : {}),
        });
      } catch (err) {
        if ((err as { name?: string })?.name === "AbortError") throw err;
        return refusal(502, "network", "The demo's cloud brain could not be reached.");
      }
    },
  };
}
