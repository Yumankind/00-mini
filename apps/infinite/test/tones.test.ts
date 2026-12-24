/**
 * EIGHT TONES, AND THE RULE THAT KEEPS SEVEN OF THEM QUIET (2026-09-12).
 *
 */
import { describe, expect, it } from "vitest";
import {
  A4,
  agedItems,
  asksForPerson,
  B5,
  C5,
  C6,
  createTonePlayer,
  describeTone,
  E5,
  E6,
  G5,
  A5,
  gapFor,
  idle,
  IDLE_MS,
  KIND_GAP_MS,
  loudestTone,
  motifMs,
  NEEDS_PERSON_AFTER_MS,
  SLOW_KIND_GAP_MS,
  SOUND_GAP_MS,
  shouldSound,
  toneForItem,
  toneOccasion,
  TONE_KINDS,
  TONE_PRIORITY,
  TONES,
  type SoundContext,
  type ToneContext,
  type ToneKind,
} from "../src/lib/tones.js";

// ── The palette ─────────────────────────────────────────────────────────────────────────────────

describe("the eight motifs", () => {
  it("is exactly eight kinds, in the order the settings screen lists them", () => {
    expect(TONE_KINDS).toEqual([
      "arrival",
      "needsPerson",
      "error",
      "done",
      "ownerReplied",
      "leadSent",
      "nudge",
      "wake",
    ]);
    expect(Object.keys(TONES).sort()).toEqual([...TONE_KINDS].sort());
  });

  it("plays the notes Sam heard, hertz for hertz and millisecond for millisecond", () => {
    expect(TONES.arrival.notes).toEqual([
      [E5, 90],
      [A5, 90],
    ]);
    expect(TONES.needsPerson.notes).toEqual([
      [E5, 80],
      [A5, 80],
      [E6, 140],
    ]);
    expect(TONES.error.notes).toEqual([
      [A5, 110],
      [E5, 110],
      [C5, 160],
    ]);
    expect(TONES.done.notes).toEqual([
      [C5, 70],
      [E5, 70],
      [G5, 70],
      [C6, 140],
    ]);
    expect(TONES.ownerReplied.notes).toEqual([
      [A5, 90],
      [C6, 140],
    ]);
    expect(TONES.leadSent.notes).toEqual([[G5, 120]]);
    expect(TONES.nudge.notes).toEqual([
      [E5, 120],
      [B5, 180],
    ]);
    expect(TONES.wake.notes).toEqual([
      [A4, 140],
      [E5, 200],
    ]);
  });

  it("is quiet, and the companion's two are the quietest", () => {
    for (const kind of TONE_KINDS) expect(TONES[kind].gain).toBeLessThanOrEqual(0.045);
    expect(TONES.nudge.gain).toBe(0.035);
    expect(TONES.wake.gain).toBe(0.03);
    // A face that wants attention is not an error.
    expect(TONES.wake.gain).toBeLessThan(TONES.error.gain);
  });

  it("keeps every motif short enough to be a notification rather than a ringtone", () => {
    expect(motifMs("arrival")).toBe(180);
    expect(motifMs("done")).toBe(350);
    for (const kind of TONE_KINDS) expect(motifMs(kind)).toBeLessThanOrEqual(400);
  });

  it("rises to arrive and falls to fail", () => {
    const first = (kind: ToneKind): number => TONES[kind].notes[0][0];
    const last = (kind: ToneKind): number => TONES[kind].notes[TONES[kind].notes.length - 1][0];
    expect(last("arrival")).toBeGreaterThan(first("arrival"));
    expect(last("needsPerson")).toBeGreaterThan(first("needsPerson"));
    expect(last("error")).toBeLessThan(first("error"));
  });

  it("names every one of them, and says when it plays, in words a translator can be handed", () => {
    const t = (text: string): string => text;
    const names = TONE_KINDS.map((kind) => describeTone(kind, t));
    expect(new Set(names).size).toBe(TONE_KINDS.length);
    for (const kind of TONE_KINDS) {
      expect(describeTone(kind, t)).not.toBe("");
      expect(toneOccasion(kind, t)).not.toBe("");
    }
  });
});

// ── The player ──────────────────────────────────────────────────────────────────────────────────

interface Recorded {
  hz: number[];
  gains: number[];
  contexts: number;
}

function fakeAudio(recorded: Recorded, state = "running"): () => ToneContext {
  return () => {
    recorded.contexts += 1;
    return {
      currentTime: 0,
      destination: {},
      state,
      createOscillator: () => ({
        type: "",
        frequency: { value: 0 },
        connect(this: { frequency: { value: number } }) {
          recorded.hz.push(this.frequency.value);
        },
        start() {},
        stop() {},
      }),
      createGain: () => ({
        connect() {},
        gain: {
          value: 0,
          setValueAtTime() {},
          linearRampToValueAtTime: (value: number) => recorded.gains.push(value),
          exponentialRampToValueAtTime() {},
        },
      }),
      resume: () => undefined,
      close: () => undefined,
    };
  };
}

describe("the one player", () => {
  it("reads the motif out of the table, one oscillator and one envelope per note", () => {
    const recorded: Recorded = { hz: [], gains: [], contexts: 0 };
    const player = createTonePlayer(fakeAudio(recorded), () => 0);
    expect(player.play("done")).toBe(true);
    expect(recorded.hz).toEqual([C5, E5, G5, C6]);
    expect(recorded.gains).toEqual([0.045, 0.045, 0.045, 0.045]);
  });

  it("makes every sound in this app on ONE context, because browsers cap them per document", () => {
    let now = 0;
    const recorded: Recorded = { hz: [], gains: [], contexts: 0 };
    const player = createTonePlayer(fakeAudio(recorded), () => now);
    for (const kind of TONE_KINDS) {
      player.play(kind, now);
      now += SOUND_GAP_MS;
    }
    // Chrome's cap is six. A naive one-per-tone stops making any sound at all after the sixth.
    expect(recorded.contexts).toBe(1);
  });

  it("defaults to the arrival tick, which is what the old `arrival-sound.ts` door asks for", () => {
    const recorded: Recorded = { hz: [], gains: [], contexts: 0 };
    const player = createTonePlayer(fakeAudio(recorded), () => 0);
    expect(player.play()).toBe(true);
    expect(recorded.hz).toEqual([E5, A5]);
  });

  it("lets the PREVIEW through every gate, because the person just pressed Play", () => {
    const recorded: Recorded = { hz: [], gains: [], contexts: 0 };
    const player = createTonePlayer(fakeAudio(recorded), () => 0);
    expect(player.play("arrival")).toBe(true);
    // The ten-second gap would refuse this one. A preview that refused would read as a broken button.
    expect(player.play("error")).toBe(false);
    expect(player.preview("error")).toBe(true);
    expect(player.preview("error")).toBe(true);
    expect(recorded.hz).toEqual([E5, A5, A5, E5, C5, A5, E5, C5]);
  });

  it("makes no sound and does not throw where there is no WebAudio at all", () => {
    const player = createTonePlayer(() => null);
    expect(player.play("nudge")).toBe(false);
    expect(player.preview("nudge")).toBe(false);
    expect(() => player.unlock()).not.toThrow();
    expect(() => player.reset()).not.toThrow();
  });
});

// ── The focus rule ──────────────────────────────────────────────────────────────────────────────

const NOW = 1_000_000;

function ctx(over: Partial<SoundContext> = {}): SoundContext {
  return {
    enabled: true,
    kinds: new Set(TONE_KINDS),
    hidden: true,
    focusedConversation: null,
    aboutConversation: null,
    typing: false,
    lastPlayedAt: {},
    lastInteraction: null,
    now: NOW,
    ...over,
  };
}

describe("whether a tone is allowed to sound", () => {
  it("says no to everything when the master switch is off", () => {
    for (const kind of TONE_KINDS) expect(shouldSound(kind, ctx({ enabled: false }))).toBe(false);
  });

  it("says no to a kind whose checkbox is off, and yes to the others in the same tick", () => {
    const kinds = new Set<ToneKind>(TONE_KINDS.filter((k) => k !== "nudge"));
    expect(shouldSound("nudge", ctx({ kinds }))).toBe(false);
    expect(shouldSound("wake", ctx({ kinds }))).toBe(true);
  });

  it("never speaks about the conversation the person is looking at", () => {
    const looking = { focusedConversation: "iad_a", aboutConversation: "iad_a" };
    // Not even the two loud ones, and not even into a hidden tab: it is on their screen.
    for (const kind of TONE_KINDS) expect(shouldSound(kind, ctx(looking))).toBe(false);
    expect(shouldSound("needsPerson", ctx({ ...looking, hidden: false }))).toBe(false);
    // Another visitor, while that one is open, is news.
    expect(shouldSound("arrival", ctx({ focusedConversation: "iad_a", aboutConversation: "iad_b" }))).toBe(true);
  });

  it("treats a tone about nothing in particular as never being the thing on screen", () => {
    expect(shouldSound("done", ctx({ focusedConversation: "iad_a", aboutConversation: null }))).toBe(true);
  });

  it("says nothing at all while somebody is typing — a keystroke is focus", () => {
    for (const kind of TONE_KINDS) expect(shouldSound(kind, ctx({ typing: true }))).toBe(false);
    // Including into a hidden tab: a person typing into a hidden window is still a person typing.
    expect(shouldSound("error", ctx({ typing: true, hidden: true }))).toBe(false);
  });

  it("lets a hidden tab hear all eight", () => {
    // The person is two windows away, the drain is turning, and the item is already on disk.
    const busy = ctx({ hidden: true, lastInteraction: NOW });
    for (const kind of TONE_KINDS) expect(shouldSound(kind, busy)).toBe(true);
  });

  it("lets the urgent two through a visible tab, and makes the rest wait for twenty seconds", () => {
    const here = ctx({ hidden: false, lastInteraction: NOW, focusedConversation: "iad_a", aboutConversation: "iad_b" });
    expect(shouldSound("needsPerson", here)).toBe(true);
    expect(shouldSound("error", here)).toBe(true);
    for (const kind of ["arrival", "leadSent", "done", "nudge", "wake", "ownerReplied"] as ToneKind[]) {
      expect(shouldSound(kind, here)).toBe(false);
    }
    const still = { ...here, lastInteraction: NOW - IDLE_MS };
    for (const kind of TONE_KINDS) expect(shouldSound(kind, still)).toBe(true);
  });

  it("reads a page nobody has touched since it loaded as idle", () => {
    expect(idle(null, NOW)).toBe(true);
    expect(idle(NOW - IDLE_MS + 1, NOW)).toBe(false);
    expect(idle(NOW - IDLE_MS, NOW)).toBe(true);
    // A clock that went backwards is not a person who has just moved the mouse.
    expect(idle(NOW + 5_000, NOW)).toBe(true);
  });

  it("keeps ten seconds between any two tones, whichever kinds they are", () => {
    const justArrived = { lastPlayedAt: { arrival: NOW - SOUND_GAP_MS + 1 } };
    expect(shouldSound("error", ctx(justArrived))).toBe(false);
    expect(shouldSound("error", ctx({ lastPlayedAt: { arrival: NOW - SOUND_GAP_MS } }))).toBe(true);
  });

  it("keeps thirty seconds between two of the SAME tone, and a minute for the companion's", () => {
    expect(gapFor("arrival")).toBe(KIND_GAP_MS);
    expect(gapFor("nudge")).toBe(SLOW_KIND_GAP_MS);
    expect(gapFor("wake")).toBe(SLOW_KIND_GAP_MS);
    // Past the global ten, inside the per-kind thirty: the same sound twice is what a person mutes.
    expect(shouldSound("arrival", ctx({ lastPlayedAt: { arrival: NOW - 20_000 } }))).toBe(false);
    expect(shouldSound("arrival", ctx({ lastPlayedAt: { arrival: NOW - KIND_GAP_MS } }))).toBe(true);
    // Another kind may speak in that window — the news changed, so the sound may.
    expect(shouldSound("error", ctx({ lastPlayedAt: { arrival: NOW - 20_000 } }))).toBe(true);
    expect(shouldSound("nudge", ctx({ lastPlayedAt: { nudge: NOW - 45_000 } }))).toBe(false);
    expect(shouldSound("nudge", ctx({ lastPlayedAt: { nudge: NOW - SLOW_KIND_GAP_MS } }))).toBe(true);
  });

  it("reads a clock that went backwards as long enough ago, never as never", () => {
    expect(shouldSound("arrival", ctx({ lastPlayedAt: { arrival: NOW + 60_000 } }))).toBe(true);
  });
});

describe("which of two tones speaks for a tick", () => {
  it("ranks somebody waiting over something broken over something finished", () => {
    expect(TONE_PRIORITY.needsPerson).toBeGreaterThan(TONE_PRIORITY.error);
    expect(TONE_PRIORITY.error).toBeGreaterThan(TONE_PRIORITY.done);
    expect(TONE_PRIORITY.done).toBeGreaterThan(TONE_PRIORITY.arrival);
    expect(TONE_PRIORITY.arrival).toBeGreaterThan(TONE_PRIORITY.leadSent);
    expect(TONE_PRIORITY.leadSent).toBeGreaterThan(TONE_PRIORITY.nudge);
    expect(TONE_PRIORITY.nudge).toBeGreaterThan(TONE_PRIORITY.wake);
  });

  it("picks the loudest news, and nothing at all out of an empty tick", () => {
    expect(loudestTone(["wake", "needsPerson", "arrival"])).toBe("needsPerson");
    expect(loudestTone(["leadSent", "done"])).toBe("done");
    expect(loudestTone(["wake"])).toBe("wake");
    expect(loudestTone([])).toBeNull();
  });
});

// ── Which tone an item deserves ─────────────────────────────────────────────────────────────────

describe("the tone an arriving item gets", () => {
  it("gives a lead the soft one, because nobody is sitting on the other end of it", () => {
    expect(toneForItem({ kind: "lead", text: "ada@example.com" })).toBe("leadSent");
    // Even a lead that says "urgent": the visitor left their details and went away.
    expect(toneForItem({ kind: "lead", text: "urgent, call me" })).toBe("leadSent");
  });

  it("gives a task the ordinary tick", () => {
    expect(toneForItem({ kind: "task", text: "book me a slot" })).toBe("arrival");
  });

  it("gives a message that asks for a person the urgent one, and every other message the tick", () => {
    expect(toneForItem({ kind: "message", text: "can I speak to a human please" })).toBe("needsPerson");
    expect(toneForItem({ kind: "message", text: "I want a REFUND" })).toBe("needsPerson");
    expect(toneForItem({ kind: "message", text: "do you ship to Ireland?" })).toBe("arrival");
    expect(toneForItem({ kind: "message", text: null })).toBe("arrival");
  });

  it("only ever makes a tone MORE urgent, which is what makes an English word list defensible", () => {
    // A phrase in one of the other 31 languages is a miss, and a miss is the ordinary tick — still a
    // toast, still a row, still a number. Silence is never the failure mode.
    expect(asksForPerson("posso falar com uma pessoa?")).toBe(false);
    expect(toneForItem({ kind: "message", text: "posso falar com uma pessoa?" })).toBe("arrival");
    expect(asksForPerson("")).toBe(false);
    expect(asksForPerson(undefined)).toBe(false);
    expect(asksForPerson("URGENT")).toBe(true);
  });
});

// ── The three-minute rule ───────────────────────────────────────────────────────────────────────

function waiting(over: Partial<{ mid: string; deviceId: string; createdAt: string; answered: boolean }> = {}) {
  return {
    mid: "iam_1",
    deviceId: "iad_a",
    createdAt: new Date(NOW - NEEDS_PERSON_AFTER_MS).toISOString(),
    answered: false,
    ...over,
  };
}

describe("an item that has been waiting three minutes", () => {
  it("is overdue at exactly three minutes and not a millisecond before", () => {
    expect(agedItems([waiting()], new Set(), NOW)).toHaveLength(1);
    const nearly = waiting({ createdAt: new Date(NOW - NEEDS_PERSON_AFTER_MS + 1).toISOString() });
    expect(agedItems([nearly], new Set(), NOW)).toHaveLength(0);
  });

  it("is not overdue once anybody has answered it", () => {
    expect(agedItems([waiting({ answered: true })], new Set(), NOW)).toHaveLength(0);
  });

  it("fires ONCE, however often the watch turns", () => {
    const announced = new Set<string>();
    const first = agedItems([waiting()], announced, NOW);
    expect(first).toHaveLength(1);
    for (const item of first) announced.add(item.mid);
    // Thirty seconds later the item is still unanswered and still three minutes old. Silence.
    expect(agedItems([waiting()], announced, NOW + 30_000)).toHaveLength(0);
  });

  it("is not overdue on a stamp that will not parse, or one from a clock that is ahead", () => {
    expect(agedItems([waiting({ createdAt: "not a date" })], new Set(), NOW)).toHaveLength(0);
    expect(agedItems([waiting({ createdAt: new Date(NOW + 60_000).toISOString() })], new Set(), NOW)).toHaveLength(0);
  });
});
