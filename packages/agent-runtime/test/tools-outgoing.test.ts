/**
 * `outgoing_message` and `auto_reply_status` over a fake bridge.
 *
 * Pinned: the engine's name and parameter aliases; a send happens only after a yes; a new
 * conversation is email only; posts, comments and reactions are refused before anybody is asked; a
 * reply by thread id takes `inbox_reply`'s two questions in the same order; a member's held email is
 * reported as held rather than sent; the status tool only reads.
 */
import { describe, expect, it } from "vitest";
import {
  CALLS_NOT_ANSWERABLE,
  OUTGOING_EMAIL_ONLY,
  OUTGOING_NOT_HERE,
  OUTGOING_TOOL_NAMES,
  REPLY_DECLINED,
  autoReplySentence,
  emailAddressOf,
  outgoingTools,
  type AutoReplyStatus,
  type CommsApprovalRequest,
  type CommsBridge,
  type CommsTarget,
  type OutgoingBridge,
  type OutgoingEmailRequest,
  type ToolContext,
} from "../src/index.js";
import { MemoryFs } from "./memory-fs.js";

const CTX: ToolContext = { fs: new MemoryFs(), sandbox: "workspace", signal: new AbortController().signal, emit: () => {} };

interface Rig {
  run(name: string, args: Record<string, unknown>): Promise<Record<string, unknown>>;
  replyAsks: CommsApprovalRequest[];
  startAsks: OutgoingEmailRequest[];
  replies: { id: string; text: string }[];
  started: OutgoingEmailRequest[];
  targets: string[];
}

function rig(opts: { yes?: boolean; target?: Partial<CommsTarget>; held?: boolean; status?: Partial<AutoReplyStatus> } = {}): Rig {
  const r: Rig = { replyAsks: [], startAsks: [], replies: [], started: [], targets: [], run: async () => ({}) };
  const bridge: CommsBridge & OutgoingBridge = {
    list: async () => [],
    read: async ({ id }) => ({ id, channel: "social", messages: [] }),
    target: async ({ id }) => {
      r.targets.push(id);
      return { id, channel: "social", who: "Ada (@ada)", closed: null, ...opts.target };
    },
    askApproval: async (req) => {
      r.replyAsks.push(req);
      return opts.yes ?? true;
    },
    reply: async (input) => void r.replies.push(input),
    draft: async () => {},
    askStartApproval: async (req) => {
      r.startAsks.push(req);
      return opts.yes ?? true;
    },
    startEmail: async (req) => {
      r.started.push(req);
      return { threadId: "c1:ada@example.com:000007", held: opts.held ?? false };
    },
    autoReplyStatus: async ({ id }) => ({ id, channel: "social", channelOn: true, conversationOff: false, canToggle: true, ...opts.status }),
  };
  const tools = outgoingTools(bridge);
  r.run = async (name, args) => {
    const out = await tools.find((t) => t.schema.name === name)!.run(args, CTX);
    return JSON.parse(out.output) as Record<string, unknown>;
  };
  return r;
}

describe("outgoing_message", () => {
  it("is the engine's name, and both tools are the declared pair", () => {
    const names = outgoingTools(rig() as never).map((t) => t.schema.name);
    expect(names).toEqual([...OUTGOING_TOOL_NAMES]);
    expect(names[0]).toBe("outgoing_message");
  });

  it("starts an email thread only after a yes, with the subject and the name the person reads", async () => {
    const r = rig();
    const out = await r.run("outgoing_message", { action: "email", to: "Ada Lovelace <Ada@Example.com>", title: "Your order", body: "It shipped." });
    expect(r.startAsks).toEqual([{ to: "ada@example.com", toName: "Ada Lovelace", subject: "Your order", text: "It shipped." }]);
    expect(r.started).toHaveLength(1);
    expect(out).toMatchObject({ sent: true, channel: "email", to: "ada@example.com", subject: "Your order", threadId: "c1:ada@example.com:000007" });
  });

  it("sends nothing on a no, and says declined", async () => {
    const r = rig({ yes: false });
    const out = await r.run("outgoing_message", { action: "email", to: "ada@example.com", body: "hi" });
    expect(out).toEqual({ sent: false, reason: REPLY_DECLINED });
    expect(r.started).toEqual([]);
  });

  it("takes the engine's aliases: message/text for body, recipient for to", async () => {
    const r = rig();
    await r.run("outgoing_message", { channel: "overblast-email", action: "message", recipient: "bo@example.org", text: "hello" });
    expect(r.started[0]).toMatchObject({ to: "bo@example.org", text: "hello", subject: "(no subject)" });
  });

  it("reports a member's email held for approval as held, not sent", async () => {
    const out = await rig({ held: true }).run("outgoing_message", { action: "email", to: "ada@example.com", body: "hi" });
    expect(out).toMatchObject({ sent: false, held: true });
  });

  it("refuses a non-address before anybody is asked", async () => {
    const r = rig();
    const out = await r.run("outgoing_message", { action: "email", to: "Ada", body: "hi" });
    expect(out.sent).toBe(false);
    expect(String(out.reason)).toContain("not an email address");
    expect(r.startAsks).toEqual([]);
  });

  it("refuses a first message on a social channel: new conversations are email only", async () => {
    const r = rig();
    const out = await r.run("outgoing_message", { channel: "instagram", action: "message", to: "@ada", body: "hi" });
    expect(out).toEqual({ sent: false, reason: OUTGOING_EMAIL_ONLY });
    expect(r.startAsks).toEqual([]);
    expect(r.replyAsks).toEqual([]);
  });

  it("refuses posts, comments and reactions by name, before anybody is asked", async () => {
    for (const action of ["post", "comment", "react"]) {
      const r = rig();
      expect(await r.run("outgoing_message", { action, body: "x", threadId: "c9" })).toEqual({ sent: false, reason: OUTGOING_NOT_HERE });
      expect(r.targets).toEqual([]);
    }
  });

  it("replies by threadId through inbox_reply's two questions, in order", async () => {
    const r = rig();
    const out = await r.run("outgoing_message", { action: "reply", threadId: "conv_1", body: "Yes, we do." });
    expect(r.targets).toEqual(["conv_1"]);
    expect(r.replyAsks[0]!.text).toBe("Yes, we do.");
    expect(r.replies).toEqual([{ id: "conv_1", text: "Yes, we do." }]);
    expect(out).toMatchObject({ sent: true, id: "conv_1", to: "Ada (@ada)" });
  });

  it("never asks about a call, and never about a closed door", async () => {
    const phone = rig({ target: { channel: "phone" } });
    expect(await phone.run("outgoing_message", { action: "reply", threadId: "p1", body: "x" })).toEqual({ sent: false, reason: CALLS_NOT_ANSWERABLE });
    expect(phone.replyAsks).toEqual([]);
    const closed = rig({ target: { channel: "email", closed: "This email has no thread to reply in yet." } });
    expect(await closed.run("outgoing_message", { action: "reply", threadId: "e1", body: "x" })).toEqual({
      sent: false,
      reason: "This email has no thread to reply in yet.",
    });
    expect(closed.replies).toEqual([]);
  });

  it("returns a worker refusal word for word, as an error", async () => {
    const tools = outgoingTools({
      list: async () => [],
      read: async () => ({ id: "", channel: "email", messages: [] }),
      target: async () => ({ id: "x", channel: "email", who: "x", closed: null }),
      askApproval: async () => true,
      reply: async () => {},
      draft: async () => {},
      askStartApproval: async () => true,
      startEmail: async () => {
        throw new Error("Active subscription required");
      },
      autoReplyStatus: async () => ({ id: "x", channel: "email", channelOn: null, conversationOff: null, canToggle: false }),
    });
    const out = await tools[0]!.run({ action: "email", to: "a@b.co", body: "x" }, CTX);
    expect(out).toEqual({ output: "Active subscription required", isError: true });
  });

  it("is safe-tier because the confirmation is its own, asked every time", () => {
    for (const tool of outgoingTools(rig() as never)) expect(tool.tier).toBe("safe");
  });
});

describe("auto_reply_status", () => {
  it("reads both switches and says what they mean together", async () => {
    expect(await rig().run("auto_reply_status", { id: "conv_1" })).toMatchObject({
      id: "conv_1",
      channelOn: true,
      conversationOff: false,
      answering: "yes - the public agent answers this conversation",
    });
    expect((await rig({ status: { conversationOff: true } }).run("auto_reply_status", { id: "c" })).answering).toMatch(/^no - it was switched off/);
    expect((await rig({ status: { channelOn: false } }).run("auto_reply_status", { id: "c" })).answering).toMatch(/off on this channel/);
  });

  it("says unknown rather than guessing", () => {
    expect(autoReplySentence({ channelOn: null, conversationOff: null })).toMatch(/^unknown/);
  });
});

describe("emailAddressOf", () => {
  it("reads an address, bare or bracketed, and nothing else", () => {
    expect(emailAddressOf("ada@example.com")).toBe("ada@example.com");
    expect(emailAddressOf("Ada <ADA@example.com>")).toBe("ada@example.com");
    expect(emailAddressOf("ada")).toBeNull();
    expect(emailAddressOf("ada@localhost")).toBeNull();
    expect(emailAddressOf("a b@example.com")).toBeNull();
  });
});
