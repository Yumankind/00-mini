/**
 * CAFÉ MIRA — the demo's second business: a menu, a basket, and an honest line about checkout
 * (2026-09-25; `src/demo/cafe.ts`, `CafeMira.vue`).
 *
 * What the checkout shows must match what the website chat will really support (the website-chat
 * plan: commerce is P3, not built). So the pins are about honesty as much as arithmetic: the basket
 * says paying from the chat is coming and no money moves, and its one action files an order REQUEST.
 */
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { createSSRApp } from "vue";
import { renderToString } from "vue/server-renderer";
import CafeMira from "../src/demo/CafeMira.vue";
import {
  CAFE_KNOWLEDGE_PATH,
  CAFE_ROUTES,
  MAX_EACH,
  MENU,
  MENU_SECTIONS,
  addToBasket,
  basketCount,
  basketLines,
  basketTotal,
  cafeKnowledgeHtml,
  cafeKnowledgeMarkdown,
  cafePageFor,
  euro,
  orderText,
  removeFromBasket,
} from "../src/demo/cafe.js";
import { businessOf } from "../src/demo/pages.js";
import { cafeSiteConfig, demoSiteConfig } from "../src/demo/site-config.js";
import { shopFile } from "../src/demo/site-file.js";
import { validateSiteConfig } from "../embed/src/site-config.js";
import { rejectReason } from "../embed/src/crawl/guards.js";

async function render(url: string): Promise<string> {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  return await renderToString(createSSRApp(CafeMira as any, { url }));
}

describe("the menu and the basket", () => {
  it("prices in integer cents and prints euros", () => {
    expect(euro(320)).toBe("€3.20");
    expect(euro(5)).toBe("€0.05");
    expect(euro(-3)).toBe("€0.00");
    for (const item of MENU) expect(Number.isInteger(item.price), item.id).toBe(true);
  });

  it("adds, removes, caps and totals", () => {
    let b = {};
    b = addToBasket(b, "flat-white");
    b = addToBasket(b, "flat-white");
    b = addToBasket(b, "nata");
    expect(basketCount(b)).toBe(3);
    expect(basketTotal(b)).toBe(2 * 320 + 190);
    b = removeFromBasket(b, "nata");
    expect(basketLines(b).map((l) => l.item.id)).toEqual(["flat-white"]);
    for (let i = 0; i < 20; i++) b = addToBasket(b, "espresso");
    expect(basketLines(b).find((l) => l.item.id === "espresso")!.qty).toBe(MAX_EACH);
    // An id the menu does not have is never added, and never priced.
    expect(addToBasket({}, "caviar")).toEqual({});
    expect(basketTotal({ caviar: 3 } as Record<string, number>)).toBe(0);
  });

  it("writes the order request the café's inbox receives", () => {
    const b = addToBasket(addToBasket({}, "flat-white"), "brownie");
    expect(orderText(b)).toBe("Order request: 1 × Flat white (€3.20), 1 × Almond brownie (€4.00). Total €7.20.");
  });
});

describe("the café's website", () => {
  it("routes its three pages, and belongs to the café business", () => {
    expect(CAFE_ROUTES.map((r) => r.path)).toEqual(["/demo/cafe", "/demo/cafe/menu", "/demo/cafe/visit"]);
    for (const r of CAFE_ROUTES) {
      expect(cafePageFor(r.path).id).toBe(r.id);
      expect(businessOf(r.path)).toBe("cafe");
    }
    expect(businessOf("/demo")).toBe("vela");
    expect(businessOf("/demo/cafeteria")).toBe("vela");
  });

  it("renders every dish with its price and an Add button on the menu", async () => {
    const html = await render("/demo/cafe/menu");
    for (const section of MENU_SECTIONS) expect(html).toContain(section);
    for (const item of MENU) {
      expect(html, item.id).toContain(item.name);
      expect(html, item.id).toContain(euro(item.price));
      expect(html, item.id).toContain(`id="dish-${item.id}"`);
    }
    expect((html.match(/class="mira-add"/g) ?? []).length).toBe(MENU.length);
  });

  it("says, in the basket, that paying from the chat is coming and no money moves", () => {
    const source = readFileSync(new URL("../src/demo/CafeMira.vue", import.meta.url), "utf8");
    expect(source).toContain("Paying from the chat is coming");
    expect(source).toContain("no money moves");
    expect(source).toContain("Sent to the café (simulated).");
    // The one action is a REQUEST; nothing on the site offers to take a payment.
    expect(source).toContain(">Send the order request<");
    expect(source).not.toMatch(/Pay now|Checkout now|Card number|Place order/i);
  });

  it("is the café's own, and the widget never presses Add: the site's buttons are the visitor's", () => {
    const source = readFileSync(new URL("../src/demo/CafeMira.vue", import.meta.url), "utf8");
    expect(source).toContain('emit("order", text)');
    expect(source).not.toContain("InfiniteAgent");
  });
});

describe("the café's companion", () => {
  it("has a complete site file: its own name, knowledge, questions and launcher, validated cleanly", () => {
    const { config, notes } = validateSiteConfig(cafeSiteConfig());
    expect(notes).toEqual([]);
    expect(config.intro.name).toBe("Café Mira");
    expect(config.intro.starters).toEqual(["What's vegan?", "What goes with a flat white?", "When are you open?"]);
    expect(config.knowledge).toEqual([CAFE_KNOWLEDGE_PATH]);
    expect(config.appearance.position).toBe("bottom-left");
    expect(config.capabilities.workspace).toBe(true);
  });

  it("keeps each shop's crawl on its own pages", () => {
    const scope = (c: ReturnType<typeof cafeSiteConfig>) => ({ origin: "https://mini.0-0.chat", includes: c.includes, excludes: c.excludes, doNotTouch: c.doNotTouch });
    const vela = scope(demoSiteConfig());
    const cafe = scope(cafeSiteConfig());
    expect(rejectReason("https://mini.0-0.chat/demo/sessions", vela)).toBeNull();
    expect(rejectReason("https://mini.0-0.chat/demo/cafe/menu", vela)).not.toBeNull();
    expect(rejectReason("https://mini.0-0.chat/demo/cafe/menu", cafe)).toBeNull();
    expect(rejectReason("https://mini.0-0.chat/demo/sessions", cafe)).not.toBeNull();
  });

  it("reads a knowledge file with every dish, its price and its diet, and the ordering truth", () => {
    const md = cafeKnowledgeMarkdown();
    for (const item of MENU) expect(md, item.id).toContain(`${item.name} — ${euro(item.price)}`);
    expect(md).toContain("vegan");
    expect(md).toContain("Paying from the chat is coming");
    expect(cafeKnowledgeHtml()).toContain("<h1>Café Mira — menu, hours and questions</h1>");
  });

  it("is served in the page: both knowledge files, and the sitemap of the shop on screen", () => {
    expect(shopFile(CAFE_KNOWLEDGE_PATH, "https://mini.0-0.chat", "cafe")?.type).toContain("text/markdown");
    expect(shopFile("/demo/knowledge.md", "https://mini.0-0.chat", "cafe")?.type).toContain("text/markdown");
    expect(shopFile("/sitemap.xml", "https://mini.0-0.chat", "cafe")?.body).toContain("/demo/cafe/menu");
    expect(shopFile("/sitemap.xml", "https://mini.0-0.chat", "vela")?.body).not.toContain("/demo/cafe");
  });

  it("gives Studio Vela its own suggested questions too", () => {
    expect(demoSiteConfig().intro.starters).toEqual(["Which sitting suits a family of five?", "How much are headshots?", "Where is the studio?"]);
  });
});
