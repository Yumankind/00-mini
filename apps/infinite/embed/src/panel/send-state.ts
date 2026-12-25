/**
 * The chat links never lose a visitor's words: a send that fails stays in the thread marked NOT SENT with
 * Retry beside it; offline is a banner, and what could not go goes by itself when the browser is back; a
 * 429 counts down in the composer with Send off until it ends (`overblast-site/public/js/chat-ui.js`,
 * `sendFailure` / `notSentLine` / `waits`). This is the same rule for the panel's one send: a question to a
 * brain that lives on the network (the workspace's). A local brain is never offline and a site search is
 * never sent anywhere, so neither is ever "not sent".
 *
 * Pure, and in `e.js`: every byte here is budgeted, so it is the decision and the words, nothing else.
 */
import { t } from "../../../src/i18n/i18n.js";
import type { Connection } from "../registry/connection.js";

/** `failed`: the question arrived and the answer did not (2026-12-25), with Retry like the others; only a press resends it. */
export type NotSentKind = "offline" | "network" | "rate" | "failed";

export interface SendFailure {
  kind: NotSentKind;
  /** Seconds before a retry makes sense (a 429's Retry-After, capped); 0 otherwise. */
  wait: number;
  /** `failed` after some words had come: the bubble holding them, which stays (`panel.ts::keepUnsent`). */
  half?: HTMLElement;
}

/** The brain door's last refusal, as the loader heard it (`overblast/wire.ts::WorkspaceRefusal`). */
export interface HeardRefusal {
  code: string;
  retryAfter?: number;
  /** `Date.now()` when it was heard: only a refusal heard during THIS turn is about this turn. */
  at: number;
}

/** A 429's wait: the worker's Retry-After when it is a sane number of seconds, else 30; never over 300. */
export function waitSeconds(retryAfter: unknown): number {
  const s = Math.floor(Number(retryAfter));
  return s > 0 ? Math.min(s, 300) : 30;
}

/**
 * Why a turn did not go, or null when it went — or failed in a way that is not a send's: a spent cap, a
 * refused link or a local model's own error already has its sentence, and the panel answers from the site.
 *
 * `failed` is true when the run errored or threw; `online` is `navigator.onLine`; `refusal` is the brain
 * door's last one (the loader hears a thrown fetch as `network`), used only when heard at or after
 * `startedAt`. A 429 is a failure whatever the run did with it.
 */
export function turnFailure(input: { online: boolean | undefined; failed: boolean; refusal: HeardRefusal | null; startedAt: number }): SendFailure | null {
  const r = input.refusal && input.refusal.at >= input.startedAt ? input.refusal : null;
  if (r?.code === "rate_limited") return { kind: "rate", wait: waitSeconds(r.retryAfter) };
  if (!input.failed) return null;
  if (input.online === false) return { kind: "offline", wait: 0 };
  return r?.code === "network" ? { kind: "network", wait: 0 } : null;
}

/**
 * A filing the visitor said yes to ENDED WELL. A tool that answers with an error is still `tool_completed` for the
 * runtime; the business's refusal is a sentence, and only a real answer is a JSON object.
 */
export function filedWell(event: { type: string; name?: string; output?: string }): boolean {
  return event.type === "tool_completed" && /^(create_todo|edit_task|request_task_edit)$/.test(event.name ?? "") && /^\{/.test(event.output ?? "");
}

/** The words under an unsent line. */
export function notSentLine(kind: NotSentKind): string {
  return kind === "offline" ? t("Not sent: you are offline") : kind === "rate" ? t("Not sent: too many messages at once") : kind === "failed" ? t("That did not go through. Try again.") : t("Not sent");
}

/** The composer's countdown while a 429 lasts. */
export function waitLine(seconds: number): string {
  return t("Too many messages at once. You can send again in {n} s.", { n: String(seconds) });
}

/**
 * A LINE SENT WHILE THE CHAT IS STILL CONNECTING (`registry/connection.ts`) waits for it, and then goes
 * whichever way it settled: `true` finds the workspace brain on the panel, `false` whatever brain it has
 * then, the site search at worst. Null when nothing is in flight — the line goes at once.
 */
export function heldForConnection(c: Connection | null): Promise<boolean> | null {
  return c?.state() === "connecting" ? c.whenReady() : null;
}

/**
 * THE FAILURE, WHEN `m/chat.js` CANNOT DRAW IT. The panel tells the loader it draws the connection (so the
 * loader writes no transcript note); the row and Retry are the chat module's. A module that never loaded
 * would leave a failure silent, so then — and only then — it is said as a line.
 */
export function sayFailureWithoutRow(c: Connection, rowMissing: () => boolean, say: (text: string) => void): void {
  c.subscribe((state) => {
    if (state === "failed" && rowMissing()) say(c.sentence() ?? t("That did not go through. Try again."));
  });
}
