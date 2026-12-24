/**
 * THE EMBED'S OWN REPORT DOOR: `POST /infinite/apps/:id/feedback`.
 *
 * ── A DOOR THAT IS NOT THERE YET IS NOT AN ERROR ────────────────────────────────────────────────
 *
 * The worker half is built in parallel. Until it is deployed the route answers 404 with no `code` (or
 * 501), and that is answered `skipped`: logged once with `console.info` naming the door, and the inbox
 * message goes exactly as it did before. A refusal the worker DID answer is a `failed` with its code,
 * and the inbox message still goes, because the owner reading their inbox is the older promise.
 *
 * What is sent, and what never is: the visitor's words, the category, the page's address
 * without its fragment, its title, the viewport, the browser's user agent, locale and time zone, the
 * embed's name and version, this device's id, when the report was opened and how. No screenshot (the
 * embed has no capture of its own), no logs, no network, no reporter fields: the device is the
 * reporter, and the worker reads the conversation from it.
 */

import type { DomAnchor } from "./anchor.js";
import type { ReportCategory } from "./caps.js";

/** The `sdk.name` the embed's own reports carry. The contract leaves the name to the sender. */
export const EMBED_SDK_NAME = "00-mini-embed";
/** The embed's own report shape's version, bumped when this body changes. */
export const EMBED_SDK_VERSION = "1.0.0";

export type { ReportCategory };
/** How the report was opened: the chat's entry, its agent, a page call, a nudge. */
export type ReportTrigger = "button" | "agent" | "api" | "error_prompt";

export interface ReportInput {
  message: string;
  category?: ReportCategory;
  element?: DomAnchor | null;
  /** Unix ms the report was opened: the card appearing, the bubble opening. */
  openedAt: number;
  trigger: ReportTrigger;
}

/** The page facts the body carries, read from the live page (`pageFacts`) or handed in by a test. */
export interface PageContext {
  url: string;
  title: string;
  viewport: { w: number; h: number; dpr?: number };
  userAgent: string;
  locale: string;
  timeZone: string;
}

export function pageContext(): PageContext {
  let timeZone = "";
  try {
    timeZone = Intl.DateTimeFormat().resolvedOptions().timeZone || "";
  } catch {
    /* no Intl: the field is left out */
  }
  return {
    url: location.href,
    title: document.title || "",
    viewport: { w: window.innerWidth, h: window.innerHeight, dpr: window.devicePixelRatio || 1 },
    userAgent: navigator.userAgent || "",
    locale: navigator.language || "",
    timeZone,
  };
}

const cut = (s: string, n: number): string => s.replace(/\s+/g, " ").trim().slice(0, n);

/** `https://x/y?q#frag` → `https://x/y?q`. Null for anything that is not an absolute http(s) address. */
function pageUrl(raw: string): string | null {
  try {
    const u = new URL(raw);
    if (u.protocol !== "http:" && u.protocol !== "https:") return null;
    u.hash = "";
    const s = u.toString();
    return s.length <= 2000 ? s : null;
  } catch {
    return null;
  }
}

export function reportBody(input: ReportInput, page: PageContext, deviceId: string): Record<string, unknown> {
  const context: Record<string, unknown> = { platform: "web" };
  const url = pageUrl(page.url);
  if (url) context.url = url;
  const title = cut(page.title, 200);
  if (title) context.title = title;
  const { w, h, dpr } = page.viewport;
  if (w >= 1 && w <= 20000 && h >= 1 && h <= 20000) {
    context.viewport = { w: Math.round(w), h: Math.round(h), ...(dpr && dpr > 0 && dpr <= 10 ? { dpr } : {}) };
  }
  const ua = cut(page.userAgent, 400);
  if (ua) context.userAgent = ua;
  const locale = cut(page.locale, 40);
  if (locale) context.locale = locale;
  const tz = cut(page.timeZone, 40);
  if (tz) context.timeZone = tz;
  context.sdk = { name: EMBED_SDK_NAME, version: EMBED_SDK_VERSION };
  context.deviceId = deviceId;
  context.openedAt = Math.round(input.openedAt);
  context.trigger = input.trigger;
  return {
    v: 1,
    message: input.message.trim().slice(0, 4000),
    category: input.category ?? "bug",
    context,
    ...(input.element ? { element: input.element } : {}),
  };
}

export type FileResult =
  | { status: "filed"; reportId: string; reference: string; taskId: string | null }
  | { status: "skipped" }
  | { status: "failed"; code: string; message: string; retryAfter?: number };

export interface DoorDeps {
  /** The registry base, no trailing slash (`registry/api-base.ts`). */
  base: string;
  appId: string;
  deviceId: string;
  /** The five device headers for one request, from `m/registry.js`; null when there is no device. */
  sign(input: { method: string; url: string; body: string }): Promise<Record<string, string> | null>;
  fetchImpl?: typeof fetch;
  page?: () => PageContext;
  log?: (line: string) => void;
}

/** `<base>/apps/<id>/feedback` — the one URL this file builds. */
export function reportDoorUrl(base: string, appId: string): string {
  return `${base}/apps/${encodeURIComponent(appId)}/feedback`;
}

/** File one report. Never throws: a network that is not there is `failed` with code `network`. */
export async function fileReport(input: ReportInput, deps: DoorDeps): Promise<FileResult> {
  const url = reportDoorUrl(deps.base, deps.appId);
  const body = JSON.stringify(reportBody(input, (deps.page ?? pageContext)(), deps.deviceId));
  const headers = await deps.sign({ method: "POST", url, body });
  if (!headers) return { status: "failed", code: "not_registered", message: "This browser has no device to file a report with." };
  let res: Response;
  try {
    res = await (deps.fetchImpl ?? fetch.bind(globalThis))(url, {
      method: "POST",
      headers: { ...headers, "content-type": "application/json" },
      body,
    });
  } catch (err) {
    return { status: "failed", code: "network", message: `The report could not be sent (${String(err)}).` };
  }
  let answer: Record<string, unknown> = {};
  try {
    const parsed: unknown = await res.json();
    if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) answer = parsed as Record<string, unknown>;
  } catch {
    /* a body that is not JSON reads as an empty one */
  }
  const code = typeof answer.code === "string" ? answer.code : "";
  if ((res.status === 404 && !code) || res.status === 501) {
    (deps.log ?? ((line: string) => console.info(line)))(
      `00 Mini: POST ${new URL(url).pathname} is not deployed on this registry (${res.status}); the report went to the site owner's inbox only.`,
    );
    return { status: "skipped" };
  }
  // 507 is filed without its files, and says so; the contract tells a sender to treat it as sent.
  if ((res.status === 201 || res.status === 200 || res.status === 507) && typeof answer.id === "string" && answer.id) {
    return {
      status: "filed",
      reportId: answer.id,
      reference: typeof answer.reference === "string" && answer.reference ? answer.reference : answer.id,
      taskId: typeof answer.taskId === "string" ? answer.taskId : null,
    };
  }
  const retry = Number(answer.retryAfter ?? res.headers.get("retry-after"));
  return {
    status: "failed",
    code: code || (res.status === 429 ? "rate_limited" : `http_${res.status}`),
    message: typeof answer.error === "string" ? answer.error : `The report was refused (${res.status}).`,
    ...(Number.isFinite(retry) && retry > 0 ? { retryAfter: retry } : {}),
  };
}
