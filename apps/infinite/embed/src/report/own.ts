/**
 * THE EMBED'S OWN POINTER FILES A REPORT.
 *
 * Two pickers on one page that file to two places is the thing to avoid. So when the owner turned the
 * pointer on (`capabilities.feedback`) and the separate library is NOT on the page, what the visitor
 * points at and says goes through the report door (`report/door.ts`) AND, as before, to the owner's
 * inbox through the one door out of the device (`registry/send.ts::sendFeedback`), now carrying the
 * report's id so the inbox can draw it as a link to the task rather than a loose pick. When the library
 * IS on the page, the pointer's message goes to the inbox exactly as it did, and reports are the
 * library's (`report/tool.ts` hands it the visitor's words).
 *
 * `report/decorate.ts` is how the pointer reaches this without a byte in `e.js`. This file and the door
 * are a chunk of their own, fetched on the first report rather than with `m/report.js` on every page.
 */

import type { ElementDescriptor } from "../feedback/element.js";
import type { FeedbackOpenResult } from "./api.js";
import { toDomAnchor } from "./anchor.js";
import { fileReport, type DoorDeps, type FileResult, type ReportCategory, type ReportTrigger } from "./door.js";

/** `registry/send.ts::OwnerOutbox.sendFeedback`, with the report's id riding along. */
export type SendFeedback = (input: { text: string; element?: ElementDescriptor | null; reportId?: string }) => Promise<{ ok: boolean; message: string }>;

export interface OwnFilingDeps {
  /** The door's fixed parts, once this browser has a device; null when it has none and cannot get one. */
  door(): Promise<Omit<DoorDeps, "page" | "log"> | null>;
  /** The inbox message, as it always went (the ORIGINAL `sendFeedback`). */
  inbox: SendFeedback;
  /** For a test: the page facts and the log line. */
  page?: DoorDeps["page"];
  log?: DoorDeps["log"];
}

export interface OwnInput {
  message: string;
  category?: ReportCategory;
  element: ElementDescriptor | null;
  openedAt: number;
  trigger: ReportTrigger;
}

/** One report through the door, then the inbox message carrying its id. Never throws. */
export async function fileOwnReport(input: OwnInput, deps: OwnFilingDeps): Promise<{ report: FileResult; inbox: { ok: boolean; message: string } }> {
  const door = await deps.door();
  const report: FileResult = door
    ? await fileReport(
        { message: input.message, ...(input.category ? { category: input.category } : {}), element: toDomAnchor(input.element), openedAt: input.openedAt, trigger: input.trigger },
        { ...door, ...(deps.page ? { page: deps.page } : {}), ...(deps.log ? { log: deps.log } : {}) },
      )
    : { status: "failed", code: "not_registered", message: "This browser has no device to file a report with." };
  const reportId = report.status === "filed" ? report.reportId : undefined;
  const inbox = await deps.inbox({ text: input.message, element: input.element, ...(reportId ? { reportId } : {}) });
  return { report, inbox };
}

/**
 * What the agent's tool and `open()` read: filed when the door filed it, or when the inbox message went
 * (the owner has it, though the worker had no report door yet); otherwise the door's own code.
 */
export function ownOpenResult(r: { report: FileResult; inbox: { ok: boolean } }): FeedbackOpenResult {
  if (r.report.status === "filed") return { filed: true, reportId: r.report.reportId, reference: r.report.reference };
  if (r.inbox.ok) return { filed: true };
  return { filed: false, reason: r.report.status === "failed" ? r.report.code : "not_sent" };
}
