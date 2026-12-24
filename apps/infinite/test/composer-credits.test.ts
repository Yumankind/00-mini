/**
 * The pure rule (`lib/credits-balance.ts`) and the composer's pill, rendered over stubbed state. The
 * store's half — the reads, the refusals, the owner — is in test/activate-brain.test.ts, and the
 * chip's half (when it shows, what a press opens) in test/brain-need-picker.test.ts.
 */
import { beforeEach, describe, expect, it, vi } from "vitest";
import { createSSRApp, shallowRef } from "vue";
import { renderToString } from "vue/server-renderer";
import {
  SPEND_FLOOR_CENTS,
  creditsSentence,
  creditsState,
  isCreditsRefusal,
  lowCreditsAction,
} from "../src/lib/credits-balance.js";
import { applyTranslations } from "../src/i18n/i18n.js";

const spends = shallowRef(true);
const balance = shallowRef<{ amount: string; low: boolean } | null>({ amount: "€12.34", low: false });
const pressed = vi.fn();
vi.mock("../src/state/model-choice.js", () => ({ chipSpendsCredits: spends, pressCredits: () => pressed() }));
vi.mock("../src/state/activate-brain.js", () => ({ overblastCredits: balance }));
const ComposerCredits = (await import("../src/components/ComposerCredits.vue")).default;

async function render(): Promise<string> {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  return await renderToString(createSSRApp(ComposerCredits as any));
}

beforeEach(() => {
  spends.value = true;
  balance.value = { amount: "€12.34", low: false };
  applyTranslations({}, null);
});

describe("the figure", () => {
  it("is the worker's total in the worker's currency, formatted by Intl and never converted", () => {
    expect(creditsState({ totalCents: 1234, currency: "eur", locale: "en-US" })).toEqual({ amount: "€12.34", low: false });
    expect(creditsState({ totalCents: 1234, currency: "eur", locale: "de-DE" })?.amount).toBe("12,34 €");
    expect(creditsState({ totalCents: 5, currency: "usd", locale: "en-US" })?.amount).toBe("$0.05");
    expect(creditsState({ totalCents: 250000, currency: "gbp", locale: "en-GB" })?.amount).toBe("£2,500.00");
  });

  it("is nothing at all before a wallet has been read", () => {
    expect(creditsState({ totalCents: null, currency: "eur" })).toBeNull();
    expect(creditsState({ totalCents: 1234, currency: null })).toBeNull();
    expect(creditsState({ totalCents: null, currency: null, refused: true })).toBeNull();
  });

  it("is low under the contract's spend floor, when the worker refused, and not while included credits remain", () => {
    expect(SPEND_FLOOR_CENTS).toBe(50);
    expect(creditsState({ totalCents: 49, currency: "usd" })?.low).toBe(true);
    expect(creditsState({ totalCents: 50, currency: "usd" })?.low).toBe(false);
    expect(creditsState({ totalCents: 0, currency: "usd", includedRemainingCents: 640 })?.low).toBe(false);
    expect(creditsState({ totalCents: 0, currency: "usd", includedRemainingCents: 0 })?.low).toBe(true);
    expect(creditsState({ totalCents: 90000, currency: "usd", refused: true })?.low).toBe(true);
  });

  it("says the full sentence, translated", () => {
    expect(creditsSentence("€12.34")).toBe("€12.34 of AI credits");
    applyTranslations({ "{amount} of AI credits": "{amount} em créditos de IA" }, "pt");
    expect(creditsSentence("12,34 €")).toBe("12,34 € em créditos de IA");
  });
});

describe("a refusal for want of credits", () => {
  it("is the 402's sentence, its code, and the per-request wordings", () => {
    expect(isCreditsRefusal("Out of AI credits for this workspace — top up in the app to keep this agent thinking.")).toBe(true);
    expect(isCreditsRefusal("insufficient_credits")).toBe(true);
    expect(isCreditsRefusal("This request would exceed your available credits.")).toBe(true);
    expect(isCreditsRefusal("This request requires more credits, or fewer max_tokens.")).toBe(true);
    expect(isCreditsRefusal("Slow down. Try again in 7 seconds.")).toBe(false);
    expect(isCreditsRefusal("Here is the logo you asked for.")).toBe(false);
    expect(isCreditsRefusal(null)).toBe(false);
  });

  it("sends the owner to the console's credits page and anybody else to the owner", () => {
    expect(lowCreditsAction({ knownNotOwner: false, creditsHref: "https://console.example/credits?workspace=ws-a" })).toEqual({
      kind: "add",
      href: "https://console.example/credits?workspace=ws-a",
    });
    expect(lowCreditsAction({ knownNotOwner: true, creditsHref: "https://console.example/credits" })).toEqual({ kind: "ask" });
    // A build with no console has no page to send anybody to, and draws no dead button.
    expect(lowCreditsAction({ knownNotOwner: false, creditsHref: null })).toBeNull();
  });
});

describe("the pill beside the brain chip", () => {
  it("is the amount alone, with the full sentence as its name", async () => {
    const html = await render();
    expect(html).toContain(">€12.34<");
    expect(html).toContain('title="€12.34 of AI credits"');
    expect(html).toContain('aria-label="€12.34 of AI credits"');
    expect(html).toContain("text-[var(--color-ink-dim)]");
    expect(html).not.toContain("var(--color-amber)");
  });

  it("turns to the warning colour when the balance is too low, and says why", async () => {
    balance.value = { amount: "€0.20", low: true };
    const html = await render();
    expect(html).toContain("var(--color-amber)");
    expect(html).toContain("€0.20 of AI credits — Too few AI credits left to keep going.");
  });

  it("is not drawn when another brain answers, or before a wallet was read", async () => {
    spends.value = false;
    expect(await render()).not.toContain("data-composer-credits");
    spends.value = true;
    balance.value = null;
    expect(await render()).not.toContain("data-composer-credits");
  });
});
