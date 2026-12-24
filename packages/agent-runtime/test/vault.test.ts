import { describe, expect, it } from "vitest";
import {
  ARGON2ID_ITERATIONS,
  ARGON2ID_MEMORY_KIB,
  STAY_UNLOCKED_CHOICES_MS,
  STAY_UNLOCKED_DEFAULT_MS,
  STAY_UNLOCKED_MAX_MS,
  VAULT_IDLE_LOCK_MS,
  VAULT_PATH,
  VaultError,
  createVault,
  type StoredVaultKey,
  type Vault,
} from "../src/index.js";
import { MemoryFs } from "./memory-fs.js";

/** A clock the test moves by hand — the alternative is a test that waits thirty minutes. */
function fakeClock(start = 0) {
  let t = start;
  return { now: () => t, advance: (ms: number) => (t += ms) };
}

async function passwordVault(pw = "correct horse battery staple"): Promise<{ fs: MemoryFs; vault: Vault }> {
  const fs = new MemoryFs();
  const vault = createVault(fs);
  await vault.createWithPassword(pw);
  return { fs, vault };
}

describe("vault", () => {
  it("seals values under a password and gives them back once unlocked", async () => {
    const { fs, vault } = await passwordVault();
    await vault.set("OPENAI_API_KEY", "sk-real-value");
    vault.lock();
    expect(vault.unlocked).toBe(false);

    await vault.unlockWithPassword("correct horse battery staple");
    expect(await vault.get("OPENAI_API_KEY")).toBe("sk-real-value");

    // The file itself must not contain the value anywhere, in any encoding of it.
    const raw = fs.readSync(VAULT_PATH)!;
    expect(raw).not.toContain("sk-real-value");
    expect(raw).toContain("OPENAI_API_KEY"); // names ARE visible, by design
  });

  it("writes the stated Argon2id parameters into the file so a later raise cannot lock anyone out", async () => {
    const { fs } = await passwordVault();
    const file = JSON.parse(fs.readSync(VAULT_PATH)!);
    expect(file.kdf).toMatchObject({
      kind: "argon2id",
      memoryKiB: ARGON2ID_MEMORY_KIB,
      iterations: ARGON2ID_ITERATIONS,
      parallelism: 1,
    });
    expect(typeof file.kdf.salt).toBe("string");
    expect(file.kdf.salt.length).toBeGreaterThan(10);
  });

  it("refuses the wrong password by name and stays locked", async () => {
    const { vault } = await passwordVault("right");
    await vault.set("A", "1");
    vault.lock();
    await expect(vault.unlockWithPassword("wrong")).rejects.toMatchObject({ code: "vault_bad_password" });
    expect(vault.unlocked).toBe(false);
    await expect(vault.get("A")).rejects.toMatchObject({ code: "vault_locked" });
  });

  it("list() gives names and never values, locked or unlocked", async () => {
    const { vault } = await passwordVault();
    await vault.set("STRIPE_KEY", "sk_live_secret");
    await vault.set("GITHUB_TOKEN", "ghp_secret");
    expect(await vault.list()).toEqual(["GITHUB_TOKEN", "STRIPE_KEY"]);
    vault.lock();
    expect(await vault.list()).toEqual(["GITHUB_TOKEN", "STRIPE_KEY"]);
    const names = await vault.list();
    expect(names.join(" ")).not.toContain("secret");
  });

  it("locks itself after the idle window, on access as well as on the timer", async () => {
    const clock = fakeClock();
    const fs = new MemoryFs();
    const vault = createVault(fs, { now: clock.now });
    await vault.createWithPassword("pw");
    await vault.set("A", "1");
    expect(await vault.get("A")).toBe("1");

    clock.advance(VAULT_IDLE_LOCK_MS - 1);
    expect(await vault.get("A")).toBe("1"); // still inside the window, and this touches it

    clock.advance(VAULT_IDLE_LOCK_MS);
    expect(vault.unlocked).toBe(false);
    await expect(vault.get("A")).rejects.toMatchObject({ code: "vault_locked" });
  });

  it("uses an injected scheduler when one is given, and clears its timer on lock", async () => {
    const clock = fakeClock();
    let scheduled: (() => void) | null = null;
    let cleared = 0;
    const vault = createVault(new MemoryFs(), {
      now: clock.now,
      scheduler: {
        setTimeout: (fn) => {
          scheduled = fn;
          return 1;
        },
        clearTimeout: () => {
          cleared++;
        },
      },
    });
    await vault.createWithPassword("pw");
    expect(scheduled).not.toBeNull();
    clock.advance(VAULT_IDLE_LOCK_MS);
    scheduled!();
    expect(vault.unlocked).toBe(false);
    expect(cleared).toBeGreaterThan(0);
  });

  it("unlocks from a passkey PRF secret, and refuses one that is not the right 32 bytes", async () => {
    const fs = new MemoryFs();
    const prf = new Uint8Array(32).fill(7);
    const vault = createVault(fs);
    await vault.createWithPrf(prf);
    await vault.set("SSH_KEY", "-----BEGIN-----");
    vault.lock();

    await vault.unlockWithPrf(prf);
    expect(await vault.get("SSH_KEY")).toBe("-----BEGIN-----");

    vault.lock();
    await expect(vault.unlockWithPrf(new Uint8Array(32).fill(8))).rejects.toMatchObject({ code: "vault_bad_key" });
  });

  it("refuses to export a device-bound (PRF) vault, by name", async () => {
    const vault = createVault(new MemoryFs());
    await vault.createWithPrf(new Uint8Array(32).fill(3));
    await expect(vault.exportWrapped()).rejects.toMatchObject({ code: "vault_device_bound" });
    await expect(vault.exportWrapped()).rejects.toBeInstanceOf(VaultError);
  });

  it("exports a password-wrapped vault as the sealed bytes, with no plaintext in them", async () => {
    const { vault } = await passwordVault();
    await vault.set("TOKEN", "plaintext-should-not-appear");
    const bytes = await vault.exportWrapped();
    const text = new TextDecoder().decode(bytes);
    expect(text).not.toContain("plaintext-should-not-appear");
    expect(JSON.parse(text).kdf.kind).toBe("argon2id");
  });

  it("cross-refuses the wrong unlock kind, and says which kind it is", async () => {
    const vault = createVault(new MemoryFs());
    await vault.createWithPrf(new Uint8Array(32).fill(1));
    expect(await vault.kind()).toBe("prf");
    await expect(vault.unlockWithPassword("pw")).rejects.toMatchObject({ code: "vault_device_bound" });

    const other = createVault(new MemoryFs());
    await other.createWithPassword("pw");
    expect(await other.kind()).toBe("password");
    await expect(other.unlockWithPrf(new Uint8Array(32))).rejects.toMatchObject({ code: "vault_bad_key" });
  });

  it("answers honestly before there is a vault, and refuses a second one", async () => {
    const fs = new MemoryFs();
    const vault = createVault(fs);
    expect(await vault.exists()).toBe(false);
    expect(await vault.kind()).toBeNull();
    expect(await vault.list()).toEqual([]);
    await expect(vault.unlockWithPassword("pw")).rejects.toMatchObject({ code: "vault_missing" });

    await vault.createWithPassword("pw");
    expect(await vault.exists()).toBe(true);
    await expect(vault.createWithPassword("pw2")).rejects.toMatchObject({ code: "vault_exists" });
  });

  it("removes a secret and refuses an unknown name", async () => {
    const { vault } = await passwordVault();
    await vault.set("A", "1");
    await expect(vault.get("nope")).rejects.toMatchObject({ code: "vault_unknown_name" });
    await vault.remove("A");
    expect(await vault.list()).toEqual([]);
  });
});

// ── STAYING UNLOCKED ACROSS A RELOAD ──────────────────────────────────────────
//
// *"the vault is locked immediately after a refresh, on for some minutes? maybe 5?"*. The key lived
// only in this module's memory, and memory dies with the document, so a refresh, or a tab coming
// home from a sign-in at another site, asked for the password again however recently it was given.
//
// What is parked is the `CryptoKey` OBJECT and nothing else: these tests hold that line as hard as
// they hold the window, because a key that could be read back as bytes would turn "stay unlocked for
// five minutes" into "the password is on disk".

/** The host's half, as a browser's IndexedDB would behave: it stores the object, as the object. */
function memoryKeyStore() {
  let held: StoredVaultKey | null = null;
  return {
    saves: 0,
    clears: 0,
    get held() {
      return held;
    },
    set held(next: StoredVaultKey | null) {
      held = next;
    },
    async load() {
      return held;
    },
    async save(entry: StoredVaultKey) {
      store.saves++;
      held = entry;
    },
    async clear() {
      store.clears++;
      held = null;
    },
  };
}
let store = memoryKeyStore();

describe("a vault that stays unlocked across a reload", () => {
  it("parks a non-extractable key with an expiry and opens from it in a new vault object", async () => {
    store = memoryKeyStore();
    const clock = fakeClock(1_000_000);
    const fs = new MemoryFs();
    const first = createVault(fs, { now: clock.now, keyStore: store });
    // A password no random base64 tag can contain by chance: with "pw" the not-in-the-record check
    // below failed whenever the record's random tag happened to include those two letters.
    const password = "correct horse battery staple, never parked";
    await first.createWithPassword(password);
    await first.set("A", "1");

    // WHAT IS PARKED. The key itself, unable to leave: `extractable` is false, and both ways out of
    // WebCrypto refuse it. The password is nowhere near this record.
    const parked = store.held!;
    expect(parked.key).toBeInstanceOf(CryptoKey);
    expect(parked.key.extractable).toBe(false);
    await expect(globalThis.crypto.subtle.exportKey("raw", parked.key)).rejects.toBeTruthy();
    expect(JSON.stringify(parked)).not.toContain(password);
    expect(parked.until).toBe(clock.now() + STAY_UNLOCKED_DEFAULT_MS);

    // THE RELOAD: a brand new vault object over the same files, asked nothing.
    const second = createVault(fs, { now: clock.now, keyStore: store });
    expect(second.unlocked).toBe(false);
    expect(await second.resume()).toBe(true);
    expect(second.unlocked).toBe(true);
    expect(await second.get("A")).toBe("1");
  });

  it("refuses a window that has run out, and forgets the key rather than leaving it lying there", async () => {
    store = memoryKeyStore();
    const clock = fakeClock(1_000_000);
    const fs = new MemoryFs();
    const first = createVault(fs, { now: clock.now, keyStore: store });
    await first.createWithPassword("pw");

    clock.advance(STAY_UNLOCKED_DEFAULT_MS + 1);
    const second = createVault(fs, { now: clock.now, keyStore: store });
    expect(await second.resume()).toBe(false);
    expect(second.unlocked).toBe(false);
    expect(store.held).toBeNull();
    await expect(second.get("A")).rejects.toMatchObject({ code: "vault_locked" });
  });

  it("slides the window on use, exactly as the idle lock slides", async () => {
    store = memoryKeyStore();
    const clock = fakeClock(1_000_000);
    const fs = new MemoryFs();
    const vault = createVault(fs, { now: clock.now, keyStore: store });
    await vault.createWithPassword("pw");
    await vault.set("A", "1");
    const first = store.held!.until;

    clock.advance(STAY_UNLOCKED_DEFAULT_MS - 1000);
    expect(await vault.get("A")).toBe("1");
    expect(store.held!.until).toBe(clock.now() + STAY_UNLOCKED_DEFAULT_MS);
    expect(store.held!.until).toBeGreaterThan(first);

    // Four seconds of steady use is not four hundred writes: the expiry is rewritten at most once a
    // second, and the window is whole either way.
    const before = store.saves;
    for (let i = 0; i < 20; i++) await vault.get("A");
    expect(store.saves - before).toBeLessThanOrEqual(1);
  });

  it("throws the parked key away on lock, on the idle sweep and on Off", async () => {
    store = memoryKeyStore();
    const clock = fakeClock(1_000_000);
    const fs = new MemoryFs();
    const vault = createVault(fs, { now: clock.now, keyStore: store });
    await vault.createWithPassword("pw");
    expect(store.held).not.toBeNull();

    vault.lock();
    expect(store.held).toBeNull();
    expect(await createVault(fs, { now: clock.now, keyStore: store }).resume()).toBe(false);

    // The idle lock is `lock()` on a timer, so it takes the parked key with it.
    await vault.unlockWithPassword("pw");
    expect(store.held).not.toBeNull();
    clock.advance(VAULT_IDLE_LOCK_MS);
    expect(vault.unlocked).toBe(false);
    expect(store.held).toBeNull();

    // And Off means off NOW, not at the next lock.
    await vault.unlockWithPassword("pw");
    expect(store.held).not.toBeNull();
    await vault.setStayUnlockedMs(0);
    expect(store.held).toBeNull();
    expect(await vault.stayUnlockedMs()).toBe(0);
    // A reload with the setting off asks for the password, which is the behaviour it used to have.
    expect(await createVault(fs, { now: clock.now, keyStore: store }).resume()).toBe(false);
  });

  it("keeps the setting in the vault's own file, clamped to the choices the panel offers", async () => {
    store = memoryKeyStore();
    const fs = new MemoryFs();
    const vault = createVault(fs, { keyStore: store });
    await vault.createWithPassword("pw");
    expect(await vault.stayUnlockedMs()).toBe(STAY_UNLOCKED_DEFAULT_MS);
    expect(STAY_UNLOCKED_CHOICES_MS).toEqual([0, 5 * 60_000, 15 * 60_000, 60 * 60_000]);

    await vault.setStayUnlockedMs(15 * 60_000);
    expect(JSON.parse(fs.readSync(VAULT_PATH)!).stayUnlockedMs).toBe(15 * 60_000);
    // It survives a write of the items, which rewrites the whole file.
    await vault.set("A", "1");
    expect(await vault.stayUnlockedMs()).toBe(15 * 60_000);

    // Nothing hand-written buys a longer window than the longest choice, and nonsense reads as the
    // default rather than as forever.
    await vault.setStayUnlockedMs(999 * 60 * 60_000);
    expect(await vault.stayUnlockedMs()).toBe(STAY_UNLOCKED_MAX_MS);
    fs.writeSync(
      VAULT_PATH,
      JSON.stringify({ ...JSON.parse(fs.readSync(VAULT_PATH)!), stayUnlockedMs: "forever" }),
    );
    expect(await vault.stayUnlockedMs()).toBe(STAY_UNLOCKED_DEFAULT_MS);

    // And a shut vault cannot change how a shut vault may be opened.
    vault.lock();
    await expect(vault.setStayUnlockedMs(60 * 60_000)).rejects.toMatchObject({ code: "vault_locked" });
  });

  it("refuses a key parked by a vault that has since been made again", async () => {
    store = memoryKeyStore();
    const fs = new MemoryFs();
    const first = createVault(fs, { keyStore: store });
    await first.createWithPassword("pw");
    await first.set("A", "1");
    const stale = store.held!;

    // The person threw the vault away and made a new one: same file name, different key entirely.
    await fs.remove(VAULT_PATH);
    const fresh = createVault(fs, { keyStore: store });
    await fresh.createWithPassword("pw2");
    fresh.lock();

    // The old key is put back by hand, as a browser's storage would have kept it.
    store.held = stale;
    const reloaded = createVault(fs, { keyStore: store });
    expect(await reloaded.resume()).toBe(false);
    expect(store.held).toBeNull();
  });

  it("behaves exactly as it always did on a host that parks nothing", async () => {
    const fs = new MemoryFs();
    const vault = createVault(fs);
    await vault.createWithPassword("pw");
    await vault.set("A", "1");
    // No store, nothing parked, and the reload asks, which is where this started.
    const second = createVault(fs);
    expect(await second.resume()).toBe(false);
    expect(second.unlocked).toBe(false);
  });

  it("parks a passkey vault's key the same way, and never the PRF secret", async () => {
    store = memoryKeyStore();
    const fs = new MemoryFs();
    const prf = new Uint8Array(32).fill(9);
    const vault = createVault(fs, { keyStore: store });
    await vault.createWithPrf(prf);
    await vault.set("SSH_KEY", "-----BEGIN-----");

    const parked = store.held!;
    expect(parked.key.extractable).toBe(false);
    await expect(globalThis.crypto.subtle.exportKey("raw", parked.key)).rejects.toBeTruthy();

    const second = createVault(fs, { keyStore: store });
    expect(await second.resume()).toBe(true);
    // No authenticator was touched: the PRF output was turned into this AES key once, and the key is
    // what survived, which is the whole reason a passkey vault gets this too.
    expect(await second.get("SSH_KEY")).toBe("-----BEGIN-----");
  });

  it("answers false, and asks nothing, when the store is empty or throws", async () => {
    const fs = new MemoryFs();
    await createVault(fs).createWithPassword("pw");
    const empty = createVault(fs, { keyStore: { load: async () => null, save: async () => {}, clear: async () => {} } });
    expect(await empty.resume()).toBe(false);
    const broken = createVault(fs, {
      keyStore: {
        load: async () => {
          throw new Error("this browser blocks storage");
        },
        save: async () => {},
        clear: async () => {},
      },
    });
    expect(await broken.resume()).toBe(false);
    expect(broken.unlocked).toBe(false);
  });
});
