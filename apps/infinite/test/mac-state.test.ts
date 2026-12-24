/**
 * The store's one rule that is not a rendering detail: A RELAY KEY REACHES THE VAULT OR IT IS NOT
 * STORED AT ALL.
 *
 * The rest of `src/mac/state.ts` is IndexedDB and a browser origin and is exercised by the app; what
 * is worth a test in node is the door, because "unlock your vault first" quietly becoming "stored it
 * in a variable" is the kind of regression that looks like a working feature.
 */
import { beforeEach, describe, expect, it } from "vitest";
import {
  RELAY_TOKEN_SECRET,
  __resetMacStateForTests,
  loadRelayToken,
  macMounted,
  macProblem,
  macTokenSet,
  mountMac,
  relayKeyAfterVault,
  saveRelayToken,
} from "../src/mac/state.js";

function fakeVault(unlocked: boolean, seed: Record<string, string> = {}) {
  const store = { ...seed };
  // Mutable, because the vault is now made or opened ON THE CARD (2026-09-18): the interesting
  // moment is the one where a shut vault becomes an open one without anything else being reloaded.
  let open = unlocked;
  return {
    get unlocked() {
      return open;
    },
    get: async (name: string) => store[name] ?? "",
    set: async (name: string, value: string) => {
      store[name] = value;
    },
    unlockIt: () => {
      open = true;
    },
    store,
  };
}

const deps = (vault: ReturnType<typeof fakeVault>) => ({
  agentId: "agent-01",
  displayName: "Zero",
  runtime: { run: async () => ({ text: "", sessionId: "s" }), listSessions: async () => [] },
  vault,
  origin: "https://app.example",
});

beforeEach(() => __resetMacStateForTests());

describe("mounting", () => {
  it("does nothing until it is handed the agent's loop and vault", () => {
    expect(macMounted()).toBe(false);
    mountMac(deps(fakeVault(true)));
    expect(macMounted()).toBe(true);
  });
});

describe("the relay key", () => {
  it("refuses to hold one while the vault is locked, and says which thing to do", async () => {
    mountMac(deps(fakeVault(false)));
    await saveRelayToken("ob_live_secret");
    expect(macTokenSet.value).toBe(false);
    expect(macProblem.value).toMatch(/Unlock your vault/);
  });

  it("seals one under a single agreed name when the vault is open", async () => {
    const vault = fakeVault(true);
    mountMac(deps(vault));
    await saveRelayToken("  ob_live_secret  ");
    expect(vault.store[RELAY_TOKEN_SECRET]).toBe("ob_live_secret");
    expect(macTokenSet.value).toBe(true);
  });

  it("reads a sealed one back, and treats a locked vault as ordinary rather than broken", async () => {
    mountMac(deps(fakeVault(true, { [RELAY_TOKEN_SECRET]: "ob_live_secret" })));
    expect(await loadRelayToken()).toBe(true);
    expect(macProblem.value).toBeNull();

    __resetMacStateForTests();
    mountMac(deps(fakeVault(false, { [RELAY_TOKEN_SECRET]: "ob_live_secret" })));
    expect(await loadRelayToken()).toBe(false);
    expect(macProblem.value).toBeNull();
  });
});

// ── The vault, made or opened under the relay box ────────────────────────────────────────────────

describe("carrying on the moment the vault opens", () => {
  it("seals the key that was already typed, without a second press", async () => {
    const vault = fakeVault(false);
    mountMac(deps(vault));
    // The seal is refused while it is shut, which is the state the form appears in.
    await saveRelayToken("ob_live_secret");
    expect(macTokenSet.value).toBe(false);

    vault.unlockIt();
    expect(await relayKeyAfterVault("  ob_live_secret  ")).toBe(true);
    expect(vault.store[RELAY_TOKEN_SECRET]).toBe("ob_live_secret");
    expect(macTokenSet.value).toBe(true);
  });

  it("reads back the one that is already sealed when the box is empty, because opening WAS the answer", async () => {
    const vault = fakeVault(false, { [RELAY_TOKEN_SECRET]: "ob_live_secret" });
    mountMac(deps(vault));
    expect(await loadRelayToken()).toBe(false);

    vault.unlockIt();
    expect(await relayKeyAfterVault("")).toBe(true);
    expect(macTokenSet.value).toBe(true);
    expect(macProblem.value).toBeNull();
  });

  it("is not an error when there is nothing typed and nothing sealed — the unlock still counts", async () => {
    const vault = fakeVault(false);
    mountMac(deps(vault));
    vault.unlockIt();
    expect(await relayKeyAfterVault("   ")).toBe(false);
    expect(macTokenSet.value).toBe(false);
    // Nothing was written, and nothing is blamed on the person: the box is simply still waiting.
    expect(vault.store[RELAY_TOKEN_SECRET]).toBeUndefined();
    expect(macProblem.value).toBeNull();
  });
});
