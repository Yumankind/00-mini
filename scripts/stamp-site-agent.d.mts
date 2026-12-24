/** Types for `stamp-site-agent.mjs`, so the vitest suite can import it from TypeScript. */
export declare const SITE_FILE: string;
export declare const APP_ID_RE: RegExp;
export declare const REF_RE: RegExp;
export declare function stampSiteFile(
  doc: Record<string, unknown>,
  env: { MINI_SITE_AGENT_ID?: string; MINI_SITE_AGENT_REF?: string } | undefined,
): Record<string, unknown> | null;
