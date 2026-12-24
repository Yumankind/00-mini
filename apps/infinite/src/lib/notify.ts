/**
 * WHETHER A VISITOR'S MESSAGE IS ALLOWED TO INTERRUPT — the pure half (2026-09-12).
 *
 * ── THE FOUR RULES, IN THE ORDER THEY ARE APPLIED ───────────────────────────────────────────────
 *
 *  1. **The conversation on screen is never news.** It is already under the person's eyes — the same
 *     rule `arrivalToast` has carried since the sidebar round, and it applies to all three channels.
 *     A tone for the message you are reading is the most annoying notification there is.
 *  2. **An unchecked kind is silence, not a filter on the numbers.** No toast, no notification, no
 *     sound — and the sidebar's counters still move, because "do not interrupt me about leads" is not
 *     "hide my leads". That split is the whole reason the checkboxes are safe to offer.
 *  3. **The toast is for a tab somebody is looking at.** It lives at the bottom of the thread column
 *     for six seconds; fired into a hidden tab it expires unseen, and the person comes back to a
 *     sidebar counter that has moved and no idea why. Hidden tab → the browser notification instead.
 *  4. **A notification needs the switch, and the switch is off until asked for.** Permission is the
 *     browser's business (`state/notifications.ts` asks for it on the toggle, from the click, which
 *     is the only place a browser will grant it).
 *
 * ── THE SOUND MOVED OUT, 2026-09-12 (the eight tones) ──────────────────────────────────────────
 *
 */
import type { InboxItem } from "../registry/client.js";
import { TONE_KINDS, type ToneKind } from "./tones.js";
import type { Arrival } from "./inbox.js";

/** Which kinds a person wants to be interrupted about. All three, until they say otherwise. */
export interface NotifyKinds {
  lead: boolean;
  task: boolean;
  message: boolean;
}

/**
 * WHICH OF THE EIGHT TONES ARE ALLOWED TO SOUND — one checkbox each, under the master switch.
 *
 * All eight are ON, and the master switch (`sound`) is OFF: a person who turns the sound on is
 * asking to hear the app, not to then go and tick eight boxes. Turning one off is silence about that
 * one thing and nothing else — the toast, the notification and the counters are untouched, the same
 * split `NotifyKinds` makes.
 */
export type NotifyTones = Record<ToneKind, boolean>;

/** Every tone on. The shape a fresh browser starts with, and what a missing field reads back as. */
export function allTonesOn(): NotifyTones {
  return Object.fromEntries(TONE_KINDS.map((kind) => [kind, true])) as NotifyTones;
}

/**
 * What the three switches and the three checkboxes remember, stored under `NOTIFICATIONS_KEY`.
 *
 */
export interface NotifySettings {
  browser: boolean;
  sound: boolean;
  kinds: NotifyKinds;
  /** The eight tones, one checkbox each. Only consulted when `sound` is on. */
  tones: NotifyTones;
}

export const DEFAULT_NOTIFY_SETTINGS: NotifySettings = {
  browser: false,
  sound: false,
  kinds: { lead: true, task: true, message: true },
  tones: allTonesOn(),
};

/**
 * A stored object read back tolerantly: a file written before a field existed, or with a `kinds` that
 * is not an object, must still open as settings rather than as a crash on a screen about notifications.
 */
export function readNotifySettings(stored: unknown): NotifySettings {
  const raw = (stored ?? {}) as Partial<NotifySettings> & {
    kinds?: Partial<NotifyKinds>;
    tones?: Partial<NotifyTones>;
  };
  const kinds: Partial<NotifyKinds> = raw.kinds && typeof raw.kinds === "object" ? raw.kinds : {};
  const tones: Partial<NotifyTones> = raw.tones && typeof raw.tones === "object" ? raw.tones : {};
  return {
    browser: raw.browser === true,
    sound: raw.sound === true,
    kinds: {
      lead: kinds.lead !== false,
      task: kinds.task !== false,
      message: kinds.message !== false,
    },
    // Only an explicit `false` silences a tone, which is what makes a NINTH motif safe to add: a
    // browser holding a file written before it existed reads it as on, the way it reads a kind.
    tones: Object.fromEntries(TONE_KINDS.map((kind) => [kind, tones[kind] !== false])) as NotifyTones,
  };
}

/** What a plain copy for IndexedDB looks like — see `state/notifications.ts` for why it is plain. */
export function storableNotifySettings(settings: NotifySettings): NotifySettings {
  return {
    browser: settings.browser,
    sound: settings.sound,
    kinds: { ...settings.kinds },
    tones: { ...settings.tones },
  };
}

/** The checkboxes as the set `shouldSound` takes. Empty when the master switch is off. */
export function enabledTones(settings: NotifySettings): Set<ToneKind> {
  return new Set(TONE_KINDS.filter((kind) => settings.tones[kind]));
}

/** The three channels, as one answer. Every field false is "the counters move and nothing else does". */
export interface NotifyDecision {
  toast: boolean;
  notification: boolean;
  sound: boolean;
}

const NOTHING: NotifyDecision = { toast: false, notification: false, sound: false };

/**
 * WHAT TO DO ABOUT ONE ARRIVING ITEM.
 *
 * `visible` is `!document.hidden` at the moment the drain landed, passed in rather than read, because
 * the four facts this takes are exactly the four a test needs to set.
 */
export function notifyFor(
  item: Pick<InboxItem, "kind" | "deviceId">,
  settings: NotifySettings,
  visible: boolean,
  openDeviceId: string | null,
): NotifyDecision {
  // Rule 1: what is on screen is not news, in any channel.
  if (openDeviceId && item.deviceId === openDeviceId) return NOTHING;
  // Rule 2: an unchecked kind is silence. The sidebar's counters are not this function's business.
  if (!settings.kinds[item.kind]) return NOTHING;
  return {
    // Rule 3.
    toast: visible,
    // Rule 4.
    notification: settings.browser && !visible,
    sound: settings.sound,
  };
}

// ── The local notification's own two strings ────────────────────────────────────────────────────

/** How much of a stranger's message a notification carries. A notification is a line, not a letter. */
export const NOTIFY_BODY_MAX = 140;

/**
 * The body: what the visitor actually said, on one line, cut on a word boundary.
 *
 * The TITLE is the toast's own sentence (`arrivalSentence`, `lib/inbox.ts`) — written once, keyed
 * once, and the same words in both channels, so a person who has seen one recognises the other. The
 * body is the only thing a notification adds, and what it adds is the message.
 */
export function notifyBody(text: string, max = NOTIFY_BODY_MAX): string {
  const flat = text.replace(/\s+/g, " ").trim();
  if (flat.length <= max) return flat;
  const cut = flat.slice(0, max);
  const space = cut.lastIndexOf(" ");
  return `${(space > max / 2 ? cut.slice(0, space) : cut).trimEnd()}…`;
}

/**
 * One live notification per conversation, so a visitor writing three times replaces their own line
 * rather than stacking three. The same rule `lib/push-notification.ts` applies to a push, for the same
 * reason, and a different prefix so a local line and a pushed one never overwrite each other.
 */
export function notifyTag(arrival: Pick<Arrival, "deviceId">): string {
  return `infinite-arrival-${arrival.deviceId}`;
}
