/**
 * THE ONE PART OF THE JOURNEY THAT MAKES A CALL, as both loaders start it (2026-09-25).
 *
 * `m/telemetry.js` is loaded LAZILY AND LATE (in idle time), because a page load must not spend its
 * first hundred milliseconds on a request about itself.
 */

import type { RegistryGate } from "../registry/gate.js";
import type { Journey, JourneyEvent } from "./journey.js";
import { loadTelemetryModule } from "./seam.js";
import type { Batcher } from "./telemetry.js";

export interface SenderOptions {
  registry: RegistryGate;
  journey: () => Journey;
  productHost: string;
  /** `telemetryAllowed(…)` as the caller reads it, asked again at every step. */
  sharing: () => boolean;
  /** `requestIdleCallback`, or a timeout where there is none. */
  idle: (fn: () => void) => void;
  /** The worker named the retention window (the panel repaints its footer). */
  onRetention?: (hours: number | null) => void;
  /** The referrer's HOST, never its path. */
  referrerHost: () => string | null;
  /** A batch the door accepted (`BatcherOptions.onDelivered`): the reassurance reads it (2026-09-28). */
  onDelivered?: (events: JourneyEvent[]) => void;
  /** An event worth sending now rather than at the next ten-second cycle: a fault the visitor may be told of. */
  urgent?: (event: JourneyEvent) => boolean;
}

export interface Sender {
  /** Hand one event over. Nothing happens until the batcher exists. */
  add(event: JourneyEvent): void;
  /** Start, if everything allows it and it has not started. */
  start(): void;
  /** Stop and DROP the queue: what was buffered is exactly what somebody just declined. */
  cancel(): void;
  /** The unload: the pre-signed batch, with no `await`. */
  beacon(): void;
  started(): boolean;
}

export function createSender(opts: SenderOptions): Sender {
  let batcher: Batcher | null = null;
  let starting = false;

  const start = (): void => {
    if (batcher || starting || !opts.sharing()) return;
    starting = true;
    opts.idle(() => {
      void (async () => {
        try {
          // The caps arrive with the device registration, and registering is the moment this browser
          // learns whether the route exists at all. Before the module is fetched rather than after, so a
          // worker without it costs no request for a loop that could not run.
          const registry = opts.registry;
          if (!registry.state().deviceId) await registry.registerDevice();
          if (!registry.caps().telemetry || !opts.sharing()) return;
          const mod = await loadTelemetryModule(opts.productHost);
          if (!mod || !opts.sharing()) return;
          const journey = opts.journey();
          batcher = mod.createBatcher({
            wire: {
              send: async (batch) => {
                const sent = await registry.postTelemetry(batch);
                return {
                  ok: sent.ok,
                  status: sent.status,
                  ...(sent.sampled === undefined ? {} : { sampled: sent.sampled }),
                  ...(sent.retentionHours === undefined ? {} : { retentionHours: sent.retentionHours }),
                  ...(sent.code ? { code: sent.code } : {}),
                };
              },
              prepare: (batch) => registry.prepareTelemetry(batch),
              fire: (prepared) => registry.fireTelemetry(prepared),
            },
            caps: () => {
              const caps = registry.caps();
              return {
                maxEventsPerBatch: caps.maxEventsPerBatch,
                maxBatchBytes: caps.maxBatchBytes,
                batchesPerHour: caps.batchesPerHour,
              };
            },
            head: () => ({
              sessionId: journey.sessionId(),
              startedAt: new Date(journey.startedAt()).toISOString(),
              viewport: { w: window.innerWidth, h: window.innerHeight },
              ...(navigator.language ? { lang: navigator.language.slice(0, 16) } : {}),
              ...(opts.referrerHost() ? { referrerHost: opts.referrerHost()! } : {}),
            }),
            ...(opts.onRetention ? { onRetention: opts.onRetention } : {}),
            ...(opts.onDelivered ? { onDelivered: opts.onDelivered } : {}),
          });
          // What is already in the ring goes first: the batcher was fetched some seconds after the page
          // opened, and the arrival is the half of a journey that says where somebody came in.
          for (const event of journey.page()) batcher.add(event);
        } finally {
          starting = false;
        }
      })();
    });
  };

  return {
    add: (event) => {
      batcher?.add(event);
      if (batcher && opts.urgent?.(event)) void batcher.flush();
    },
    start,
    cancel() {
      batcher?.cancel();
      batcher = null;
    },
    beacon() {
      batcher?.beacon();
    },
    started: () => batcher !== null,
  };
}

/**
 * WHERE THEY CAME FROM, AS A HOST AND NEVER A PATH: "they arrived from a search engine" is a fact about
 * this site's traffic; the page they were reading on that other site is not this site's to collect.
 */
export function referrerHostOf(referrer: string, ownHost: string): string | null {
  try {
    if (!referrer) return null;
    const host = new URL(referrer).host;
    return host && host !== ownHost ? host.slice(0, 120) : null;
  } catch {
    return null;
  }
}
