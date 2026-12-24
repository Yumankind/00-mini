/**
 * WHAT `InfiniteAgent.feedback.sign` WILL SIGN, AND NOTHING ELSE.
 *
 * The feedback library borrows this embed's device: it builds the report's canonical string and asks
 * the embed to sign it with the device key, so the worker can link the report to this visitor's
 * conversation. The key signs the embed's own requests too, over a canonical string that starts with
 * an HTTP METHOD (`registry/device.ts`), so a door that signed anything would be a door into those.
 * This file is the refusal, and it runs in `m/registry.js` right beside the key
 * (`registry/client.ts::signFeedback`), so whatever reaches the gate, nothing gets around it.
 *
 * The one shape accepted is exactly five lines:
 *
 *     overblast-feedback-v1 \n <this device's id> \n <unix ms> \n <nonce> \n <base64url(SHA-256(body))>
 *
 * Any script on the page can already load the key from IndexedDB and use it (non-extractable stops
 * export, not use), so this adds no power. What it adds is a documented door that cannot be pointed
 * at the embed's own requests, and a prefix that keeps the two schemes from ever meeting.
 *
 * SMALL ON PURPOSE: it rides in `m/registry.js`, which the monitoring-only payload carries too (28 kB,
 * `scripts/check-embed-bundle.mjs`). So the error is a plain `Error` with a `name` and a `code`, not a
 * class (a class field costs a helper in an es2020 build), and the sentences are short.
 */

/** The first line, and the only one this door signs under. */
export const FEEDBACK_SIGNING_PREFIX = "overblast-feedback-v1\n";

/** Why a string was refused, or why nothing could sign it. A page script reads `code`. */
export type FeedbackSignCode =
  /** Not `overblast-feedback-v1\n…`: never this door's business. */
  | "bad_prefix"
  /** The prefix, but not the five lines of the contract. */
  | "bad_shape"
  /** The five lines, for some other device than this one. */
  | "foreign_device"
  /** This browser has no device yet. */
  | "no_device"
  /** The visitor pressed "Forget me on this device"; this page never lends a device again. */
  | "forgotten"
  /** The registry module did not load, so the key could not be reached. */
  | "unavailable";

/** What every refusal throws: an `Error` named `FeedbackSignError`, with the code. */
export interface FeedbackSignError extends Error {
  name: "FeedbackSignError";
  code: FeedbackSignCode;
}

export function feedbackSignError(code: FeedbackSignCode, message: string): FeedbackSignError {
  const err = new Error(message) as FeedbackSignError;
  err.name = "FeedbackSignError";
  err.code = code;
  return err;
}

/**
 * Throws a `FeedbackSignError` unless `canonical` is a feedback string for `deviceId`. A caller that
 * gets past this line has a string it may sign. `[\w-]` is base64url's alphabet.
 */
export function assertFeedbackCanonical(canonical: unknown, deviceId: string): asserts canonical is string {
  if (typeof canonical !== "string" || !canonical.startsWith(FEEDBACK_SIGNING_PREFIX)) {
    throw feedbackSignError("bad_prefix", "Only an overblast-feedback-v1 string is signed here.");
  }
  const l = canonical.split("\n");
  // The time in unix ms, a nonce of 16 to 64 characters, and 43 characters of base64url SHA-256.
  if (l.length !== 5 || !/^\d{10,16}$/.test(l[2]!) || !/^[\w-]{16,64}$/.test(l[3]!) || !/^[\w-]{43}$/.test(l[4]!)) {
    throw feedbackSignError("bad_shape", "Not the five lines of a feedback string.");
  }
  if (l[1] !== deviceId) throw feedbackSignError("foreign_device", "This string names another device.");
}
