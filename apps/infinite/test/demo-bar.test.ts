/**
 * THE DEMO BAR IS ON EVERY PAGE OF BOTH DEMO WEBSITES, AND IT IS ONE ROW.
 *
 * WHAT COULD BREAK QUIETLY. Each shop is one component with its pages behind a `v-if`, and the bar is
 * a sibling of that switch. Moving it inside would put it on one page and not the others, and nothing
 * would fail. So every page of both shops is RENDERED here and the bar looked for in each.
 *
 * `vue/server-renderer`: `DemoPage`'s wiring is all in `onMounted`, which SSR never runs — right for
 * this question, because the bar is not wiring.
 */
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { createSSRApp } from "vue";
import { renderToString } from "vue/server-renderer";
import DemoPage from "../src/demo/DemoPage.vue";
import { DEMO_ROUTES } from "../src/demo/pages.js";
import { CAFE_ROUTES } from "../src/demo/cafe.js";

async function render(url: string): Promise<string> {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  return await renderToString(createSSRApp(DemoPage as any, { url }));
}

const source = readFileSync(new URL("../src/demo/DemoPage.vue", import.meta.url), "utf8");

describe("the demo bar", () => {
  it("is on every page of both shops, with every control", async () => {
    expect(DEMO_ROUTES).toHaveLength(6);
    expect(CAFE_ROUTES).toHaveLength(3);
    for (const route of [...DEMO_ROUTES, ...CAFE_ROUTES]) {
      const html = await render(route.path);
      expect(html, route.path).toContain('class="demo-bar"');
      expect(html, route.path).toContain("Demo site");
      expect(html, route.path).toContain("You are on a demo website");
      for (const label of ["Back to 00 Mini", "Owner view", "Customise", "Install on your website", "Studio Vela", "Café Mira"]) {
        expect(html, `${route.path} · ${label}`).toContain(label);
      }
    }
  });

  it("says which business is on screen, pressed in the switch", async () => {
    const vela = await render("/demo/sessions");
    expect(vela).toMatch(/<button type="button" aria-pressed="true"><span class="demo-long">Studio Vela/);
    expect(vela).toContain('data-business="vela"');
    const cafe = await render("/demo/cafe/menu");
    expect(cafe).toMatch(/<button type="button" aria-pressed="true"><span class="demo-long">Café Mira/);
    expect(cafe).toContain('data-business="cafe"');
    // And the café page is the café's website, not the studio's.
    expect(cafe).toContain('class="mira"');
    expect(cafe).not.toContain('class="vela"');
  });

  it("is on a path under /demo that is not one of the pages either", async () => {
    const html = await render("/demo/something-else");
    expect(html).toContain('class="demo-bar"');
  });

  it("stays one row on a phone: no wrap, and the secondary doors fold into More", () => {
    const bar = /\.demo-bar \{([^}]*)\}/.exec(source)?.[1] ?? "";
    expect(bar).not.toContain("flex-wrap");
    const phone = source.slice(source.indexOf("@media (max-width: 720px)"));
    expect(phone).toMatch(/\.demo-wide,\s*\n\s*\.demo-long \{\s*display: none;/);
    expect(source).toContain('class="demo-bar-btn demo-narrow demo-bar-more"');
    expect(source).toContain('aria-haspopup="menu"');
    // The menu holds the two doors the row gave up, and the way home.
    const menu = source.slice(source.indexOf('class="demo-bar-menu"'), source.indexOf("</div>", source.indexOf('class="demo-bar-menu"')));
    for (const label of ['t("Owner view")', 't("Customise")', 't("Back to 00 Mini")']) expect(menu).toContain(label);
  });

  it("wears the site's palette, with Install in the Websites product's coral", () => {
    expect(source).toContain('import "../landing/mini-site.css";');
    const lead = /\.demo-bar-btn-lead \{([^}]*)\}/.exec(source)?.[1] ?? "";
    expect(lead).toContain("var(--mini-web)");
    expect(source).not.toContain("#ff6a2a");
  });
});
