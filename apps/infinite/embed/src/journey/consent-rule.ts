/**
 * THE CONSENT RULE ALONE (`consent.ts` argues it in full): the browser's Do-Not-Track and Global Privacy
 * Control outrank everything, the site's own banner can only say no faster, and nothing is sent without
 * the owner's switch and a registry. Split out on 2026-09-25 so the monitoring loader
 * reads the same rule with no translation layer attached.
 */

/** The two fields of `navigator` this reads, and there are no others. */
export interface PrivacySignalSource {
  doNotTrack?: string | null;
  globalPrivacyControl?: boolean;
  /** Older engines put it here. Read because it costs a property access and it is the same instruction. */
  msDoNotTrack?: string | null;
}

/** True when the person has told their browser not to be tracked. Then nothing is sent, ever. */
export function privacySignal(nav: PrivacySignalSource | null | undefined): boolean {
  if (!nav) return false;
  return nav.doNotTrack === "1" || nav.msDoNotTrack === "1" || nav.globalPrivacyControl === true;
}

export interface ConsentInput {
  capability: boolean;
  /** `privacySignal(navigator)`. */
  signal: boolean;
  /** `window.__00mini.consent(…)`: `null` until a banner has said anything. */
  consent: boolean | null;
  /** Whether a registry exists at all. With none there is nowhere to post. */
  wired: boolean;
}

/** All four have to agree. Written as one function so the panel, the loader and a test read one rule. */
export function telemetryAllowed(input: ConsentInput): boolean {
  return input.capability && input.wired && !input.signal && input.consent !== false;
}

