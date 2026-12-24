/**
 * PAGE PROMPTS, THE CONTROLLER (2026-09-27): ask, wait, show once, hand the reference to the visitor's
 * first line, and take the 1-to-5 answer. The hosted chat's `controller`, with the page's pieces passed in, so the same suite drives
 * it with fakes and the DOM is `prompts/view.ts`'s alone.
 *
 * WHEN IT SHOWS: `delaySeconds` after the embed started, only while the tab is showing and the widget is on
 * the page, never while the visitor is typing in the composer (words in the field, or a key in the last
 * 2.5 seconds, pushes it back a second at a time), never after they have written anything on this visit,
 * and once per visitor per prompt (`localStorage`, which a browser may refuse: then once per page view).
 *
 * WHAT IT IS: text the business wrote, drawn as text. It is NOT written into the conversation when it is
 * shown, because most visitors never answer and a thread per page view would bury the inbox; the visitor's
 * first line after it carries its reference (`take`), and the worker writes it into the thread then.
 *
 * Never throws into the page: a failed read is no bubble, a failed answer is a sentence under the buttons.
 */

import {
  bubbleText,
  decide,
  dueAt,
  feedbackBody,
  modelLine,
  readPrompt,
  refusalLine,
  resolveQuery,
  seenKey,
  shownRef,
  SCALE,
  type PagePrompt,
} from "./model.js";
import type { PromptEngagement, ShownPromptRef } from "./engage.js";

/** A door's answer: 0 when the request never went out. `overblast/wire.ts`'s `DoorAnswer`. */
export interface Answer {
  status: number;
  body: Record<string, unknown>;
}

export interface PromptDeps {
  appId: string;
  /** The shape-checked `obp` of this page's address, or "". */
  token: string;
  /** `location.pathname`, as a path. */
  page: string;
  /** `GET …/overblast/page-prompt<query>`. */
  resolve(query: string): Promise<Answer>;
  /** `POST …/overblast/page-prompt/feedback`, device-signed. */
  sendFeedback(body: ReturnType<typeof feedbackBody>): Promise<Answer>;
  /** The tab is showing and the widget is on this page. */
  visible(): boolean;
  /** Words in the composer. */
  draft(): boolean;
  /** The visitor has written something on this visit (the panel's own answer). */
  spoke(): boolean;
  /** Draw the bubble (it is due) or redraw its question (the answer moved on). */
  show(prompt: PagePrompt): void;
  update(): void;
  now?: () => number;
  later?: (fn: () => void, ms: number) => unknown;
  cancel?: (handle: unknown) => void;
  storage?: { get(key: string): string | null; set(key: string, value: string): void };
}

export interface PromptState {
  prompt: PagePrompt | null;
  shownAt: number;
  spoke: boolean;
  engaged: boolean;
  lastKeyAt: number;
  picked: number;
  comment: string;
  sending: boolean;
  answered: boolean;
  error: string;
}

export interface PromptController extends PromptEngagement {
  /** Ask the worker, then wait. Resolves when the answer is in (not when the bubble shows). */
  start(): Promise<void>;
  /** A key in the composer. */
  keyed(): void;
  /** The tab came back, or anything else that is worth a fresh look. */
  poke(): void;
  score(n: number): void;
  comment(text: string): void;
  send(): Promise<void>;
  state: PromptState;
}

const localStore = {
  get(key: string): string | null {
    try {
      return localStorage.getItem(key);
    } catch {
      return null;
    }
  },
  set(key: string, value: string): void {
    try {
      localStorage.setItem(key, value);
    } catch {
      /* this page view only */
    }
  },
};

export function createPromptController(d: PromptDeps): PromptController {
  const now = d.now ?? Date.now;
  const later = d.later ?? ((fn: () => void, ms: number) => setTimeout(fn, ms));
  const cancel = d.cancel ?? ((h: unknown) => clearTimeout(h as ReturnType<typeof setTimeout>));
  const store = d.storage ?? localStore;
  const st: PromptState = {
    prompt: null,
    shownAt: 0,
    spoke: false,
    engaged: false,
    lastKeyAt: 0,
    picked: 0,
    comment: "",
    sending: false,
    answered: false,
    error: "",
  };
  let startedAt = 0;
  let timer: unknown = null;

  const ref = (): ShownPromptRef => shownRef(st.prompt!, d.token, d.page);

  const tick = (): void => {
    if (timer !== null) cancel(timer);
    timer = null;
    if (!st.prompt || st.shownAt) return;
    const verdict = decide({
      now: now(),
      dueAt: dueAt(startedAt, st.prompt.delaySeconds),
      seen: false,
      spoke: st.spoke || d.spoke(),
      visible: d.visible(),
      draft: d.draft(),
      lastKeyAt: st.lastKeyAt,
    });
    if (verdict.action === "skip") return;
    if (verdict.action === "wait") {
      timer = later(tick, verdict.ms);
      return;
    }
    st.shownAt = now();
    store.set(seenKey(d.appId, st.prompt.id), String(st.shownAt));
    d.show(st.prompt);
  };

  const controller: PromptController = {
    state: st,
    async start() {
      startedAt = now();
      try {
        const answer = await d.resolve(resolveQuery(d.token, d.page));
        if (answer.status !== 200) return;
        const prompt = readPrompt(answer.body);
        if (!prompt || store.get(seenKey(d.appId, prompt.id))) return;
        st.prompt = prompt;
        tick();
      } catch {
        /* no bubble */
      }
    },
    keyed() {
      st.lastKeyAt = now();
    },
    poke() {
      if (st.prompt && !st.shownAt) tick();
    },
    take() {
      if (!st.prompt || !st.shownAt) {
        // Written before the bubble came: it never comes now.
        st.spoke = true;
        return null;
      }
      if (st.engaged) return null;
      st.engaged = true;
      return ref();
    },
    line() {
      return st.prompt && st.shownAt ? modelLine(st.prompt) : "";
    },
    score(n) {
      if (st.answered || st.sending || !Number.isInteger(n) || n < 1 || n > SCALE) return;
      st.picked = n;
      st.error = "";
      d.update();
    },
    comment(text) {
      st.comment = text;
    },
    async send() {
      if (!st.prompt?.feedback || !st.shownAt || !st.picked || st.answered || st.sending) return;
      st.sending = true;
      d.update();
      try {
        const answer = await d.sendFeedback(feedbackBody(ref(), st.picked, st.comment));
        const ok = (answer.status >= 200 && answer.status < 300) || answer.status === 409;
        st.answered = ok;
        st.error = ok ? "" : refusalLine(answer.status) ?? "";
      } catch {
        st.error = refusalLine(0) ?? "";
      }
      st.sending = false;
      d.update();
    },
  };
  return controller;
}

/** The bubble's words, for the view and the launcher's line. Re-exported so the view needs one import. */
export { bubbleText };
