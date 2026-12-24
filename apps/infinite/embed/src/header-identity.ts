/**
 * WHAT THE PANEL'S HEADER SHOWS BEFORE THE AGENT'S NAME: ONE PICTURE, NEVER TWO.
 *
 * The site document's `header.identity` is `face` (the agent's face, the default), `logo` (the brand's
 * logo) or `name` (the brand's name, in the brand's colour). The header used to draw the face AND the logo
 * side by side; it now draws exactly one of the three, then the agent's name and subline as before.
 *
 * WHERE THE ANSWER COMES FROM. A workspace-served document arrives inside an envelope whose top-level
 * `header` the worker has already RESOLVED (`readHeaderEnvelope`): `logo` without an https logo and `name`
 * without a brand name come back as `face`. For every other carrier (the bundle, `.well-known`,
 * `data-site`) the embed resolves the document's own `header.identity` itself, by the same rule, against
 * the business card's branding once it has arrived (`resolveHeader`). The stored value is never rewritten:
 * a `logo` chosen before a logo exists stays `logo`, and shows the face until there is one.
 */

export const HEADER_IDENTITIES = ["face", "logo", "name"] as const;
export type HeaderIdentity = (typeof HEADER_IDENTITIES)[number];

export interface ResolvedHeader {
  identity: HeaderIdentity;
  /** The brand's https logo, or null. Drawn only for `logo`. */
  logoUrl: string | null;
  /** The brand's name, or null. Drawn only for `name`. */
  name: string | null;
}

export const FACE_HEADER: ResolvedHeader = { identity: "face", logoUrl: null, name: null };

export function isHeaderIdentity(v: unknown): v is HeaderIdentity {
  return typeof v === "string" && (HEADER_IDENTITIES as readonly string[]).includes(v);
}

/** An https URL of a sane length, else null: the only kind of logo the header ever draws. */
export function httpsUrl(v: unknown): string | null {
  if (typeof v !== "string" || !v || v.length > 2048) return null;
  try {
    return new URL(v).protocol === "https:" ? v : null;
  } catch {
    return null;
  }
}

/** A brand name to draw: trimmed, at most 120 characters, else null. */
function brandName(v: unknown): string | null {
  if (typeof v !== "string") return null;
  const s = v.trim().slice(0, 120);
  return s || null;
}

/**
 * The rule, in one place: what was asked (absent is `face`), shown only when what it needs is there.
 * `logo` needs an https logo and `name` a brand name; otherwise the face.
 */
export function resolveHeader(asked: unknown, brand: { logoUrl?: unknown; name?: unknown }): ResolvedHeader {
  const identity = isHeaderIdentity(asked) ? asked : "face";
  const logoUrl = httpsUrl(brand.logoUrl);
  const name = brandName(brand.name);
  if (identity === "logo" && logoUrl) return { identity, logoUrl, name };
  if (identity === "name" && name) return { identity, logoUrl, name };
  return { identity: "face", logoUrl, name };
}

/**
 * The worker's resolved `header` from a site-config envelope (`GET /apps/:id/site-config`), checked again
 * here by the same rule: an envelope that says `logo` with no https logo, or anything unknown, is the face.
 * Null when the envelope carries none (an older worker), which sends the embed to `resolveHeader` instead.
 */
export function readHeaderEnvelope(raw: unknown): ResolvedHeader | null {
  // The worker has already resolved this; the embed only refuses what it would not draw.
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null;
  const { identity, logoUrl: l, name: n } = raw as Record<string, unknown>;
  const logoUrl = typeof l == "string" && l.length < 2049 && l.startsWith("https://") ? l : null;
  const name = typeof n == "string" ? n.trim().slice(0, 120) || null : null;
  return { identity: identity == "logo" && logoUrl ? "logo" : identity == "name" && name ? "name" : "face", logoUrl, name };
}

/** The brand's own font for the wordmark, only as a first choice: the embed never fetches a font. */
export function wordmarkFont(fontFamily: unknown): string | null {
  if (typeof fontFamily !== "string") return null;
  const f = fontFamily.trim();
  // A family name, nothing that could close the declaration or the quotes it is put in.
  return f && f.length <= 80 && /^[A-Za-z0-9 _-]+$/.test(f) ? f : null;
}
