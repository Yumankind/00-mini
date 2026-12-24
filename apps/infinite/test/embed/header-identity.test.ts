/**
 * THE HEADER'S ONE PICTURE: the face, the
 * brand's logo or the brand's name, never two. The rule is the worker's, applied again here for the
 * carriers the worker did not resolve, and to whatever an envelope claims.
 */
import { describe, expect, it } from "vitest";
import { FACE_HEADER, readHeaderEnvelope, resolveHeader, wordmarkFont } from "../../embed/src/header-identity.js";
import { validateSiteConfig } from "../../embed/src/site-config.js";

const LOGO = "https://cdn.example/logo.png";

describe("resolveHeader", () => {
  it("absent, null or unknown is the face", () => {
    for (const asked of [undefined, null, "banner", 3]) {
      expect(resolveHeader(asked, { logoUrl: LOGO, name: "Acme" }).identity).toBe("face");
    }
  });

  it("draws the logo only when there is an https one, and the name only when there is one", () => {
    expect(resolveHeader("logo", { logoUrl: LOGO, name: "Acme" })).toEqual({ identity: "logo", logoUrl: LOGO, name: "Acme" });
    expect(resolveHeader("logo", { logoUrl: "http://cdn.example/logo.png", name: "Acme" }).identity).toBe("face");
    expect(resolveHeader("logo", { logoUrl: "javascript:alert(1)" }).identity).toBe("face");
    expect(resolveHeader("logo", {}).identity).toBe("face");
    expect(resolveHeader("name", { name: "  Acme Pizza  " })).toEqual({ identity: "name", logoUrl: null, name: "Acme Pizza" });
    expect(resolveHeader("name", { name: "   " }).identity).toBe("face");
    expect(resolveHeader("name", { name: "x".repeat(300) }).name).toHaveLength(120);
  });
});

describe("readHeaderEnvelope (the worker's resolved answer, checked again)", () => {
  it("reads what the worker sent, by the same rule", () => {
    expect(readHeaderEnvelope({ identity: "logo", logoUrl: LOGO, name: "Acme" })).toEqual({ identity: "logo", logoUrl: LOGO, name: "Acme" });
    expect(readHeaderEnvelope({ identity: "name", logoUrl: null, name: "Acme" })?.identity).toBe("name");
    expect(readHeaderEnvelope({ identity: "face", logoUrl: null, name: null })).toEqual(FACE_HEADER);
  });
  it("never draws a logo the envelope cannot back; an unknown identity is the face; no envelope is no answer", () => {
    expect(readHeaderEnvelope({ identity: "logo", logoUrl: "http://plain.example/x.png", name: "Acme" })?.identity).toBe("face");
    expect(readHeaderEnvelope({ identity: "banner", logoUrl: LOGO })).toEqual({ identity: "face", logoUrl: LOGO, name: null });
    for (const raw of [undefined, null, "logo", [], 7]) expect(readHeaderEnvelope(raw)).toBeNull();
  });
});

describe("the site document keeps the choice as given", () => {
  it("a logo chosen before there is a logo stays `logo` (resolved only where it is drawn)", () => {
    const { config, notes } = validateSiteConfig({ header: { identity: "logo" } });
    expect(notes).toEqual([]);
    expect(config.header).toEqual({ identity: "logo" });
    expect(resolveHeader(config.header?.identity, { logoUrl: null, name: "Acme" }).identity).toBe("face");
  });
  it("null, or a header that is not an object, is no choice: the face stands", () => {
    expect(validateSiteConfig({ header: { identity: null } }).config.header).toBeUndefined();
    expect(validateSiteConfig({ header: "logo" }).config.header).toBeUndefined();
    expect(validateSiteConfig({ header: { identity: "banner" } }).notes).toContain("header.identity is unknown");
  });
});

describe("wordmarkFont: the brand's family as a first choice, never anything else", () => {
  it("passes a family name and refuses anything that could break out of the declaration", () => {
    expect(wordmarkFont("Playfair Display")).toBe("Playfair Display");
    for (const bad of ['Inter"; color: red', "x;y", "a".repeat(81), "", "  ", null, 12]) expect(wordmarkFont(bad)).toBeNull();
  });
});
