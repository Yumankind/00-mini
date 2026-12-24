/**
 * EVERY FAILURE IS SILENT AND MEANS "NOT REMEMBERED". A private window with storage blocked, a
 * browser that refuses to open a database, a quota that is full: none of those are a reason to stop
 * running the session in front of the person. A read answers `null` and a write does nothing, which
 * is exactly what a browser with no memory looks like from the outside.
 */

const DB_NAME = "00-infinite";
const KV_STORE = "kv";

function openDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, 1);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(KV_STORE)) db.createObjectStore(KV_STORE);
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error ?? new Error("indexedDB refused to open"));
  });
}

export async function kvGet<T>(key: string): Promise<T | null> {
  try {
    const db = await openDb();
    return await new Promise<T | null>((resolve, reject) => {
      const req = db.transaction(KV_STORE, "readonly").objectStore(KV_STORE).get(key);
      req.onsuccess = () => resolve((req.result as T) ?? null);
      req.onerror = () => reject(req.error);
    });
  } catch {
    return null;
  }
}

export async function kvSet(key: string, value: unknown): Promise<void> {
  try {
    const db = await openDb();
    await new Promise<void>((resolve, reject) => {
      const req = db.transaction(KV_STORE, "readwrite").objectStore(KV_STORE).put(value, key);
      req.onsuccess = () => resolve();
      req.onerror = () => reject(req.error);
    });
  } catch {
    /* a browser that refuses to remember still runs the session in front of it */
  }
}

export async function kvDelete(key: string): Promise<void> {
  try {
    const db = await openDb();
    await new Promise<void>((resolve, reject) => {
      const req = db.transaction(KV_STORE, "readwrite").objectStore(KV_STORE).delete(key);
      req.onsuccess = () => resolve();
      req.onerror = () => reject(req.error);
    });
  } catch {
    /* same rule as kvSet: forgetting a thing that was never remembered is not an error */
  }
}

/** The keys this origin holds. Named here so two modules cannot invent the same string differently. */
export const AGENT_ID_KEY = "agentId";
export const SETTINGS_KEY = "connections";
export const CREDENTIAL_KEY = "vaultCredentialId";
export const MOVE_RECEIPT_KEY = "moveReceipt";
/** The mirror's model catalogue, with the stamp its five-minute freshness is measured from. */
export const LITERT_CATALOG_KEY = "litertCatalog";
export const REGISTRY_REF_KEY = "agentRef";
/** What a site's registration turned that ref into: the app id, its status, its origin. */
export const REGISTRY_APP_KEY = "registryApp";
export const INBOX_OPENED_KEY = "inboxOpened";
export const INBOX_HANDLED_KEY = "inboxHandled";
export const INBOX_TASKS_KEY = "inboxTasks";
export const NOTIFICATIONS_KEY = "notifications";
export const COMPANION_KEY = "companion";
/** `"auto"` or a language code (src/i18n/languages.ts). What this browser reads the app in. */
export const LANGUAGE_KEY = "language";
/**
 * THE CRASH LATCH (2026-09-12). `{ id, phase, at }`, written before any local model load or download
 * begins and removed the moment it finishes or is stopped cleanly. It is present at boot only when
 * the previous visit ended in neither — which, for a model load, means the tab was killed. See
 * `state/local-crash.ts`; nothing else may write this key.
 */
export const LOCAL_LOAD_LATCH_KEY = "localLoadLatch";
/** `{ [modelId]: number }` — how many times loading that row killed this browser's tab. Two is the end. */
export const LOCAL_LOAD_CRASHES_KEY = "localLoadCrashes";
