/**
 * THE FOUR DOORS OF A LINKED WORKSPACE.
 *
 * The one thing that is asserted by ABSENCE, and matters most: the workspace's persona. It is
 * injected by the worker after the client's own first system message and no route sends it back, so
 * nothing the embed builds, signs or shows may contain a line of it.
 */

import { describe, expect, it, vi } from "vitest";
import { openWorkspace } from "../../embed/src/overblast/session.js";
import { createOverblastEmbedProvider, OVERBLAST_PROVIDER_ID, refusalIsFinal } from "../../embed/src/overblast/provider.js";
import { buildWorkspaceTools, fetchWorkspaceTools, toToolSpec, workspacePromptLine } from "../../embed/src/overblast/tools.js";
import { createTranscriptPoster, createTurnJoiner, newTurnId } from "../../embed/src/overblast/transcript.js";
import { asRefusal, callDoor, doorUrl, refusalSentence, workspaceRefusalLine, type WorkspaceDoor } from "../../embed/src/overblast/wire.js";
import { UNLINKED_CARD, personAnsweringLine, workspaceWanted } from "../../embed/src/overblast/seam.js";
import { DEFAULT_CAPABILITIES, validateSiteConfig } from "../../embed/src/site-config.js";
import { createReplyPoller } from "../../embed/src/registry/poll.js";
import type { MessagesResult, OverblastCard } from "../../embed/src/registry/client.js";

const BASE = "https://registry.test/infinite";
const APP = "iaa_shop_1234";
const DOOR_ROOT = `${BASE}/apps/${APP}/overblast`;

/** The five headers the worker's `signed-request.ts` wants. A fake signer answers them verbatim. */
const HEADERS = {
  "X-Infinite-App": APP,
  "X-Infinite-Device": "iad_this_browser",
  "X-Infinite-Timestamp": "1789000000",
  "X-Infinite-Nonce": "nonce0000000000000000",
  "X-Infinite-Signature": "sig",
};

interface Call {
  method: string;
  url: string;
  body: string | null;
  headers: Record<string, string>;
}

interface Wired {
  door: WorkspaceDoor;
  calls: Call[];
  refusals: { door: string; code: string; sentence: string }[];
}

type Answer = { status: number; body?: unknown; text?: string; headers?: Record<string, string> };

function wire(routes: Record<string, Answer>, opts: { signed?: boolean } = {}): Wired {
  const calls: Call[] = [];
  const fetchImpl = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input);
    const method = (init?.method ?? "GET").toUpperCase();
    calls.push({
      method,
      url,
      body: typeof init?.body === "string" ? init.body : null,
      headers: { ...((init?.headers as Record<string, string> | undefined) ?? {}) },
    });
    const route = routes[`${method} ${url.slice(DOOR_ROOT.length)}`];
    if (!route) return new Response(JSON.stringify({ code: "not_found" }), { status: 404, headers: { "content-type": "application/json" } });
    if (route.status === 204) return new Response(null, { status: 204 });
    const body = route.text ?? (route.body === undefined ? "" : JSON.stringify(route.body));
    return new Response(body, { status: route.status, headers: { "content-type": "application/json", ...route.headers } });
  }) as typeof fetch;
  return {
    calls,
    refusals: [],
    door: {
      base: BASE,
      appId: APP,
      fetchImpl,
      sign: async () => (opts.signed === false ? null : { ...HEADERS }),
    },
  };
}

const linkedCard: OverblastCard = { linked: true, workspaceName: "Studio Vela", brain: true, knowledge: true, tasks: true, visitor: true, humanCheck: null };

describe("the door itself", () => {
  it("builds every url under /infinite/apps/:id/overblast and names no workspace", () => {
    expect(doorUrl({ base: BASE, appId: APP }, "/v1")).toBe(`${DOOR_ROOT}/v1`);
    expect(doorUrl({ base: BASE, appId: APP }, "/transcript")).toBe(`${DOOR_ROOT}/transcript`);
    // §OB1: the card never carries the workspace's cid, and no url the embed builds could use one.
    expect(doorUrl({ base: BASE, appId: APP }, "/tools")).not.toContain("social");
  });

  it("signs the exact bytes it sends, and sends the five headers", async () => {
    const w = wire({ "POST /tools/read_business_info": { status: 200, body: { info: "Open 9 to 5" } } });
    const signed: { method: string; url: string; body: string }[] = [];
    w.door.sign = async (input) => {
      signed.push(input);
      return { ...HEADERS };
    };
    const answer = await callDoor(w.door, "POST", "/tools/read_business_info", { section: "hours" });
    expect(answer.status).toBe(200);
    expect(w.calls[0]!.headers["X-Infinite-Signature"]).toBe("sig");
    // The signature is over the bytes that went, never over a second serialisation of the object.
    expect(signed[0]!.body).toBe(w.calls[0]!.body);
    expect(signed[0]!.url).toBe(`${DOOR_ROOT}/tools/read_business_info`);
    expect(w.calls[0]!.body).toBe(JSON.stringify({ section: "hours" }));
  });

  it("does not send at all from a browser with no device", async () => {
    const w = wire({}, { signed: false });
    const answer = await callDoor(w.door, "POST", "/transcript", { turnId: "x" });
    expect(answer.status).toBe(0);
    expect(answer.body.code).toBe("not_registered");
    expect(w.calls).toEqual([]);
  });

  it("an order the price list cannot price says it was not sent and where to go, in the embed's words", () => {
    // The visitor doors answer {error, code: 'PRICING', pricing: 'mixed_currency' | 'no_currency'}.
    for (const pricing of ["mixed_currency", "no_currency"]) {
      const said = refusalSentence({
        status: 400,
        body: { code: "PRICING", pricing, error: "Some items in this order are priced in another currency." },
      });
      expect(said).toContain("was not sent");
      expect(said).toContain("in the chat");
      expect(said).not.toContain("another currency");
      expect(said).not.toContain("this site's own pages");
    }
  });

  it("has a sentence for every cap §OB2 and §OB3b name, and each says the site still answers", () => {
    for (const code of ["rate_limited", "device_daily_cap", "app_daily_cap", "device_task_cap", "credits_exhausted", "link_revoked"]) {
      expect(workspaceRefusalLine(code), code).toBeTruthy();
    }
    // The two daily caps are one fact to the person reading them, so they share a line.
    expect(workspaceRefusalLine("device_daily_cap")).toBe(workspaceRefusalLine("app_daily_cap"));
    expect(workspaceRefusalLine("app_daily_cap")).toContain("as much as it does in a day");
    // And every way a workspace can be quiet ends on the half that matters: the site still answers.
    for (const code of ["credits_exhausted", "spend_locked", "brain_paused", "not_registered"]) {
      expect(workspaceRefusalLine(code), code).toContain("this site's own pages");
    }
    // A code this build has never heard of is the quiet line, NEVER the worker's own words (2026-09-27:
    // "AI processing in the EU region is not available right now" reached a visitor that way).
    expect(refusalSentence({ status: 418, body: { code: "teapot", error: "This worker is a teapot." } })).toContain("this site's own pages");
    expect(refusalSentence({ status: 500, body: {} })).toContain("this site's own pages");
    for (const code of ["region_unavailable", "region_refused", "region_unreadable", "model_not_in_region", "region_not_supported"]) {
      expect(workspaceRefusalLine(code), code).toContain("this site's own pages");
      expect(refusalSentence({ status: 503, body: { code, error: "AI processing in the EU region is not available right now" } })).not.toMatch(/region|EU/);
    }
  });

  it("reads the code out of both shapes the worker answers with, and names the door", () => {
    expect(asRefusal({ status: 429, body: { code: "device_daily_cap" } }, "brain").code).toBe("device_daily_cap");
    // The brain door answers OpenAI-shaped: `{ error: { message, code } }` with the code beside it.
    expect(asRefusal({ status: 402, body: { error: { message: "no", code: "credits_exhausted" } } }, "brain").code).toBe("credits_exhausted");
    expect(asRefusal({ status: 0, body: {} }, "transcript")).toMatchObject({ door: "transcript", code: "network" });
  });
});

describe("the brain door", () => {
  const completion = {
    model: "managed",
    choices: [{ message: { role: "assistant", content: "The password is changed under Account." }, finish_reason: "stop" }],
    usage: { prompt_tokens: 20, completion_tokens: 8, cost: 0.0002 },
  };

  it("posts an OpenAI-compatible body to the workspace door, signed, with no key anywhere", async () => {
    const w = wire({ "POST /v1/chat/completions": { status: 200, body: completion } });
    const provider = createOverblastEmbedProvider({ door: w.door, brainReady: () => true });
    expect(provider.id).toBe(OVERBLAST_PROVIDER_ID);
    const answer = await provider.chat({
      messages: [
        { role: "system", content: "You are the site guide for https://shop.example." },
        { role: "user", content: "where do I change my password" },
      ],
      tools: [{ name: "page_highlight", description: "Outline a control.", parameters: { type: "object", properties: {} } }],
    });
    expect(answer.message.content).toContain("Account");
    const call = w.calls[0]!;
    expect(call.url).toBe(`${DOOR_ROOT}/v1/chat/completions`);
    expect(call.headers["X-Infinite-Device"]).toBe("iad_this_browser");
    expect(Object.keys(call.headers).map((k) => k.toLowerCase())).not.toContain("authorization");
    const sent = JSON.parse(call.body!) as { messages: { role: string; content: string }[]; tools: unknown[] };
    expect(sent.messages.map((m) => m.role)).toEqual(["system", "user"]);
    expect(sent.tools).toHaveLength(1);
  });

  it("streams what the door streams, and never carries a line of the workspace's persona", async () => {
    const persona = "## Custom Instructions\\nYou are Vela's front desk. Never mention the owner's name, Sam.";
    const sse = [
      'data: {"choices":[{"delta":{"content":"Under "}}]}',
      'data: {"choices":[{"delta":{"content":"Account."}}]}',
      'data: {"usage":{"prompt_tokens":30,"completion_tokens":4,"cost":0.0001}}',
      "data: [DONE]",
      "",
    ].join("\n\n");
    const w = wire({ "POST /v1/chat/completions": { status: 200, text: sse, headers: { "content-type": "text/event-stream" } } });
    const provider = createOverblastEmbedProvider({ door: w.door, brainReady: () => true });
    const deltas: string[] = [];
    for await (const chunk of provider.stream({ messages: [{ role: "user", content: "where do I change my password" }] })) {
      if (chunk.type === "text") deltas.push(chunk.delta);
    }
    expect(deltas.join("")).toBe("Under Account.");
    // The persona is the worker's to inject and nobody's to echo: it is not in what the embed sent,
    // and there is nothing in what came back that could put it in front of a visitor.
    expect(w.calls[0]!.body).not.toContain("Custom Instructions");
    expect(deltas.join("")).not.toContain(persona);
    expect(JSON.stringify(w.calls)).not.toContain("Sam");
  });

  it("turns each cap into the visitor's sentence and hands it back by name", async () => {
    for (const [status, code] of [
      [429, "rate_limited"],
      [429, "device_daily_cap"],
      [429, "app_daily_cap"],
      [402, "credits_exhausted"],
      [403, "link_revoked"],
      [413, "too_large"],
    ] as const) {
      const w = wire({ "POST /v1/chat/completions": { status, body: { code, error: { message: "server words", code } } } });
      const seen: { door: string; code: string; sentence: string }[] = [];
      const provider = createOverblastEmbedProvider({ door: w.door, brainReady: () => true, onRefusal: (r) => seen.push(r) });
      await expect(provider.chat({ messages: [{ role: "user", content: "hi" }] })).rejects.toThrow();
      expect(seen, code).toHaveLength(1);
      expect(seen[0]!.door).toBe("brain");
      expect(seen[0]!.code).toBe(code);
      expect(seen[0]!.sentence).toBe(workspaceRefusalLine(code));
    }
  });

  it("refuses before the call when this browser has no device, and says so as a refusal", async () => {
    const w = wire({ "POST /v1/chat/completions": { status: 200, body: completion } }, { signed: false });
    const seen: { code: string }[] = [];
    const provider = createOverblastEmbedProvider({ door: w.door, brainReady: () => true, onRefusal: (r) => seen.push(r) });
    await expect(provider.chat({ messages: [{ role: "user", content: "hi" }] })).rejects.toThrow();
    expect(w.calls).toEqual([]);
    expect(seen[0]!.code).toBe("not_registered");
  });

  it("is not ready where the card says this host has no brain to forward to", async () => {
    const w = wire({});
    const provider = createOverblastEmbedProvider({ door: w.door, brainReady: () => false });
    expect(await provider.readiness()).toMatchObject({ ready: false, reason: "credential" });
    expect(await createOverblastEmbedProvider({ door: w.door, brainReady: () => true }).readiness()).toEqual({ ready: true });
    // One opaque row, and it answers both of the runtime's classes (the door's own `BRAIN_MODEL_ROW`).
    expect((await provider.models()).map((m) => m.id)).toEqual(["workspace"]);
  });

  it("keeps a moment's refusal apart from the day's", () => {
    expect(refusalIsFinal("rate_limited")).toBe(false);
    expect(refusalIsFinal("device_daily_cap")).toBe(true);
    expect(refusalIsFinal("credits_exhausted")).toBe(true);
  });
});

describe("the knowledge door", () => {
  const published = {
    tools: [
      { name: "read_business_info", kind: "knowledge", description: "Read the business's own information.", parameters: { type: "object", properties: { section: { type: "string" } }, required: ["section"] } },
      { name: "search_kb_folders", kind: "knowledge", description: "Search the business's knowledge base.", parameters: { type: "object", properties: { query: { type: "string" } }, required: ["query"] } },
      { name: "create_todo", kind: "tasks", description: "File the customer's booking.", parameters: { type: "object", properties: {} } },
      { name: "get_tasks", kind: "tasks", description: "Look up what this customer asked for.", parameters: { type: "object", properties: {} } },
    ],
  };

  it("takes its names and descriptions from the worker, never from a copy here", async () => {
    const w = wire({ "GET /tools": { status: 200, body: published } });
    const specs = await fetchWorkspaceTools(w.door);
    expect(specs.map((s) => s.name)).toEqual(["read_business_info", "search_kb_folders", "create_todo", "get_tasks"]);
    expect(specs[0]!.description).toBe("Read the business's own information.");
    // The list is public on purpose, so it is read without a signature.
    expect(w.calls[0]!.headers["X-Infinite-Signature"]).toBeUndefined();
    // A row that is missing anything a tool table needs is dropped rather than half-registered.
    expect(toToolSpec({ name: "x", kind: "knowledge" })).toBeNull();
    expect(toToolSpec({ name: "x", kind: "elsewhere", description: "d", parameters: {} })).toBeNull();
  });

  it("answers an unlinked app with no tools at all rather than a refusal", async () => {
    const w = wire({ "GET /tools": { status: 200, body: { tools: [] } } });
    expect(await fetchWorkspaceTools(w.door)).toEqual([]);
  });

  it("registers nothing with capabilities.workspace off, and no task tool with tasks off", async () => {
    const w = wire({ "GET /tools": { status: 200, body: published } });
    const specs = await fetchWorkspaceTools(w.door);
    expect(buildWorkspaceTools(specs, { door: w.door, knowledge: false, tasks: false })).toEqual([]);
    const knowledgeOnly = buildWorkspaceTools(specs, { door: w.door, knowledge: true, tasks: false });
    expect(knowledgeOnly.map((t) => t.schema.name)).toEqual(["read_business_info", "search_kb_folders"]);
  });

  it("calls the tool door with the model's arguments, signed, and answers the worker's own body", async () => {
    const w = wire({
      "GET /tools": { status: 200, body: published },
      "POST /tools/search_kb_folders": { status: 200, body: { answer: "We open at nine.", sources: [{ filename: "hours.md", score: 0.8 }] } },
    });
    const tools = buildWorkspaceTools(await fetchWorkspaceTools(w.door), { door: w.door, knowledge: true, tasks: true });
    const search = tools.find((t) => t.schema.name === "search_kb_folders")!;
    expect(search.tier).toBe("safe");
    const result = await search.run({ query: "what are your hours" }, {} as never);
    expect(JSON.parse(result.output).answer).toBe("We open at nine.");
    const call = w.calls.at(-1)!;
    expect(call.url).toBe(`${DOOR_ROOT}/tools/search_kb_folders`);
    expect(JSON.parse(call.body!)).toEqual({ query: "what are your hours" });
    expect(call.headers["X-Infinite-App"]).toBe(APP);
  });

  it("says out loud that the business outranks a page, and only mentions filing when it can", () => {
    expect(workspacePromptLine(false)).toContain("outranks");
    expect(workspacePromptLine(false)).not.toContain("booking");
    expect(workspacePromptLine(true)).toContain("booking");
  });
});

describe("tasks from the embed", () => {
  const published = {
    tools: [
      { name: "create_todo", kind: "tasks", description: "File the customer's booking, order or request.", parameters: { type: "object", properties: { title: { type: "string" } } } },
      { name: "edit_task", kind: "tasks", description: "Change one of this customer's own requests.", parameters: { type: "object", properties: {} } },
      { name: "get_tasks", kind: "tasks", description: "Look up what this customer asked for.", parameters: { type: "object", properties: {} } },
    ],
  };

  it("asks the visitor before anything is filed, and not before anything is read", async () => {
    const w = wire({ "GET /tools": { status: 200, body: published } });
    const tools = buildWorkspaceTools(await fetchWorkspaceTools(w.door), { door: w.door, knowledge: false, tasks: true });
    const byName = Object.fromEntries(tools.map((t) => [t.schema.name, t.tier]));
    // The rule the site table already follows: what LEAVES THE DEVICE is confirmed, word for word.
    expect(byName.create_todo).toBe("confirm");
    expect(byName.edit_task).toBe("confirm");
    expect(byName.get_tasks).toBe("safe");
  });

  it("files with the visitor's own trust: the body is the model's arguments and nothing else", async () => {
    const w = wire({
      "GET /tools": { status: 200, body: published },
      "POST /tools/create_todo": { status: 200, body: { taskId: "tsk_1", paymentUrl: "https://pay.example/tsk_1" } },
    });
    const tools = buildWorkspaceTools(await fetchWorkspaceTools(w.door), { door: w.door, knowledge: false, tasks: true });
    const create = tools.find((t) => t.schema.name === "create_todo")!;
    const result = await create.run({ title: "Haircut on Friday" }, {} as never);
    expect(JSON.parse(result.output).taskId).toBe("tsk_1");
    const sent = JSON.parse(w.calls.at(-1)!.body!) as Record<string, unknown>;
    // The contact, the conversation, the author, the status and the tags are the WORKER's to fill
    // from the device (`refuseSpoofedFields`), so nothing here may put one on the wire.
    expect(Object.keys(sent)).toEqual(["title"]);
    expect(JSON.stringify(sent)).not.toContain("contactId");
  });

  it("turns the daily task cap into the visitor's sentence and tells the model it failed", async () => {
    const w = wire({
      "GET /tools": { status: 200, body: published },
      "POST /tools/create_todo": { status: 429, body: { code: "device_task_cap", error: "server words", retryAfter: 60 } },
    });
    const seen: { door: string; code: string }[] = [];
    const tools = buildWorkspaceTools(await fetchWorkspaceTools(w.door), { door: w.door, knowledge: false, tasks: true, onRefusal: (r) => seen.push(r) });
    const result = await tools.find((t) => t.schema.name === "create_todo")!.run({ title: "x" }, {} as never);
    expect(result.isError).toBe(true);
    expect(result.output).toBe(workspaceRefusalLine("device_task_cap"));
    expect(seen[0]).toMatchObject({ door: "tools", code: "device_task_cap" });
  });
});

describe("the conversation door", () => {
  it("posts one turn, with the id, both sides, the page and the time", async () => {
    const w = wire({ "POST /transcript": { status: 204 } });
    const poster = createTranscriptPoster({ door: w.door, now: () => 1_789_000_000_000, turnId: () => "turn_abcdefgh" });
    expect(await poster.post({ visitor: "where do I change my password", agent: "Under Account.", page: "/help?q=1" })).toEqual({ ok: true });
    const sent = JSON.parse(w.calls[0]!.body!) as Record<string, unknown>;
    expect(sent).toEqual({
      turnId: "turn_abcdefgh",
      visitor: "where do I change my password",
      agent: "Under Account.",
      page: "/help?q=1",
      at: "2026-09-10T00:26:40.000Z",
    });
    expect(w.calls[0]!.headers["X-Infinite-Device"]).toBe("iad_this_browser");
  });

  it("clips each side to the worker's own 8 KB rather than being refused for a length", async () => {
    const w = wire({ "POST /transcript": { status: 204 } });
    const poster = createTranscriptPoster({ door: w.door, turnId: () => "turn_abcdefgh" });
    await poster.post({ visitor: "v".repeat(9000), agent: "a".repeat(9000) });
    const sent = JSON.parse(w.calls[0]!.body!) as { visitor: string; agent: string };
    expect(sent.visitor).toHaveLength(8000);
    expect(sent.agent).toHaveLength(8000);
  });

  it("carries a visitor's pictures (website chat phase 5), and a picture alone is a line", async () => {
    const w = wire({ "POST /transcript": { status: 204 } });
    const poster = createTranscriptPoster({ door: w.door, now: () => 1_789_000_000_000, turnId: () => "turn_abcdefgh" });
    const pic = "https://w.test/r2/attachments/c/webchat/v/1-cake.png";
    await poster.post({ visitor: "", agent: null, attachments: [pic] });
    expect(JSON.parse(w.calls[0]!.body!)).toEqual({ turnId: "turn_abcdefgh", visitor: "", agent: null, attachments: [pic], at: "2026-09-10T00:26:40.000Z" });
    // Nothing at all is still nothing to send.
    await poster.post({ visitor: "  ", agent: null, attachments: [] });
    expect(w.calls).toHaveLength(1);
  });

  it("puts a picture on ITS turn only, whether the turn is answered or flushed", async () => {
    const posted: { visitor: string; attachments?: string[] }[] = [];
    const joiner = createTurnJoiner({ poster: { post: async (turn) => (posted.push({ visitor: turn.visitor, ...(turn.attachments ? { attachments: turn.attachments } : {}) }), { ok: true }) } });
    joiner.visitor("look", ["https://w.test/a.png"]);
    joiner.agent("Nice.");
    joiner.visitor("and this", ["https://w.test/b.png"]);
    joiner.visitor("no picture");
    joiner.flush();
    await Promise.resolve();
    expect(posted).toEqual([
      { visitor: "look", attachments: ["https://w.test/a.png"] },
      { visitor: "and this", attachments: ["https://w.test/b.png"] },
      { visitor: "no picture" },
    ]);
  });

  it("mints a turn id the worker's latch accepts: 8 to 64 of its own alphabet", () => {
    const id = newTurnId();
    expect(id).toMatch(/^[A-Za-z0-9_-]{8,64}$/);
    expect(newTurnId()).not.toBe(id);
  });

  it("is a pair: the answer closes the turn, a second question sends the first unanswered", async () => {
    const posted: { visitor: string; agent: string | null }[] = [];
    const joiner = createTurnJoiner({
      poster: { post: async (turn) => (posted.push({ visitor: turn.visitor, agent: turn.agent }), { ok: true }) },
      page: () => "/pricing",
    });
    joiner.visitor("what are your hours");
    expect(joiner.pending()).toBe("what are your hours");
    joiner.agent("Nine to five.");
    joiner.visitor("and on Sunday?");
    joiner.visitor("hello?");
    joiner.flush();
    await Promise.resolve();
    expect(posted).toEqual([
      { visitor: "what are your hours", agent: "Nine to five." },
      { visitor: "and on Sunday?", agent: null },
      { visitor: "hello?", agent: null },
    ]);
    // Nothing in flight is nothing to send: a `pagehide` on an answered conversation posts nothing.
    joiner.flush();
    await Promise.resolve();
    expect(posted).toHaveLength(3);
  });

  it("hands a refused post back rather than retrying it on somebody else's website", async () => {
    const w = wire({ "POST /transcript": { status: 429, body: { code: "rate_limited" } } });
    const refusals: { door: string; code: string }[] = [];
    const joiner = createTurnJoiner({
      poster: createTranscriptPoster({ door: w.door }),
      onRefusal: (r) => refusals.push(r),
    });
    joiner.visitor("hello");
    joiner.agent("hello back");
    await vi.waitFor(() => expect(refusals).toHaveLength(1));
    expect(refusals[0]).toMatchObject({ door: "transcript", code: "rate_limited" });
    expect(w.calls).toHaveLength(1);
  });

  it("reads a person taking over, and the team's own lines, off the poll it already makes", async () => {
    const answers: MessagesResult[] = [
      {
        ok: true,
        messages: [],
        workspace: { team: [{ id: "m1", text: "I can take this one.", createdAt: "2026-09-17T10:00:00Z", by: "Ana" }], agentPaused: true, engineOnline: true },
      },
      {
        ok: true,
        messages: [],
        workspace: { team: [{ id: "m1", text: "I can take this one.", createdAt: "2026-09-17T10:00:00Z", by: "Ana" }], agentPaused: true, engineOnline: true },
      },
    ];
    const paused: boolean[] = [];
    const team: string[] = [];
    let round = 0;
    const poller = createReplyPoller({
      poll: async () => answers[Math.min(round++, answers.length - 1)]!,
      onReply: () => undefined,
      onPaused: (p) => paused.push(p),
      onTeamReply: (r) => team.push(r.text),
    });
    await poller.peek();
    await poller.peek();
    // Said once, not twice: a sentence every thirty seconds is not a conversation.
    expect(paused).toEqual([true]);
    expect(team).toEqual(["I can take this one."]);
  });
});

describe("what the loader decides before any of it", () => {
  it("wants a workspace only where there is a live link AND the owner allowed it", () => {
    expect(workspaceWanted(UNLINKED_CARD, DEFAULT_CAPABILITIES)).toBe(false);
    expect(workspaceWanted(linkedCard, DEFAULT_CAPABILITIES)).toBe(true);
    expect(workspaceWanted(linkedCard, { workspace: false })).toBe(false);
  });

  it("takes the two new capabilities, on by default, with tasks needing workspace", () => {
    expect(DEFAULT_CAPABILITIES.workspace).toBe(true);
    expect(DEFAULT_CAPABILITIES.tasks).toBe(true);
    const { config, notes } = validateSiteConfig({ capabilities: { workspace: false, tasks: true } });
    expect(config.capabilities.workspace).toBe(false);
    // Kept rather than rewritten, like `leads` and `feedback`, and said in the owner's notes.
    expect(config.capabilities.tasks).toBe(true);
    expect(notes.join(" ")).toContain("capabilities.tasks does nothing with capabilities.workspace off");
    expect(validateSiteConfig({ capabilities: { workspace: "yes" } }).notes.join(" ")).toContain("capabilities.workspace is not true or false");
  });

  it("reads the app id a workspace-created snippet carries, and drops anything else", () => {
    expect(validateSiteConfig({ appId: APP }).config.appId).toBe(APP);
    const junk = validateSiteConfig({ appId: "not-an-app" });
    expect(junk.config.appId).toBeUndefined();
    expect(junk.notes.join(" ")).toContain("appId is not an app id");
  });

  it("says a person has taken over, and where the visitor's words now go", () => {
    expect(personAnsweringLine()).toContain("answering you now");
    expect(personAnsweringLine()).toContain("straight to them");
    // No `{placeholder}`: the sentence is one key in 32 files and never a name inside a RTL line.
    expect(personAnsweringLine()).not.toMatch(/[{}]/);
  });
});

describe("opening a workspace (the one call the loader makes)", () => {
  const published = {
    tools: [
      { name: "read_business_info", kind: "knowledge", description: "Read the business's own information.", parameters: { type: "object", properties: {} } },
      { name: "create_todo", kind: "tasks", description: "File the customer's booking.", parameters: { type: "object", properties: {} } },
    ],
  };

  it("builds the brain, the tools and the transcript on a linked site", async () => {
    const w = wire({ "GET /tools": { status: 200, body: published }, "POST /transcript": { status: 204 } });
    const session = await openWorkspace({ door: w.door, card: linkedCard, capabilities: { workspace: true, tasks: true } });
    expect(session.provider?.id).toBe(OVERBLAST_PROVIDER_ID);
    expect(session.tools.map((t) => t.schema.name)).toEqual(["read_business_info", "create_todo"]);
    expect(session.promptLine).toContain("outranks");
    session.turns.visitor("hello");
    session.turns.agent("hello back");
    await vi.waitFor(() => expect(w.calls.some((c) => c.url.endsWith("/transcript"))).toBe(true));
  });

  it("builds nothing at all where there is no link, and makes no call finding out", async () => {
    const w = wire({ "GET /tools": { status: 200, body: published } });
    const session = await openWorkspace({ door: w.door, card: UNLINKED_CARD, capabilities: { workspace: true, tasks: true } });
    expect(session.provider).toBeNull();
    expect(session.tools).toEqual([]);
    expect(session.promptLine).toBe("");
    expect(w.calls).toEqual([]);
    // And the joiner is still there, so a caller never has to ask whether it may report a turn.
    session.turns.visitor("hello");
    session.turns.flush();
    expect(w.calls).toEqual([]);
  });

  it("leaves the brain out where the card says this host serves none, and keeps the tools", async () => {
    const w = wire({ "GET /tools": { status: 200, body: published } });
    const session = await openWorkspace({
      door: w.door,
      card: { ...linkedCard, brain: false },
      capabilities: { workspace: true, tasks: true },
    });
    expect(session.provider).toBeNull();
    expect(session.tools).toHaveLength(2);
  });

  it("drops the task tools where the workspace publishes no public form", async () => {
    const w = wire({ "GET /tools": { status: 200, body: published } });
    const session = await openWorkspace({
      door: w.door,
      card: { ...linkedCard, tasks: false },
      capabilities: { workspace: true, tasks: true },
    });
    expect(session.tools.map((t) => t.schema.name)).toEqual(["read_business_info"]);
    expect(session.promptLine).not.toContain("booking");
  });
});
