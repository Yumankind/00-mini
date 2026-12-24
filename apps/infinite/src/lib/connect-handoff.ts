/**
 * THE RETURN FROM OVERBLAST, HANDED BACK TO THE TAB THAT STARTED IT.
 *
 * *"Sign in to your 00 workspace"* opens the console in a window of its own, and the console sends
 * that window back to `/connect/overblast`. That page is the app (`mini/nav.ts::CONNECT_PATH`), so
 * the window booted a whole second 00 Mini, redeemed the code THERE and walked the rest of the
 * connection in it, while the tab the person had pressed the button in went on saying "Overblast
 * needs a sign-in". The return now finds its way home instead: the window that lands on the return
 * page hands what it carries to the tab that is waiting for it, and closes.
 *
 * ── WHY A BROADCAST CHANNEL AND NOT `window.opener` ────────────────────────────────────────────
 *
 * There is no opener to post to. The sign-in window is opened `noopener` (the console has no business
 * reaching back into this page), and even without that the handle would not survive the trip: the
 * shell is served `Cross-Origin-Opener-Policy: same-origin` (apps/infinite-site/src/headers.ts), so a
 * window that went to the console and came back is in a different browsing-context group from the
 * tab that opened it. What the two DO share is the origin, and a `BroadcastChannel` reaches every
 * same-origin context of this browser whatever opened it. It is same-origin by construction; each
 * message is still checked against this page's origin and read defensively, because a check that is
 * true by construction today is the one nobody re-reads when the transport changes.
 *
 * ── WHAT CROSSES, AND WHAT NEVER DOES ──────────────────────────────────────────────────────────
 *
 * The return as the URL carried it (`ConnectReturn`): a single-use authorization code and the `state`
 * this browser issued, a refusal's sentence, or "the checkout came back". Never a session and never
 * a token: the code is redeemed by the tab that takes it, with the PKCE verifier only this browser
 * holds, and what that answers goes into THAT tab's vault. Nothing is put in a URL.
 *
 * ── WHO TAKES IT ───────────────────────────────────────────────────────────────────────────────
 *
 * One tab, for a sign-in or a refusal: the one whose id the pending sign-in carries
 * (`PendingConnect.tab`), and only while it is listening. A tab takes a message by ANSWERING it,
 * synchronously, before it does anything slow, so the returning window knows within a message's
 * round trip whether to close or to carry on itself.
 *
 * AND NOBODY, OFTEN — which is not a failure. A phone that opened the console as a full-page
 * redirect, a tab that was closed or reloaded in the meantime (a new page has a new id), a background
 * tab the browser has frozen, the landing page (which boots no agent to take a session into): each of
 * them answers nothing, the wait runs out, and the returning window does exactly what it did before
 * this file existed: it boots the app and finishes the sign-in itself.
 */
import type { ConnectReturn } from "./overblast-connect.js";

/** The channel both halves open. One name, spelled once. */
export const HANDOFF_CHANNEL = "00.infinite.overblast-return";

/**
 * How long the returning window waits for a tab to say "mine" before it carries on itself.
 *
 * The answer is synchronous on the other side, so a live tab answers in milliseconds; the rest of the
 * window is for a busy main thread. It is short because it is paid in full by every return nobody is
 * waiting for, on a page that shows nothing while it waits.
 */
export const HANDOFF_WAIT_MS = 1500;

const RETURN = "overblast-return";
const TAKEN = "overblast-return-taken";

/** What one returning window says, and the id its answer must carry. */
export interface HandoffReturn {
  id: string;
  back: Exclude<ConnectReturn, { kind: "none" }>;
}

/** The part of a `BroadcastChannel` these two halves use, so a test can pass its own. */
export interface HandoffChannel {
  postMessage(message: unknown): void;
  addEventListener(type: "message", listener: (event: MessageEvent) => void): void;
  removeEventListener(type: "message", listener: (event: MessageEvent) => void): void;
  close(): void;
}

/** A message id: enough randomness that two windows returning at once never answer each other. */
const ID = /^[A-Za-z0-9_-]{8,64}$/;

/**
 * IS THIS MESSAGE FROM THIS ORIGIN? A `BroadcastChannel` only ever delivers same-origin messages,
 * and says so in `event.origin`; an empty origin (a runtime that does not fill it in) is accepted,
 * anything else that is not ours is not.
 */
export function fromOwnOrigin(eventOrigin: string | undefined, ownOrigin: string): boolean {
  if (!eventOrigin) return true;
  return Boolean(ownOrigin) && eventOrigin === ownOrigin;
}

function readBack(raw: unknown): HandoffReturn["back"] | null {
  if (!raw || typeof raw !== "object") return null;
  const o = raw as Record<string, unknown>;
  const text = (v: unknown, max: number) => (typeof v === "string" && v.length > 0 && v.length <= max ? v : "");
  if (o.kind === "signin") {
    const code = text(o.code, 2048);
    const state = text(o.state, 256);
    return code && state ? { kind: "signin", code, state } : null;
  }
  if (o.kind === "refused") {
    const reason = text(o.reason, 1024);
    return reason ? { kind: "refused", reason } : null;
  }
  if (o.kind === "credits") return { kind: "credits" };
  return null;
}

/** A returning window's message, read defensively: anything on this origin can post to the channel. */
export function readHandoffReturn(data: unknown): HandoffReturn | null {
  if (!data || typeof data !== "object") return null;
  const o = data as Record<string, unknown>;
  if (o.type !== RETURN || typeof o.id !== "string" || !ID.test(o.id)) return null;
  const back = readBack(o.back);
  return back ? { id: o.id, back } : null;
}

/** A tab's "mine", for the window whose id it carries. */
export function isTakenFor(data: unknown, id: string): boolean {
  if (!data || typeof data !== "object") return false;
  const o = data as Record<string, unknown>;
  return o.type === TAKEN && o.id === id;
}

export interface HandOffOptions {
  channel: HandoffChannel;
  id: string;
  ownOrigin: string;
  waitMs?: number;
}

/**
 * THE RETURNING WINDOW'S HALF: say what came back, and wait for a tab to take it.
 *
 * Resolves `true` when a tab of this origin answered for THIS id (the window then closes), `false`
 * when the wait ran out (it then carries on as it always did). The channel is closed either way.
 */
export function handOff(back: HandoffReturn["back"], options: HandOffOptions): Promise<boolean> {
  const { channel, id, ownOrigin } = options;
  return new Promise<boolean>((resolve) => {
    let settled = false;
    const finish = (taken: boolean) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      channel.removeEventListener("message", onMessage);
      try {
        channel.close();
      } catch {
        /* a channel that will not close is garbage-collected with the page */
      }
      resolve(taken);
    };
    const onMessage = (event: MessageEvent) => {
      if (!fromOwnOrigin(event.origin, ownOrigin)) return;
      if (isTakenFor(event.data, id)) finish(true);
    };
    channel.addEventListener("message", onMessage);
    const timer = setTimeout(() => finish(false), options.waitMs ?? HANDOFF_WAIT_MS);
    try {
      channel.postMessage({ type: RETURN, id, back });
    } catch {
      finish(false);
    }
  });
}

export interface ListenOptions {
  channel: HandoffChannel;
  ownOrigin: string;
  /**
   * Will this tab take it? Asked SYNCHRONOUSLY, and a `true` is answered before anything slow is
   * started, so the returning window is not left waiting on a redemption. The work itself is the
   * caller's, started from inside this call and not awaited here.
   */
  take: (back: HandoffReturn["back"]) => boolean;
}

/** THE WAITING TAB'S HALF: listen for returns and take the ones that are this tab's. Answers the stop. */
export function listenForHandoff(options: ListenOptions): () => void {
  const { channel, ownOrigin, take } = options;
  const onMessage = (event: MessageEvent) => {
    if (!fromOwnOrigin(event.origin, ownOrigin)) return;
    const message = readHandoffReturn(event.data);
    if (!message) return;
    if (!take(message.back)) return;
    try {
      channel.postMessage({ type: TAKEN, id: message.id });
    } catch {
      /* the other window times out and finishes the sign-in itself; this tab's redemption then loses
         the race for the single-use code and says so, which is the honest outcome */
    }
  };
  channel.addEventListener("message", onMessage);
  return () => {
    channel.removeEventListener("message", onMessage);
    try {
      channel.close();
    } catch {
      /* nothing to do */
    }
  };
}

/**
 * The return page's address with the return taken off it: `code`, `state`, `credits` and the two
 * error fields go, and the path stays, so a reload of a window that could not close itself boots an
 * ordinary app rather than handing the same spent code over again.
 */
export function withoutReturn(href: string): string {
  try {
    const url = new URL(href);
    for (const key of ["code", "state", "credits", "error", "error_description"]) url.searchParams.delete(key);
    return url.toString();
  } catch {
    return href;
  }
}
