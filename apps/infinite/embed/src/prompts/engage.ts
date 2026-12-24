/**
 * THE ONE PLACE `m/prompts.js` AND `m/overblast.js` MEET (page prompts, 2026-09-27).
 *
 * A page prompt is the line the chat says by itself (`prompts/controller.ts`). Two things about it
 * belong to the workspace module rather than to the prompt module:
 *
 *   · THE VISITOR'S FIRST LINE AFTER IT carries the prompt's reference on its transcript turn
 *     (`overblast/transcript.ts`), so the worker writes the bubble into the conversation just before
 *     their words, once, and the team reads what was being answered. That is the worker's
 *     `engagePagePrompt`.
 *   · THE BRAIN IS TOLD WHAT WAS SAID (`overblast/session.ts`'s `promptLine`), because on a linked site
 *     the answer is composed in this browser and its thread never saw the bubble.
 *
 * Both modules import this file, so the modules build makes it one shared chunk and the browser holds
 * ONE instance of it whichever module arrives first. That is why it exists at all: the alternative was
 * a call site in `loader.ts`, and `e.js` has no bytes to spare for a hand-off between two lazy modules.
 * Nothing here makes a call or touches a document.
 */

/** What the visitor's page says it showed. The worker's `ShownPromptRef`, field for field. */
export interface ShownPromptRef {
  id: string;
  source: "link" | "rule";
  /** A link's own token: the worker verifies it again rather than trusting the id. */
  token?: string;
  /** The path it was shown on, never a query. */
  page?: string;
}

export interface PromptEngagement {
  /**
   * The visitor has just written. The reference when a bubble was shown and has not been answered yet
   * (and it is then spent); null otherwise, which also tells the controller never to show one now.
   */
  take(): ShownPromptRef | null;
  /** A line for the model once a bubble has been shown, else "". */
  line(): string;
}

let current: PromptEngagement | null = null;

/** The prompt module registers here once it has something to say; `null` withdraws it (tests). */
export function setPromptEngagement(next: PromptEngagement | null): void {
  current = next;
}

/** Read by the transcript joiner on each visitor line. */
export function takePagePrompt(): ShownPromptRef | null {
  return current ? current.take() : null;
}

/** Read by the workspace session's `promptLine`, per turn. */
export function pagePromptLine(): string {
  return current ? current.line() : "";
}
