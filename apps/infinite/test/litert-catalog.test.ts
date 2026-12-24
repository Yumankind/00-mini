import { describe, expect, it, vi } from "vitest";
import { LITERT_CATALOG, LOCAL_MODEL_CATALOG, TRANSFORMERS_CATALOG, WEBLLM_CATALOG, WEBLLM_DEFAULT_MODEL_ID, mergeMirrorCatalog } from "@00/agent-models";
import {
  CATALOG_TTL_MS,
  agentRow,
  catalogUrl,
  defaultRow,
  fallthroughRow,
  isPhone,
  loadLiteRtCatalog,
  phoneRow,
  rowSize,
  rowsForHost,
  thisHost,
  PHONE_MAX_WIDTH_PX,
  PHONE_VRAM_CAP_MB,
} from "../src/lib/litert-catalog.js";

const BASE = "https://dl.0-0.chat/litert";

const DOC = {
  version: 1,
  base: BASE,
  notice: "Gemma is provided under and subject to the Gemma Terms of Use",
  noticeUrl: `${BASE}/NOTICE.txt`,
  assets: [
    {
      file: "gemma3-270m-it-q4_0-web.task",
      bytes: 249_233_408,
      license: "gemma",
      licenseName: "Gemma Terms of Use",
      licenseUrl: "https://ai.google.dev/gemma/terms",
      useRestrictionsUrl: "https://ai.google.dev/gemma/prohibited_use_policy",
      termsCopyUrl: `${BASE}/GEMMA_TERMS.md`,
      vision: false,
    },
    {
      file: "gemma-3n-E2B-it-int4-Web.litertlm",
      bytes: 3_038_117_888,
      license: "gemma",
      licenseName: "Gemma Terms of Use",
      licenseUrl: "https://ai.google.dev/gemma/terms",
      vision: true,
    },
  ],
};

/** A `fetch` that answers with `DOC`, counting the calls, unless told to fail. */
function fetcher(opts: { fail?: boolean; status?: number } = {}) {
  const calls: string[] = [];
  const fn = vi.fn(async (input: string | URL | Request) => {
    calls.push(String(input));
    if (opts.fail) throw new Error("offline");
    return new Response(JSON.stringify(DOC), { status: opts.status ?? 200, headers: { "Content-Type": "application/json" } });
  });
  return { calls, fetch: fn as unknown as typeof fetch };
}

function store() {
  const map = new Map<string, unknown>();
  return {
    map,
    read: async (key: string) => (map.get(key) ?? null) as never,
    write: async (key: string, value: unknown) => void map.set(key, value),
  };
}

describe("the mirror's catalogue, fetched and cached", () => {
  it("asks the host for catalog.json beside the weights", () => {
    expect(catalogUrl(BASE)).toBe(`${BASE}/catalog.json`);
    expect(catalogUrl(`${BASE}/`)).toBe(`${BASE}/catalog.json`);
  });

  it("fetches once and answers from the cache for five minutes", async () => {
    const net = fetcher();
    const kv = store();
    let clock = 1_000_000;
    const opts = { modelBaseUrl: BASE, fetch: net.fetch, now: () => clock, ...kv };

    const first = await loadLiteRtCatalog(opts);
    expect(first.source).toBe("live");
    // THE MIRROR'S ROWS FIRST, THEN WEB-LLM'S (2026-09-13). `litert/catalog.json` decides the first
    // group and is what this test's `DOC` describes; the WebLLM rows are compiled in, so they are the
    // same on every answer and are checked by their own group rather than spelled out again here.
    expect(first.rows.slice(0, 2).map((r) => r.id)).toEqual(["gemma3-270m-it-q4_0-web", "gemma-3n-E2B-it-int4-Web"]);
    expect(first.rows.slice(2).every((r) => r.runtime === "webllm")).toBe(true);
    expect(first.rows.length).toBe(2 + WEBLLM_CATALOG.length);
    expect(net.calls).toEqual([`${BASE}/catalog.json`]);

    clock += CATALOG_TTL_MS - 1;
    const second = await loadLiteRtCatalog(opts);
    expect(second.source).toBe("cached");
    expect(net.calls).toHaveLength(1);

    clock += 2;
    const third = await loadLiteRtCatalog(opts);
    expect(third.source).toBe("live");
    expect(net.calls).toHaveLength(2);
  });

  it("keeps the stale copy as the offline answer rather than losing the list", async () => {
    const kv = store();
    let clock = 0;
    await loadLiteRtCatalog({ modelBaseUrl: BASE, fetch: fetcher().fetch, now: () => clock, ...kv });
    clock += CATALOG_TTL_MS * 10;
    const offline = await loadLiteRtCatalog({ modelBaseUrl: BASE, fetch: fetcher({ fail: true }).fetch, now: () => clock, ...kv });
    expect(offline.source).toBe("cached");
    expect(offline.rows).toHaveLength(2 + WEBLLM_CATALOG.length);
  });

  it("falls back to the package's own rows when nothing has ever been fetched", async () => {
    const offline = await loadLiteRtCatalog({ modelBaseUrl: BASE, fetch: fetcher({ fail: true }).fetch, ...store() });
    expect(offline.source).toBe("offline");
    // EVERY local row, across all three runtimes (2026-09-11): the offline list must hold the same
    // rows the mirror serves, or the picker shrinks when the network drops and reads as broken. And
    // since 2026-09-13 that includes web-llm's, which is the group a phone's rows are all in.
    expect(offline.rows).toHaveLength(LOCAL_MODEL_CATALOG.length + WEBLLM_CATALOG.length);
    expect(LOCAL_MODEL_CATALOG.length).toBe(LITERT_CATALOG.length + TRANSFORMERS_CATALOG.length);
    // `onMirror` is about `litert/catalog.json`, which did not answer — so every row joined to it
    // says `false`. The WebLLM rows answer for THEIR mirror, which is a different document and a
    // different publish, and the ones whose bytes really are on it say so whatever the network did.
    expect(offline.rows.filter((r) => r.runtime !== "webllm").every((r) => r.onMirror === false)).toBe(true);
    expect(offline.rows.some((r) => r.runtime === "webllm" && r.onMirror)).toBe(true);
    // The ONNX rows are there, and they say which runtime they need, the thing that marks them out.
    // The agent rows lead them since 2026-09-17, and the vision row is still in the list behind them.
    const onnx = offline.rows.filter((r) => r.runtime === "transformers");
    expect(onnx[0]?.id).toBe("granite-4.0-1b-onnx-q4");
    expect(onnx.find((r) => r.id === "gemma-4-E2B-it-onnx-q4f16")?.vision).toBe(true);
  });

  it("treats a non-200 and a document that is not a catalogue the same way: as no answer", async () => {
    await expect(loadLiteRtCatalog({ modelBaseUrl: BASE, fetch: fetcher({ status: 404 }).fetch, ...store() })).resolves.toMatchObject({
      source: "offline",
    });
    const rubbish = { fetch: (async () => new Response("<html>nope</html>")) as unknown as typeof fetch };
    await expect(loadLiteRtCatalog({ modelBaseUrl: BASE, ...rubbish, ...store() })).resolves.toMatchObject({ source: "offline" });
  });

  it("ignores a cache written for a different host", async () => {
    const kv = store();
    const net = fetcher();
    await loadLiteRtCatalog({ modelBaseUrl: "https://elsewhere.example/litert", fetch: net.fetch, ...kv });
    await loadLiteRtCatalog({ modelBaseUrl: BASE, fetch: net.fetch, ...kv });
    expect(net.calls).toEqual(["https://elsewhere.example/litert/catalog.json", `${BASE}/catalog.json`]);
  });

  it("`force` goes past a fresh cache — the refresh button", async () => {
    const net = fetcher();
    const kv = store();
    const opts = { modelBaseUrl: BASE, fetch: net.fetch, now: () => 5, ...kv };
    await loadLiteRtCatalog(opts);
    await loadLiteRtCatalog({ ...opts, force: true });
    expect(net.calls).toHaveLength(2);
  });

  it("takes the base the document names, so a mirror that moved is followed", async () => {
    const moved = { ...DOC, base: "https://cdn.example/litert" };
    const fetchMoved = (async () => new Response(JSON.stringify(moved))) as unknown as typeof fetch;
    const result = await loadLiteRtCatalog({ modelBaseUrl: BASE, fetch: fetchMoved, ...store() });
    expect(result.base).toBe("https://cdn.example/litert");
    expect(result.notice).toContain("Gemma Terms of Use");
  });
});

describe("which harness this tab is, and which rows it may be shown", () => {
  /**
   * THE RULE: a coarse pointer AND a narrow window. Either alone is a device this gate would get
   * wrong — a touchscreen laptop is a desktop, and a desktop browser dragged thin can still hold a
   * three-gigabyte model and would be puzzled to be offered less.
   */
  const coarse = { matchMedia: () => ({ matches: true }) };
  const fine = { matchMedia: () => ({ matches: false }) };

  it("is a phone only when the pointer is coarse and the window is narrow", () => {
    expect(thisHost({ innerWidth: 390, ...coarse })).toBe("browser-phone");
    expect(thisHost({ innerWidth: 390, ...fine })).toBe("browser-desktop");
    expect(thisHost({ innerWidth: 1400, ...coarse })).toBe("browser-desktop");
    expect(thisHost({ innerWidth: PHONE_MAX_WIDTH_PX, ...coarse })).toBe("browser-desktop");
    expect(thisHost({ innerWidth: PHONE_MAX_WIDTH_PX - 1, ...coarse })).toBe("browser-phone");
  });

  it("asks Chromium's own answer where there is no matchMedia at all, and otherwise says desktop", () => {
    expect(thisHost({ innerWidth: 390, navigator: { userAgentData: { mobile: true } } })).toBe("browser-phone");
    expect(thisHost({ innerWidth: 390, navigator: { userAgentData: { mobile: false } } })).toBe("browser-desktop");
    // No window to measure (a worker, a test): a desktop, which is the reading that offers MORE.
    expect(thisHost({})).toBe("browser-desktop");
    expect(isPhone({ innerWidth: 390, ...coarse })).toBe(true);
    expect(isPhone({})).toBe(false);
  });

  it("filters the rows by `hidden` and `hosts` and by nothing else — the one gate, before any size rule", () => {
    const rows = mergeMirrorCatalog(null, LOCAL_MODEL_CATALOG);
    const phone = rowsForHost(rows, "browser-phone");
    // ONE row on a phone today: the 0.67 GB Qwen3.5 that can see a picture. The two Gemma 3 rows that
    // used to stand beside it are hidden (2026-09-12), and `hidden` is read before `hosts`.
    expect(phone.map((r) => r.id)).toEqual(["qwen3.5-0.8B-onnx-q4f16"]);
    const hidden = rows.filter((r) => r.hidden).map((r) => r.id);
    expect(hidden).toEqual(["gemma3-270m-it-q4_0-web", "gemma3-1b-it-int4-web"]);
    // The rows are still IN the merged list — that is what makes a saved choice resolve — they are
    // simply offered nowhere, on either harness.
    expect(rowsForHost(rows, "browser-desktop")).toHaveLength(rows.length - hidden.length);
    for (const id of hidden) expect(rows.some((r) => r.id === id)).toBe(true);
    // A row that names no harness is desktop-only. Said in a test because it is the rule a mirror row
    // this app has never heard of falls under, and the reason it cannot land on a phone.
    const unclassified = [{ ...rows[0]!, id: "unknown", hosts: undefined, hidden: undefined }];
    expect(rowsForHost(unclassified, "browser-phone")).toEqual([]);
    expect(rowsForHost(unclassified, "browser-desktop")).toHaveLength(1);
    // And the two are independent: hiding an unclassified row takes the desktop away as well.
    expect(rowsForHost([{ ...unclassified[0]!, hidden: true }], "browser-desktop")).toEqual([]);
  });

  it("starts a phone on the SMALLEST row offered to a phone, never a guessed or hidden one", () => {
    const rows = mergeMirrorCatalog(null, LOCAL_MODEL_CATALOG);
    const row = phoneRow(rows);
    // Qwen3.5 0.8B on Transformers.js since 2026-09-12: the 270m was smaller and is hidden, and a
    // hidden row cannot be the answer to "what does a phone that has never chosen download".
    expect(row?.id).toBe("qwen3.5-0.8B-onnx-q4f16");
    expect(row!.runtime).toBe("transformers");
    expect(row!.vision).toBe(true);
    expect(row!.vramMb).toBeLessThanOrEqual(PHONE_VRAM_CAP_MB);
    // The hidden row IS smaller and IS listed on a phone; it loses on `hidden` and nothing else.
    const gemma = rows.find((r) => r.id === "gemma3-270m-it-q4_0-web")!;
    expect(gemma.vramMb).toBeLessThan(row!.vramMb);
    expect(gemma.hosts).toContain("browser-phone");

    // A row whose numbers were derived from a file size is not the one to keep a promise with.
    const guessed = [{ ...rows[0]!, id: "guess", vramMb: 100, estimated: true, hosts: ["browser-phone" as const] }];
    expect(phoneRow(guessed)).toBeNull();
    expect(phoneRow([])).toBeNull();
  });

  it("says nothing fits rather than offering a phone a 2 GB download", () => {
    const desktopOnly = mergeMirrorCatalog(null, LOCAL_MODEL_CATALOG).filter((r) => r.vramMb > PHONE_VRAM_CAP_MB);
    expect(phoneRow(desktopOnly)).toBeNull();
    // And the gate holds even when a row's numbers would have passed the old inequality: `hosts` is
    // what is read, so a small row nobody offered to a phone is still not offered to one.
    const smallButDesktop = [{ ...mergeMirrorCatalog(null, LOCAL_MODEL_CATALOG)[0]!, vramMb: 200, hosts: ["browser-desktop" as const] }];
    expect(phoneRow(smallButDesktop)).toBeNull();
  });

  /**
   * THE FIRST DOWNLOAD, CHOSEN BY WHAT A ROW CAN DO (2026-09-17).
   *
   */
  describe("the row a first visit downloads (2026-09-17)", () => {
    const rows = () => mergeMirrorCatalog(null, LOCAL_MODEL_CATALOG);

    it("hands a computer the row the catalogue marks for agent work", () => {
      const chosen = agentRow(rows(), "browser-desktop", "desktop", undefined, false);
      expect(chosen?.id).toBe("granite-4.0-1b-onnx-q4");
      expect(chosen?.agentDefault).toBe(true);
      expect(chosen?.hidden).toBeUndefined();
      // And it is NOT the smallest row, which is the whole difference from `defaultRow`: the 713 MB
      // 350M is smaller, and is what a device the 1B cannot go on falls back to.
      expect(defaultRow(rows(), undefined, "desktop", undefined, false)?.id).toBe("granite-4.0-350m-onnx-fp16");
    });

    it("falls back to the smallest row that can still call a tool when the marked one cannot run", () => {
      const withoutBig = rows().filter((r) => r.id !== "granite-4.0-1b-onnx-q4");
      expect(agentRow(withoutBig, "browser-desktop", "desktop", undefined, false)?.id).toBe("granite-4.0-350m-onnx-fp16");
      // The same answer where the 1B is simply unmarked: `agentDefault` is a preference, and what is
      // left is the smallest row that can still act.
      const unmarked = rows().map((r) => {
        if (r.id !== "granite-4.0-1b-onnx-q4") return r;
        const { agentDefault: _marked, ...rest } = r;
        return rest;
      });
      expect(agentRow(unmarked, "browser-desktop", "desktop", undefined, false)?.id).toBe("granite-4.0-350m-onnx-fp16");
    });

    it("answers null where nothing offered can call a tool, rather than naming a brain that cannot", () => {
      // A phone: every row offered there is web-llm's or LiteRT's, and all of them take the fallback.
      expect(agentRow(rows(), "browser-phone", "phone", 4, false)).toBeNull();
      // Safari, on a computer: ONNX Runtime Web is refused outright (`runsHere`), and the two rows
      // that call tools natively are ONNX rows.
      expect(agentRow(rows(), "browser-desktop", "desktop", undefined, true)).toBeNull();
      // A device whose budget cannot hold either of them: a 1 GB Android is lent 384 MB, and the
      // smaller Granite peaks at about 709. (An iPhone's 780 MB WOULD hold it, which is why the
      // WebKit gate above is the one that refuses it there, and not the memory one.)
      expect(agentRow(rows(), "browser-desktop", "phone", 1, false)).toBeNull();
      expect(agentRow([], "browser-desktop", "desktop", undefined, false)).toBeNull();
    });

    it("never hands somebody a row whose numbers the package only derived", () => {
      const invented = rows().map((r) => (r.id === "granite-4.0-1b-onnx-q4" ? { ...r, estimated: true } : r));
      expect(agentRow(invented, "browser-desktop", "desktop", undefined, false)?.id).toBe("granite-4.0-350m-onnx-fp16");
      const allInvented = rows().map((r) => ({ ...r, estimated: true }));
      expect(agentRow(allInvented, "browser-desktop", "desktop", undefined, false)).toBeNull();
    });
  });

  it("opens a desktop on the person's choice, and otherwise on the smallest row still offered", () => {
    const rows = mergeMirrorCatalog(null, LOCAL_MODEL_CATALOG);
    expect(defaultRow(rows, "gemma-4-E4B-it-web")?.id).toBe("gemma-4-E4B-it-web");
    // A remembered choice the mirror no longer serves falls back rather than breaking the screen —
    // and the fallback skips the hidden rows, which are the two smallest in the list.
    // The smallest offered row is Granite 4.0 350M since 2026-09-17 (700 MB of estimated VRAM against
    // the ONNX Qwen's 1,500). `defaultRow` is the SECOND question the boot asks now, after
    // `agentRow`, so what this pins is the fallback, and the fallback is still "the smallest that fits".
    expect(defaultRow(rows, "gone")?.id).toBe("granite-4.0-350m-onnx-fp16");
    expect(defaultRow(rows)?.id).toBe("granite-4.0-350m-onnx-fp16");
    expect(defaultRow(rows)?.hidden).toBeUndefined();
    expect(defaultRow([])).toBeNull();
    // Every row hidden ⇒ nothing to open on, rather than a withdrawn row handed to somebody new.
    expect(defaultRow(rows.map((r) => ({ ...r, hidden: true as const })))).toBeNull();
  });

  /**
   * THE ASYMMETRY THAT IS THE POINT OF `hidden` (2026-09-12). A name is looked UP; a default is
   * CHOSEN. Somebody who picked the 270m has a quarter of a gigabyte of it on the device, and
   * resolving their id to `null` would boot them with no brain to punish them for somebody else's
   * decision — so the lookup answers, and only the choosing skips it.
   */
  it("still resolves a saved id that has since been hidden", () => {
    const rows = mergeMirrorCatalog(null, LOCAL_MODEL_CATALOG);
    for (const id of ["gemma3-270m-it-q4_0-web", "gemma3-1b-it-int4-web"]) {
      const row = defaultRow(rows, id);
      expect(row?.id, `${id} no longer resolves for the person who chose it`).toBe(id);
      expect(row?.hidden).toBe(true);
      expect(row?.assetFile).toBeTruthy();
    }
  });
});

describe("what a row says it costs", () => {
  it("prefers the mirror's exact bytes, and marks the package's estimate as one", () => {
    const [row] = mergeMirrorCatalog({ version: 1, base: BASE, assets: [DOC.assets[0]] });
    expect(rowSize(row)).toEqual({ text: "249 MB", exact: true });
    expect(rowSize({ ...row, bytes: 2_003_697_664 })).toEqual({ text: "2.0 GB", exact: true });
    expect(rowSize({ ...row, bytes: undefined, vramMb: 600 })).toEqual({ text: "~600 MB", exact: false });
    expect(rowSize({ ...row, bytes: undefined, vramMb: 3600 })).toEqual({ text: "~3.6 GB", exact: false });
  });
});

/**
 * THE ROW A DEPLOY WITH NO WEIGHTS OF ITS OWN STILL HAS (2026-09-13).
 *
 */
describe("the fallthrough brain, as a row", () => {
  it("is the id the package names as its own default, in the row shape a picker draws", () => {
    const row = fallthroughRow();
    expect(row).toBeTruthy();
    expect(row!.id).toBe(WEBLLM_DEFAULT_MODEL_ID);
    expect(row!.runtime).toBe("webllm");
    // The four facts a card needs before somebody starts a 705 MB download.
    expect(row!.label).toBe("Llama 3.2 1B");
    expect(row!.bytes).toBe(704_519_428);
    expect(row!.license.name).toBe("Llama 3.2 Community License");
    // The Llama 3.2 Community License asks for this line to be DISPLAYED rather than linked.
    expect(row!.license.attribution).toBe("Built with Llama");
  });
});
