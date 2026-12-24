/**
 * THE POINTER'S INBOX MESSAGE, WITH A REPORT IN FRONT OF IT.
 *
 * How the embed's own pointer files a report without a byte in `e.js`: the panel's bubble calls
 * `outbox.sendFeedback` through the loader at the moment it sends (`loader.ts`, `feedback.submit` reads
 * the slot then, not at load), so the report module, once mounted, puts its own function in that slot
 * and calls the original from it. The ORIGINAL is returned, and it is what the agent's own report posts
 * through (`report/own.ts`), so a report the agent offered is never filed twice.
 *
 * `fileHere()` is read at send time: the library may have announced itself since, and then the
 * pointer's message goes to the inbox alone, exactly as it did before reports existed.
 */

import type { FileResult } from "./door.js";
import type { SendFeedback } from "./own.js";

export function decorateFeedback(
  outbox: { sendFeedback: SendFeedback },
  fileHere: () => boolean,
  /** `report/own.ts::fileOwnReport`, bound to its door and the ORIGINAL inbox send, loaded on use. */
  file: (input: { text: string; element: Parameters<SendFeedback>[0]["element"] }) => Promise<{ report: FileResult; inbox: { ok: boolean; message: string } }>,
  onFiled: (reportId: string) => void,
): SendFeedback {
  const original = outbox.sendFeedback.bind(outbox);
  outbox.sendFeedback = async (input) => {
    if (!fileHere() || !input.text.trim()) return original(input);
    const done = await file({ text: input.text, element: input.element ?? null });
    if (done.report.status === "filed") onFiled(done.report.reportId);
    return done.inbox;
  };
  return original;
}
