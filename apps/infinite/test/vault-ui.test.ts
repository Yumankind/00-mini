// THE VAULT'S TWO DEAD ENDS, CLOSED — QA of 2026-09-11, B4 and G5.
//
// B4: a locked vault stood in front of the whole agent behind one Unlock button, and the password it
// asks for was never confirmed. Neither is a crypto bug; both are policy, and policy lives in
// `lib/vault-policy.ts` where a test can hold it. What the STORE adds is the session-scoped way past
// the gate — and the thing that makes it safe to offer is that it changes nothing about the vault:
// after a skip the secrets are still sealed and every screen can still see that they are.
//
// G5: only the BYOK card could write into this vault, so an SSH key or a plain token had no road in.
// The name a person may type is the RUNTIME's placeholder class, not a new one — pinned below against
// `secretNamesIn` itself, because a name this form accepted that `${secret:NAME}` could not carry
// would seal perfectly and never be spendable.

import { beforeEach, describe, expect, it, vi } from "vitest";
import { createSSRApp, shallowRef } from "vue";
import { renderToString } from "vue/server-renderer";
import { placeholderFor, secretNamesIn } from "@00/agent-runtime";
import { STAY_UNLOCKED_CHOICES_MS, STAY_UNLOCKED_DEFAULT_MS } from "@00/agent-runtime";
import {
  SECRET_NAME_RE,
  vaultScopeLine,
  createProblem,
  lockedSecretsLine,
  passwordStrengthLine,
  secretNameProblem,
  secretUsageLine,
  vaultTravelLine,
  wrongPasswordLine,
} from "../src/lib/vault-policy.js";

describe("creating a vault asks twice", () => {
  it("keeps the 8-character floor, then asks for the confirmation", () => {
    expect(createProblem("", "")).toMatch(/required/);
    expect(createProblem("short", "short")).toMatch(/8 characters/);
    // The floor is answered: the NEXT sentence is about the second field, not the first again.
    expect(createProblem("long-enough", "")).toMatch(/second time/);
    expect(createProblem("long-enough", "long-enoughx")).toMatch(/do not match/);
    expect(createProblem("long-enough", "long-enough")).toBeNull();
  });

  it("says how long the password is and nothing it cannot measure", () => {
    // No score, no adjective for the characters used: a meter that calls `Passw0rd!` strong is a lie.
    expect(passwordStrengthLine("")).toMatch(/only thing measured/);
    expect(passwordStrengthLine("abcde")).toContain("5 characters");
    expect(passwordStrengthLine("abcde")).toContain("3 more");
    expect(passwordStrengthLine("abcdefgh")).toContain("8 characters");
    expect(passwordStrengthLine("a".repeat(20))).toContain("20 characters");
    expect(passwordStrengthLine("a".repeat(20))).not.toMatch(/strong|weak/i);
    // Counted in characters a person typed, not in UTF-16 units.
    expect(passwordStrengthLine("🔑".repeat(9))).toContain("9 characters");
  });

  it("names what the password covers, so a full-screen lock cannot imply the rest", () => {
    expect(vaultScopeLine()).toMatch(/files, sessions and memory are not encrypted/);
    expect(vaultScopeLine()).toMatch(/only your saved keys/);
  });
});

describe("a wrong password", () => {
  it("says so, counts, and threatens nothing it cannot do", () => {
    expect(wrongPasswordLine(1)).toBe("That did not open it.");
    expect(wrongPasswordLine(3)).toContain("3 tries");
    expect(wrongPasswordLine(3)).toMatch(/Nothing locks you out/);
  });
});

describe("the name a secret may have", () => {
  it("is exactly what ${secret:NAME} can carry", () => {
    for (const good of ["GITHUB_TOKEN", "byok.openai.apiKey", "a-b", "ns:key", "X1"]) {
      expect(secretNameProblem(good)).toBeNull();
      // The twin-guard: the runtime's own placeholder reader finds the name back, whole.
      expect([...secretNamesIn(`curl ${placeholderFor(good)}`)]).toEqual([good]);
      expect(SECRET_NAME_RE.test(good)).toBe(true);
    }
    for (const bad of ["", "   ", "has space", "a/b", "a{b}", "é"]) {
      expect(secretNameProblem(bad)).not.toBeNull();
    }
  });

  it("refuses a name that is already sealed rather than overwriting it silently", () => {
    expect(secretNameProblem("TOKEN", ["TOKEN"])).toMatch(/already/);
    expect(secretNameProblem(" TOKEN ", ["TOKEN"])).toMatch(/already/);
    expect(secretNameProblem("OTHER", ["TOKEN"])).toBeNull();
  });

  it("shows how to spend it, in the placeholder's own spelling", () => {
    expect(secretUsageLine("GITHUB_TOKEN")).toContain("${secret:GITHUB_TOKEN}");
    expect(secretUsageLine("GITHUB_TOKEN")).toBe(
      `Use it as ${placeholderFor("GITHUB_TOKEN")} in a tool argument: the value is filled in as the tool runs, and never appears in the conversation.`,
    );
    // Nothing typed yet: the shape is still shown, with the placeholder's own placeholder.
    expect(secretUsageLine("")).toContain("${secret:NAME}");
  });
});

describe("what the vault pane says once", () => {
  it("states the default and the exception in one breath (R9: it used to state both, as opposites)", () => {
    const line = vaultTravelLine("password");
    expect(line).toMatch(/leave your vault behind unless you tick carry my secrets/);
    expect(line).toMatch(/encrypted twice/);
    expect(vaultTravelLine("passkey")).toMatch(/cannot travel/);
    expect(vaultTravelLine(null)).toMatch(/No secrets/);
  });

  it("says what a locked vault costs, which is never the files", () => {
    expect(lockedSecretsLine(0)).toMatch(/files, sessions and memory are open/);
    expect(lockedSecretsLine(1)).toContain("1 sealed secret");
    expect(lockedSecretsLine(2)).toContain("2 sealed secrets");
  });
});

// ── The store: the way past the gate, and the way in ──────────────────────────────────────────────

const PASSWORD = "correct-horse-battery";
let kind: "password" | "passkey" | null = "password";
const items = new Map<string, string>();
/** The window this fake vault is set to, as the real one keeps it in its own file. */
let stay = STAY_UNLOCKED_DEFAULT_MS;
/** Whether a key is parked for a reload, and what `resume()` will therefore answer. */
let parked = false;
const vault = {
  unlocked: false,
  list: async () => [...items.keys()],
  stayUnlockedMs: async () => stay,
  setStayUnlockedMs: async (ms: number) => {
    if (!vault.unlocked) throw new Error("the vault is locked");
    stay = ms;
    if (ms === 0) parked = false;
    else parked = true;
  },
  resume: async () => {
    if (!parked || stay === 0) return false;
    vault.unlocked = true;
    return true;
  },
  set: async (name: string, value: string) => {
    if (!vault.unlocked) throw new Error("the vault is locked");
    items.set(name, value);
  },
  remove: async (name: string) => void items.delete(name),
  lock: () => {
    vault.unlocked = false;
    parked = false;
  },
};
const fake = {
  vault,
  vaultKind: async () => kind,
  unlockVault: async (password?: string) => {
    vault.unlocked = password === PASSWORD;
    return vault.unlocked;
  },
  createVaultWithPassword: async () => {
    kind = "password";
    vault.unlocked = true;
  },
  createVaultWithPasskey: async () => undefined,
  passkeyPossible: () => false,
  refreshBrains: async () => [],
};

vi.mock("../src/state/agent.js", () => ({ agent: shallowRef(fake) }));

const {
  VAULT_STAY_CHOICES_MS,
  addSecret,
  lockedLine,
  needsUnlock,
  refreshVault,
  resetVaultState,
  resumeUnlocked,
  secretNames,
  secretsLocked,
  setStayUnlocked,
  skipUnlock,
  unlock,
  unlockSkipped,
  vaultError,
  vaultStayUnlockedMs,
} = await import("../src/state/vault.js");

describe("continuing without unlocking", () => {
  beforeEach(async () => {
    resetVaultState();
    items.clear();
    kind = "password";
    vault.unlocked = false;
    await refreshVault();
  });

  it("takes the gate away and leaves the vault exactly as shut as it was", async () => {
    expect(needsUnlock.value).toBe(true);
    skipUnlock();
    // The app runs…
    expect(needsUnlock.value).toBe(false);
    // …and every other screen can still see that the secrets are sealed, which is the whole point.
    expect(secretsLocked.value).toBe(true);
    expect(unlockSkipped.value).toBe(true);
    expect(vault.unlocked).toBe(false);
    expect(lockedLine.value).toMatch(/locked/i);
  });

  it("counts wrong passwords without locking anybody out, and keeps the door open", async () => {
    skipUnlock();
    expect(await unlock("nope")).toBe(false);
    expect(vaultError.value).toBe(wrongPasswordLine(1));
    expect(await unlock("still nope")).toBe(false);
    expect(vaultError.value).toContain("2 tries");
    expect(secretsLocked.value).toBe(true);
  });

  it("ends the skip when the right password finally arrives", async () => {
    skipUnlock();
    await unlock("nope");
    expect(await unlock(PASSWORD)).toBe(true);
    expect(secretsLocked.value).toBe(false);
    expect(unlockSkipped.value).toBe(false);
    expect(needsUnlock.value).toBe(false);
    // The count starts again with the next lock, rather than carrying a grudge across a session.
    expect(vaultError.value).toBeNull();
  });

  it("is this tab's only: a fresh store asks again", () => {
    skipUnlock();
    resetVaultState();
    expect(unlockSkipped.value).toBe(false);
  });
});

describe("adding a secret by hand", () => {
  beforeEach(async () => {
    resetVaultState();
    items.clear();
    kind = "password";
    vault.unlocked = false;
    await refreshVault();
  });

  it("seals it and lists the NAME, never the value", async () => {
    await unlock(PASSWORD);
    expect(await addSecret(" GITHUB_TOKEN ", "ghp_not_a_real_token")).toBe(true);
    expect(secretNames.value).toEqual(["GITHUB_TOKEN"]);
    // The store hands out names and has no road to a value at all.
    expect(JSON.stringify(secretNames.value)).not.toContain("ghp_");
    expect(items.get("GITHUB_TOKEN")).toBe("ghp_not_a_real_token");
  });

  it("refuses through a locked vault and says why, rather than dropping the value", async () => {
    expect(await addSecret("TOKEN", "value")).toBe(false);
    expect(vaultError.value).toMatch(/locked/);
    expect(secretNames.value).toEqual([]);
  });
});

// ── The one form, on the three screens that ask for it ───────────────────────────────────────────

const VaultGate = (await import("../src/components/VaultGate.vue")).default;
const VaultPanel = (await import("../src/components/VaultPanel.vue")).default;

async function render(component: unknown): Promise<string> {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  return await renderToString(createSSRApp(component as any));
}

describe("the gate on screen", () => {
  beforeEach(() => {
    resetVaultState();
    items.clear();
    vault.unlocked = false;
  });

  it("asks for a password twice when there is no vault yet, and says what it does not cover", async () => {
    kind = null;
    await refreshVault();
    const html = await render(VaultGate);
    expect(html).toContain("Seal your keys");
    expect(html).toContain('placeholder="Again"');
    expect(html).toContain(">Create the vault<");
    expect(html).toContain("files, sessions and memory are not encrypted");
    // The way past belongs to a vault that EXISTS: there is nothing to continue without yet.
    expect(html).not.toContain("Continue without unlocking");
  });

  it("asks for the one password when a vault is shut, and still offers the way past it", async () => {
    kind = "password";
    await refreshVault();
    const html = await render(VaultGate);
    expect(html).toContain("Unlock with your password");
    expect(html).toContain(">Unlock<");
    expect(html).toContain("Continue without unlocking");
    expect(html).not.toContain('placeholder="Again"');
  });

  it("draws the same form in Settings, over the pane's own lines", async () => {
    kind = "password";
    await refreshVault();
    const html = await render(VaultPanel);
    expect(html).toContain(">Locked<");
    expect(html).toContain(">Unlock<");
    // The pane says what a locked vault costs; the form under it is the gate's, not a second one.
    expect(html).toContain("files, sessions and memory are open as usual");
  });
});

// ── STAYING UNLOCKED ACROSS A RELOAD ──────────────────────────────────────────
//
// *"the vault is locked immediately after a refresh, on for some minutes? maybe 5?"*. The window,
// the parking and everything that ends it are the runtime package's and are tested there; what the
// app owns is the boot asking at all, the control that sets it, and the sentence that says what it
// trades. All three are here.

describe("a vault that survives a reload", () => {
  beforeEach(async () => {
    resetVaultState();
    items.clear();
    kind = "password";
    vault.unlocked = false;
    parked = false;
    stay = STAY_UNLOCKED_DEFAULT_MS;
    await refreshVault();
  });

  it("opens at boot from the key this browser parked, with nothing asked", async () => {
    // The previous visit unlocked and its key is still good.
    parked = true;
    expect(needsUnlock.value).toBe(true);
    expect(await resumeUnlocked()).toBe(true);
    // No gate, and the store agrees with the vault rather than with the state it booted in.
    expect(needsUnlock.value).toBe(false);
    expect(secretsLocked.value).toBe(false);
  });

  it("falls straight through to the gate when there is nothing parked", async () => {
    expect(await resumeUnlocked()).toBe(false);
    expect(needsUnlock.value).toBe(true);
    expect(secretsLocked.value).toBe(true);
  });

  it("offers Off, 5, 15 and 60 minutes, and writes the choice into the vault", async () => {
    expect(VAULT_STAY_CHOICES_MS).toEqual(STAY_UNLOCKED_CHOICES_MS);
    expect(await unlock(PASSWORD)).toBe(true);
    expect(vaultStayUnlockedMs.value).toBe(STAY_UNLOCKED_DEFAULT_MS);
    expect(await setStayUnlocked(15 * 60_000)).toBe(true);
    expect(vaultStayUnlockedMs.value).toBe(15 * 60_000);
    // Off is honoured on the spot: the next boot finds nothing parked and asks.
    expect(await setStayUnlocked(0)).toBe(true);
    expect(vaultStayUnlockedMs.value).toBe(0);
    vault.unlocked = false;
    expect(await resumeUnlocked()).toBe(false);
    expect(needsUnlock.value).toBe(true);
  });

  it("says so rather than throwing when a shut vault is asked to change it", async () => {
    expect(await setStayUnlocked(60 * 60_000)).toBe(false);
    expect(vaultError.value).toContain("locked");
  });

  it("draws the control over an unlocked vault, with the one line about what it costs", async () => {
    expect(await unlock(PASSWORD)).toBe(true);
    const html = await render(VaultPanel);
    expect(html).toContain("Stay unlocked after a reload");
    expect(html).toContain(">Off<");
    expect(html).toContain("5 minutes");
    expect(html).toContain("60 minutes");
    // What it trades, said where the switch is rather than in a doc.
    expect(html).toContain("can spend your sealed keys without the password");
    // The chosen option is the vault's own setting.
    expect(html).toContain(`value="${STAY_UNLOCKED_DEFAULT_MS}" selected`);
  });

  it("does not offer it over a vault that is shut", async () => {
    vault.unlocked = false;
    await refreshVault();
    const html = await render(VaultPanel);
    expect(html).not.toContain("Stay unlocked after a reload");
  });
});
