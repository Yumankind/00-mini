/**
 * INTER, ALWAYS.
 *
 * The chat's body and headings are Inter, self-hosted from OUR origin (the Mini site that serves `e.js`),
 * registered once in the host document under a family no page has ("Mini Inter"), `font-display: swap`,
 * latin plus latin-ext. Never Google Fonts, never the branding's font. The files are the chat links'
 * own woff2, byte for byte; the font is fetched, never bundled.
 */
import { createHash } from "node:crypto";
import { existsSync, readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { LATIN_EXT_RANGE, MINI_FONT_FAMILY, MINI_FONT_STACK, fontFaceCss, registerMiniFont } from "../../embed/src/panel/font.js";
import { miniChrome } from "../../embed/src/panel/chrome.js";
import { defaultAppearance } from "../../embed/src/site-config.js";
import { MINI_CORE_CSS } from "../../src/mini/mini-css.js";

const FONTS = new URL("../../public/fonts/", import.meta.url);
const SHA256: Record<string, string> = {
  "inter-latin-wght-normal.woff2": "3100e775e8616cd2611beecfa23a4263d7037586789b43f035236a2e6fbd4c62",
  "inter-latin-ext-wght-normal.woff2": "34b9c504cab7a73e37b746343a449132e56cf7b5481af2cb81dc74dcff25c956",
  "inter-LICENSE.txt": "3b0a5fca3d17942cde889069889dedbbbd075e9b599968c82a95f4d944e9b345",
};

describe("the faces", () => {
  it("are the chat links' own files, served from the Mini site's public folder", () => {
    for (const [file, sha] of Object.entries(SHA256)) {
      const bytes = readFileSync(new URL(file, FONTS));
      expect(createHash("sha256").update(bytes).digest("hex"), file).toBe(sha);
    }
    expect(readFileSync(new URL("inter-latin-wght-normal.woff2", FONTS)).subarray(0, 4).toString("latin1")).toBe("wOF2");
  });

  it("are declared from our origin, swap, both subsets, and nothing from Google", () => {
    const css = fontFaceCss("https://mini.0-0.chat");
    expect(css.match(/@font-face/g)).toHaveLength(2);
    expect(css).toContain(`font-family:"${MINI_FONT_FAMILY}"`);
    expect(css).toContain("font-weight:100 900");
    expect(css.match(/font-display:swap/g)).toHaveLength(2);
    expect(css).toContain('src:url(https://mini.0-0.chat/fonts/inter-latin-wght-normal.woff2) format("woff2")');
    expect(css).toContain('src:url(https://mini.0-0.chat/fonts/inter-latin-ext-wght-normal.woff2) format("woff2")');
    // latin-ext is declared LAST, with its range, so it is tried first and fetched only when needed.
    expect(css.indexOf("latin-ext")).toBeGreaterThan(css.indexOf("inter-latin-wght"));
    expect(css.endsWith(`unicode-range:${LATIN_EXT_RANGE}}`)).toBe(true);
    expect(css).not.toMatch(/googleapis|gstatic/);
    expect(MINI_FONT_FAMILY).not.toBe("Inter");
  });

  it("go into the host document once, however many times the panel is built", () => {
    const appended: Array<{ attrs: Record<string, string>; textContent: string }> = [];
    const doc = {
      querySelector: (sel: string) => (sel === "style[data-mini-font]" && appended.length ? appended[0] : null),
      createElement: () => {
        const node = { attrs: {} as Record<string, string>, textContent: "", setAttribute(k: string, v: string) { node.attrs[k] = v; } };
        return node;
      },
      head: { append: (n: (typeof appended)[number]) => void appended.push(n) },
      documentElement: null,
    } as unknown as Document;
    registerMiniFont(doc, "https://mini.0-0.chat");
    registerMiniFont(doc, "https://mini.0-0.chat");
    expect(appended).toHaveLength(1);
    expect(appended[0]!.attrs["data-mini-font"]).toBe("");
    expect(appended[0]!.textContent).toBe(fontFaceCss("https://mini.0-0.chat"));
  });
});

describe("the panel wears it", () => {
  it("sets --mini-font on .mini for every look, and the stylesheet reads nothing else", () => {
    expect(miniChrome(defaultAppearance()).vars["--mini-font"]).toBe(MINI_FONT_STACK);
    expect(MINI_FONT_STACK.startsWith(`"${MINI_FONT_FAMILY}",`)).toBe(true);
    // Body and headings alike go through the one variable.
    expect(MINI_CORE_CSS).toMatch(/\.mini-title \{ font: 600 13px\/1\.3 var\(--mini-font\)/);
    expect(MINI_CORE_CSS).not.toMatch(/font-family:\s*["']?Inter/);
  });

  it("registers it when the panel is built, from the origin e.js came from", () => {
    const panel = readFileSync(new URL("../../embed/src/panel/panel.ts", import.meta.url), "utf8");
    expect(panel).toContain("registerMiniFont(document, deps.productHost);");
  });

  it("is fetched, never bundled: no font bytes in e.js", () => {
    const built = new URL("../../dist/embed/e.js", import.meta.url);
    if (!existsSync(built)) return; // no build here: the build script's own check runs on the real one
    const text = readFileSync(built, "utf8");
    expect(text).not.toContain("wOF2");
    expect(text).not.toContain("data:font");
    expect(text).toContain("/fonts/inter-");
  });
});
