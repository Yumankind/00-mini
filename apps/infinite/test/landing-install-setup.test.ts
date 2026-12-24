/**
 * THE SETUP JOURNEY IN `#install`.
 *
 * Five things can break quietly in a band whose whole job is to hand over a working tag, and each
 * one has its own `describe`:
 *
 *  1. **The tag still comes free.** Nothing typed, and the snippet is there and copyable. The day
 *     somebody makes step 1 a precondition, the free version stops being the simplest version and
 *     this fails.
 *  2. **The answers reach the FILE.** Step 1 writes a site file, not a tag, and the `includes` are
 *     derived from the website address rather than typed. A wrong derivation is a crawl pointed at
 *     the wrong half of somebody's site.
 *  3. **The promotion says what is true.** A connect button while there is nothing connected, the
 *     workspace's own name once there is, and the brain beside it.
 *  4. **Both halves of the offer are on the screen.** What free already does AND what connecting
 *     adds, because a promotion that only lists the upside is the thing the ruling argues against.
 *  5. **The settings do not touch the tag.** This is the property the whole design rests on: two
 *     people with two different answers copy the same string, and changing the file later never
 *     means pasting again.
 *
 * The component is rendered through `vue/server-renderer`, the road `brain-banner.test.ts` takes and
 * for the same reason: `setup()` and the template run in node, so a missing import or a state module
 * that reaches for `window` at load time fails here rather than on a deployed page. The two state
 * modules are mocked because the real ones stand on the agent runtime, which no landing band boots.
 */
import { readFileSync } from "node:fs";
import { describe, expect, it, vi } from "vitest";
import { createSSRApp } from "vue";
import { renderToString } from "vue/server-renderer";

const REF = "ia_bvkxt5m_654v74m3eqcn";
const LINK_PUB = "IZyJJL17Ah0Mqn-a6_Jc7d-xtVOoSw2GmoOIfG_QHoI";
const TAG = `<script async src="https://mini.0-0.chat/e/${REF}.js"></script>`;

/**
 * The two state modules, as plain refs this file writes into.
 *
 * REFS AND NOT COMPUTEDS OVER A POJO, which is the shape this started as and the reason it was
 * wrong: a `computed` caches until a REACTIVE dependency changes, so a second render after a plain
 * assignment redrew the first render's answer and the "no console" case quietly passed as the one
 * before it. The component reads `.value` either way.
 */
vi.mock("../src/state/registry.js", async () => {
  const { ref } = await import("vue");
  return {
    readySnippet: ref(""),
    registryReady: ref(true),
    loadRegistry: async () => {},
    agentRef: ref<string | null>(null),
    linkPublicKey: ref<string | null>(null),
  };
});

vi.mock("../src/state/activate-brain.js", async () => {
  const { ref } = await import("vue");
  return {
    activateFacts: ref({ model: null, signedIn: false, workspaceId: null, hasCredits: false, connected: false }),
    activateWorkspaceId: ref<string | null>(null),
    activateWorkspaceName: ref(""),
    activateChosenName: ref(""),
    activateHasConsole: ref(true),
    refreshFacts: async () => {},
    startOverblastSignIn: async () => null,
  };
});

/**
 * THE SAVE, as two refs and two calls (2026-09-18).
 *
 * The real module stands on the registry client, the link key and the Overblast session, none of
 * which a landing band boots — and what this file is testing is which of the three THINGS the step
 * offers, not how a bundle is assembled. That is `site-settings.test.ts`'s job, with a fake door.
 */
vi.mock("../src/state/site-settings.js", async () => {
  const { ref } = await import("vue");
  return {
    canSaveSiteSettings: ref(false),
    siteSettingsSaving: ref(false),
    siteSettingsSavedAt: ref<string | null>(null),
    siteSettingsError: ref<string | null>(null),
    saveSiteSettings: async () => true,
    loadLiveSiteSettings: async () => null,
    siteSettingsManaged: ref(false),
    siteSettingsLive: ref<unknown>(null),
    workspaceSettingsUrl: (base: string) => `${base}/settings#website-chat`,
  };
});

const registry = (await import("../src/state/registry.js")) as unknown as {
  readySnippet: { value: string };
  agentRef: { value: string | null };
  linkPublicKey: { value: string | null };
};
const brain = (await import("../src/state/activate-brain.js")) as unknown as {
  activateFacts: { value: { signedIn: boolean; workspaceId: string | null } };
  activateWorkspaceId: { value: string | null };
  activateWorkspaceName: { value: string };
  activateChosenName: { value: string };
  activateHasConsole: { value: boolean };
};
const settings = (await import("../src/state/site-settings.js")) as unknown as {
  siteSettingsManaged: { value: boolean };
  siteSettingsLive: { value: unknown };
  canSaveSiteSettings: { value: boolean };
  siteSettingsSavedAt: { value: string | null };
  siteSettingsError: { value: string | null };
};

const { default: InstallSetup } = await import("../src/landing/InstallSetup.vue");
const {
  INSTALL_CONNECTED,
  INSTALL_COPY,
  INSTALL_FREE,
  defaultInstallSettings,
  filledInstallSettings,
  includesFor,
  installSiteFile,
  installSiteFileText,
  introLineFor,
  recommendedBrainName,
  siteHostOf,
  WELL_KNOWN_PATH,
  installState,
  loadInstallState,
  resetInstallState,
} = await import("../src/landing/install-setup.js");

/**
 * THE STATE IS LOADED, as the band loads it when it nears the viewport (2026-09-25).
 *
 * `InstallSetup.vue` imports no state module any more — the three arrive through
 * `install-setup.ts::loadInstallState`, which the `#install` band calls. A server render runs no
 * `onMounted`, so the harness does what the band does before the render: the dynamic imports resolve
 * to the three mocks above, and every assertion below reads the same refs it always read.
 */
await loadInstallState();

type Props = Record<string, unknown>;

function reset(): void {
  registry.readySnippet.value = TAG;
  registry.agentRef.value = REF;
  registry.linkPublicKey.value = LINK_PUB;
  brain.activateFacts.value = { signedIn: false, workspaceId: null };
  brain.activateWorkspaceId.value = null;
  brain.activateWorkspaceName.value = "";
  brain.activateChosenName.value = "";
  brain.activateHasConsole.value = true;
  settings.canSaveSiteSettings.value = false;
  settings.siteSettingsManaged.value = false;
  settings.siteSettingsLive.value = null;
  settings.siteSettingsSavedAt.value = null;
  settings.siteSettingsError.value = null;
}

function shown(html: string): string {
  return html
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&amp;/g, "&");
}

async function render(props: Props = {}): Promise<string> {
  return shown(await renderToString(createSSRApp(InstallSetup, props)));
}

/** What is inside the `<code>` of step 3: the string a person would paste, and nothing else. */
function pastedTag(html: string): string {
  return /<code class="select-all"[^>]*>([\s\S]*?)<\/code>/.exec(html)?.[1] ?? "";
}

describe("the tag, with nothing answered", () => {
  it("is there, and the copy button works, the moment the mint has landed", async () => {
    reset();
    const html = await render();
    expect(pastedTag(html)).toBe(TAG);
    expect(html).toContain(INSTALL_COPY.ready);
    // The one disabled state this band has ever had is "no mint yet", and this is not it.
    expect(html).not.toContain("cursor-not-allowed");
    expect(html).not.toContain("disabled");
  });

  it("holds the copy back, and says why, while the mint is still running", async () => {
    reset();
    registry.readySnippet.value = "";
    const html = await render();
    expect(html).toContain(INSTALL_COPY.minting);
    expect(html).toContain("cursor-not-allowed");
    expect(html).toContain("disabled");
    // Never a copyable placeholder: `ia_….js` is not a ref any loader will take.
    expect(pastedTag(html)).toContain("ia_…");
  });

  it("offers no file to download until somebody has answered something", async () => {
    reset();
    expect(filledInstallSettings(defaultInstallSettings())).toBe(false);
    expect(await render()).not.toContain(INSTALL_COPY.download);
    const answered = await render({ initial: { name: "Studio Vela" } });
    expect(answered).toContain(INSTALL_COPY.download);
    expect(answered).toContain(WELL_KNOWN_PATH);
  });

  it("draws all three steps, and every one of them is collapsible", async () => {
    reset();
    const html = await render();
    for (const title of [INSTALL_COPY.stepOneTitle, INSTALL_COPY.stepTwoTitle, INSTALL_COPY.stepThreeTitle]) {
      expect(html).toContain(title);
    }
    // Open from the first frame, all three: `aria-expanded="true"` three times over.
    expect(html.match(/aria-expanded="true"/g)).toHaveLength(3);
  });
});

describe("what step 1 writes into the site file", () => {
  it("with nothing answered, is the free version: every fallback, and no crawl root", () => {
    const config = installSiteFile(defaultInstallSettings());
    expect(config.intro).toEqual({ name: "00 Mini", line: "Ask me anything about this site." });
    expect(config.appearance.launcherLabel).toBe("Ask");
    expect(config.language).toBe("auto");
    expect(config.includes).toEqual([]);
    // The two file capabilities stay off, which is what `DEFAULT_CAPABILITIES` means by simplest.
    expect(config.capabilities.documents).toBe(false);
    expect(config.capabilities.memory).toBe(false);
    expect(config.triggers).toEqual([]);
    // Nothing minted, nothing claimed: a file with no ref is still a valid file.
    expect(config.ref).toBeUndefined();
    expect(config.linkPub).toBeUndefined();
  });

  it("carries each answer into its own field, and this browser's two public ids", () => {
    const config = installSiteFile(
      {
        name: "Studio Vela",
        line: "Ask about sittings, prices, or how to book.",
        launcherLabel: "Ask us",
        language: "pt",
        siteUrl: "https://studio-vela.com/shop/",
      },
      { ref: REF, linkPub: LINK_PUB },
    );
    expect(config.intro).toEqual({
      name: "Studio Vela",
      line: "Ask about sittings, prices, or how to book.",
    });
    expect(config.appearance.launcherLabel).toBe("Ask us");
    expect(config.language).toBe("pt");
    expect(config.includes).toEqual(["/shop"]);
    expect(config.ref).toBe(REF);
    expect(config.linkPub).toBe(LINK_PUB);
  });

  it("derives the crawl root from the address, and refuses an address it cannot read", () => {
    expect(includesFor("https://example.com")).toEqual(["/"]);
    expect(includesFor("https://example.com/")).toEqual(["/"]);
    expect(includesFor("example.com/shop")).toEqual(["/shop"]);
    expect(includesFor("https://example.com/shop/summer/")).toEqual(["/shop/summer"]);
    expect(includesFor("http://localhost:5173/demo")).toEqual(["/demo"]);
    expect(includesFor("")).toEqual([]);
    expect(includesFor("   ")).toEqual([]);
    expect(includesFor("not a url")).toEqual([]);
    // A host with no dot is a typo, not a website; a scheme that is not the web is not one either.
    expect(includesFor("shop")).toEqual([]);
    expect(includesFor("javascript:alert(1)")).toEqual([]);
    expect(includesFor("ftp://example.com/pub")).toEqual([]);
  });

  it("uses the address to suggest the line, and only when nobody typed one", () => {
    expect(siteHostOf("https://www.example.com/x")).toBe("example.com");
    expect(introLineFor("https://www.example.com")).toBe("Ask me anything about example.com.");
    expect(introLineFor("")).toBe("");
    expect(installSiteFile({ ...defaultInstallSettings(), siteUrl: "example.com" }).intro.line).toBe(
      "Ask me anything about example.com.",
    );
    expect(
      installSiteFile({ ...defaultInstallSettings(), siteUrl: "example.com", line: "Mine." }).intro.line,
    ).toBe("Mine.");
  });

  it("is written as a file: pretty JSON, one trailing newline, and it parses back", () => {
    const text = installSiteFileText({ ...defaultInstallSettings(), name: "Vela" }, { ref: REF });
    expect(text.endsWith("\n")).toBe(true);
    expect(text).toContain('\n  "intro": {');
    expect((JSON.parse(text) as { intro: { name: string } }).intro.name).toBe("Vela");
  });
});

describe("step 2, the promotion", () => {
  it("offers the sign-in while nothing is connected", async () => {
    reset();
    const html = await render();
    expect(html).toContain(INSTALL_COPY.connect);
    expect(html).toContain(INSTALL_COPY.notNow);
    // `connectedTo` is a prefix of the offer card's own heading, so the line that only a LINKED
    // browser draws is the one this looks for.
    expect(html).not.toContain(INSTALL_COPY.brainInUse);
  });

  it("names the workspace and the brain once there is one", async () => {
    reset();
    brain.activateFacts.value = { signedIn: true, workspaceId: "cid_1" };
    brain.activateWorkspaceName.value = "Vela's agents";
    brain.activateChosenName.value = "Claude Opus 5";
    const html = await render();
    expect(html).toContain(INSTALL_COPY.connectedTo);
    expect(html).toContain("Vela's agents");
    expect(html).toContain(INSTALL_COPY.brainInUse);
    expect(html).toContain("Claude Opus 5");
    expect(html).not.toContain(INSTALL_COPY.connect);
  });

  it("says so rather than drawing a button with nowhere to go", async () => {
    reset();
    brain.activateHasConsole.value = false;
    const html = await render();
    expect(html).toContain(INSTALL_COPY.noConsole);
    expect(html).not.toContain(INSTALL_COPY.connect);
  });

  it("states both halves of the offer, and names no price", async () => {
    reset();
    const html = await render();
    for (const line of [...INSTALL_FREE, ...INSTALL_CONNECTED]) expect(html).toContain(line);
    expect(html).toContain(INSTALL_COPY.freeTitle);
    expect(html).toContain(INSTALL_COPY.connectedTitle);
    // The terms are the console's page, linked, and no figure is written on this side.
    expect(html).toContain(INSTALL_COPY.termsLink);
    expect(html).toMatch(/href="https:\/\/console\.overblast\.app\/features"/);
    expect(html).not.toMatch(/[$€£]\s?\d/);
  });

  it("recommends the brain the shipped floor marks, read and not typed", async () => {
    reset();
    expect(recommendedBrainName()).toBe("Claude Opus 5");
    expect(await render()).toContain(`${INSTALL_COPY.recommendedLabel}: Claude Opus 5`);
  });
});

describe("the settings and the tag", () => {
  it("never meet: the same string is copied whatever was answered", async () => {
    reset();
    const bare = await render();
    const dressed = await render({
      initial: {
        name: "Studio Vela",
        line: "Ask about sittings.",
        launcherLabel: "Ask us",
        language: "pt",
        siteUrl: "https://studio-vela.com/shop",
      },
    });
    expect(pastedTag(dressed)).toBe(pastedTag(bare));
    expect(pastedTag(dressed)).toBe(TAG);
    // And nothing anybody answered is anywhere near the tag: it lives in the file, which is the
    // whole reason the file exists.
    for (const answer of ["Studio Vela", "Ask us", "studio-vela.com"]) {
      expect(pastedTag(dressed)).not.toContain(answer);
    }
  });
});

/**
 * ── THE SAVE ──────────────────────
 *
 * What is pinned here is WHICH OF THE TWO OFFERS a person gets, because that is the half of the
 * decision this component owns. Which door a save then goes through, and what happens to the
 * published knowledge on the way, is `site-settings.test.ts`.
 */
describe("saving the settings", () => {
  it("offers the save when there is a door, with the download still under it", async () => {
    reset();
    settings.canSaveSiteSettings.value = true;
    const html = await render({ initial: { name: "Studio Vela" } });
    expect(html).toContain(INSTALL_COPY.save);
    expect(html).toContain(INSTALL_COPY.savedWhere);
    // The fallback never goes away: it is what a browser that cannot sign, and every free install,
    // still has.
    expect(html).toContain(INSTALL_COPY.download);
    expect(html).not.toContain(INSTALL_COPY.saveWhyNot);
  });

  it("says so once it has saved, rather than offering the same button again", async () => {
    reset();
    settings.canSaveSiteSettings.value = true;
    settings.siteSettingsSavedAt.value = "2026-09-18T10:00:00.000Z";
    const html = await render({ initial: { name: "Studio Vela" } });
    expect(html).toContain(INSTALL_COPY.saved);
  });

  it("offers the download alone, with one sentence saying why, when there is no door", async () => {
    reset();
    const html = await render({ initial: { name: "Studio Vela" } });
    expect(html).toContain(INSTALL_COPY.saveWhyNot);
    expect(html).toContain(INSTALL_COPY.download);
    expect(html).not.toContain(INSTALL_COPY.save);
  });

  it("shows the worker's own sentence when a save was refused", async () => {
    reset();
    settings.canSaveSiteSettings.value = true;
    settings.siteSettingsError.value = "not_claimed";
    expect(await render({ initial: { name: "Studio Vela" } })).toContain("not_claimed");
  });
});

describe("managed in the workspace", () => {
  const LIVE = {
    intro: { name: "Studio Vela" },
    appearance: { avatar: { kind: "bloub", shape: "cloud", color: "vert" }, launcher: "face", position: "bottom-left" },
    tools: { crawl: false },
  };

  it("shows the settings in force read-only, with the link to the workspace's Settings", async () => {
    reset();
    settings.canSaveSiteSettings.value = true;
    settings.siteSettingsManaged.value = true;
    settings.siteSettingsLive.value = LIVE;
    const html = await render();
    expect(html).toContain(INSTALL_COPY.managedTitle);
    expect(html).toContain('data-managed="workspace"');
    expect(html).toContain("Bloub, cloud, vert");
    expect(html).toContain("Face only");
    expect(html).toContain("Bottom left");
    expect(html).toContain("Local AI offer");
    expect(html).toContain(`${"https://console.overblast.app"}/settings#website-chat`);
    // No box to type in, no save, no site file: the workspace's document is what the widget reads.
    expect(html).not.toContain(INSTALL_COPY.nameLabel);
    expect(html).not.toContain(INSTALL_COPY.save);
    expect(html).not.toContain(INSTALL_COPY.download);
    expect(html).toContain(INSTALL_COPY.managedFile);
    // The tag is still the tag.
    expect(pastedTag(html)).toBe(TAG);
  });

  it("works as it always did when no workspace document is in force", async () => {
    reset();
    settings.canSaveSiteSettings.value = true;
    const html = await render({ initial: { name: "Studio Vela" } });
    expect(html).not.toContain(INSTALL_COPY.managedTitle);
    expect(html).toContain(INSTALL_COPY.nameLabel);
    expect(html).toContain(INSTALL_COPY.save);
  });
});

describe("before the band has loaded the state (2026-09-25)", () => {
  it("draws the placeholder with the copy held back, the offer to connect, and no save door", async () => {
    reset();
    resetInstallState();
    try {
      const html = await render({ initial: { name: "Studio Vela" } });
      expect(pastedTag(html)).toContain("ia_…");
      expect(html).toContain(INSTALL_COPY.minting);
      expect(html).toContain("disabled");
      expect(html).toContain(INSTALL_COPY.saveWhyNot);
      expect(html).not.toContain(INSTALL_COPY.brainInUse);
    } finally {
      await loadInstallState();
    }
  });

  it("then reads the very refs it always read, once they arrive", async () => {
    reset();
    resetInstallState();
    const state = await loadInstallState();
    expect(installState.value).toBe(state);
    expect(state.registry.readySnippet.value).toBe(TAG);
    expect(pastedTag(await render())).toBe(TAG);
  });

  it("loads the three modules once a page, however many callers ask", async () => {
    resetInstallState();
    const [a, b] = await Promise.all([loadInstallState(), loadInstallState()]);
    expect(a).toBe(b);
  });

  it("falls back to the same console rule the activation state uses", () => {
    const vue = readFileSync(new URL("../src/landing/InstallSetup.vue", import.meta.url), "utf8");
    const state = readFileSync(new URL("../src/state/activate-brain.ts", import.meta.url), "utf8");
    expect(state).toContain('export const activateHasConsole = computed(() => consoleOrigin() !== "");');
    expect(vue).toContain('activate.value?.activateHasConsole.value ?? consoleOrigin() !== ""');
  });
});
