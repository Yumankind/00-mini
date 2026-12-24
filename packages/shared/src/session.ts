// ---------------------------------------------------------------------------
// WebSocket protocol (client <-> 00d)
// ---------------------------------------------------------------------------

import type { FilledPrompt } from "./prompt-fill.js";
import type { PromptScreen, ScreenMark } from "./live-screens-wire.js";

/** Messages a client sends to the engine. */
/** An image attached to a prompt (base64, no data-url prefix) — passed through to Pi's multimodal input. */
/**
 * CONVERSATION REFERENCES ON TASKS — one namespace, two sources.
 *
 * An Overblast conversation's id is canonical across the platform and this app: the engine keys its
 * local overblast-channel threads by the platform's own conversationId (email excepted, bridged via
 * emailConvId), so a task's `conversationId` can carry it verbatim and both sides resolve it.
 *
 * Channels that exist ONLY on this app (telegram-as-user, Signal, iMessage, WhatsApp, Discord…)
 * have no platform id at all — their thread ids are channel-native and mean nothing to the
 * workspace. When one of those is referenced from a task it travels PREFIXED, so it can never be
 * mistaken for (or collide with) a platform conversation, and so any client can route it back to
 * the agent and channel it lives on: `00:{agentId}:{channel}:{threadId}`.
 */
export function localConversationRef(agentId: string, channel: string, threadId: string): string {
  return `00:${agentId}:${channel}:${threadId}`;
}
export function parseConversationRef(
  ref: string,
): { kind: "local"; agentId: string; channel: string; threadId: string } | { kind: "overblast"; id: string } {
  if (ref.startsWith("00:")) {
    const rest = ref.slice(3);
    const a = rest.indexOf(":");
    const b = rest.indexOf(":", a + 1);
    if (a > 0 && b > a) {
      return { kind: "local", agentId: rest.slice(0, a), channel: rest.slice(a + 1, b), threadId: rest.slice(b + 1) };
    }
  }
  return { kind: "overblast", id: ref };
}

export interface PromptImage {
  data: string;
  mimeType: string;
}

/**
 * One slice of what is sitting in the model's context window.
 *
 * No provider reports a breakdown — an LLM API answers with one number for the prompt and that is
 * all. So these are what the ENGINE can tell apart: the system prompt it assembled, the tool schemas
 * it registered, and the transcript it can read back per role. Every one of them is `estimated`,
 * because the only honest way to size a string you did not tokenize is chars/4 (pi's own heuristic,
 * which deliberately runs a little hot).
 */
export interface ContextSegment {
  key:
    | "system"
    | "tools"
    /** System prompt and tool schemas together, INFERRED from the first turn's prompt size, for a
     *  conversation the engine has no recorded frame for. One segment because the inference cannot
     *  separate the two — and far better than the alternative, which is an "Unaccounted" block
     *  covering most of the window. */
    | "preamble"
    | "summary"
    | "user"
    | "assistant"
    | "thinking"
    | "toolResults"
    | "attachments"
    | "other";
  /** Display name, chosen engine-side so every client names the same slice the same way. */
  label: string;
  tokens: number;
  /** Always true today. Kept explicit so a provider that ever DOES report a component can say so. */
  estimated: boolean;
  /** How many of the thing (tool schemas, images) — often more use than its token count. */
  count?: number;
}

/** The composition of a conversation's context window: the stacked bar behind the usage donut. */
export interface SessionContextComposition {
  segments: ContextSegment[];
  /** What the segments add up to. */
  estimatedTotal: number;
  /** The provider's own context size, when there is a trustworthy reading — the number the donut
   *  divides by the window. Absent right after a compaction, when it is genuinely unknown. */
  measured?: number;
  contextWindow?: number;
  /** The estimate came out LARGER than the measured total. Nothing is wrong: chars/4 overestimates,
   *  and caching means a re-sent prompt is not re-tokenized. The bar is then read as proportions. */
  overshoot: boolean;
  /** Did we know the system-prompt and tool-schema sizes? False means those two segments are missing
   *  entirely (the agent has not built a session since this engine learned to record them), and the
   *  panel says so rather than letting the bar imply the prompt is free. */
  frameKnown: boolean;
  /** The prompt and tools appear as ONE inferred `preamble` segment rather than two measured ones.
   *  Distinct from `frameKnown: false` alone, which would mean they are missing entirely. */
  frameInferred?: boolean;
  /** When the prompt/tools were last measured (ISO). */
  frameAt?: string;
}

/** Token/message usage for a session — live from pi, or read back from its stored transcript. */
export interface SessionStatsSummary {
  userMessages: number;
  assistantMessages: number;
  toolCalls: number;
  totalMessages: number;
  /**
   * `reasoning` is present only where the provider reports it (OpenAI and Google do; Anthropic's
   * adapter never sets the field). It is a SUBSET of `output`, not a sibling — a renderer that shows
   * both must subtract, or it counts the same tokens twice. Absent means "not reported", which is
   * not the same as zero and must never be shown as one.
   */
  tokens: { input: number; output: number; cacheRead: number; cacheWrite: number; total: number; reasoning?: number };
  /** Estimated cost in USD (0 for local/CLI models). */
  cost: number;
  /** What fills the window, segment by segment. Absent for a CLI brain, whose history is claude's or
   *  codex's and not ours to take apart. */
  composition?: SessionContextComposition;
  /**
   * Where these numbers came from, for a popover that must never imply more freshness than it has.
   *
   *  - `live`       — pi's loaded session, answering right now.
   *  - `snapshot`   — kept in memory from this conversation's last completed turn, this engine run.
   *  - `transcript` — read back from the session file. Still the provider's own per-turn numbers,
   *                   summed; this is what makes a conversation legible after an engine restart.
   */
  source?: "live" | "snapshot" | "transcript";
  /**
   * How full the model's context window is right now. Absent when the session's model doesn't
   * report one (pi omits it). `tokens`/`percent` are null in the window right after a compaction,
   * before the next assistant reply re-establishes a real usage number — that is "unknown", NOT
   * "zero", and a meter must render it as such rather than snapping to empty.
   */
  contextUsage?: { tokens: number | null; contextWindow: number; percent: number | null };
  /**
   * The context figure is the ENGINE'S ESTIMATE rather than a provider's count.
   *
   * True only where nobody reported a real one: a CLI conversation whose transcript carries no usage
   * records, read back after a restart. Everywhere else — pi live, a pi transcript, a CLI turn whose
   * own output carried token counts — the number is measured, and the UI must not apologise for it.
   */
  contextEstimated?: boolean;
  /**
   * Are these the engine's LIVE numbers for a loaded conversation, or a snapshot kept from that
   * session's last completed turn?
   *
   * Pi holds one conversation loaded per agent and the slot changes hands constantly (a background
   * task, a scheduled run, an answer delivered into another session), so "not loaded" is the normal
   * state of a conversation you replied in a minute ago. Answering it with nothing at all reads as
   * "usage never updates"; answering with the LIVE session's numbers would put another
   * conversation's totals under this transcript. So a snapshot travels, and says that it is one.
   *
   * Absent means live (older callers and any path that never snapshots).
   */
  live?: boolean;
  /** When a snapshot was taken (ISO). Present only with `live: false`. */
  asOf?: string;
}

/** How hard the model is asked to think before answering. Mirrors pi's ThinkingLevel. */
export type SessionThinkingLevel = "off" | "minimal" | "low" | "medium" | "high" | "xhigh" | "max";

/**
 * The live session's thinking setting, as a picker can render it. `supported: false` (with an empty
 * `available`) is the honest answer for a model with no reasoning mode AND for an agent with no live
 * pi session to ask — the UI hides the control either way.
 */
export interface SessionThinkingInfo {
  supported: boolean;
  current: SessionThinkingLevel | null;
  available: SessionThinkingLevel[];
}

export type ClientMessage =
  | { type: "subscribe"; agentId: string }
  | { type: "unsubscribe"; agentId: string }
  | {
      type: "prompt";
      agentId: string;
      text: string;
      images?: PromptImage[];
      /** If a turn is already running: "followUp" (queue after, default) or "steer" (interrupt with this). */
      streamingBehavior?: "steer" | "followUp";
      /** Working folder (relative to the workspace root) to run this turn in. "" = root. Applied before
       *  the turn so TODOS.md, the header actions + the agent's inline context all scope to it. */
      workingFolder?: string;
      /**
       * Ids of the AGENTS the operator "@"-mentioned in this message (MentionRef kind "agent").
       *
       * This is consent, not context: it is the ONLY thing that lets the agent use `message_agent` to
       * talk to another agent on this machine, and only for this turn. The mention's expansion still
       * travels inside `text` like every other ref — this field exists because the engine must not have
       * to parse prose to know who the operator introduced.
       */
      mentionedAgents?: string[];
      /**
       * The filled-in starting prompt this message WAS, when it came from a skill's `newSession`
       * entry with blanks (see prompt-fill.ts).
       *
       * Decoration, and only decoration: `text` above is already the whole message and is the only
       * thing the model is given. This rides beside it so the transcript can redraw the sentence
       * with its answers as pills instead of as flat prose. The engine stores it on the session
       * LINE and hands it back with the history; it never reaches a model, and a client that omits
       * it loses a drawing, never a word.
       */
      filled?: FilledPrompt;
      /**
       * The screen this message is about: the engine attaches that surface's picture —
       * a saved comment's frame when `frameId` names one, else a capture taken now — with `marks` burned in,
       * and ends `text` with one short line saying what was marked. Honoured on a relayed socket only when
       * the worker's grant assertion says `comments: true`.
       */
      screen?: PromptScreen;
      /** 0..20 marks on that screen, in normalised coordinates (only beside `screen`). */
      marks?: ScreenMark[];
    }
  /** Abort the agent's currently running turn. */
  | { type: "stop"; agentId: string }
  /** App-level heartbeat — sent on an interval by the client so a half-open socket (laptop sleep,
   *  Wi-Fi switch) that still LOOKS open gets caught quickly instead of relying on TCP timeouts.
   *  Answered with "pong"; short-circuited before normal message dispatch. */
  | { type: "ping" };

/**
 * Whether two session-id strings name the SAME session. They're equal, or one is the other with an
 * "<ISO-timestamp>Z_" prefix: the engine's live session id (Pi's `session.sessionId`) is a bare UUID
 * like "019f38ce-…", while the stored filename / sessions-list / continue / meeting-origin id is
 * "<timestamp>Z_<UUID>". Anywhere these two layers meet — scoping streamed chat/transcript events,
 * matching a meeting to the session that started it — compare with this, because a strict === drops
 * everything whose id came from the other layer. Suffix-matched on the full (unique) UUID, so distinct
 * sessions never collide, and "cli-*" pseudo-ids only ever match themselves.
 */
export function sameSession(a?: string | null, b?: string | null): boolean {
  if (!a || !b) return false;
  if (a === b) return true;
  return a.endsWith(`_${b}`) || b.endsWith(`_${a}`);
}

/**
 * The wall-clock start of a session, in epoch-ms, or undefined when the id carries no timestamp.
 * CLI/task session ids are minted as `<ISO>_cli...` with `:`/`.` swapped for `-`
 * (e.g. "2026-07-23T16-03-29-782Z_cli-task"); the stored-file spelling is "<ISO>Z_<uuid>". Both begin
 * with a parseable timestamp, so we reverse the swap on the leading `YYYY-MM-DDTHH-MM-SS-mmmZ` token.
 * Bare-uuid live ids (Pi) have no prefix → undefined, meaning "can't scope by time".
 */
export function sessionStartMs(sessionId?: string | null): number | undefined {
  if (!sessionId) return undefined;
  const m = /^(\d{4}-\d{2}-\d{2})T(\d{2})-(\d{2})-(\d{2})-(\d{3})Z/.exec(sessionId);
  if (!m) return undefined;
  const ms = Date.parse(`${m[1]}T${m[2]}:${m[3]}:${m[4]}.${m[5]}Z`);
  return Number.isNaN(ms) ? undefined : ms;
}

/**
 * Strip the federation hub's "[Remote-operator context: …]" preamble that gets prepended to the first
 * relayed message of a peer session. It's context FOR THE AGENT, not content the operator typed — so
 * every human-facing surface (chat transcripts, session titles) should render the message without it.
 */
export function stripOperatorContext(text: string): string {
  return text.replace(/^\s*\[Remote-operator context:[^\]]*\]\s*/, "");
}

/** What an "@" in the composer pointed at. See MentionRef. */
export type MentionKind = "agent" | "conversation" | "file" | "workspace-file";

/**
 * One "@…" the operator picked in the composer.
 *
 * The composer keeps the textarea plain text — what you see is `@Label` and nothing else — and tracks
 * these spans beside it. On send, the message SHOWN stays the compact text while the agent also gets
 * a "[Mentioned context — …]" block resolving each ref (see buildMentionContext in the web client),
 * which stripMentionContext takes back off for every human-facing surface.
 */
export interface MentionRef {
  kind: MentionKind;
  /** The agent id, `${channel}/${threadId}` for a conversation, or the path for a file. */
  id: string;
  /** What was picked, in full: the agent's display name, the conversation's name, or the path. */
  label: string;
  /** The literal text (without "@") inserted into the draft — the label with its spaces hyphenated,
   *  so the token survives as ONE word and can be found again by a plain substring check. */
  token: string;
  /** Conversation only: where the thread lives, and which agent can read it back. */
  channel?: string;
  threadId?: string;
  agentId?: string;
}

/**
 * Strip the composer's "[Mentioned context — …]" block — the expansion of the operator's "@" mentions,
 * appended after their text so the agent can resolve them. Like the remote-operator preamble above,
 * it is context FOR THE AGENT: every human-facing surface shows the compact "@Label" message instead.
 *
 * The block always ends on a line of its own containing just "]", which is what bounds the match (a
 * thread id or a quoted message may well contain a bracket). Global, so a message is clean even if a
 * later edit left the block somewhere other than the end.
 */
export function stripMentionContext(text: string): string {
  return text.replace(/\n*\[Mentioned context [—-][\s\S]*?\n\]/g, "");
}

/**
 * True for a first-run onboarding kickoff prompt — the silent turn the create flow (and the chat
 * view's onboarding resume) sends so a brand-new agent opens the conversation: "(You have just been
 * created/opened by the operator …)". It's stage direction FOR THE AGENT, not something the operator
 * typed, so transcript-serving endpoints and session titles drop it — the visible history starts
 * with the agent's greeting.
 */
export function isOnboardingKickoff(text: string): boolean {
  return /^\(You have just been (created|opened) by the operator\b/.test(text.trim());
}

/**
 * A single entry in a stored session's transcript (from GET .../main-session or .../sessions/:id/messages).
 * A `tool` entry mirrors the live `chat.tool` stream (args from the call, output/diff from its result)
 * so a re-opened conversation renders the SAME tool blocks the live view showed — not just text.
 */
export type SessionMessage =
  /** `from` = who sent it, when the message arrived from an authenticated paired device: the device
   *  fingerprint plus the best name known for it. Absent for the host operator's own local messages,
   *  and for everything recorded before a machine started attributing. */
  /** `filled` = the skill starting-prompt this message was composed from, when it was one: the
   *  template, its blanks and the answers, so the transcript can redraw the sentence instead of
   *  showing only the prose it composed to. Absent everywhere else — and absent, harmlessly, on a
   *  transcript that travelled through a surface which does not carry it. */
  | { role: "user"; text: string; ts?: string; from?: { fp: string; name?: string }; filled?: FilledPrompt }
  | { role: "assistant"; text: string; ts?: string }
  | {
      role: "tool";
      tool: string;
      args?: unknown;
      output?: string;
      diff?: string;
      diffStats?: { added: number; removed: number };
      /** Workspace-relative image paths this tool returned (a screenshot the agent looked at). Rendered
       *  inline so the operator sees the same picture the agent did, instead of a base64 wall. */
      images?: string[];
      ts?: string;
    };

/**
 * WHO wrote a user message, on a machine where more than one person can: the paired device's
 * fingerprint, plus the best name known for it. A shared machine's sessions carry it; everywhere else
 * it is absent and the message renders exactly as it always has — the operator's own words need no
 * byline.
 */
export interface MessageFrom {
  fp: string;
  name?: string;
}
