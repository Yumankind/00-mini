/**
 * TURN FORMATS — because LiteRT takes a PROMPT, not a conversation.
 *
 * MediaPipe's LLM Inference API has one input: `generateResponse(query)`, where `query` is a string
 * (or image/audio parts). There is no `messages` array and no chat template applied for us — the
 * `.task` / `.litertlm` bundle carries the weights and the tokenizer, and the turn markers are the
 * caller's job. Handing a Gemma model a bare "user: …\nassistant:" transcript gets a model that
 * rambles past the end of its answer, because the token it was trained to stop on never appears.
 *
 * ✅ VERIFIED AGAINST LIVE OUTPUT ON 2026-09-11, and it cost a blocker to do it. The markers below
 * were the Gemma instruction-tuned chat format as published on the model card, taken on trust;
 * `@mediapipe/tasks-genai@0.10.29` ships no template, no tokenizer config and no string containing
 * `start_of_turn` anywhere in its bundle or its `.d.ts` (grepped, zero hits), so there was nothing
 * to read them out of. What Gemma 4 E2B on LiteRT actually types is the CLOSING form — a whole
 * answer that is the literal string `</start_of_turn>`, and every turn after it bracketed by one —
 * which the cut never looked for, because `stops` held only the two strings this file WRITES.
 *
 * THE RULE THAT COMES OUT OF IT, and the reason `stops` is now spelled out per family: what a
 * prompt writes and what a model types are two different lists. A model types the opener, the
 * closer, the closer of the opener, and its end-of-text token, because they are all single tokens
 * in its vocabulary and a mis-sampled one lands as text. So every marker a family could emit is
 * named — never only the two the renderer uses — and `stopAtTurnEnd` cuts at the EARLIEST of them.
 *
 * Gemma has NO system role, so the instructions cannot be a turn of their own kind. What they get
 * instead is a turn of their own SHAPE: one user turn that is nothing but the instructions, a model
 * turn that answers `Understood.`, and then the person's first message as a second user turn. See
 * the box below for the measurement that bought this.
 *
 * ┌─ THE INSTRUCTIONS ARE THEIR OWN TURN (2026-09-17) ───────────────────────────────────────────┐
 * │ MEASURED on mini.0-0.chat with Gemma 4 E2B on MediaPipe LiteRT, by patching                  │
 * │ `LlmInference.prototype.generateResponse` in the page and reading the raw prompt and the raw │
 * │ output. The first onboarding turn ("Hello") rendered as ONE user turn: ~2,600 tokens of      │
 * │ system prompt (the setup banner, the platform essentials, AGENTS.md, SOUL/IDENTITY/USER/     │
 * │ MEMORY, the workspace tree, ~30 tool signatures) and then `\n\nHello`, with the model turn    │
 * │ opened after it. The model's FIRST tokens were `</start_of_turn>` or `<end_of_turn>`,         │
 * │ deterministically for that prompt: `stopAtTurnEnd` cut the whole answer to "", the runtime    │
 * │ recorded an empty assistant turn, the chat showed nothing, and every later turn imitated the  │
 * │ empty model turns now sitting in the history.                                                 │
 * │                                                                                               │
 * │ It is not length: a 2,000-token filler prompt answers fine. The SAME instruction text answers │
 * │ correctly in the two-turn layout below, and answers correctly with a calm heading in place of │
 * │ a shouted one (prompt-text.ts, same round). Removing the tool block from the one-turn layout  │
 * │ did NOT help, so the shape is what the model was reacting to: a user turn that is a wall of   │
 * │ instructions with a greeting glued to its end does not read as a greeting to answer, and the  │
 * │ likeliest next token after a wall of instructions is the end of the turn.                     │
 * │                                                                                               │
 * │ The acknowledgement is exactly `Understood.`: the model's own turn, so it is written in the   │
 * │ model's voice, and short enough that the tokens it costs are not worth counting. The prompt-  │
 * │ based tool instruction lands inside that turn and not beside the person's message, because    │
 * │ `withToolInstruction` (tool-fallback.ts's callers in litert.ts and transformers.ts) folds it  │
 * │ into the FIRST SYSTEM TURN, and every system turn is what this shape collects.                │
 * └───────────────────────────────────────────────────────────────────────────────────────────────┘
 *
 * PICTURES (2026-09-10, gap B10). `Prompt` in MediaPipe's own typings is `PromptPart | PromptPart[]`
 * and a `PromptPart` is `string | Image | Audio`, so a multi-modal prompt is this same transcript cut
 * into pieces with the images sitting where they were attached. That is why the renderer's real
 * output is a SEGMENT LIST (`renderPromptSegments`) and the string form is that list with its text
 * joined: one implementation of the turn format, two shapes of it, instead of a second renderer that
 * drifts. A picture goes AFTER its turn's header and BEFORE that turn's text, which is the order
 * Gemma's own multi-modal examples use and the only order in which the words can refer to it.
 */

import { withoutImages } from "./image-parts.js";
import type { ChatMessage, ImagePart } from "./types.js";

/**
 * The families this package knows how to prompt, and — which is the part that matters for the ONNX
 * rows — the families whose END-OF-TURN it knows how to cut at. `plain` is the honest fallback.
 *
 * FOUR FAMILIES, TWO DIFFERENT JOBS (2026-09-11, with the Qwen3.5 / Phi-4 / Llama 3.2 ONNX rows).
 * `LiteRtProvider` uses a family to BUILD a prompt, because MediaPipe takes a string and applies no
 * template. `TransformersProvider` does not: the library's own `apply_chat_template` renders the
 * repo's Jinja template, which is the model's real one rather than our reading of a model card. What
 * that provider still needs a family for is the OTHER half — knowing which markers a model might
 * type as text, so an answer that runs past its own turn is cut instead of shown. So the new families
 * below carry markers that are used for the cut and are correct for the render as well; nothing
 * renders a Qwen or Llama prompt in this package today, and `apply_chat_template` is why.
 */
export type PromptFamily = "gemma" | "chatml" | "phi" | "llama3" | "granite" | "plain";

export interface TurnMarkers {
  /** Opens a turn; the role name follows it, then `roleSuffix`. */
  start: string;
  /**
   * What comes between the role name and the turn's text. A newline for Gemma and ChatML; Llama 3
   * closes its header with a token of its own (`<|end_header_id|>\n\n`) and Phi closes it with
   * `|>` — the formats differ in the shape of the header, not only in the words.
   */
  roleSuffix?: string;
  /** Closes a turn. */
  end: string;
  /** What the model's own turns are called (`model` for Gemma, `assistant` for most others). */
  assistantRole: string;
  userRole: string;
  /**
   * EVERY STRING THAT MEANS "the turn is over, and what follows is not the answer".
   *
   * Separate from `start`/`end` because the cut and the render are different questions: Phi's header
   * is `<|` + role + `|>`, and scanning a stream for the two characters `<|` would cut an answer that
   * merely mentioned them. It is REQUIRED of every family since 2026-09-11: the old default of
   * `[end, start]` was "cut at what we write", and what a model types is a longer list than that —
   * see the header. A family that really has only two spellings still writes both of them out.
   */
  stops: string[];
  /**
   * TRUE FOR A FAMILY WITH NO SYSTEM ROLE AT ALL (Gemma today).
   *
   * The collected system text is then rendered as its own user turn, answered by a model turn that
   * says `SYSTEM_ACK`, and the person's first message follows as a second user turn, rather than
   * being prefixed to it. See the box at the top of this file for the measurement.
   *
   * Left off for `chatml`, `phi` and `llama3`: those formats HAVE a system role, nothing in this
   * package renders their prompts today (`apply_chat_template` does), and inventing a second shape
   * for them would be a change nobody measured.
   */
  systemAsOwnTurn?: boolean;
}

/**
 * What the model's acknowledgement turn says. One word and a full stop: it exists to close the
 * instructions turn, not to say anything.
 */
export const SYSTEM_ACK = "Understood.";

/**
 * Gemma 3 / 3n / 4 instruction-tuned format.
 *
 * The two the RENDERER writes are `start`/`end`. The stop list is what Gemma 4 E2B was seen typing
 * on 2026-09-11 plus the rest of the same family: the closer of the opener (`</start_of_turn>` —
 * the one that shipped the blocker), the opener itself, the real end-of-turn, its closing form, and
 * `<eos>`. The two hyphen spellings are there because the live answer carried them as well
 * (`</start_of-turn>`): a mis-sampled special token comes back as characters, and the characters do
 * not have to be the ones in the vocabulary.
 */
export const GEMMA_MARKERS: TurnMarkers = {
  start: "<start_of_turn>",
  end: "<end_of_turn>",
  assistantRole: "model",
  userRole: "user",
  // No system role, so the instructions get a turn of their own (2026-09-17, the box at the top).
  systemAsOwnTurn: true,
  stops: [
    "<end_of_turn>",
    "</end_of_turn>",
    "</start_of_turn>",
    "<start_of_turn>",
    "<end_of-turn>",
    "</end_of-turn>",
    "</start_of-turn>",
    "<start_of-turn>",
    "<eos>",
  ],
};

/**
 * ChatML, which is what the Qwen3.5 ONNX rows speak — read out of their own
 * `chat_template.jinja` on 2026-09-11 (`<|im_start|>role\n … <|im_end|>`), not from memory.
 * `<|endoftext|>` is in the stop list and not in the render: it is the row's padding token, which
 * the template never writes and a model can still sample.
 */
export const CHATML_MARKERS: TurnMarkers = {
  start: "<|im_start|>",
  roleSuffix: "\n",
  end: "<|im_end|>",
  assistantRole: "assistant",
  userRole: "user",
  stops: ["<|im_end|>", "<|im_start|>", "<|endoftext|>"],
};

/**
 * Phi-4-mini's, read out of `onnx-community/Phi-4-mini-instruct-ONNX`'s `chat_template.jinja`:
 * `{{ '<|' + role + '|>' + content + '<|end|>' }}`, and `<|assistant|>` as the generation prompt.
 * The stop list names the headers in full for the reason `stops` exists.
 */
export const PHI_MARKERS: TurnMarkers = {
  start: "<|",
  roleSuffix: "|>",
  end: "<|end|>",
  assistantRole: "assistant",
  userRole: "user",
  stops: ["<|end|>", "<|user|>", "<|assistant|>", "<|system|>", "<|endoftext|>"],
};

/**
 * Llama 3.x's, read out of `onnx-community/Llama-3.2-3B-Instruct-ONNX`'s `chat_template.jinja`:
 * `<|start_header_id|>role<|end_header_id|>\n\n … <|eot_id|>`. The template writes the BOS token
 * itself, which is why every caller of it passes `add_special_tokens: false`.
 */
export const LLAMA3_MARKERS: TurnMarkers = {
  start: "<|start_header_id|>",
  roleSuffix: "<|end_header_id|>\n\n",
  end: "<|eot_id|>",
  assistantRole: "assistant",
  userRole: "user",
  stops: ["<|eot_id|>", "<|eom_id|>", "<|start_header_id|>", "<|end_header_id|>", "<|end_of_text|>"],
};

/**
 * IBM Granite 4.0's, read out of `onnx-community/granite-4.0-1b-ONNX-web`'s own
 * `chat_template.jinja` on 2026-09-17 (byte-identical to the 350M repo's):
 * `<|start_of_role|>role<|end_of_role|>text<|end_of_text|>`, with `<|start_of_role|>assistant<|end_of_role|>`
 * as the generation prompt.
 *
 * READ FOR THE CUT AND FOR NOTHING ELSE, like the other three ONNX families: the row loads through
 * Transformers.js, so the REPO's template renders the turns. The three stops are the three strings
 * that can only mean a turn boundary: the end of a turn, the opening of the next one, and the close
 * of a role header, which cannot appear in an answer without a header having been opened.
 *
 * `<tool_call>` is deliberately NOT in the list. It is the model doing the thing it was asked to do;
 * `parseTaggedToolCalls` takes it out of the answer, and cutting the stream there would truncate the
 * call into unparseable JSON.
 */
export const GRANITE_MARKERS: TurnMarkers = {
  start: "<|start_of_role|>",
  roleSuffix: "<|end_of_role|>",
  end: "<|end_of_text|>",
  assistantRole: "assistant",
  userRole: "user",
  stops: ["<|end_of_text|>", "<|start_of_role|>", "<|end_of_role|>"],
};

/** Every family that has markers at all. `plain` is deliberately absent: it has none, and a lookup
 *  that misses is how an unknown family gets the honest answer rather than Gemma's tokens. */
export const FAMILY_MARKERS: Partial<Record<PromptFamily, TurnMarkers>> = {
  gemma: GEMMA_MARKERS,
  chatml: CHATML_MARKERS,
  phi: PHI_MARKERS,
  llama3: LLAMA3_MARKERS,
  granite: GRANITE_MARKERS,
};

/** What a stream must watch for in this family — every spelling, not only the two we write. */
export function turnStops(family: PromptFamily): string[] {
  const markers = FAMILY_MARKERS[family];
  if (!markers) return [];
  return markers.stops;
}

/**
 * How a tool result is written back to a model that has no `tool` role — which is all of them here.
 *
 * EXPORTED since 2026-09-11, for `transformers.ts`: that provider does not build a marked prompt at
 * all (the library's own `apply_chat_template` does that), but it faces the same two questions — what
 * a tool result reads as, and how an assistant turn that asked for a tool is replayed — and two
 * answers to those would be two wordings of the same transcript.
 */
export function toolTurnText(message: ChatMessage): string {
  const which = message.name ?? message.toolCallId ?? "tool";
  return `Result of ${which}:\n${message.content}`;
}

/** An assistant turn that asked for a tool is replayed as the JSON it wrote, so the transcript matches what the model produced. */
export function assistantTurnText(message: ChatMessage): string {
  if (!message.toolCalls?.length) return message.content;
  const calls = message.toolCalls.map((c) => JSON.stringify({ tool_call: { name: c.name, arguments: c.arguments ?? {} } })).join("\n");
  return message.content ? `${message.content}\n${calls}` : calls;
}

/** A piece of a prompt: text, or a picture that sits at this point in the transcript. */
export type PromptSegment = { kind: "text"; text: string } | { kind: "image"; image: ImagePart };

/** Adjacent text is one segment, so a prompt with no pictures is a list of exactly one. */
function mergeSegments(parts: PromptSegment[]): PromptSegment[] {
  const out: PromptSegment[] = [];
  for (const part of parts) {
    if (part.kind === "text" && !part.text) continue;
    const last = out[out.length - 1];
    if (part.kind === "text" && last?.kind === "text") out[out.length - 1] = { kind: "text", text: last.text + part.text };
    else out.push(part);
  }
  return out;
}

/**
 * The transcript in the family's turn format, ending with the OPEN model turn — the model is meant
 * to continue the string, so the last thing in it is the header of its own answer.
 */
function renderMarked(messages: ChatMessage[], markers: TurnMarkers): PromptSegment[] {
  // Every system turn is collected first: these formats have no system role to put them in, and a
  // system instruction placed after the first user turn is one the model reads late.
  const system = messages
    .filter((m) => m.role === "system")
    .map((m) => m.content)
    .filter(Boolean)
    .join("\n\n");
  const turns = messages.filter((m) => m.role !== "system");

  const out: PromptSegment[] = [];
  const header = (role: string): string => `${markers.start}${role}${markers.roleSuffix ?? "\n"}`;
  let systemPending = system;
  /**
   * THE INSTRUCTIONS TURN. A family with no system role gets the collected text as a user turn of
   * its own, acknowledged by a model turn, so the person's first message is a message and not the
   * tail of a wall of rules (the box at the top of this file). A conversation that is NOTHING but a
   * system prompt skips it: there is no first message to keep separate, and the fall-through below
   * still delivers the instructions as the one user turn.
   */
  if (markers.systemAsOwnTurn && systemPending && turns.length) {
    out.push({ kind: "text", text: `${header(markers.userRole)}${systemPending}${markers.end}\n` });
    out.push({ kind: "text", text: `${header(markers.assistantRole)}${SYSTEM_ACK}${markers.end}\n` });
    systemPending = "";
  }
  for (const message of turns) {
    const role = message.role === "assistant" ? markers.assistantRole : markers.userRole;
    let text = message.role === "assistant" ? assistantTurnText(message) : message.role === "tool" ? toolTurnText(message) : message.content;
    if (role === markers.userRole && systemPending) {
      text = `${systemPending}\n\n${text}`;
      systemPending = "";
    }
    out.push({ kind: "text", text: header(role) });
    for (const image of message.images ?? []) out.push({ kind: "image", image });
    out.push({ kind: "text", text: `${text}${markers.end}\n` });
  }
  // A conversation that is nothing but a system prompt still has to reach the model somehow.
  if (systemPending) out.push({ kind: "text", text: `${header(markers.userRole)}${systemPending}${markers.end}\n` });
  out.push({ kind: "text", text: header(markers.assistantRole) });
  return mergeSegments(out);
}

/** No markers at all: a labelled transcript. Wrong for Gemma, right for a model whose format we do not know. */
function renderPlain(messages: ChatMessage[]): PromptSegment[] {
  const label: Record<ChatMessage["role"], string> = { system: "System", user: "User", assistant: "Assistant", tool: "Tool" };
  const out: PromptSegment[] = [];
  for (const [i, m] of messages.entries()) {
    const text = m.role === "assistant" ? assistantTurnText(m) : m.role === "tool" ? toolTurnText(m) : m.content;
    if (i) out.push({ kind: "text", text: "\n\n" });
    out.push({ kind: "text", text: `${label[m.role]}: ` });
    for (const image of m.images ?? []) out.push({ kind: "image", image });
    out.push({ kind: "text", text });
  }
  out.push({ kind: "text", text: "\n\nAssistant:" });
  return mergeSegments(out);
}

export const PROMPT_SEGMENT_TEMPLATES: Record<PromptFamily, (messages: ChatMessage[]) => PromptSegment[]> = {
  gemma: (messages) => renderMarked(messages, GEMMA_MARKERS),
  chatml: (messages) => renderMarked(messages, CHATML_MARKERS),
  phi: (messages) => renderMarked(messages, PHI_MARKERS),
  llama3: (messages) => renderMarked(messages, LLAMA3_MARKERS),
  granite: (messages) => renderMarked(messages, GRANITE_MARKERS),
  plain: renderPlain,
};

export const PROMPT_TEMPLATES: Record<PromptFamily, (messages: ChatMessage[]) => string> = {
  gemma: (messages) => renderPrompt(messages, "gemma"),
  chatml: (messages) => renderPrompt(messages, "chatml"),
  phi: (messages) => renderPrompt(messages, "phi"),
  llama3: (messages) => renderPrompt(messages, "llama3"),
  granite: (messages) => renderPrompt(messages, "granite"),
  plain: (messages) => renderPrompt(messages, "plain"),
};

/**
 * The transcript in the family's format, cut at its pictures. Unknown families get `plain` rather
 * than Gemma's markers by accident.
 */
export function renderPromptSegments(messages: ChatMessage[], family: PromptFamily = "plain"): PromptSegment[] {
  return (PROMPT_SEGMENT_TEMPLATES[family] ?? renderPlain)(messages);
}

/**
 * The transcript as ONE STRING — for a task that takes no pictures.
 *
 * It drops the images through `withoutImages` first, which is what makes the drop audible: a
 * text-only caller that forgot to do it still gets the note in the prompt rather than a silently
 * picture-less turn (rule 3 of image-parts.ts). Calling it twice is harmless — the second call finds
 * nothing left to drop.
 */
export function renderPrompt(messages: ChatMessage[], family: PromptFamily = "plain"): string {
  const segments = renderPromptSegments(withoutImages(messages), family);
  return segments.map((s) => (s.kind === "text" ? s.text : "")).join("");
}

/**
 * What the model must not be allowed to say back to the runtime.
 *
 * A model that keeps generating past its own `<end_of_turn>` writes the next turn's header into the
 * answer; the provider cuts the text at the first marker rather than showing a person a transcript
 * of a conversation they did not have. The index is exported because a STREAM has to make the same
 * cut on a growing buffer, and a second implementation of it would be the one that disagrees.
 */
export function turnMarkerIndex(text: string, family: PromptFamily): number {
  const hits = turnStops(family)
    .map((stop) => text.indexOf(stop))
    .filter((i) => i !== -1);
  return hits.length ? Math.min(...hits) : -1;
}

/**
 * The longest stop string in this family, so a streamer knows how much of its tail could still be
 * half of one. Per family since 2026-09-11: `<|start_header_id|>` is five characters longer than
 * Gemma's longest, and a hold-back sized for Gemma would stream the first half of it to a reader.
 */
export function turnMarkerMaxLength(family: PromptFamily): number {
  return turnStops(family).reduce((n, stop) => Math.max(n, stop.length), 0);
}

/** Gemma's, kept as a constant because two providers already read it by that name. */
export const TURN_MARKER_MAX_LENGTH = turnMarkerMaxLength("gemma");

/**
 * The half-written marker at the very end, taken off.
 *
 * A cut at the EARLIEST whole marker still leaves the case where generation stopped in the middle of
 * one — `…the answer.<end_of_tu`, `…done<|im_`. The provider's stream holds back
 * `turnMarkerMaxLength - 1` characters for exactly this reason and then hands the WHOLE buffer to
 * `stopAtTurnEnd` at the end, so without this the held-back fragment is what a person reads.
 *
 * TWO CHARACTERS IS THE FLOOR. Every marker here opens `<` and one more character (`<|`, `</`,
 * `<e`, `<s`), so a one-character tail is an ordinary `<` — a prose `a < b` — and is left alone. A
 * two-character tail that is a prefix of nothing in the family is left alone too.
 */
export function stripTurnMarkerTail(text: string, family: PromptFamily): string {
  const stops = turnStops(family);
  if (!stops.length) return text;
  const longest = turnMarkerMaxLength(family);
  for (let take = Math.min(longest - 1, text.length); take >= 2; take--) {
    const tail = text.slice(text.length - take);
    if (stops.some((stop) => stop.length > take && stop.startsWith(tail))) return text.slice(0, text.length - take);
  }
  return text;
}

export function stopAtTurnEnd(text: string, family: PromptFamily): string {
  const at = turnMarkerIndex(text, family);
  const cut = at === -1 ? stripTurnMarkerTail(text, family) : text.slice(0, at);
  return cut.trimEnd();
}
