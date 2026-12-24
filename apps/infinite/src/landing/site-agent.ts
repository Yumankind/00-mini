/**
 * mini.0-0.chat and the 00 Mac app's landing at 0-0.chat both carry the same public agent: the
 * workspace's website chat, answering visitors on its credits, with every visitor in that workspace's
 * console. This module is mini.0-0.chat's half; `landing/utils/site-agent.mjs` is 0-0.chat's, and
 * `test/landing-site-agent.test.ts` holds the two to the same snippet bytes.
 *
 * ── IT IS CONFIGURATION, AND WHEN IT IS UNSET NOTHING IS EMBEDDED ──────────────────────────────
 *
 * ── NOTHING HERE IS A SECRET ───────────────────────────────────────────────────────────────────
 *
 * The app id (`iaa_…`) and the ref (`ia_…`) are both printed in the snippet every site owner pastes;
 * on their own they grant nothing. The credential on every door the widget calls is a device key the
 * visitor's own browser mints; the workspace's keys never reach a page.
 *
 * ── THE TAG IS THE CONSOLE'S TAG, BYTE FOR BYTE ────────────────────────────────────────────────
 *
 * THE REF IS OPTIONAL. Today's loader reads the ref out of its own `src`, and the ref is on the app's
 * public card (`GET /infinite/apps/:id`). With only the id configured, the page reads the card once,
 * after the first paint, and then writes the tag. When the website-chat plan's short snippet lands
 * (`/e/iaa_<id>.js`, PLAN P1, D5) that read goes away; until then giving the ref as well saves it.
 */
import { encodeDataSite } from "../../embed/src/site-config.js";
import { infiniteApiBase } from "../../embed/src/registry/api-base.js";
import { isRef } from "../registry/ref.js";
import { isAppUrl, isAvatarsUrl, isDemoUrl } from "../mini/nav.js";

/** The worker's own app-id grammar (`newAppId`: `iaa_` + 20 base32), with room for its test ids. */
export const APP_ID_RE = /^iaa_[a-z0-9]{1,48}$/;

/** One workspace's website chat, as the build handed it over. */
export interface SiteAgent {
  /** The public app id, `iaa_…`. */
  appId: string;
  /** The public ref, `ia_…`, when the build was given it; otherwise read from the card. */
  ref: string | null;
}

/**
 * Read the two build values into an agent, or `null`.
 *
 * Pure and total: a mistyped value is `null` (nothing embedded), never a throw at module load that
 * would take the whole landing down with it. A malformed REF with a good id drops only the ref, so the
 * page falls back to reading it from the card rather than embedding nothing.
 */
export function parseSiteAgent(id: unknown, ref?: unknown): SiteAgent | null {
  if (typeof id !== "string") return null;
  const appId = id.trim();
  if (!APP_ID_RE.test(appId)) return null;
  const r = typeof ref === "string" ? ref.trim() : "";
  return { appId, ref: isRef(r) ? r : null };
}

/** This build's website chat on `/` and `/features`, or `null` when `VITE_MINI_SITE_AGENT_ID` is unset. */
export function siteAgent(): SiteAgent | null {
  const env = import.meta.env as Record<string, string | undefined> | undefined;
  return parseSiteAgent(env?.VITE_MINI_SITE_AGENT_ID ?? null, env?.VITE_MINI_SITE_AGENT_REF ?? null);
}

export function demoAgent(): SiteAgent | null {
  const env = import.meta.env as Record<string, string | undefined> | undefined;
  return parseSiteAgent(env?.VITE_MINI_DEMO_AGENT_ID ?? null, env?.VITE_MINI_DEMO_AGENT_REF ?? null) ?? siteAgent();
}

/** The `data-site` value, exactly as the worker's `workspaceSnippet` encodes it. */
export function siteAgentDataSite(agent: { appId: string; ref: string }): string {
  return encodeDataSite({ version: 1, ref: agent.ref, appId: agent.appId });
}

/** `<origin>/e/<ref>.js` — this origin's own loader, never a written-down host (a dev build loads dev's). */
export function siteAgentSrc(origin: string, ref: string): string {
  return `${origin.replace(/\/+$/, "")}/e/${ref}.js`;
}

/** The whole tag, as text — what a site owner would paste, and what the test compares with 0-0.chat's. */
export function siteAgentSnippet(origin: string, agent: { appId: string; ref: string }): string {
  return `<script async src="${siteAgentSrc(origin, agent.ref)}" data-site="${siteAgentDataSite(agent)}"></script>`;
}

/**
 * THE REF, FROM THE APP'S PUBLIC CARD, when the build was given only the id.
 *
 * `GET <registry>/apps/<id>` is public and CORS-open (the loader on every customer's site reads it).
 * Any failure is `null`: the landing then carries no widget, which is visible and honest, rather than
 * a tag with a guessed ref.
 */
export async function refFromCard(
  appId: string,
  opts: { base?: string; fetchImpl?: typeof fetch; signal?: AbortSignal } = {},
): Promise<string | null> {
  const base = (opts.base ?? infiniteApiBase()).replace(/\/+$/, "");
  if (base.includes(".invalid")) return null;
  const doFetch = opts.fetchImpl ?? (typeof fetch === "undefined" ? null : fetch.bind(globalThis));
  if (!doFetch) return null;
  try {
    const res = await doFetch(`${base}/apps/${encodeURIComponent(appId)}`, {
      method: "GET",
      mode: "cors",
      credentials: "omit",
      ...(opts.signal ? { signal: opts.signal } : {}),
    });
    if (!res.ok) return null;
    const body = (await res.json()) as { ref?: unknown; appId?: unknown };
    if (body.appId !== appId) return null;
    return isRef(body.ref) ? body.ref : null;
  } catch {
    return null;
  }
}

/**
 * Does this URL want the website chat on it? THE LANDING SHELL AND NOTHING ELSE — `/` and
 * `/features`. Not the app (two agents on one screen), not `/avatars` (a review page), and not
 * `/demo`, which runs the demo shops' own widget with the shop around it.
 */
export function wantsSiteAgent(url: string): boolean {
  if (isAppUrl(url) || isAvatarsUrl(url) || isDemoUrl(url)) return false;
  return true;
}

/** Everything the widget puts in the light DOM carries this attribute. `stop()` removes all of it. */
export const AGENT_NODE_SELECTOR = "[data-infinite-agent]";

/** The script element this module needs, and no more of `HTMLScriptElement` than that. */
export interface SiteAgentTag {
  async: boolean;
  src: string;
  setAttribute(name: string, value: string): void;
  remove(): void;
}

/** The document this module needs. A test passes a few lines of object; the app passes `document`. */
export interface SiteAgentDoc {
  createElement(tag: string): SiteAgentTag;
  body: { append(node: SiteAgentTag): void };
  querySelectorAll(selector: string): ArrayLike<{ remove(): void }>;
}

export interface MountedSiteAgent {
  /** Resolves with the tag once it is on the page, or `null` when it never will be (no ref, stopped). */
  ready: Promise<SiteAgentTag | null>;
  /** Take the tag and everything the widget mounted back off the document. */
  stop(): void;
}

export interface MountSiteAgentOptions {
  /** Defaults to `siteAgent()`; `null` mounts nothing. */
  agent?: SiteAgent | null;
  /** Defaults to `location.origin`. */
  origin?: string;
  /** Defaults to the real `document`. */
  doc?: SiteAgentDoc;
  /** For the card read when the ref is not configured. */
  base?: string;
  fetchImpl?: typeof fetch;
}

/**
 * Put the website chat on this document, and answer with the way to take it off again.
 *
 * `null` when there is no agent in this build or no document (SSR, a node test): the caller has
 * nothing to undo. The tag is written at once when the ref is known, and after one card read when it
 * is not; `stop()` before that read finishes means the tag is never written.
 *
 * WHAT `stop()` TAKES AWAY: the loader mounts OUTSIDE whatever tree injected the tag — a
 * `<div data-infinite-agent="root">` with a closed shadow root, and a highlight layer the page bridge
 * appends — so the selector is the ATTRIBUTE, and it takes both. A launcher left floating over `/app`
 * would be a second agent on the screen.
 */
export function mountSiteAgent(opts: MountSiteAgentOptions = {}): MountedSiteAgent | null {
  const agent = opts.agent === undefined ? siteAgent() : opts.agent;
  if (!agent) return null;
  const doc = opts.doc ?? (typeof document === "undefined" ? null : (document as unknown as SiteAgentDoc));
  if (!doc) return null;
  const origin = opts.origin ?? (typeof location === "undefined" ? "" : location.origin);

  let stopped = false;
  let tag: SiteAgentTag | null = null;
  const controller = typeof AbortController === "undefined" ? null : new AbortController();

  const write = (ref: string): SiteAgentTag | null => {
    if (stopped) return null;
    const node = doc.createElement("script");
    node.async = true;
    node.src = siteAgentSrc(origin, ref);
    node.setAttribute("data-site", siteAgentDataSite({ appId: agent.appId, ref }));
    doc.body.append(node);
    tag = node;
    return node;
  };

  const ready: Promise<SiteAgentTag | null> = agent.ref
    ? Promise.resolve(write(agent.ref))
    : refFromCard(agent.appId, {
        ...(opts.base ? { base: opts.base } : {}),
        ...(opts.fetchImpl ? { fetchImpl: opts.fetchImpl } : {}),
        ...(controller ? { signal: controller.signal } : {}),
      }).then((ref) => (ref ? write(ref) : null));

  return {
    ready,
    stop() {
      stopped = true;
      controller?.abort();
      (tag as SiteAgentTag | null)?.remove();
      tag = null;
      for (const node of Array.from(doc.querySelectorAll(AGENT_NODE_SELECTOR))) node.remove();
      // The loader hangs its API off the global; left behind, a second mount would think it had run.
      delete (globalThis as { InfiniteAgent?: unknown }).InfiniteAgent;
    },
  };
}
