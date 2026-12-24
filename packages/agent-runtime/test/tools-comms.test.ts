/**
 * THE FOUR INBOX TOOLS, over a fake bridge.
 *
 * What is worth pinning here is not the JSON: it is the ORDER of the two questions a send asks, and
 * the three ways a send does not happen. A tool that asked the person and then found there was
 * nowhere to send would have interrupted them for nothing; a tool that sent first and asked after
 * would be the thing this whole round exists to avoid.
 *
 *   1. A reply is PROPOSED. `askApproval` is called with the channel, the counterpart and the exact
 *      text, and `reply` is reached only when it answered true.
 *   2. A no is an ANSWER, not an error: `{sent: false, reason: "declined"}` and no POST.
 *   3. A phone row is refused BEFORE anybody is asked.
 *   4. A refusal from the worker comes back word for word, because the worker's sentences are the
 *      only accurate thing the agent could repeat to its owner.
 */
import { describe, expect, it } from "vitest";
import {
  CALLS_NOT_ANSWERABLE,
  COMMS_TOOL_NAMES,
  INBOX_LIST_MAX,
  REPLY_DECLINED,
  buildFullRules,
  commsTools,
  type CommsApprovalRequest,
  type CommsBridge,
  type CommsListQuery,
  type CommsTarget,
  type CommsToolRow,
  type ToolContext,
} from "../src/index.js";
import { MemoryFs } from "./memory-fs.js";

const CTX: ToolContext = {
  fs: new MemoryFs(),
  sandbox: "workspace",
  signal: new AbortController().signal,
  emit: () => {},
};

const ADA: CommsToolRow = {
  id: "conv_1",
  channel: "social",
  platform: "instagram",
  name: "Ada",
  handle: "@ada",
  subject: null,
  preview: "do you ship to Ireland?",
  unread: 2,
  at: "2026-09-18T10:00:00.000Z",
};

interface Rig {
  tools: ReturnType<typeof commsTools>;
  call(name: string, args: Record<string, unknown>): Promise<{ output: string; isError?: boolean }>;
  json(name: string, args: Record<string, unknown>): Promise<Record<string, unknown>>;
  asked: CommsApprovalRequest[];
  sent: { id: string; text: string }[];
  drafted: { id: string; text: string }[];
  queries: CommsListQuery[];
}

/** A bridge with nothing behind it but the answers a test wants. */
function rig(over: Partial<CommsBridge> & { target?: CommsBridge["target"]; answer?: boolean } = {}): Rig {
  const asked: CommsApprovalRequest[] = [];
  const sent: { id: string; text: string }[] = [];
  const drafted: { id: string; text: string }[] = [];
  const queries: CommsListQuery[] = [];
  const target: CommsTarget = { id: "conv_1", channel: "social", who: "Ada (@ada)", closed: null };
  const bridge: CommsBridge = {
    async list(query) {
      queries.push(query);
      return [ADA];
    },
    async read({ id }) {
      return {
        id,
        channel: "social",
        messages: [{ from: "them", at: "2026-09-18T10:00:00.000Z", text: "do you ship to Ireland?" }],
      };
    },
    async target() {
      return target;
    },
    async askApproval(request) {
      asked.push(request);
      return over.answer !== false;
    },
    async reply(input) {
      sent.push(input);
    },
    async draft(input) {
      drafted.push(input);
    },
    ...over,
  };
  const tools = commsTools(bridge);
  const call = async (name: string, args: Record<string, unknown>) => {
    const tool = tools.find((candidate) => candidate.schema.name === name);
    if (!tool) throw new Error(`no tool ${name}`);
    return tool.run(args, CTX);
  };
  return {
    tools,
    call,
    json: async (name, args) => JSON.parse((await call(name, args)).output) as Record<string, unknown>,
    asked,
    sent,
    drafted,
    queries,
  };
}

describe("the table", () => {
  it("is the four names, and every one of them is declared", () => {
    const { tools } = rig();
    expect(tools.map((tool) => tool.schema.name)).toEqual([...COMMS_TOOL_NAMES]);
    for (const tool of tools) expect(tool.schema.description.length).toBeGreaterThan(40);
  });

  it("says in `inbox_reply`'s own description that the person sends it, not the agent", () => {
    const reply = rig().tools.find((tool) => tool.schema.name === "inbox_reply")!;
    // The description is the only thing a model reads before deciding to call it; a tool that
    // promised a send would be a tool an agent announces as sent.
    expect(reply.schema.description).toContain("YOU DO NOT SEND IT");
    expect(reply.schema.description).toContain("declined");
  });
});

describe("inbox_list", () => {
  it("hands the filters through and answers compact rows", async () => {
    const r = rig();
    const output = (await r.call("inbox_list", { channel: "social", unreadOnly: true, query: "ireland", limit: 5 })).output;
    expect(r.queries[0]).toEqual({ channel: "social", unreadOnly: true, query: "ireland", limit: 5 });
    expect(JSON.parse(output)).toEqual([ADA]);
  });

  it("drops a channel it does not know rather than asking for one that cannot exist", async () => {
    const r = rig();
    await r.call("inbox_list", { channel: "carrier-pigeon" });
    expect(r.queries[0]?.channel).toBeUndefined();
  });

  it("caps the limit and defaults it, because a model asking for 10000 rows means 'all of them'", async () => {
    const r = rig();
    await r.call("inbox_list", { limit: 10_000 });
    await r.call("inbox_list", {});
    expect(r.queries[0]?.limit).toBe(INBOX_LIST_MAX);
    expect(r.queries[1]?.limit).toBe(20);
  });

  it("says an empty inbox in words, because `[]` reads as a failure to a small brain", async () => {
    const r = rig({ list: async () => [] });
    const { output, isError } = await r.call("inbox_list", {});
    expect(isError).toBeUndefined();
    expect(output).toContain("No conversations match that");
  });

  it("gives the worker's refusal back word for word", async () => {
    const r = rig({
      list: async () => {
        throw new Error("Active subscription required");
      },
    });
    const { output, isError } = await r.call("inbox_list", {});
    expect(output).toBe("Active subscription required");
    expect(isError).toBe(true);
  });
});

describe("inbox_read", () => {
  it("answers the thread with the side of each message", async () => {
    const r = rig();
    expect(await r.json("inbox_read", { id: "conv_1" })).toEqual({
      id: "conv_1",
      channel: "social",
      messages: [{ from: "them", at: "2026-09-18T10:00:00.000Z", text: "do you ship to Ireland?" }],
    });
  });

  it("asks for an id rather than reading whatever is first", async () => {
    const r = rig();
    expect((await r.call("inbox_read", {})).output).toContain("needs the id");
  });
});

describe("inbox_reply is a proposal", () => {
  it("asks the person with the channel, the counterpart and the exact text, THEN sends", async () => {
    const r = rig();
    const answer = await r.json("inbox_reply", { id: "conv_1", text: "  we do, next day  " });
    expect(r.asked).toEqual([
      { target: { id: "conv_1", channel: "social", who: "Ada (@ada)", closed: null }, text: "we do, next day" },
    ]);
    // The text approved is the text sent. A send that trimmed, wrapped or signed what was shown
    // would make the dialog a preview of something else.
    expect(r.sent).toEqual([{ id: "conv_1", text: "we do, next day" }]);
    expect(answer).toEqual({ sent: true, id: "conv_1", channel: "social", to: "Ada (@ada)" });
  });

  it("sends NOTHING when they say no, and says so in one word", async () => {
    const r = rig({ answer: false });
    expect(await r.json("inbox_reply", { id: "conv_1", text: "hello" })).toEqual({
      sent: false,
      reason: REPLY_DECLINED,
    });
    expect(r.sent).toEqual([]);
  });

  it("refuses a call without asking anybody anything", async () => {
    const r = rig({
      target: async () => ({ id: "ph", channel: "phone", who: "+351 900 000 000", closed: null }),
    });
    expect(await r.json("inbox_reply", { id: "ph", text: "hello?" })).toEqual({
      sent: false,
      reason: CALLS_NOT_ANSWERABLE,
    });
    // Neither a dialog nor a POST: there is nowhere for this to go and interrupting a person to tell
    // them that is how a confirmation dialog becomes furniture.
    expect(r.asked).toEqual([]);
    expect(r.sent).toEqual([]);
  });

  it("passes on the bridge's own sentence for a door that is shut for another reason", async () => {
    const r = rig({
      target: async () => ({
        id: "em",
        channel: "email",
        who: "ada@example.com",
        closed: "This email has no thread to reply in yet.",
      }),
    });
    expect(await r.json("inbox_reply", { id: "em", text: "on its way" })).toEqual({
      sent: false,
      reason: "This email has no thread to reply in yet.",
    });
    expect(r.asked).toEqual([]);
  });

  it("sends nothing for an empty message", async () => {
    const r = rig();
    expect(await r.json("inbox_reply", { id: "conv_1", text: "   " })).toMatchObject({ sent: false });
    expect(r.asked).toEqual([]);
    expect(r.sent).toEqual([]);
  });

  it("gives a refused POST back verbatim, and does not report it as sent", async () => {
    const r = rig({
      reply: async () => {
        throw new Error("Active subscription required");
      },
    });
    const { output, isError } = await r.call("inbox_reply", { id: "conv_1", text: "hello" });
    expect(output).toBe("Active subscription required");
    expect(isError).toBe(true);
  });

  it("is `safe` at the loop, because the confirmation it needs is the one it holds itself", () => {
    // The loop asks BEFORE `run`, from `{id, text}` - which cannot tell a person who `conv_1` is.
    // Two dialogs over one send teach a person to clear the first without reading it.
    const reply = rig().tools.find((tool) => tool.schema.name === "inbox_reply")!;
    expect(reply.tier).toBe("safe");
  });
});

describe("inbox_draft", () => {
  it("writes into the composer, sends nothing and tells the agent to hand over", async () => {
    const r = rig();
    const { output } = await r.call("inbox_draft", { id: "conv_1", text: "we do, next day" });
    expect(r.drafted).toEqual([{ id: "conv_1", text: "we do, next day" }]);
    expect(r.asked).toEqual([]);
    expect(r.sent).toEqual([]);
    expect(output).toContain("Ada (@ada)");
    expect(output).toContain("Nothing has been sent");
  });

  it("writes nothing at all for an empty draft", async () => {
    const r = rig();
    expect((await r.call("inbox_draft", { id: "conv_1", text: "" })).output).toContain("needs the draft");
    expect(r.drafted).toEqual([]);
  });
});

describe("what the system prompt says about sending", () => {
  it("tells the truth when the tools are there: a send, through one tool, confirmed each time", () => {
    const rules = buildFullRules({ toolNames: [...COMMS_TOOL_NAMES, "read", "write"] });
    expect(rules).toContain("`inbox_reply`");
    expect(rules).toContain("only their yes sends it");
    // The half that stops an agent announcing a send nobody has pressed anything for.
    expect(rules).toContain("never that you have sent one");
  });

  it("says WHY there are none, and where the switch is, when they are absent", () => {
    const rules = buildFullRules({ toolNames: ["read", "write"] });
    expect(rules).toContain("nothing you write leaves this device");
    expect(rules).toContain("no workspace with a live channel is connected");
    expect(rules).toContain("Overblast card");
    expect(rules).not.toContain("inbox_reply");
  });

  it("assumes NO rather than yes when the host named no tools at all", () => {
    // The shell paragraph's rule: an absent table is not a licence to claim a capability.
    expect(buildFullRules({})).toContain("You have no");
  });
});
