/**
 * `InfiniteAgent.feedback` — THE PAGE API THE FEEDBACK LIBRARY BORROWS THIS EMBED'S DEVICE THROUGH
 *.
 *
 * A report and a chat on the same page should be ONE visitor: the task points at the conversation and
 * the conversation shows the task. The embed already has a registered device whose conversation is
 * `webchat_ia-<appId>-<deviceId>`, so the library signs its report with THAT device instead of its own, and the
 * worker links the task to the conversation. Four calls, nothing more:
 *
 *   · `device()`   — `{ appId, deviceId }`, or null before the device is registered and for the rest of
 *                    the page after "Forget me on this device".
 *   · `sign(s)`    — base64url raw r‖s ECDSA P-256 over the UTF-8 of `s`, with the device key; refuses
 *                    anything that is not the five-line feedback string for this device
 *                    (`report/sign.ts`, applied beside the key in `m/registry.js`), with an `Error` named
 *                    `FeedbackSignError` whose `code` says why.
 *   · `announce(caps, open?)` — the library says it is here and what this device can do, and
 *                    hands the function that opens its sheet. Called again whenever something changes;
 *                    an announcement without `open` keeps the opener it had.
 *   · `open(opts)` — the embed's agent (or the page) asks for a report: the library's sheet when one was
 *                    announced and can report, else the embed's own report card when the owner turned
 *                    the pointer on, else `{ filed: false, reason: "unavailable" }`.
 *
 * The object is built here from injected parts, so every rule is a test with no window and no key.
 */

import { mergeCapabilities, toCapabilities, type FeedbackCapabilities } from "./caps.js";
import type { FeedbackSignCode, FeedbackSignError } from "./sign.js";

export type { FeedbackCapabilities };

/** What `open` is asked for. `message` prefills the sheet; nothing is sent until the visitor sends it. */
export interface FeedbackOpenOptions {
  message?: string;
  category?: "bug" | "idea" | "question" | "other";
  /** Start with pointing at the part of the page that is wrong. */
  pick?: boolean;
  /** The chat turn this report came out of, when the caller knows it. */
  turnId?: string;
  trigger?: "agent" | "api" | "button" | "error_prompt";
}

/** What `open` answers, whoever filed it. `reference` is what the visitor is told ("R-1042"). */
export interface FeedbackOpenResult {
  filed: boolean;
  reportId?: string;
  reference?: string;
  /** Why nothing was filed: `cancelled`, `unavailable`, `rate_limited`, or the door's own code. */
  reason?: string;
}

/** The library's sheet, as it hands it over in `announce`. */
export type FeedbackOpener = (opts: FeedbackOpenOptions) => Promise<FeedbackOpenResult>;

/** The page API, as it sits on `window.InfiniteAgent.feedback`. */
export interface FeedbackPageApi {
  device(): { appId: string; deviceId: string } | null;
  sign(canonical: string): Promise<string>;
  announce(caps: FeedbackCapabilities, open?: FeedbackOpener): void;
  open(opts?: FeedbackOpenOptions): Promise<FeedbackOpenResult>;
  /**
   * THE LIBRARY'S ERROR PROMPT, SAID BY THE CHAT: a bubble from the launcher.
   * Resolves when it has gone: `{ shown: false }` when the chat would not show it (the panel open, the visitor
   * typing, nothing that can report, one already up), else `{ shown: true, outcome }`. Added by `report/mount.ts`.
   */
  nudge?(req: { text: string; reason?: string }): Promise<{ shown: boolean; outcome?: "tapped" | "dismissed" | "expired" }>;
}

/** The `infinite:ready` event's `detail`. */
export interface InfiniteReadyDetail {
  feedback: true;
}

export interface FeedbackApiDeps {
  /** The registry state as last read or written (`registry/gate.ts::state`). */
  state(): { appId: string | null; deviceId: string | null; forgotten?: boolean };
  /** The key's own signer (`m/registry.js`); null when that module will not load. May throw `FeedbackSignError`. */
  sign(canonical: string): Promise<string | null>;
  /** The embed's own answer for its own pointer (`report/caps.ts::ownCapabilities`), read live. */
  own(): FeedbackCapabilities;
  /** The embed's own report card, for `open` with no library. */
  openOwn(opts: FeedbackOpenOptions): Promise<FeedbackOpenResult>;
  /** Something about the answer changed (an announcement): the brain re-reads per run anyway. */
  changed?(): void;
}

export interface FeedbackApiHandle {
  api: FeedbackPageApi;
  /** The capabilities in force: the library's when it can report, else the embed's own. */
  capabilities(): FeedbackCapabilities;
  /** The library's sheet, when one was announced and can report now. */
  library(): FeedbackOpener | null;
}

/** An answer from another script, re-typed. Anything unreadable is "not filed". */
export function toOpenResult(raw: unknown): FeedbackOpenResult {
  if (typeof raw !== "object" || raw === null) return { filed: false, reason: "no_answer" };
  const r = raw as Record<string, unknown>;
  const s = (v: unknown): string | undefined => (typeof v === "string" && v ? v.slice(0, 200) : undefined);
  if (r.filed === true) {
    const reportId = s(r.reportId);
    const reference = s(r.reference) ?? reportId;
    return { filed: true, ...(reportId ? { reportId } : {}), ...(reference ? { reference } : {}) };
  }
  return { filed: false, reason: s(r.reason) ?? "not_filed" };
}

/**
 * The same error `report/sign.ts` throws, made here without importing it: that file rides in `m/registry.js`,
 * and a value import from this module would make it a chunk the monitoring-only payload pays for.
 */
function refuse(code: FeedbackSignCode, message: string): FeedbackSignError {
  return Object.assign(new Error(message), { name: "FeedbackSignError" as const, code });
}

export function createFeedbackApi(deps: FeedbackApiDeps): FeedbackApiHandle {
  let libraryCaps: FeedbackCapabilities | null = null;
  let opener: FeedbackOpener | null = null;

  const device = (): { appId: string; deviceId: string } | null => {
    const s = deps.state();
    return !s.forgotten && s.appId && s.deviceId ? { appId: s.appId, deviceId: s.deviceId } : null;
  };

  const capabilities = (): FeedbackCapabilities => {
    const own = deps.state().forgotten ? { ...deps.own(), available: false } : deps.own();
    return mergeCapabilities(own, libraryCaps);
  };

  const library = (): FeedbackOpener | null => (libraryCaps?.available && opener ? opener : null);

  const api: FeedbackPageApi = {
    device,
    async sign(canonical) {
      // The two answers this side knows without the key. The string itself is judged beside the key
      // (`registry/client.ts::signFeedback`, `report/sign.ts`), which throws the other codes.
      if (deps.state().forgotten) throw refuse("forgotten", "This visitor asked this device to forget them.");
      if (!device()) throw refuse("no_device", "This browser has no device registered yet.");
      const signature = await deps.sign(canonical);
      if (!signature) throw refuse("unavailable", "The device key could not be reached just now.");
      return signature;
    },
    announce(caps, open) {
      libraryCaps = toCapabilities(caps);
      if (typeof open === "function") opener = open;
      deps.changed?.();
    },
    async open(opts = {}) {
      const lib = library();
      if (lib) {
        try {
          return toOpenResult(await lib(opts));
        } catch {
          return { filed: false, reason: "library_failed" };
        }
      }
      if (capabilities().available) return deps.openOwn(opts);
      return { filed: false, reason: "unavailable" };
    },
  };

  return { api, capabilities, library };
}

/**
 * `infinite:ready`, ON `window`, ONCE PER DEVICE: a library that loaded before the embed listens for it
 * and looks at `InfiniteAgent.feedback` again. Returns the announcer, which remembers the last device it
 * spoke for, so a second registration on the same page (a new device) is announced too and the same one
 * twice is not.
 */
export function readyAnnouncer(emit: (detail: InfiniteReadyDetail) => void): (deviceId: string | null) => boolean {
  let said: string | null = null;
  return (deviceId) => {
    if (!deviceId || deviceId === said) return false;
    said = deviceId;
    emit({ feedback: true });
    return true;
  };
}
