/**
 * THE OWNER'S GEAR IS NOT SHOWN ON A WORKSPACE-OWNED APP (website chat P0, 2026-09-25).
 *
 * A workspace's website chat is set up in the workspace (console, phone, Mac), and its snippet carries
 * `appId` with no `linkPub`. Every visitor of such a
 * site used to see an "Owner setup" gear that led to a wizard nobody could save. A 00 Mini's own snippet
 * keeps the gear, because that is how its owner sets it up.
 */
import { readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { decodeDataSite, encodeDataSite, ownerSetupOffered } from "../../embed/src/site-config";

const HERE = dirname(fileURLToPath(import.meta.url));
const panel = readFileSync(resolve(HERE, "../../embed/src/panel/panel.ts"), "utf8");
const loader = readFileSync(resolve(HERE, "../../embed/src/loader.ts"), "utf8");

describe("ownerSetupOffered", () => {
  it("is false for the workspace snippet's data-site: an app id and no link key", () => {
    const attr = encodeDataSite({ version: 1, ref: "ia_abcdefg_abcdefghijkl", appId: "iaa_abcdefghijklmnopqrst" });
    expect(ownerSetupOffered(decodeDataSite(attr))).toBe(false);
  });

  it("is true for a 00 Mini's snippet, with or without an app id beside its link key", () => {
    expect(ownerSetupOffered({ version: 1, linkPub: "k".repeat(43) })).toBe(true);
    expect(ownerSetupOffered({ version: 1, appId: "iaa_x", linkPub: "k".repeat(43) })).toBe(true);
    expect(ownerSetupOffered({ version: 1, intro: { name: "Crumb" } })).toBe(true);
  });

  it("is true with no snippet, or one that is not an object", () => {
    expect(ownerSetupOffered(null)).toBe(true);
    expect(ownerSetupOffered("nonsense")).toBe(true);
    expect(ownerSetupOffered([])).toBe(true);
    expect(ownerSetupOffered({ appId: "" })).toBe(true);
  });
});

describe("the panel and the loader", () => {
  it("builds the header without the gear when ownerSetup is false", () => {
    expect(panel).toContain('el("div", { className: "mini-actions" }, deps.ownerSetup === false ? [close] : [gear, close])');
  });

  it("never says 'the gear sets it up' when there is no gear", () => {
    expect(panel).toContain("let unset = deps.needsSetup && deps.ownerSetup !== false;");
  });

  it("decides it from the snippet (and, since phase 2, the short snippet's app id), and passes it to the panel", () => {
    // Since phase 3 also off for an agent the registry says a workspace owns.
    expect(loader).toContain("const ownerSetup = ownerSetupOffered(snippetSite, srcAppId, resolved.carrier) && !workspaceOwnedConfig(remoteConfig?.config ?? null);");
    expect(loader).toContain('const needsSetup = resolved.carrier === "defaults" && ownerSetup;');
    expect(loader).toMatch(/needsSetup,\n\s+ownerSetup,/);
  });
});
