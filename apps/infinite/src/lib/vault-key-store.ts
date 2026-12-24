/**
 * The POLICY is the runtime package's: how long a parked key is good for, that the window slides on
 * use, and everything that throws it away (`packages/agent-runtime/src/vault.ts`). What is here is
 * the storage, for the reason the WebAuthn ceremony is here and not there: that package has no DOM,
 * and IndexedDB is a DOM API.
 *
 * ── WHY INDEXEDDB AND NOTHING ELSE ─────────────────────────────────────────────────────────────
 *
 * It is the one store in a browser that holds a `CryptoKey` AS A KEY. The value written below is the
 * key object itself, made non-extractable when it was imported, and it comes back usable and still
 * unreadable: there is no path from what is on disk here to the 32 bytes, for this app or for
 * anything else that can reach this origin's storage. `localStorage` would need a string, and the
 * only string a key can be turned into is the key.
 *
 * NOTHING ELSE GOES IN. Not the password, not the passkey's PRF output, not an exportable copy of
 * anything: those are what the vault exists to avoid writing down, and a "remember me" that wrote
 * one of them down would be the vault's promise broken in the name of convenience.
 *
 * It is its OWN database rather than a row in `lib/kv.ts`, so that the one thing in this origin's
 * storage that opens secrets is a thing with its own name, deleted by its own call.
 *
 * ── EVERY FAILURE MEANS "NOT REMEMBERED" ───────────────────────────────────────────────────────
 *
 * `lib/kv.ts`'s rule, and here it is a security property as well as a kindness: a private window, a
 * browser with storage blocked, a full quota. A read answers null and a write does nothing, and the
 * vault then asks for the password exactly as it did before any of this existed, which is the safe
 * direction to fail in.
 */
import type { StoredVaultKey, VaultKeyStore } from "@00/agent-runtime";

/** Its own database: the one thing here that opens secrets is deleted by its own name. */
export const VAULT_KEY_DB = "00-vault-key";
export const VAULT_KEY_STORE = "unlocked";
/** One vault per origin, so one record. A name rather than a counter, for a store with one row. */
export const VAULT_KEY_ID = "vault";

function openDb(factory: IDBFactory): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = factory.open(VAULT_KEY_DB, 1);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(VAULT_KEY_STORE)) db.createObjectStore(VAULT_KEY_STORE);
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error ?? new Error("indexedDB refused to open"));
  });
}

function request<T>(req: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

/** A record read back defensively: this is storage, and storage can hold anything. */
function readEntry(raw: unknown): StoredVaultKey | null {
  if (!raw || typeof raw !== "object") return null;
  const o = raw as Partial<StoredVaultKey>;
  const until = typeof o.until === "number" && Number.isFinite(o.until) ? o.until : 0;
  const tag = typeof o.tag === "string" ? o.tag : "";
  // `CryptoKey` is not a class this module can rely on being present in every host, so the test is
  // for what the vault will actually do with it: a key object with an algorithm on it.
  const key = o.key && typeof o.key === "object" && "algorithm" in o.key ? (o.key as CryptoKey) : null;
  if (!key || !until || !tag) return null;
  return { key, until, tag };
}

/**
 * The store the bootstrap hands `createVault`, or `undefined` in a host with no IndexedDB at all
 * (node, a worker without it), where the vault then behaves exactly as it always did: memory only.
 *
 * `factory` is a parameter so a test can drive this against a fake without a browser.
 */
export function vaultKeyStore(
  factory: IDBFactory | undefined = typeof indexedDB === "undefined" ? undefined : indexedDB,
): VaultKeyStore | undefined {
  if (!factory) return undefined;
  return {
    async load() {
      try {
        const db = await openDb(factory);
        const tx = db.transaction(VAULT_KEY_STORE, "readonly");
        return readEntry(await request(tx.objectStore(VAULT_KEY_STORE).get(VAULT_KEY_ID)));
      } catch {
        return null;
      }
    },
    async save(entry: StoredVaultKey) {
      try {
        const db = await openDb(factory);
        const tx = db.transaction(VAULT_KEY_STORE, "readwrite");
        await request(tx.objectStore(VAULT_KEY_STORE).put(entry, VAULT_KEY_ID));
      } catch {
        /* a browser that will not remember asks for the password again, which is no worse than before */
      }
    },
    async clear() {
      try {
        const db = await openDb(factory);
        const tx = db.transaction(VAULT_KEY_STORE, "readwrite");
        await request(tx.objectStore(VAULT_KEY_STORE).delete(VAULT_KEY_ID));
      } catch {
        /* nothing to forget, or a store that will not: the key in memory is dropped either way */
      }
    },
  };
}
