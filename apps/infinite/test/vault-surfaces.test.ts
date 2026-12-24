/**
 * THE LAST TWO SCREENS THAT DEAD-ENDED ON A SHUT VAULT.
 *
 * `VaultInline.vue` was made the day before, when the Overblast activation ended at *"Unlock your
 * vault first: the token is only ever stored sealed."* beside a disabled button. The same sentence,
 * with the same missing controls, was still standing in two more places: the BYOK card, which asks
 * for an API key it can only store sealed, and the Mac card's relay key. Both now draw that one form
 * and carry on into the seal the person was reaching for.
 *
 * WHAT IS HELD HERE. The BYOK card is rendered through `vue/server-renderer` in its three vault
 * states, because "which form does a person see" is the whole bug and a test that read the file as
 * text would pass on a card that never mounts. The Mac card's half of it is held by its source (its
 * body is behind a disclosure this renderer cannot press) plus `mac/state.test.ts`, which owns what
 * happens the moment the vault opens — the decision lives in the store, not in the card.
 *
 * THE PASSWORD ROAD, NOT THE PASSKEY: WebAuthn cannot run in node, so the fake agent answers false to
 * `passkeyPossible()` and the form rendered below is the one every browser can use.
 */
import { readFileSync } from "node:fs";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { createSSRApp, shallowRef } from "vue";
import { renderToString } from "vue/server-renderer";

const PASSWORD = "correct-horse-battery";

/** The owned agent, as much of it as a brain card and an inline vault form touch. */
const fake = {
  settingsValue: { selected: "auto" } as Record<string, unknown>,
  sealed: new Map<string, string>(),
  kind: "password" as "password" | "passkey" | null,
  settings: () => fake.settingsValue,
  async saveSettings(next: Record<string, unknown>) {
    fake.settingsValue = next;
  },
  async providers() {
    return [];
  },
  async refreshBrains() {
    return [];
  },
  async vaultKind() {
    return fake.kind;
  },
  passkeyPossible: () => false,
  async createVaultWithPassword(password: string) {
    if (password.length < 8) throw new Error("At least 8 characters.");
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
    unlocked: true,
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
  localBrain: () => ({ choice: null, picker: true, base: "https://dl.0-0.chat/litert", available: true }),
  // The Mac card hands this agent's loop to `src/mac/state.ts` in its own setup, so the shape that
  // call narrows to has to be here or the card cannot be rendered at all.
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

vi.mock("../src/state/agent.js", () => ({
  agent: shallowRef(fake),
  profile: shallowRef(fake.profile),
}));

const store = new Map<string, string>();
Object.defineProperty(globalThis, "localStorage", {
  configurable: true,
  value: {
    getItem: (key: string) => store.get(key) ?? null,
    setItem: (key: string, value: string) => void store.set(key, value),
    removeItem: (key: string) => void store.delete(key),
  },
});

const { askForBrainCard, refreshBrains, resetConnections } = await import("../src/state/connections.js");
const { refreshVault, resetVaultState } = await import("../src/state/vault.js");
const BrainCards = (await import("../src/components/BrainCards.vue")).default;
const MacConnectCard = (await import("../src/components/MacConnectCard.vue")).default;

async function render(component: unknown): Promise<string> {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  return await renderToString(createSSRApp(component as any));
}

/** The pane opens on the card somebody asked for, which is how a test reaches a card's body. */
async function byokCard(kind: "password" | null, unlocked: boolean): Promise<string> {
  fake.kind = kind;
  fake.vault.unlocked = unlocked;
  await refreshVault();
  await refreshBrains();
  askForBrainCard("byok");
  return await render(BrainCards);
}

describe("the BYOK card's vault", () => {
  beforeEach(() => {
    resetConnections();
    resetVaultState();
    fake.sealed.clear();
  });

  it("offers to MAKE one when there is none, instead of a sentence about not having one", async () => {
    const html = await byokCard(null, false);
    expect(html).toContain("Create your vault");
    expect(html).toContain("The key is only ever stored sealed, so this browser needs a vault to hold it.");
    // The gate's create form, inline: the confirmation field and the button that makes one.
    expect(html).toContain('placeholder="Again"');
    expect(html).toContain(">Create the vault<");
    // And never the old dead end, which asked a browser with no vault to unlock one.
    expect(html).not.toContain("Unlock your vault first");
  });

  it("offers to OPEN one when it exists and is shut, and asks for one password", async () => {
    const html = await byokCard("password", false);
    expect(html).toContain("Unlock your vault");
    expect(html).toContain("Unlock your vault first: the key is only ever stored sealed.");
    expect(html).toContain(">Unlock<");
    expect(html).not.toContain('placeholder="Again"');
    expect(html).not.toContain("Create your vault");
  });

  it("says nothing about vaults at all once one is open, and lets the key be sealed", async () => {
    const html = await byokCard("password", true);
    expect(html).toContain('placeholder="API key"');
    expect(html).not.toContain("Unlock your vault");
    expect(html).not.toContain("Create your vault");
    expect(html).not.toContain(">Create the vault<");
    // The old sentence is gone in every state, in the wording it had before it was translated.
    expect(html).not.toContain("a key is only ever stored sealed");
  });
});

describe("the Mac card, which now carries the same form", () => {
  it("still mounts with the vault form imported into it", async () => {
    // Its body is behind a disclosure and this renderer cannot press one, so what a render proves is
    // the thing a source check never could: the card and everything it now imports still construct.
    // Which sentence the body shows is pinned by the source below, and what the successful unlock
    // then DOES is `mac-state.test.ts`, where the decision lives.
    fake.kind = null;
    fake.vault.unlocked = false;
    await refreshVault();
    const html = await render(MacConnectCard);
    expect(html).toContain("00 on your Mac and phone");
  });
});

/**
 * The BYOK form moved into `ByokSetup.vue` on 2026-09-18, when the composer's picker grew tiles that
 * open a brain's setup door in place: the door has to be the same door, and a second copy of this
 * form is a second place to keep the vault rule. So the source held here is that component's, and
 * the render above still proves it through the card that mounts it.
 */
describe("the two forms that seal a key", () => {
  const cards = readFileSync(new URL("../src/components/BrainCards.vue", import.meta.url), "utf8");
  const byok = readFileSync(new URL("../src/components/ByokSetup.vue", import.meta.url), "utf8");
  const mac = readFileSync(new URL("../src/components/MacConnectCard.vue", import.meta.url), "utf8");

  it("draws the gate's own form, and carries on into the seal when it opens", () => {
    expect(byok).toContain('import VaultInline from "./VaultInline.vue";');
    expect(byok).toContain('<VaultInline @done="sealByok()" />');
    expect(mac).toContain('import VaultInline from "./VaultInline.vue";');
    expect(mac).toContain('<VaultInline @done="sealRelayKey()" />');
    // And the card is where a person still finds it: one component, mounted by both screens.
    expect(cards).toContain('import ByokSetup from "./ByokSetup.vue";');
  });

  it("grows no vault rules of its own: the two calls that make and open one stay in one component", () => {
    for (const source of [cards, byok, mac]) {
      expect(source).not.toContain("createVaultWith(");
      expect(source).not.toContain("unlock(");
    }
  });

  it("no longer tells somebody about a lock it gives them no way to open", () => {
    expect(cards).not.toContain("Unlock your vault first — a key is only ever stored sealed.");
    expect(mac).not.toContain("Unlock your vault first — a relay key is only ever stored sealed.");
  });

  it("says why a vault is wanted HERE, in words the translators are given", () => {
    // Every sentence these two blocks added goes through `t()` and therefore through keys.json,
    // which `i18n-files.test.ts` holds against all 32 language files.
    const listed = JSON.parse(readFileSync(new URL("../public/i18n/keys.json", import.meta.url), "utf8")) as string[];
    for (const key of [
      "The key is only ever stored sealed, so this browser needs a vault to hold it.",
      "Unlock your vault first: the key is only ever stored sealed.",
      "The relay key is only ever stored sealed, so this browser needs a vault to hold it.",
      "Unlock your vault first: the relay key is only ever stored sealed.",
      "Key sealed in your vault.",
    ]) {
      expect(listed, key).toContain(key);
    }
  });
});
