/**
 * A PICKED ELEMENT → SOMETHING THE AGENT CAN READ.
 *
 * WHY IT IS PREPENDED TO THE PROMPT RATHER THAN PASSED AS CONTEXT. It was checked first:
 * `RunOptions` in `packages/agent-runtime/src/api.ts` carries `prompt`, `workspace`, `model`,
 * `brain`, `tools`, `maxSteps`, `sessionId` and `signal` — and no context of any kind. The runtime's
 * only other door is `createAgentRuntime({ context })`, which is spread once per turn from the
 * embed's site map and belongs to the WHOLE runtime, not to one message; hanging a per-message
 * selection off it would leak the last thing anyone clicked into every later turn of the session.
 * Extending the frozen surface for this is a contract change, and this feature does not need one.
 *
 * So the selection goes in as text, at the TOP of the message, in a fence with a name. That is
 * honest in three ways a hidden channel would not be: the person can see in the transcript exactly
 * what the agent was told, a session reopened later still carries it, and a local brain with no
 * function calling reads it as well as a strong one.
 *
 * WHAT IT DELIBERATELY DOES NOT SEND. The whole page, the whole stylesheet, or a screenshot. The
 * element, its selector, its accessible name, a trimmed `outerHTML`, its box, six computed styles and
 * the file it came from is what a person means by "this button" — and it fits in a few hundred
 * tokens, which matters when the brain answering is two gigabytes running on a laptop.
 */
import type { PickedElement } from "../lib/pick.js";

/** The fence tag. Named rather than bare so the agent can tell it from a code block in the message. */
export const SELECTION_FENCE = "00-selected-element";

/** The line under the composer that says what will be sent. */
export const SELECTION_NOTE = "Sent with your next message, as a block at the top of it.";

function line(label: string, value: string | null | undefined): string | null {
  const text = (value ?? "").trim();
  return text ? `${label.padEnd(10)}${text}` : null;
}

/** The block, on its own — what the chip's tooltip shows and what `withSelection` prepends. */
export function selectionBlock(pick: PickedElement): string {
  const styles = Object.entries(pick.styles ?? {})
    .map(([key, value]) => `${key}: ${value}`)
    .join("; ");
  const box = pick.box
    ? `${pick.box.width}×${pick.box.height} at (${pick.box.x}, ${pick.box.y})`
    : "";
  const head = [
    line("selector:", pick.selector),
    line("role:", pick.role === pick.tag ? pick.tag : `${pick.role} (<${pick.tag}>)`),
    line("name:", pick.name),
    line("text:", pick.text && pick.text !== pick.name ? pick.text : ""),
    line("file:", pick.source),
    line("url:", pick.source ? "" : pick.url),
    line("box:", box),
    line("styles:", styles),
  ].filter((l): l is string => l !== null);
  const body = pick.html ? `\nhtml:\n${pick.html}` : "";
  return ["```" + SELECTION_FENCE, head.join("\n") + body, "```"].join("\n");
}

/**
 * The message the runtime actually gets.
 *
 * The block goes FIRST and the person's own words last, because the words are the instruction and the
 * block is the subject: a model that reads the instruction last acts on the whole of what came before
 * it. An empty prompt still sends the block — "this one" with nothing else is a reasonable thing for
 * a person to type once they have clicked something, and the agent can ask what about it.
 */
export function withSelection(prompt: string, pick: PickedElement | null): string {
  if (!pick) return prompt;
  const text = prompt.trim();
  return text ? `${selectionBlock(pick)}\n\n${text}` : selectionBlock(pick);
}

// ── THE SAME ROAD FOR A FILE, AND FOR TEXT SELECTED INSIDE ONE ──────────────────────────────────
//
// The file viewer (`components/FileViewer.vue`) has a composer anchored to its bottom edge, and a
// message sent from there is ABOUT the document on screen. That is the identical problem the element
// picker had, so it takes the identical road for the identical reasons — a named fence at the top of
// the prompt, visible in the transcript, readable by a local brain with no tool calling — and not a
// second mechanism with its own bugs.
//
// WHAT IT SENDS, AND WHAT IT DOES NOT. The path always; the SELECTED text when there is a selection,
// and never the whole file. A person who selects one paragraph of a long document and asks to shorten
// it means that paragraph, and pasting forty kilobytes of context in around it both buries the
// instruction and overflows the brain this app is built for. The agent has a `read` tool and the path;
// if it needs the rest it can go and get the rest, which is the honest division of labour.

/** The fence tag for a document the person is looking at. */
export const FILE_FENCE = "00-file-context";

/** The line under the anchored composer that says what will be sent. */
export const FILE_NOTE = "Sent with your next message: the file's path, and the text you selected.";

/** What the viewer hands over: the path, and the selection when there is one. */
export interface FileContext {
  path: string;
  /** The person's selection, verbatim. Empty or absent = they selected nothing. */
  text?: string;
  /** `[first, last]`, 1-based, when the viewer could work out where in the file the selection was. */
  lines?: [number, number] | null;
  /** How many lines the whole file has, so "3–7" has something to be out of. */
  total?: number | null;
}

/** `3–7 of 40`, `3 of 40`, or an empty string when the viewer could not place the selection. */
export function lineRangeLabel(lines: [number, number] | null | undefined, total?: number | null): string {
  if (!lines) return "";
  const [from, to] = lines;
  const span = from === to ? `${from}` : `${from}–${to}`;
  return total ? `${span} of ${total}` : span;
}

/**
 * The block, on its own — what the chip's tooltip shows and what `withFileContext` prepends.
 *
 * The `note:` line is not decoration. Without it a brain reading a fenced paragraph at the top of a
 * message has to GUESS whether it is the whole file, a quote, or something to rewrite; saying "this
 * is the part the person selected, the file has more" is two dozen tokens that remove the guess.
 */
export function textSelectionBlock(context: FileContext): string {
  const selected = (context.text ?? "").trim();
  const range = lineRangeLabel(context.lines, context.total);
  const head = [
    line("file:", context.path),
    line("lines:", selected ? range : ""),
    line(
      "note:",
      selected
        ? "the text below is what the person SELECTED in this file, not the whole file"
        : "the person is looking at this file",
    ),
  ].filter((l): l is string => l !== null);
  const body = selected ? `\nselection:\n${selected}` : "";
  return ["```" + FILE_FENCE, head.join("\n") + body, "```"].join("\n");
}

/** The message the runtime gets: the block first, the person's words last — `withSelection` says why. */
export function withFileContext(prompt: string, context: FileContext | null): string {
  if (!context) return prompt;
  const text = prompt.trim();
  const block = textSelectionBlock(context);
  return text ? `${block}\n\n${text}` : block;
}
