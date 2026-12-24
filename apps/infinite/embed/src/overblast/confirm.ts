/**
 * THE VISITOR'S YES FOR A WORKSPACE TOOL THAT FILES SOMETHING (§OB3b; `overblast/tools.ts` says why
 * `create_todo` and `edit_task` are `confirm`).
 *
 * ── WHY THIS FILE EXISTS (2026-10-15) ───────────────────────────────────────────────────────────
 *
 * From the day the task tools landed (2026-09-17) until this file, both were DENIED on every call: the
 * runtime asked `askPermission` for them, the loader handed every question to `registry/send.ts`, and that
 * answers for `send_to_owner` alone and no for everything else, which is right for that file and wrong for
 * a tool it was never told about. A visitor asking to book was told the booking could not be made, and no
 * card was ever drawn.
 *
 * The question is asked HERE, in the lazy modules, because `e.js` has no bytes for it: `brain-impl.ts`
 * sends the runtime's question for these names to `askWorkspaceCall`, which draws the panel's own confirm
 * in the transcript (the question, what is about to be filed, Send and Not now) and answers with the press.
 * `registry/send.ts` is untouched: it still says no to every name that is not `send_to_owner`.
 *
 * ── WHAT IS NEVER DONE ──────────────────────────────────────────────────────────────────────────
 *
 *   · Nothing is filed without the press. No panel to ask with is a no, a call with nothing to show the
 *     visitor is a no without asking (a confirmation that does not show what is being filed is not a
 *     confirmation, `registry/send.ts`'s rule), and the answer is never remembered: the runtime asks again
 *     for the next call, because a second booking is a second thing the visitor is saying.
 *   · Nothing here posts. The tool's own `run` (`overblast/tools.ts`) is the only caller of the door, and the
 *     runtime calls it only after this answered yes.
 *
 * Every word on the card is the visitor's or the model's, put in `textContent` by the panel and never markup.
 */

import { t, tn } from "../../../src/i18n/i18n.js";

/**
 * The workspace tools that file something, and are therefore asked about first. Held as a list rather than
 * read off the worker's `files` flag because it is a decision about THIS surface: the worker's flag says which
 * calls spend the daily request budget, which is a different question from which ones a visitor should be
 * shown before they happen. `request_task_edit` is the contract's name for a door the worker may publish
 * next (`tools/allowlist.ts`); it edits or cancels, so it is asked about the day it arrives rather than
 * arriving `safe`.
 */
export const CONFIRM_WORKSPACE_TOOLS = ["create_todo", "edit_task", "request_task_edit"] as const;

/** True for a workspace tool whose call the visitor confirms before it runs. */
export function isWorkspaceConfirmTool(name: string): boolean {
  return (CONFIRM_WORKSPACE_TOOLS as readonly string[]).includes(name);
}

/** How much of the request the card shows: as `send_to_owner`'s, a glance the bubble can hold. */
export const DETAIL_MAX = 300;

type Rec = Record<string, unknown>;
const rec = (v: unknown): Rec | null => (v && typeof v === "object" && !Array.isArray(v) ? (v as Rec) : null);
const str = (v: unknown): string => (typeof v === "string" ? v.replace(/\s+/g, " ").trim() : "");

const ISO = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}/;

/** One answer as the visitor would recognise it: a time in their locale, a number, or the words. */
function shown(v: unknown, locale?: string): string {
  if (typeof v === "number" && Number.isFinite(v)) return String(v);
  const s = str(v);
  if (!ISO.test(s)) return s;
  const at = new Date(s);
  if (Number.isNaN(at.getTime())) return s;
  try {
    return new Intl.DateTimeFormat(locale, { weekday: "short", month: "short", day: "numeric", hour: "2-digit", minute: "2-digit" }).format(at);
  } catch {
    return s;
  }
}

/**
 * The form's answers, as words. Keys are the form's field ids, which mean nothing to a visitor, so only the
 * answers are shown; a list of answers is each of them, and a nested answer (a time range, a picked option)
 * one level down. Yes/no answers carry no words of their own and are left to the conversation.
 */
function answers(data: unknown, locale?: string): string[] {
  const out: string[] = [];
  const take = (v: unknown, depth: number): void => {
    if (Array.isArray(v)) for (const item of v) take(item, depth);
    else if (rec(v) && depth < 2) for (const inner of Object.values(rec(v)!)) take(inner, depth + 1);
    else {
      const s = shown(v, locale);
      if (s) out.push(s);
    }
  };
  const d = rec(data);
  if (d) for (const v of Object.values(d)) take(v, 0);
  return out;
}

/**
 * WHAT THE CARD SAYS for one call, or null when there is nothing to show the visitor (and so nothing they
 * could be asked about). Exported for its test.
 */
export function confirmCopy(name: string, args: Rec, locale?: string): { question: string; detail: string } | null {
  if (!isWorkspaceConfirmTool(name)) return null;
  const parts = [str(args.title), str(args.description), ...answers(args.template_data, locale)];
  let question: string;
  if (name === "create_todo") {
    const lines = Array.isArray(args.pricing_items) ? args.pricing_items.length : 0;
    if (lines) parts.push(tn(lines, "{n} item", "{n} items"));
    // The address the request comes back to is the visitor's own, and it leaves with the request.
    parts.push(str(args.email));
    question = lines ? t("Send this order to the team?") : t("Send this request to the team?");
  } else {
    question = t("Send this change to the team?");
  }
  const detail = parts.filter(Boolean).join(" · ");
  if (!detail) return null;
  return { question, detail: detail.length > DETAIL_MAX ? `${detail.slice(0, DETAIL_MAX - 1)}…` : detail };
}

/** The panel's confirm, as the loader lends it: resolves true only on the visitor's press. */
export type VisitorConfirm = (question: string, detail: string) => Promise<boolean>;

/**
 * The runtime's question for one of `CONFIRM_WORKSPACE_TOOLS`, answered by the visitor. No confirm to ask
 * with, or nothing to show, is a no; a throw from the panel is a no too, because an unanswered question is
 * never a yes.
 */
export async function askWorkspaceCall(
  req: { name: string; args: Rec },
  confirm: VisitorConfirm | undefined,
  locale?: string,
): Promise<{ allowed: boolean }> {
  const copy = confirm ? confirmCopy(req.name, req.args ?? {}, locale) : null;
  if (!confirm || !copy) return { allowed: false };
  try {
    return { allowed: (await confirm(copy.question, copy.detail)) === true };
  } catch {
    return { allowed: false };
  }
}
