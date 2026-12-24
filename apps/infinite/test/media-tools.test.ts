/**
 * MEDIA ON THE WORKSPACE'S AI CREDITS, the Mini's half.
 *
 * Pinned: the published catalogue is read the engine's way (newest version, every entry validated,
 * a failure is `[]` and retried soon); the door is the Overblast brain's own base and sealed
 * `sk-obd` token, read at call time, with a sentence for a shut vault and for no workspace; and the
 * three tools are on the agent's table exactly while an Overblast brain is configured.
 */
import { beforeEach, describe, expect, it, vi } from "vitest";
import { createSSRApp, nextTick, shallowRef } from "vue";
import { renderToString } from "vue/server-renderer";
import { readFileSync } from "node:fs";
import { MemoryFs } from "@00/agent-fs";
import type { Tool } from "@00/agent-runtime";

const fake = {
  settingsValue: { selected: "auto" } as Record<string, unknown>,
  sealed: new Map<string, string>(),
  fs: new MemoryFs(),
  settings: () => fake.settingsValue,
  vault: {
    unlocked: true,
    async get(name: string) {
      return fake.sealed.get(name) ?? "";
    },
  },
};
const agentRef = shallowRef<typeof fake | null>(fake);
vi.mock("../src/state/agent.js", () => ({ agent: agentRef }));
const settingsRef = shallowRef<Record<string, unknown>>({ selected: "auto" });
vi.mock("../src/state/connections.js", () => ({ settings: settingsRef, brains: shallowRef([]) }));

const {
  MEDIA_CATALOG_INDEX_URL,
  parseMediaCatalog,
  parseMediaRow,
  readMediaCatalog,
  resetMediaCatalog,
} = await import("../src/lib/media-catalog.js");
const { NO_WORKSPACE, VAULT_SHUT, buildMediaTools, installMediaTools, mediaGateOpen, overblastMediaDoor } = await import(
  "../src/runtime/media-bridge.js"
);
const { resetExtraToolSources } = await import("../src/runtime/extra-tools.js");
const { askMediaApproval, convertImageInBrowser } = await import("../src/runtime/media-bridge.js");
const approvals = await import("../src/state/approvals.js");

const answer = (body: unknown, ok = true) => ({ ok, json: async () => body }) as unknown as Response;
const PUBLISHED = {
  models: [
    { id: "00/example/image-1", orId: "example/image-1", kind: "image", label: "Example: Image 1" },
    { id: "00/example/video-1", orId: "example/video-1", kind: "video", label: "Example: Video 1" },
  ],
};

beforeEach(() => {
  resetMediaCatalog();
  fake.settingsValue = { selected: "auto" };
  fake.sealed.clear();
  fake.vault.unlocked = true;
  agentRef.value = fake;
});

describe("the published catalogue", () => {
  it("parses a published catalogue: every row valid, images and videos both present", () => {
    const rows = parseMediaCatalog(PUBLISHED);
    expect(rows.length).toBe(PUBLISHED.models.length);
    expect(rows.some((r) => r.kind === "image")).toBe(true);
    expect(rows.some((r) => r.kind === "video")).toBe(true);
    for (const row of rows) expect(row.id).toMatch(/^[a-z0-9][a-z0-9/._:-]*$/);
  });

  it("drops a bad entry, never the document, and keeps the first of a duplicate", () => {
    expect(parseMediaRow({ orId: "../etc", label: "x", kind: "image" })).toBeNull();
    expect(parseMediaRow({ orId: "a/b", label: "x", kind: "audio" })).toBeNull();
    expect(parseMediaRow(null)).toBeNull();
    const rows = parseMediaCatalog({
      models: [
        { orId: "a/b", label: "First", kind: "image", modes: ["text→image", 3], priceShort: "$0.01 / image" },
        { orId: "a/b", label: "Second", kind: "image" },
        { orId: "c/d", label: "Clip", kind: "video", durations: [5, -1, "x"], resolutions: ["720p"] },
        "junk",
      ],
    });
    expect(rows).toEqual([
      { id: "a/b", kind: "image", label: "First", modes: ["text→image"], priceShort: "$0.01 / image" },
      { id: "c/d", kind: "video", label: "Clip", modes: [], durations: [5], resolutions: ["720p"] },
    ]);
    expect(parseMediaCatalog({})).toEqual([]);
  });

  it("reads the newest version relative to the index, and caches it for the hour", async () => {
    const asked: string[] = [];
    const fetcher = (async (url: string) => {
      asked.push(url);
      if (url === MEDIA_CATALOG_INDEX_URL) return answer({ versions: [{ version: 2, url: "v/2.json" }, { version: 11, url: "v/11.json" }, { bad: 1 }] });
      return answer({ models: [{ orId: "a/b", label: "AB", kind: "image" }] });
    }) as unknown as typeof fetch;
    expect((await readMediaCatalog(fetcher, 0)).map((r) => r.id)).toEqual(["a/b"]);
    expect(asked).toEqual([MEDIA_CATALOG_INDEX_URL, "https://dl.0-0.chat/catalogs/or-media-models/v/11.json"]);
    await readMediaCatalog(fetcher, 30 * 60_000);
    expect(asked).toHaveLength(2);
  });

  it("answers [] on any failure and asks again a minute later, not an hour", async () => {
    let calls = 0;
    const failing = (async () => {
      calls++;
      throw new Error("offline");
    }) as unknown as typeof fetch;
    expect(await readMediaCatalog(failing, 0)).toEqual([]);
    expect(await readMediaCatalog(failing, 30_000)).toEqual([]);
    expect(calls).toBe(1);
    await readMediaCatalog(failing, 61_000);
    expect(calls).toBe(2);
    resetMediaCatalog();
    expect(await readMediaCatalog((async () => answer({}, false)) as unknown as typeof fetch, 0)).toEqual([]);
  });
});

describe("the door", () => {
  it("is the Overblast brain's base and sealed device token, read at call time", async () => {
    fake.settingsValue = { selected: "overblast", overblast: { baseUrl: "https://w.example/ai/v1", model: "m" } };
    fake.sealed.set("overblast.deviceToken", "sk-obd-k1.s");
    expect(await overblastMediaDoor(fake)).toEqual({ base: "https://w.example/ai/v1", token: "sk-obd-k1.s" });
  });

  it("says unlock when the vault is shut, and connect when there is no workspace or no token", async () => {
    await expect(overblastMediaDoor(null)).rejects.toThrow(NO_WORKSPACE);
    await expect(overblastMediaDoor(fake)).rejects.toThrow(NO_WORKSPACE);
    fake.settingsValue = { overblast: { baseUrl: "https://w.example/ai/v1" } };
    await expect(overblastMediaDoor(fake)).rejects.toThrow(NO_WORKSPACE);
    fake.vault.unlocked = false;
    await expect(overblastMediaDoor(fake)).rejects.toThrow(VAULT_SHUT);
  });

  it("reaches the agent as the tool's answer, and nothing is fetched", async () => {
    const fetchSpy = vi.fn();
    vi.stubGlobal("fetch", fetchSpy);
    try {
      const [, image] = buildMediaTools({ models: async () => [] });
      const ctx = { fs: new MemoryFs(), sandbox: "workspace", signal: new AbortController().signal, emit: () => {} };
      const r = await image!.run({ prompt: "a logo" }, ctx);
      expect(r).toEqual({ output: NO_WORKSPACE, isError: true });
      expect(fetchSpy).not.toHaveBeenCalled();
    } finally {
      vi.unstubAllGlobals();
    }
  });
});

describe("the gate", () => {
  it("puts the three tools on the table exactly while an Overblast brain is configured", async () => {
    const tables: string[][] = [];
    const runtime = { setExtraTools: (tools: Tool[]) => void tables.push(tools.map((t) => t.schema.name)) };
    resetExtraToolSources(runtime);
    expect(mediaGateOpen(fake)).toBe(false);
    const stop = installMediaTools(runtime);
    expect(tables.at(-1)).toEqual([]);

    fake.settingsValue = { overblast: { baseUrl: "https://w.example/ai/v1", model: "m" } };
    settingsRef.value = { ...fake.settingsValue };
    await nextTick();
    expect(tables.at(-1)).toEqual(["media_models", "image_generate", "video_generate"]);

    // A settings sync that changes nothing about the gate does not rebuild the table.
    const before = tables.length;
    settingsRef.value = { ...fake.settingsValue, selected: "overblast" };
    await nextTick();
    expect(tables.length).toBe(before);

    fake.settingsValue = { selected: "auto" };
    settingsRef.value = { ...fake.settingsValue };
    await nextTick();
    expect(tables.at(-1)).toEqual([]);
    stop();
  });

  it("does nothing on a runtime that cannot take extra tools", () => {
    expect(installMediaTools(null)).toBeTypeOf("function");
    expect(installMediaTools({})).toBeTypeOf("function");
  });
});

// ── 2026-09-24: every generation asks, in words about credits; PNG asked is PNG saved ───────────

describe("the question before a generation", () => {
  beforeEach(() => approvals.resetApprovals());

  it("goes into the approvals queue as a once-only credits question the person can read", async () => {
    const answer = askMediaApproval({
      tool: "image_generate",
      kind: "image",
      model: "recraft/recraft-v4",
      modelLabel: "Recraft V4",
      price: "$0.08 / image",
      prompt: "A small green rocket logo",
      saveTo: "kinds/logo.png",
    });
    const item = approvals.current.value!;
    expect(item).toMatchObject({ name: "image_generate", once: true, credits: true });
    expect(item.args).toEqual({
      kind: "image",
      model: "Recraft V4 (recraft/recraft-v4)",
      price: "$0.08 / image",
      prompt: "A small green rocket logo",
      saveTo: "kinds/logo.png",
    });
    approvals.allowOnce(item.id);
    expect(await answer).toBe(true);
    // A refusal is a plain no, and a closing tab answers every waiter.
    const no = askMediaApproval({ tool: "video_generate", kind: "video", model: "a/b", prompt: "x", saveTo: "files/" });
    approvals.refuse(approvals.current.value!.id);
    expect(await no).toBe(false);
    const gone = askMediaApproval({ tool: "image_generate", kind: "image", model: "a/b", prompt: "x", saveTo: "files/" });
    approvals.refuseAll();
    expect(await gone).toBe(false);
  });

  it("is what the Mini's image_generate asks, and a no reaches the agent before anything is sent", async () => {
    const fetchSpy = vi.fn();
    vi.stubGlobal("fetch", fetchSpy);
    try {
      const [, image] = buildMediaTools({
        door: async () => ({ base: "https://w.example/ai/v1", token: "t" }),
        models: async () => [],
      });
      const ctx = { fs: new MemoryFs(), sandbox: "workspace", signal: new AbortController().signal, emit: () => {} };
      const pending = image!.run({ prompt: "a logo", model: "a/b", path: "kinds/logo.png" }, ctx);
      await vi.waitFor(() => expect(approvals.current.value?.credits).toBe(true));
      expect(approvals.current.value!.args.saveTo).toBe("kinds/logo.png");
      approvals.refuse(approvals.current.value!.id);
      const r = await pending;
      expect(r.isError).toBe(true);
      expect(r.output).toContain("did not approve");
      expect(fetchSpy).not.toHaveBeenCalled();
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it("is drawn as a credits question: the sentence, the model, the price, the prompt, the file, and no Always allow", async () => {
    const ApprovalsModal = (await import("../src/components/ApprovalsModal.vue")).default;
    void askMediaApproval({
      tool: "image_generate",
      kind: "image",
      model: "recraft/recraft-v4",
      modelLabel: "Recraft V4",
      price: "$0.08 / image",
      prompt: "A small green rocket logo",
      saveTo: "kinds/logo.png",
    });
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const html = await renderToString(createSSRApp(ApprovalsModal as any));
    expect(html).toContain("This uses your workspace&#39;s AI credits");
    expect(html).toContain("Your agent wants to generate an image");
    expect(html).toContain("Recraft V4 (recraft/recraft-v4)");
    expect(html).toContain("$0.08 / image");
    expect(html).toContain("A small green rocket logo");
    expect(html).toContain("kinds/logo.png");
    expect(html).toContain("Generate");
    expect(html).not.toContain("Always allow");
  });
});

describe("re-encoding a picture in the page", () => {
  const WEBP = new Uint8Array([0x52, 0x49, 0x46, 0x46, 0, 0, 0, 0, 0x57, 0x45, 0x42, 0x50]);
  const PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);

  /** A canvas that records what was drawn and answers with `out` bytes of `type`. */
  function fakeCanvas(type: string, out: Uint8Array, calls: string[]) {
    return {
      createImageBitmap: async () => ({ width: 4, height: 3, close: () => calls.push("close") }),
      OffscreenCanvas: class {
        constructor(w: number, h: number) {
          calls.push(`canvas ${w}x${h}`);
        }
        getContext() {
          return {
            fillStyle: "",
            fillRect: () => calls.push("fill"),
            drawImage: () => calls.push("draw"),
          };
        }
        async convertToBlob(opts: { type: string; quality?: number }) {
          calls.push(`encode ${opts.type}${opts.quality ? ` q${opts.quality}` : ""}`);
          return new Blob([out as BlobPart], { type });
        }
      },
    };
  }

  it("draws the decoded picture and encodes it as the asked type", async () => {
    const calls: string[] = [];
    const bytes = await convertImageInBrowser(WEBP, "png", fakeCanvas("image/png", PNG, calls) as never);
    expect(bytes).toEqual(PNG);
    expect(calls).toEqual(["canvas 4x3", "draw", "close", "encode image/png"]);
  });

  it("paints a JPEG over white, since JPEG has no transparency", async () => {
    const calls: string[] = [];
    await convertImageInBrowser(PNG, "jpeg", fakeCanvas("image/jpeg", new Uint8Array([0xff, 0xd8, 0xff]), calls) as never);
    expect(calls).toEqual(["canvas 4x3", "fill", "draw", "close", "encode image/jpeg q0.92"]);
  });

  it("answers null when there is no canvas, the encoder answers another type, or decoding fails", async () => {
    expect(await convertImageInBrowser(WEBP, "png", {})).toBeNull();
    expect(await convertImageInBrowser(PNG, "webp", fakeCanvas("image/png", PNG, []) as never)).toBeNull();
    const broken = { ...fakeCanvas("image/png", PNG, []), createImageBitmap: async () => { throw new Error("cannot decode"); } };
    expect(await convertImageInBrowser(WEBP, "png", broken as never)).toBeNull();
  });
});
