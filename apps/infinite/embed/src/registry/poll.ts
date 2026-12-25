/**
 * THE VISITOR'S SIDE OF A CONVERSATION — waiting for the owner's reply.
 *
 * WHY POLLING AND NOT A SOCKET: the reply may come in a minute or in a day, and the visitor is on
 * somebody else's website with a panel that closes when they navigate away. A socket held open on
 * every page of every site running the embed would be a cost with no matching benefit — there is
 * nothing to stream. Thirty seconds is the plan's own "webchat pattern" cadence and it is slow
 * enough that a visitor who leaves the panel open for an hour costs the registry 120 signed GETs.
 *
 * WHY IT ONLY RUNS WHILE THE PANEL IS OPEN: a closed panel has nowhere to put a reply. The loader
 * starts this when the panel opens and stops it when it closes or the tab goes away, so a site with
 * a thousand readers and no open panels makes no calls at all — the same rule as the rest of Phase 3.
 *
 * WHY REPLIES ARE DEDUPED BY `mid` AND NOT BY A CURSOR: what the poller has to decide is "have I
 * already SHOWN this reply", and no timestamp answers that — the worker's own `since` on this route
 * is a `repliedAt` and always returns an unanswered item whatever the cursor says, which is right for
 * the wire and says nothing about what reached the panel. So the poller re-reads its own short list
 * (twenty items an hour at the outside) and remembers the mids it has spoken.
 *
 * ── THE CADENCE IS NOW A CHOICE, AND PRESENCE MAKES IT (2026-09-11) ───────────────────────────────
 *
 * The route takes `wait=<seconds>` and holds the request until a reply newer than `since` lands. A
 * HELD request is the right shape when somebody is actually there to answer — the reply appears in
 * the panel the second it is written, for one request rather than for sixty — and the wrong shape
 * when nobody is: an owner who is away would have the visitor's browser hold a connection open for
 * as long as the panel stays open, for an answer that is coming tomorrow.
 *
 * So `pollCadence` reads the card's `ownerOnline` and says which it is, and the poller obeys: one
 * held request at a time while the owner is online, one slow round a minute while they are away.
 * `since` IS sent on the held requests — a hold is defined against a cursor, and without one the
 * worker would have an unanswered item to return immediately every single time.
 */

import type { MessagesResult, RegistryClient, TeamReply, VisitorMessage } from "./client.js";
import { DEFAULT_INBOX_CAPS } from "./caps.js";

export const POLL_INTERVAL_MS = 30_000;
/** An owner who is not there is not going to answer inside a minute. */
export const AWAY_POLL_INTERVAL_MS = 60_000;
/** The worker clamps `wait` to this, so asking for more is asking to be clamped. */
export const MAX_HOLD_SECONDS = 25;
/**
 * The floor between two held requests.
 *
 * A hold that returns at once — a worker deployed without the hold, a proxy that buffers, a reply
 * that was already there — must not become a request loop on a stranger's website. One second is
 * invisible to a person and is the difference between 25 requests a minute and 25 000.
 */
export const HOLD_GAP_MS = 1_000;

export type PollCadence = { hold: true; waitSeconds: number } | { hold: false; intervalMs: number };

/**
 * Held while the owner is there, slow while they are not. `null` — this browser has not been told —
 * is treated as away: the cheap shape is the one to be wrong in.
 */
export function pollCadence(ownerOnline: boolean | null, maxWaitSeconds?: number): PollCadence {
  if (ownerOnline !== true) return { hold: false, intervalMs: AWAY_POLL_INTERVAL_MS };
  const asked = typeof maxWaitSeconds === "number" && Number.isFinite(maxWaitSeconds) && maxWaitSeconds > 0
    ? Math.trunc(maxWaitSeconds)
    : DEFAULT_INBOX_CAPS.maxWaitSeconds;
  return { hold: true, waitSeconds: Math.min(MAX_HOLD_SECONDS, asked) };
}

/** How often a CLOSED chat looks for a reply, and when it does at all (`loader.ts`, 2026-12-25). */
export const SLOW_LOOK_MS = 60_000;
export const slowLookDue = (s: { open: boolean; hidden: boolean; wrote: boolean }): boolean => s.wrote && !s.open && !s.hidden;

/** What one round asks for. `since` is the newest reply this poller has shown; `wait` holds. */
export interface PollRequest {
  since: string | null;
  wait?: number;
}

export interface PollerOptions {
  poll: (request: PollRequest) => Promise<MessagesResult>;
  /** Called once per reply, in the order the owner sent them. */
  onReply: (message: VisitorMessage) => void;
  /** Called when a poll is refused, so the panel can say so once rather than every 30 s. */
  onRefusal?: (code: string, message: string) => void;
  /** Every answer carries `ownerOnline` — re-read after the hold, which is the point of reading it. */
  onPresence?: (online: boolean | null) => void;
  /**
   * A LINKED APP'S OTHER HALF (§OB4). The same poll answers the workspace's side of this device's
   * website chat, so a person on the team taking over needs no second request and no socket.
   *
   * `onTeamReply` is called once per line the embed did not write, oldest first and deduped by id,
   * exactly as the owner's own replies are. `onPaused` fires only when the answer CHANGES, because
   * the panel says a sentence about it and a sentence every thirty seconds is not a conversation.
   */
  onTeamReply?: (reply: TeamReply) => void;
  onPaused?: (paused: boolean) => void;
  /** The shape of the next round. Absent ⇒ the fixed `intervalMs` below, which is what it always was. */
  cadence?: () => PollCadence;
  intervalMs?: number;
  /** Injectable timers, so the cadence is a test and not a wait. */
  setTimer?: (fn: () => void, ms: number) => unknown;
  clearTimer?: (handle: unknown) => void;
}

export interface ReplyPoller {
  /** Idempotent: opening a panel that is already polling does nothing. */
  start(): void;
  stop(): void;
  running(): boolean;
  /** One round now, off the schedule — what "the visitor just sent something" does. */
  tick(): Promise<void>;
  /** One round with NO hold, whatever the cadence says — the look straight after a post. */
  peek(): Promise<void>;
  /** The mids whose replies have already been shown. */
  seen(): string[];
  /** The cursor: the newest `repliedAt` this poller has shown, or null. */
  cursor(): string | null;
}

export function createReplyPoller(opts: PollerOptions): ReplyPoller {
  const interval = opts.intervalMs ?? POLL_INTERVAL_MS;
  const setTimer = opts.setTimer ?? ((fn, ms) => setTimeout(fn, ms));
  const clearTimer = opts.clearTimer ?? ((handle) => clearTimeout(handle as ReturnType<typeof setTimeout>));
  const shown = new Set<string>();
  /** The team's lines already put in the transcript (§OB4), kept apart from the owner's own mids. */
  const shownTeam = new Set<string>();
  /** Null until a linked app's poll has said anything, so the first answer is always reported. */
  let paused: boolean | null = null;
  let handle: unknown = null;
  let live = false;
  let lastRefusal = "";
  let since: string | null = null;
  /** What the cadence said on the way OUT of the last round — what `schedule` then waits for. */
  let lastCadence: PollCadence = { hold: false, intervalMs: interval };

  const round = async (held: boolean): Promise<void> => {
    const cadence = opts.cadence?.() ?? { hold: false as const, intervalMs: interval };
    lastCadence = cadence;
    const request: PollRequest = { since, ...(held && cadence.hold ? { wait: cadence.waitSeconds } : {}) };
    const result = await opts.poll(request);
    if (!result.ok) {
      // Said ONCE. A registry that is down must not fill a visitor's transcript with the same
      // sentence twice a minute.
      if (result.code !== lastRefusal) {
        lastRefusal = result.code;
        opts.onRefusal?.(result.code, result.message);
      }
      return;
    }
    lastRefusal = "";
    // Presence is re-read AFTER the hold: an owner who was online when the request went out may have
    // gone by the time it comes back, and the whole reason the answer carries it is that gap.
    if (result.ownerOnline !== undefined) opts.onPresence?.(result.ownerOnline);
    /**
     * THE WORKSPACE'S SIDE (§OB4), read before the owner's own replies: a person who has taken the
     * conversation over is the reason the next question will not be answered by the agent, and the
     * panel has to know that before it draws anything else this round.
     */
    if (result.workspace) {
      if (result.workspace.agentPaused !== paused) {
        paused = result.workspace.agentPaused;
        opts.onPaused?.(paused);
      }
      for (const reply of result.workspace.team) {
        // A worker that answered a line with no id of its own is deduped on its words and its time,
        // which is the pair that makes a message: two identical lines a minute apart are two lines.
        const key = reply.id || `${reply.createdAt ?? ""}:${reply.text}`;
        if (shownTeam.has(key)) continue;
        shownTeam.add(key);
        opts.onTeamReply?.(reply);
      }
    }
    // Oldest first: the worker answers newest-first, and a conversation reads the other way.
    const replies = result.messages.filter((m) => m.reply && !shown.has(m.mid)).reverse();
    for (const message of replies) {
      shown.add(message.mid);
      if (message.repliedAt && (since === null || message.repliedAt > since)) since = message.repliedAt;
      opts.onReply(message);
    }
  };

  const schedule = (): void => {
    if (!live) return;
    handle = setTimer(() => {
      void round(true).finally(schedule);
    }, lastCadence.hold ? HOLD_GAP_MS : lastCadence.intervalMs);
  };

  return {
    start() {
      if (live) return;
      live = true;
      // The cadence in force decides the FIRST gap too, so a panel opened on an online owner goes
      // into a hold a second later rather than waiting a minute for its first look.
      lastCadence = opts.cadence?.() ?? { hold: false, intervalMs: interval };
      schedule();
    },
    stop() {
      live = false;
      if (handle !== null) clearTimer(handle);
      handle = null;
    },
    running: () => live,
    tick: () => round(true),
    peek: () => round(false),
    seen: () => [...shown],
    cursor: () => since,
  };
}

/**
 * Convenience: the poller a panel wants, reading this browser's own device conversation.
 *
 * Takes the one METHOD and not the whole client, so the loader can hand it `registry/gate.ts` — the
 * client itself is `m/registry.js` and is not in this browser yet when the panel is built.
 */
export function pollerFor(
  client: Pick<RegistryClient, "pollMessages">,
  onReply: (message: VisitorMessage) => void,
  extra: Partial<PollerOptions> = {},
): ReplyPoller {
  return createReplyPoller({
    poll: (request) => client.pollMessages(request.since, request.wait),
    onReply,
    ...extra,
  });
}
