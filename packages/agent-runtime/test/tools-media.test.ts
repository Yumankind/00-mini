// image_generate / video_generate / media_models on the workspace's AI credits (2026-09-24).
//
// The wire is the Overblast proxy's media doors on the brain's own `sk-obd` token; what is pinned
// here is everything this side decides: which model (the published catalogue, never a guess), what
// is sent (prompt and model, nothing invented), where the bytes land (inside the sandbox, never over
// an existing file), what the agent is told (the path and the Markdown that shows it), and that a
// refusal reaches the agent in the worker's own sentence.

import { describe, expect, it, vi } from "vitest";
import {
  MEDIA_DECLINED,
  MEDIA_TOOL_NAMES,
  imageFormatOf,
  type MediaApprovalRequest,
  mediaSlug,
  mediaTools,
  sniffMedia,
  type AgentEvent,
  type MediaModelRow,
  type MediaToolsOptions,
  type Tool,
  type ToolContext,
} from "../src/index.js";
import { MemoryFs } from "./memory-fs.js";

const PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1, 2, 3]);
const MP4 = new Uint8Array([0, 0, 0, 0x18, 0x66, 0x74, 0x79, 0x70, 0x69, 0x73, 0x6f, 0x6d]);
const b64 = (bytes: Uint8Array) => btoa(String.fromCharCode(...bytes));

const CATALOGUE: MediaModelRow[] = [
  { id: "google/gemini-3.1-flash-image", kind: "image", label: "Gemini Flash Image", modes: ["text→image"], priceShort: "≈ $0.155 / image" },
  { id: "recraft/recraft-v4", kind: "image", label: "Recraft V4", modes: ["text→image"], priceShort: "$0.08 / image" },
  { id: "alibaba/happyhorse-1.0", kind: "video", label: "HappyHorse 1.0", modes: ["text→video"], priceShort: "$0.198 / s (720p)", durations: [3, 15], resolutions: ["720p", "1080p"] },
];

const json = (body: unknown, status = 200, headers: Record<string, string> = {}) =>
  new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json", ...headers } });

function setup(over: Partial<MediaToolsOptions> & { fetch?: MediaToolsOptions["fetch"] } = {}) {
  const fs = new MemoryFs({ "workspace/AGENTS.md": "be brief" });
  const events: AgentEvent[] = [];
  const ctx: ToolContext = { fs, sandbox: "workspace", signal: new AbortController().signal, emit: (e) => events.push(e) };
  const fetchMock = vi.fn(over.fetch ?? (async () => json({ data: [{ b64_json: b64(PNG) }] })));
  const asked: MediaApprovalRequest[] = [];
  const tools = mediaTools({
    door: async () => ({ base: "https://w.example/ai/v1/", token: "sk-obd-k1.secret" }),
    models: async () => CATALOGUE,
    approve: async (request) => {
      asked.push(request);
      return true;
    },
    defaultImageModel: "google/gemini-3.1-flash-image",
    now: () => new Date("2026-09-24T10:11:12Z"),
    sleep: async () => {},
    pollIntervalMs: 1,
    ...over,
    fetch: fetchMock as unknown as typeof fetch,
  });
  const byName = (n: string) => tools.find((t) => t.schema.name === n) as Tool;
  return { fs, ctx, events, fetchMock, byName, asked };
}

describe("the table", () => {
  it("is the engine's names, and the two that spend hold their own question rather than the runtime's", () => {
    const { byName } = setup();
    expect(MEDIA_TOOL_NAMES).toEqual(["media_models", "image_generate", "video_generate"]);
    expect(byName("media_models").tier).toBe("safe");
    // `safe` to the runtime ON PURPOSE (2026-09-24): its `confirm` dialog offers "Always allow",
    // remembered per tool, and after one press every generation ran unasked. The tool asks instead.
    expect(byName("image_generate").tier).toBe("safe");
    expect(byName("video_generate").tier).toBe("safe");
  });
});

describe("media_models", () => {
  it("lists the catalogue with its published prices and names the default image model", async () => {
    const { byName, ctx } = setup();
    const out = (await byName("media_models").run({}, ctx)).output;
    expect(out).toContain("Image models (default: google/gemini-3.1-flash-image):");
    expect(out).toContain("- recraft/recraft-v4 — Recraft V4 · $0.08 / image");
    expect(out).toContain("- alibaba/happyhorse-1.0 — HappyHorse 1.0 · $0.198 / s (720p) (text→video; 3–15s; 720p/1080p)");
  });

  it("filters by kind and search, and says so when the catalogue cannot be read", async () => {
    const { byName, ctx } = setup();
    const videos = (await byName("media_models").run({ kind: "video" }, ctx)).output;
    expect(videos).not.toContain("Image models");
    const found = (await byName("media_models").run({ search: "recraft" }, ctx)).output;
    expect(found).toContain("- recraft/recraft-v4");
    expect(found).not.toContain("- google/");
    const broken = setup({ models: async () => { throw new Error("offline"); } });
    const r = await broken.byName("media_models").run({}, broken.ctx);
    expect(r.isError).toBe(true);
  });
});

describe("image_generate", () => {
  it("posts prompt and model to <base>/images on the device token, and saves the picture under files/", async () => {
    const { byName, ctx, fs, fetchMock, events } = setup();
    const r = await byName("image_generate").run({ prompt: "A red fox logo, flat, orange on white" }, ctx);
    expect(r.isError).toBeFalsy();
    const [url, init] = fetchMock.mock.calls[0]!;
    expect(url).toBe("https://w.example/ai/v1/images");
    expect((init as RequestInit).method).toBe("POST");
    expect(((init as RequestInit).headers as Record<string, string>).authorization).toBe("Bearer sk-obd-k1.secret");
    expect(JSON.parse(String((init as RequestInit).body))).toEqual({
      model: "google/gemini-3.1-flash-image",
      prompt: "A red fox logo, flat, orange on white",
    });
    const path = "workspace/files/a-red-fox-logo-flat-orange-20260924-101112.png";
    expect(await fs.readFile(path)).toEqual(PNG);
    const sidecar = JSON.parse(await fs.readText(path.replace(/\.png$/, ".json")));
    expect(sidecar).toMatchObject({ kind: "image", tool: "image_generate", model: "google/gemini-3.1-flash-image" });
    expect(events).toContainEqual({ type: "file_changed", path, op: "write" });
    // The agent is handed the path AND the Markdown the thread renders from the workspace.
    expect(r.output).toContain("files/a-red-fox-logo-flat-orange-20260924-101112.png");
    expect(r.output).toContain(`](${path})`);
  });

  it("honours into and name, and never overwrites an existing file", async () => {
    const { byName, ctx, fs } = setup();
    await byName("image_generate").run({ prompt: "logo", into: "projects/site/assets", name: "Logo" }, ctx);
    await byName("image_generate").run({ prompt: "logo", into: "projects/site/assets", name: "Logo" }, ctx);
    expect(await fs.stat("workspace/projects/site/assets/logo.png")).not.toBeNull();
    expect(await fs.stat("workspace/projects/site/assets/logo-2.png")).not.toBeNull();
  });

  it("refuses a folder outside the workspace before anything is spent", async () => {
    const { byName, ctx, fetchMock } = setup();
    const r = await byName("image_generate").run({ prompt: "x", into: "../outside" }, ctx);
    expect(r.isError).toBe(true);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("takes a model only from the catalogue, and never a video model", async () => {
    const { byName, ctx, fetchMock } = setup();
    const unknown = await byName("image_generate").run({ prompt: "x", model: "made/up" }, ctx);
    expect(unknown.isError).toBe(true);
    expect(unknown.output).toContain("media_models");
    const video = await byName("image_generate").run({ prompt: "x", model: "alibaba/happyhorse-1.0" }, ctx);
    expect(video.output).toContain("video_generate");
    expect(fetchMock).not.toHaveBeenCalled();
    await byName("image_generate").run({ prompt: "x", model: "recraft/recraft-v4" }, ctx);
    expect(JSON.parse(String((fetchMock.mock.calls[0]![1] as RequestInit).body)).model).toBe("recraft/recraft-v4");
  });

  it("falls back to the first catalogue image when the default is not published, and to the door when the catalogue is unreadable", async () => {
    const a = setup({ defaultImageModel: "gone/model" });
    await a.byName("image_generate").run({ prompt: "x" }, a.ctx);
    expect(JSON.parse(String((a.fetchMock.mock.calls[0]![1] as RequestInit).body)).model).toBe("google/gemini-3.1-flash-image");
    const b = setup({ models: async () => [] });
    await b.byName("image_generate").run({ prompt: "x", model: "any/id" }, b.ctx);
    expect(JSON.parse(String((b.fetchMock.mock.calls[0]![1] as RequestInit).body)).model).toBe("any/id");
  });

  it("surfaces the worker's own sentence for a refusal — insufficient credits above all", async () => {
    const sentence = "Your workspace is out of AI credits. Add credits to keep going.";
    const { byName, ctx, fs } = setup({
      fetch: async () => json({ error: { message: sentence, code: "insufficient_credits", balanceCents: 0 } }, 402),
    });
    const r = await byName("image_generate").run({ prompt: "x" }, ctx);
    expect(r).toEqual({ output: sentence, isError: true });
    expect(await fs.stat("workspace/files")).toBeNull();
  });

  it("adds the wait to a rate limit, and reads a string error too", async () => {
    const limited = setup({ fetch: async () => json({ error: "Slow down." }, 429, { "retry-after": "7" }) });
    expect((await limited.byName("image_generate").run({ prompt: "x" }, limited.ctx)).output).toBe("Slow down. Try again in 7 seconds.");
    const bare = setup({ fetch: async () => new Response("nope", { status: 502 }) });
    expect((await bare.byName("image_generate").run({ prompt: "x" }, bare.ctx)).output).toContain("(502)");
  });

  it("says what came back when a 200 carries no picture, and reads a data: URL when it does", async () => {
    const empty = setup({ fetch: async () => json({ data: [] }) });
    expect((await empty.byName("image_generate").run({ prompt: "x" }, empty.ctx)).isError).toBe(true);
    const dataUrl = setup({ fetch: async () => json({ data: [{ url: `data:image/png;base64,${b64(PNG)}` }] }) });
    const r = await dataUrl.byName("image_generate").run({ prompt: "x", name: "d" }, dataUrl.ctx);
    expect(r.isError).toBeFalsy();
    expect(await dataUrl.fs.readFile("workspace/files/d.png")).toEqual(PNG);
  });

  it("repeats the host's sentence when there is no door (a locked vault)", async () => {
    const { byName, ctx, fetchMock } = setup({ door: async () => { throw new Error("Unlock your vault to use your workspace's AI credits."); } });
    const r = await byName("image_generate").run({ prompt: "x" }, ctx);
    expect(r.output).toBe("Unlock your vault to use your workspace's AI credits.");
    expect(fetchMock).not.toHaveBeenCalled();
  });
});

describe("video_generate", () => {
  function videoFetch(statuses: string[]) {
    let polls = 0;
    return async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.endsWith("/videos")) return json({ id: "job-1", status: "queued" }, 202);
      if (url.endsWith("/videos/job-1")) return json({ id: "job-1", status: statuses[Math.min(polls++, statuses.length - 1)] });
      if (url.endsWith("/videos/job-1/content")) return new Response(MP4, { status: 200 });
      return new Response("?", { status: 404 });
    };
  }

  it("requires a model from the catalogue, then submits, polls, downloads the content route and saves an mp4", async () => {
    const { byName, ctx, fs, fetchMock } = setup({ fetch: videoFetch(["in_progress", "completed"]) });
    expect((await byName("video_generate").run({ prompt: "waves" }, ctx)).output).toContain("media_models");
    const r = await byName("video_generate").run({ prompt: "Waves at dusk", model: "alibaba/happyhorse-1.0", name: "waves" }, ctx);
    expect(r.isError).toBeFalsy();
    const urls = fetchMock.mock.calls.map((c) => String(c[0]));
    expect(urls[0]).toBe("https://w.example/ai/v1/videos");
    expect(JSON.parse(String((fetchMock.mock.calls[0]![1] as RequestInit).body))).toEqual({ model: "alibaba/happyhorse-1.0", prompt: "Waves at dusk" });
    expect(urls).toContain("https://w.example/ai/v1/videos/job-1/content");
    expect(await fs.readFile("workspace/files/waves.mp4")).toEqual(MP4);
    expect(JSON.parse(await fs.readText("workspace/files/waves.json"))).toMatchObject({ jobId: "job-1", tool: "video_generate" });
  });

  it("refuses an image model", async () => {
    const { byName, ctx } = setup({ fetch: videoFetch(["completed"]) });
    const r = await byName("video_generate").run({ prompt: "x", model: "recraft/recraft-v4" }, ctx);
    expect(r.output).toContain("image_generate");
  });

  it("reports a failed render by name and saves nothing", async () => {
    const { byName, ctx, fs } = setup({ fetch: videoFetch(["failed"]) });
    const r = await byName("video_generate").run({ prompt: "x", model: "alibaba/happyhorse-1.0" }, ctx);
    expect(r).toMatchObject({ isError: true });
    expect(r.output).toContain("failed");
    expect(await fs.stat("workspace/files")).toBeNull();
  });

  it("stops waiting at the deadline and says the render is still billed", async () => {
    let t = Date.parse("2026-09-24T10:00:00Z");
    const { byName, ctx } = setup({
      fetch: videoFetch(["in_progress"]),
      now: () => new Date((t += 60_000)),
      timeoutMs: 5 * 60_000,
    });
    const r = await byName("video_generate").run({ prompt: "x", model: "alibaba/happyhorse-1.0" }, ctx);
    expect(r.isError).toBe(true);
    expect(r.output).toContain("billed");
  });
});

describe("helpers", () => {
  it("slugs a prompt into a short, safe file name", () => {
    expect(mediaSlug("Crème brûlée — a hero shot for the café's site!")).toBe("creme-brulee-a-hero-shot-for");
    expect(mediaSlug("!!!")).toBe("media");
  });

  it("names the bytes by what they are", () => {
    expect(sniffMedia(PNG)?.ext).toBe("png");
    expect(sniffMedia(new Uint8Array([0xff, 0xd8, 0xff, 0xe0]))?.ext).toBe("jpg");
    expect(sniffMedia(MP4)?.ext).toBe("mp4");
    expect(sniffMedia(new Uint8Array([1, 2, 3]))).toBeNull();
  });
});

describe("the edges, each with the sentence it owes", () => {
  it("names webp, gif and webm too, and falls back to png / mp4 for bytes it does not know", async () => {
    expect(sniffMedia(new Uint8Array([0x52, 0x49, 0x46, 0x46, 0, 0, 0, 0, 0x57, 0x45, 0x42, 0x50]))?.ext).toBe("webp");
    expect(sniffMedia(new Uint8Array([0x47, 0x49, 0x46, 0x38, 0x39, 0x61]))?.ext).toBe("gif");
    expect(sniffMedia(new Uint8Array([0x1a, 0x45, 0xdf, 0xa3]))?.ext).toBe("webm");
    const odd = setup({ fetch: async () => json({ data: [{ b64_json: b64(new Uint8Array([9, 9, 9])) }] }) });
    await odd.byName("image_generate").run({ prompt: "x", name: "odd" }, odd.ctx);
    expect(await odd.fs.stat("workspace/files/odd.png")).not.toBeNull();
  });

  it("fetches an https picture URL, and refuses an answer whose URL it cannot use", async () => {
    const hosted = setup({
      fetch: async (input: RequestInfo | URL) =>
        String(input).endsWith("/images") ? json({ data: [{ url: "https://cdn.example/p.png" }] }) : new Response(PNG),
    });
    const r = await hosted.byName("image_generate").run({ prompt: "x", name: "h" }, hosted.ctx);
    expect(r.isError).toBeFalsy();
    expect(await hosted.fs.readFile("workspace/files/h.png")).toEqual(PNG);
    const plain = setup({ fetch: async () => json({ data: [{ url: "http://insecure.example/p.png" }] }) });
    expect((await plain.byName("image_generate").run({ prompt: "x" }, plain.ctx)).isError).toBe(true);
    const shapeless = setup({ fetch: async () => json({}) });
    expect((await shapeless.byName("image_generate").run({ prompt: "x" }, shapeless.ctx)).isError).toBe(true);
  });

  it("says the door could not be reached, or that the person stopped it", async () => {
    const down = setup({ fetch: async () => { throw new Error("network down"); } });
    expect((await down.byName("image_generate").run({ prompt: "x" }, down.ctx)).output).toContain("network down");
    const stopped = setup({ fetch: async () => { throw new Error("aborted"); } });
    const ac = new AbortController();
    ac.abort();
    const r = await stopped.byName("image_generate").run({ prompt: "x" }, { ...stopped.ctx, signal: ac.signal });
    expect(r.output).toContain("Stopped");
  });

  it("asks for a prompt, and has its own sentence for a door that throws without one", async () => {
    const { byName, ctx } = setup({ door: async () => { throw new Error(""); } });
    expect((await byName("image_generate").run({}, ctx)).output).toContain("prompt is required");
    expect((await byName("image_generate").run({ prompt: "x" }, ctx)).output).toContain("not reachable");
    expect((await byName("video_generate").run({}, ctx)).output).toContain("prompt is required");
    expect((await byName("video_generate").run({ prompt: "x", model: "alibaba/happyhorse-1.0" }, ctx)).output).toContain("not reachable");
  });

  it("has no default to offer when the catalogue is unreadable and none was configured", async () => {
    const { byName, ctx, fetchMock } = setup({ models: async () => [], defaultImageModel: undefined });
    expect((await byName("image_generate").run({ prompt: "x" }, ctx)).output).toContain("Name a image model");
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("lists a row with nothing but its name, says when nothing matches, and picks the first image when no default is set", async () => {
    const bare = setup({ models: async () => [{ id: "a/b", kind: "image", label: "AB", modes: [] }], defaultImageModel: undefined });
    const out = (await bare.byName("media_models").run({}, bare.ctx)).output;
    expect(out).toContain("Image models (default: a/b):");
    expect(out).toContain("- a/b — AB");
    expect((await bare.byName("media_models").run({ search: "zzz" }, bare.ctx)).output).toContain("No model");
  });

  it("uses the global fetch when the host passes none", async () => {
    const spy = vi.fn(async () => json({ data: [{ b64_json: b64(PNG) }] }));
    vi.stubGlobal("fetch", spy);
    try {
      const fs = new MemoryFs({});
      const ctx: ToolContext = { fs, sandbox: "workspace", signal: new AbortController().signal, emit: () => {} };
      const [, image] = mediaTools({ door: async () => ({ base: "https://w.example/ai/v1", token: "t" }), models: async () => CATALOGUE, approve: async () => true });
      expect((await image!.run({ prompt: "x" }, ctx)).isError).toBeFalsy();
      expect(spy).toHaveBeenCalled();
    } finally {
      vi.unstubAllGlobals();
    }
  });

  describe("video", () => {
    const model = "alibaba/happyhorse-1.0";
    const route = (handlers: Record<string, () => Response | Promise<Response>>) => async (input: RequestInfo | URL) => {
      const url = String(input);
      for (const [suffix, h] of Object.entries(handlers)) if (url.endsWith(suffix)) return h();
      return new Response("?", { status: 404 });
    };

    it("refuses a folder outside the workspace, and reports a door that cannot be reached", async () => {
      const a = setup();
      expect((await a.byName("video_generate").run({ prompt: "x", model, into: "../x" }, a.ctx)).isError).toBe(true);
      const b = setup({ fetch: async () => { throw new Error("offline"); } });
      expect((await b.byName("video_generate").run({ prompt: "x", model }, b.ctx)).output).toContain("offline");
      const ac = new AbortController();
      ac.abort();
      expect((await b.byName("video_generate").run({ prompt: "x", model }, { ...b.ctx, signal: ac.signal })).output).toContain("Stopped");
    });

    it("passes on a refused submit, and a submit that names no job", async () => {
      const refused = setup({ fetch: async () => json({ error: { message: "Not enough credits for a render." } }, 402) });
      expect((await refused.byName("video_generate").run({ prompt: "x", model }, refused.ctx)).output).toBe("Not enough credits for a render.");
      const nameless = setup({ fetch: async () => json({ status: "queued" }, 202) });
      expect((await nameless.byName("video_generate").run({ prompt: "x", model }, nameless.ctx)).output).toContain("no job");
    });

    it("rides out a failed status check, and stops waiting when the person stops the run", async () => {
      let polls = 0;
      const flaky = setup({
        fetch: route({
          "/videos": () => json({ id: "j" }, 202),
          "/videos/j": () => (polls++ === 0 ? new Response("", { status: 500 }) : json({ status: polls > 2 ? "completed" : "running" })),
          "/videos/j/content": () => new Response(new Uint8Array([7, 7, 7])),
        }),
      });
      const r = await flaky.byName("video_generate").run({ prompt: "Night city" }, flaky.ctx).catch(() => null);
      expect(r?.isError).toBe(true); // no model: refused before anything
      const ok = await flaky.byName("video_generate").run({ prompt: "Night city", model }, flaky.ctx);
      expect(ok.isError).toBeFalsy();
      expect(ok.output).toMatch(/files\/night-city-\d{8}-\d{6}\.mp4/);

      const ac = new AbortController();
      const waiting = setup({
        fetch: route({ "/videos": () => json({ id: "j", status: "running" }, 202) }),
        sleep: async () => ac.abort(),
      });
      const stopped = await waiting.byName("video_generate").run({ prompt: "x", model }, { ...waiting.ctx, signal: ac.signal });
      expect(stopped.output).toContain("billed");
    });

    it("says so when the finished clip cannot be fetched, is refused, or is empty", async () => {
      const done = { "/videos": () => json({ id: "j", status: "completed" }, 202) };
      const thrown = setup({ fetch: async (i: RequestInfo | URL) => (String(i).endsWith("/content") ? Promise.reject(new Error("x")) : route(done)(i)) });
      expect((await thrown.byName("video_generate").run({ prompt: "x", model }, thrown.ctx)).output).toContain("could not be downloaded");
      const refused = setup({ fetch: route({ ...done, "/content": () => json({ error: "gone" }, 410) }) });
      expect((await refused.byName("video_generate").run({ prompt: "x", model }, refused.ctx)).output).toBe("gone");
      const empty = setup({ fetch: route({ ...done, "/content": () => new Response(new Uint8Array(0)) }) });
      expect((await empty.byName("video_generate").run({ prompt: "x", model }, empty.ctx)).output).toContain("empty");
    });
  });
});

// ── 2026-09-24: asked every time, and the format asked for ──────────────────────────────────────

const WEBP = new Uint8Array([0x52, 0x49, 0x46, 0x46, 0, 0, 0, 0, 0x57, 0x45, 0x42, 0x50, 7, 7]);
const JPEG = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 1, 2]);
const answering = (bytes: Uint8Array) => async () => json({ data: [{ b64_json: b64(bytes) }] });

describe("every generation asks the person first, and a no spends nothing", () => {
  it("asks with the model, its published price, the prompt and where it lands — before anything is sent", async () => {
    const { byName, ctx, fetchMock, asked } = setup();
    fetchMock.mockImplementation(async () => {
      // The question was asked BEFORE the door was called.
      expect(asked).toHaveLength(1);
      return json({ data: [{ b64_json: b64(PNG) }] });
    });
    await byName("image_generate").run({ prompt: "A green rocket", model: "recraft/recraft-v4", path: "kinds/logo.png" }, ctx);
    expect(asked).toEqual([
      {
        tool: "image_generate",
        kind: "image",
        model: "recraft/recraft-v4",
        modelLabel: "Recraft V4",
        price: "$0.08 / image",
        prompt: "A green rocket",
        saveTo: "kinds/logo.png",
      },
    ]);
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it("asks again on the next call: there is no remembered yes", async () => {
    const { byName, ctx, asked } = setup();
    await byName("image_generate").run({ prompt: "one" }, ctx);
    await byName("image_generate").run({ prompt: "two" }, ctx);
    expect(asked.map((a) => a.prompt)).toEqual(["one", "two"]);
    // With no file named, the folder is what the person reads.
    expect(asked[0]!.saveTo).toBe("files/");
  });

  it("sends nothing, saves nothing and tells the agent not to retry when the person says no", async () => {
    const { byName, ctx, fetchMock, fs } = setup({ approve: async () => false });
    const r = await byName("image_generate").run({ prompt: "x", name: "nope" }, ctx);
    expect(r).toEqual({ output: MEDIA_DECLINED, isError: true });
    expect(fetchMock).not.toHaveBeenCalled();
    expect(await fs.stat("workspace/files")).toBeNull();
    expect(MEDIA_DECLINED).toContain("Do not retry");
  });

  it("does not ask about a call that could not run anyway", async () => {
    const locked = setup({ door: async () => { throw new Error("Unlock your vault."); } });
    await locked.byName("image_generate").run({ prompt: "x" }, locked.ctx);
    await locked.byName("image_generate").run({ prompt: "x", model: "made/up" }, locked.ctx);
    await locked.byName("image_generate").run({ prompt: "x", into: "../out" }, locked.ctx);
    expect(locked.asked).toEqual([]);
  });

  it("asks before a video render too, and a no submits no job", async () => {
    const yes = setup({ fetch: async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.endsWith("/videos")) return json({ id: "job-1", status: "completed" }, 202);
      return new Response(MP4);
    } });
    await yes.byName("video_generate").run({ prompt: "Waves", model: "alibaba/happyhorse-1.0", name: "waves", into: "reel" }, yes.ctx);
    expect(yes.asked).toEqual([
      {
        tool: "video_generate",
        kind: "video",
        model: "alibaba/happyhorse-1.0",
        modelLabel: "HappyHorse 1.0",
        price: "$0.198 / s (720p)",
        prompt: "Waves",
        saveTo: "reel/waves.mp4",
      },
    ]);
    const no = setup({ approve: async () => false });
    const r = await no.byName("video_generate").run({ prompt: "Waves", model: "alibaba/happyhorse-1.0" }, no.ctx);
    expect(r.output).toBe(MEDIA_DECLINED);
    expect(no.fetchMock).not.toHaveBeenCalled();
  });
});

describe("the format asked for is the format saved — or the true one, said plainly", () => {
  it("converts WebP to the PNG a path asked for, and saves it under that name", async () => {
    const convert = vi.fn(async () => PNG);
    const { byName, ctx, fs, fetchMock } = setup({ fetch: answering(WEBP), convertImage: convert });
    const r = await byName("image_generate").run({ prompt: "rocket", path: "kinds/logo.png" }, ctx);
    expect(r.isError).toBeFalsy();
    expect(convert).toHaveBeenCalledWith(WEBP, "png");
    expect(await fs.readFile("workspace/kinds/logo.png")).toEqual(PNG);
    expect(await fs.stat("workspace/kinds/logo.webp")).toBeNull();
    expect(r.output).toContain("Saved kinds/logo.png");
    expect(r.output).toContain("returns WebP; it was converted to PNG in this browser");
    expect(JSON.parse(await fs.readText("workspace/kinds/logo.json"))).toMatchObject({ format: "png", convertedFrom: "image/webp" });
    // Nothing about the format was sent: the door documents no such field.
    expect(JSON.parse(String((fetchMock.mock.calls[0]![1] as RequestInit).body))).toEqual({ model: "google/gemini-3.1-flash-image", prompt: "rocket" });
  });

  it("saves under the TRUE extension and says so when the picture cannot be converted — never WebP bytes named .png", async () => {
    for (const convertImage of [undefined, async () => null, async () => WEBP, async () => { throw new Error("no canvas"); }]) {
      const { byName, ctx, fs } = setup({ fetch: answering(WEBP), ...(convertImage ? { convertImage } : {}) });
      const r = await byName("image_generate").run({ prompt: "rocket", path: "kinds/logo.png" }, ctx);
      expect(await fs.stat("workspace/kinds/logo.png")).toBeNull();
      expect(await fs.readFile("workspace/kinds/logo.webp")).toEqual(WEBP);
      expect(r.output).toContain("Saved kinds/logo.webp");
      expect(r.output).toContain("You asked for PNG, but google/gemini-3.1-flash-image returns WebP");
      expect(r.output).toContain("saved with its true extension (.webp)");
      expect(r.output).toContain("do not rename it to .png");
    }
  });

  it("does not convert what already is the asked format, and keeps the person's spelling", async () => {
    const convert = vi.fn(async () => PNG);
    const png = setup({ fetch: answering(PNG), convertImage: convert });
    await png.byName("image_generate").run({ prompt: "x", path: "a/b.png" }, png.ctx);
    expect(convert).not.toHaveBeenCalled();
    expect(await png.fs.readFile("workspace/a/b.png")).toEqual(PNG);
    const jpeg = setup({ fetch: answering(JPEG) });
    await jpeg.byName("image_generate").run({ prompt: "x", into: "shots", name: "hero.jpeg" }, jpeg.ctx);
    expect(await jpeg.fs.readFile("workspace/shots/hero.jpeg")).toEqual(JPEG);
  });

  it("takes the format from a name's extension or from format, and converts to JPEG or WebP too", async () => {
    const convert = vi.fn(async (_bytes: Uint8Array, to: string) => (to === "jpeg" ? JPEG : WEBP));
    const a = setup({ fetch: answering(PNG), convertImage: convert });
    await a.byName("image_generate").run({ prompt: "x", name: "photo.jpg" }, a.ctx);
    expect(await a.fs.readFile("workspace/files/photo.jpg")).toEqual(JPEG);
    await a.byName("image_generate").run({ prompt: "x", name: "tile", format: "webp" }, a.ctx);
    expect(await a.fs.readFile("workspace/files/tile.webp")).toEqual(WEBP);
    expect(a.asked.map((q) => q.saveTo)).toEqual(["files/photo.jpg", "files/tile.webp"]);
  });

  it("keeps the model's own format when nothing was asked", async () => {
    const convert = vi.fn(async () => PNG);
    const { byName, ctx, fs } = setup({ fetch: answering(WEBP), convertImage: convert });
    const r = await byName("image_generate").run({ prompt: "x", name: "free" }, ctx);
    expect(convert).not.toHaveBeenCalled();
    expect(await fs.readFile("workspace/files/free.webp")).toEqual(WEBP);
    expect(r.output).not.toContain("asked for");
  });

  it("refuses, before asking or spending, a format it cannot save, a clash, a folder and a path outside", async () => {
    const { byName, ctx, fetchMock, asked } = setup();
    expect((await byName("image_generate").run({ prompt: "x", path: "logo.svg" }, ctx)).output).toContain("cannot save \"logo.svg\"");
    expect((await byName("image_generate").run({ prompt: "x", path: "logo.png", format: "webp" }, ctx)).output).toContain("Say one of them");
    expect((await byName("image_generate").run({ prompt: "x", format: "bmp" }, ctx)).output).toContain("png, jpeg or webp");
    expect((await byName("image_generate").run({ prompt: "x", path: "../x.png" }, ctx)).output).toContain("outside your workspace");
    expect((await byName("image_generate").run({ prompt: "x", path: "." }, ctx)).output).toContain("names a folder");
    expect(fetchMock).not.toHaveBeenCalled();
    expect(asked).toEqual([]);
  });

  it("never overwrites the file a path names: the second picture gets the next free name", async () => {
    const { byName, ctx, fs } = setup();
    await fs.writeFile("workspace/kinds/logo.png", "an old logo");
    const r = await byName("image_generate").run({ prompt: "x", path: "kinds/logo.png" }, ctx);
    expect(await fs.readText("workspace/kinds/logo.png")).toBe("an old logo");
    expect(await fs.readFile("workspace/kinds/logo-2.png")).toEqual(PNG);
    expect(r.output).toContain("Saved kinds/logo-2.png");
  });

  it("reads format names the way people write them, and knows an AVIF picture is not a video", () => {
    expect(imageFormatOf(".PNG")).toBe("png");
    expect(imageFormatOf("jpg")).toBe("jpeg");
    expect(imageFormatOf("webp")).toBe("webp");
    expect(imageFormatOf("gif")).toBeNull();
    const avif = new Uint8Array([0, 0, 0, 0x1c, 0x66, 0x74, 0x79, 0x70, 0x61, 0x76, 0x69, 0x66]);
    expect(sniffMedia(avif)).toEqual({ mime: "image/avif", ext: "avif" });
    expect(sniffMedia(MP4)?.ext).toBe("mp4");
  });
});
