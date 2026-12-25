/**
 * A TURN THAT A PAGE LOAD CUT, CARRIED ON ON THE NEXT PAGE.
 *
 * On a classic multi-page site `page_open` is a real load (`chat/in-place.ts` could not move in place),
 * and the embed's JavaScript dies with the old page in the middle of the agent's turn. The transcript
 * was always parked across that (`park` in `panel.ts`); what was lost was the turn itself: the visitor
 * landed on the right page and the agent never said another word.
 *
 * So just before a real load in the middle of a model turn the panel leaves a NOTE in `sessionStorage`:
 * when, where it is going, and the visitor's question. Nothing else: the transcript is already parked,
 * and anything more would be a second copy of the conversation to keep in step. The next page takes the
 * note ONCE (it is removed the moment it is read, valid or not, so a later reload never replays it) and,
 * when it is under two minutes old and was written for the page now showing, the panel runs a HIDDEN
 * turn: no visitor bubble, no line in the parked transcript, only the agent carrying on.
 *
 * Two minutes because a load takes seconds; a note older than that is a tab restored from yesterday, and
 * a turn resumed there would be the agent speaking out of nowhere. The PATH must match because a
 * redirect (a sign-in wall, a 404 page) is not the page the agent meant to show, and carrying on there
 * would fill or point at the wrong thing.
 */

export interface ResumeNote {
  at: number;
  /** The absolute URL the agent opened; empty when the visitor went by themselves, to any page of the site. */
  url: string;
  /** The visitor's last question, the one the turn was answering. */
  question: string;
}

export const RESUME_MAX_AGE_MS = 120_000;

export const resumeKey = (ref: string): string => `infinite-agent:resume:${ref}`;

type Store = Pick<Storage, "getItem" | "setItem" | "removeItem">;

/** Leave the note. `store` is for the tests; the panel's is this tab's `sessionStorage`. */
export function leaveResume(ref: string, note: ResumeNote, store?: Store): void {
  try {
    (store ?? sessionStorage).setItem(resumeKey(ref), JSON.stringify(note));
  } catch {
    /* storage refused: the next page restores the transcript and simply does not carry on */
  }
}

/** Take the note, exactly once: removed on read, and answered only when fresh and for `path`. */
export function takeResume(ref: string, path: string, store?: Store, now = Date.now()): ResumeNote | null {
  try {
    const s = store ?? sessionStorage;
    const raw = s.getItem(resumeKey(ref));
    if (!raw) return null;
    s.removeItem(resumeKey(ref));
    const note = JSON.parse(raw) as ResumeNote;
    const age = now - note.at;
    return age >= 0 && age < RESUME_MAX_AGE_MS && (!note.url || new URL(note.url).pathname === path) ? note : null;
  } catch {
    return null;
  }
}

/**
 * The hidden turn's words, to the MODEL (so English, and no i18n key): the conversation so far, because
 * the brain on this page is a new one with no memory of the last, and what to do next.
 *
 * Built by the brain (`brain-impl.ts::resume`), so the sentence is `m/brain.js`'s bytes and not `e.js`'s:
 * the core only imports the note half of this file, and the bundler leaves this function out of it.
 */
export function continuation(question: string, path: string, recap: string, moved = false): string {
  if (moved) {
    return `${recap ? `The conversation so far:\n${recap}\n\n` : ""}(The visitor went to ${path} before you had answered: "${question}". Answer that now. A request you were sending or changing may already have gone through: look at their requests before you send or change it again.)`;
  }
  return `${recap ? `The conversation so far:\n${recap}\n\n` : ""}(You opened ${path} to continue the visitor's request: "${question}". Read this page with page_current and carry on: fill or point at what they need. Do not repeat what you already said.)`;
}

export interface CarryOnDeps {
  /** Resolves once a workspace brain could have been attached, or it is clear none will be. */
  settled: Promise<unknown>;
  /** The connection's "Connecting securely…" hold (`send-state.ts::heldForConnection`), or null. */
  held(): Promise<unknown> | null;
  /** A brain, nothing in flight, the widget shown here and no person on the conversation. */
  can(): boolean;
  /** The hidden turn (`Brain.resume`): the agent's bubble and nothing of the visitor's. */
  run(): Promise<unknown>;
}

/**
 * Carry the turn on, once there is something to carry it: after the brain had its chance to arrive and
 * after the connection's hold. No brain (the site search, or a local model this page has not loaded
 * again) is no continuation: the note is already gone and the transcript is simply there to read.
 */
export async function carryOn(d: CarryOnDeps): Promise<void> {
  await d.settled;
  await d.held();
  if (d.can()) await d.run();
}
