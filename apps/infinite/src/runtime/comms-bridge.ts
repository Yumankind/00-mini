/**
 * THE COMMS TOOLS' APP HALF: the wire, the person, and the one switch that decides they exist.
 *
 * `packages/agent-runtime/src/tools-comms.ts` declares four tools over a `CommsBridge` and knows
 * nothing else: not the worker's addresses, not the session JWT, not how a person is asked anything.
 * This file is that bridge, and it is thin on purpose - every call below is a call the INBOX PANE
 * already makes, through `state/comms-inbox.ts`, over the same doors and the same credential. One
 * reader of the worker's answers, one place a refusal is read, one cache. A second road to the same
 * routes would be a second thing to fix the next time the worker moves one.
 *
 * ── THE TOOLS EXIST ONLY WHILE THE INBOX DOES ──────────────────────────────────────────────────
 *
 * AND ABSENT MEANS ABSENT (the A5 finding, `packages/agent-runtime/src/tools.ts`): a registered tool
 * IS a claim of ability, and no description talks a model out of using a tool it can see. An agent
 * with `inbox_reply` on a browser with no workspace would tell its owner it had written to somebody.
 * So the table is emptied when the gate shuts, and `buildFullRules` says WHY there are none and
 * where the switch is (prompt-text.ts, the Outgoing paragraph).
 *
 * `setExtraTools` is the runtime's door for exactly this (contract revision 2026-09-11 (e)): each
 * call replaces the previous extras, the NEXT run sees the new table, and a run in flight keeps the
 * one it started with. The watcher is `immediate`, so a browser that was already signed in when the
 * agent booted gets the tools on the first turn and not on the second.
 *
 * ── WHY THIS IS NOT WIRED IN `bootstrap.ts` ────────────────────────────────────────────────────
 *
 * The obvious home for a tool table is where the rest of it is built, and it cannot be: the inbox
 * store reaches the agent's own runtime for its drafts (`state/conversation.ts` → `state/agent.ts` →
 * `runtime/bootstrap.ts`), so a bootstrap that imported the store would close a cycle through the
 * boot of the whole app. `App.vue` imports this file instead, being the one module nothing imports.
 */
import { watch } from "vue";
import {
  commsTools,
  outgoingTools,
  type AutoReplyStatus,
  type OutgoingBridge,
  type OutgoingEmailRequest,
  type CommsBridge,
  type CommsChannelName,
  type CommsListQuery,
  type CommsTarget,
  type CommsToolRow,
  type CommsToolThread,
  type Tool,
} from "@00/agent-runtime";
import { channelLabel, filterCommsRows, replyDoor, type CommsRow } from "../lib/comms-inbox.js";
import { setExtraToolSource } from "./extra-tools.js";
import { askOnce } from "../state/approvals.js";
import { activateWorkspaceId } from "../state/activate-brain.js";
import {
  autoReplyStatusFor,
  commsGate,
  commsRowById,
  commsRowsForAgent,
  fetchCommsThread,
  postCommsReply,
  proposeCommsDraft,
  startCommsEmail,
} from "../state/comms-inbox.js";

/** Epoch ms, as a model can read it. Null stays null: an invented clock is worse than no clock. */
function iso(at: number | null): string | null {
  if (!at) return null;
  const date = new Date(at);
  return Number.isFinite(date.getTime()) ? date.toISOString() : null;
}

/** A loaded row, as compact as the tool's contract wants it. */
function toolRow(row: CommsRow): CommsToolRow {
  return {
    id: row.id,
    channel: row.channel as CommsChannelName,
    platform: row.platform,
    name: row.name,
    handle: row.handle,
    subject: row.subject,
    preview: row.preview,
    unread: row.unread,
    at: iso(row.at),
  };
}

/**
 * WHO A REPLY WOULD GO TO, in the words a person would use to recognise them.
 *
 * It is read by nobody but the approval dialog and the tool's own answer, so it is the NAME and the
 * handle, never the conversation id: "Ada (@ada)" is a question somebody can answer and
 * "conv_7f21c…" is a string they would have to go and look up while a run waits on them.
 */
function whoOf(row: CommsRow): string {
  return row.handle && row.handle !== row.name ? `${row.name} (${row.handle})` : row.name;
}

/** The bridge the four tools (and, since 2026-09-23, `outgoing_message` and `auto_reply_status`) are built over. */
export function createCommsBridge(): CommsBridge & OutgoingBridge {
  return {
    async list(query: CommsListQuery): Promise<CommsToolRow[]> {
      const rows = await commsRowsForAgent();
      // The SAME filter the chips, the toggle and the search box apply, so "what did you find?" and
      // what is on screen cannot answer differently.
      const shown = filterCommsRows(rows, {
        channel: (query.channel as CommsRow["channel"] | undefined) ?? null,
        query: query.query ?? "",
        unreadOnly: query.unreadOnly === true,
      });
      return shown.slice(0, query.limit ?? shown.length).map(toolRow);
    },

    async read({ id }): Promise<CommsToolThread> {
      const { row, messages } = await fetchCommsThread(id);
      return {
        id: row.id,
        channel: row.channel as CommsChannelName,
        messages: messages.map((message) => ({ from: message.who, at: iso(message.at), text: message.text })),
      };
    },

    async target({ id }): Promise<CommsTarget> {
      // The list first, because an id the agent quoted from a run an hour ago may be a row this
      // browser has since dropped, and "no such conversation" is a better answer than a POST into a
      // door built from nothing.
      await commsRowsForAgent();
      const row = commsRowById(id);
      if (!row) throw new Error(`No conversation ${id} in this workspace's inbox.`);
      const cid = activateWorkspaceId.value;
      // The door's own sentence when there is no door, which is the same one the pane shows where it
      // cannot draw a composer. The phone case never gets this far: the tool refuses it by channel.
      const door = cid ? replyDoor(row, cid) : null;
      return {
        id: row.id,
        channel: row.channel as CommsChannelName,
        who: whoOf(row),
        closed: door ? (door.kind === "none" ? door.why : null) : "No workspace is connected here.",
      };
    },

    /**
     * THE QUESTION, AND THE ONLY THING THAT SENDS ANYTHING.
     *
     * `askOnce` puts it in the same queue the loop's own permissions use, so a send proposed while a
     * `write` is already waiting lines up behind it rather than replacing the dialog under the
     * person's finger, and a closing tab answers it (`refuseAll`). What they READ is the three facts
     * that make the question answerable: which channel, who it goes to, and the message itself,
     * word for word, as `inbox_reply` would send it.
     */
    async askApproval({ target, text }): Promise<boolean> {
      return askOnce({
        name: "inbox_reply",
        args: { channel: channelLabel(target.channel as CommsRow["channel"]), to: target.who, message: text },
      });
    },

    async reply({ id, text }): Promise<void> {
      await postCommsReply(id, text);
    },

    async draft({ id, text }): Promise<void> {
      await proposeCommsDraft(id, text);
    },

    /**
     * A NEW EMAIL, asked about with the three facts that make it answerable: who, the subject, and
     * the text word for word. Same queue as every other question (`askOnce`), no "always".
     */
    async askStartApproval(request: OutgoingEmailRequest): Promise<boolean> {
      return askOnce({
        name: "outgoing_message",
        args: {
          channel: channelLabel("email"),
          to: request.toName ? `${request.toName} <${request.to}>` : request.to,
          subject: request.subject,
          message: request.text,
        },
      });
    },

    async startEmail(request: OutgoingEmailRequest) {
      return startCommsEmail(request);
    },

    async autoReplyStatus({ id }): Promise<AutoReplyStatus> {
      const status = await autoReplyStatusFor(id);
      const row = commsRowById(id);
      if (status.channelOn === null && status.conversationOff === null && status.errors.length) {
        throw new Error(status.errors[0]);
      }
      return {
        id,
        channel: (row?.channel ?? "social") as CommsChannelName,
        channelOn: status.channelOn,
        conversationOff: status.conversationOff,
        canToggle: status.canToggle,
      };
    },
  };
}

/** The four tools, built over a bridge. Exported for the test that checks what the gate hands over. */
export function buildCommsTools(bridge: CommsBridge & OutgoingBridge = createCommsBridge()): Tool[] {
  return [...commsTools(bridge), ...outgoingTools(bridge)];
}

/**
 * Keep the agent's table in step with the gate, for the life of the app.
 *
 * Returns the watcher's stop function, which only a test calls: the app installs this once and the
 * inbox is a standing capability, not a pane's.
 *
 * THROUGH `setExtraToolSource`, never `setExtraTools` itself (runtime/extra-tools.ts): `mac_run` has
 * its own switch and its own watcher, and two callers of a method that REPLACES the table would take
 * each other's tools away: silently, on whichever of the two changed last.
 */
export function installCommsTools(runtime: unknown, bridge: CommsBridge & OutgoingBridge = createCommsBridge()): () => void {
  const host = runtime as { setExtraTools?: (tools: Tool[]) => unknown } | null;
  if (!host || typeof host.setExtraTools !== "function") return () => {};
  // The four inbox tools and, under the SAME gate, the engine's `outgoing_message` and the
  // read-only `auto_reply_status` (2026-09-23): an agent with no inbox has nobody to write to.
  const tools = buildCommsTools(bridge);
  return watch(commsGate, (gate) => setExtraToolSource(runtime, "comms", gate === "ready" ? tools : []), {
    immediate: true,
  });
}
