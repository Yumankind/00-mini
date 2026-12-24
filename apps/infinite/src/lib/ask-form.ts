/**
 * THE AGENT'S QUESTIONS, AS A FORM — the pure half of `AskForm.vue`.
 *
 * During a first-run setup on Opus the Mini showed the agent's questions as a raw JSON code block:
 * "this should render a step by step questionnaire". The Mac has drawn that block as a form for a
 * long time (packages/web-vue, `AskWizard.vue`); the wire format is the Mac's, read by the parser in
 * `@00/shared` (`parseAskBlock`, `formatAnswersBlock`), so an agent that moves between the two hosts
 * asks and reads answers the same way on both.
 *
 * WHAT IS HERE, and why it is not in the component: every rule a person can get wrong by pressing
 * things — which option a single-choice keeps, when "something else" clears a pick, what a skipped
 * question sends, which message in a thread is still waiting for answers — is a function of plain
 * values, so it is tested in node without a document. The component only draws a draft and hands
 * the next one back.
 *
 * THE ANSWERS TRAVEL AS A MESSAGE. Submitting sends an ordinary user turn carrying a ```00-answers
 * block (`answersMessage`), exactly as the Mac does: the agent reads it as JSON, the thread draws it
 * as a Q→A summary (`AnswersCard.vue`), and a session reopened later replays the same text.
 */
import {
  formatAnswersBlock,
  parseAskBlock,
  splitAnswersBlock,
  type AskAnswer,
  type AskBlock,
  type AskQuestion,
} from "@00/shared";

export type { AskAnswer, AskBlock, AskQuestion };

/**
 * What a skipped question sends. The Mac's wizard sends the same words (`AskWizard.vue`), and the
 * agent is reading a protocol here, not a label — which is why it is not translated.
 */
export const SKIPPED = "(skipped)";

/** Where a person is in the form, and what they have chosen so far. Replaced whole on every change. */
export interface AskDraft {
  step: number;
  /** The options ticked, per question, in the order the question lists them. */
  picked: string[][];
  /** The free answer, per question: the whole answer of a `text` question, "something else" otherwise. */
  other: string[];
}

export function newDraft(questions: readonly AskQuestion[]): AskDraft {
  return { step: 0, picked: questions.map(() => []), other: questions.map(() => "") };
}

function replaceAt<T>(list: readonly T[], index: number, value: T): T[] {
  return list.map((item, i) => (i === index ? value : item));
}

/**
 * Tick or untick an option of the CURRENT question.
 *
 * Single: the option becomes the answer (pressing it again clears it), and a "something else" typed
 * before is dropped — a single answer is one answer. Multi: the option toggles, and the ticks keep the
 * question's own order, so the answer reads the way the question was asked.
 */
export function toggleOption(questions: readonly AskQuestion[], draft: AskDraft, option: string): AskDraft {
  const q = questions[draft.step];
  if (!q || !(q.options ?? []).includes(option)) return draft;
  const current = draft.picked[draft.step] ?? [];
  if (q.kind === "single") {
    const next = current.includes(option) ? [] : [option];
    return { ...draft, picked: replaceAt(draft.picked, draft.step, next), other: replaceAt(draft.other, draft.step, "") };
  }
  const on = new Set(current.includes(option) ? current.filter((o) => o !== option) : [...current, option]);
  const ordered = (q.options ?? []).filter((o) => on.has(o));
  return { ...draft, picked: replaceAt(draft.picked, draft.step, ordered) };
}

/** Type the free answer of the current question. On a single choice, typing replaces the tick. */
export function setOther(questions: readonly AskQuestion[], draft: AskDraft, text: string): AskDraft {
  const q = questions[draft.step];
  if (!q) return draft;
  const next = { ...draft, other: replaceAt(draft.other, draft.step, text) };
  if (q.kind === "single" && text.trim()) next.picked = replaceAt(draft.picked, draft.step, []);
  return next;
}

/** The answer to question `index` as the agent will read it, or "" when nothing was given. */
export function answerText(draft: AskDraft, index: number): string {
  const parts = [...(draft.picked[index] ?? [])];
  const other = (draft.other[index] ?? "").trim();
  if (other) parts.push(other);
  return parts.join(", ");
}

export function isAnswered(draft: AskDraft, index: number): boolean {
  return answerText(draft, index) !== "";
}

export function isLastStep(questions: readonly AskQuestion[], draft: AskDraft): boolean {
  return draft.step >= questions.length - 1;
}

/** One step on. Never past the last question — submitting is its own act (`collectAnswers`). */
export function nextStep(questions: readonly AskQuestion[], draft: AskDraft): AskDraft {
  return isLastStep(questions, draft) ? draft : { ...draft, step: draft.step + 1 };
}

export function backStep(draft: AskDraft): AskDraft {
  return draft.step > 0 ? { ...draft, step: draft.step - 1 } : draft;
}

/** Every question, answered or skipped, in the shape the ```00-answers block carries. */
export function collectAnswers(questions: readonly AskQuestion[], draft: AskDraft): AskAnswer[] {
  return questions.map((q, i) => ({ id: q.id, prompt: q.prompt, value: answerText(draft, i) || SKIPPED }));
}

/** The user turn that answers the form: the block alone, as the Mac sends it. */
export function answersMessage(answers: AskAnswer[]): string {
  return formatAnswersBlock(answers);
}

// ── THE THREAD'S VIEW OF IT ─────────────────────────────────────────────────────────────────────

/**
 * An agent message that asks, and where its questions stand.
 *
 *  - `open`: nothing has been said since — the form is live.
 *  - `answered`: the next thing the person said was the answers block — drawn as a read-only summary.
 *  - `closed`: the person said something else instead — the conversation moved on, and a form that
 *    could still be submitted under a later exchange would answer a question nobody is asking now.
 */
export interface AskView {
  block: AskBlock;
  /** The message's prose with the block taken out, rendered as markdown around the form. */
  remainder: string;
  state: "open" | "answered" | "closed";
  answers: AskAnswer[] | null;
}

/** The fields of a thread row this needs — the reducer's rows and the thread's folded rows both fit. */
interface RowLike {
  kind: string;
  id: string;
  text?: string;
}

/** Every agent row that carries a form, by row id, with its state read from what came after it. */
export function askViews(rows: readonly RowLike[]): Record<string, AskView> {
  const out: Record<string, AskView> = {};
  for (let i = 0; i < rows.length; i += 1) {
    const row = rows[i]!;
    if (row.kind !== "agent" || !row.text) continue;
    const parsed = parseAskBlock(row.text);
    if (!parsed) continue;
    const reply = rows.slice(i + 1).find((r) => r.kind === "user");
    const answers = reply?.text ? (splitAnswersBlock(reply.text)?.answers ?? null) : null;
    out[row.id] = {
      block: parsed.block,
      remainder: parsed.remainder,
      state: !reply ? "open" : answers ? "answered" : "closed",
      answers,
    };
  }
  return out;
}

/** A person's message that is an answers block: the answers, and whatever they wrote around it. */
export function answersOf(text: string): { answers: AskAnswer[]; remainder: string } | null {
  return splitAnswersBlock(text);
}

/** One line of a summary: the question as it was asked, and what came back. */
export interface SummaryLine {
  id: string;
  prompt: string;
  value: string;
  skipped: boolean;
}

/**
 * Answers paired with the questions they answer, by id — the prompt the ANSWER carries is the
 * fallback, because a summary drawn under a user message has no question block beside it. A question
 * with no answer at all reads as skipped rather than disappearing from the list.
 */
export function summaryLines(answers: readonly AskAnswer[], questions: readonly AskQuestion[] = []): SummaryLine[] {
  const byId = new Map(answers.map((a) => [a.id, a]));
  const lines: SummaryLine[] = questions.map((q) => {
    const value = byId.get(q.id)?.value ?? "";
    return { id: q.id, prompt: q.prompt, value, skipped: !value.trim() || value === SKIPPED };
  });
  const asked = new Set(questions.map((q) => q.id));
  for (const a of answers) {
    if (asked.has(a.id)) continue;
    lines.push({ id: a.id, prompt: a.prompt || a.id, value: a.value, skipped: !a.value.trim() || a.value === SKIPPED });
  }
  return lines;
}
