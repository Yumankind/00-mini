/**
 * CONFIRM, THEN POST — the one door out of the visitor's device.
 *
 * WHY THIS IS ITS OWN FILE AND NOT THREE LINES IN THE LOADER: it is the only place in the whole
 * embed where something a person typed leaves their browser, and the rule it enforces has to be
 * readable and testable in one screen. The rule is:
 *
 *     nothing is posted that the visitor has not just said yes to, with their own words in front
 *     of them.
 *
 * The runtime already gates `confirm` tools through `askPermission`, so in the normal path the
 * question is asked before the tool ever runs. This file holds BOTH halves anyway — it remembers
 * the text that was confirmed, and `send` asks again if it is handed something that was not — so
 * that a future caller that reaches `send` directly (a panel button, a form, a different runtime)
 * cannot post silently by taking a path the gate does not cover. A yes is spent when it is used: the
 * same text sent twice is asked twice, because the second one is a second thing the person is saying.
 *
 * ── THE LEAD FORM IS THE SECOND SHAPE OF THE SAME YES (2026-09-11) ────────────────────────────────
 *
 * `sendLead` does not open a dialog, and that is not an exception to the rule above — it is the rule
 * read properly. The form IS the confirmation: the visitor typed their own email into a box headed
 * "Leave a way to reach you" and pressed a button called Send, with the sentence saying how long the
 * owner keeps it right there. A second dialog asking whether they meant it would be furniture, and
 * the thing the rule protects against — a post the person did not just perform — cannot happen here,
 * because there is no path to `sendLead` that is not a press of that button.
 *
 * It is in THIS file rather than in the panel so that the rule stays in one place: every kind, every
 * trigger and every caller goes through one function that talks to the registry, and the thing a
 * reviewer has to check is still this one screen.
 *
 * ── AND THE FEEDBACK BUBBLE IS THE THIRD SHAPE OF IT (2026-09-12) ─────────────────────────────────
 *
 * `sendFeedback` opens no dialog either, and for the same reason read once more: a visitor pressed a
 * pointer, clicked a thing on the page, typed words into a box headed with what that thing is, and
 * pressed a button called Send. Every part of "the person just performed this post, with their own
 * words in front of them" is true; a confirm over it would be asking the same question twice. What it
 * carries that no other kind does is `element` — the record of what they pointed at — and that record
 * is built from the page they are standing on rather than from anything they typed, which is why it is
 * clipped at the client (`registry/client.ts`) rather than confirmed here.
 *
 * ── AND THE REPORT CARD IS THE FOURTH (2026-10-15) ────────────────────────────────────────────────
 *
 * `report_problem` (`report/tool.ts`) is a `confirm` tool whose question is its own card in the
 * transcript: the summary in a box the visitor can edit, Send and Cancel. `askPermission` below still
 * answers only `send_to_owner`; `brain-impl.ts` answers the runtime's question for `report_problem`
 * with yes, because the card is where it is asked, and a dialog over it would ask twice.
 *
 * ── AND THE WORKSPACE'S BOOKINGS ARE ASKED IN THE BRAIN (2026-10-15) ──────────────────────────────
 *
 * `create_todo` and `edit_task` (a linked workspace's task tools, `overblast/tools.ts`) are `confirm`
 * too, and `askPermission` below says no to them, as it does to every name it was not written for. Until
 * this date that no was the only answer they ever got. Their question is now asked by `brain-impl.ts`,
 * on the same panel confirm this file uses, with what is about to be filed under it
 * (`overblast/confirm.ts`), because `e.js`, where this file lives, has no bytes for the words.
 *
 * ── AND THE CHAT TRAVELS WITH ALL OF THEM ─────────────────────────────────────────────────────────
 *
 * `context()` is read at the moment of posting, never held: an owner opening their inbox should see
 * the conversation that produced the message and the page it was sent from, not a bare line they
 * have to guess the meaning of. The transcript is rendered and CLIPPED by the caller
 * (`registry/leads.ts`), because the clip is a thing the visitor is told about.
 */

import type { InboxInput, InboxResult } from "./client.js";
import type { LeadContact } from "./leads.js";
import type { ElementDescriptor } from "../feedback/element.js";
import { t } from "../../../src/i18n/i18n.js";

export interface OutboxDeps {
  post: (input: InboxInput) => Promise<InboxResult>;
  /** The panel's own dialog: the question, and the text about to be sent. Never `window.confirm`. */
  confirm: (question: string, detail: string) => Promise<boolean>;
  /**
   * How the post a visitor said yes to ENDED (2026-12-25): the panel's card says "Sending…" from the press and
   * "Sent" only from here. It used to say "Sent" on the press, over a post that then failed.
   */
  onAnswered?: (ok: boolean) => void;
  /** Called after a message is accepted — the loader starts the reply poll here. */
  onSent?: (mid: string) => void;
  /**
   * The conversation so far and the page it is happening on, read at post time. Absent ⇒ neither
   * travels, which is what a caller with no panel (a test, a future headless path) gets.
   */
  context?: () => { transcript?: string; page?: string };
  /**
   * Run BEFORE `context` is read, and awaited.
   *
   * The transcript is clipped to `caps.maxTranscriptLength`, and those caps arrive with the DEVICE
   * registration, which `postInbox` performs lazily on first need. So on a browser's very first
   * message the body was built against the fallback caps and only then learned the real ones — a
   * first post that could be refused as `transcript_too_long` for a cap nobody had been told yet.
   * This registers the device first when there is none. It is not an extra call: it is the same one,
   * one step earlier, so the numbers are known when the body is built.
   */
  prepare?: () => Promise<void>;
}

export interface OwnerOutbox {
  /** For `RuntimeExtensions.askPermission`: answers only for `send_to_owner`, and no for everything else. */
  askPermission: (req: { name: string; args: Record<string, unknown> }) => Promise<{ allowed: boolean }>;
  /** For `ToolDeps.sendToOwner`. */
  send: (kind: string, text: string, contact?: LeadContact) => Promise<{ ok: boolean; message: string }>;
  /**
   * The lead form's Send, and nothing else in the product calls it. No dialog — see the header: the
   * form is the yes. Posts kind `lead`, with the contact, the transcript and the page.
   */
  sendLead: (input: { text: string; contact?: LeadContact }) => Promise<{ ok: boolean; message: string }>;
  sendFeedback: (input: { text: string; element?: ElementDescriptor | null; reportId?: string }) => Promise<{ ok: boolean; message: string }>;
}

/**
 * WHY IT DID NOT GO, IN A VISITOR'S WORDS (2026-12-25). The registry's own sentences ("The registry answered 500.",
 * "could not be reached (TypeError: Failed to fetch)") are for the owner's setup and for a log; under a visitor's own
 * form they were the raw English of a machine. Too many at once is the one a visitor can act on.
 */
export const notSentSentence = (code: string): string =>
  /limited|_cap$/.test(code) ? t("Not sent: too many messages at once") : t("That did not go through. Try again.");

/** The plan's three kinds, and the safe reading of anything else. */
const asKind = (kind: string): InboxInput["kind"] => (kind === "lead" || kind === "task" ? kind : "message");

export function createOwnerOutbox(deps: OutboxDeps): OwnerOutbox {
  /** Texts the visitor has said yes to and that have not been spent yet. */
  const confirmed = new Set<string>();

  const ask = async (text: string): Promise<boolean> => {
    // The message itself is the detail, all of it (the card scrolls): a confirmation that does not show
    // what is being sent is not a confirmation.
    const yes = await deps.confirm(t("Send this to the site owner?"), text);
    if (yes) confirmed.add(text);
    return yes;
  };

  /** The chat and the page, as the wire takes them. Empty strings are left out, never sent blank. */
  const travelling = (): Pick<InboxInput, "transcript" | "page"> => {
    const extra = deps.context?.() ?? {};
    return {
      ...(extra.transcript ? { transcript: extra.transcript } : {}),
      ...(extra.page ? { page: extra.page } : {}),
    };
  };

  const deliver = async (input: InboxInput): Promise<{ ok: boolean; message: string }> => {
    await deps.prepare?.();
    const sent = await deps.post({ ...input, ...travelling() });
    if (!sent.ok) return { ok: false, message: notSentSentence(sent.code) };
    deps.onSent?.(sent.mid);
    return { ok: true, message: "Sent. The owner sees it in their agent; a reply appears here." };
  };

  return {
    async askPermission(req) {
      if (req.name !== "send_to_owner") return { allowed: false };
      const text = typeof req.args.text === "string" ? req.args.text.trim() : "";
      if (!text) return { allowed: false };
      return { allowed: await ask(text) };
    },

    async send(kind, text, contact) {
      const message = text.trim();
      if (!message) return { ok: false, message: t("Nothing was sent.") };
      if (!confirmed.has(message) && !(await ask(message))) {
        return { ok: false, message: t("Nothing was sent.") };
      }
      confirmed.delete(message);
      const sent = await deliver({ kind: asKind(kind), text: message, ...(contact ? { contact } : {}) });
      deps.onAnswered?.(sent.ok);
      return sent;
    },

    async sendLead(input) {
      const text = input.text.trim();
      if (!text) return { ok: false, message: t("Nothing was sent.") };
      return deliver({ kind: "lead", text, ...(input.contact ? { contact: input.contact } : {}) });
    },

    async sendFeedback(input) {
      const text = input.text.trim();
      if (!text) return { ok: false, message: t("Nothing was sent.") };
      // A report's id rides along when the pointer also filed one (`report/own.ts`).
      return deliver({
        kind: "message",
        text,
        ...(input.element ? { element: input.element } : {}),
        ...(input.reportId ? { reportId: input.reportId } : {}),
      });
    },
  };
}
