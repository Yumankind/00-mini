// Structured Q&A carried entirely by chat MESSAGES (no tool/side-channel):
//   • the agent asks by emitting a fenced ```00-ask JSON block in its message → rendered as an
//     interactive multi-step form inside that message.
//   • the operator answers with a matching fenced ```00-answers JSON block in a normal user message
//     → rendered as a clean Q→A summary, and read back by the agent as structured JSON.
// Parsing is deliberately lenient so a slightly-off block still renders.
//
// WHY THIS LIVES IN @00/shared (2026-09-24). It was `packages/web-vue/src/ask-block.ts`, and the Mac
// was the only client that drew the form. The 00 Mini (apps/infinite) now draws it too, and two copies of
// one wire format is one copy that drifts. web-vue re-exports this module unchanged.
//
// THE UNTAGGED FENCE (same day). A capable model that has read the `00-ask` convention sometimes
// writes the block in a plain ``` or ```json fence. Such a fence becomes a form ONLY when its JSON is
// the ask shape in full (`isAskShape`, stricter than the tagged check) — arbitrary JSON in a code
// block is somebody's data and stays a code block.

import type { AskQuestion } from "./approvals.js";

export interface AskBlock {
  intro?: string;
  questions: AskQuestion[];
}

export interface AskAnswer {
  id: string;
  prompt: string;
  value: string;
}

/**
 * Find the tagged fence and parse its JSON payload, tolerating a payload that itself contains ``` —
 * a pasted code snippet inside a free-text answer is a routine case. A non-greedy regex closed the
 * fence at the FIRST ``` it met, which for such a payload sat inside the JSON, so the parse failed
 * and the agent silently read no answers from a message that looked fine. Instead, try each
 * candidate closing fence in turn until one yields valid JSON. Lenient by the same rule as before:
 * a still-streaming or malformed block returns null (rendered as plain text until it's whole).
 */
function fencedJson(text: string, tag: string): { parsed: unknown; start: number; end: number } | null {
  const open = new RegExp("```" + tag + "\\b\\s*").exec(text);
  if (!open) return null;
  const bodyStart = open.index + open[0].length;
  for (let from = bodyStart; ; ) {
    const close = text.indexOf("```", from);
    if (close === -1) return null;
    try {
      return { parsed: JSON.parse(text.slice(bodyStart, close).trim()), start: open.index, end: close + 3 };
    } catch {
      from = close + 3; // that ``` belonged to the payload — try the next candidate close
    }
  }
}

/** The kinds a question may be — the same list `AskQuestion["kind"]` spells. */
const KINDS: readonly string[] = ["single", "multi", "text"];

/** The tagged block's check: lenient about everything but what the form needs to draw. */
function isQuestion(q: unknown): q is AskQuestion {
  const r = q as Partial<AskQuestion> | null;
  return (
    !!r &&
    typeof r.id === "string" &&
    typeof r.prompt === "string" &&
    KINDS.includes(r.kind as string) &&
    (r.options === undefined || Array.isArray(r.options))
  );
}

/**
 * THE WHOLE ASK SHAPE, for a fence that did not say it was one.
 *
 * Every rule here is a way an untagged JSON block could LOOK like questions and not be them: an
 * object (not an array), a non-empty `questions` array, each one with a non-empty string `id` (and no
 * two alike, or the answers could not be told apart), a non-empty string `prompt`, a known `kind`,
 * `options` either absent or a list of strings, and an `intro` that is a string when present. One
 * miss and the fence stays a code block.
 */
export function isAskShape(value: unknown): value is AskBlock {
  if (!value || typeof value !== "object" || Array.isArray(value)) return false;
  const block = value as { intro?: unknown; questions?: unknown };
  if (block.intro !== undefined && typeof block.intro !== "string") return false;
  if (!Array.isArray(block.questions) || !block.questions.length) return false;
  const ids = new Set<string>();
  for (const q of block.questions as unknown[]) {
    if (!isQuestion(q)) return false;
    if (!q.id.trim() || !q.prompt.trim() || ids.has(q.id)) return false;
    if (q.options !== undefined && !q.options.every((o) => typeof o === "string")) return false;
    ids.add(q.id);
  }
  return true;
}

/**
 * Every fenced block whose info string is empty or `json`, in order, with its JSON when it has some.
 *
 * A walk over the fences rather than a regex over the text, because a bare ``` is ALSO how every
 * other code block ends: searching for "```\n{" would take the closing fence of a ```js block as an
 * opener. So each fence is read with its info string, a fence that is not a candidate is skipped to
 * its own close, and a candidate's close is found the way `fencedJson` finds one — the first ``` at
 * which the body parses, and when none does, the first ``` on a line of its own.
 */
function untaggedJsonFences(text: string): { parsed: unknown; start: number; end: number }[] {
  const out: { parsed: unknown; start: number; end: number }[] = [];
  let at = 0;
  while (at < text.length) {
    const open = text.indexOf("```", at);
    if (open === -1) break;
    const eol = text.indexOf("\n", open);
    if (eol === -1) break; // an opener still being typed: nothing after it yet
    const info = text.slice(open + 3, eol).trim().toLowerCase();
    const bodyStart = eol + 1;
    let end = -1;
    if (info === "" || info === "json") {
      for (let from = bodyStart; ; ) {
        const close = text.indexOf("```", from);
        if (close === -1) break;
        try {
          out.push({ parsed: JSON.parse(text.slice(bodyStart, close).trim()), start: open, end: close + 3 });
          end = close + 3;
          break;
        } catch {
          from = close + 3;
        }
      }
    }
    if (end === -1) {
      // Not ours, or not JSON: skip to this block's own close so its closing fence is not read as an
      // opener. No close at all is a block still streaming, and nothing after it is a fence yet.
      if (text.startsWith("```", bodyStart)) {
        end = bodyStart + 3;
      } else {
        const close = /\n[ \t]*```/g;
        close.lastIndex = bodyStart;
        const hit = close.exec(text);
        if (!hit) break;
        end = hit.index + hit[0].length;
      }
    }
    at = end;
  }
  return out;
}

/** The agent's question block + the surrounding prose (block removed), or null if none/invalid. */
export function parseAskBlock(text: string): { block: AskBlock; remainder: string } | null {
  const tagged = fencedJson(text, "00-ask");
  let found: { parsed: unknown; start: number; end: number } | null = null;
  if (tagged) {
    const block = tagged.parsed as Partial<AskBlock> | null;
    if (!block || !Array.isArray(block.questions) || !block.questions.length) return null;
    if (!block.questions.every(isQuestion)) return null;
    found = tagged;
  } else {
    found = untaggedJsonFences(text).find((f) => isAskShape(f.parsed)) ?? null;
    if (!found) return null;
  }

  const block = found.parsed as AskBlock;
  const remainder = (text.slice(0, found.start) + text.slice(found.end)).trim();
  return {
    block: { intro: typeof block.intro === "string" ? block.intro : undefined, questions: block.questions },
    remainder,
  };
}

/** The operator's answers AND the prose around their block, or null when there is no usable block. */
export function splitAnswersBlock(text: string): { answers: AskAnswer[]; remainder: string } | null {
  const found = fencedJson(text, "00-answers");
  if (!found) return null;
  const parsed = found.parsed;
  const arr = Array.isArray(parsed) ? parsed : (parsed as { answers?: unknown } | null)?.answers;
  if (!Array.isArray(arr)) return null;
  const answers = arr
    .filter((a): a is Record<string, unknown> => !!a && typeof a === "object")
    .map((a) => ({ id: String(a.id ?? ""), prompt: String(a.prompt ?? ""), value: String(a.value ?? "") }));
  if (!answers.length) return null;
  return { answers, remainder: (text.slice(0, found.start) + text.slice(found.end)).trim() };
}

/** The operator's structured answers, or null. Accepts `{answers:[...]}` or a bare `[...]`. */
export function parseAnswersBlock(text: string): AskAnswer[] | null {
  return splitAnswersBlock(text)?.answers ?? null;
}

/** Build the ```00-answers message the agent reads (structured), from the wizard's collected answers.
 *  Backticks are emitted as the ` JSON escape (JSON.stringify escapes newlines and quotes but
 *  NOT backticks), so an answer holding a code fence can never close the block it travels in — belt
 *  to the parser's braces: our emitter stays unambiguous even for a consumer still reading with a
 *  non-greedy regex. */
export function formatAnswersBlock(answers: AskAnswer[]): string {
  return "```00-answers\n" + JSON.stringify({ answers }).replace(/`/g, "\\u0060") + "\n```";
}
