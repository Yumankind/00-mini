/**
 * HOW OFTEN TO ASK "IS 00 RUNNING ON THIS COMPUTER?" — and when to stop asking.
 *
 * THE BUG THIS FILE IS. The companion probe was a `setInterval` at twenty seconds, and the companion
 * is a process most people have never started. So on a deployed app, with nothing on port 4600, the
 * console filled with `net::ERR_CONNECTION_REFUSED` — three every minute, forever, on every open tab.
 * **A page cannot suppress that line.** The browser writes it from the network stack before any of
 * our code is reached; there is no handler, no flag and no fetch option that hides a refused
 * connection. So the only honest fix is to ASK FEWER TIMES, and this is the schedule that does it.
 *
 * THE LADDER. While nothing has ever answered in this tab: 2 s, 5 s, 15 s, 60 s — and then stop.
 * Five requests in total, spread over a minute and a half, which is long enough for somebody who is
 * typing `00d companion` in a terminal right now and short enough that the console gets five lines
 * and never a sixth. Once it answers, the steady poll takes over (twenty seconds: a companion is a
 * process a person kills by closing a terminal, and nothing tells the page). When it stops
 * answering, it is the same ladder again from the top, and the same give-up at the end of it.
 *
 * GIVING UP IS A STATE, NOT A FAILURE. It is what the picker's Retry button is for: a person who
 * has just started the companion presses it, the ladder goes back to its first rung, and the whole
 * thing costs one request. Every other action that NEEDS the companion (pairing, a git push, opening
 * the card) restarts it too, because wanting the companion is the best evidence there is that it
 * might now be there.
 *
 * Pure, so the table above is a test rather than a comment (`test/companion-schedule.test.ts`).
 */

/** The five states the card, the picker and the Git pane all read. Defined here because the schedule
 *  is the one thing that must know them without importing the store that holds them. */
export type CompanionStatus = "idle" | "probing" | "found" | "paired" | "unreachable" | "not-a-desktop";

/** The rungs, in order, after the 1st, 2nd, 3rd and 4th refusal. */
export const COMPANION_BACKOFF_MS = [2_000, 5_000, 15_000, 60_000] as const;

/** How many refusals in a row before the ladder stops. One more than the rungs: the last rung is
 *  followed by one final attempt, and THAT one is where it gives up. */
export const COMPANION_MAX_ATTEMPTS = COMPANION_BACKOFF_MS.length + 1;

export const COMPANION_STEADY_MS = 20_000;

/** Did this probe reach a companion? The two states that mean yes. */
export function companionAnswered(state: CompanionStatus): boolean {
  return state === "found" || state === "paired";
}

/**
 * How long to wait before the next probe — or `null` for "do not probe again".
 *
 * @param attempt      how many refusals have happened IN A ROW, including the one just now. Zero
 *                     when the last probe answered.
 * @param lastState    what that probe ended in.
 * @param steadyMs     the interval to use while it is answering.
 *
 * `null` has two meanings and both are "stop": a phone has no `00d` to find and must never be asked
 * again, and five refusals in a row is the give-up the card turns into a sentence with a button.
 */
export function nextProbeDelay(
  attempt: number,
  lastState: CompanionStatus,
  steadyMs: number = COMPANION_STEADY_MS,
): number | null {
  // There is no engine on a phone and there never will be one: not a rung, not a retry, nothing.
  if (lastState === "not-a-desktop") return null;
  if (companionAnswered(lastState)) return steadyMs;
  // A refusal. `attempt` is 1-based; anything lower is a caller that has not asked yet, and the
  // first rung is the right answer for it.
  const rung = Math.max(1, Math.floor(attempt));
  if (rung >= COMPANION_MAX_ATTEMPTS) return null;
  return COMPANION_BACKOFF_MS[rung - 1] ?? null;
}

/** True once the ladder has run out — what `gaveUp` is set from, said in one place. */
export function companionGaveUp(attempt: number, lastState: CompanionStatus): boolean {
  if (companionAnswered(lastState) || lastState === "not-a-desktop") return false;
  return nextProbeDelay(attempt, lastState) === null;
}
