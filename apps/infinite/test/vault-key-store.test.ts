// The POLICY is the runtime package's and is tested there: how long a parked key lives, that the
// window slides, and everything that throws it away. What this file holds is the STORAGE half, which
// lives in the app because the package has no DOM: that the record survives a "reload" as the same
// usable `CryptoKey`, that a browser which refuses to store is not a browser that fails, and that a
// record which came back mangled is read as nothing rather than as half a key.
//
// THE FAKE INDEXEDDB IS FORTY LINES OF THE REAL API's SHAPE: request objects with `onsuccess`,
// transactions, one object store, because the one property the real thing has that nothing else
// does is that it stores a `CryptoKey` AS A KEY, and a fake that stored JSON would prove nothing
// about the only decision this module makes.

import { describe, expect, it } from "vitest";
import { VAULT_KEY_DB, VAULT_KEY_ID, VAULT_KEY_STORE, vaultKeyStore } from "../src/lib/vault-key-store.js";

/** A request the caller attaches handlers to before the microtask that answers it. */
function answer<T>(value: T | (() => T)): IDBRequest<T> {
  const req = { onsuccess: null, onerror: null, result: undefined, error: null } as unknown as IDBRequest<T>;
  queueMicrotask(() => {
    try {
      (req as { result: T }).result = typeof value === "function" ? (value as () => T)() : value;
      req.onsuccess?.(new Event("success"));
    } catch (err) {
      (req as { error: DOMException | null }).error = err as DOMException;
      req.onerror?.(new Event("error"));
    }
  });
  return req;
}

/** One database, one object store, one row: the whole of what this module uses. */
function fakeFactory(opts: { refuse?: boolean } = {}) {
  const rows = new Map<string, unknown>();
  const names = new Set<string>();
  const factory = {
    opened: 0,
    rows,
    open(name: string) {
      factory.opened++;
      const db = {
        objectStoreNames: { contains: (n: string) => names.has(n) },
        createObjectStore: (n: string) => void names.add(n),
        transaction: (store: string) => ({
          objectStore: (s: string) => ({
            get: (key: string) => answer(() => (s === store ? rows.get(key) : undefined)),
            put: (value: unknown, key: string) => answer(() => void rows.set(key, value)),
            delete: (key: string) => answer(() => void rows.delete(key)),
          }),
        }),
      };
      const req = {
        onsuccess: null,
        onerror: null,
        onupgradeneeded: null,
        result: db,
        error: null,
      } as unknown as IDBOpenDBRequest & { result: typeof db };
      queueMicrotask(() => {
        if (opts.refuse || name !== VAULT_KEY_DB) {
          (req as unknown as { error: Error }).error = new Error("storage is blocked in this browser");
          req.onerror?.(new Event("error"));
          return;
        }
        req.onupgradeneeded?.(new Event("upgradeneeded") as IDBVersionChangeEvent);
        req.onsuccess?.(new Event("success"));
      });
      return req;
    },
  };
  return factory as typeof factory & IDBFactory;
}

/** A real, non-extractable AES key, which is the thing the vault actually parks. */
async function aesKey(): Promise<CryptoKey> {
  return globalThis.crypto.subtle.importKey("raw", new Uint8Array(32).fill(3), "AES-GCM", false, [
    "encrypt",
    "decrypt",
  ]);
}

describe("the parked vault key", () => {
  it("stores the CryptoKey as itself and gives it back usable, and unreadable", async () => {
    const factory = fakeFactory();
    const store = vaultKeyStore(factory)!;
    const key = await aesKey();
    await store.save({ key, until: 5_000, tag: "ct-1" });

    // What is on disk is the key OBJECT. Nothing here is bytes, and nothing here can become bytes.
    const row = factory.rows.get(VAULT_KEY_ID) as { key: CryptoKey };
    expect(row.key).toBe(key);
    expect(row.key.extractable).toBe(false);
    await expect(globalThis.crypto.subtle.exportKey("raw", row.key)).rejects.toBeTruthy();

    const back = await store.load();
    expect(back?.key).toBe(key);
    expect(back?.until).toBe(5_000);
    expect(back?.tag).toBe("ct-1");
    // And it still works, which is the entire point of storing the object rather than a copy of it.
    const sealed = await globalThis.crypto.subtle.encrypt(
      { name: "AES-GCM", iv: new Uint8Array(12) },
      back!.key,
      new TextEncoder().encode("hello"),
    );
    expect(sealed.byteLength).toBeGreaterThan(0);
  });

  it("forgets the row on clear, and answers null afterwards", async () => {
    const factory = fakeFactory();
    const store = vaultKeyStore(factory)!;
    await store.save({ key: await aesKey(), until: 5_000, tag: "ct-1" });
    await store.clear();
    expect(factory.rows.size).toBe(0);
    expect(await store.load()).toBeNull();
  });

  it("reads a mangled record as nothing at all", async () => {
    const factory = fakeFactory();
    const store = vaultKeyStore(factory)!;
    for (const bad of [null, "a string", {}, { until: 1, tag: "t" }, { key: await aesKey(), tag: "t" }]) {
      factory.rows.set(VAULT_KEY_ID, bad);
      // Half a record opens nothing, so it is read as no record: the vault then asks for a password.
      expect(await store.load()).toBeNull();
    }
  });

  it("means 'not remembered' when the browser refuses to store at all", async () => {
    const store = vaultKeyStore(fakeFactory({ refuse: true }))!;
    // Not a throw anywhere: a private window is not a reason to fail the session in front of it.
    await store.save({ key: await aesKey(), until: 5_000, tag: "ct-1" });
    await store.clear();
    expect(await store.load()).toBeNull();
  });

  it("is absent in a host with no IndexedDB, which leaves the vault memory only", () => {
    expect(vaultKeyStore(undefined)).toBeUndefined();
    // Node has none, so the app's own default is the same answer rather than a crash at boot.
    expect(vaultKeyStore()).toBeUndefined();
  });

  it("keeps its own database and store name, so the one thing that opens secrets is deletable by name", () => {
    expect(VAULT_KEY_DB).toBe("00-vault-key");
    expect(VAULT_KEY_STORE).toBe("unlocked");
    expect(VAULT_KEY_ID).toBe("vault");
  });
});
