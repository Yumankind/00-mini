/**
 * THE HISTORY, KEPT ON THIS DEVICE (website chat phase 5) — so a return visit draws the conversation at
 * once instead of after a round trip, and then asks the door only for what came since.
 *
 * Phase 3 drew history from the door (`GET visitor/messages`) on the first open of a tab. Now:
 *
 *   1. read this app's cached lines from IndexedDB and draw them;
 *   2. ask the door with `since=` the cached cursor (or nothing, with no cache);
 *   3. draw only the lines that were not already there (deduped by id), and keep the union, bounded to the
 *      newest `HISTORY_CACHE_MAX` lines, with the door's new cursor.
 *
 * EVERY INDEXEDDB ACCESS IS WRAPPED. A blocked store (a private window, a third-party context that refuses
 * storage, an `open` that never answers) is a cache miss and the door is asked exactly as before; nothing
 * here can make a visitor wait longer than `HISTORY_CACHE_OPEN_MS` or see an error. It lives on the HOST
 * page's origin (the embed runs there), in its own database, one record per app, and "Clear memory" deletes
 * the whole database (`clear.ts`), because that button promises nothing about this site is left here.
 */

import { HISTORY_DB } from "../clear.js";
import { newHistory, type ThreadLine } from "./model.js";

export { HISTORY_DB };
const STORE = "lines";
/** The newest lines kept per app. A conversation longer than this redraws its tail from the cache. */
export const HISTORY_CACHE_MAX = 200;
/** How long a read may take before it counts as a miss: a store that never answers must not hold history. */
export const HISTORY_CACHE_OPEN_MS = 1500;

export interface CachedHistory {
  lines: ThreadLine[];
  cursor: string | null;
}

/** The two calls the cache needs. IndexedDB in a browser (`idbHistoryStore`), a Map in a test. */
export interface HistoryStore {
  get(key: string): Promise<unknown>;
  put(key: string, value: CachedHistory): Promise<void>;
}

function done<T>(r: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    r.onsuccess = () => resolve(r.result);
    r.onerror = () => reject(r.error);
  });
}

/**
 * IndexedDB, or null where there is none. Opening is lazy and once; a failure rejects, never throws —
 * and reading `indexedDB` itself can throw (a sandboxed frame, blocked site data), so that is a null too.
 */
export function idbHistoryStore(given?: IDBFactory): HistoryStore | null {
  let factory: IDBFactory | undefined;
  try {
    factory = given ?? globalThis.indexedDB;
  } catch {
    return null;
  }
  if (!factory) return null;
  const idb = factory;
  let db: Promise<IDBDatabase> | null = null;
  const open = (): Promise<IDBDatabase> =>
    (db ??= new Promise<IDBDatabase>((resolve, reject) => {
      const r = idb.open(HISTORY_DB, 1);
      r.onupgradeneeded = () => r.result.createObjectStore(STORE);
      r.onsuccess = () => resolve(r.result);
      r.onerror = () => reject(r.error);
      r.onblocked = () => reject(new Error("blocked"));
    }));
  return {
    get: async (key) => done((await open()).transaction(STORE, "readonly").objectStore(STORE).get(key)),
    put: async (key, value) => {
      await done((await open()).transaction(STORE, "readwrite").objectStore(STORE).put(value, key));
    },
  };
}

/** What a line is keyed by: its id, or (an older row with none) who, when and what. */
export function lineKey(l: ThreadLine): string {
  return l.id || `${l.who}|${l.at ?? ""}|${l.text}`;
}

/** The cached lines plus the fresh ones not already among them, and those new ones alone. Bounded. */
export function mergeHistory(cached: ThreadLine[], fresh: ThreadLine[]): { lines: ThreadLine[]; added: ThreadLine[] } {
  const seen = new Set(cached.map(lineKey));
  const added: ThreadLine[] = [];
  for (const l of fresh) {
    const key = lineKey(l);
    if (seen.has(key)) continue;
    seen.add(key);
    added.push(l);
  }
  return { lines: [...cached, ...added].slice(-HISTORY_CACHE_MAX), added };
}

/** This app's cache, re-typed like a door answer, or null: absent, malformed, blocked or too slow. */
export async function loadCachedHistory(store: HistoryStore | null, appId: string, timeoutMs = HISTORY_CACHE_OPEN_MS): Promise<CachedHistory | null> {
  if (!store) return null;
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    const raw = (await Promise.race([
      store.get(appId),
      new Promise<null>((resolve) => (timer = setTimeout(() => resolve(null), timeoutMs))),
    ])) as { lines?: unknown; cursor?: unknown } | null | undefined;
    if (!raw || typeof raw !== "object") return null;
    const lines = newHistory(raw.lines, new Set()).slice(-HISTORY_CACHE_MAX);
    if (!lines.length) return null;
    return { lines, cursor: typeof raw.cursor === "string" && raw.cursor ? raw.cursor : null };
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

/** Keep it. A store that refuses is a store that simply has no cache next time. */
export async function saveCachedHistory(store: HistoryStore | null, appId: string, value: CachedHistory): Promise<void> {
  if (!store) return;
  try {
    await store.put(appId, { lines: value.lines.slice(-HISTORY_CACHE_MAX), cursor: value.cursor });
  } catch {
    /* a blocked store: the door answers next time, as it did before there was a cache */
  }
}
