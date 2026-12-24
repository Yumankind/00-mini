/**
 * The door is faked here rather than the wire, because what can break is the SEQUENCE and not the
 * fetch: a save that replaced somebody's published persona, a save made over a bundle nobody could
 * read, a document that came back and did not reach the form. Each of those is a `describe`.
 */
import { describe, expect, it } from "vitest";
import { buildSiteConfig, defaultAnswers, siteFileText } from "../embed/src/panel/setup-model.js";
import { parsePublicBundle } from "../embed/src/registry/bundle.js";
import {
  BUNDLE_SITE_FILE,
  bundleBytesWith,
  publishedFiles,
  publishedSiteConfig,
  readPublishedSiteConfig,
  saveSiteConfig,
  type BundleDoor,
} from "../src/registry/site-settings.js";
import { defaultInstallSettings, installSiteFile, settingsFromSiteConfig } from "../src/landing/install-setup.js";

const REF = "ia_bvkxt5m_654v74m3eqcn";

function configFor(name: string, line = "Ask me anything."): ReturnType<typeof buildSiteConfig> {
  const answers = defaultAnswers("https://shop.example");
  answers.introName = name;
  answers.introLine = line;
  answers.launcherLabel = "Ask us";
  answers.language = "pt";
  return buildSiteConfig(answers, REF);
}

/** A published bundle with one knowledge file in it, as `public-bundle.ts` writes one. */
function publishedBundle(files: { path: string; text: string }[]): Uint8Array {
  return new TextEncoder().encode(
    JSON.stringify({ version: 1, ref: REF, publishedAt: "2026-09-01T00:00:00.000Z", files }),
  );
}

interface Fake extends BundleDoor {
  written: Uint8Array[];
}

function fakeDoor(bytes: Uint8Array | null, over: Partial<BundleDoor> = {}): Fake {
  const written: Uint8Array[] = [];
  return {
    written,
    read: over.read ?? (async () => ({ ok: true as const, bytes })),
    write:
      over.write ??
      (async (next: Uint8Array) => {
        written.push(next);
        return { ok: true as const };
      }),
  };
}

describe("saving the settings into the bundle", () => {
  it("keeps every knowledge file that is already published", async () => {
    const door = fakeDoor(publishedBundle([{ path: "PERSONA.md", text: "# Who I am" }]));
    const outcome = await saveSiteConfig(door, configFor("Shop guide"), { ref: REF, now: new Date(0) });

    expect(outcome.ok).toBe(true);
    const sent = parsePublicBundle(door.written[0]!);
    expect(sent.files["PERSONA.md"]).toBe("# Who I am");
    expect((sent.siteFile as { intro: { name: string } }).intro.name).toBe("Shop guide");
  });

  it("replaces an older settings document rather than publishing two of them", async () => {
    const door = fakeDoor(
      publishedBundle([
        { path: "PERSONA.md", text: "# Who I am" },
        { path: BUNDLE_SITE_FILE, text: siteFileText(configFor("Old name")) },
      ]),
    );
    await saveSiteConfig(door, configFor("New name"), { ref: REF });

    const document = JSON.parse(new TextDecoder().decode(door.written[0]!)) as { files: { path: string }[] };
    expect(document.files.filter((file) => file.path === BUNDLE_SITE_FILE)).toHaveLength(1);
    expect(publishedSiteConfig(door.written[0]!)).toMatchObject({ intro: { name: "New name" } });
  });

  it("refuses rather than overwriting a bundle it could not read", async () => {
    const door = fakeDoor(null, { read: async () => ({ ok: false as const, message: "the registry answered 503" }) });
    const outcome = await saveSiteConfig(door, configFor("Shop guide"), { ref: REF });

    expect(outcome).toMatchObject({ ok: false, code: "unreadable", message: "the registry answered 503" });
    expect(door.written).toHaveLength(0);
  });

  it("refuses by name when the settings and the knowledge do not fit", async () => {
    const door = fakeDoor(publishedBundle([{ path: "faq.md", text: "x".repeat(400) }]));
    const outcome = await saveSiteConfig(door, configFor("Shop guide"), { ref: REF, maxBytes: 300 });

    expect(outcome).toMatchObject({ ok: false, code: "too_large" });
    expect(door.written).toHaveLength(0);
  });

  it("carries the worker's own sentence when the PUT is refused", async () => {
    const door = fakeDoor(null, { write: async () => ({ ok: false as const, message: "stale_signature" }) });
    expect(await saveSiteConfig(door, configFor("Shop guide"), { ref: REF })).toMatchObject({
      ok: false,
      code: "refused",
      message: "stale_signature",
    });
  });

  it("publishes into an empty bundle for an agent that has published nothing", async () => {
    const door = fakeDoor(null);
    await saveSiteConfig(door, configFor("Shop guide"), { ref: REF });
    expect(publishedFiles(door.written[0]!)).toEqual([]);
    expect(publishedSiteConfig(door.written[0]!)).not.toBeNull();
  });

  it("stamps the bundle with this browser's own ref", () => {
    const bytes = bundleBytesWith([], configFor("Shop guide"), { ref: REF, now: new Date(0) });
    expect(parsePublicBundle(bytes).ref).toBe(REF);
  });
});

describe("reading what is live back into the form", () => {
  it("hands the published document back", async () => {
    const door = fakeDoor(publishedBundle([{ path: BUNDLE_SITE_FILE, text: siteFileText(configFor("Shop guide")) }]));
    expect(await readPublishedSiteConfig(door)).toMatchObject({ intro: { name: "Shop guide" } });
  });

  it("answers null for a bundle it could not read, so nothing is shown as being in force", async () => {
    const door = fakeDoor(null, { read: async () => ({ ok: false as const, message: "unreachable" }) });
    expect(await readPublishedSiteConfig(door)).toBeNull();
    expect(publishedSiteConfig(new TextEncoder().encode("<html>nope</html>"))).toBeNull();
  });

  it("fills the four fields the document carries, through the loader's own validator", () => {
    const saved = settingsFromSiteConfig(installSiteFile({ ...defaultInstallSettings(), name: "Shop guide", launcherLabel: "Ask us", language: "pt" }));
    expect(saved).toMatchObject({ name: "Shop guide", launcherLabel: "Ask us", language: "pt" });
  });

  it("shows a published fallback, because that is what the website is serving", () => {
    // Everything unanswered still publishes a document (`INSTALL_FALLBACK` fills it), and what that
    // site is serving today is exactly those words. The form says so rather than opening blank.
    expect(settingsFromSiteConfig(installSiteFile(defaultInstallSettings()))).toMatchObject({ name: "00 Mini" });
  });

  it("says nothing at all for something that is not a settings document", () => {
    expect(settingsFromSiteConfig(null)).toBeNull();
    expect(settingsFromSiteConfig("not a document")).toBeNull();
    expect(settingsFromSiteConfig({})).toBeNull();
  });
});
