/**
 * THE OWNED AGENT THE BRAIN SCREENS STAND ON, as much of it as they touch.
 *
 * Two test files drive the same five peers — `vault-brain-rows.test.ts`, which is about a vault that
 * opens under them, and `brain-tiles.test.ts`, which is about what a tile says — and the fake is the
 * same fake. It lives here for `mac-helpers.ts`'s reason: a second copy would be a second bootstrap
 * to keep in step with `runtime/bootstrap.ts`, and the first thing to drift would be the one rule
 * that matters below.
 *
 * THAT RULE: READINESS IS DERIVED FROM THE VAULT, exactly as `buildProviders` derives it. Three of
 * the five peers only become ready when a sealed secret can be read, which is the whole of the stale
 * vault bug — a fake that answered a constant readiness could not hold it.
 */
import type { LiteRtCatalogRow } from "@00/agent-models";
import type { CatalogResult } from "../src/lib/litert-catalog.js";
import type { Readiness } from "../src/lib/readiness.js";
import { needDetail, sealedNeed, type BrainNeed, type VaultFacts } from "../src/lib/brain-need.js";

export const OPUS = "anthropic/claude-opus-5";
export const WORKER = "https://brain.deployd.network";
export const CID = "ws_abc123";
export const PASSWORD = "correct-horse-battery";

export interface Handle {
  id: string;
  peer: "local" | "sponsored" | "overblast" | "byok" | "remote";
  provider: unknown;
  readiness: Readiness;
  need?: BrainNeed;
}

export function row(over: Partial<LiteRtCatalogRow> = {}): LiteRtCatalogRow {
  return {
    id: "granite-4.0-350m-onnx-fp16",
    label: "Granite 4.0 350M · tools (ONNX)",
    class: "small",
    local: true,
    supportsTools: true,
    tools: "native",
    contextTokens: 4096,
    vramMb: 1000,
    assetFile: "granite-4.0-350m-ONNX-web",
    family: "granite",
    license: { id: "apache-2.0", name: "Apache 2.0", url: "https://www.apache.org/licenses/LICENSE-2.0" },
    bytes: 713_000_000,
    onMirror: true,
    ...over,
  };
}

export const CATALOGUE: CatalogResult = {
  rows: [
    row(),
    row({
      id: "granite-4.0-1b-onnx-q4",
      label: "Granite 4.0 1B · tools (ONNX)",
      class: "strong",
      vramMb: 2500,
      assetFile: "granite-4.0-1b-ONNX-web",
    }),
  ],
  base: "https://dl.0-0.chat/litert",
  source: "live",
};

export const fake = {
  settingsValue: { selected: "auto" } as Record<string, unknown>,
  sealed: new Map<string, string>(),
  catalog: CATALOGUE,
  kind: "password" as "password" | "passkey" | null,
  settings: () => fake.settingsValue,
  async saveSettings(next: Record<string, unknown>) {
    fake.settingsValue = next;
  },
  /**
   * The five peers, built from the settings and the vault the way the bootstrap builds them — and
   * with the bootstrap's own rule for what a peer needs next (`lib/brain-need.ts::sealedNeed`), so
   * the fake cannot say "unlock your vault" over a vault that does not exist either.
   */
  handles(): Handle[] {
    const unlocked = fake.vault.unlocked;
    const facts: VaultFacts = { exists: fake.kind !== null, unlocked, sealed: [...fake.sealed.keys()] };
    const ob = fake.settingsValue.overblast as { model?: string } | undefined;
    const obReady = Boolean(ob?.model) && unlocked && fake.sealed.has("overblast.deviceToken");
    const obNeed = obReady ? null : ob?.model ? sealedNeed(facts, "overblast.deviceToken", "sign-in") : "sign-in";
    const byok = fake.settingsValue.byok as { vendor?: string } | undefined;
    const byokSecret = byok ? `byok.${byok.vendor}.apiKey` : "";
    const byokReady = Boolean(byok) && unlocked && fake.sealed.has(byokSecret);
    const byokNeed = byokReady ? null : sealedNeed(facts, byokSecret, null);
    return [
      { id: "local", peer: "local", provider: {}, readiness: { ready: false, reason: "download" } },
      {
        id: "sponsored",
        peer: "sponsored",
        provider: null,
        readiness: { ready: false, reason: "credential", detail: "needs a passkey account" },
      },
      {
        id: "overblast",
        peer: "overblast",
        provider: obReady ? {} : null,
        readiness: obReady
          ? { ready: true }
          : { ready: false, reason: "credential", detail: needDetail("overblast", obNeed ?? "sign-in") },
        ...(obNeed ? { need: obNeed } : {}),
      },
      {
        id: byok ? `byok:${byok.vendor}` : "byok",
        peer: "byok",
        provider: byokReady ? {} : null,
        readiness: byokReady
          ? { ready: true }
          : { ready: false, reason: "credential", detail: byokNeed ? needDetail("byok", byokNeed) : "needs a key" },
        ...(byokNeed ? { need: byokNeed } : {}),
      },
      {
        id: "remote-mac",
        peer: "remote",
        provider: null,
        readiness: { ready: false, reason: "credential", detail: "connect this browser to your Mac" },
      },
    ];
  },
  async providers() {
    return fake.handles();
  },
  async refreshBrains() {
    return fake.handles();
  },
  async vaultKind() {
    return fake.kind;
  },
  passkeyPossible: () => false,
  async createVaultWithPassword() {
    fake.kind = "password";
    fake.vault.unlocked = true;
  },
  async createVaultWithPasskey() {
    fake.kind = "passkey";
    fake.vault.unlocked = true;
  },
  async unlockVault(password?: string) {
    fake.vault.unlocked = password === PASSWORD;
    return fake.vault.unlocked;
  },
  vault: {
    unlocked: false,
    async list() {
      return [...fake.sealed.keys()];
    },
    lock() {
      fake.vault.unlocked = false;
    },
    async set(name: string, value: string) {
      fake.sealed.set(name, value);
    },
    async get(name: string) {
      return fake.sealed.get(name) ?? "";
    },
    async remove(name: string) {
      fake.sealed.delete(name);
    },
  },
  localBrain: () => ({
    choice: { id: "granite-4.0-1b-onnx-q4", label: "Granite 4.0 1B · tools (ONNX)" },
    picker: true,
    base: "https://dl.0-0.chat/litert",
    available: true,
  }),
  async localCatalog() {
    return fake.catalog;
  },
  async localRowReadiness(): Promise<Readiness> {
    return { ready: false, reason: "download" };
  },
  async chooseLocalModel() {},
  profile: { id: "agent-01", displayName: "Zero", emoji: "🐢" },
  runtime: {
    async run() {
      return { text: "", sessionId: "s1" };
    },
    async listSessions() {
      return [];
    },
  },
};

/** A browser that has never opened any of these screens. */
export function resetFake(): void {
  fake.settingsValue = { selected: "auto" };
  fake.sealed.clear();
  fake.vault.unlocked = false;
  fake.kind = "password";
  fake.catalog = CATALOGUE;
}

/** The corner the activation remembers a chosen model in. Nothing here keeps a credential. */
export function installLocalStorage(): void {
  const store = new Map<string, string>();
  Object.defineProperty(globalThis, "localStorage", {
    configurable: true,
    value: {
      getItem: (key: string) => store.get(key) ?? null,
      setItem: (key: string, value: string) => void store.set(key, value),
      removeItem: (key: string) => void store.delete(key),
    },
  });
}
