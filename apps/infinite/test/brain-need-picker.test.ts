/**
 *   *"when there is the suggestion to unlock the vault, show it in the model picker (opens a modal to
 *   unlock the vault)"*
 *
 * And what was seen on the same screen: the chip read "Overblast · credits" while Granite answered,
 * because the Overblast token was gone and the router had quietly fallen back to the local chain.
 *
 * Three altitudes, as `brain-tiles.test.ts` has them:
 *
 *   - the chip's pure rule (`lib/model-chip.ts::chipLabel`) over fixtures;
 *   - the stores over the shared fake agent (`brain-helpers.ts`), which derives readiness and the
 *     need from the vault with the bootstrap's own rule — the button's press, the modal, the unlock
 *     through the existing `unlock()`, the rows turning green, the chip changing its mind;
 *   - the components through `vue/server-renderer` for what a person SEES (the three buttons, the
 *     modal's form), and by their source for the wiring a renderer cannot press (who mounts the
 *     modal, the chip's outside-press rule, the picker's scroll to the card).
 *
 * The rule itself, and the real bootstrap asking it, are `brain-need.test.ts`.
 */
import { readFileSync } from "node:fs";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { createSSRApp, shallowRef } from "vue";
import { renderToString } from "vue/server-renderer";
import { chipLabel, type ChipBrain } from "../src/lib/model-chip.js";
import { OPUS, PASSWORD, WORKER, fake, installLocalStorage, resetFake } from "./brain-helpers.js";

// ── The chip's rule ───────────────────────────────────────────────────────────────────────────────

const LOCAL: ChipBrain = { id: "local", peer: "local", readiness: { ready: true }, hasProvider: true };
const OB_LOCKED: ChipBrain = {
  id: "overblast",
  peer: "overblast",
  readiness: { ready: false, reason: "credential", detail: "unlock your vault" },
  hasProvider: false,
  need: "unlock-vault",
};
const GRANITE = "Granite 4.0 1B · tools (ONNX)";

describe("the chip, when the chosen brain is not the one answering", () => {
  it("names the brain that answers and why the chosen one is not — never the chosen one as if it were", () => {
    const label = chipLabel({ selected: "overblast", brains: [LOCAL, OB_LOCKED], localModel: GRANITE });
    expect(label.text).toBe("Granite 4.0 1B · Overblast needs your vault");
    expect(label.text).not.toContain("credits");
    expect(label.tone).toBe("warn");
    expect(label.brain?.peer).toBe("local");
    expect(label.fallback?.peer).toBe("overblast");
  });

  it("says each of the three needs in its own words", () => {
    const withNeed = (need: ChipBrain["need"]) =>
      chipLabel({ selected: "overblast", brains: [LOCAL, { ...OB_LOCKED, need }], localModel: GRANITE }).text;
    expect(withNeed("create-vault")).toBe("Granite 4.0 1B · Overblast needs a vault");
    expect(withNeed("sign-in")).toBe("Granite 4.0 1B · Overblast needs a sign-in");
    expect(withNeed(null)).toBe("Granite 4.0 1B · Overblast is not ready");
  });

  it("counts a local download as answering (the run's first minute), and names no brain when nothing can", () => {
    const downloading: ChipBrain = { ...LOCAL, readiness: { ready: false, reason: "download" } };
    expect(chipLabel({ selected: "overblast", brains: [downloading, OB_LOCKED], localModel: GRANITE }).text).toBe(
      "Granite 4.0 1B · Overblast needs your vault",
    );
    const refused: ChipBrain = { ...LOCAL, readiness: { ready: false, reason: "unsupported", detail: "no WebGPU" } };
    const label = chipLabel({ selected: "overblast", brains: [refused, OB_LOCKED], localModel: GRANITE });
    expect(label.text).toBe("Overblast needs your vault");
    expect(label.fallback?.peer).toBe("overblast");
  });

  it("leaves a chosen brain that HAS a provider alone — it is the one the router asks, and it refuses by name", () => {
    const offline: ChipBrain = { id: "overblast", peer: "overblast", readiness: { ready: false, reason: "offline" }, hasProvider: true };
    const label = chipLabel({ selected: "overblast", brains: [LOCAL, offline], localModel: GRANITE });
    expect(label.text).toBe("Overblast · credits");
    expect(label.fallback).toBeUndefined();
    // And a caller from before the field existed (no `hasProvider`) reads exactly as it always did.
    expect(chipLabel({ selected: "overblast", brains: [LOCAL, { ...OB_LOCKED, hasProvider: undefined }] }).text).toBe(
      "Overblast · credits",
    );
  });
});

// ── The stores and the components, over the shared fake ───────────────────────────────────────────

vi.mock("../src/state/agent.js", () => ({ agent: shallowRef(fake), profile: shallowRef(fake.profile) }));
installLocalStorage();

const { cards, refreshBrains, resetConnections, selectedBrain } = await import("../src/state/connections.js");
const { createVaultWith, refreshVault, resetVaultState, unlock } = await import("../src/state/vault.js");
const { resetLocalModels, syncLocalBrain } = await import("../src/state/local-models.js");
const { chip, chipFocus, chipOpen, chipSpendsCredits, pressChip, pressCredits, resetModelChoice } = await import(
  "../src/state/model-choice.js"
);
const { resetActivateBrain } = await import("../src/state/activate-brain.js");
const { openTile, resetBrainTiles } = await import("../src/state/brain-tiles.js");
const { pressBrainNeed, resetBrainNeed, vaultModalDone, vaultModalFor, vaultModalOpen } = await import(
  "../src/state/brain-need.js"
);
const ModelPicker = (await import("../src/components/ModelPicker.vue")).default;
const BrainCards = (await import("../src/components/BrainCards.vue")).default;
const VaultModal = (await import("../src/components/VaultModal.vue")).default;

async function render(component: unknown): Promise<string> {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const html = await renderToString(createSSRApp(component as any));
  return html.replace(/<!--(?!-?>)[\s\S]*?-->/g, "");
}

function card(peer: string) {
  return cards.value.find((c) => c.peer.id === peer)!;
}

/** Case 2 of the three: a shut vault holding this browser's Overblast token. */
async function sealedAndShut(selected = "overblast"): Promise<void> {
  fake.settingsValue = { selected, overblast: { baseUrl: `${WORKER}/ai/v1`, model: OPUS } };
  fake.sealed.set("overblast.deviceToken", "sk-obd-abcdefghijklmnop");
  await refreshVault();
  await refreshBrains();
}

/** Case 1: no vault at all, and a key card and an Overblast row that were set up once. */
async function noVault(): Promise<void> {
  fake.kind = null;
  fake.settingsValue = { selected: "auto", overblast: { baseUrl: `${WORKER}/ai/v1`, model: OPUS }, byok: { vendor: "openai" } };
  await refreshVault();
  await refreshBrains();
}

/** Case 3: an open vault with no Overblast token in it. */
async function tokenGone(): Promise<void> {
  fake.settingsValue = { selected: "overblast", overblast: { baseUrl: `${WORKER}/ai/v1`, model: OPUS } };
  fake.vault.unlocked = true;
  await refreshVault();
  await refreshBrains();
}

beforeEach(() => {
  resetConnections();
  resetVaultState();
  resetLocalModels();
  resetModelChoice();
  resetActivateBrain();
  resetBrainTiles();
  resetBrainNeed();
  resetFake();
});

describe("the three readiness cases, as three different buttons", () => {
  it("case 1 (no vault): Overblast offers the sign-in and the key card offers to create a vault", async () => {
    await noVault();
    expect(card("overblast").need).toBe("sign-in");
    expect(card("byok").need).toBe("create-vault");
    const html = await render(ModelPicker);
    expect(html).toContain('data-need="sign-in"');
    expect(html).toContain("Sign in to your 00 workspace");
    expect(html).toContain('data-need="create-vault"');
    expect(html).toContain("Create your vault");
    // The lie that was on screen: nothing says to unlock a vault that does not exist.
    expect(html).not.toContain("unlock your vault");
    expect(html).not.toContain('data-need="unlock-vault"');
  });

  it("case 2 (shut vault, token inside): the Overblast card offers Unlock, and the orange text is gone", async () => {
    await sealedAndShut();
    expect(card("overblast").need).toBe("unlock-vault");
    const html = await render(ModelPicker);
    expect(html).toContain('data-need="unlock-vault"');
    expect(html).toContain("Unlock your vault");
    // The status sentence survives only as a title (hover), never as a line of dead text.
    expect(html).not.toMatch(/>\s*Overblast · unlock your vault\s*</);
  });

  it("case 3 (the token is gone): a sign-in, not an unlock", async () => {
    await tokenGone();
    expect(card("overblast").need).toBe("sign-in");
    expect(card("overblast").status).toBe("Overblast · sign in to your 00 workspace");
    const html = await render(ModelPicker);
    expect(html).toContain('data-need="sign-in"');
    expect(html).not.toContain('data-need="unlock-vault"');
  });

  it("draws the same button on the Connections card", async () => {
    await sealedAndShut();
    const html = await render(BrainCards);
    expect(html).toContain('data-need="unlock-vault"');
  });

  it("draws nothing for a brain that is ready, or one whose own form is the step", async () => {
    await sealedAndShut();
    await unlock(PASSWORD);
    expect(card("overblast").need).toBeNull();
    // An open vault and no key: the key card's own form is the step, as it always was.
    expect(card("byok").need).toBeNull();
    expect(await render(ModelPicker)).not.toContain("data-need=");
  });
});

describe("the vault modal a card opens", () => {
  it("opens for the brain that asked, and draws the one shared vault form", async () => {
    await sealedAndShut();
    expect(await pressBrainNeed(card("overblast"))).toBe("vault");
    expect(vaultModalOpen.value).toBe(true);
    expect(vaultModalFor.value).toBe("overblast");
    const html = await render(VaultModal);
    expect(html).toContain("Unlock your vault");
    expect(html).toContain("Overblast is waiting on your vault.");
    // `VaultInline.vue`'s form: a password field, since this fake's browser has no PRF passkey.
    expect(html).toContain('type="password"');
    expect(html).toContain('autocomplete="current-password"');
    expect(html).toContain("data-keeps-chip");
  });

  it("unlocks through the existing unlock(), closes, turns the card green and keeps the chosen brain", async () => {
    await sealedAndShut("overblast");
    await pressBrainNeed(card("overblast"));
    // What `VaultInline`'s submit does, then its `done` — the modal's `@done="vaultModalDone()"`.
    expect(await unlock(PASSWORD)).toBe(true);
    await vaultModalDone();
    expect(vaultModalOpen.value).toBe(false);
    expect(card("overblast").plan).toEqual({ action: "select" });
    expect(card("overblast").tone).toBe("ok");
    expect(card("overblast").need).toBeNull();
    expect(selectedBrain.value).toBe("overblast");
    expect(card("overblast").selected).toBe(true);
    expect(await render(VaultModal)).not.toContain("data-keeps-chip");
  });

  it("re-chooses a brain saved under its bare peer id under the provider id it now answers as", async () => {
    fake.settingsValue = { selected: "byok", byok: { vendor: "openai" } };
    fake.sealed.set("byok.openai.apiKey", "sk-test");
    await refreshVault();
    await refreshBrains();
    expect(card("byok").need).toBe("unlock-vault");
    await pressBrainNeed(card("byok"));
    await unlock(PASSWORD);
    await vaultModalDone();
    expect(selectedBrain.value).toBe("byok:openai");
  });

  it("leaves Automatic alone: it was a choice too, and it finds the brain by itself", async () => {
    await sealedAndShut("auto");
    await pressBrainNeed(card("overblast"));
    await unlock(PASSWORD);
    await vaultModalDone();
    expect(selectedBrain.value).toBe("auto");
  });

  it("stays open on a wrong password, with nothing changed", async () => {
    await sealedAndShut();
    await pressBrainNeed(card("overblast"));
    expect(await unlock("nope")).toBe(false);
    // `VaultInline` fires `done` only on success, so the modal is still up.
    expect(vaultModalOpen.value).toBe(true);
    expect(card("overblast").need).toBe("unlock-vault");
  });

  it("creates a vault for a key, then opens that card's tile — where pasting the key is the next step", async () => {
    await noVault();
    await pressBrainNeed(card("byok"));
    expect(vaultModalFor.value).toBe("byok");
    expect(await render(VaultModal)).toContain("Create your vault");
    expect(await createVaultWith("password", PASSWORD)).toBe(true);
    await vaultModalDone();
    expect(vaultModalOpen.value).toBe(false);
    expect(card("byok").need).toBeNull();
    expect(card("byok").status).toContain("needs a key");
    expect(openTile.value).toBe("byok");
  });

  it("sends a sign-in need to the sign-in, not to the vault modal", async () => {
    await tokenGone();
    expect(await pressBrainNeed(card("overblast"))).toBe("sign-in");
    expect(vaultModalOpen.value).toBe(false);
    expect(await pressBrainNeed({ peer: card("overblast").peer, need: null })).toBeNull();
  });
});

describe("the chip over the live rows", () => {
  it("says Granite answers while Overblast waits on the vault, and opens the picker on the Overblast card", async () => {
    syncLocalBrain();
    await sealedAndShut("overblast");
    expect(chip.value.text).toBe("Granite 4.0 1B · Overblast needs your vault");
    expect(chip.value.brain?.peer).toBe("local");

    pressChip();
    expect(chipOpen.value).toBe(true);
    expect(chipFocus.value).toBe("overblast");

    // The vault opens: the chip names the brain that now really answers, and a press opens at the top.
    await unlock(PASSWORD);
    expect(chip.value.text).toBe("Overblast · credits");
    expect(chip.value.fallback).toBeUndefined();
    pressChip();
    expect(chipOpen.value).toBe(false);
    pressChip();
    expect(chipFocus.value).toBeNull();
  });

  it("shows the workspace's credits only while Overblast is the brain answering, and opens its tile on a press (2026-09-24)", async () => {
    syncLocalBrain();
    await sealedAndShut("overblast");
    // Granite answers while the vault is shut: nothing it says spends the workspace's credits.
    expect(chipSpendsCredits.value).toBe(false);
    await unlock(PASSWORD);
    expect(chip.value.brain?.peer).toBe("overblast");
    expect(chipSpendsCredits.value).toBe(true);

    pressCredits();
    expect(chipOpen.value).toBe(true);
    expect(chipFocus.value).toBe("overblast");
    expect(openTile.value).toBe("overblast");
    // Pressed again with the panel open, it stays open on the same tile.
    pressCredits();
    expect(chipOpen.value).toBe(true);
    expect(openTile.value).toBe("overblast");
  });
});

// ── The wiring a renderer cannot press ────────────────────────────────────────────────────────────

const src = (path: string) => readFileSync(new URL(`../src/${path}`, import.meta.url), "utf8");

describe("the wiring", () => {
  it("puts the credits beside the brain chip in the composer, on every screen size, and never truncates them", () => {
    const composer = src("components/Composer.vue");
    // Right after the chip, in the same control strip, with no breakpoint class hiding it on a phone.
    expect(composer).toMatch(/<ModelChip v-if="!replying" \/>\s*(<!--[\s\S]*?-->\s*)?<ComposerCredits v-if="!replying" \/>/);
    const pill = src("components/ComposerCredits.vue");
    expect(pill).toContain("chipSpendsCredits");
    expect(pill).toContain('@click="pressCredits()"');
    expect(pill).toContain("shrink-0");
    expect(pill).not.toMatch(/\b(hidden|sm:inline|md:inline|sm:flex|md:flex)\b/);
    expect(pill).toContain("var(--color-amber)");
    // The chip is the one that gives way on a narrow strip.
    expect(src("components/ModelChip.vue")).toContain('class="relative min-w-0"');
    // And the picker's Overblast tile says the balance in full.
    expect(src("components/ModelPicker.vue")).toContain("<OverblastCreditsLine />");
  });

  it("mounts the vault modal once, at the app's root, beside the activation modal", () => {
    const app = src("App.vue");
    expect(app).toContain('import VaultModal from "./components/VaultModal.vue"');
    expect(app).toMatch(/<ActivateBrainModal \/>\s*(<!--[\s\S]*?-->\s*)?<VaultModal \/>/);
  });

  it("reuses the shared vault form instead of a fourth copy of it", () => {
    const modal = src("components/VaultModal.vue");
    expect(modal).toContain('<VaultInline @done="vaultModalDone()" />');
    expect(modal).not.toMatch(/<input/);
    // And that form is the one whose submit calls the store's `unlock()` / `createVaultWith()`.
    const inline = src("components/VaultInline.vue");
    expect(inline).toContain("await unlock(");
    expect(inline).toContain("await createVaultWith(");
  });

  it("keeps the composer's panel open while the modal it opened is being answered", () => {
    const chipFile = src("components/ModelChip.vue");
    expect(chipFile).toContain('closest?.("[data-keeps-chip]")');
    expect(chipFile).toContain('@click="pressChip()"');
  });

  it("draws the need button beside each tile's header (never inside it) and scrolls to the card the chip asked for", () => {
    const picker = src("components/ModelPicker.vue");
    expect(picker).toMatch(/<\/button>\s*(<!--[\s\S]*?-->\s*)?<div v-if="card\.need"[^>]*>\s*<BrainNeedButton :card="card" \/>/);
    expect(picker).toContain("chipFocus.value");
    expect(picker).toContain("scrollIntoView");
    expect(src("components/BrainCards.vue")).toContain('<BrainNeedButton :card="card" />');
    expect(src("components/BrainNeedButton.vue")).toContain('@click="pressBrainNeed(card)"');
  });
});
