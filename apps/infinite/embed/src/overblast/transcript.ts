/**
 * THE CONVERSATION DOOR (§OB4) — every exchange on a linked site lands in the workspace's website
 * inbox, where the team already reads every other website chat.
 *
 * `POST /infinite/apps/:id/overblast/transcript`, device-signed, `{ turnId, visitor, agent, page, at }`,
 * 204. The worker writes the visitor's line as `dm.received` and the agent's as `dm.sent`, and it
 * NEVER schedules the auto reply agent, whatever the workspace's website rule says, because the
 * embed has already answered and answering twice is the failure that door exists to prevent.
 *
 * ── A TURN IS A PAIR, AND IT IS SENT WHEN IT IS COMPLETE ───────────────────────────────────────
 *
 * What the panel reports is one line at a time (`onChat`), so the joiner below holds the visitor's
 * line until the answer to it arrives and then sends both as one turn. Three things close a turn
 * with `agent: null` instead, and each of them is a real thing that happens:
 *
 *   · the visitor writes twice before an answer comes;
 *   · a person on the team has taken the conversation over (§OB4's `agentPaused`), so there is no
 *     agent answer coming at all and the team needs to see the question NOW;
 *   · the visit ends with a question in flight (`pagehide`).
 *
 * A turn with no answer is also the one the worker notifies on, which is exactly right: it is a
 * website chat with nobody answering it.
 *
 * ── IDEMPOTENT, CLIPPED, AND NEVER RETRIED IN A LOOP ──────────────────────────────────────────
 *
 * `turnId` is latched by the worker for a day, so a retry after a dropped response writes nothing
 * twice. Each side is clipped HERE to the worker's own 8 KB, because "never truncate silently" means
 * the clip happens where the words are. A refused post is not retried: this runs on somebody else's
 * website, and a visitor's browser retrying a write to a third party in a loop is the one shape this
 * whole feature must not have.
 */

import { callDoor, asRefusal, type WorkspaceDoor, type WorkspaceRefusal } from "./wire.js";
import { takePagePrompt, type ShownPromptRef } from "../prompts/engage.js";
import { takeFiledReport } from "../report/meet.js";

/** The worker's `TRANSCRIPT_MAX_TEXT`. Each side of a turn, in characters. */
export const TRANSCRIPT_MAX_TEXT = 8000;
/** The worker's cap on `page`, which is a path and a query and never an origin. */
export const TRANSCRIPT_MAX_PAGE = 512;
/** The worker's `TRANSCRIPT_MAX_ATTACHMENTS`: pictures on one visitor line. */
export const TRANSCRIPT_MAX_ATTACHMENTS = 4;

/**
 * 16 random bytes as 22 base64url characters: inside the worker's 8 to 64 band by construction.
 *
 * The four lines are written here rather than imported from `registry/device.ts`, which has the same
 * helper: that file is the device KEY, it belongs to `m/registry.js`, and pulling it into this
 * bundle for one encoder would put a signer in a module that is only allowed to be handed one.
 */
export function newTurnId(): string {
  const bytes = new Uint8Array(16);
  crypto.getRandomValues(bytes);
  let bin = "";
  for (const b of bytes) bin += String.fromCharCode(b);
  const b64 = typeof btoa === "function" ? btoa(bin) : Buffer.from(bin, "binary").toString("base64");
  return b64.replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

export interface TranscriptTurn {
  visitor: string;
  /**
   * Pictures the visitor sent with this line (website chat phase 5): the upload door's URLs, which the
   * worker accepts only when they are this visitor's own uploads (`bad_attachment` otherwise).
   */
  attachments?: string[];
  /** Null when nobody answered: the visitor wrote again, or a person has the conversation. */
  agent: string | null;
  /** `location.pathname + location.search`. The origin is never sent; the worker reads it off Origin. */
  page?: string;
  /**
   * THE BUBBLE THIS LINE ANSWERS (page prompts, 2026-09-27; `prompts/engage.ts`): on the visitor's first line
   * after a page prompt was shown, so the worker writes the bubble into the conversation once, just before
   * their words, as the hosted chat's `/messages` does with its own `pagePrompt`.
   */
  pagePrompt?: ShownPromptRef;
  /**
   * THE PROBLEM REPORT THIS TURN OPENED, so the
   * team reading the thread sees where the report came from. Read off `report/meet.ts` when the turn is sent.
   * The worker's door picks the fields it knows today and drops the rest, so this is sent now and kept
   * once the worker reads `body.feedback`.
   */
  feedback?: { reportId: string };
}

export type TranscriptResult = { ok: true } | { ok: false; refusal: WorkspaceRefusal };

export interface TranscriptPoster {
  post(turn: TranscriptTurn): Promise<TranscriptResult>;
}

export interface TranscriptOptions {
  door: WorkspaceDoor;
  /** Injected so a test pins the body rather than the clock. */
  now?: () => number;
  turnId?: () => string;
}

export function createTranscriptPoster(opts: TranscriptOptions): TranscriptPoster {
  const now = opts.now ?? Date.now;
  const id = opts.turnId ?? newTurnId;
  return {
    async post(turn) {
      const visitor = turn.visitor.trim().slice(0, TRANSCRIPT_MAX_TEXT);
      const attachments = (turn.attachments ?? []).slice(0, TRANSCRIPT_MAX_ATTACHMENTS);
      // A picture with no words is a line; nothing at all is not.
      if (!visitor && !attachments.length) return { ok: true };
      const agent = turn.agent?.trim() ? turn.agent.trim().slice(0, TRANSCRIPT_MAX_TEXT) : null;
      const page = turn.page ? turn.page.slice(0, TRANSCRIPT_MAX_PAGE) : undefined;
      const answer = await callDoor(opts.door, "POST", "/transcript", {
        turnId: id(),
        visitor,
        agent,
        ...(page ? { page } : {}),
        ...(attachments.length ? { attachments } : {}),
        ...(turn.pagePrompt ? { pagePrompt: turn.pagePrompt } : {}),
        ...(turn.feedback ? { feedback: { reportId: turn.feedback.reportId } } : {}),
        at: new Date(now()).toISOString(),
      });
      if (answer.status === 204 || answer.status === 200) return { ok: true };
      return { ok: false, refusal: asRefusal(answer, "transcript") };
    },
  };
}

export interface TurnJoiner {
  /** The visitor said something (with pictures, maybe). Flushes a question that never got an answer. */
  visitor(text: string, attachments?: string[]): void;
  /** The agent answered. Closes the turn in flight and sends it. */
  agent(text: string): void;
  /** Send whatever is in flight with no answer: the tab is going, or a person has taken over. */
  flush(): void;
  /** What is waiting for an answer, for a test and for nothing else. */
  pending(): string | null;
}

export interface JoinerOptions {
  poster: TranscriptPoster;
  /** The path the turn happened on, read per turn because a `page_open` moves the visitor. */
  page?: () => string | undefined;
  /** A refused post, so the caller can stop posting rather than fail in silence. */
  onRefusal?: (refusal: WorkspaceRefusal) => void;
}

/**
 * The pairing rule, kept out of the panel and out of the poster: the panel says what was said, the
 * poster says how a turn is sent, and this says what a turn IS. Pure enough to be a test with no
 * network and no DOM, which is the reason it is its own object.
 */
export function createTurnJoiner(opts: JoinerOptions): TurnJoiner {
  let waiting: string | null = null;
  let pictures: string[] = [];
  let where: string | undefined;
  let answering: ShownPromptRef | null = null;

  const send = (visitor: string, agent: string | null, page: string | undefined): void => {
    const attachments = pictures;
    const pagePrompt = answering;
    const feedback = takeFiledReport();
    pictures = [];
    answering = null;
    void opts.poster
      .post({
        visitor,
        agent,
        ...(page ? { page } : {}),
        ...(attachments.length ? { attachments } : {}),
        ...(pagePrompt ? { pagePrompt } : {}),
        ...(feedback ? { feedback } : {}),
      })
      .then((result) => {
        if (!result.ok) opts.onRefusal?.(result.refusal);
      });
  };

  return {
    visitor(text, attachments) {
      if (waiting !== null) send(waiting, null, where);
      waiting = text;
      pictures = attachments ?? [];
      where = opts.page?.();
      // Read when the line is SAID, not when its turn is sent: the answer to it may take a while.
      answering = takePagePrompt();
    },
    agent(text) {
      if (waiting === null) return;
      const question = waiting;
      waiting = null;
      send(question, text, where);
    },
    flush() {
      if (waiting === null) return;
      const question = waiting;
      waiting = null;
      send(question, null, where);
    },
    pending: () => waiting,
  };
}
