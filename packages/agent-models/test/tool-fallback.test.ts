/**
 * The fallback is a heuristic over what a small model actually writes, so what it is tested against
 * is the set of shapes small models actually write: the one the prompt teaches, the fenced block
 * half of them produce anyway, and the Hermes wrapper the rest imitate. Shared by both local
 * brains (WebLLM's small models and every LiteRT model), which is why it is tested on its own.
 */
import { describe, expect, it } from "vitest";
import { FALLBACK_DESC_MAX, fallbackToolPrompt, parseFallbackToolCalls, parseTaggedToolCalls, toolSignature } from "../src/tool-fallback.js";
import type { ToolSchema } from "../src/types.js";

// ── The fallback ────────────────────────────────────────────────────────────────────────────────

describe("the prompt-based tool fallback", () => {
  it("teaches exactly one shape, and names the tools", () => {
    const prompt = fallbackToolPrompt([{ name: "read", description: "read a file", parameters: { type: "object" } }]);
    expect(prompt).toContain('{"tool_call": {"name": "<name>", "arguments": {<args>}}}');
    expect(prompt).toContain("read() — read a file");
  });
});

// ── The compact signatures (2026-09-11) ─────────────────────────────────────────────────────────

/** A tool set shaped like the runtime's own: the schemas whose raw dump caused the regression. */
const SET: ToolSchema[] = [
  {
    name: "read",
    description: "Read a file's contents. Images are attached for you to look at, and output is truncated.",
    parameters: {
      type: "object",
      properties: {
        path: { type: "string", description: "Path to the file to read (relative or absolute)" },
        offset: { type: "number", description: "Line number to start reading from (1-indexed)" },
        limit: { type: "number", description: "Maximum number of lines to read" },
      },
      required: ["path"],
    },
  },
  {
    name: "edit",
    description: "Edit a file by exact text replacement.",
    parameters: {
      type: "object",
      properties: {
        path: { type: "string" },
        edits: { type: "array", items: { type: "object", properties: { oldText: { type: "string" } } } },
      },
      required: ["path", "edits"],
    },
  },
  {
    name: "grep",
    description: "Search file contents for a pattern.",
    parameters: {
      type: "object",
      properties: {
        pattern: { type: "string" },
        path: { type: "string" },
        glob: { type: "string" },
        ignoreCase: { type: "boolean" },
        literal: { type: "boolean" },
        context: { type: "number" },
      },
      required: ["pattern"],
    },
  },
  { name: "list_secrets", description: "List the NAMES of your operator's vault secrets.", parameters: { type: "object", properties: {} } },
];

describe("compact tool signatures", () => {
  it("writes one line per tool: name, argument names and types, optionality, one clause", () => {
    expect(toolSignature(SET[0])).toBe("read(path: string, offset?: number, limit?: number) — Read a file's contents.");
    expect(toolSignature(SET[3])).toBe("list_secrets() — List the NAMES of your operator's vault secrets.");
  });

  it("names an array by what it holds, and stops naming arguments after the fourth", () => {
    expect(toolSignature(SET[1])).toContain("edits: object[]");
    // grep has six; the line ends in `…` rather than growing.
    expect(toolSignature(SET[2])).toBe("grep(pattern: string, path?: string, glob?: string, ignoreCase?: boolean, …) — Search file contents for a pattern.");
  });

  it("keeps the first sentence only, and caps even that", () => {
    const long = { name: "x", description: `${"a".repeat(200)}. And a second sentence.`, parameters: {} };
    const line = toolSignature(long);
    expect(line).toContain("…");
    expect(line.length).toBeLessThanOrEqual(`x() — `.length + FALLBACK_DESC_MAX);
    // A description with no full stop at all is still capped rather than dumped whole.
    expect(toolSignature({ name: "y", description: "b".repeat(200), parameters: {} }).length).toBeLessThanOrEqual(`y() — `.length + FALLBACK_DESC_MAX);
  });

  it("survives a schema that is not one: no properties, no types, an enum, a union", () => {
    expect(toolSignature({ name: "n", description: "", parameters: {} })).toBe("n()");
    expect(toolSignature({ name: "n", description: "", parameters: "nonsense" as unknown as Record<string, unknown> })).toBe("n()");
    const odd: ToolSchema = {
      name: "odd",
      description: "",
      parameters: {
        type: "object",
        properties: { a: { enum: ["x", "y"] }, b: { type: ["string", "null"] }, c: {}, d: { type: "array" } },
        required: ["a", 7],
      },
    };
    expect(toolSignature(odd)).toBe("odd(a: enum, b?: string|null, c?: any, d?: array)");
  });

  it("is DRASTICALLY smaller than the schema dump it replaced — the whole point", () => {
    const compact = fallbackToolPrompt(SET);
    const dumped = fallbackToolPrompt(SET, { schemas: true });
    expect(compact.length).toBeLessThan(dumped.length / 2);
    // The dump is still exactly what it always was, for a model with the context to spend on it.
    expect(dumped).toContain('arguments schema: {"type":"object"');
  });
});

describe("parsing what the model writes back", () => {
  it("parses the shape it asked for and removes it from the prose", () => {
    const { text, calls } = parseFallbackToolCalls('Sure.\n{"tool_call": {"name": "read", "arguments": {"path": "AGENTS.md"}}}');
    expect(calls).toEqual([{ id: "call_0", name: "read", arguments: { path: "AGENTS.md" } }]);
    expect(text).toBe("Sure.");
  });

  it("parses a fenced block, which is what half of these models produce anyway", () => {
    const { text, calls } = parseFallbackToolCalls('```json\n{"name": "ls", "arguments": {"path": "."}}\n```');
    expect(calls).toEqual([{ id: "call_0", name: "ls", arguments: { path: "." } }]);
    expect(text).toBe("");
  });

  it("parses the Hermes <tool_call> wrapper", () => {
    const { calls } = parseFallbackToolCalls('<tool_call>{"name": "grep", "arguments": {"pattern": "TODO"}}</tool_call>');
    expect(calls).toEqual([{ id: "call_0", name: "grep", arguments: { pattern: "TODO" } }]);
  });

  it("takes `parameters` and a stringified argument object too", () => {
    expect(parseFallbackToolCalls('{"name":"a","parameters":{"x":1}}').calls[0]?.arguments).toEqual({ x: 1 });
    expect(parseFallbackToolCalls('{"tool_call":{"name":"a","arguments":"{\\"x\\":2}"}}').calls[0]?.arguments).toEqual({ x: 2 });
  });

  it("leaves an ordinary answer alone, braces and all", () => {
    const answer = 'The config is {"a": 1} and that is all.';
    expect(parseFallbackToolCalls(answer)).toEqual({ text: answer, calls: [] });
  });

  it("is not fooled by a brace inside a quoted string", () => {
    const { calls } = parseFallbackToolCalls('{"tool_call":{"name":"write","arguments":{"text":"a } b"}}}');
    expect(calls[0]?.arguments).toEqual({ text: "a } b" });
  });

  it("survives unbalanced and unparseable JSON without throwing", () => {
    expect(parseFallbackToolCalls("{{{").calls).toEqual([]);
    expect(parseFallbackToolCalls("}}}").calls).toEqual([]);
    expect(parseFallbackToolCalls("{not json}").calls).toEqual([]);
  });

  it("finds more than one call and numbers them", () => {
    const { calls } = parseFallbackToolCalls('{"name":"a","arguments":{}}\n{"name":"b","arguments":{}}');
    expect(calls.map((c) => c.id)).toEqual(["call_0", "call_1"]);
  });
});

describe("a model that repeats itself (2026-09-11)", () => {
  it("runs one call for twelve identical spellings in one message, and consumes all twelve from the text", () => {
    const one = '{"tool_call": {"name": "remember", "arguments": {"note": "Waiting for the path."}}}';
    const raw = `Okay, I will wait.\n${Array.from({ length: 12 }, () => one).join("\n")}\nDone.`;
    const parsed = parseFallbackToolCalls(raw);
    expect(parsed.calls).toHaveLength(1);
    expect(parsed.calls[0]).toMatchObject({ name: "remember", arguments: { note: "Waiting for the path." } });
    expect(parsed.text).toBe("Okay, I will wait.\n\nDone.");
  });

  it("keeps two calls that differ in arguments, whatever the key order", () => {
    const raw = [
      '{"tool_call": {"name": "read", "arguments": {"path": "a.md", "limit": 5}}}',
      '{"tool_call": {"name": "read", "arguments": {"limit": 5, "path": "a.md"}}}',
      '{"tool_call": {"name": "read", "arguments": {"path": "b.md"}}}',
    ].join("\n");
    expect(parseFallbackToolCalls(raw).calls.map((c) => c.arguments.path)).toEqual(["a.md", "b.md"]);
  });
});

describe("a stray quote in the prose before a call", () => {
  it("does not swallow the object that follows it", () => {
    // Gemma 4 E4B, 2026-09-17: the sentence before every call ended with `."` and the whole call
    // went unparsed, so the person read raw JSON and nothing ran.
    const raw =
      'First, I\'ll write to USER.md."\n{"tool_call": {"name": "write", "arguments": {"path": "USER.md", "content": "# User\\n\\nSam"}}}';
    const { text, calls } = parseFallbackToolCalls(raw);
    expect(calls.map((c) => [c.name, c.arguments])).toEqual([["write", { path: "USER.md", content: "# User\n\nSam" }]]);
    expect(text).toBe('First, I\'ll write to USER.md."');
  });

  it("still keeps a brace inside a JSON string from opening a second object", () => {
    const raw = '{"tool_call": {"name": "write", "arguments": {"path": "a.json", "content": "{\\"k\\": 1}"}}}';
    const { calls } = parseFallbackToolCalls(raw);
    expect(calls).toHaveLength(1);
    expect(calls[0]!.arguments).toEqual({ path: "a.json", content: '{"k": 1}' });
  });
});

// ── The native parser (2026-09-17) ──────────────────────────────────────────────────────────────

/**
 * WHAT A GRANITE ANSWER LOOKS LIKE, and why this is a different parser from the one above.
 *
 * The sample is the shape `onnx-community/granite-4.0-1b-ONNX-web`'s own `chat_template.jinja`
 * teaches the model: the declarations go in as `tools` and the call comes back inside a
 * `<tool_call>` tag. The fallback parser would find this JSON too, because it finds JSON anywhere,
 * and that is exactly the reason to have both: the native one takes ONLY what is inside the tag, so
 * a model that quotes a JSON object in its prose is not read as having called something.
 */
const GRANITE_ANSWER = [
  "I will write the identity file now.",
  "<tool_call>",
  '{"name": "write", "arguments": {"path": "AGENT.md", "content": "# 00\\nI am your agent."}}',
  "</tool_call>",
].join("\n");

describe("the native `<tool_call>` parser", () => {
  it("reads the call Granite's own template asks for, and leaves the prose behind", () => {
    const parsed = parseTaggedToolCalls(GRANITE_ANSWER);
    expect(parsed.calls).toHaveLength(1);
    expect(parsed.calls[0]).toMatchObject({
      id: "call_0",
      name: "write",
      arguments: { path: "AGENT.md", content: "# 00\nI am your agent." },
    });
    expect(parsed.text).toBe("I will write the identity file now.");
  });

  it("takes a call whose closing tag never came, because `max_new_tokens` cuts wherever it lands", () => {
    const cut = '<tool_call>\n{"name": "read", "arguments": {"path": "AGENT.md"}}';
    expect(parseTaggedToolCalls(cut).calls.map((c) => c.name)).toEqual(["read"]);
  });

  it("reads TWO calls in one answer, and numbers them", () => {
    const raw = [
      '<tool_call>\n{"name": "read", "arguments": {"path": "a.md"}}\n</tool_call>',
      '<tool_call>\n{"name": "read", "arguments": {"path": "b.md"}}\n</tool_call>',
    ].join("\n");
    const parsed = parseTaggedToolCalls(raw);
    expect(parsed.calls.map((c) => c.id)).toEqual(["call_0", "call_1"]);
    expect(parsed.calls.map((c) => c.arguments.path)).toEqual(["a.md", "b.md"]);
  });

  it("runs one call for a repeated spelling, as the fallback does", () => {
    const one = '<tool_call>\n{"name": "remember", "arguments": {"note": "hi"}}\n</tool_call>';
    expect(parseTaggedToolCalls(`${one}\n${one}`).calls).toHaveLength(1);
  });

  it("takes JSON only from inside the tag: an object in the prose is prose", () => {
    const raw = 'A config looks like {"name": "write", "arguments": {}} in the docs.';
    expect(parseTaggedToolCalls(raw).calls).toEqual([]);
    // The same string through the fallback IS a call, which is the difference between the two roads.
    expect(parseFallbackToolCalls(raw).calls.map((c) => c.name)).toEqual(["write"]);
  });

  it("leaves a tag with nothing parseable in it exactly where it was", () => {
    const raw = "<tool_call>not json</tool_call>";
    expect(parseTaggedToolCalls(raw)).toEqual({ text: raw, calls: [] });
  });
});
