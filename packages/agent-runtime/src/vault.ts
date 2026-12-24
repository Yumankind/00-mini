/**
 * The owner's vault — secrets sealed under a key THE PERSON
 * holds, never under one the browser holds for them.
 *
 * The whole design follows from that sentence. There is no "remember me": a wrapping key derived
 * from a password the person types, or from a passkey's PRF secret their authenticator returns, is
 * the only thing that opens the file, and neither is stored. `vault.json` on a stolen laptop is
 * noise. What IS stored is the salt, the KDF parameters and the sealed bytes — everything needed to
 * try again, nothing that shortens the try.
 *
 * Names are visible, values are sealed (the engine's rule, `secret-store.ts`): the agent sees a list
 * of names in its prompt, and a tool resolves a value at the moment it uses it. So `list()` works
 * whether or not the vault is unlocked, and `get()` does not.
 *
 * TWO UNLOCK KINDS, AND ONE ASYMMETRY THAT IS A FEATURE:
 *   password → Argon2id → wrapping key. Travels: a password-wrapped vault can ride inside a
 *              `.00agent` if the person ticks *carry my secrets*.
 *   passkey  → the authenticator's per-credential PRF secret → HKDF-SHA256 → wrapping key. The
 *              WebAuthn ceremony belongs to the app (this package has no DOM); it hands the runtime
 *              the 32 bytes it got back. DEVICE-BOUND BY CONSTRUCTION: the PRF secret never leaves
 *              that authenticator, so `exportWrapped()` refuses by name (`vault_device_bound`) and
 *              the flow's answer is to re-wrap under a password, or re-enter the secrets on the far
 *              side. A vault that could be exported off the device it is bound to was never bound.
 *
 * Unlocked material lives in this module's memory only, and is dropped on `lock()`, on idle
 * (30 minutes, the clock injectable so a test does not wait half an hour), and with the Worker.
 *
 * ── AND ONE PLACE THAT IS NOT MEMORY: STAY UNLOCKED AFTER A RELOAD ─────────
 *
 * *"the vault is locked immediately after a refresh, on for some minutes? maybe 5?"*. Memory dies
 * with the document, so every reload - a refresh, a tab that came back from a sign-in at another
 * site, a service worker update - asked for the password again, however recently it had been given.
 *
 * So the unwrapped key may be PARKED for a bounded window: the host hands this module a
 * `VaultKeyStore`, and what goes in it is the `CryptoKey` OBJECT, non-extractable exactly as it was
 * made (`importAesKey` passes `false`), which IndexedDB stores as itself and no script can read back
 * as bytes. Never the password, never the PRF output, never anything extractable: the window can be
 * survived, it cannot be exported.
 *
 * The window is the vault's own setting (`stayUnlockedMs`, in the file beside the KDF parameters
 * because a boot has to read it before anything is open), it defaults to five minutes, `Off` is one
 * of the choices, and it SLIDES on use exactly as the idle lock slides. What it trades is said in
 * one line on the Settings panel: somebody at this unlocked browser inside the window can spend the
 * sealed secrets, which is what the tab left open already allowed. `lock()`, the idle sweep and a
 * change of setting all throw the parked key away.
 */
import { argon2id } from "hash-wasm";

export const VAULT_PATH = "vault.json";

/**
 * ARGON2ID PARAMETERS, and why each number.
 *
 * OWASP's 2024 password-storage guidance for Argon2id is m=46–64 MiB, t=2–3, p=1; this takes the top
 * of that range because the thing being protected is every key the person owns, and the unlock
 * happens once per visit rather than once per request.
 *
 * `parallelism: 1` is not a compromise for the browser — it is what hash-wasm gives: the wasm build
 * is single-threaded, so a higher p costs the defender time without costing an attacker with real
 * cores anything. `memorySize` is the parameter that actually hurts a GPU attack, so that is the one
 * pushed. 64 MiB also allocates on a mid-range phone, which a 256 MiB setting does not.
 *
 * They are STORED IN THE FILE alongside the salt: raising them later must not lock out a vault
 * written under the old ones, so the file's numbers win over these on unlock, and these are what a
 * NEW vault is written with.
 */
export const ARGON2ID_MEMORY_KIB = 65536; // 64 MiB
export const ARGON2ID_ITERATIONS = 3;
export const ARGON2ID_PARALLELISM = 1;
export const KEY_BYTES = 32; // AES-256
const SALT_BYTES = 16;
const IV_BYTES = 12; // AES-GCM's nominal nonce size

export const VAULT_IDLE_LOCK_MS = 30 * 60 * 1000;

/**
 * HOW LONG AN UNLOCKED VAULT SURVIVES A RELOAD, by default.
 *
 */
export const STAY_UNLOCKED_DEFAULT_MS = 5 * 60 * 1000;

/** The choices the Settings control offers, in ms and in its order. `0` is Off, and Off is honoured. */
export const STAY_UNLOCKED_CHOICES_MS = [0, 5 * 60 * 1000, 15 * 60 * 1000, 60 * 60 * 1000] as const;

/** Nothing may buy a longer window than the longest choice, whatever a hand-edited file says. */
export const STAY_UNLOCKED_MAX_MS = 60 * 60 * 1000;

/** How stale a parked expiry may get before a use rewrites it. One write a second, at the very most. */
const STAY_SLIDE_MS = 1000;

/**
 * A window read defensively: the file is plain JSON on disk and anything may have written it.
 * Anything that is not a number this vault would itself have written becomes the default, and
 * nothing is ever longer than `STAY_UNLOCKED_MAX_MS`.
 */
function readStay(raw: unknown): number {
  if (typeof raw !== "number" || !Number.isFinite(raw) || raw < 0) return STAY_UNLOCKED_DEFAULT_MS;
  return Math.min(Math.floor(raw), STAY_UNLOCKED_MAX_MS);
}

/** What a caller can catch by name rather than by message. */
export type VaultErrorCode =
  | "vault_locked"
  | "vault_bad_password"
  | "vault_bad_key"
  | "vault_device_bound"
  | "vault_exists"
  | "vault_missing"
  | "vault_unknown_name";

export class VaultError extends Error {
  constructor(readonly code: VaultErrorCode, message: string) {
    super(message);
    this.name = "VaultError";
  }
}

interface Sealed {
  iv: string;
  ct: string;
}

interface PasswordKdf {
  kind: "argon2id";
  salt: string;
  memoryKiB: number;
  iterations: number;
  parallelism: number;
}
interface PrfKdf {
  kind: "hkdf-sha256";
  salt: string;
  info: string;
}

export interface VaultFile {
  version: 1;
  /** How the WRAPPING key is derived — and therefore whether this vault can travel. */
  kdf: PasswordKdf | PrfKdf;
  /** The vault key, sealed under the wrapping key. Wrong password ⇒ this fails to open. */
  wrapped: Sealed;
  /** name → value, each sealed under the vault key. Names are plaintext, by design. */
  items: Record<string, Sealed>;
  /**
   * How long an unlocked vault survives a reload, in ms; `0` is Off. Plaintext beside the KDF
   * parameters and for the same reason they are: a boot has to read the policy BEFORE it has
   * anything open, and there is nothing secret about a duration.
   */
  stayUnlockedMs?: number;
}

/**
 * THE PARKED KEY, as the host stores it.
 *
 * `key` is the `CryptoKey` object itself, non-extractable, handed over as a value: IndexedDB stores
 * one as it is and gives it back usable, and there is no path from it to the 32 bytes. `until` is
 * when it stops being usable. `tag` is the vault file's own wrapped ciphertext at the moment it was
 * parked, so a key left behind by a vault that has since been deleted and made again opens nothing:
 * it is compared on the way back in, and a mismatch throws the parked key away.
 */
export interface StoredVaultKey {
  key: CryptoKey;
  until: number;
  tag: string;
}

/**
 * WHERE A PARKED KEY LIVES: the host's, because this package has no DOM.
 *
 * The same division as the passkey: the WebAuthn ceremony belongs to the app, and so does the
 * IndexedDB. What is here is the policy: when a key may be parked, how long it is good for, and
 * everything that must throw it away.
 */
export interface VaultKeyStore {
  load(): Promise<StoredVaultKey | null>;
  save(entry: StoredVaultKey): Promise<void>;
  clear(): Promise<void>;
}

/** The minimum of `AgentFs` the vault needs — so a caller can hand it anything that stores bytes. */
export interface VaultStore {
  readText(path: string): Promise<string>;
  writeFile(path: string, data: Uint8Array | string): Promise<void>;
  stat(path: string): Promise<{ kind: "file" | "dir" } | null>;
}

export interface VaultOptions {
  path?: string;
  now?: () => number;
  idleMs?: number;
  /**
   * Where an unlocked key may be parked so a reload does not ask again. Absent (a node host, a
   * browser with no storage) means the vault behaves exactly as it always did: memory only.
   */
  keyStore?: VaultKeyStore;
  /** For a test, or for a host with its own timer wheel. */
  scheduler?: {
    setTimeout(fn: () => void, ms: number): unknown;
    clearTimeout(handle: unknown): void;
  };
}

const HKDF_INFO = "00-infinite-agent/vault/v1";

const enc = new TextEncoder();
const dec = new TextDecoder();

function b64(bytes: Uint8Array): string {
  let s = "";
  for (const b of bytes) s += String.fromCharCode(b);
  return btoa(s);
}
function unb64(s: string): Uint8Array {
  const raw = atob(s);
  const out = new Uint8Array(raw.length);
  for (let i = 0; i < raw.length; i++) out[i] = raw.charCodeAt(i);
  return out;
}
function randomBytes(n: number): Uint8Array {
  const out = new Uint8Array(n);
  globalThis.crypto.getRandomValues(out);
  return out;
}

async function importAesKey(raw: Uint8Array): Promise<CryptoKey> {
  return globalThis.crypto.subtle.importKey("raw", raw as BufferSource, "AES-GCM", false, ["encrypt", "decrypt"]);
}

async function seal(key: CryptoKey, plaintext: Uint8Array): Promise<Sealed> {
  const iv = randomBytes(IV_BYTES);
  const ct = await globalThis.crypto.subtle.encrypt({ name: "AES-GCM", iv: iv as BufferSource }, key, plaintext as BufferSource);
  return { iv: b64(iv), ct: b64(new Uint8Array(ct)) };
}

async function open(key: CryptoKey, sealed: Sealed): Promise<Uint8Array> {
  const plain = await globalThis.crypto.subtle.decrypt(
    { name: "AES-GCM", iv: unb64(sealed.iv) as BufferSource },
    key,
    unb64(sealed.ct) as BufferSource,
  );
  return new Uint8Array(plain);
}

async function derivePassword(password: string, kdf: PasswordKdf): Promise<Uint8Array> {
  return argon2id({
    password,
    salt: unb64(kdf.salt),
    memorySize: kdf.memoryKiB,
    iterations: kdf.iterations,
    parallelism: kdf.parallelism,
    hashLength: KEY_BYTES,
    outputType: "binary",
  });
}

/**
 * HKDF-SHA256 over the authenticator's PRF secret.
 *
 * No Argon2 here on purpose: the PRF secret is already 32 bytes of authenticator-held entropy, so
 * stretching it buys nothing and would cost the person a visible pause behind their fingerprint.
 */
async function derivePrf(secret: Uint8Array, kdf: PrfKdf): Promise<Uint8Array> {
  const base = await globalThis.crypto.subtle.importKey("raw", secret as BufferSource, "HKDF", false, ["deriveBits"]);
  const bits = await globalThis.crypto.subtle.deriveBits(
    { name: "HKDF", hash: "SHA-256", salt: unb64(kdf.salt) as BufferSource, info: enc.encode(kdf.info) as BufferSource },
    base,
    KEY_BYTES * 8,
  );
  return new Uint8Array(bits);
}

export interface Vault {
  exists(): Promise<boolean>;
  /** True while the vault key is in memory. */
  readonly unlocked: boolean;
  /** How this vault is wrapped, without unlocking it — the UI needs it to ask the right question. */
  kind(): Promise<"password" | "prf" | null>;
  createWithPassword(password: string): Promise<void>;
  createWithPrf(prfSecret: Uint8Array): Promise<void>;
  unlockWithPassword(password: string): Promise<void>;
  unlockWithPrf(prfSecret: Uint8Array): Promise<void>;
  lock(): void;
  /** Names only. Works locked — that is the rule, not a leak. */
  list(): Promise<string[]>;
  get(name: string): Promise<string>;
  set(name: string, value: string): Promise<void>;
  remove(name: string): Promise<void>;
  /** The password-wrapped file's bytes, for *carry my secrets*. Refuses on a PRF vault. */
  exportWrapped(): Promise<Uint8Array>;
  /** Lock now if the idle window has passed. Called on every access; exposed for a host's own timer. */
  sweep(): void;
  /**
   * OPEN FROM A KEY PARKED BEFORE THE RELOAD, if there is one and it is still good.
   *
   * Answers false and asks for nothing when there is no key store, no parked key, no vault, an
   * expired window, a vault that has been made again since, or a vault whose setting is Off - which
   * is every case in which the person must be asked again.
   */
  resume(): Promise<boolean>;
  /** The window, in ms; `0` is Off. The default for a vault that has never been asked. */
  stayUnlockedMs(): Promise<number>;
  /** Change it. Requires an unlocked vault, and `0` throws the parked key away at once. */
  setStayUnlockedMs(ms: number): Promise<void>;
}

export function createVault(store: VaultStore, opts: VaultOptions = {}): Vault {
  const path = opts.path ?? VAULT_PATH;
  const now = opts.now ?? (() => Date.now());
  const idleMs = opts.idleMs ?? VAULT_IDLE_LOCK_MS;
  const scheduler = opts.scheduler;

  const keyStore = opts.keyStore ?? null;

  let vaultKey: CryptoKey | null = null;
  let lastUsed = 0;
  let timer: unknown;
  /** This vault's window, cached from the file so `touch()` can stay synchronous. */
  let stay = STAY_UNLOCKED_DEFAULT_MS;
  /** The file's wrapped ciphertext for the key in memory, which is what a parked key is filed under. */
  let tag = "";
  /** When the parked expiry was last written, so a busy minute is not a write per access. */
  let savedAt = 0;

  /**
   * Park the key for another window. Fire and forget on purpose: a store that refused is a vault
   * that will ask for its password after the next reload, which is the safe direction to fail in.
   */
  function park(): void {
    if (!keyStore || !vaultKey || stay <= 0 || !tag) return;
    savedAt = now();
    const entry: StoredVaultKey = { key: vaultKey, until: now() + stay, tag };
    void keyStore.save(entry).catch(() => {
      savedAt = 0;
    });
  }

  /** Throw the parked key away. Everything that locks, or that turns the window off, calls this. */
  function unpark(): void {
    savedAt = 0;
    if (keyStore) {
      void keyStore.clear().catch(() => {
        /* a store that will not forget is not a reason to fail the lock in front of the person */
      });
    }
  }

  function touch(): void {
    lastUsed = now();
    // The parked expiry SLIDES with use, exactly as the idle window above it does: a person working
    // in the app is not asked again five minutes in because five minutes ago they unlocked it.
    if (savedAt === 0 || lastUsed - savedAt >= STAY_SLIDE_MS) park();
    if (!scheduler) return;
    if (timer !== undefined) scheduler.clearTimeout(timer);
    timer = scheduler.setTimeout(() => sweep(), idleMs);
  }

  /**
   * The idle lock is checked on ACCESS as well as on a timer. A timer alone is a lie in a browser:
   * a background tab's timers are throttled or stopped, so a laptop asleep for an hour would come
   * back with the vault still open. Checking the clock at the moment of use cannot be throttled.
   */
  function sweep(): void {
    if (vaultKey && now() - lastUsed >= idleMs) lock();
  }

  function lock(): void {
    vaultKey = null;
    lastUsed = 0;
    tag = "";
    // A locked vault has nothing parked. `lock()` is the idle sweep's arm and the person's own
    // `Lock now`, and both have to mean the same thing after a reload as they mean now.
    unpark();
    if (scheduler && timer !== undefined) {
      scheduler.clearTimeout(timer);
      timer = undefined;
    }
  }

  async function read(): Promise<VaultFile | null> {
    try {
      const parsed = JSON.parse(await store.readText(path)) as VaultFile;
      return parsed?.version === 1 ? parsed : null;
    } catch {
      return null;
    }
  }

  async function write(file: VaultFile): Promise<void> {
    await store.writeFile(path, `${JSON.stringify(file, null, 2)}\n`);
  }

  async function mustRead(): Promise<VaultFile> {
    const file = await read();
    if (!file) throw new VaultError("vault_missing", "there is no vault yet on this device");
    return file;
  }

  function requireUnlocked(): CryptoKey {
    sweep();
    if (!vaultKey) throw new VaultError("vault_locked", "the vault is locked — unlock it first");
    touch();
    return vaultKey;
  }

  async function create(kdf: PasswordKdf | PrfKdf, wrappingRaw: Uint8Array): Promise<void> {
    if (await read()) throw new VaultError("vault_exists", "this device already has a vault");
    const wrappingKey = await importAesKey(wrappingRaw);
    const raw = randomBytes(KEY_BYTES);
    const file: VaultFile = {
      version: 1,
      kdf,
      wrapped: await seal(wrappingKey, raw),
      items: {},
      stayUnlockedMs: STAY_UNLOCKED_DEFAULT_MS,
    };
    await write(file);
    vaultKey = await importAesKey(raw);
    stay = STAY_UNLOCKED_DEFAULT_MS;
    tag = file.wrapped.ct;
    savedAt = 0;
    touch();
  }

  async function unwrap(file: VaultFile, wrappingRaw: Uint8Array, code: VaultErrorCode): Promise<void> {
    const wrappingKey = await importAesKey(wrappingRaw);
    let raw: Uint8Array;
    try {
      raw = await open(wrappingKey, file.wrapped);
    } catch {
      // AES-GCM's tag check IS the password check: there is no separate verifier to leak from, and a
      // wrong password is indistinguishable from a corrupt file, which is the correct amount to say.
      throw new VaultError(code, code === "vault_bad_password" ? "wrong password" : "that key does not open this vault");
    }
    vaultKey = await importAesKey(raw);
    stay = readStay(file.stayUnlockedMs);
    tag = file.wrapped.ct;
    savedAt = 0;
    touch();
  }

  return {
    get unlocked() {
      sweep();
      return vaultKey !== null;
    },

    async exists() {
      return (await read()) !== null;
    },

    async kind() {
      const file = await read();
      if (!file) return null;
      return file.kdf.kind === "argon2id" ? "password" : "prf";
    },

    async createWithPassword(password) {
      const kdf: PasswordKdf = {
        kind: "argon2id",
        salt: b64(randomBytes(SALT_BYTES)),
        memoryKiB: ARGON2ID_MEMORY_KIB,
        iterations: ARGON2ID_ITERATIONS,
        parallelism: ARGON2ID_PARALLELISM,
      };
      await create(kdf, await derivePassword(password, kdf));
    },

    async createWithPrf(prfSecret) {
      const kdf: PrfKdf = { kind: "hkdf-sha256", salt: b64(randomBytes(SALT_BYTES)), info: HKDF_INFO };
      await create(kdf, await derivePrf(prfSecret, kdf));
    },

    async unlockWithPassword(password) {
      const file = await mustRead();
      if (file.kdf.kind !== "argon2id") {
        throw new VaultError("vault_device_bound", "this vault is bound to a passkey, not a password");
      }
      await unwrap(file, await derivePassword(password, file.kdf), "vault_bad_password");
    },

    async unlockWithPrf(prfSecret) {
      const file = await mustRead();
      if (file.kdf.kind !== "hkdf-sha256") {
        throw new VaultError("vault_bad_key", "this vault is wrapped under a password, not a passkey");
      }
      await unwrap(file, await derivePrf(prfSecret, file.kdf), "vault_bad_key");
    },

    lock,
    sweep,

    async resume() {
      if (!keyStore) return false;
      const stored = await keyStore.load().catch(() => null);
      if (!stored) return false;
      const file = await read();
      const allowed = file ? readStay(file.stayUnlockedMs) : 0;
      // Every refusal below is a person who has to type their password again, and every one of them
      // is a case where that is the only honest answer: the window ran out, the setting is Off, the
      // vault is gone, or the vault was made again and this key opens a file that no longer exists.
      if (!file || allowed <= 0 || stored.tag !== file.wrapped.ct || stored.until <= now()) {
        await keyStore.clear().catch(() => {
          /* nothing to forget, or a store that will not: either way this vault stays shut */
        });
        return false;
      }
      stay = allowed;
      tag = file.wrapped.ct;
      vaultKey = stored.key;
      savedAt = 0;
      // Which slides the window: coming back IS use, and the person is here.
      touch();
      return true;
    },

    async stayUnlockedMs() {
      const file = await read();
      return file ? readStay(file.stayUnlockedMs) : STAY_UNLOCKED_DEFAULT_MS;
    },

    async setStayUnlockedMs(ms) {
      // Unlocked, because this decides how a locked vault may be opened without a password, and a
      // setting a shut vault could change is a setting an attacker at the keyboard could change.
      requireUnlocked();
      const file = await mustRead();
      const next = readStay(ms);
      await write({ ...file, stayUnlockedMs: next });
      stay = next;
      tag = file.wrapped.ct;
      // Off takes effect NOW rather than at the next lock: a person turning it off is telling this
      // browser to stop holding the key, and a key parked a minute ago would outlive the decision.
      if (next <= 0) unpark();
      else {
        savedAt = 0;
        park();
      }
    },

    async list() {
      const file = await read();
      return file ? Object.keys(file.items).sort() : [];
    },

    async get(name) {
      const key = requireUnlocked();
      const file = await mustRead();
      const sealed = file.items[name];
      if (!sealed) throw new VaultError("vault_unknown_name", `no secret named "${name}"`);
      return dec.decode(await open(key, sealed));
    },

    async set(name, value) {
      const key = requireUnlocked();
      const file = await mustRead();
      file.items[name] = await seal(key, enc.encode(value));
      await write(file);
    },

    async remove(name) {
      requireUnlocked();
      const file = await mustRead();
      delete file.items[name];
      await write(file);
    },

    async exportWrapped() {
      const file = await mustRead();
      if (file.kdf.kind !== "argon2id") {
        throw new VaultError(
          "vault_device_bound",
          "this vault is wrapped by a passkey, whose secret never leaves that authenticator — re-wrap it under a password to carry it, or re-enter the secrets on the other device",
        );
      }
      // The bytes as they sit on disk: still sealed. Nothing is decrypted to export, so *carry my
      // secrets* never puts a plaintext key in a bundle even for the instant it is being written.
      return enc.encode(await store.readText(path));
    },
  };
}
