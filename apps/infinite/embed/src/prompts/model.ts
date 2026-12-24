/**
 * WHAT IS DIFFERENT ON A CUSTOMER'S WEBSITE, and the reason this is not a copy of the hosted file:
 *
 *   · THE PAGE IS KNOWN. The hosted chat had to guess the page from `?page=` or a referrer; the embed runs
 *     ON the page, so `page` is `location.pathname` and a page rule for `/pricing` simply works.
 *   · `?obp=` IS READ OFF THE CUSTOMER'S OWN ADDRESS (`https://shop.example/pricing?obp=…`), because that is
 *     the link the business hands out. The embed never rewrites the host page's URL to remove it.
 *   · THE DOORS ARE THE APP'S (`/infinite/apps/:id/overblast/page-prompt[/feedback]`), because the embed
 *     does not know the workspace id (§OB1) and its visitor is a device key, not the chat page's ECDSA pair.
 *
 * Everything here is a function of its arguments, so `test/embed/page-prompts.test.ts` drives it with no
 * document, no clock and no network.
 */

import { t } from "../../../src/i18n/i18n.js";
import type { ShownPromptRef } from "./engage.js";

/** `<8 id characters>.<22 tag characters>`: the worker's `TOKEN_RE`, verbatim (no i, l, o, 0 or 1 in the id). */
export const TOKEN_RE = /^[a-hj-km-np-z2-9]{8}\.[A-Za-z0-9_-]{22}$/;
/** Words in the field, or a key this recently, and the bubble waits. The hosted chat's number. */
export const TYPING_QUIET_MS = 2500;
/** How often a waiting bubble asks again (hidden tab, somebody typing). */
export const RETRY_MS = 1000;
/** The worker's `FEEDBACK_SCALE`: fixed, so one prompt's average compares with another's. */
export const SCALE = 5;
/** The worker's `PAGE_PROMPT_LIMITS.commentMax`. Clipped here: the worker refuses a longer one. */
export const COMMENT_MAX = 500;
/** The worker's `messageMax` and `questionMax`, with room: a longer answer is not one of ours. */
const MESSAGE_MAX = 280;
const QUESTION_MAX = 140;
/** The worker's `pageMax`. */
const PAGE_MAX = 300;
/** The worker's `delayDefault` and `delayMax`. */
const DELAY_DEFAULT = 4;
const DELAY_MAX = 60;

/** What the worker tells the page to show: its `ResolvedPagePrompt`. Nothing internal rides on it. */
export interface PagePrompt {
  id: string;
  source: "link" | "rule";
  message: string;
  delaySeconds: number;
  feedback: { question: string; scale: number } | null;
}

/** The `obp` token off this page's query when it has the shape of one; "" otherwise (nothing malformed is sent). */
export function promptToken(search: string): string {
  let raw = "";
  try {
    raw = new URLSearchParams(search).get("obp") ?? "";
  } catch {
    return "";
  }
  const token = raw.trim();
  return TOKEN_RE.test(token) ? token : "";
}

/** The page as a PATH, never its query or fragment (where visitor details live), at most 300 characters. */
export function pagePath(pathname: string): string {
  const path = String(pathname || "").split(/[?#]/)[0] ?? "";
  return path.startsWith("/") ? path.slice(0, PAGE_MAX) : "/";
}

/** The door's query: the token when there is one, and the page. */
export function resolveQuery(token: string, page: string): string {
  const q: string[] = [];
  if (token) q.push(`obp=${encodeURIComponent(token)}`);
  if (page) q.push(`page=${encodeURIComponent(page)}`);
  return q.length ? `?${q.join("&")}` : "";
}

const text = (raw: unknown, max: number): string | null => (typeof raw === "string" && raw.length <= max ? raw : null);

/**
 * The worker's answer, re-typed. `null` for anything that is not a prompt with something to say: the
 * visitor is only ever shown words that came back in the shape the worker sends.
 */
export function readPrompt(body: unknown): PagePrompt | null {
  const p = body && typeof body === "object" ? (body as { prompt?: unknown }).prompt : null;
  if (!p || typeof p !== "object" || Array.isArray(p)) return null;
  const r = p as Record<string, unknown>;
  if (typeof r.id !== "string" || !/^[A-Za-z0-9_-]{1,16}$/.test(r.id)) return null;
  if (r.source !== "link" && r.source !== "rule") return null;
  const message = r.message === undefined || r.message === null ? "" : text(r.message, MESSAGE_MAX);
  if (message === null) return null;
  let feedback: PagePrompt["feedback"] = null;
  const f = r.feedback;
  if (f && typeof f === "object" && !Array.isArray(f)) {
    const question = text((f as Record<string, unknown>).question, QUESTION_MAX);
    if (question?.trim()) feedback = { question, scale: SCALE };
  }
  if (!message.trim() && !feedback) return null;
  const d = Number(r.delaySeconds);
  const delaySeconds = Number.isFinite(d) && d >= 0 ? Math.min(DELAY_MAX, Math.floor(d)) : DELAY_DEFAULT;
  return { id: r.id, source: r.source, message, delaySeconds, feedback };
}

/** Where "this visitor has had it" is remembered: per app and per prompt, in `localStorage`. */
export function seenKey(appId: string, promptId: string): string {
  return `infinite-agent:prompt:${appId}:${promptId}`;
}

/** When it is due: the delay after `startedAt`. */
export function dueAt(startedAt: number, delaySeconds: number): number {
  return startedAt + Math.min(DELAY_MAX, Math.max(0, Math.floor(delaySeconds))) * 1000;
}

export interface DecideInput {
  now: number;
  dueAt: number;
  /** This visitor has had it (remembered), or it is already on screen. */
  seen: boolean;
  /** The visitor has written something on this visit. */
  spoke: boolean;
  /** The tab is showing and the widget is on the page (not hidden by `appearance.hideOn`). */
  visible: boolean;
  /** Words in the composer. */
  draft: boolean;
  lastKeyAt: number;
}

/** SHOW, WAIT OR SKIP — the hosted chat's `decide`, rule for rule. */
export function decide(s: DecideInput): { action: "show" | "wait" | "skip"; ms: number } {
  if (s.seen || s.spoke) return { action: "skip", ms: 0 };
  if (s.now < s.dueAt) return { action: "wait", ms: s.dueAt - s.now };
  if (!s.visible) return { action: "wait", ms: RETRY_MS };
  if (s.draft || (s.lastKeyAt && s.now - s.lastKeyAt < TYPING_QUIET_MS)) return { action: "wait", ms: RETRY_MS };
  return { action: "show", ms: 0 };
}

/** The reference the page sends back: a link carries its token, so the worker can verify it again. */
export function shownRef(prompt: Pick<PagePrompt, "id" | "source">, token: string, page: string): ShownPromptRef {
  return {
    id: prompt.id,
    source: prompt.source,
    ...(prompt.source === "link" && token ? { token } : {}),
    ...(page ? { page } : {}),
  };
}

/** The words the bubble says: the message, or the question alone for a question-only prompt. */
export function bubbleText(prompt: Pick<PagePrompt, "message" | "feedback">): string {
  return prompt.message.trim() ? prompt.message : prompt.feedback?.question ?? "";
}

/**
 * THE ANSWER'S BODY. The door's device signature covers the whole body and its own timestamp and nonce
 * (`registry/device.ts`), so unlike the hosted chat there is no inner `{promptId, score, comment,
 * timestamp}` signature: the score is bound to this visitor by the request itself.
 */
export function feedbackBody(ref: ShownPromptRef, score: number, comment: string): { prompt: ShownPromptRef; score: number; comment?: string } {
  const c = comment.trim().slice(0, COMMENT_MAX);
  return { prompt: ref, score, ...(c ? { comment: c } : {}) };
}

/**
 * The sentence for a refused answer; `null` for "already answered", which is thanked rather than
 * shown as an error. The hosted chat's four cases, in the visitor's language.
 */
export function refusalLine(status: number): string | null {
  if (status === 409) return null;
  if (status === 429) return t("Too many answers just now. Try again in a minute.");
  if (status === 404) return t("This question is no longer asked.");
  return t("That did not go through. Try again.");
}

/** What the model is told once the bubble has been shown: the business's own words, quoted. */
export function modelLine(prompt: Pick<PagePrompt, "message" | "feedback">): string {
  const said = bubbleText(prompt).replace(/\s+/g, " ").trim();
  return said
    ? `Before the visitor wrote, this chat showed them the business's own opening line for this page: "${said}". Carry on from it.`
    : "";
}
