/**
 * THE WEBSITE CHAT'S HISTORY, CACHED ON THIS DEVICE (website chat phase 5, `visitor/history-cache.ts`).
 *
 * What this protects: a return visit's lines are merged with the door's by id and never drawn twice; the
 * cache is bounded; and EVERY way IndexedDB can fail (none at all, `indexedDB` throwing on read, `open`
 * throwing, a store that never answers, a malformed record, a refused write) is a quiet miss that sends
 * the embed to the door exactly as before. The IndexedDB adapter itself is run against a small fake that
 * answers the way a browser's does (requests with `onsuccess`, an upgrade on first open).
 */
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  HISTORY_CACHE_MAX,
  HISTORY_DB,
  idbHistoryStore,
  lineKey,
  loadCachedHistory,
  mergeHistory,
  saveCachedHistory,
  type CachedHistory,
  type HistoryStore,
} from "../../embed/src/visitor/history-cache.js";
import type { ThreadLine } from "../../embed/src/visitor/model.js";

const line = (id: string, text = id, who: ThreadLine["who"] = "visitor"): ThreadLine => ({ id, who, text, at: `2026-09-25T10:${id.padStart(2, "0")}:00Z` });

function mapStore(): HistoryStore & { map: Map<string, unknown> } {
  const map = new Map<string, unknown>();
  return { map, get: async (k) => map.get(k), put: async (k, v) => void map.set(k, structuredClone(v)) };
}

/** Just enough of IndexedDB: open (with the upgrade), one store, get and put, answered asynchronously. */
function fakeIdb(): { factory: IDBFactory; opened: string[] } {
  const stores = new Map<string, Map<string, unknown>>();
  const opened: string[] = [];
  const request = <T>(value: () => T) => {
    const r = {} as IDBRequest<T> & { result: T };
    queueMicrotask(() => {
      (r as { result: T }).result = value();
      r.onsuccess?.(new Event("success"));
    });
    return r;
  };
  const db = {
    createObjectStore: (name: string) => void stores.set(name, new Map()),
    transaction: (name: string) => ({
      objectStore: () => ({
        get: (k: string) => request(() => stores.get(name)!.get(k)),
        put: (v: unknown, k: string) => request(() => void stores.get(name)!.set(k, structuredClone(v))),
      }),
    }),
  };
  const factory = {
    open: (name: string) => {
      opened.push(name);
      const r = {} as IDBOpenDBRequest & { result: unknown };
      queueMicrotask(() => {
        (r as { result: unknown }).result = db;
        if (!stores.size) r.onupgradeneeded?.(new Event("upgradeneeded") as IDBVersionChangeEvent);
        r.onsuccess?.(new Event("success"));
      });
      return r;
    },
  } as unknown as IDBFactory;
  return { factory, opened };
}

afterEach(() => vi.unstubAllGlobals());

describe("merging the cache with the door", () => {
  it("adds only the lines the cache does not have, by id, in the door's order", () => {
    const { lines, added } = mergeHistory([line("1"), line("2")], [line("2"), line("3"), line("3"), line("4")]);
    expect(added.map((l) => l.id)).toEqual(["3", "4"]);
    expect(lines.map((l) => l.id)).toEqual(["1", "2", "3", "4"]);
  });

  it("keys a line with no id by who, when and what", () => {
    const a = { id: "", who: "visitor" as const, text: "hi", at: "t1" };
    expect(lineKey(a)).toBe("visitor|t1|hi");
    expect(mergeHistory([a], [{ ...a }]).added).toEqual([]);
  });

  it("keeps only the newest lines", () => {
    const many = Array.from({ length: HISTORY_CACHE_MAX + 25 }, (_, i) => line(String(i)));
    const { lines } = mergeHistory([], many);
    expect(lines).toHaveLength(HISTORY_CACHE_MAX);
    expect(lines[0]!.id).toBe("25");
  });
});

describe("reading and writing the cache", () => {
  it("round-trips one record per app, re-typed like a door answer, bounded", async () => {
    const store = mapStore();
    const value: CachedHistory = { lines: [line("1"), { id: "2", who: "team", text: "Rita here", at: "t" }], cursor: "2026-09-25T10:02:00Z" };
    await saveCachedHistory(store, "iaa_a", value);
    expect(await loadCachedHistory(store, "iaa_a")).toEqual(value);
    expect(await loadCachedHistory(store, "iaa_b")).toBeNull();
    await saveCachedHistory(store, "iaa_a", { lines: Array.from({ length: HISTORY_CACHE_MAX + 5 }, (_, i) => line(String(i))), cursor: null });
    expect(((store.map.get("iaa_a") as CachedHistory).lines)).toHaveLength(HISTORY_CACHE_MAX);
  });

  it("drops a malformed record's junk and treats an empty one as no cache", async () => {
    const store = mapStore();
    store.map.set("iaa_a", { lines: [{ id: "1", who: "system", text: "x" }, "junk", { id: "2", who: "agent", text: "ok" }], cursor: 42 });
    expect(await loadCachedHistory(store, "iaa_a")).toEqual({ lines: [{ id: "2", who: "agent", text: "ok" }], cursor: null });
    store.map.set("iaa_a", { lines: [] });
    expect(await loadCachedHistory(store, "iaa_a")).toBeNull();
    store.map.set("iaa_a", "not a record");
    expect(await loadCachedHistory(store, "iaa_a")).toBeNull();
  });

  it("is a quiet miss for no store, a store that throws, and a store that never answers", async () => {
    expect(await loadCachedHistory(null, "iaa_a")).toBeNull();
    const throwing: HistoryStore = {
      get: async () => {
        throw new Error("QuotaExceededError");
      },
      put: async () => {
        throw new Error("QuotaExceededError");
      },
    };
    expect(await loadCachedHistory(throwing, "iaa_a")).toBeNull();
    await expect(saveCachedHistory(throwing, "iaa_a", { lines: [line("1")], cursor: null })).resolves.toBeUndefined();
    await expect(saveCachedHistory(null, "iaa_a", { lines: [], cursor: null })).resolves.toBeUndefined();
    const hanging: HistoryStore = { get: () => new Promise(() => {}), put: () => new Promise(() => {}) };
    expect(await loadCachedHistory(hanging, "iaa_a", 5)).toBeNull();
  });
});

describe("the IndexedDB adapter", () => {
  it("opens its own database once, makes its store, and round-trips", async () => {
    const { factory, opened } = fakeIdb();
    const store = idbHistoryStore(factory)!;
    await saveCachedHistory(store, "iaa_a", { lines: [line("1")], cursor: "c" });
    expect(await loadCachedHistory(store, "iaa_a")).toEqual({ lines: [line("1")], cursor: "c" });
    expect(opened).toEqual([HISTORY_DB]);
  });

  it("is no store where there is no IndexedDB, or where reading it throws", () => {
    expect(idbHistoryStore()).toBeNull();
    vi.stubGlobal("indexedDB", undefined);
    Object.defineProperty(globalThis, "indexedDB", {
      configurable: true,
      get() {
        throw new Error("SecurityError");
      },
    });
    try {
      expect(idbHistoryStore()).toBeNull();
    } finally {
      delete (globalThis as { indexedDB?: unknown }).indexedDB;
    }
  });

  it("turns an open that throws or is blocked into a miss", async () => {
    const throwing = { open: () => { throw new Error("SecurityError"); } } as unknown as IDBFactory;
    expect(await loadCachedHistory(idbHistoryStore(throwing), "iaa_a")).toBeNull();
    const blocked = {
      open: () => {
        const r = {} as IDBOpenDBRequest;
        queueMicrotask(() => r.onblocked?.(new Event("blocked") as IDBVersionChangeEvent));
        return r;
      },
    } as unknown as IDBFactory;
    expect(await loadCachedHistory(idbHistoryStore(blocked), "iaa_a")).toBeNull();
  });
});
