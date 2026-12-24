/**
 * "WORKS WITH ANY WEBSITE" — the eleven platforms, their marks, and the trademark line.
 *
 * WHAT WOULD BREAK QUIETLY, and is therefore pinned here:
 *
 */
import { describe, expect, it } from "vitest";
import { createSSRApp } from "vue";
import { renderToString } from "vue/server-renderer";
import ProvidersStrip from "../src/landing/ProvidersStrip.vue";
import InstallPane from "../src/demo/InstallPane.vue";
import { PROVIDERS, PROVIDERS_DISCLAIMER, PROVIDERS_MARKS_CREDIT } from "../src/landing/providers.js";

async function render(component: unknown, props: Record<string, unknown> = {}): Promise<string> {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  return await renderToString(createSSRApp(component as any, props));
}

/**
 * Two hints name `</body>`, which is the whole point of them — and which Vue escapes on the way out,
 * as it must: a hint interpolated raw would close the document it is describing. So the assertions
 * look for what a browser will actually receive.
 */
function escaped(text: string): string {
  return text.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
}

describe("the provider list", () => {
  it("is the twelve rows the brief asks for, ending on the one that is not a brand", () => {
    expect(PROVIDERS).toHaveLength(12);
    expect(PROVIDERS.map((p) => p.name)).toEqual([
      "WordPress",
      "Wix",
      "Squarespace",
      "Shopify",
      "Webflow",
      "Framer",
      "Ghost",
      "HubSpot",
      "Weebly",
      "Joomla",
      "Drupal",
      "Any HTML page",
    ]);
  });

  it("gives every provider a mark that will actually draw, and a viewBox to draw it in", () => {
    for (const p of PROVIDERS) {
      expect(p.path.length, p.name).toBeGreaterThan(20);
      // A real path starts on a move. A `d` that does not is a `d` that was mangled on the way in.
      expect(p.path.trimStart()[0]?.toLowerCase(), p.name).toBe("m");
      expect(p.box, p.name).toMatch(/^0 0 \d+ \d+$/);
    }
  });

  it("gives every provider the one line a reader came for: where the box is", () => {
    for (const p of PROVIDERS) {
      expect(p.hint.length, p.name).toBeGreaterThan(12);
      // DESIGN.md, "Voice".
      expect(p.hint, p.name).not.toContain("!");
      expect(p.hint.trim().endsWith("."), p.name).toBe(true);
    }
  });

  it("keeps slugs unique, because both surfaces key their row on one", () => {
    const slugs = PROVIDERS.map((p) => p.slug);
    expect(new Set(slugs).size).toBe(slugs.length);
  });

  /**
   * The four words, where the platform's own help page says them. `providers.ts` records the URL for
   * every one; what this holds is that a `paid` row and its hint cannot disagree — a row flagged
   * paid whose hint says nothing is a reader on a free plan pasting a tag that will never load.
   */
  it("says 'requires a paid plan' in the hint of every row flagged paid, and only those", () => {
    for (const p of PROVIDERS) {
      expect(p.hint.includes("Requires a paid plan."), p.name).toBe(!!p.paid);
    }
    expect(PROVIDERS.filter((p) => p.paid).map((p) => p.name)).toEqual(["Wix", "Squarespace", "Webflow"]);
  });

  it("names every trademark it shows, and says what 00 Mini is not", () => {
    for (const p of PROVIDERS) {
      if (p.slug === "any-html") continue;
      expect(PROVIDERS_DISCLAIMER, p.name).toContain(p.name);
    }
    expect(PROVIDERS_DISCLAIMER).toContain("not affiliated with, sponsored by or endorsed by");
  });

  /** CC0 asks for nothing; CC BY 4.0 asks for this, and one of the twelve marks is CC BY. */
  it("credits the icon sets, because one of them is not public domain", () => {
    expect(PROVIDERS_MARKS_CREDIT).toContain("Simple Icons");
    expect(PROVIDERS_MARKS_CREDIT).toContain("CC0");
    expect(PROVIDERS_MARKS_CREDIT).toContain("Font Awesome");
    expect(PROVIDERS_MARKS_CREDIT).toContain("CC BY 4.0");
  });
});

describe("ProvidersStrip", () => {
  it("draws all twelve, each with its name and its hint", async () => {
    const html = await render(ProvidersStrip);
    for (const p of PROVIDERS) {
      expect(html, p.name).toContain(`>${p.name}</span>`);
      expect(html, p.name).toContain(p.path);
      expect(html, p.name).toContain(escaped(p.hint));
    }
    expect(html.match(/class="providers-item[^"]*"/g) ?? []).toHaveLength(12);
  });

  it("leads with the heading and the sentence, and closes on the disclaimer", async () => {
    const html = await render(ProvidersStrip);
    expect(html).toContain("Works with any website.");
    expect(html).toContain("One script tag, pasted once. No plugin, no build step.");
    expect(html).toContain(PROVIDERS_DISCLAIMER);
  });

  it("builds the paid-plan note from the data rather than naming platforms by hand", async () => {
    const html = await render(ProvidersStrip);
    for (const p of PROVIDERS.filter((x) => x.paid)) expect(html, p.name).toContain(p.name);
    expect(html).toContain("Custom code needs a paid plan on Wix, Squarespace, Webflow");
  });

  it("is keyboard reachable: every mark is a button, and the marks themselves are decoration", async () => {
    const html = await render(ProvidersStrip);
    expect(html.match(/<button/g) ?? []).toHaveLength(12);
    // The name is right under the mark in text; a screen reader reading it twice learns nothing.
    expect(html.match(/aria-hidden="true"[^>]*>\s*<path/g)?.length ?? 0).toBeGreaterThan(0);
    // The hint reaches assistive tech from the button itself, not only from the shared slot.
    expect(html).toContain('class="providers-sr"');
    expect(html).toContain('title="Settings → Code injection → Site Footer."');
  });

  it("takes the four sentences as props, which is how /demo shows them translated", async () => {
    const html = await render(ProvidersStrip, {
      heading: "Funciona com qualquer site.",
      sentence: "Uma tag de script, colada uma vez.",
      planNote: "Wix pede um plano pago.",
      disclaimer: "Marcas registadas dos respetivos donos.",
    });
    expect(html).toContain("Funciona com qualquer site.");
    expect(html).toContain("Uma tag de script, colada uma vez.");
    expect(html).toContain("Wix pede um plano pago.");
    expect(html).toContain("Marcas registadas dos respetivos donos.");
    expect(html).not.toContain(PROVIDERS_DISCLAIMER);
    // The hints are NOT props: a menu path is the dashboard's own English (`ProvidersStrip.vue`).
    expect(html).toContain("Settings → SEO → Footer Code.");
  });
});

describe("the demo's Install slide-over", () => {
  it("ends on the same strip, with the same disclaimer", async () => {
    const html = await render(InstallPane);
    expect(html).toContain("Works with any website.");
    expect(html).toContain(PROVIDERS_DISCLAIMER);
    expect(html.match(/class="providers-item[^"]*"/g) ?? []).toHaveLength(12);
  });

  it("still hands over the tag above it, and the strip did not displace the three steps", async () => {
    const html = await render(InstallPane);
    // The placeholder and the disabled button: the mint happens `onMounted`, which SSR never runs,
    // so this is the pane's own cold state rather than a regression.
    expect(html).toContain("/e/ia_");
    expect(html).toContain("Minting your tag…");
    expect(html).toContain("Copy the line above.");
    // The strip is UNDER the steps, which is where a "will it work on mine?" answer belongs.
    expect(html.indexOf("Copy the line above.")).toBeLessThan(html.indexOf("Works with any website."));
  });
});
