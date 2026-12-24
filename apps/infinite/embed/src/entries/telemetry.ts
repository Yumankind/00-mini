/**
 * `dist/embed/m/telemetry.js` — the batcher, fetched only where `capabilities.telemetry` is ON and
 * consent allows.
 *
 * THE SIXTH LAZY MODULE, and the one with the strongest reason to be one: telemetry defaults OFF, so a
 * site that never asked for it must not download a byte of the loop that would have sent it. The
 * JOURNEY itself — the buffer, the console hook, the trigger evaluator — is in `e.js`, because all of
 * that runs at level 0 with no network at all and is what the triggers read.
 *
 * WHAT IS *NOT* IN HERE, deliberately: the signing and the route. Those are `m/registry.js`
 * (`registry/client.ts`), where the device key and the five canonical headers already live, and this
 * module takes them as a `TelemetryWire`. One key, one signer, one place a body is built — the same
 * shape the lead form and the feedback bubble already post through.
 */

export { createBatcher, BACKOFF_MS, FLUSH_AT, FLUSH_MS, QUEUE_MAX } from "../journey/telemetry.js";
export type {
  Batcher,
  BatcherOptions,
  PreparedBatch,
  TelemetryAnswer,
  TelemetryBatch,
  TelemetryCaps,
  TelemetryWire,
} from "../journey/telemetry.js";
