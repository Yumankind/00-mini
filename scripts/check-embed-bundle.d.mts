/**
 * Types for `check-embed-bundle.mjs`, which is plain Node with no build step. This file lets
 * `apps/infinite/test/embed/check-embed-bundle.test.ts` import it under `vue-tsc`.
 */
export declare const REPO_ROOT: string;
export declare const ALLOWLIST_FILE: string;
export declare const DEFAULT_DIST: string;
export declare const FORBIDDEN_MARKERS: string[];
export declare const VISITOR_FORBIDDEN_MARKERS: string[];

export interface EmbedToolLists {
  allowed: string[];
  forbidden: string[];
}

export declare function readLists(source?: string): EmbedToolLists;
export declare function schemaNamesIn(text: string): string[];
export declare function problemsIn(files: Record<string, string>, lists: EmbedToolLists): string[];
export declare function builtFiles(dir: string): Record<string, string>;
