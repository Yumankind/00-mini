/**
 * THE SEAM BETWEEN THE FACE A SITE CHOSE AND THE BYTES THAT DRAW IT (`panel/avatar-seam.ts`).
 *
 * Three rules live here and every one of them is about a widget sitting on somebody ELSE's website:
 *
 *  1. `{ kind: "none" }` draws NOTHING, and nothing is not an empty 26 px box: the host element is
 *     emptied and hidden, so the launcher is its label alone and the header starts at the name.
 *  2. A bloub is a LAZY MODULE, so the pixel face is
 *     drawn first, every time, and replaced when the module lands. A widget must never be a blank
 *     square while a request is in flight.
 *  3. If that module never arrives — a plane, a blocked host, a deploy mid-flight — the pixel face
 *     stays. A face that failed to load is not an error the visitor should be shown.
 *
 * The host is a fake rather than a jsdom node because this suite runs in node (vitest.config.ts) and
 * because the three rules above are about WHAT is written, not about how an element behaves.
 */
import { afterEach, describe, expect, it, vi } from "vitest";
import { mountFace, resetFaceFrames } from "../../embed/src/panel/avatar-seam.js";
import { AVATAR_MODULE, FACES_MODULE, resetModuleCache, useModuleImporter } from "../../embed/src/modules.js";
import { moodFrameLookup } from "../../src/avatars/pixel-emotions.js";
import type { AvatarChoice } from "../../src/avatars/choice.js";
import type { Mood } from "../../src/avatars/mood.js";

const HOST = "https://infinite.example";

interface FakeHost {
  innerHTML: string;
  hidden: boolean;
  cleared: number;
  replaceChildren(...nodes: unknown[]): void;
}

function fakeHost(): FakeHost {
  return {
    innerHTML: "",
    hidden: false,
    cleared: 0,
    replaceChildren(...nodes: unknown[]) {
      this.cleared += 1;
      this.innerHTML = "";
      void nodes;
    },
  };
}

const asHost = (host: FakeHost): HTMLElement => host as unknown as HTMLElement;

/** A module that mounts a marker, so "the bloub took over" is something a test can see. */
function fakeModule(host: FakeHost) {
  const mounted: { shape: string; busy: boolean; stopped: boolean }[] = [];
  return {
    mounted,
    module: {
      mountBloub(_host: HTMLElement, opts: { shape: string }) {
        const record = { shape: opts.shape, busy: false, stopped: false };
        mounted.push(record);
        host.innerHTML = `<bloub ${opts.shape}>`;
        return {
          setBusy(busy: boolean) {
            record.busy = busy;
          },
          stop() {
            record.stopped = true;
          },
        };
      },
    },
  };
}

afterEach(() => {
  useModuleImporter(null);
  resetModuleCache();
  resetFaceFrames();
});

/** The lazy emotion table, as `m/faces.js` really exports it. */
const facesModule = { moodFrameLookup };

const mood = (motion: Mood["motion"], expression: Mood["expression"] = "neutre"): Mood => ({ expression, motion });

const BLOUB: AvatarChoice = { kind: "bloub", shape: "pebble", color: "turquoise", expression: "neutre" };

describe("no face at all", () => {
  it("empties the host and hides it", () => {
    const host = fakeHost();
    host.innerHTML = "<svg>the old face</svg>";
    mountFace(asHost(host), { kind: "none" }, { size: 26, paper: "#fff", productHost: HOST });
    expect(host.innerHTML).toBe("");
    expect(host.hidden).toBe(true);
  });

  it("stays empty while a turn is in flight — there is nothing to think with", () => {
    const host = fakeHost();
    const face = mountFace(asHost(host), { kind: "none" }, { size: 26, paper: "#fff", productHost: HOST });
    face.setBusy(true);
    expect(host.innerHTML).toBe("");
    expect(host.hidden).toBe(true);
  });

  it("is left behind the moment the owner chooses a face again", () => {
    const host = fakeHost();
    const face = mountFace(asHost(host), { kind: "none" }, { size: 26, paper: "#fff", productHost: HOST });
    face.set({ kind: "pixel", face: "00" });
    expect(host.hidden).toBe(false);
    expect(host.innerHTML).toContain("<svg");
  });
});

describe("the pixel face", () => {
  it("is drawn in the same tick, with no module and no request", () => {
    const host = fakeHost();
    mountFace(asHost(host), { kind: "pixel", face: "cat" }, { size: 22, paper: "#fff", productHost: HOST });
    expect(host.innerHTML).toContain('width="22"');
    expect(host.hidden).toBe(false);
  });

  it("thinks while a turn is in flight, and stops when it ends", () => {
    const host = fakeHost();
    const face = mountFace(asHost(host), { kind: "pixel", face: "00" }, { size: 26, paper: "#fff", productHost: HOST });
    const idle = host.innerHTML;
    face.setBusy(true);
    expect(host.innerHTML).not.toBe(idle);
    face.setBusy(false);
    expect(host.innerHTML).toBe(idle);
  });
});

describe("a bloub", () => {
  it("fetches its module once, from the product host, and only when it is chosen", async () => {
    const host = fakeHost();
    const fake = fakeModule(host);
    const asked: string[] = [];
    useModuleImporter(async (url) => {
      asked.push(url);
      return fake.module;
    });

    mountFace(asHost(host), { kind: "pixel", face: "00" }, { size: 26, paper: "#fff", productHost: HOST });
    await Promise.resolve();
    expect(asked).toEqual([]);

    const second = fakeHost();
    mountFace(asHost(second), BLOUB, { size: 26, paper: "#fff", productHost: HOST });
    mountFace(asHost(fakeHost()), BLOUB, { size: 22, paper: "#fff", productHost: HOST });
    await vi.waitFor(() => expect(fake.mounted).toHaveLength(2));
    // Two faces, one request: `loadModule` keeps one promise per URL.
    expect(asked).toEqual([`${HOST}${AVATAR_MODULE}`]);
  });

  it("shows the pixel face first, then lets the module take over", async () => {
    const host = fakeHost();
    const fake = fakeModule(host);
    let release: (() => void) | null = null;
    useModuleImporter(
      () =>
        new Promise((resolve) => {
          release = () => resolve(fake.module);
        }),
    );

    mountFace(asHost(host), BLOUB, { size: 26, paper: "#fff", productHost: HOST });
    // In the same tick: the mark, not a blank square.
    expect(host.innerHTML).toContain("<svg");
    await vi.waitFor(() => expect(release).not.toBeNull());
    release!();
    await vi.waitFor(() => expect(host.innerHTML).toBe("<bloub pebble>"));
    expect(fake.mounted[0]!.shape).toBe("pebble");
  });

  it("keeps the pixel face when the module never arrives", async () => {
    const host = fakeHost();
    useModuleImporter(() => Promise.reject(new Error("offline")));
    mountFace(asHost(host), BLOUB, { size: 26, paper: "#fff", productHost: HOST });
    const drawn = host.innerHTML;
    expect(drawn).toContain("<svg");
    await new Promise((r) => setTimeout(r, 0));
    expect(host.innerHTML).toBe(drawn);
    expect(host.hidden).toBe(false);
  });

  it("carries busy into the module, and takes it down on stop", async () => {
    const host = fakeHost();
    const fake = fakeModule(host);
    useModuleImporter(async () => fake.module);
    const face = mountFace(asHost(host), BLOUB, { size: 26, paper: "#fff", productHost: HOST });
    await vi.waitFor(() => expect(fake.mounted).toHaveLength(1));
    face.setBusy(true);
    expect(fake.mounted[0]!.busy).toBe(true);
    face.stop();
    expect(fake.mounted[0]!.stopped).toBe(true);
  });

  it("drops a module that lands after the owner changed their mind", async () => {
    const host = fakeHost();
    const fake = fakeModule(host);
    let release: (() => void) | null = null;
    useModuleImporter(
      () =>
        new Promise((resolve) => {
          release = () => resolve(fake.module);
        }),
    );

    const face = mountFace(asHost(host), BLOUB, { size: 26, paper: "#fff", productHost: HOST });
    await vi.waitFor(() => expect(release).not.toBeNull());
    // The gear's Done, before the module came back.
    face.set({ kind: "none" });
    release!();
    await new Promise((r) => setTimeout(r, 0));
    expect(fake.mounted).toHaveLength(0);
    expect(host.innerHTML).toBe("");
    expect(host.hidden).toBe(true);
  });
});

/**
 * THE SEVENTH LAZY MODULE (2026-09-12) — the thirty pixel-emotion clips.
 *
 * The rule is the bloub module's own, one level quieter: `e.js` already draws the RESTING face (the
 * mark and its three frames have been in there since the first build), so the table is bought by the
 * first mood that is not that — and by nothing else. A visitor who never speaks to the widget, on a
 * site whose owner wrote no mood rule, never fetches it.
 */
describe("the emotion table", () => {
  it("is not fetched for the resting face, and is fetched for the first mood that is not", async () => {
    const asked: string[] = [];
    useModuleImporter(async (url) => {
      asked.push(url);
      return facesModule;
    });

    const host = fakeHost();
    const face = mountFace(asHost(host), { kind: "pixel", face: "00" }, { size: 26, paper: "#fff", productHost: HOST });
    await new Promise((r) => setTimeout(r, 0));
    expect(asked).toEqual([]);

    // The resting mood again is still the resting mood: no fetch.
    face.setMood(mood("idle"));
    await new Promise((r) => setTimeout(r, 0));
    expect(asked).toEqual([]);

    face.setMood(mood("wink"));
    await vi.waitFor(() => expect(asked).toEqual([`${HOST}${FACES_MODULE}`]));
  });

  it("is fetched once for the whole page, however many faces change at the same instant", async () => {
    const asked: string[] = [];
    useModuleImporter(async (url) => {
      asked.push(url);
      return facesModule;
    });
    const header = fakeHost();
    const pill = fakeHost();
    const a = mountFace(asHost(header), { kind: "pixel", face: "00" }, { size: 26, paper: "#fff", productHost: HOST });
    const b = mountFace(asHost(pill), { kind: "pixel", face: "00" }, { size: 22, paper: "#fff", productHost: HOST });
    a.setMood(mood("orbit"));
    b.setMood(mood("orbit"));
    await vi.waitFor(() => expect(asked).toHaveLength(1));
    expect(asked).toEqual([`${HOST}${FACES_MODULE}`]);
  });

  it("draws a face at once and upgrades it in place when the table lands", async () => {
    let release: (() => void) | null = null;
    useModuleImporter(
      () =>
        new Promise((resolve) => {
          release = () => resolve(facesModule);
        }),
    );
    const host = fakeHost();
    const face = mountFace(asHost(host), { kind: "pixel", face: "00" }, { size: 26, paper: "#fff", productHost: HOST });
    face.setMood(mood("wink"));
    // In the same tick: a face, never a blank square.
    const degraded = host.innerHTML;
    expect(degraded).toContain("<svg");
    await vi.waitFor(() => expect(release).not.toBeNull());
    release!();
    await vi.waitFor(() => expect(host.innerHTML).not.toBe(degraded));
  });

  it("degrades a busy mood to the think face, which is what e.js has always drawn", async () => {
    useModuleImporter(() => Promise.reject(new Error("offline")));
    const host = fakeHost();
    const face = mountFace(asHost(host), { kind: "pixel", face: "00" }, { size: 26, paper: "#fff", productHost: HOST });
    const resting = host.innerHTML;
    face.setMood(mood("thinking"));
    await new Promise((r) => setTimeout(r, 0));
    // Not the resting face, and not blank: the think frame, which is the honest fallback.
    expect(host.innerHTML).not.toBe(resting);
    expect(host.innerHTML).toContain("<svg");
  });

  it("keeps a chosen drawing still — a cat does not borrow the logo's eyelids", async () => {
    useModuleImporter(async () => facesModule);
    const host = fakeHost();
    const face = mountFace(asHost(host), { kind: "pixel", face: "cat" }, { size: 26, paper: "#fff", productHost: HOST });
    const drawn = host.innerHTML;
    face.setMood(mood("wink"));
    await new Promise((r) => setTimeout(r, 0));
    expect(host.innerHTML).toBe(drawn);
  });
});

/**
 * THE TWO FACES THAT HAVE NO EXPRESSIONS. A photograph cannot smile and a chat bubble cannot wink, so
 * a mood reaches them as a ring while the agent is busy and a corner dot when it needs the person —
 * and the picker says exactly that in a sentence rather than implying anything more.
 */
describe("a photograph and the chat icon", () => {
  const PHOTO: AvatarChoice = { kind: "image", dataUrl: `data:image/webp;base64,${"A".repeat(64)}` };

  it("draw in the same tick, with no module and no request", async () => {
    const asked: string[] = [];
    useModuleImporter(async (url) => {
      asked.push(url);
      return facesModule;
    });
    const photo = fakeHost();
    mountFace(asHost(photo), PHOTO, { size: 26, paper: "#fff", productHost: HOST });
    expect(photo.innerHTML).toContain(`data:image/webp;base64,${"A".repeat(64)}`);
    const icon = fakeHost();
    mountFace(asHost(icon), { kind: "icon" }, { size: 26, paper: "#fff", productHost: HOST });
    expect(icon.innerHTML).toContain("<path");
    await new Promise((r) => setTimeout(r, 0));
    expect(asked).toEqual([]);
  });

  it("show a ring while the agent is busy and a dot when it needs the person", () => {
    const host = fakeHost();
    const face = mountFace(asHost(host), { kind: "icon" }, { size: 26, paper: "#fff", productHost: HOST });
    expect(host.innerHTML).not.toContain("mini-face-ring");
    expect(host.innerHTML).not.toContain("mini-face-dot");
    face.setMood(mood("thinking"));
    expect(host.innerHTML).toContain("mini-face-ring");
    face.setMood(mood("notify"));
    expect(host.innerHTML).toContain("mini-face-dot");
    face.setMood(mood("idle"));
    expect(host.innerHTML).not.toContain("mini-face-ring");
  });

  it("show nothing at all for a mood they cannot honestly draw", () => {
    const host = fakeHost();
    const face = mountFace(asHost(host), PHOTO, { size: 26, paper: "#fff", productHost: HOST });
    face.setMood(mood("idle", "heureux"));
    expect(host.innerHTML).not.toContain("mini-face-ring");
    expect(host.innerHTML).not.toContain("mini-face-dot");
  });
});
