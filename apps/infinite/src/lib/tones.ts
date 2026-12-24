/**
 * EIGHT TONES, AND THE RULE THAT KEEPS SEVEN OF THEM QUIET — the pure half (2026-09-12).
 *
 *  · **`TONES`** — a DATA TABLE. Eight motifs, each a list of `[hz, ms]` notes and one gain. Adding a
 *    ninth sound is a row here; it is not a new synthesiser, not a new `AudioContext`, and not a new
 *    place for the autoplay policy to go wrong. `createTonePlayer` is the only thing that makes a
 *    sound in this app, and it reads the table.
 *  · **`shouldSound`** — a PURE function over what the person is doing. No `document`, no clock, no
 *    Vue: eleven facts in, one boolean out, which is what lets "quiet while they are typing" and
 *    "louder when the tab is hidden" be read by a test rather than by a person sitting in silence
 *    waiting to see whether a laptop beeps.
 *
 * `state/notifications.ts` carries out what this decides, and it is the ONLY caller of the player.
 *
 * ── WHY THE MOTIFS ARE WHAT THEY ARE ───────────────────────────────────────────────────────────
 *
 * Rising is arrival, falling is failure. That is not a theory: `arrival` has been E5 → A5 since the
 * single-tone round *"up, not down, because down is the sound of something failing"*, and `error` is
 * the same interval walked backwards and landed a third lower (A5 → E5 → C5). `needsPerson` is
 * `arrival` with a third note a whole octave up — the same sound, asking harder, so a person who has
 * learned the tick recognises the urgent version of it without being taught a second sound.
 * `done` is a plain major arpeggio, which is the only motif here that resolves. `nudge` and `wake`
 * are the companion's, and they are the two quiet ones (0.035 and 0.03): a face that wants attention
 * is not an error, and the avatar is already moving.
 *
 * ── THE ENVELOPE, AND THE ONE THING THAT CHANGED FROM THE SINGLE-TONE ROUND ────────────────────
 *
 * Each note gets its OWN gain node: 12 ms linear attack to the motif's gain, then an exponential
 * release across the rest of that note. The single-tone module had one envelope stretched over the
 * whole 180 ms, which is indistinguishable for two equal notes and silent for the fourth note of
 * `done` — an exponential decay that has already reached 0.0001 does not come back up. Per-note is
 * the only envelope a four-note motif can have, and neither the attack nor the shape changed.
 *
 * A square edge on a sine is the pop a person hears as a bug in the app rather than as a
 * notification, which is why there is an attack at all.
 *
 * ── THE THREE THINGS THAT ACTUALLY GO WRONG WITH A NOTIFICATION SOUND ──────────────────────────
 *
 * Carried over whole from `arrival-sound.ts`, because they did not stop being true when there were
 * eight of them:
 *
 * 1. **Autoplay policy.** An `AudioContext` built before the person has touched the page starts
 *    `suspended` and every browser logs about it. So it is built LAZILY, on `unlock()` from the
 *    gesture that turns the switch on.
 * 2. **A backlog.** A held drain can hand over eleven items at once. The gaps below are the floor,
 *    and they are a pure function of two numbers so a test can pin them without waiting a minute.
 * 3. **A context per tone.** Browsers cap `AudioContext`s per document (Chrome's is six), so a naive
 *    "new one each time" stops making any sound at all after the sixth message. One context, kept.
 */

// ── The notes ───────────────────────────────────────────────────────────────────────────────────

/**
 * Equal temperament, A4 = 440. Written out rather than computed, because a table of eight motifs is
 * read far more often than it is changed and `A5` says what `440 * 2 ** (12 / 12)` means.
 */
export const A4 = 440;
export const C5 = 523.25;
export const E5 = 659.25;
export const G5 = 783.99;
export const A5 = 880;
export const B5 = 987.77;
export const C6 = 1046.5;
export const E6 = 1318.51;

/** One note: a frequency in hertz and a length in milliseconds. */
export type ToneNote = readonly [hz: number, ms: number];

/** One sound. The notes are played in order, back to back, on one gain node each. */
export interface ToneMotif {
  notes: readonly ToneNote[];
  /** The peak of every note's envelope. Quiet: a tone at full gain is a tone switched off by lunch. */
  gain: number;
}

/**
 * WHAT EACH ONE IS FOR — the eight kinds, and the order they are listed in on the settings screen.
 *
 * `ownerReplied` is RESERVED and unused in this app: it is the tone the visitor's own widget will
 * play when the owner answers them, and it lives in this table so that the day the widget gets a
 * sound there is one file with all of them in it rather than two tables that have drifted.
 */
export type ToneKind =
  | "arrival"
  | "needsPerson"
  | "error"
  | "done"
  | "ownerReplied"
  | "leadSent"
  | "nudge"
  | "wake";

/** In the order they are offered. `arrival` first because it is the one that already existed. */
export const TONE_KINDS: readonly ToneKind[] = [
  "arrival",
  "needsPerson",
  "error",
  "done",
  "ownerReplied",
  "leadSent",
  "nudge",
  "wake",
];

/** The palette. Eight rows, and every sound this app can make is one of them. */
export const TONES: Readonly<Record<ToneKind, ToneMotif>> = {
  /** A message or a lead arrived. Today's tick, note for note. */
  arrival: { notes: [[E5, 90], [A5, 90]], gain: 0.045 },
  /** A visitor asked for a person, or an open item aged past three minutes with nobody's answer. */
  needsPerson: { notes: [[E5, 80], [A5, 80], [E6, 140]], gain: 0.045 },
  /** An agent run failed, or a new error signature arrived from one of the owner's websites. */
  error: { notes: [[A5, 110], [E5, 110], [C5, 160]], gain: 0.045 },
  /** A task was completed, or a run finished while the person was somewhere else. */
  done: { notes: [[C5, 70], [E5, 70], [G5, 70], [C6, 140]], gain: 0.045 },
  /** Reserved for the visitor's widget: the owner has answered you. Unused here, on purpose. */
  ownerReplied: { notes: [[A5, 90], [C6, 140]], gain: 0.045 },
  /** A lead or a piece of feedback arrived — softer than a message, because nobody is waiting. */
  leadSent: { notes: [[G5, 120]], gain: 0.045 },
  /** The companion asked for something: a trigger fired, a prompt is on screen. */
  nudge: { notes: [[E5, 120], [B5, 180]], gain: 0.035 },
  /** The companion woke up. The quietest thing in the table, and the lowest. */
  wake: { notes: [[A4, 140], [E5, 200]], gain: 0.03 },
};

/** The attack, in seconds. Long enough not to click, short enough not to be a swell. */
export const ATTACK_S = 0.012;
/** What an exponential release is allowed to reach — `exponentialRampToValueAtTime(0)` throws. */
export const RELEASE_FLOOR = 0.0001;

/** The whole motif, end to end, in milliseconds. What a test asserts and what a preview lasts. */
export function motifMs(kind: ToneKind): number {
  return TONES[kind].notes.reduce((total, [, ms]) => total + ms, 0);
}

// ── The words on the settings screen ────────────────────────────────────────────────────────────

type Translate = (text: string, vars?: Record<string, string | number>) => string;

/**
 * THE NAME OF A TONE, KEYED.
 *
 * `t` is passed in rather than imported, the way `arrivalSentence` and `retentionSentence` take it,
 * so this half stays pure — and it is named `t` at the call site, which is what
 * `scripts/i18n-keys.mjs` reads the eight keys out of. A `switch` rather than a table of keys for
 * exactly that reason: the scanner can only see a literal.
 */
export function describeTone(kind: ToneKind, t: Translate): string {
  switch (kind) {
    case "needsPerson":
      return t("Someone needs a person");
    case "error":
      return t("Something broke");
    case "done":
      return t("Something finished");
    case "ownerReplied":
      return t("You answered a visitor");
    case "leadSent":
      return t("A lead came in");
    case "nudge":
      return t("Your companion wants you");
    case "wake":
      return t("Your companion woke up");
    default:
      return t("Something arrived");
  }
}

/** When it plays, in one sentence. The second line of each row in the settings list. */
export function toneOccasion(kind: ToneKind, t: Translate): string {
  switch (kind) {
    case "needsPerson":
      return t("A visitor asked for a person, or something has been waiting more than three minutes.");
    case "error":
      return t("A run failed, or one of your websites reported something new.");
    case "done":
      return t("A task was marked done, or the agent finished while you were away.");
    case "ownerReplied":
      return t("Your answer reached the visitor. Their widget plays this one, not this app.");
    case "leadSent":
      return t("Someone left their details or some feedback. Softer, because nobody is waiting.");
    case "nudge":
      return t("A trigger fired, or your companion has a prompt waiting for you.");
    case "wake":
      return t("Your companion came back from sleep and is listening again.");
    default:
      return t("A message or a task arrived from one of your websites.");
  }
}

// ── The gaps ────────────────────────────────────────────────────────────────────────────────────

/** Never more than one tone of ANY kind per ten seconds, however many items a drain hands over. */
export const SOUND_GAP_MS = 10_000;
/** And never the same tone twice inside half a minute: repetition is what a person mutes. */
export const KIND_GAP_MS = 30_000;
/** The companion's two are on a minute, because a face that chirps is a face nobody keeps. */
export const SLOW_KIND_GAP_MS = 60_000;
/** How long a person has to have stopped touching the machine before a quiet kind may speak. */
export const IDLE_MS = 20_000;
/** A keystroke is focus. Five seconds after the last one, they are still in the composer. */
export const TYPING_MS = 5_000;
/** An open item with nobody's answer on it, this old, becomes a `needsPerson`. */
export const NEEDS_PERSON_AFTER_MS = 180_000;

/** The gap that applies to one kind. The companion's two are slower than everything else. */
export function gapFor(kind: ToneKind): number {
  return kind === "nudge" || kind === "wake" ? SLOW_KIND_GAP_MS : KIND_GAP_MS;
}

/** Whether enough time has passed. A clock that went backwards counts as "long enough ago". */
export function soundAllowed(lastAt: number | null | undefined, now: number, gap = SOUND_GAP_MS): boolean {
  if (lastAt === null || lastAt === undefined) return true;
  if (now < lastAt) return true;
  return now - lastAt >= gap;
}

// ── Which of two tones wins ─────────────────────────────────────────────────────────────────────

/**
 * WHEN TWO QUALIFY IN THE SAME TICK, THE LOUDER NEWS WINS.
 *
 * Not "both, one after the other": the global gap would eat the second one ten seconds later anyway,
 * and a person who hears two sounds back to back has learned nothing except that the app is noisy.
 * Somebody waiting beats something broken beats something finished beats something arriving.
 * `ownerReplied` sits under `leadSent` because nothing in this app plays it at all.
 */
export const TONE_PRIORITY: Readonly<Record<ToneKind, number>> = {
  needsPerson: 8,
  error: 7,
  done: 6,
  arrival: 5,
  leadSent: 4,
  ownerReplied: 3,
  nudge: 2,
  wake: 1,
};

/** The one that speaks for a tick. Null for an empty list, which is a tick with no news in it. */
export function loudestTone(candidates: readonly ToneKind[]): ToneKind | null {
  if (!candidates.length) return null;
  return candidates.reduce((best, kind) => (TONE_PRIORITY[kind] > TONE_PRIORITY[best] ? kind : best), candidates[0]);
}

// ── The focus rule ──────────────────────────────────────────────────────────────────────────────

/**
 * EVERYTHING THE RULE IS ALLOWED TO KNOW.
 *
 */
export interface SoundContext {
  /** The master switch. Off by default, and off means silence whatever else is true. */
  enabled: boolean;
  /** The per-tone checkboxes, as the set of kinds that are ON. */
  kinds: ReadonlySet<ToneKind>;
  /** `document.hidden`. */
  hidden: boolean;
  /** The visitor/device conversation the person has open, or null. */
  focusedConversation: string | null;
  /** Which conversation this tone is ABOUT, or null for a tone about nothing in particular. */
  aboutConversation: string | null;
  /** A composer focused with a draft in it in the last five seconds. */
  typing: boolean;
  /** When each kind last actually sounded. */
  lastPlayedAt: Partial<Record<ToneKind, number>>;
  /** The last pointer or key event. */
  lastInteraction: number | null;
  now: number;
}

/** The three that may speak into a tab somebody is looking at, as long as they are looking elsewhere. */
const LOUD: ReadonlySet<ToneKind> = new Set<ToneKind>(["needsPerson", "error"]);

/**
 * MAY THIS TONE PLAY, RIGHT NOW?
 *
 * The rules, in the order they are applied — and the order matters, because each one is a reason
 * that outranks everything under it:
 *
 *  1. **The master switch.** Off is off.
 *  2. **An unchecked kind is silence.** The same split the per-kind notification checkboxes make:
 *     the counters still move, the item is still filed. "Do not play me that one" is not "hide it".
 *  3. **The conversation on screen is never news.** The toast rule, applied to sound: a tone for the
 *     message you are reading is the most annoying notification there is.
 *  4. **A keystroke is focus.** Somebody typing is somebody present. Nothing interrupts them — not
 *     an error, not a person waiting. Both are still on the screen, in the sidebar, where they were.
 *  5. **A hidden tab hears everything.** The person is two windows away and the drain is turning.
 *  6. **A visible tab hears the loud two.** `needsPerson` and `error` may speak while somebody is
 *     looking, as long as they are looking at another thread — those are the two where a minute of
 *     not knowing costs something.
 *  7. **Everything else waits for twenty seconds of stillness.** An arrival, a lead, a finished run
 *     and the companion's two are worth hearing when the person has stopped, and worth nothing at
 *     all while they are working three panes away.
 *  8. **The gaps.** Ten seconds between any two tones; thirty between two of the same kind; sixty
 *     for the companion's.
 */
export function shouldSound(kind: ToneKind, ctx: SoundContext): boolean {
  if (!ctx.enabled) return false;
  if (!ctx.kinds.has(kind)) return false;
  // Rule 3. `aboutConversation === null` is a tone about nothing in particular and never matches.
  if (ctx.aboutConversation !== null && ctx.aboutConversation === ctx.focusedConversation) return false;
  if (ctx.typing) return false;
  if (!attentionAllows(kind, ctx)) return false;
  if (!soundAllowed(newestPlay(ctx.lastPlayedAt), ctx.now, SOUND_GAP_MS)) return false;
  return soundAllowed(ctx.lastPlayedAt[kind], ctx.now, gapFor(kind));
}

/** Rules 5, 6 and 7 — what the person's attention is doing, and what that lets through. */
function attentionAllows(kind: ToneKind, ctx: SoundContext): boolean {
  if (ctx.hidden) return true;
  if (LOUD.has(kind)) return true;
  return idle(ctx.lastInteraction, ctx.now);
}

/** Twenty seconds since the last pointer or key event. A page nobody has touched is idle. */
export function idle(lastInteraction: number | null, now: number, after = IDLE_MS): boolean {
  if (lastInteraction === null) return true;
  if (now < lastInteraction) return true;
  return now - lastInteraction >= after;
}

/** The most recent tone of any kind — the global gap's own clock. */
function newestPlay(lastPlayedAt: Partial<Record<ToneKind, number>>): number | null {
  let newest: number | null = null;
  for (const kind of TONE_KINDS) {
    const at = lastPlayedAt[kind];
    if (at === undefined) continue;
    if (newest === null || at > newest) newest = at;
  }
  return newest;
}

// ── Which tone an arriving item deserves ────────────────────────────────────────────────────────

/**
 * THE PHRASES THAT TURN A MESSAGE INTO A `needsPerson`.
 *
 */
const ASKS_FOR_A_PERSON = [
  "a human",
  "a person",
  "a real person",
  "speak to someone",
  "talk to someone",
  "talk to a",
  "speak to a",
  "someone from",
  "call me",
  "phone me",
  "urgent",
  "asap",
  "right away",
  "complaint",
  "refund",
  "cancel my",
];

/** Whether a visitor asked, in so many words, for a person. Case-folded; nothing else. */
export function asksForPerson(text: string | null | undefined): boolean {
  if (!text) return false;
  const flat = text.toLowerCase();
  return ASKS_FOR_A_PERSON.some((phrase) => flat.includes(phrase));
}

/**
 * WHICH TONE AN ARRIVING ITEM GETS.
 *
 * A `lead` is the softest of the three: somebody left their details and went away, and nobody is
 * sitting on the other end of it. A `task` is the ordinary tick. A `message` is the ordinary tick
 * too, unless the visitor spelled out that they want a person — then it is the urgent one.
 */
export function toneForItem(item: { kind: "lead" | "task" | "message"; text?: string | null }): ToneKind {
  if (item.kind === "lead") return "leadSent";
  if (item.kind === "message" && asksForPerson(item.text)) return "needsPerson";
  return "arrival";
}

// ── The three-minute rule ───────────────────────────────────────────────────────────────────────

/** The shape the ageing rule needs of an item, and nothing more of it. */
export interface AgeingItem {
  mid: string;
  deviceId: string;
  createdAt: string;
  /** `repliedAt` on the wire, or a Handled mark in this browser — either one closes it. */
  answered: boolean;
}

/**
 * WHAT HAS BEEN WAITING TOO LONG — and has not already been announced.
 *
 * ONCE PER ITEM, which is what `announced` is for: three minutes is a threshold an item crosses
 * exactly once, but the watch that asks this turns every thirty seconds, and a rule with no memory
 * would announce the same unanswered message every half minute until somebody answered it. That is
 * the shape of notification a person turns off entirely.
 *
 * A stamp that will not parse is not overdue. An item from a visitor whose clock is ahead of the
 * owner's is not overdue either — `now - at` is negative and the comparison simply fails.
 */
export function agedItems(
  items: readonly AgeingItem[],
  announced: ReadonlySet<string>,
  now: number,
  after = NEEDS_PERSON_AFTER_MS,
): AgeingItem[] {
  return items.filter((item) => {
    if (item.answered) return false;
    if (announced.has(item.mid)) return false;
    const at = Date.parse(item.createdAt);
    if (!Number.isFinite(at)) return false;
    return now - at >= after;
  });
}

// ── The player ──────────────────────────────────────────────────────────────────────────────────

/**
 * The bits of WebAudio this uses, named so the fake in the test is a type error when it drifts rather
 * than a surprise at runtime. `unknown` nowhere: the shape is small and it is the contract.
 */
export interface ToneNode {
  connect(target: unknown): void;
  start(when: number): void;
  stop(when: number): void;
}
export interface ToneOscillator extends ToneNode {
  type: string;
  frequency: { value: number };
}
export interface ToneGain {
  connect(target: unknown): void;
  gain: {
    value: number;
    setValueAtTime(value: number, when: number): void;
    linearRampToValueAtTime(value: number, when: number): void;
    exponentialRampToValueAtTime(value: number, when: number): void;
  };
}
export interface ToneContext {
  currentTime: number;
  destination: unknown;
  state: string;
  createOscillator(): ToneOscillator;
  createGain(): ToneGain;
  resume(): Promise<void> | void;
  close?(): Promise<void> | void;
}

export interface TonePlayer {
  /** From a user gesture: builds the context so the first tone is not the one the policy eats. */
  unlock(): void;
  /**
   * Play one motif, subject to the global ten-second gap. True when a tone actually went out; false
   * is the rate limit, or a browser with no audio in it.
   */
  play(kind?: ToneKind, now?: number): boolean;
  /**
   * THE PREVIEW: no gap, no rule, no rate limit.
   *
   * It is the one path in the app that ignores every rule in this file, and the reason is that the
   * person just pressed a button labelled Play. A preview that refused because another tone went out
   * nine seconds ago would read as a broken button, and the rule it was demonstrating would be the
   * thing they stopped trusting.
   */
  preview(kind: ToneKind): boolean;
  /** Test seam, and the day a person turns the switch off: drop the context. */
  reset(): void;
}

/** The real one. `webkitAudioContext` is still how an older iOS Safari spells it. */
function browserContext(): ToneContext | null {
  const scope = globalThis as unknown as {
    AudioContext?: new () => ToneContext;
    webkitAudioContext?: new () => ToneContext;
  };
  const Ctor = scope.AudioContext ?? scope.webkitAudioContext;
  if (!Ctor) return null;
  try {
    return new Ctor();
  } catch {
    // A browser that refuses to make an AudioContext (a policy, a headless build) is a browser that
    // makes no sound. It is not a reason to lose the arrival that asked for one.
    return null;
  }
}

/**
 * ONE PLAYER FOR THE WHOLE APP. `make` is the injection point; `clock` exists so the rate limit is
 * testable without waiting, and defaults to the wall clock because that is what a person's ten
 * seconds is.
 */
export function createTonePlayer(
  make: () => ToneContext | null = browserContext,
  clock: () => number = () => Date.now(),
  gap = SOUND_GAP_MS,
): TonePlayer {
  let ctx: ToneContext | null = null;
  let lastAt: number | null = null;
  let refused = false;

  function context(): ToneContext | null {
    if (ctx || refused) return ctx;
    ctx = make();
    if (!ctx) refused = true;
    return ctx;
  }

  /** The synthesis, once, with no gate in front of it. Both `play` and `preview` end up here. */
  function emit(kind: ToneKind): boolean {
    const live = context();
    if (!live) return false;
    if (live.state === "suspended") void live.resume();
    try {
      const motif = TONES[kind];
      let at = live.currentTime;
      for (const [hz, ms] of motif.notes) {
        const seconds = ms / 1000;
        const gainNode = live.createGain();
        gainNode.gain.value = 0;
        gainNode.connect(live.destination);
        gainNode.gain.setValueAtTime(0, at);
        gainNode.gain.linearRampToValueAtTime(motif.gain, at + Math.min(ATTACK_S, seconds / 2));
        gainNode.gain.exponentialRampToValueAtTime(RELEASE_FLOOR, at + seconds);
        const osc = live.createOscillator();
        osc.type = "sine";
        osc.frequency.value = hz;
        osc.connect(gainNode);
        osc.start(at);
        osc.stop(at + seconds);
        at += seconds;
      }
      return true;
    } catch {
      return false;
    }
  }

  return {
    unlock(): void {
      const live = context();
      if (live && live.state === "suspended") void live.resume();
    },
    play(kind: ToneKind = "arrival", now = clock()): boolean {
      if (!soundAllowed(lastAt, now, gap)) return false;
      if (!context()) return false;
      // Stamped BEFORE the notes, so a throw in the middle of WebAudio still counts as "just played"
      // rather than leaving the gate open for the next of eleven items.
      lastAt = now;
      return emit(kind);
    },
    preview(kind: ToneKind): boolean {
      return emit(kind);
    },
    reset(): void {
      void ctx?.close?.();
      ctx = null;
      lastAt = null;
      refused = false;
    },
  };
}
