/**
 * `report_problem` — THE AGENT OFFERS A PROBLEM REPORT, AND THE VISITOR DECIDES.
 *
 * A browser-side tool beside `page_highlight` and the others, registered ONLY while a report can be
 * made on this page (`report/caps.ts`): with nothing available the tool is not in the list and the
 * prompt says nothing, so the model has nothing to offer.
 *
 * ── THE CARD IS THE YES ─────────────────────────────────────────────────────────────────────────
 *
 * It is a `confirm` tool, like `create_todo` and `send_to_owner`, because a report leaves the device.
 * What asks is the CARD this tool draws in the transcript: "Report this problem", the agent's one-line
 * summary prefilled and editable, "Point at it" where the page can be pointed at, Send and Cancel. The
 * model can propose; it can never file. Nothing is sent until the visitor presses Send, and a second
 * dialog over that card would be asking the same question twice, which is `registry/send.ts`'s ruling
 * about the lead form and the feedback bubble read a fourth time. So `brain-impl.ts` answers the
 * runtime's permission question for this one name with yes, and the question is asked here.
 *
 * ── WHO FILES IT ────────────────────────────────────────────────────────────────────────────────
 *
 * With `@overblast/feedback` on the page, Send hands the visitor's words to the library's sheet
 * (`InfiniteAgent.feedback.open`, through `library()`), where they can add the screenshot and send it;
 * the library signs with this embed's device. Without it, the embed files it itself (`report/own.ts`).
 *
 * The model reads `{ "filed": true, "reference": "R-1042" }` or `{ "filed": false, "reason": "cancelled" }`,
 * so it can say "Sent, the team has it as R-1042" or let it go. The chat module draws the filed card
 * from the same answer (`chat/cards-model.ts`).
 */

import type { Tool } from "@00/agent-runtime";
import { allowedCategories, categoryFor, type FeedbackCapabilities, type ReportCategory } from "./caps.js";
import { toOpenResult, type FeedbackOpenOptions, type FeedbackOpenResult, type FeedbackOpener } from "./api.js";
import type { ElementDescriptor } from "../feedback/element.js";

/** The three categories the tool offers; the contract's fourth, `idea`, is not a problem. */
export type ToolCategory = "bug" | "question" | "other";

/** What the visitor did with the card. */
export type CardAnswer =
  | {
      send: true;
      message: string;
      element: ElementDescriptor | null;
      pick: boolean;
      category?: ReportCategory;
      /**
       * How it ended (2026-12-25). The card said "Sending…" for ever, whatever happened. Filed: it goes, and whoever
       * filed says so. Failed: it is the form again, words and all, with Retry, and the next answer is the promise.
       */
      done?(result: FeedbackOpenResult): Promise<CardAnswer> | null;
    }
  | { send: false };

export interface CardRequest {
  summary: string;
  /** Draw "Point at it". */
  picker: boolean;
  /** The library will take it from here: "Point at it" hands over at once with `pick: true`. */
  handOff: boolean;
  /** The agent asked to start with pointing: "Point at it" takes the focus. */
  pickFirst: boolean;
  /**
   * The kinds the key takes (`report/caps.ts::allowedCategories`): more than one is a choice on the card, one is
   * none, and the card is then titled "Report a problem". Absent draws no choice (an older caller).
   */
  categories?: ReportCategory[];
  /** The kind chosen to start with, when there is a choice. */
  category?: ReportCategory;
  /** The visitor pressed Stop: a card nobody has answered is a no. */
  signal?: AbortSignal;
  /** Put back after a page change: no window is opened for it and no cursor taken. */
  quiet?: boolean;
}

/** The card, the filing, and the card again until it is filed or let go. The one road for the agent and the button. */
export async function fileFromCard(
  card: (request: CardRequest) => Promise<CardAnswer>,
  request: CardRequest,
  file: (answer: CardAnswer & { send: true }) => Promise<FeedbackOpenResult>,
): Promise<FeedbackOpenResult> {
  let answer = await card(request);
  for (;;) {
    if (!answer.send) return { filed: false, reason: "cancelled" };
    const result = await file(answer).catch((): FeedbackOpenResult => ({ filed: false, reason: "not_sent" }));
    const again = answer.done?.(result);
    if (!again) return result;
    answer = await again;
  }
}

export interface ReportToolDeps {
  capabilities(): FeedbackCapabilities;
  library(): FeedbackOpener | null;
  /** Draw the card and wait for the visitor. Never resolves `send: true` without the Send press. */
  card(request: CardRequest): Promise<CardAnswer>;
  /** The embed's own filing (`report/own.ts`). */
  fileOwn(input: { message: string; category: ReportCategory; element: ElementDescriptor | null; openedAt: number }): Promise<FeedbackOpenResult>;
  /** A filed report, so the transcript turn can carry it (`report/meet.ts`). */
  onFiled(result: FeedbackOpenResult): void;
  now?: () => number;
}

/** How long the summary may be: the contract's message cap. */
export const SUMMARY_MAX = 4000;

/** What the model reads back: two shapes, and nothing about the device or the page. */
export function toolAnswer(result: FeedbackOpenResult): string {
  return JSON.stringify(
    result.filed
      ? { filed: true, ...(result.reference ? { reference: result.reference } : {}) }
      : { filed: false, reason: result.reason ?? "not_filed" },
  );
}

export function reportProblemTool(deps: ReportToolDeps): Tool {
  return {
    schema: {
      // A literal, not `REPORT_TOOL`: `scripts/check-embed-bundle.mjs` finds schemas by `name: "…"` and checks them.
      name: "report_problem",
      description:
        "Offer the visitor a problem report to this site's team. It shows them a card in the chat with your one-line summary, which they can edit, point at the broken part of the page, and Send or Cancel; nothing is sent unless they press Send. Use it when they describe something broken on this site and want it fixed. " +
        'Answers {"filed": true, "reference": "…"} (tell them the reference) or {"filed": false, "reason": "…"} (cancelled is their choice: let it go).',
      parameters: {
        type: "object",
        properties: {
          summary: { type: "string", description: "One line, in the visitor's language, saying what is wrong." },
          category: { type: "string", enum: ["bug", "question", "other"] },
          pick: { type: "boolean", description: "True when pointing at the broken element would help: the card leads with Point at it." },
        },
        required: ["summary"],
      },
    },
    tier: "confirm",
    async run(args, ctx) {
      const caps = deps.capabilities();
      if (!caps.available) return { output: toolAnswer({ filed: false, reason: "unavailable" }) };
      const summary = (typeof args.summary === "string" ? args.summary : "").trim().slice(0, SUMMARY_MAX);
      if (!summary) return { output: "report_problem needs a one-line summary.", isError: true };
      // A kind the key does not take is ignored (2026-10-15): the card starts on `bug`, or on the one kind there is.
      const categories = allowedCategories(caps);
      const openedAt = (deps.now ?? Date.now)();
      const lib = caps.source === "library" ? deps.library() : null;
      const result = await fileFromCard(deps.card, {
        summary,
        picker: caps.picker,
        handOff: !!lib,
        pickFirst: args.pick === true && caps.picker,
        categories,
        category: categoryFor(args.category, categories),
        signal: ctx.signal,
      }, async (answer) => {
        const category = categoryFor(answer.category ?? args.category, categories);
        if (!lib) return deps.fileOwn({ message: answer.message, category, element: answer.element, openedAt });
        const opts: FeedbackOpenOptions = { message: answer.message, category, pick: answer.pick, trigger: "agent" };
        try {
          return toOpenResult(await lib(opts));
        } catch {
          return { filed: false, reason: "library_failed" };
        }
      });
      if (result.filed) deps.onFiled(result);
      return { output: toolAnswer(result) };
    },
  };
}
