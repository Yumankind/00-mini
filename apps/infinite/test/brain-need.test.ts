/**
 * The Overblast and "Your key" cards both said "unlock your vault" while Settings → Vault said "No
 * vault yet" — there was nothing to unlock, and the Overblast token they were waiting for was gone.
 * The true step was a sign-in. So what a peer needs next is three answers, not one
 * (`lib/brain-need.ts`), and this file holds them at two altitudes:
 *
 *   - the pure rule, case by case, with no browser at all;
 *   - the REAL bootstrap (`createOwnedAgent`, on the MemoryFs node falls back to), because the rule
 *     is only worth anything if `buildProviders` asks it with the vault's actual facts — whether one
 *     exists, whether it is open, and which names are sealed in it.
 *
 * The picker's button, the modal and the chip over these facts are `brain-need-picker.test.ts`.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { fallbackNote, needAction, needDetail, needsVaultModal, sealedNeed, type VaultFacts } from "../src/lib/brain-need.js";
import { byokSecretName } from "../src/lib/brains.js";
import { statusLine } from "../src/lib/readiness.js";
import { createOwnedAgent } from "../src/runtime/bootstrap.js";

const NO_VAULT: VaultFacts = { exists: false, unlocked: false, sealed: [] };
const SHUT = (...sealed: string[]): VaultFacts => ({ exists: true, unlocked: false, sealed });
const OPEN = (...sealed: string[]): VaultFacts => ({ exists: true, unlocked: true, sealed });

describe("what a peer needs next (the pure rule)", () => {
  it("says unlock only when the credential is sealed in a shut vault", () => {
    expect(sealedNeed(SHUT("overblast.deviceToken"), "overblast.deviceToken", "sign-in")).toBe("unlock-vault");
    expect(sealedNeed(SHUT("byok.openai.apiKey"), "byok.openai.apiKey", null)).toBe("unlock-vault");
  });

  it("says create a vault when there is none for a pasted key to go into", () => {
    expect(sealedNeed(NO_VAULT, "byok.openai.apiKey", null)).toBe("create-vault");
    expect(sealedNeed(NO_VAULT, "", null)).toBe("create-vault");
  });

  it("says sign in when the credential itself is gone — with no vault, a shut one without it, or an open one", () => {
    // The live case: no vault at all, so the token is gone with it, and the sign-in makes the vault.
    expect(sealedNeed(NO_VAULT, "overblast.deviceToken", "sign-in")).toBe("sign-in");
    // A shut vault that holds nothing of this peer's: unlocking it would make nothing ready.
    expect(sealedNeed(SHUT("byok.openai.apiKey"), "overblast.deviceToken", "sign-in")).toBe("sign-in");
    expect(sealedNeed(OPEN(), "overblast.deviceToken", "sign-in")).toBe("sign-in");
  });

  it("leaves a pasted key's own form as the step when the vault is not the problem", () => {
    expect(sealedNeed(SHUT(), "byok.openai.apiKey", null)).toBeNull();
    expect(sealedNeed(OPEN(), "byok.openai.apiKey", null)).toBeNull();
  });

  it("words each need as the status line's tail, and as the button that answers it", () => {
    expect(needDetail("overblast", "unlock-vault")).toBe("unlock your vault");
    expect(needDetail("byok", "create-vault")).toBe("create a vault for your key");
    expect(needDetail("remote", "create-vault")).toBe("create a vault for your relay key");
    expect(needDetail("overblast", "sign-in")).toBe("sign in to your 00 workspace");
    expect(needDetail("sponsored", "sign-in")).toBe("sign in to sponsored tokens again");
    expect(needDetail("byok", "sign-in")).toBe("needs a sign-in");

    expect(needAction("overblast", "unlock-vault")).toEqual({ label: "Unlock your vault", icon: "lock" });
    expect(needAction("byok", "create-vault")).toEqual({ label: "Create your vault", icon: "shield-lock" });
    expect(needAction("overblast", "sign-in")).toEqual({ label: "Sign in to your 00 workspace", icon: "external-link" });
    expect(needAction("sponsored", "sign-in")).toEqual({ label: "Sign in with sponsored tokens", icon: "external-link" });

    expect(needsVaultModal("unlock-vault")).toBe(true);
    expect(needsVaultModal("create-vault")).toBe(true);
    expect(needsVaultModal("sign-in")).toBe(false);
    expect(needsVaultModal(null)).toBe(false);
  });

  it("says why a chosen brain is not the one answering, in four words", () => {
    expect(fallbackNote("unlock-vault", "Overblast")).toBe("Overblast needs your vault");
    expect(fallbackNote("create-vault", "Claude")).toBe("Claude needs a vault");
    expect(fallbackNote("sign-in", "Overblast")).toBe("Overblast needs a sign-in");
    expect(fallbackNote(null, "Your Mac's agent")).toBe("Your Mac's agent is not ready");
  });
});

// ── The real bootstrap asks the rule with the vault's own facts ──────────────────────────────────

const OB = { baseUrl: "https://brain.example/ai/v1", model: "anthropic/claude-opus-5" };
const BYOK = { vendor: "openai" as const, model: "gpt-6" };
const PASSWORD = "correct-horse-battery";

async function boot(): Promise<Awaited<ReturnType<typeof createOwnedAgent>>> {
  return createOwnedAgent({
    onStep: () => undefined,
    askPermission: async () => ({ allowed: false }),
    identity: { displayName: "Zero", emoji: "🟢" },
  });
}

type Agent = Awaited<ReturnType<typeof boot>>;

async function peers(agent: Agent) {
  const handles = await agent.refreshBrains();
  const of = (peer: string) => handles.find((h) => h.peer === peer)!;
  return { overblast: of("overblast"), byok: of("byok"), sponsored: of("sponsored") };
}

beforeEach(() => {
  // Nothing here may reach a network: a brain whose readiness asks one is answered "no".
  vi.stubGlobal("fetch", async () => ({ ok: false, status: 404, json: async () => ({}), text: async () => "{}" }));
});
afterEach(() => {
  vi.unstubAllGlobals();
});

describe("the readiness a card is built with", () => {
  it("case 1 — no vault at all: Overblast asks for a sign-in and a key asks for a vault (not 'unlock')", async () => {
    const agent = await boot();
    expect(await agent.vaultKind()).toBeNull();
    await agent.saveSettings({ ...agent.settings(), overblast: OB, byok: BYOK });
    const { overblast, byok } = await peers(agent);

    expect(overblast.provider).toBeNull();
    expect(overblast.need).toBe("sign-in");
    expect(statusLine(overblast.id, overblast.readiness)).toBe("Overblast · sign in to your 00 workspace");
    expect(byok.need).toBe("create-vault");
    expect(statusLine(byok.id, byok.readiness)).toBe("Your key · openai · create a vault for your key");
  });

  it("case 2 — a shut vault holding the credentials: both ask to be unlocked", async () => {
    const agent = await boot();
    await agent.createVaultWithPassword(PASSWORD);
    await agent.vault.set("overblast.deviceToken", "sk-obd-abcdefghijklmnop");
    await agent.vault.set(byokSecretName("openai"), "sk-test-key");
    await agent.saveSettings({ ...agent.settings(), overblast: OB, byok: BYOK });
    agent.vault.lock();
    const { overblast, byok } = await peers(agent);

    expect(overblast.need).toBe("unlock-vault");
    expect(overblast.readiness).toMatchObject({ ready: false, reason: "credential", detail: "unlock your vault" });
    expect(byok.need).toBe("unlock-vault");
    expect(byok.readiness).toMatchObject({ detail: "unlock your vault" });

    // And opening it is the whole step: the need is gone and the key's brain is built.
    expect(await agent.unlockVault(PASSWORD)).toBe(true);
    const after = await peers(agent);
    expect(after.overblast.need).toBeUndefined();
    expect(after.byok.need).toBeUndefined();
    expect(after.byok.provider).not.toBeNull();
  });

  it("case 3 — a vault without the token: Overblast asks for a sign-in whether it is shut or open", async () => {
    const agent = await boot();
    await agent.createVaultWithPassword(PASSWORD);
    await agent.saveSettings({ ...agent.settings(), overblast: OB, byok: BYOK });

    const open = await peers(agent);
    expect(open.overblast.need).toBe("sign-in");
    expect(open.overblast.readiness).toMatchObject({ detail: "sign in to your 00 workspace" });
    // The key's own form is the step while the vault is open: no need, the words it always had.
    expect(open.byok.need).toBeUndefined();
    expect(open.byok.readiness).toMatchObject({ detail: "needs a key" });

    agent.vault.lock();
    const shut = await peers(agent);
    // Unlocking this vault would make nothing ready, so it is not what the card says.
    expect(shut.overblast.need).toBe("sign-in");
    expect(shut.byok.need).toBeUndefined();
  });

  it("asks a sponsored person to unlock only when their token is sealed, and to sign in again when it is not", async () => {
    const agent = await boot();
    await agent.saveSettings({ ...agent.settings(), sponsored: { person: { id: "per_1", name: "Sam" } } });
    expect((await peers(agent)).sponsored).toMatchObject({
      need: "sign-in",
      readiness: { detail: "sign in to sponsored tokens again" },
    });

    await agent.createVaultWithPassword(PASSWORD);
    await agent.vault.set("sponsored.personToken", "sk-st-p-abc.def");
    agent.vault.lock();
    expect((await peers(agent)).sponsored).toMatchObject({ need: "unlock-vault", readiness: { detail: "unlock your vault" } });
  });

  it("gives a never-connected Overblast the same sign-in, and a fresh key card no vault talk once one exists", async () => {
    const agent = await boot();
    await agent.createVaultWithPassword(PASSWORD);
    agent.vault.lock();
    const { overblast, byok } = await peers(agent);
    expect(overblast.need).toBe("sign-in");
    expect(byok.need).toBeUndefined();
    expect(byok.readiness).toMatchObject({ detail: "needs a key" });
  });
});
