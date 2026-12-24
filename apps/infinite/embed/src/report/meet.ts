/**
 * THE ONE PLACE `m/report.js`, `m/brain.js` AND `m/overblast.js` MEET.
 *
 * `prompts/engage.ts` set the pattern and argues it: every module that imports this file gets the same
 * shared chunk from the modules build, so the browser holds ONE instance of it whichever module arrived
 * first, and `e.js`, which has no bytes to spare, carries no hand-off between three lazy modules.
 *
 *   · The BRAIN reads `reportTools()` and `reportLine()` before every run (`brain-impl.ts`): the
 *     `report_problem` tool and the one line of prompt exist only while a report can be made here.
 *   · The TRANSCRIPT joiner reads `takeFiledReport()` when it sends a turn (`overblast/transcript.ts`),
 *     so the turn that opened a report carries `feedback: { reportId }` and the team reading the
 *     thread sees where the report came from.
 *   · The REPORT module registers itself here once it is mounted (`report/mount.ts`).
 *
 * Nothing here makes a call or touches a document. Type-only imports, so the chunk is a few lines.
 */

import type { Tool } from "@00/agent-runtime";

/** The tool's name, in one place: the allow-list, the brain and the label table read it from here. */
export const REPORT_TOOL = "report_problem";

export interface PageReporter {
  /** `report_problem` while a report can be made on this page, else null. Read per run. */
  tool(): Tool | null;
  /** The capability line for the prompt, or "" (`report/caps.ts::reportPromptLine`). */
  line(): string;
  /** The report filed since the last turn was sent, once; null when there is none. */
  takeFiled(): { reportId: string } | null;
}

let current: PageReporter | null = null;

/** The report module registers here once mounted; `null` withdraws it (tests, and a forgotten device). */
export function setPageReporter(next: PageReporter | null): void {
  current = next;
}

/** Read by the brain before each run: the extra page tools, as a list (empty is the normal answer). */
export function reportTools(): Tool[] {
  const tool = current?.tool() ?? null;
  return tool ? [tool] : [];
}

/** Read by the brain before each run, appended to the system context when not empty. */
export function reportLine(): string {
  return current ? current.line() : "";
}

/** Read by the transcript joiner when a turn is sent. Spent when read. */
export function takeFiledReport(): { reportId: string } | null {
  return current ? current.takeFiled() : null;
}
