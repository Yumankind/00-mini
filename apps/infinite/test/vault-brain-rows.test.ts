/**
 * WHERE IT LIVED. `state/connections.ts` holds the `ProviderHandle[]` that every brain screen reads
 * readiness from — the chip's tone, `brainRowPlan`, the card's status line — and that list is a
 * SNAPSHOT. It was refreshed by the five-second poll (which only runs while the Connections pane is
 * mounted), by the writers in that store, and by nothing else. `unlock()` called the bootstrap's
 * `refreshBrains()` directly, which rebuilds the RUNTIME'S providers and hands the fresh list back to
 * nobody: the newly unsealed brain started answering while every row on screen went on printing the
 * readiness captured while the vault was shut.
 *
 * So the fix is one call that does both halves (`rebuildBrains`), and these are the three states that
 * pin it: it opens, it shuts again, and a wrong password changes nothing.
 */
import { beforeEach, describe, expect, it, vi } from "vitest";
import { shallowRef } from "vue";
import { OPUS, PASSWORD, WORKER, fake, installLocalStorage, resetFake } from "./brain-helpers.js";

vi.mock("../src/state/agent.js", () => ({ agent: shallowRef(fake), profile: shallowRef(fake.profile) }));
installLocalStorage();

const { cards, refreshBrains, resetConnections } = await import("../src/state/connections.js");
const { lockNow, refreshVault, resetVaultState, unlock } = await import("../src/state/vault.js");

/** A browser with an Overblast brain whose token is sealed: only the vault stands between them. */
async function sealedBrain(): Promise<void> {
  fake.settingsValue = { selected: "auto", overblast: { baseUrl: `${WORKER}/ai/v1`, model: OPUS } };
  fake.sealed.set("overblast.deviceToken", "sk-obd-abcdefghijklmnop");
  await refreshVault();
  await refreshBrains();
}

function overblast() {
  return cards.value.find((card) => card.peer.id === "overblast");
}

beforeEach(() => {
  resetConnections();
  resetVaultState();
  resetFake();
});

describe("a vault that opens under the brain rows", () => {
  it("turns the sealed brains from set-up rows into choosable ones, with no second visit", async () => {
    await sealedBrain();
    expect(overblast()?.plan).toEqual({ action: "setup" });
    expect(overblast()?.tone).toBe("warn");
    expect(overblast()?.status).toContain("unlock your vault");

    expect(await unlock(PASSWORD)).toBe(true);

    // Nothing else was touched: no poll ran, no pane was opened, no second press.
    expect(overblast()?.plan).toEqual({ action: "select" });
    expect(overblast()?.tone).toBe("ok");
    expect(overblast()?.status).not.toContain("unlock your vault");
  });

  it("puts them back the moment it is locked again", async () => {
    await sealedBrain();
    await unlock(PASSWORD);
    expect(overblast()?.plan).toEqual({ action: "select" });
    await lockNow();
    expect(overblast()?.plan).toEqual({ action: "setup" });
    expect(overblast()?.status).toContain("unlock your vault");
  });

  it("leaves a wrong password exactly where it was", async () => {
    await sealedBrain();
    expect(await unlock("nope")).toBe(false);
    expect(overblast()?.plan).toEqual({ action: "setup" });
  });

  it("repaints them when a secret is sealed by hand, too", async () => {
    // The vault pane can write a token straight in (`addSecret`), and that is the same kind of change
    // to the same rows: a brain that was missing its credential now has one.
    fake.settingsValue = { selected: "auto", overblast: { baseUrl: `${WORKER}/ai/v1`, model: OPUS } };
    fake.vault.unlocked = true;
    await refreshVault();
    await refreshBrains();
    expect(overblast()?.plan).toEqual({ action: "setup" });
    const { addSecret } = await import("../src/state/vault.js");
    expect(await addSecret("overblast.deviceToken", "sk-obd-abcdefghijklmnop")).toBe(true);
    expect(overblast()?.plan).toEqual({ action: "select" });
  });
});
