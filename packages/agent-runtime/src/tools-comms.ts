/**
 * THE CONNECTED WORKSPACE'S INBOX, AS FOUR TOOLS - and the one send the agent may propose.
 *
 * ── WHY THE PACKAGE HOLDS THE TOOLS AND THE APP HOLDS THE WIRE ─────────────────────────────────
 *
 * Everything below is declarations, argument reading and the order of the two questions a send asks.
 * Nothing here knows the worker's addresses, the session JWT, the Vue refs the pane draws, or how a
 * person is asked anything - that is `apps/infinite/src/runtime/comms-bridge.ts`, injected as
 * `CommsBridge`. The package stays buildable with no app, which is the same wall `tools-tasks.ts`
 * keeps against an Overblast workspace and `tools-git.ts` against a companion: a tool set that
 * imported a store would be a tool set only one host could ever register.
 *
 * ── THE SEND IS TWO QUESTIONS, IN THIS ORDER, AND THE ORDER IS THE POINT ───────────────────────
 *
 *   1. WHERE WOULD THIS GO? (`bridge.target`) - no network, no send, and the answer carries the
 *      channel and the counterpart. A phone row and an email row with no thread behind it are
 *      refused HERE, before anybody is interrupted: a dialog asking a person to approve a message
 *      that has nowhere to go is a dialog that teaches them the dialog means nothing.
 *   2. MAY I SEND THIS? (`bridge.askApproval`) - the person sees the channel, who it goes to and the
 *      exact text, and their yes is the only thing that reaches `bridge.reply`. A no is not an
 *      error: it is `{sent: false, reason: "declined"}`, an ordinary answer the agent reports back
 *      to the person it is talking to, rather than something it tries a second way.
 *
 * `inbox_reply` is therefore NOT a tool that sends. It is a tool that ASKS, and the send is what
 * happens after a person presses a button. That is the whole difference between this and an agent
 * with an outbox.
 *
 * ── AND `inbox_draft` DOES NOT EVEN ASK ────────────────────────────────────────────────────────
 *
 * It puts the text in the inbox pane's composer, over the right conversation, and opens it. The
 * person edits and presses Send themselves, which is the door the inbox has always had. It exists
 * because a proposed send is not always what is wanted: "write this one, I'll look at it" is the
 * commoner request, and an agent with only `inbox_reply` would put a yes/no dialog in front of
 * something the person wanted to edit.
 *
 * ── A REFUSAL FROM THE WORKER COMES BACK VERBATIM ──────────────────────────────────────────────
 *
 * 402 "Active subscription required", 403 on a channel this member was not granted, 409, 404 - each
 * carries a sentence written for a person, and `state/comms-inbox.ts` already shows them unchanged
 * under the composer for the same reason. Rewriting one into a house phrase would throw away the
 * only accurate thing the agent could tell its owner, so the bridge throws with the worker's own
 * message and every tool here answers with that message and `isError`.
 */
import type { Tool } from "./api.js";

/** The four buckets, spelled as the worker spells them (`conversationKindOf`). */
export type CommsChannelName = "email" | "social" | "phone" | "webchat";

export const COMMS_CHANNELS: readonly CommsChannelName[] = ["email", "social", "phone", "webchat"];

/** One conversation, as compact as a row can be and still be worth reading. */
export interface CommsToolRow {
  id: string;
  channel: CommsChannelName;
  /** `instagram`, `whatsapp`, `email`, … as the worker spells it, or null. */
  platform: string | null;
  /** Who it is with: a name, else a handle, else an address, else a number. */
  name: string;
  /** The second identity, when it is not already the name. */
  handle: string | null;
  /** Email only. */
  subject: string | null;
  /** The last thing said, already flattened by the worker. */
  preview: string;
  /** How many messages are unread. 0 is a conversation that has been dealt with. */
  unread: number;
  /** ISO-8601, or null when the row carried no usable clock. A model cannot read epoch ms. */
  at: string | null;
}

/** One message of an open thread. `from` is the SIDE, never a name. */
export interface CommsToolMessage {
  from: "them" | "us";
  /** ISO-8601, or null. */
  at: string | null;
  text: string;
}

/** A thread, oldest first. */
export interface CommsToolThread {
  id: string;
  channel: CommsChannelName;
  messages: CommsToolMessage[];
}

/** What `inbox_list` was asked for. Every field is optional; absent means "no filter". */
export interface CommsListQuery {
  channel?: CommsChannelName;
  unreadOnly?: boolean;
  query?: string;
  limit?: number;
}

/**
 * WHERE A REPLY TO THIS CONVERSATION WOULD GO - the answer the approval is drawn from.
 *
 * It is a separate question from sending on purpose (see the header): the channel and the
 * counterpart are what make an approval answerable, and a conversation id is not. `closed` is the
 * bridge's own sentence when the door is shut for a reason that is not the channel - an email
 * conversation whose thread the worker has not joined on yet is the real case.
 */
export interface CommsTarget {
  id: string;
  channel: CommsChannelName;
  /** Who the reply goes to, as a person would recognise them ("Ada (@ada)"). */
  who: string;
  /** Null when a reply has a door. A sentence when it has none. */
  closed: string | null;
}

/** What `inbox_reply` shows the person, and what their answer decides. */
export interface CommsApprovalRequest {
  target: CommsTarget;
  text: string;
}

/**
 * THE APP'S HALF. Six methods, no Vue, no fetch in their types: a test hands a fake and the four
 * tools are exercised whole.
 */
export interface CommsBridge {
  /** The unified list, filtered. Reuses whatever cache the app holds while it is fresh. */
  list(query: CommsListQuery): Promise<CommsToolRow[]>;
  /** One thread through its channel's own door, oldest first, and mark it read. */
  read(input: { id: string }): Promise<CommsToolThread>;
  /** Where a reply would go. No network beyond the list the app already has, and never a send. */
  target(input: { id: string }): Promise<CommsTarget>;
  /** Ask the person. True is a yes and NOTHING else is. */
  askApproval(request: CommsApprovalRequest): Promise<boolean>;
  /** The POST. Called only after `askApproval` answered true. */
  reply(input: { id: string; text: string }): Promise<void>;
  /** Put the text in the composer for this conversation and show it. Sends nothing. */
  draft(input: { id: string; text: string }): Promise<void>;
}

/** The answer a phone row gets, before anybody is asked anything. */
export const CALLS_NOT_ANSWERABLE = "calls cannot be answered here";

/** The answer a no gets. One word, because the agent must not read it as something to work around. */
export const REPLY_DECLINED = "declined";

/** How many rows `inbox_list` answers with when nothing was asked for, and the most it ever will. */
export const INBOX_LIST_DEFAULT = 20;
export const INBOX_LIST_MAX = 100;

// ── Reading the arguments ───────────────────────────────────────────────────────────────────────

function str(value: unknown): string {
  return typeof value === "string" ? value.trim() : "";
}

function channelArg(value: unknown): CommsChannelName | undefined {
  const name = str(value).toLowerCase();
  return (COMMS_CHANNELS as readonly string[]).includes(name) ? (name as CommsChannelName) : undefined;
}

function limitArg(value: unknown): number {
  const asked = typeof value === "number" && Number.isFinite(value) ? Math.trunc(value) : INBOX_LIST_DEFAULT;
  return Math.min(Math.max(asked, 1), INBOX_LIST_MAX);
}

/**
 * Every tool here answers the same way when something throws: the message, as it was written,
 * marked as an error so it is not read back as an accomplishment. The worker's sentences are the
 * whole reason (see the header).
 */
async function answering(run: () => Promise<string>): Promise<{ output: string; isError?: boolean }> {
  try {
    return { output: await run() };
  } catch (err) {
    return { output: err instanceof Error ? err.message : String(err), isError: true };
  }
}

// ── The four tools ──────────────────────────────────────────────────────────────────────────────

/**
 * `inbox_list` - the unified list, every channel at once.
 *
 * `safe`: it reads what the person can already see on their own screen, over their own credential,
 * and asking them to approve a listing is how an approval dialog becomes furniture.
 */
export function inboxListTool(bridge: CommsBridge): Tool {
  return {
    tier: "safe",
    schema: {
      name: "inbox_list",
      description:
        "The connected Overblast workspace's inbox: email, social DMs, web chats and calls in one " +
        "list, newest first. Use it to answer 'who wrote?', 'anything unread?', 'what did X say?'. " +
        "Answers compact rows - id, channel, who, a preview, the unread count and the time. The id " +
        "is what inbox_read, inbox_reply and inbox_draft take.",
      parameters: {
        type: "object",
        properties: {
          channel: {
            type: "string",
            enum: [...COMMS_CHANNELS],
            description: "One channel only. Absent means all four.",
          },
          unreadOnly: { type: "boolean", description: "Only conversations with something unread." },
          query: {
            type: "string",
            description: "Words to match on the name, handle, subject or preview. Every word must match, each may match a different field.",
          },
          limit: { type: "number", description: `How many rows, 1..${INBOX_LIST_MAX}. ${INBOX_LIST_DEFAULT} by default.` },
        },
      },
    },
    async run(args) {
      return answering(async () => {
        const rows = await bridge.list({
          ...(channelArg(args.channel) ? { channel: channelArg(args.channel)! } : {}),
          ...(args.unreadOnly === true ? { unreadOnly: true } : {}),
          ...(str(args.query) ? { query: str(args.query) } : {}),
          limit: limitArg(args.limit),
        });
        if (!rows.length) {
          return "No conversations match that. The inbox may be empty, or the filter may be narrower than what is in it.";
        }
        return JSON.stringify(rows);
      });
    },
  };
}

/**
 * `inbox_read` - one thread, oldest first, and the row stops counting as unread.
 *
 * MARKING IT READ IS PART OF READING IT, and it is the app's to do (`state/comms-inbox.ts` sends the
 * same receipt when a person opens a row). An agent that read a conversation and left the badge on
 * it would leave its owner a queue of things already dealt with.
 */
export function inboxReadTool(bridge: CommsBridge): Tool {
  return {
    tier: "safe",
    schema: {
      name: "inbox_read",
      description:
        "Read one conversation from the workspace inbox, oldest message first, and mark it read. " +
        "`from` is the side: 'them' is the person who wrote in, 'us' is the workspace. A phone row " +
        "reads as one entry per call, with its transcript as the text.",
      parameters: {
        type: "object",
        properties: { id: { type: "string", description: "The conversation id, from inbox_list." } },
        required: ["id"],
      },
    },
    async run(args) {
      return answering(async () => {
        const id = str(args.id);
        if (!id) return "inbox_read needs the id of a conversation - call inbox_list first.";
        return JSON.stringify(await bridge.read({ id }));
      });
    },
  };
}

/**
 * `inbox_reply` - PROPOSE a send. The person's yes is what sends it.
 *
 * The tier is `safe` and that is not a slip. The confirmation this tool needs is the one it holds
 * itself: the loop's own permission dialog is asked BEFORE `run`, from the raw arguments, and
 * `{id: "conv_1", text: "…"}` does not tell a person who `conv_1` is or which channel they are about
 * to speak on. So the tool looks the target up first and then asks with the facts that make the
 * question answerable. Two dialogs over one send would be worse than either: a person shown the same
 * question twice learns to clear the first one without reading it.
 */
export function inboxReplyTool(bridge: CommsBridge): Tool {
  return {
    tier: "safe",
    schema: {
      name: "inbox_reply",
      description:
        "Propose a reply in a workspace conversation. YOU DO NOT SEND IT: the person is shown the " +
        "channel, who it goes to and your exact text, and only their yes sends it. Answers " +
        '{"sent": true} once it has gone, or {"sent": false, "reason": "declined"} when they said ' +
        "no - which is an answer to report, not something to retry or route another way. Write the " +
        "message itself, in the language they wrote in, with nothing about being an assistant.",
      parameters: {
        type: "object",
        properties: {
          id: { type: "string", description: "The conversation id, from inbox_list." },
          text: { type: "string", description: "The message, exactly as it would be sent." },
        },
        required: ["id", "text"],
      },
    },
    async run(args) {
      return answering(async () => {
        const id = str(args.id);
        const text = str(args.text);
        if (!id) return "inbox_reply needs the id of a conversation - call inbox_list first.";
        if (!text) return JSON.stringify({ sent: false, reason: "there was no message to send" });
        const target = await bridge.target({ id });
        // The two doors that are shut before anybody is asked anything. A call is not a thread
        // somebody types into; the app's own composer says the same sentence to the person.
        if (target.channel === "phone") return JSON.stringify({ sent: false, reason: CALLS_NOT_ANSWERABLE });
        if (target.closed) return JSON.stringify({ sent: false, reason: target.closed });
        const allowed = await bridge.askApproval({ target, text });
        if (!allowed) return JSON.stringify({ sent: false, reason: REPLY_DECLINED });
        await bridge.reply({ id, text });
        return JSON.stringify({ sent: true, id, channel: target.channel, to: target.who });
      });
    },
  };
}

/**
 * `inbox_draft` - the composer, filled in, over the right conversation.
 *
 * No approval, because nothing leaves: this is the same field the person types into, with your words
 * already in it and the inbox open in front of them.
 */
export function inboxDraftTool(bridge: CommsBridge): Tool {
  return {
    tier: "safe",
    schema: {
      name: "inbox_draft",
      description:
        "Put a draft reply in the inbox composer for a conversation and open it, for the person to " +
        "edit and send themselves. Nothing is sent. Prefer this when they asked you to write " +
        "something they will look over; use inbox_reply when they asked you to answer someone.",
      parameters: {
        type: "object",
        properties: {
          id: { type: "string", description: "The conversation id, from inbox_list." },
          text: { type: "string", description: "The draft, as you would send it." },
        },
        required: ["id", "text"],
      },
    },
    async run(args) {
      return answering(async () => {
        const id = str(args.id);
        const text = str(args.text);
        if (!id) return "inbox_draft needs the id of a conversation - call inbox_list first.";
        if (!text) return "inbox_draft needs the draft itself. Nothing was written into the composer.";
        const target = await bridge.target({ id });
        await bridge.draft({ id, text });
        return (
          `The draft is in the inbox composer for ${target.who} and the conversation is open. ` +
          "Nothing has been sent: they edit it and press Send. Tell them it is waiting."
        );
      });
    },
  };
}

/** The four tools, in the order a conversation with them goes: look, read, propose, draft. */
export function commsTools(bridge: CommsBridge): Tool[] {
  return [inboxListTool(bridge), inboxReadTool(bridge), inboxReplyTool(bridge), inboxDraftTool(bridge)];
}

/** The four names, so a host can assert on the table without building it. */
export const COMMS_TOOL_NAMES = ["inbox_list", "inbox_read", "inbox_reply", "inbox_draft"] as const;

// ── The engine's verb, and the one read about who answers ────────────────────────────────────────
//
//   1. START a conversation. `inbox_reply` answers a row that exists; nothing opened a new one.
//   2. Say whether the workspace's PUBLIC agent is answering a conversation. The owner asks "is the
//      bot replying to Ada?" and the Mini had no way to know.
//
// `outgoing_message` is the Mac engine's own name and parameter set (`apps/00d/src/tools.ts`
// `buildOutgoingTool`), aliases included, so a skill written on the Mac that says "use
// outgoing_message" keeps working in a tab. What it can do here is narrower than on the Mac, and it
// says so by name rather than pretending: a new EMAIL thread (the only channel a business may open
// cold: social platforms refuse a first message from a business, and the worker has no door for
// one), or a reply by `threadId` through the same door as `inbox_reply`. Posts, comments and
// reactions are the console's.
//
// EVERY SEND IS ASKED ABOUT, ONCE, AND NEVER REMEMBERED: the same rule as `inbox_reply`, and stricter
// than the runtime's `confirm` tier, whose "always" would let the next message to the next person go
// unasked. The worker then applies its own gates on the POST (the plan, the member's `email.send`),
// and a refusal comes back in its own words.
//
// NOTHING HERE LISTENS AND NOTHING HERE ANSWERS BY ITSELF. Auto-replies are the worker's public agent
// (the 2026-09-22 topology ruling). `auto_reply_status` only READS; the switch is the person's, in the
// inbox pane, and only an owner holds it.

/** A new email thread, as the person will be asked about it. */
export interface OutgoingEmailRequest {
  /** The address, validated by `emailAddressOf`. */
  to: string;
  /** The name shown beside it, when one was given and it is not the address itself. */
  toName?: string;
  subject: string;
  text: string;
}

/** What the worker answered a new thread with. `held` is a member's send parked for approval. */
export interface OutgoingEmailResult {
  threadId: string | null;
  held: boolean;
}

/** Whether the public agent answers a conversation, as the worker's two switches say. */
export interface AutoReplyStatus {
  id: string;
  channel: CommsChannelName;
  /** The channel's own switch (`GET …/public-agent`): does its inbound path answer today? Null = unread. */
  channelOn: boolean | null;
  /** The per-conversation switch: true when someone switched the agent off on THIS thread. */
  conversationOff: boolean | null;
  /** Can the person in front of the Mini flip the per-conversation switch? Owner scope only. */
  canToggle: boolean;
}

/** The app's half for the two new tools. Separate from `CommsBridge`, so the four above stay as they were. */
export interface OutgoingBridge {
  /** Ask the person about a NEW email thread. True is a yes and nothing else is. */
  askStartApproval(request: OutgoingEmailRequest): Promise<boolean>;
  /** `POST /v1/email/threads`. Called only after `askStartApproval` answered true. */
  startEmail(request: OutgoingEmailRequest): Promise<OutgoingEmailResult>;
  /** The two switches for one conversation. */
  autoReplyStatus(input: { id: string }): Promise<AutoReplyStatus>;
}

/** The actions the engine's `outgoing_message` knows. Mirrors `OUTGOING_ACTIONS` in `apps/00d`. */
export const OUTGOING_ACTIONS = ["message", "post", "comment", "reply", "react", "email"] as const;

/** A plain address, or null. The worker checks it again; this only refuses what can never deliver. */
export function emailAddressOf(value: string): string | null {
  const m = /<([^<>\s]+@[^<>\s]+)>/.exec(value);
  const candidate = (m ? m[1]! : value).trim();
  return /^[^\s@<>"(),;:]+@[^\s@<>"(),;:]+\.[A-Za-z]{2,}$/.test(candidate) ? candidate.toLowerCase() : null;
}

/** The answer a post, comment or reaction gets, before anybody is asked anything. */
export const OUTGOING_NOT_HERE =
  "posts, comments and reactions are published from the Overblast console, not from 00 Mini";

/** The answer a first message on a social channel gets. */
export const OUTGOING_EMAIL_ONLY =
  "a new conversation can only be started by email here: social platforms do not let a business write first, and web chats and calls start with the customer. To answer someone who already wrote, pass their conversation id from inbox_list as threadId";

/**
 * `outgoing_message` - the engine's verb for anything that leaves, asked about every time.
 *
 * `safe` for the reason `inbox_reply` is: the confirmation is the tool's own, drawn from facts the
 * raw arguments do not carry (who a thread id is, which channel it is on).
 */
export function outgoingMessageTool(bridge: CommsBridge & OutgoingBridge): Tool {
  return {
    tier: "safe",
    schema: {
      name: "outgoing_message",
      description:
        "Send a message on the connected Overblast workspace's channels, as the workspace. YOU DO NOT " +
        "SEND IT: the person is shown where it goes and your exact text, and only their yes sends it. " +
        'Two things work here: action "email" with `to` an email address, `title` the subject and ' +
        "`body` the text starts a NEW email thread; action \"reply\" (or \"message\") with `threadId` a " +
        "conversation id from inbox_list answers in that conversation on its own channel. Answers " +
        '{"sent": true} once it has gone, or {"sent": false, "reason": ...}: a "declined" is the ' +
        "person's no, to report and not to retry another way.",
      parameters: {
        type: "object",
        properties: {
          channel: {
            type: "string",
            description: 'Optional. "email" for a new email thread; for a reply the conversation decides the channel.',
          },
          action: { type: "string", enum: [...OUTGOING_ACTIONS], description: "email | reply | message. post, comment and react are not available here." },
          to: { type: "string", description: "The email address for a new thread (a name in front of it is fine: Ada <ada@example.com>)." },
          threadId: { type: "string", description: "The conversation id from inbox_list, to reply in." },
          title: { type: "string", description: "The subject of a new email thread." },
          body: { type: "string", description: "The message, exactly as it would be sent." },
          message: { type: "string", description: "Alias for body." },
          text: { type: "string", description: "Alias for body." },
          recipient: { type: "string", description: "Alias for to." },
        },
        required: ["action"],
      },
    },
    async run(args) {
      return answering(async () => {
        const action = str(args.action).toLowerCase();
        const text = str(args.body) || str(args.message) || str(args.text);
        const to = str(args.to) || str(args.recipient);
        const threadId = str(args.threadId);
        if (action === "post" || action === "comment" || action === "react") {
          return JSON.stringify({ sent: false, reason: OUTGOING_NOT_HERE });
        }
        if (!(OUTGOING_ACTIONS as readonly string[]).includes(action)) {
          return JSON.stringify({ sent: false, reason: `unknown action "${action.slice(0, 20)}" - use email, reply or message` });
        }
        if (!text) return JSON.stringify({ sent: false, reason: "there was no message to send" });

        // A REPLY, by conversation id: the same two questions `inbox_reply` asks, in the same order.
        if (threadId) {
          const target = await bridge.target({ id: threadId });
          if (target.channel === "phone") return JSON.stringify({ sent: false, reason: CALLS_NOT_ANSWERABLE });
          if (target.closed) return JSON.stringify({ sent: false, reason: target.closed });
          const allowed = await bridge.askApproval({ target, text });
          if (!allowed) return JSON.stringify({ sent: false, reason: REPLY_DECLINED });
          await bridge.reply({ id: threadId, text });
          return JSON.stringify({ sent: true, id: threadId, channel: target.channel, to: target.who });
        }

        // A NEW conversation: email, and only email.
        const channel = str(args.channel).toLowerCase();
        const wantsEmail = action === "email" || channel === "email" || channel === "overblast-email";
        if (!wantsEmail) return JSON.stringify({ sent: false, reason: OUTGOING_EMAIL_ONLY });
        const address = emailAddressOf(to);
        if (!address) {
          return JSON.stringify({
            sent: false,
            reason: to ? `"${to.slice(0, 80)}" is not an email address, so this would never be delivered` : "a new email needs `to`, the address",
          });
        }
        const named = /^(.*?)<[^<>]+>\s*$/.exec(to)?.[1]?.trim().replace(/^"|"$/g, "");
        const request: OutgoingEmailRequest = {
          to: address,
          ...(named && named.toLowerCase() !== address ? { toName: named } : {}),
          subject: str(args.title) || "(no subject)",
          text,
        };
        const allowed = await bridge.askStartApproval(request);
        if (!allowed) return JSON.stringify({ sent: false, reason: REPLY_DECLINED });
        const result = await bridge.startEmail(request);
        return JSON.stringify({
          sent: !result.held,
          ...(result.held ? { held: true, reason: "the workspace holds this member's email for approval before it leaves" } : {}),
          channel: "email",
          to: address,
          subject: request.subject,
          ...(result.threadId ? { threadId: result.threadId } : {}),
        });
      });
    },
  };
}

/**
 * `auto_reply_status` - is the workspace's public agent answering this conversation?
 *
 * Read-only and `safe`. The answer is the two switches the worker keeps, and one sentence that
 * combines them, so a model does not have to work out that an OFF conversation on an ON channel
 * means a person is answering.
 */
export function autoReplyStatusTool(bridge: OutgoingBridge): Tool {
  return {
    tier: "safe",
    schema: {
      name: "auto_reply_status",
      description:
        "Whether the workspace's public agent (the cloud auto-reply, which 00 Mini never replaces) is " +
        "answering one conversation: the channel's switch and the per-conversation switch. Use it " +
        "before answering someone yourself, or when asked 'is the bot replying to X?'. Only the " +
        "person can change the switch, from the inbox.",
      parameters: {
        type: "object",
        properties: { id: { type: "string", description: "The conversation id, from inbox_list." } },
        required: ["id"],
      },
    },
    async run(args) {
      return answering(async () => {
        const id = str(args.id);
        if (!id) return "auto_reply_status needs the id of a conversation - call inbox_list first.";
        const status = await bridge.autoReplyStatus({ id });
        return JSON.stringify({ ...status, answering: autoReplySentence(status) });
      });
    },
  };
}

/** The two switches as one sentence. Exported for the pane, which says the same thing. */
export function autoReplySentence(status: Pick<AutoReplyStatus, "channelOn" | "conversationOff">): string {
  if (status.conversationOff === true) return "no - it was switched off on this conversation, so a person answers here";
  if (status.channelOn === false) return "no - the public agent is off on this channel";
  if (status.channelOn === true && status.conversationOff === false) return "yes - the public agent answers this conversation";
  return "unknown - the workspace did not say";
}

/** Both new tools, in the order a conversation with them goes. */
export function outgoingTools(bridge: CommsBridge & OutgoingBridge): Tool[] {
  return [outgoingMessageTool(bridge), autoReplyStatusTool(bridge)];
}

/** The two names, for a host that asserts on its table without building it. */
export const OUTGOING_TOOL_NAMES = ["outgoing_message", "auto_reply_status"] as const;
