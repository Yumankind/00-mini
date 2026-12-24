/**
 * THE THREE CHANNELS AN ARRIVAL CAN REACH A PERSON THROUGH — the impure half (2026-09-12).
 *
 * ── ONE DIRECTION, AND THE ONE CALLBACK THAT KEEPS IT THAT WAY ─────────────────────────────────
 *
 * ── WHAT "NOTIFY THIS BROWSER" ACTUALLY DOES, IN TWO HALVES ────────────────────────────────────
 *
 * 1. **The local half, which works today.** `Notification.requestPermission()` from the click, then a
 *    `new Notification(...)` whenever an item arrives while `document.hidden` — the tab is open, the
 *    drain is turning, and the person is somewhere else. This needs no worker, no key and no account.
 * 2. **The pushed half, which needs the registry.** If the app card names a VAPID key, the same
 *    toggle also subscribes through `subscribeBrowser`, so the worker can reach this browser when the
 *    app is CLOSED. With that module dark the second half simply does not happen — and the switch says
 *    so, rather than implying a promise the worker has not made.
 *
 * The permission itself is never stored here: `Notification.permission` is the truth, the browser owns
 * it, and a person who revoked it in site settings must not be told this app will notify them.
 *
 * ── AND IT IS THE ONLY THING IN THIS APP THAT MAKES A SOUND (2026-09-12, the eight tones) ──────
 *
 * **Nothing else calls the player.** Four doors lead here and every one of them applies the rule:
 * `handleArrival` (a drained item), `soundFor` (the app's own events — an error, a finished run, an
 * item that has waited three minutes), `companionSound` (the avatar's reactions, which is the door
 * the moods work calls and the reason it is exported under that name) and `previewTone` — which is
 * the single path that ignores the rule, because the person just pressed a button labelled Play.
 */
import { computed, ref } from "vue";
import { t } from "../i18n/i18n.js";
import { arrivalSentence, hostOf, type Arrival } from "../lib/inbox.js";
import { NOTIFICATIONS_KEY, kvGet, kvSet } from "../lib/kv.js";
import {
  DEFAULT_NOTIFY_SETTINGS,
  enabledTones,
  notifyBody,
  notifyFor,
  notifyTag,
  readNotifySettings,
  storableNotifySettings,
  type NotifyDecision,
  type NotifyKinds,
  type NotifySettings,
} from "../lib/notify.js";
import {
  createTonePlayer,
  shouldSound,
  toneForItem,
  TYPING_MS,
  type SoundContext,
  type ToneKind,
  type TonePlayer,
} from "../lib/tones.js";
import type { InboxItem } from "../registry/client.js";
import { pushPossible } from "../registry/push.js";
import { registryVapidKey, subscribeBrowser } from "./registry.js";

function freshSettings(): NotifySettings {
  return {
    ...DEFAULT_NOTIFY_SETTINGS,
    kinds: { ...DEFAULT_NOTIFY_SETTINGS.kinds },
    tones: { ...DEFAULT_NOTIFY_SETTINGS.tones },
  };
}

const settings = ref<NotifySettings>(freshSettings());
const permission = ref<NotificationPermission | "unsupported">("unsupported");
const subscribed = ref(false);
let read = false;
let sound: TonePlayer | null = null;
let openConversation: ((deviceId: string) => void) | null = null;

// ── The three facts the focus rule needs and nobody else has ────────────────────────────────────

/** When each tone last actually sounded. The two gaps in `lib/tones.ts` read this and nothing else. */
const lastPlayedAt: Partial<Record<ToneKind, number>> = {};
/** The last pointer or key event anywhere in the app. Null until the person touches the page. */
let lastInteraction: number | null = null;
/** The last keystroke in a composer that had something in it. */
let lastTyped: number | null = null;
/** Which visitor's conversation is open, kept here because the rule is asked from six places. */
let focusedConversation: string | null = null;

export const notifySettings = computed<NotifySettings>(() => settings.value);
/** What the browser itself says. `unsupported` is a browser with no Notification API at all. */
export const notifyPermission = computed(() => permission.value);
/** Whether the pushed half happened too — only ever true when the registry named a key. */
export const notifyPushSubscribed = computed(() => subscribed.value);
/** Whether the pushed half is even possible here (a key, and a browser with Web Push). */
export const notifyPushPossible = computed(() => pushPossible(registryVapidKey.value));

/** What this origin remembers. Once, before anything can write over it, from App.vue's mount. */
export async function primeNotifications(): Promise<void> {
  if (read) return;
  read = true;
  settings.value = readNotifySettings(await kvGet<unknown>(NOTIFICATIONS_KEY));
  permission.value = typeof Notification === "undefined" ? "unsupported" : Notification.permission;
}

/**
 * A PLAIN COPY GOES TO THE STORE, for the reason `markConversationOpened` records: `.value` on a ref
 * over an object hands back Vue's reactive proxy, and IndexedDB's structured clone refuses one — and
 * `kvSet` swallows its failures by design, so the write fails in silence and the switches are back
 * where they started after a reload. `storableNotifySettings` copies the nested `kinds` too.
 */
async function remember(): Promise<void> {
  await kvSet(NOTIFICATIONS_KEY, storableNotifySettings(settings.value));
}

/**
 * "NOTIFY THIS BROWSER" — MUST be called from a click.
 *
 * `Notification.requestPermission()` is user-gesture-gated in every browser that matters, and a prompt
 * a person did not ask for is a prompt they deny for the life of the origin. Turning the switch OFF
 * cannot un-grant the permission (no API does) and does not unsubscribe the push row either — it stops
 * this app showing notifications, which is what the switch says. The row is the owner panel's to forget.
 */
export async function setNotifyBrowser(on: boolean): Promise<boolean> {
  await primeNotifications();
  if (!on) {
    settings.value = { ...settings.value, browser: false };
    await remember();
    return true;
  }
  if (typeof Notification === "undefined") {
    permission.value = "unsupported";
    return false;
  }
  const answer = await Notification.requestPermission();
  permission.value = answer;
  if (answer !== "granted") return false;
  settings.value = { ...settings.value, browser: true };
  await remember();
  // THE SECOND HALF, and only when there is a key to subscribe against: a subscription minted against
  // a key that is not the sender's is a row nothing can ever push to (`registry/push.ts`). With the
  // module dark this is skipped in silence and the local half is the whole feature.
  if (notifyPushPossible.value) subscribed.value = await subscribeBrowser();
  return true;
}

/**
 * "PLAY A SOUND". Turning it ON is the user gesture that builds the `AudioContext`, which is the whole
 * reason this is a function and not a `v-model` — a context created before a gesture starts suspended
 * and the first tone is the one nobody hears (`lib/arrival-sound.ts`).
 */
export async function setNotifySound(on: boolean): Promise<void> {
  await primeNotifications();
  settings.value = { ...settings.value, sound: on };
  await remember();
  if (on) tonePlayer().unlock();
  else {
    sound?.reset();
    sound = null;
    for (const kind of Object.keys(lastPlayedAt) as ToneKind[]) delete lastPlayedAt[kind];
  }
}

/** One of the three kinds. Unchecking is silence about that kind and nothing else — the counters move. */
export async function setNotifyKind(kind: keyof NotifyKinds, on: boolean): Promise<void> {
  await primeNotifications();
  settings.value = { ...settings.value, kinds: { ...settings.value.kinds, [kind]: on } };
  await remember();
}

/** One of the eight tones. Stored beside the rest, under the same key, in the same plain copy. */
export async function setNotifyTone(kind: ToneKind, on: boolean): Promise<void> {
  await primeNotifications();
  settings.value = { ...settings.value, tones: { ...settings.value.tones, [kind]: on } };
  await remember();
}

/** App.vue hands over its own `showConversation`, so a notification's click lands where a toast's does. */
export function setConversationOpener(open: ((deviceId: string) => void) | null): void {
  openConversation = open;
}

function tonePlayer(): TonePlayer {
  sound ??= createTonePlayer();
  return sound;
}

// ── The four facts, put here by the places that have them ───────────────────────────────────────

/**
 * A POINTER OR A KEY, ANYWHERE. Taken in App.vue's mount, in the same handler `touchVault` is taken.
 *
 * It is NOT `touchVault`'s own `lastActivity`, and that is deliberate rather than duplication: that
 * one returns early while the vault is locked (`state/vault.ts`), so an agent with no vault — which
 * is most of them on a first visit — has a `lastActivity` frozen at zero and would read as idle for
 * ever. Idle is about the person, not about the key.
 */
export function noteInteraction(at = Date.now()): void {
  lastInteraction = at;
}

/**
 * A KEYSTROKE IN A COMPOSER THAT HAS SOMETHING IN IT.
 *
 * An empty field is a field somebody clicked into and left, so `text` is checked here rather than at
 * the four call sites. Five seconds (`TYPING_MS`) is a rule, not a switch, and the settings screen
 * says so in a line with no checkbox beside it: a person who is mid-sentence is present, and there
 * is nothing a tone can tell them that the screen is not already telling them.
 */
export function noteTyping(text: string, at = Date.now()): void {
  if (!text.trim()) return;
  lastTyped = at;
}

/** Which visitor's conversation is open, or null. `state/website-thread.ts` says when it changes. */
export function noteFocusedConversation(deviceId: string | null): void {
  focusedConversation = deviceId;
}

// ── The one gate ────────────────────────────────────────────────────────────────────────────────

/** Everything the rule takes, assembled from the settings, the browser and the four facts above. */
function soundContext(about: string | null, now: number): SoundContext {
  return {
    enabled: settings.value.sound,
    kinds: enabledTones(settings.value),
    hidden: !tabVisible(),
    focusedConversation,
    aboutConversation: about,
    typing: lastTyped !== null && now >= lastTyped && now - lastTyped < TYPING_MS,
    lastPlayedAt,
    lastInteraction,
    now,
  };
}

/**
 * PLAY ONE TONE, IF THE PERSON'S ATTENTION ALLOWS IT.
 *
 * The general door: an error signature, a run that finished, an item that has waited three minutes.
 * `about` is the conversation the tone concerns, so the oldest rule in this feature — *nothing is
 * news about what is already on screen* — applies to a tone the same way it applies to a toast.
 *
 * The stamp is written only when a tone ACTUALLY went out. A browser with no WebAudio, or one whose
 * context refused, must not start its thirty-second gap: nothing was heard, and the next arrival is
 * still the first one.
 */
export function soundFor(kind: ToneKind, about: string | null = null, now = Date.now()): boolean {
  if (!shouldSound(kind, soundContext(about, now))) return false;
  if (!tonePlayer().play(kind, now)) return false;
  lastPlayedAt[kind] = now;
  return true;
}

/**
 * THE COMPANION'S DOOR — sleep → wake is `wake`, a trigger firing is `nudge`.
 *
 * One exported function rather than the player, because the avatar work and this work are two
 * branches: a face that reached for `createTonePlayer` itself would open a second `AudioContext`
 * (browsers cap them per document at six), would miss the checkboxes, and would chirp at somebody
 * mid-sentence. This is the whole contract — a kind, optionally what it is about — and everything
 * on this side of it is the same rule every other tone obeys.
 */
export function companionSound(kind: ToneKind, about: string | null = null): void {
  void soundFor(kind, about);
}

/**
 * THE PREVIEW BUTTON, AND THE ONE PATH THAT IGNORES EVERY RULE IN `lib/tones.ts`.
 *
 * The person is on the settings screen, looking at the row, and they pressed Play. A preview that
 * refused because the tab is visible — which it is, they are reading it — or because another tone
 * went out nine seconds ago would read as a broken button, and the rule it was demonstrating is the
 * thing they would stop trusting. It does not stamp `lastPlayedAt` either: a preview is not news.
 */
export function previewTone(kind: ToneKind): boolean {
  const player = tonePlayer();
  player.unlock();
  return player.preview(kind);
}

/** `!document.hidden`, and `true` where there is no document — a test, and the node environment. */
function tabVisible(): boolean {
  return typeof document === "undefined" ? true : !document.hidden;
}

/**
 * WHAT TO DO ABOUT A DRAINED PAGE — asked by `state/website-thread.ts`'s arrival watch.
 *
 * It answers rather than acts on the toast, because the toast belongs to the thread column's store and
 * one owner per thing on screen is the rule this app is built on. The sound and the notification are
 * this module's own and are done here.
 */
export function handleArrival(item: InboxItem, openDeviceId: string | null): NotifyDecision {
  noteFocusedConversation(openDeviceId);
  const decision = notifyFor(item, settings.value, tabVisible(), openDeviceId);
  // TWO GATES, AND BOTH HAVE TO SAY YES. `notifyFor` answers about the ITEM — is this kind of thing
  // worth interrupting for, and is the master switch on. `soundFor` answers about the PERSON — are
  // they typing, are they looking at this very conversation, has this tone just sounded. Which of
  // the eight motifs it is falls out of the item (`toneForItem`): a lead is the soft one, a visitor
  // who asked for a person in so many words gets the urgent one, everything else is the tick.
  if (decision.sound) decision.sound = soundFor(toneForItem(item), item.deviceId);
  if (decision.notification && !showLocalNotification(item)) decision.notification = false;
  return decision;
}

/**
 * One local notification. The TITLE is the toast's own sentence (`arrivalSentence`) so the two channels
 * say the same words; the BODY is what the visitor wrote, on one line; the CLICK focuses this tab and
 * opens the conversation.
 *
 * Returns whether one was actually shown — a permission revoked in site settings since the switch was
 * turned on, or a browser that throws on the constructor (older Android Chrome demands a service
 * worker registration for it), is a channel that silently did nothing, and the caller says so.
 */
function showLocalNotification(item: InboxItem): boolean {
  if (typeof Notification === "undefined" || Notification.permission !== "granted") return false;
  const arrival: Arrival = { deviceId: item.deviceId, host: hostOf(item.origin), kind: item.kind };
  try {
    const notification = new Notification(arrivalSentence(arrival, t), {
      body: notifyBody(item.text),
      tag: notifyTag(arrival),
      icon: "/icon.svg",
      badge: "/icon.svg",
    });
    notification.onclick = () => {
      try {
        window.focus();
      } catch {
        /* a browser that will not focus still opens the conversation in the tab behind it */
      }
      notification.close();
      openConversation?.(item.deviceId);
    };
    return true;
  } catch {
    return false;
  }
}

/** Test seam, and the day a person clears the browser. */
export function resetNotifications(): void {
  settings.value = freshSettings();
  permission.value = typeof Notification === "undefined" ? "unsupported" : Notification.permission;
  subscribed.value = false;
  read = false;
  sound?.reset();
  sound = null;
  openConversation = null;
  for (const kind of Object.keys(lastPlayedAt) as ToneKind[]) delete lastPlayedAt[kind];
  lastInteraction = null;
  lastTyped = null;
  focusedConversation = null;
}
