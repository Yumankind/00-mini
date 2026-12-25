/**
 * THE VISITOR'S YES FOR A BOOKING (§OB3b; `embed/src/overblast/confirm.ts`).
 *
 * Until 2026-10-15 `create_todo` and `edit_task` were denied on every call: the runtime asked the loader's
 * `askPermission`, which is `registry/send.ts`'s and answers for `send_to_owner` alone. These tests run the
 * REAL runtime (`brain-impl.ts::createBrain`) with the REAL workspace tools (`overblast/tools.ts`) over a
 * fake door, so what is asserted is the whole path a model's call takes: the call, the runtime's question,
 * the card the visitor presses, and the door — or no door at all.
 */

import { readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { afterEach, describe, expect, it } from "vitest";
import type { ChatChunk, ChatRequest, ChatResponse, ModelProvider } from "@00/agent-models";
import type { AgentEvent, Tool, ToolCall } from "@00/agent-runtime";
import { createBrain } from "../../embed/src/brain-impl.js";
import { buildWorkspaceTools, CONFIRM_WORKSPACE_TOOLS, type WorkspaceToolSpec } from "../../embed/src/overblast/tools.js";
import { askWorkspaceCall, confirmCopy, DETAIL_MAX, isWorkspaceConfirmTool } from "../../embed/src/overblast/confirm.js";
import type { WorkspaceDoor } from "../../embed/src/overblast/wire.js";
import { createOwnerOutbox } from "../../embed/src/registry/send.js";
import { REPORT_TOOL, setPageReporter } from "../../embed/src/report/meet.js";
import { reportProblemTool } from "../../embed/src/report/tool.js";

const HERE = dirname(fileURLToPath(import.meta.url));
const BASE = "https://registry.test/infinite";
const APP = "iaa_shop_1234";
const DOOR_ROOT = `${BASE}/apps/${APP}/overblast`;

/** The door, faked: every request is kept, and the two task doors answer as the worker does. */
function fakeDoor(): { door: WorkspaceDoor; posted: { path: string; body: Record<string, unknown> }[] } {
  const posted: { path: string; body: Record<string, unknown> }[] = [];
  const fetchImpl = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const path = String(input).slice(DOOR_ROOT.length);
    posted.push({ path, body: typeof init?.body === "string" ? (JSON.parse(init.body) as Record<string, unknown>) : {} });
    const body = path === "/tools/create_todo" ? { todo: { id: "tsk_1", title: "Haircut" } } : { task: { id: "tsk_1", title: "Haircut, Saturday" } };
    return new Response(JSON.stringify(body), { status: 200, headers: { "content-type": "application/json" } });
  }) as typeof fetch;
  return {
    posted,
    door: {
      base: BASE,
      appId: APP,
      fetchImpl,
      sign: async () => ({
        "X-Infinite-App": APP,
        "X-Infinite-Device": "iad_this_browser",
        "X-Infinite-Timestamp": "1789000000",
        "X-Infinite-Nonce": "nonce0000000000000000",
        "X-Infinite-Signature": "sig",
      }),
    },
  };
}

/** As `GET …/overblast/tools` publishes them. */
const SPECS: WorkspaceToolSpec[] = [
  { name: "create_todo", kind: "tasks", description: "File the customer's booking, order or request.", parameters: { type: "object", properties: {} } },
  { name: "edit_task", kind: "tasks", description: "Change one of this customer's own requests.", parameters: { type: "object", properties: {} } },
  { name: "get_tasks", kind: "tasks", description: "Look up what this customer asked for.", parameters: { type: "object", properties: {} } },
];

/** A model that makes the given calls, one per turn, then says something. */
function callingProvider(calls: ToolCall[]): ModelProvider & { seen: ChatRequest[] } {
  const seen: ChatRequest[] = [];
  const turns: ChatResponse[] = [
    ...calls.map((call) => ({ message: { role: "assistant" as const, content: "", toolCalls: [call] }, finishReason: "tool_calls" as const })),
    { message: { role: "assistant", content: "Done." }, finishReason: "stop" },
  ];
  let turn = 0;
  return {
    id: "test",
    seen,
    async models() {
      return [{ id: "test", label: "Test", class: "small", local: true, supportsTools: true }];
    },
    async chat(req) {
      seen.push(req);
      return turns[Math.min(turn++, turns.length - 1)]!;
    },
    async *stream(req): AsyncIterable<ChatChunk> {
      yield { type: "done", response: await this.chat(req) };
    },
    async readiness() {
      return { ready: true };
    },
  };
}

/** What was FILED: the reads the question is written from (`about.ts`) file nothing. */
const filed = (posted: { path: string }[]): string[] => posted.map((p) => p.path).filter((p) => !p.startsWith("/tools/get_task") && p !== "/tools/list_menu_items" && !p.startsWith("/visitor/"));

/** What the model read back for each call, by id. */
function toolResults(provider: { seen: ChatRequest[] }): Record<string, string> {
  const out: Record<string, string> = {};
  for (const message of provider.seen.at(-1)!.messages) {
    if (message.role === "tool" && message.toolCallId) out[message.toolCallId] = String(message.content);
  }
  return out;
}

interface Run {
  asked: { question: string; detail: string }[];
  loaderAsked: string[];
  posted: { path: string; body: Record<string, unknown> }[];
  results: Record<string, string>;
  events: AgentEvent[];
}

async function run(calls: ToolCall[], opts: { press?: boolean | ((n: number) => boolean); confirm?: false; extra?: Tool[] } = {}): Promise<Run> {
  const { door, posted } = fakeDoor();
  const asked: { question: string; detail: string }[] = [];
  const loaderAsked: string[] = [];
  const events: AgentEvent[] = [];
  const provider = callingProvider(calls);
  const press = opts.press ?? true;
  // The loader's own `askPermission`, exactly: the outbox's, which says no to anything but `send_to_owner`.
  const outbox = createOwnerOutbox({ post: async () => ({ ok: true, mid: "iam_1", createdAt: "t0" }), confirm: async () => true });
  const brain = createBrain({
    provider,
    tools: [...buildWorkspaceTools(SPECS, { door, knowledge: false, tasks: true }), ...(opts.extra ?? [])],
    systemContext: () => "",
    origin: "https://shop.example",
    askPermission: (req) => {
      loaderAsked.push(req.name);
      return outbox.askPermission(req);
    },
    ...(opts.confirm === false
      ? {}
      : {
          confirm: async (question: string, detail: string) => {
            asked.push({ question, detail });
            return typeof press === "function" ? press(asked.length) : press;
          },
        }),
    onEvent: (event) => events.push(event),
  });
  await brain.ask("book me in");
  return { asked, loaderAsked, posted, results: toolResults(provider), events };
}

const call = (id: string, name: string, args: Record<string, unknown>): ToolCall => ({ id, name, arguments: args });

afterEach(() => setPageReporter(null));

describe("what the card says", () => {
  it("shows a request in the visitor's words, the form's answers and the email it comes back to", () => {
    const copy = confirmCopy("create_todo", {
      template_id: "tpl_haircut",
      title: "Haircut",
      description: "Short  on the sides",
      template_data: { f_1: "Ana", f_2: ["Fade", "Beard"], f_3: { asset: "Chair 2" }, f_4: true },
      email: "ana@example.com",
    })!;
    expect(copy.question).toBe("Send this request to the team?");
    expect(copy.detail).toBe("Haircut · Short on the sides · Ana · Fade · Beard · Chair 2 · ana@example.com");
    // Field ids mean nothing to a visitor and are never on the card.
    expect(copy.detail).not.toContain("f_1");
  });

  it("names an order as one, with how many items it holds", () => {
    const copy = confirmCopy("create_todo", { pricing_items: [{ catalogItemId: "ci_1", quantity: 2 }, { catalogItemId: "ci_2" }] })!;
    expect(copy).toEqual({ question: "Send this order to the team?", detail: "2 items" });
  });

  it("asks about a change as a change", () => {
    expect(confirmCopy("edit_task", { task_id: "tsk_1", title: "Haircut, Saturday" })).toEqual({ question: "Send this change to the team?", detail: "Haircut, Saturday" });
  });

  it("has nothing to say for a call with nothing to show, or for a tool that is not asked about", () => {
    expect(confirmCopy("create_todo", { template_id: "tpl_haircut" })).toBeNull();
    expect(confirmCopy("edit_task", { task_id: "tsk_1" })).toBeNull();
    expect(confirmCopy("get_tasks", { title: "x" })).toBeNull();
    expect(confirmCopy("send_to_owner", { text: "x" })).toBeNull();
  });

  it("clips a long request to a glance", () => {
    const copy = confirmCopy("create_todo", { title: "x".repeat(1000) })!;
    expect(copy.detail.length).toBe(DETAIL_MAX);
    expect(copy.detail.endsWith("…")).toBe(true);
  });

  it("asks about exactly the tools that file something, and the tools agree", () => {
    expect([...CONFIRM_WORKSPACE_TOOLS]).toEqual(["create_todo", "edit_task", "request_task_edit"]);
    expect(isWorkspaceConfirmTool("get_tasks")).toBe(false);
    const { door } = fakeDoor();
    const tiers = Object.fromEntries(buildWorkspaceTools(SPECS, { door, knowledge: false, tasks: true }).map((t) => [t.schema.name, t.tier]));
    expect(tiers).toEqual({ create_todo: "confirm", edit_task: "confirm", get_tasks: "safe" });
  });

  it("is a no with nothing to ask with, and a no when the panel throws", async () => {
    expect(await askWorkspaceCall({ name: "create_todo", args: { title: "Haircut" } }, undefined)).toEqual({ allowed: false });
    expect(await askWorkspaceCall({ name: "create_todo", args: { title: "Haircut" } }, async () => Promise.reject(new Error("gone")))).toEqual({ allowed: false });
  });
});

describe("create_todo and edit_task reach the visitor's card (the runtime, end to end)", () => {
  it("create_todo: the card is asked with the request on it, and the press files it", async () => {
    const r = await run([call("c1", "create_todo", { title: "Haircut", description: "Friday at 10" })]);
    expect(r.asked).toEqual([{ question: "Send this request to the team?", detail: "Haircut · Friday at 10" }]);
    // The loader's door, which says no to everything but `send_to_owner`, is never asked for it.
    expect(r.loaderAsked).toEqual([]);
    expect(r.posted.map((p) => p.path)).toEqual(["/tools/create_todo"]);
    expect(r.posted[0]!.body).toEqual({ title: "Haircut", description: "Friday at 10" });
    expect(JSON.parse(r.results.c1!).todo.id).toBe("tsk_1");
    const answered = r.events.find((e) => e.type === "permission_answered");
    expect(answered).toMatchObject({ allowed: true });
  });

  it("edit_task: the same card, worded as a change, and the press sends it", async () => {
    const r = await run([call("e1", "edit_task", { task_id: "tsk_1", title: "Haircut, Saturday" })]);
    expect(r.asked).toEqual([{ question: "Send this change to the team?", detail: "Haircut, Saturday" }]);
    expect(filed(r.posted)).toEqual(["/tools/edit_task"]);
  });

  it("asks again for a second filing: a yes is never remembered", async () => {
    const r = await run([call("c1", "create_todo", { title: "Haircut" }), call("c2", "create_todo", { title: "Beard trim" })]);
    expect(r.asked.map((a) => a.detail)).toEqual(["Haircut", "Beard trim"]);
    expect(r.posted).toHaveLength(2);
  });
});

describe("nothing is filed without the press", () => {
  it("Not now files nothing, and the model is told the visitor said no", async () => {
    const r = await run([call("c1", "create_todo", { title: "Haircut" })], { press: false });
    expect(r.asked).toHaveLength(1);
    expect(r.posted).toEqual([]);
    expect(r.results.c1).toMatch(/^Denied: the person did not allow create_todo/);
  });

  it("only the pressed one of two is filed", async () => {
    const r = await run([call("c1", "create_todo", { title: "Haircut" }), call("e1", "edit_task", { task_id: "tsk_1", title: "Saturday" })], {
      press: (n) => n === 2,
    });
    expect(filed(r.posted)).toEqual(["/tools/edit_task"]);
  });

  it("a brain with no panel to ask with refuses, and never runs the tool", async () => {
    const r = await run([call("c1", "create_todo", { title: "Haircut" })], { confirm: false });
    expect(r.posted).toEqual([]);
    expect(r.results.c1).toMatch(/^Denied/);
  });

  it("a call with nothing to show the visitor is refused without asking", async () => {
    const r = await run([call("c1", "create_todo", { template_id: "tpl_haircut" })]);
    expect(r.asked).toEqual([]);
    expect(filed(r.posted)).toEqual([]);
    expect(r.results.c1).toMatch(/^Denied/);
  });

  it("the reads still run unasked", async () => {
    const r = await run([call("g1", "get_tasks", {})]);
    expect(r.asked).toEqual([]);
    expect(r.loaderAsked).toEqual([]);
    expect(r.posted.map((p) => p.path)).toEqual(["/tools/get_tasks"]);
  });
});

describe("the denials that stay", () => {
  it("registry/send.ts still says no to every name that is not send_to_owner, these included", async () => {
    const outbox = createOwnerOutbox({ post: async () => ({ ok: true, mid: "iam_1", createdAt: "t0" }), confirm: async () => true });
    expect(await outbox.askPermission({ name: "create_todo", args: { title: "x" } })).toEqual({ allowed: false });
    expect(await outbox.askPermission({ name: "edit_task", args: { task_id: "t", title: "x" } })).toEqual({ allowed: false });
  });

  it("any other confirm tool still goes to the loader's door, and is refused there", async () => {
    let ran = false;
    const other: Tool = {
      schema: { name: "page_fill", description: "fill", parameters: { type: "object", properties: {} } },
      tier: "confirm",
      async run() {
        ran = true;
        return { output: "filled" };
      },
    };
    const r = await run([call("p1", "page_fill", { title: "x" })], { extra: [other] });
    expect(r.loaderAsked).toEqual(["page_fill"]);
    expect(r.asked, "the workspace card is for the workspace's tools only").toEqual([]);
    expect(ran).toBe(false);
  });

  it("send_to_owner is still the loader's to ask, on its own question", async () => {
    const sent: string[] = [];
    const toOwner: Tool = {
      schema: { name: "send_to_owner", description: "send", parameters: { type: "object", properties: {} } },
      tier: "confirm",
      async run(args) {
        sent.push(String(args.text));
        return { output: "Sent." };
      },
    };
    const r = await run([call("s1", "send_to_owner", { kind: "message", text: "call me back" })], { extra: [toOwner] });
    expect(r.loaderAsked).toEqual(["send_to_owner"]);
    expect(r.asked).toEqual([]);
    expect(sent).toEqual(["call me back"]);
  });
});

describe("report_problem is unchanged", () => {
  it("is allowed at the runtime's gate and asked by its own card, not by the confirm or the loader", async () => {
    const cards: string[] = [];
    const filed: string[] = [];
    const tool = reportProblemTool({
      capabilities: () => ({ available: true, source: "embed", picker: false, screenshot: false, shake: false, pointer: "fine" }),
      library: () => null,
      card: async (req) => {
        cards.push(req.summary);
        return { send: true, message: req.summary, element: null, pick: false };
      },
      fileOwn: async (input) => {
        filed.push(input.message);
        return { filed: true, reference: "R-1042" };
      },
      onFiled: () => {},
    });
    setPageReporter({ tool: () => tool, line: () => "", takeFiled: () => null });
    const r = await run([call("r1", REPORT_TOOL, { summary: "The total does not update" })]);
    expect(cards).toEqual(["The total does not update"]);
    expect(filed).toEqual(["The total does not update"]);
    expect(r.asked).toEqual([]);
    expect(r.loaderAsked).toEqual([]);
    expect(JSON.parse(r.results.r1!)).toEqual({ filed: true, reference: "R-1042" });
  });
});

describe("the loader lends the panel's confirm to every brain it builds", () => {
  it("passes it to the workspace brain and to a downloaded one, beside the outbox", () => {
    const loader = readFileSync(resolve(HERE, "../../embed/src/loader.ts"), "utf8");
    // The outbox's own confirm, and one per `createBrain` call: a brain built without it refuses every booking.
    const brains = loader.match(/createBrain\(\{/g) ?? [];
    expect(brains.length).toBeGreaterThan(0);
    expect((loader.match(/confirm: visitorConfirm,/g) ?? []).length).toBe(brains.length + 1);
  });
});
