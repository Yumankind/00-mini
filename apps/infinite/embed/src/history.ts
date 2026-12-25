/**
 * WHAT THE CHAT REMEMBERS OF ITSELF (2026-12-25).
 *
 * Every question used to go to the model alone: `Brain.ask` started a new session each time, so "and for a whole
 * year?" reached a model that had never seen the question before it, on every website, since the first embed. The
 * runtime's own sessions are not the answer: they keep every tool result, and two readings of a business's text are
 * already half of what the workspace brain takes in one request.
 *
 * So the memory is THE CONVERSATION AS IT IS ON SCREEN (the panel's transcript): the visitor's lines and the
 * agent's answers, the newest that fit, never a tool result and never a status line. It is the transcript that is
 * parked across a page load, so the next page's brain remembers too, and "Clear memory" empties both at once.
 *
 * LAZY ONLY: imported by `brain-impl.ts`, so it rides in `m/brain.js` and never in `e.js`.
 */
import type { ChatMessage } from "@00/agent-runtime/light";

export interface SaidRow {
  who: "me" | "them" | "status";
  text: string;
}

/** For a brain on the network: about fifteen hundred tokens of conversation. */
export const HISTORY_CHARS = 6000;
/** For a model running in the visitor's browser, whose whole window is a few thousand tokens. */
export const HISTORY_CHARS_LOCAL = 1500;
/** One line's share: a pasted page or a very long answer does not push the rest of the conversation out. */
export const HISTORY_ROW_CHARS = 1500;

/**
 * The conversation before the question now being asked. `rows` ends with that question (the panel draws it before
 * the brain is asked), so the last visitor's line is left out: the runtime adds it as the prompt.
 */
export function historyOf(rows: readonly SaidRow[], cap: number): ChatMessage[] {
  const said = rows.filter((r) => r.who !== "status" && r.text.trim());
  if (said.at(-1)?.who === "me") said.pop();
  const out: ChatMessage[] = [];
  let room = cap;
  for (let i = said.length - 1; i >= 0; i--) {
    const row = said[i]!;
    const text = row.text.trim();
    const kept = text.length > HISTORY_ROW_CHARS ? `${text.slice(0, HISTORY_ROW_CHARS)} […]` : text;
    if (kept.length > room) break;
    room -= kept.length;
    out.unshift({ role: row.who === "me" ? "user" : "assistant", content: kept });
  }
  // A conversation opens with the visitor: an answer whose question no longer fits explains nothing.
  while (out[0]?.role === "assistant" && out.some((m) => m.role === "user")) out.shift();
  return out;
}
