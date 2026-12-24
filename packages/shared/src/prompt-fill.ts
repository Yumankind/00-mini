// WHAT A FILLED-IN STARTING PROMPT WAS, kept beside the message it became.
//
// A skill's `newSession` entry can be a sentence with blanks (`{{id}}` + `inputs` — see skills.ts,
// `SkillPromptInput`). The person fills them in a modal, and what reaches the agent is ORDINARY
// PROSE: the template with each blank replaced by what was chosen, plus `📎 [name](path)` lines for
// files. That is the message, and it stays the message — the model never sees a template, an id, or
// a brace.
//
// What the model does not need, a reader does. "Cut a 30-second teaser from three clips, punchy, by
// Friday" is a sentence; the same sentence with its answers drawn as pills, under the entry's own
// icon and label, is a RECORD of a form that was filled in — you can see at a glance which parts
// were the skill's wording and which parts were yours. So the filled template travels ALONGSIDE the
// message, in this shape, and is stored on the transcript LINE rather than inside the message body
// (exactly like the `from` byline — see the engine's session-attribution.ts). Line keys round-trip
// through pi untouched and are never handed to a model; anything inside `message` would be content.
//
// EVERYTHING HERE IS DECORATION. A surface that has the plain text and not this renders the message
// it always did. That is what makes the record safe to lose: a session opened on a phone, merged
// back from a cloud burst, or read by an older client shows the prose, which was always the message.

import type { SkillIcon, SkillPromptInput } from "./skills.js";

/** One file a blank held, as the transcript keeps it: no object URLs, no blobs — a name and the
 *  workspace path the message already names in its `📎` line, so a thumbnail can be fetched again. */
export interface FilledPromptFile {
  name: string;
  /** Workspace-relative, forward slashes. */
  path: string;
}

/** What one blank ended up holding. Mirrors `PromptFill` in the web's prompt-placeholders.ts, minus
 *  `undefined`: a blank nobody filled is simply absent from `values`. */
export type FilledPromptValue = string | number | string[] | FilledPromptFile[];

/**
 * The filled template behind ONE user message.
 *
 * `prompt` is the template as the skill wrote it, braces and all, and `values` are the answers —
 * together they redraw the sentence with its blanks filled. `inputs` comes along because a value is
 * not self-describing: `"60s"` is an option's value and `"a minute"` is what the person actually
 * chose, and only the declaration knows that.
 */
export interface FilledPrompt {
  /** The skill folder the entry belongs to (also how its icon file is served). */
  skill: string;
  /** The entry id within that skill. */
  id: string;
  /** The entry's own name — "Cut a video". */
  label: string;
  icon?: SkillIcon;
  /** The template, with `{{id}}` blanks where the answers go. */
  prompt: string;
  inputs?: Record<string, SkillPromptInput>;
  values: Record<string, FilledPromptValue>;
}

/**
 * How big a filled prompt may be before the engine drops it.
 *
 * A template with a hundred pictured options is a real manifest, and the whole record rides on every
 * copy of one transcript line. 32 KB is far past any sentence a person fills in by clicking, and far
 * short of anything that would bloat a session file. Over it, the message survives and the drawing
 * does not — which is the same trade every other field here makes.
 */
export const FILLED_PROMPT_MAX_BYTES = 32 * 1024;
