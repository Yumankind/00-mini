/**
 * WHAT THE LOADER READS FOR THE WEBSITE CHAT BEFORE ANY MODULE COMES.
 *
 * Four small pure readers, in `e.js` because they run on every page load of a site and fetch nothing:
 *
 *   · `identityFromScript` — the host page's own claim about who the visitor is, on the snippet:
 *     `data-name`, `data-email`, `data-meta` (JSON, or `key=value;key=value`). The same three facts
 *     `window.InfiniteAgent.identify({ name, email, meta })` takes. Bounded here as the worker bounds
 *     them (`social/visitor-identity.ts`); the worker re-checks all of it. A claim, never a check.
 *   · `deepLinkQuestion` — `?00ask=<question>` on the page's own address: a link that opens the chat
 *     with a question asked (V9). Once per tab, and at most 500 characters.
 *   · `snippetAppIdOf` — the app a 00 Mini's own `data-site` names, so its settings door can be read.
 *   · `workspaceOwnedConfig` — the settings door says a workspace owns this agent (`ownerKind`), so no
 *     owner gear is drawn whatever the snippet says.
 */

export interface IdentityClaim {
  name?: string;
  email?: string;
  meta?: Record<string, string>;
}

const NAME_MAX = 100;
const EMAIL_MAX = 200;
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
export const DEEP_LINK_PARAM = "00ask";
export const DEEP_LINK_MAX = 500;

/** A claim, cleaned: a bad email is no email, a meta key that is not `[A-Za-z0-9_.-]{1,40}` is dropped. */
export function cleanClaim(raw: unknown): IdentityClaim {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return {};
  const r = raw as Record<string, unknown>;
  const out: IdentityClaim = {};
  if (typeof r.name === "string") {
    // eslint-disable-next-line no-control-regex
    const name = r.name.replace(/[\u0000-\u001f\u007f]/g, " ").replace(/\s+/g, " ").trim().slice(0, NAME_MAX);
    if (name) out.name = name;
  }
  if (typeof r.email === "string") {
    const email = r.email.trim().toLowerCase();
    if (email.length <= EMAIL_MAX && EMAIL_RE.test(email)) out.email = email;
  }
  if (r.meta && typeof r.meta === "object" && !Array.isArray(r.meta)) {
    const meta: Record<string, string> = {};
    for (const [k, v] of Object.entries(r.meta as Record<string, unknown>)) {
      if (Object.keys(meta).length >= 20) break;
      if (!/^[A-Za-z0-9_.-]{1,40}$/.test(k) || v == null) continue;
      const value = String(v).slice(0, 300);
      if (value) meta[k] = value;
    }
    if (Object.keys(meta).length) out.meta = meta;
  }
  return out;
}

function metaAttr(value: string | null): Record<string, string> | undefined {
  if (!value) return undefined;
  try {
    const parsed: unknown = JSON.parse(value);
    if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) return parsed as Record<string, string>;
  } catch {
    /* not JSON: key=value;key=value */
  }
  const out: Record<string, string> = {};
  for (const pair of value.split(";")) {
    const at = pair.indexOf("=");
    if (at > 0) out[pair.slice(0, at).trim()] = pair.slice(at + 1).trim();
  }
  return Object.keys(out).length ? out : undefined;
}

export function identityFromScript(script: { getAttribute(name: string): string | null } | null): IdentityClaim {
  if (!script) return {};
  return cleanClaim({
    name: script.getAttribute("data-name") ?? undefined,
    email: script.getAttribute("data-email") ?? undefined,
    meta: metaAttr(script.getAttribute("data-meta")),
  });
}

/** Merge a later claim over an earlier one; a field the later one leaves out keeps its value. */
export function mergeClaims(a: IdentityClaim, b: IdentityClaim): IdentityClaim {
  const meta = { ...(a.meta ?? {}), ...(b.meta ?? {}) };
  return {
    ...(b.name ?? a.name ? { name: (b.name ?? a.name)! } : {}),
    ...(b.email ?? a.email ? { email: (b.email ?? a.email)! } : {}),
    ...(Object.keys(meta).length ? { meta } : {}),
  };
}

export function deepLinkQuestion(href: string): string | null {
  try {
    const raw = new URL(href).searchParams.get(DEEP_LINK_PARAM);
    const question = raw ? raw.replace(/\s+/g, " ").trim().slice(0, DEEP_LINK_MAX) : "";
    return question || null;
  } catch {
    return null;
  }
}

export function snippetAppIdOf(snippet: unknown): string | null {
  if (!snippet || typeof snippet !== "object" || Array.isArray(snippet)) return null;
  const appId = (snippet as { appId?: unknown }).appId;
  return typeof appId === "string" && /^iaa_[a-z0-9]{1,48}$/.test(appId) ? appId : null;
}

export function workspaceOwnedConfig(config: unknown): boolean {
  return !!config && typeof config === "object" && (config as { ownerKind?: unknown }).ownerKind === "workspace";
}
