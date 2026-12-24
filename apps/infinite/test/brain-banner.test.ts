/**
 * THE TWO BANNERS THAT ASK FOR MORE.
 *
 * Three layers, in the order they decide anything: the pure rule (`lib/brain-banner.ts`) with a
 * fixed clock and no browser at all; the store over it (`state/brain-banner.ts`) driven by the real
 * composer chip, with the owned agent standing in for the bootstrap exactly as `model-choice.test.ts`
 * does it; and the component itself, rendered through `vue/server-renderer` so a missing import or a
 * state module that touches `window` at load time fails here rather than on a deployed page.
 */
import { readFileSync } from "node:fs";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createSSRApp, shallowRef } from "vue";
import { renderToString } from "vue/server-renderer";
import type { Readiness } from "../src/lib/readiness.js";
import {
  DISMISS_WINDOW_MS,
  bannerDue,
  bannerToShow,
  brainTier,
  entitlementPaid,
  type BannerDismissals,
  type BrainTier,
} from "../src/lib/brain-banner.js";

interface Handle {
  id: string;
  peer: "local" | "sponsored" | "overblast" | "byok" | "remote";
  provider: unknown;
  readiness: Readiness;
}

const fake = {
  settingsValue: { selected: "auto" } as Record<string, unknown>,
  handles: [] as Handle[],
  settings: () => fake.settingsValue,
  async saveSettings(next: Record<string, unknown>) {
    fake.settingsValue = next;
  },
  async providers() {
    return fake.handles;
  },
  async refreshBrains() {
    return fake.handles;
  },
  localBrain: () => ({ choice: null, picker: true, base: "https://dl.0-0.chat/litert", available: true }),
};

vi.mock("../src/state/agent.js", () => ({ agent: shallowRef(fake) }));

/** A localStorage this test owns, so the 72 hours can be watched from both sides of the window. */
const store = new Map<string, string>();
Object.defineProperty(globalThis, "localStorage", {
  configurable: true,
  value: {
    getItem: (key: string) => store.get(key) ?? null,
    setItem: (key: string, value: string) => void store.set(key, value),
    removeItem: (key: string) => void store.delete(key),
  },
});

const { refreshBrains, resetConnections } = await import("../src/state/connections.js");
const { brainBanner, currentBrainTier, dismissBanner, loadBannerDismissals, plansUrl, resetBrainBanner } =
  await import("../src/state/brain-banner.js");
/** The connected workspace, which is what a console link is now ABOUT (2026-09-18). */
const { chooseActivateWorkspace, resetActivateBrain } = await import("../src/state/activate-brain.js");
const BrainBanner = (await import("../src/components/BrainBanner.vue")).default;

const READY: Readiness = { ready: true };

/** One handle, chosen outright, so the chip names that brain and nothing else. */
async function answering(peer: Handle["peer"], id: string = peer): Promise<void> {
  fake.handles = [{ id, peer, provider: {}, readiness: READY }];
  fake.settingsValue = { selected: id };
  await refreshBrains();
}

async function render(): Promise<string> {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  return await renderToString(createSSRApp(BrainBanner as any));
}

beforeEach(() => {
  store.clear();
  resetConnections();
  resetBrainBanner();
  resetActivateBrain();
  fake.handles = [];
  fake.settingsValue = { selected: "auto" };
});

afterEach(() => {
  resetBrainBanner();
  resetConnections();
  resetActivateBrain();
});

describe("the tier of the brain answering next", () => {
  it("calls the local pair free, whichever runtime is behind it", () => {
    expect(brainTier("local")).toBe("free");
  });

  it("calls the sponsored pool free", () => {
    expect(brainTier("sponsored")).toBe("free");
  });

  it("calls the Overblast brain credits", () => {
    expect(brainTier("overblast")).toBe("credits");
  });

  it("calls your own key and your own Mac own, and never asks them for anything", () => {
    expect(brainTier("byok")).toBe("own");
    expect(brainTier("remote")).toBe("own");
  });

  it("has no tier at all when nothing can answer", () => {
    expect(brainTier(null)).toBe("unknown");
    expect(brainTier(undefined)).toBe("unknown");
    // A peer read back out of a settings document this build no longer has a row for.
    expect(brainTier("mystery" as never)).toBe("unknown");
  });
});

describe("whether the workspace behind the credits is paying", () => {
  it("takes the worker's `paid` verdict as it is, either way", () => {
    expect(entitlementPaid({ paid: true, holdsPlan: false })).toBe(true);
    // A legacy channel package holds the channels without the Plan: `paid` outranks `holdsPlan`.
    expect(entitlementPaid({ paid: true, holdsPlan: null })).toBe(true);
    expect(entitlementPaid({ paid: false, holdsPlan: false })).toBe(false);
  });

  it("falls back to `holdsPlan: true` from a worker that predates `paid`, and to nothing else", () => {
    expect(entitlementPaid({ paid: null, holdsPlan: true })).toBe(true);
    // `holdsPlan: false` is not a no: a channel package is paid without the Plan.
    expect(entitlementPaid({ paid: null, holdsPlan: false })).toBeNull();
  });

  it("answers null when nobody has told this browser anything", () => {
    expect(entitlementPaid(null)).toBeNull();
    expect(entitlementPaid(undefined)).toBeNull();
    expect(entitlementPaid({ paid: null, holdsPlan: null })).toBeNull();
    expect(entitlementPaid({})).toBeNull();
  });

  it("reads no plan name: a paid-sounding plan with no verdict is still unknown", () => {
    expect(entitlementPaid({ plan: "cloud-pro" } as never)).toBeNull();
  });
});

describe("the 72 hours", () => {
  const NOW = Date.parse("2026-09-17T12:00:00Z");

  it("is 72 hours and not some other number", () => {
    expect(DISMISS_WINDOW_MS).toBe(72 * 60 * 60 * 1000);
  });

  it("is due when it has never been dismissed", () => {
    expect(bannerDue(null, NOW)).toBe(true);
    expect(bannerDue(undefined, NOW)).toBe(true);
  });

  it("stays quiet for the whole window and comes back at the end of it", () => {
    const at = NOW - DISMISS_WINDOW_MS;
    expect(bannerDue({ at: NOW }, NOW)).toBe(false);
    expect(bannerDue({ at: at + 1 }, NOW)).toBe(false);
    expect(bannerDue({ at }, NOW)).toBe(true);
    expect(bannerDue({ at: at - 60_000 }, NOW)).toBe(true);
  });

  it("is due again when the stamp could not have been made yet", () => {
    // A browser whose clock moved. A stamp from the future can never run out, so it is not trusted.
    expect(bannerDue({ at: NOW + 60_000 }, NOW)).toBe(true);
    expect(bannerDue({ at: Number.NaN }, NOW)).toBe(true);
  });
});

describe("which banner a state earns", () => {
  const NOW = Date.parse("2026-09-17T12:00:00Z");
  const base = { paid: null as boolean | null, canUpgrade: true, dismissed: {} as BannerDismissals, now: NOW };

  it("offers a stronger brain on a free one", () => {
    expect(bannerToShow({ ...base, tier: "free" })).toBe("brain");
  });

  it("offers the workspace when the credits are not paying, and when nobody has said", () => {
    expect(bannerToShow({ ...base, tier: "credits", paid: false })).toBe("workspace");
    expect(bannerToShow({ ...base, tier: "credits", paid: null })).toBe("workspace");
  });

  it("lets the brain line win: a free brain is never asked about a workspace", () => {
    expect(bannerToShow({ ...base, tier: "free", paid: false })).toBe("brain");
  });

  it("says nothing to a paid workspace, to your own key, to your own Mac or to nothing at all", () => {
    expect(bannerToShow({ ...base, tier: "credits", paid: true })).toBeNull();
    for (const tier of ["own", "unknown"] as BrainTier[]) {
      expect(bannerToShow({ ...base, tier, paid: false }), tier).toBeNull();
    }
  });

  it("keeps each dismissal to its own banner", () => {
    const fresh = { at: NOW };
    expect(bannerToShow({ ...base, tier: "free", dismissed: { brain: fresh } })).toBeNull();
    expect(bannerToShow({ ...base, tier: "free", dismissed: { workspace: fresh } })).toBe("brain");
    expect(bannerToShow({ ...base, tier: "credits", paid: false, dismissed: { workspace: fresh } })).toBeNull();
    expect(bannerToShow({ ...base, tier: "credits", paid: false, dismissed: { brain: fresh } })).toBe("workspace");
  });

  it("never offers an upgrade on a build with no console to send anybody to", () => {
    expect(bannerToShow({ ...base, tier: "credits", paid: false, canUpgrade: false })).toBeNull();
  });
});

describe("the banner over the real chip", () => {
  it("asks for a stronger brain while the sponsored pool answers", async () => {
    await answering("sponsored");
    expect(currentBrainTier.value).toBe("free");
    const html = await render();
    expect(html).toContain("A stronger brain unlocks tools, memory and longer work. Choose one.");
    expect(html).toContain(">Choose a brain<");
    expect(html).toContain('role="status"');
  });

  it("asks for a stronger brain while a local model answers", async () => {
    await answering("local");
    expect(currentBrainTier.value).toBe("free");
    expect(await render()).toContain("A stronger brain unlocks tools, memory and longer work. Choose one.");
  });

  it("asks for a paid workspace while the credits brain answers", async () => {
    await answering("overblast");
    expect(currentBrainTier.value).toBe("credits");
    const html = await render();
    expect(html).toContain("Unlock AI communications in your organization: upgrade your workspace.");
    // The word, then the icon that says the link leaves this origin.
    expect(html).toMatch(/>Upgrade\s/);
    expect(html).not.toContain("A stronger brain unlocks");
  });

  // "Stops asking once the workspace is paying" is driven through the real entitlement read now, in
  // `brain-banner-paid.test.ts`: there is no ref to set by hand any more.

  it("draws nothing at all for your own key or your own Mac", async () => {
    await answering("byok", "byok:anthropic");
    expect(await render()).toBe("<!---->");
    await answering("remote", "remote-mac");
    expect(await render()).toBe("<!---->");
  });

  it("draws nothing while no brain can answer", async () => {
    fake.handles = [];
    fake.settingsValue = { selected: "auto" };
    await refreshBrains();
    expect(currentBrainTier.value).toBe("unknown");
    expect(await render()).toBe("<!---->");
  });

  it("sends Upgrade to the console's plans page, in a new tab and with no opener", async () => {
    await answering("overblast");
    const html = await render();
    expect(plansUrl.value).toBe("https://console.overblast.app/features");
    expect(html).toContain('href="https://console.overblast.app/features"');
    expect(html).toContain('rel="noopener noreferrer"');
    expect(html).not.toContain("workspace=");
  });

  it("carries the connected workspace's id to the plans page", async () => {
    await answering("overblast");
    // The wallet read behind this has no worker to reach in this rig; the id is set either way, and
    // the banner is what this file is about.
    await chooseActivateWorkspace("ws-a");
    expect(plansUrl.value).toBe("https://console.overblast.app/features?workspace=ws-a");
    expect(await render()).toContain('href="https://console.overblast.app/features?workspace=ws-a"');
  });

  it("remembers not now for 72 hours, and asks again on the other side of them", async () => {
    const at = Date.parse("2026-09-17T12:00:00Z");
    await answering("sponsored");
    dismissBanner("brain", at);
    expect(brainBanner.value).toBeNull();
    expect(await render()).toBe("<!---->");

    // A later visit, inside the window: the stamp is read back out of localStorage and still holds.
    resetBrainBanner();
    loadBannerDismissals(at + DISMISS_WINDOW_MS - 1000);
    expect(brainBanner.value).toBeNull();

    // And one second past it.
    loadBannerDismissals(at + DISMISS_WINDOW_MS);
    expect(brainBanner.value).toBe("brain");
    expect(await render()).toContain("A stronger brain unlocks");
  });

  it("buys quiet for one banner only", async () => {
    const at = Date.parse("2026-09-17T12:00:00Z");
    await answering("sponsored");
    dismissBanner("brain", at);
    expect(brainBanner.value).toBeNull();
    // The same person, later, on the credits brain: a different ask, not yet dismissed.
    await answering("overblast");
    expect(brainBanner.value).toBe("workspace");
  });
});

describe("where it is mounted, and where it is not", () => {
  const app = readFileSync(new URL("../src/App.vue", import.meta.url), "utf8");

  it("is mounted from App.vue, under the install nag and in the flow", () => {
    expect(app).toContain('import BrainBanner from "./components/BrainBanner.vue";');
    // No `@connections` any more: A opens `ActivateBrainModal.vue` itself (2026-09-17).
    expect(app).toContain("<BrainBanner />");
    // The order on screen: offline, then the install nag, then this.
    expect(app.indexOf("<BrainBanner")).toBeGreaterThan(app.indexOf("<InstallNag />"));
  });

  it("reads its two stamps once, from the mount", () => {
    expect(app).toContain("loadBannerDismissals();");
  });

  it("is not on the landing and not in the demo, which have no brain of their own", () => {
    for (const file of ["../src/Root.vue", "../src/landing/LandingPage.vue", "../src/demo/DemoPage.vue"]) {
      expect(readFileSync(new URL(file, import.meta.url), "utf8"), file).not.toContain("BrainBanner");
    }
  });

  it("spells no console URL of its own", () => {
    const source = readFileSync(new URL("../src/components/BrainBanner.vue", import.meta.url), "utf8");
    expect(source).not.toContain("https://");
    expect(source).toContain('from "../state/brain-banner.js"');
  });

  it("opens the activation modal rather than the Connections pane", () => {
    const source = readFileSync(new URL("../src/components/BrainBanner.vue", import.meta.url), "utf8");
    expect(source).toContain('@click="openActivateBrain()"');
    expect(source).not.toContain("defineEmits");
  });
});
