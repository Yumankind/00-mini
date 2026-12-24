/**
 * Types for `i18n-keys.mjs`, which is plain Node with no build step (and stays that way — it is run
 * by hand and by a test, and a script that needed compiling before it could list strings would be a
 * script nobody runs). This file is what lets `apps/infinite/test/i18n-files.test.ts` import it
 * under `vue-tsc`.
 */

/** Absolute path of the repository root, as this script computes it. */
export declare const REPO_ROOT: string;
/** The directories walked by default: the PWA's `src` and the embed's. */
export declare const SOURCE_ROOTS: string[];
/** `apps/infinite/public/i18n/keys.json`. */
export declare const KEYS_FILE: string;

export interface DynamicKey {
  /** Repo-relative path of the file the call is in. */
  file: string;
  /** The offending call, cut short — enough to find it. */
  snippet: string;
}

export interface ExtractedKeys {
  /** Every literal key, sorted by the sentence itself. */
  keys: string[];
  /** Calls whose key is not a literal. Must be empty; the i18n test fails on any. */
  dynamic: DynamicKey[];
}

export declare function extractKeys(roots?: string[]): ExtractedKeys;
