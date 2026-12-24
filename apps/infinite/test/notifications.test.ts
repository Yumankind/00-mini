/**
 * THE THREE CHANNELS AN ARRIVAL CAN REACH A PERSON THROUGH (2026-09-12).
 *
 */
import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  allTonesOn,
  DEFAULT_NOTIFY_SETTINGS,
  enabledTones,
  notifyBody,
  notifyFor,
  notifyTag,
  readNotifySettings,
  storableNotifySettings,
  type NotifySettings,
} from "../src/lib/notify.js";
import {
  createArrivalSound,
  soundAllowed,
  SOUND_GAP_MS,
  TONE_GAIN,
  TONE_HZ,
  type ToneContext,
} from "../src/lib/arrival-sound.js";
import type { InboxItem } from "../src/registry/client.js";

function arrival(over: Partial<InboxItem> = {}): InboxItem {
  return {
    mid: "iam_1",
    deviceId: "iad_a",
    kind: "message",
    text: "do you ship to Ireland?",
    contact: null,
    createdAt: "2026-09-12T10:00:00.000Z",
    drainedAt: null,
    repliedAt: null,
    reply: null,
    ...over,
  };
}

const all: NotifySettings = {
  browser: true,
  sound: true,
  kinds: { lead: true, task: true, message: true },
  tones: allTonesOn(),
};

describe("the decision", () => {
  it("says nothing at all about the conversation on screen, in any channel", () => {
    // The most annoying notification there is: a buzz for the message you are reading.
    expect(notifyFor(arrival(), all, true, "iad_a")).toEqual({ toast: false, notification: false, sound: false });
    expect(notifyFor(arrival(), all, false, "iad_a")).toEqual({ toast: false, notification: false, sound: false });
    // Another visitor, while that one is open, is news.
    expect(notifyFor(arrival({ deviceId: "iad_b" }), all, true, "iad_a").toast).toBe(true);
  });

  it("is silent about an unchecked kind — and that is not a filter on the numbers", () => {
    const noLeads: NotifySettings = { ...all, kinds: { lead: false, task: true, message: true } };
    expect(notifyFor(arrival({ kind: "lead" }), noLeads, false, null)).toEqual({
      toast: false,
      notification: false,
      sound: false,
    });
    // The same arrival of another kind still speaks, so this is the checkbox and not a switch-off.
    expect(notifyFor(arrival({ kind: "task" }), noLeads, false, null).notification).toBe(true);
  });

  it("gives a visible tab the toast and a hidden one the notification", () => {
    // The toast lives for six seconds at the bottom of a column: fired into a hidden tab it expires
    // unseen, and the person comes back to a counter that moved for no visible reason.
    expect(notifyFor(arrival(), all, true, null)).toMatchObject({ toast: true, notification: false });
    expect(notifyFor(arrival(), all, false, null)).toMatchObject({ toast: false, notification: true });
  });

  it("needs the switch for the notification, and the other switch for the sound", () => {
    const quiet: NotifySettings = { browser: false, sound: false, kinds: { ...all.kinds }, tones: allTonesOn() };
    expect(notifyFor(arrival(), quiet, false, null)).toEqual({ toast: false, notification: false, sound: false });
    expect(notifyFor(arrival(), { ...quiet, browser: true }, false, null).notification).toBe(true);
    expect(notifyFor(arrival(), { ...quiet, sound: true }, false, null).sound).toBe(true);
  });

  it("plays the tone whether or not the tab is visible: another pane is exactly who it is for", () => {
    expect(notifyFor(arrival(), all, true, null).sound).toBe(true);
    expect(notifyFor(arrival(), all, false, null).sound).toBe(true);
  });

  it("defaults to interrupting for nothing, and counting everything", () => {
    expect(DEFAULT_NOTIFY_SETTINGS.browser).toBe(false);
    expect(DEFAULT_NOTIFY_SETTINGS.sound).toBe(false);
    expect(DEFAULT_NOTIFY_SETTINGS.kinds).toEqual({ lead: true, task: true, message: true });
    // Every tone is ON under a master switch that is OFF: turning the sound on is asking to hear the
    // app, not an invitation to go and tick eight boxes.
    expect(Object.values(DEFAULT_NOTIFY_SETTINGS.tones).every(Boolean)).toBe(true);
    expect(enabledTones(DEFAULT_NOTIFY_SETTINGS).size).toBe(8);
    expect(notifyFor(arrival(), DEFAULT_NOTIFY_SETTINGS, true, null)).toEqual({
      toast: true,
      notification: false,
      sound: false,
    });
  });
});

describe("what a stored setting reads back as", () => {
  it("reads a file written before a field existed as the defaults for that field", () => {
    expect(readNotifySettings(null)).toEqual(DEFAULT_NOTIFY_SETTINGS);
    expect(readNotifySettings({})).toEqual(DEFAULT_NOTIFY_SETTINGS);
    expect(readNotifySettings({ sound: true })).toEqual({ ...DEFAULT_NOTIFY_SETTINGS, sound: true });
    // A `kinds` that is not an object is not a crash on a screen about notifications.
    expect(readNotifySettings({ kinds: "yes" })).toEqual(DEFAULT_NOTIFY_SETTINGS);
    // The tones arrived a round after the rest: every file written before them reads as all eight on.
    expect(readNotifySettings({ sound: true }).tones).toEqual(allTonesOn());
    expect(readNotifySettings({ tones: "loud" })).toEqual(DEFAULT_NOTIFY_SETTINGS);
    expect(readNotifySettings({ tones: { nudge: false } }).tones.nudge).toBe(false);
    expect(readNotifySettings({ tones: { nudge: false } }).tones.arrival).toBe(true);
    expect(enabledTones(readNotifySettings({ tones: { nudge: false, wake: false } })).size).toBe(6);
  });

  it("takes only an explicit false for a kind, so a new kind is on by default", () => {
    expect(readNotifySettings({ kinds: { lead: false } }).kinds).toEqual({ lead: false, task: true, message: true });
  });

  it("takes only an explicit true for a switch, because the switches ask for permissions", () => {
    expect(readNotifySettings({ browser: "yes", sound: 1 })).toMatchObject({ browser: false, sound: false });
  });

  it("copies the nested kinds on the way to the store, because IndexedDB refuses a Vue proxy", () => {
    const settings: NotifySettings = {
      browser: true,
      sound: false,
      kinds: { lead: false, task: true, message: true },
      tones: allTonesOn(),
    };
    const plain = storableNotifySettings(settings);
    expect(plain).toEqual(settings);
    expect(plain.kinds).not.toBe(settings.kinds);
    // Same rule, same reason, one field further along: the eight tones are a nested object too.
    expect(plain.tones).not.toBe(settings.tones);
  });
});

describe("the notification's two strings", () => {
  it("carries the message on one line, cut on a word boundary", () => {
    expect(notifyBody("  do you\nship   to Ireland? ")).toBe("do you ship to Ireland?");
    expect(notifyBody("one two three four five", 12)).toBe("one two…");
    // Nothing to cut on: cut inside the word rather than show nothing.
    expect(notifyBody("aaaaaaaaaaaaaaaaaaaa", 8)).toBe("aaaaaaaa…");
  });

  it("replaces its own line per conversation, and never a pushed one", () => {
    expect(notifyTag({ deviceId: "iad_a" })).toBe("infinite-arrival-iad_a");
    expect(notifyTag({ deviceId: "iad_a" })).not.toContain("inbox");
  });
});

// ── The tone ────────────────────────────────────────────────────────────────────────────────────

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

describe("the rate limit", () => {
  it("allows the first tone and then nothing for ten seconds", () => {
    expect(soundAllowed(null, 0)).toBe(true);
    expect(soundAllowed(1_000, 1_000)).toBe(false);
    expect(soundAllowed(1_000, 1_000 + SOUND_GAP_MS - 1)).toBe(false);
    expect(soundAllowed(1_000, 1_000 + SOUND_GAP_MS)).toBe(true);
  });

  it("treats a clock that went backwards as long enough ago, never as never", () => {
    expect(soundAllowed(5_000, 1_000)).toBe(true);
  });
});

describe("the tone", () => {
  let recorded: Recorded;
  beforeEach(() => {
    recorded = { hz: [], gains: [], contexts: 0 };
  });

  it("plays two sine notes, quietly, on one reused context", () => {
    let now = 0;
    const sound = createArrivalSound(fakeAudio(recorded), () => now);
    expect(sound.play()).toBe(true);
    expect(recorded.hz).toEqual([...TONE_HZ]);
    // ONE ENVELOPE PER NOTE since the eight tones (`lib/tones.ts` says why): an exponential release
    // stretched over a whole motif has already reached the floor by the fourth note of `done`, and a
    // decay that has bottomed out does not come back up. For two equal notes it sounds the same.
    expect(recorded.gains).toEqual([TONE_GAIN, TONE_GAIN]);
    now += SOUND_GAP_MS;
    expect(sound.play()).toBe(true);
    // Browsers cap AudioContexts per document (Chrome's is six): a naive one-per-tone stops making
    // any sound at all after the sixth message.
    expect(recorded.contexts).toBe(1);
  });

  it("plays once for a backlog of eleven items", () => {
    let now = 0;
    const sound = createArrivalSound(fakeAudio(recorded), () => now);
    const played = Array.from({ length: 11 }, () => sound.play());
    expect(played.filter(Boolean)).toHaveLength(1);
    now += SOUND_GAP_MS;
    expect(sound.play()).toBe(true);
  });

  it("makes no sound and does not throw where there is no WebAudio at all", () => {
    const sound = createArrivalSound(() => null);
    expect(sound.play()).toBe(false);
    expect(() => sound.unlock()).not.toThrow();
    expect(() => sound.reset()).not.toThrow();
  });

  it("counts a throw in the middle of WebAudio as having just played, not as an open gate", () => {
    let now = 0;
    const sound = createArrivalSound(
      () =>
        ({
          currentTime: 0,
          destination: {},
          state: "running",
          createGain: () => {
            throw new Error("audio hardware went away");
          },
          createOscillator: () => {
            throw new Error("unreachable");
          },
          resume: () => undefined,
        }) as unknown as ToneContext,
      () => now,
    );
    expect(sound.play()).toBe(false);
    now += 1;
    // Stamped before the notes: eleven failures in a row must not become eleven attempts a second.
    expect(sound.play()).toBe(false);
  });

  it("builds the context on a gesture, so the first tone is not the one the autoplay policy eats", () => {
    const sound = createArrivalSound(fakeAudio(recorded, "suspended"));
    expect(recorded.contexts).toBe(0);
    sound.unlock();
    expect(recorded.contexts).toBe(1);
    // And a tone still goes out on the context that already exists.
    expect(sound.play()).toBe(true);
    expect(recorded.contexts).toBe(1);
  });

  it("drops the context when the switch goes off, and builds a new one when it comes back", () => {
    const sound = createArrivalSound(fakeAudio(recorded), () => 0);
    expect(sound.play()).toBe(true);
    sound.reset();
    // The rate limit is forgotten with it, which is right: turning the sound on IS asking to hear it.
    expect(sound.play()).toBe(true);
    expect(recorded.contexts).toBe(2);
  });
});

// ── The settings round trip, over the store the app actually uses ───────────────────────────────

describe("the settings round trip", () => {
  beforeEach(() => {
    vi.resetModules();
  });

  it("remembers each switch, and reads it back on the next open", async () => {
    const store = new Map<string, unknown>();
    vi.doMock("../src/lib/kv.js", () => ({
      NOTIFICATIONS_KEY: "notifications",
      kvGet: async (key: string) => store.get(key) ?? null,
      kvSet: async (key: string, value: unknown) => void store.set(key, value),
    }));
    // The registry half is not what this is about: a stub keeps the pushed half out of the way.
    vi.doMock("../src/state/registry.js", () => ({
      registryVapidKey: { value: null },
      subscribeBrowser: async () => false,
    }));

    const first = await import("../src/state/notifications.js");
    await first.primeNotifications();
    expect(first.notifySettings.value).toEqual(DEFAULT_NOTIFY_SETTINGS);
    await first.setNotifySound(true);
    await first.setNotifyKind("lead", false);
    expect(first.notifySettings.value).toMatchObject({ sound: true, kinds: { lead: false, task: true, message: true } });
    // A plain object went in — a Vue proxy is what IndexedDB refuses outright, and `kvSet` swallows
    // its failures, so a proxy here is a switch that silently forgets itself (the read-marks bug).
    expect(store.get("notifications")).toEqual({
      browser: false,
      sound: true,
      kinds: { lead: false, task: true, message: true },
      tones: allTonesOn(),
    });

    // The eight tones ride in the same object, under the same key, in the same plain copy.
    await first.setNotifyTone("nudge", false);
    expect((store.get("notifications") as NotifySettings).tones.nudge).toBe(false);

    vi.resetModules();
    const second = await import("../src/state/notifications.js");
    await second.primeNotifications();
    expect(second.notifySettings.value).toMatchObject({ sound: true, kinds: { lead: false } });
    expect(second.notifySettings.value.tones).toMatchObject({ nudge: false, arrival: true });
  });

  it("does not store 'on' for a browser that refused the permission", async () => {
    const store = new Map<string, unknown>();
    vi.doMock("../src/lib/kv.js", () => ({
      NOTIFICATIONS_KEY: "notifications",
      kvGet: async (key: string) => store.get(key) ?? null,
      kvSet: async (key: string, value: unknown) => void store.set(key, value),
    }));
    vi.doMock("../src/state/registry.js", () => ({
      registryVapidKey: { value: null },
      subscribeBrowser: async () => false,
    }));
    const notificationStub = { permission: "default" as NotificationPermission, requestPermission: async () => "denied" as NotificationPermission };
    vi.stubGlobal("Notification", notificationStub);

    const store2 = await import("../src/state/notifications.js");
    await store2.primeNotifications();
    expect(await store2.setNotifyBrowser(true)).toBe(false);
    expect(store2.notifySettings.value.browser).toBe(false);
    expect(store2.notifyPermission.value).toBe("denied");
    expect(store.get("notifications")).toBeUndefined();
    vi.unstubAllGlobals();
  });

  it("stores 'on' when the browser grants it, and 'off' again without asking anything", async () => {
    const store = new Map<string, unknown>();
    vi.doMock("../src/lib/kv.js", () => ({
      NOTIFICATIONS_KEY: "notifications",
      kvGet: async (key: string) => store.get(key) ?? null,
      kvSet: async (key: string, value: unknown) => void store.set(key, value),
    }));
    let subscribes = 0;
    vi.doMock("../src/state/registry.js", () => ({
      // No key on the card: the pushed half must not happen, and must not fail either.
      registryVapidKey: { value: null },
      subscribeBrowser: async () => {
        subscribes += 1;
        return true;
      },
    }));
    let asked = 0;
    vi.stubGlobal("Notification", {
      permission: "default" as NotificationPermission,
      requestPermission: async () => {
        asked += 1;
        return "granted" as NotificationPermission;
      },
    });

    const mod = await import("../src/state/notifications.js");
    await mod.primeNotifications();
    expect(await mod.setNotifyBrowser(true)).toBe(true);
    expect(mod.notifySettings.value.browser).toBe(true);
    expect(subscribes).toBe(0);
    await mod.setNotifyBrowser(false);
    expect(mod.notifySettings.value.browser).toBe(false);
    // Turning it off asks the browser nothing: no API un-grants a permission, and pretending to
    // would be a second prompt for the same thing.
    expect(asked).toBe(1);
    vi.unstubAllGlobals();
  });
});
