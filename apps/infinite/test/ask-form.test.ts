/**
 * THE AGENT'S QUESTIONS AS A STEP-BY-STEP FORM.
 *
 *   *"this should render a step by step questionnaire"* — about an onboarding run on Opus, where the
 *   Mini showed the agent's questions as a raw JSON code block (a plain ``` fence, no `00-ask` tag).
 *
 * Three altitudes, as the Mini's other component tests have them:
 *
 *   - the rules (`lib/ask-form.ts`) over plain values: what a press does, what a skip sends, which
 *     message in a thread is still asking;
 *   - the components through `vue/server-renderer` for what a person SEES (the progress line, radios
 *     for one choice and checkboxes for several, the answered summary, the answers card that is never
 *     JSON);
 *   - the source, for the wiring a renderer cannot press (Enter, the submit that sends the message).
 *
 * The parser itself lives in `@00/shared` and is pinned by packages/web-vue/test/ask-block.test.ts.
 */
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { createSSRApp, h } from "vue";
import { renderToString } from "vue/server-renderer";
import { parseAnswersBlock } from "@00/shared";
import AnswersCard from "../src/components/AnswersCard.vue";
import AskForm from "../src/components/AskForm.vue";
import {
  SKIPPED,
  answerText,
  answersMessage,
  answersOf,
  askViews,
  backStep,
  collectAnswers,
  isAnswered,
  isLastStep,
  newDraft,
  nextStep,
  setOther,
  summaryLines,
  toggleOption,
  type AskBlock,
  type AskQuestion,
} from "../src/lib/ask-form.js";
import { emptyConversation, pushUser, reduceEvent } from "../src/lib/conversation.js";

const QUESTIONS: AskQuestion[] = [
  { id: "audience", prompt: "Who will be talking to me?", kind: "single", options: ["Just you", "You and your team", "The public"] },
  { id: "goal", prompt: "What should I mainly help you with?", kind: "multi", options: ["Coding", "Writing", "Research"] },
  { id: "user_name", prompt: "What's your name?", kind: "text" },
];
const BLOCK: AskBlock = { intro: "Three quick things and I'm set up.", questions: QUESTIONS };

const UNTAGGED = `Let's get you set up.\n\n\`\`\`\n${JSON.stringify(BLOCK, null, 2)}\n\`\`\``;

// ── The rules ─────────────────────────────────────────────────────────────────────────────────────

describe("a single choice", () => {
  it("keeps one option, and pressing it again clears it", () => {
    let d = newDraft(QUESTIONS);
    d = toggleOption(QUESTIONS, d, "Just you");
    d = toggleOption(QUESTIONS, d, "The public");
    expect(d.picked[0]).toEqual(["The public"]);
    expect(toggleOption(QUESTIONS, d, "The public").picked[0]).toEqual([]);
  });

  it("drops a typed answer when an option is picked, and the pick when something else is typed", () => {
    let d = setOther(QUESTIONS, newDraft(QUESTIONS), "My clients");
    d = toggleOption(QUESTIONS, d, "Just you");
    expect(answerText(d, 0)).toBe("Just you");
    d = setOther(QUESTIONS, d, "My clients");
    expect(d.picked[0]).toEqual([]);
    expect(answerText(d, 0)).toBe("My clients");
    // Blank typing is not an answer and does not take the pick away.
    d = toggleOption(QUESTIONS, setOther(QUESTIONS, d, ""), "Just you");
    expect(setOther(QUESTIONS, d, "  ").picked[0]).toEqual(["Just you"]);
  });

  it("ignores an option the question does not have", () => {
    const d = newDraft(QUESTIONS);
    expect(toggleOption(QUESTIONS, d, "Nope")).toBe(d);
  });
});

describe("a multiple choice", () => {
  it("toggles, keeps the question's own order, and adds something else at the end", () => {
    let d = nextStep(QUESTIONS, newDraft(QUESTIONS));
    d = toggleOption(QUESTIONS, d, "Research");
    d = toggleOption(QUESTIONS, d, "Coding");
    expect(d.picked[1]).toEqual(["Coding", "Research"]);
    d = setOther(QUESTIONS, d, "Taxes");
    expect(answerText(d, 1)).toBe("Coding, Research, Taxes");
    d = toggleOption(QUESTIONS, d, "Coding");
    expect(answerText(d, 1)).toBe("Research, Taxes");
  });
});

describe("moving through the steps", () => {
  it("never goes before the first or past the last", () => {
    let d = newDraft(QUESTIONS);
    expect(backStep(d)).toBe(d);
    d = nextStep(QUESTIONS, nextStep(QUESTIONS, d));
    expect(d.step).toBe(2);
    expect(isLastStep(QUESTIONS, d)).toBe(true);
    expect(nextStep(QUESTIONS, d)).toBe(d);
    expect(backStep(d).step).toBe(1);
  });

  it("keeps what was answered when going back", () => {
    let d = toggleOption(QUESTIONS, newDraft(QUESTIONS), "Just you");
    d = backStep(nextStep(QUESTIONS, d));
    expect(isAnswered(d, 0)).toBe(true);
    expect(isAnswered(d, 1)).toBe(false);
  });

  it("does nothing on a step that does not exist", () => {
    const d = { ...newDraft(QUESTIONS), step: 9 };
    expect(toggleOption(QUESTIONS, d, "Coding")).toBe(d);
    expect(setOther(QUESTIONS, d, "x")).toBe(d);
  });
});

describe("what is sent", () => {
  it("every question, by id, with a skipped one said to be skipped", () => {
    let d = toggleOption(QUESTIONS, newDraft(QUESTIONS), "You and your team");
    d = setOther(QUESTIONS, nextStep(QUESTIONS, nextStep(QUESTIONS, d)), "  Sam  ");
    expect(collectAnswers(QUESTIONS, d)).toEqual([
      { id: "audience", prompt: "Who will be talking to me?", value: "You and your team" },
      { id: "goal", prompt: "What should I mainly help you with?", value: SKIPPED },
      { id: "user_name", prompt: "What's your name?", value: "Sam" },
    ]);
  });

  it("is the Mac's own ```00-answers block, which the agent reads back intact", () => {
    const answers = [{ id: "a", prompt: "Paste it", value: "```js\nx\n```" }];
    const message = answersMessage(answers);
    expect(message.startsWith("```00-answers\n")).toBe(true);
    expect(parseAnswersBlock(message)).toEqual(answers);
  });
});

describe("which message is still asking", () => {
  const asked = (text: string) => reduceEvent(emptyConversation(), { type: "agent_message", text, final: true });

  it("an untagged block in an agent message is a form, with the prose kept around it", () => {
    const state = asked(UNTAGGED);
    const view = askViews(state.rows)[state.rows[0]!.id]!;
    expect(view.state).toBe("open");
    expect(view.remainder).toBe("Let's get you set up.");
    expect(view.block.questions.map((q) => q.id)).toEqual(["audience", "goal", "user_name"]);
  });

  it("is answered once the next person's message is the answers block, and carries them", () => {
    let state = asked(UNTAGGED);
    const answers = collectAnswers(QUESTIONS, toggleOption(QUESTIONS, newDraft(QUESTIONS), "Just you"));
    state = pushUser(state, answersMessage(answers));
    const view = askViews(state.rows)[state.rows[0]!.id]!;
    expect(view.state).toBe("answered");
    expect(view.answers).toEqual(answers);
  });

  it("is closed when the person said something else instead — not re-submittable under a later exchange", () => {
    const state = pushUser(asked(UNTAGGED), "Actually, skip the setup");
    expect(askViews(state.rows)[state.rows[0]!.id]!.state).toBe("closed");
  });

  it("is no form at all while the block is still arriving, or when the JSON is not questions", () => {
    const streaming = reduceEvent(emptyConversation(), { type: "agent_delta", text: UNTAGGED.slice(0, -3) });
    expect(askViews(streaming.rows)).toEqual({});
    expect(askViews(asked('```json\n{"name":"package","version":"1.0.0"}\n```').rows)).toEqual({});
    expect(askViews(pushUser(emptyConversation(), UNTAGGED).rows)).toEqual({});
  });

  it("a person's message is read as answers only when it carries the block", () => {
    expect(answersOf("hello")).toBeNull();
    expect(answersOf(`note\n${answersMessage([{ id: "a", prompt: "p", value: "v" }])}`)).toEqual({
      answers: [{ id: "a", prompt: "p", value: "v" }],
      remainder: "note",
    });
  });
});

describe("the summary lines", () => {
  it("pairs answers with questions by id, and a missing or skipped one reads as skipped", () => {
    const lines = summaryLines([{ id: "user_name", prompt: "old", value: "Sam" }, { id: "goal", prompt: "", value: SKIPPED }], QUESTIONS);
    expect(lines.map((l) => [l.id, l.prompt, l.skipped])).toEqual([
      ["audience", "Who will be talking to me?", true],
      ["goal", "What should I mainly help you with?", true],
      ["user_name", "What's your name?", false],
    ]);
  });

  it("with no questions beside it, uses the prompt the answer carries (or its id)", () => {
    expect(summaryLines([{ id: "x", prompt: "", value: "1" }, { id: "y", prompt: "Why?", value: " " }])).toEqual([
      { id: "x", prompt: "x", value: "1", skipped: false },
      { id: "y", prompt: "Why?", value: " ", skipped: true },
    ]);
  });
});

// ── What a person sees ────────────────────────────────────────────────────────────────────────────

// eslint-disable-next-line @typescript-eslint/no-explicit-any
const render = (component: any, props: Record<string, unknown>) => renderToString(createSSRApp({ render: () => h(component, props) }));

describe("the live form", () => {
  it("opens on the first question with the intro, the progress, radios and a way to skip — and no Back", async () => {
    const html = await render(AskForm, { block: BLOCK });
    expect(html).toContain("Three quick things and I&#39;m set up.");
    expect(html).toContain("Question 1 of 3");
    expect(html).toContain("Who will be talking to me?");
    expect(html.match(/type="radio"/g)).toHaveLength(3);
    expect(html).not.toContain('type="checkbox"');
    expect(html).toContain("Something else…");
    expect(html).toContain("Skip");
    expect(html).not.toContain("Back");
    expect(html).not.toContain("Send answers");
    // Never the JSON it came from.
    expect(html).not.toContain('"questions"');
  });

  it("draws a multiple choice as checkboxes and a text question as a field with no options", async () => {
    const multi = await render(AskForm, { block: { questions: [QUESTIONS[1]!] } });
    expect(multi.match(/type="checkbox"/g)).toHaveLength(3);
    const text = await render(AskForm, { block: { questions: [QUESTIONS[2]!] } });
    expect(text).not.toContain('type="radio"');
    expect(text).toContain("<textarea");
    expect(text).toContain("Type your answer");
    // One question is the last one: its button sends.
    expect(text).toContain("Send answers");
    expect(text).toContain("Question 1 of 1");
  });

  it("while a run is in flight, the questions are there and cannot be sent", async () => {
    const html = await render(AskForm, { block: { questions: [QUESTIONS[2]!] }, disabled: true });
    expect(html).toMatch(/<fieldset[^>]*disabled/);
    expect(html).toMatch(/<button[^>]*disabled[^>]*>[^]*Send answers/);
  });
});

describe("the form once it is answered or passed by", () => {
  it("answered: read-only, each question with what came back, no inputs and no send", async () => {
    const answers = [
      { id: "audience", prompt: "", value: "Just you" },
      { id: "goal", prompt: "", value: SKIPPED },
      { id: "user_name", prompt: "", value: "Sam" },
    ];
    const html = await render(AskForm, { block: BLOCK, state: "answered", answers });
    expect(html).toContain("Answered");
    expect(html).toContain("3 questions");
    expect(html).toContain("Just you");
    expect(html).toContain("Skipped");
    expect(html).toContain("Sam");
    expect(html).not.toContain("<input");
    expect(html).not.toContain("<textarea");
    expect(html).not.toContain("Send answers");
  });

  it("closed: says it was not answered, and offers nothing to send", async () => {
    const html = await render(AskForm, { block: BLOCK, state: "closed" });
    expect(html).toContain("Not answered");
    expect(html).toContain("Who will be talking to me?");
    expect(html).not.toContain("<button");
  });
});

describe("the answers in the person's bubble", () => {
  it("is the questions and the answers, never the block", async () => {
    const answers = collectAnswers(QUESTIONS, toggleOption(QUESTIONS, newDraft(QUESTIONS), "Just you"));
    const html = await render(AnswersCard, { answers, remainder: "" });
    expect(html).toContain("Your answers");
    expect(html).toContain("Who will be talking to me?");
    expect(html).toContain("Just you");
    expect(html).toContain("Skipped");
    expect(html).not.toContain("00-answers");
    expect(html).not.toContain("{");
    expect(html).not.toContain(SKIPPED);
  });

  it("keeps a note written around the block", async () => {
    const html = await render(AnswersCard, { answers: [{ id: "a", prompt: "p", value: "v" }], remainder: "one more thing" });
    expect(html).toContain("one more thing");
  });
});

// ── The wiring a renderer cannot press ─────────────────────────────────────────────────────────────

const formSource = readFileSync(new URL("../src/components/AskForm.vue", import.meta.url), "utf8");
const threadSource = readFileSync(new URL("../src/components/ThreadPane.vue", import.meta.url), "utf8");

describe("the wiring", () => {
  it("Enter moves on, Shift+Enter is a new line, a focused button keeps its own Enter", () => {
    expect(formSource).toContain('@keydown="onKey"');
    expect(formSource).toContain('event.key !== "Enter" || event.shiftKey || event.isComposing');
    expect(formSource).toContain('closest?.("button")');
  });

  it("the last step submits once, with every question's answer", () => {
    expect(formSource).toContain('emit("submit", collectAnswers(questions.value, draft.value))');
    expect(formSource).toContain("if (props.disabled || sent.value) return;");
  });

  it("the thread draws the form in place of the block and sends the answers as a normal message", () => {
    expect(threadSource).toContain("askViews(rows.value)");
    expect(threadSource).toContain('@submit="submitAnswers"');
    expect(threadSource).toContain("void send(answersMessage(answers));");
    expect(threadSource).toContain(':disabled="busy"');
    // The person's answers render as the card, and only a message that is not answers as plain text.
    expect(threadSource).toContain('v-if="answersOf(row.text)"');
  });
});
