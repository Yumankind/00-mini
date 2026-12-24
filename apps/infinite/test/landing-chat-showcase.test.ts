/**
 * `#guide` — WHAT THE WEBSITE CHAT DOES, AS THE LANDING SHOWS IT (2026-09-27).
 *
 * Three things would go wrong quietly. A "Website chat" row whose `showcase` names no figure, or whose
 * icon names no glyph, renders as an empty box with no error. A figure that throws at some scroll
 * position takes the band down only for the readers who stop there. And the form figure is a claim
 * about a button the agent NEVER presses: a later edit that let it be drawn as sent would be the
 * picture contradicting the sentence under it. So each is held here.
 *
 * `vue/server-renderer`, as `landing-web-scenes.test.ts` does: no DOM, the component compiled and run.
 */
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { createSSRApp } from "vue";
import { renderToString } from "vue/server-renderer";
import { FEATURES, chatSpotlights, chatTiles, featuresIn } from "../src/landing/features.js";
import { EMBED_CANNOT } from "../src/landing/sections.js";
import { SHOW_SCENES } from "../src/landing/scenes/show/index.js";

async function render(component: unknown, props: Record<string, unknown>): Promise<string> {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  return await renderToString(createSSRApp(component as any, props));
}

const POINTS = [0, 0.001, 0.1, 0.17, 0.25, 0.42, 0.5, 0.63, 0.75, 0.87, 0.9, 0.999, 1];

describe("the website chat rows", () => {
  it("are twelve built rows: four spotlit, eight tiles", () => {
    expect(featuresIn("Website chat")).toHaveLength(12);
    expect(chatSpotlights().map((r) => r.showcase)).toEqual(["point", "fill", "pages", "cards"]);
    expect(chatTiles()).toHaveLength(8);
  });

  it("give every spotlight a figure with its own description", () => {
    for (const row of chatSpotlights()) {
      const scene = SHOW_SCENES[row.showcase!];
      expect(scene, row.title).toBeTruthy();
      expect(scene.aria.length, row.title).toBeGreaterThan(40);
      expect(scene.aria, row.title).not.toBe(row.line);
    }
  });

  it("name only glyphs the icon component actually draws", () => {
    const icons = readFileSync(new URL("../src/components/TablerIcon.vue", import.meta.url), "utf8");
    for (const row of featuresIn("Website chat")) {
      expect(row.icon, row.title).toBeTruthy();
      const key = row.icon!.includes("-") ? `"${row.icon}":` : `  ${row.icon}:`;
      expect(icons, `${row.title}: ${row.icon}`).toContain(key);
    }
  });

  it("say that filling is the owner's switch and never touches secrets or payment", () => {
    const fill = FEATURES.find((f) => f.showcase === "fill")!;
    expect(fill.footnote).toMatch(/off until the site owner turns it on/i);
    expect(fill.footnote).toMatch(/password/);
    expect(fill.footnote).toMatch(/payment/);
    expect(fill.line).toMatch(/leaves the press to you/);
  });
});

describe("the promise under the install band", () => {
  it("no longer says it never fills, and still says it never clicks or submits", () => {
    const first = EMBED_CANNOT[0]!;
    expect(first).not.toMatch(/never clicks, fills/);
    expect(first).toMatch(/never clicks or submits/);
    expect(first).toMatch(/only if you allow it/);
    expect(first).toMatch(/password/);
    expect(first).toMatch(/payment/);
  });
});

describe("the four figures", () => {
  for (const [id, scene] of Object.entries(SHOW_SCENES)) {
    it(`${id} renders at every point of its turn`, async () => {
      for (const progress of POINTS) {
        const html = await render(scene.component, { progress, active: true });
        expect(html.length, `${id} @ ${progress}`).toBeGreaterThan(100);
      }
    });
  }

  it("point: the dart lands and the face explains the button", async () => {
    const html = await render(SHOW_SCENES.point.component, { progress: 1, active: true });
    expect(html).toContain("Book a sitting");
    expect(html).toContain("show-card");
    expect(html).toContain("opens the booking calendar");
  });

  it("fill: types the name, then points at Send and never draws it pressed", async () => {
    const mid = await render(SHOW_SCENES.fill.component, { progress: 0.2, active: true });
    expect(mid).toContain("Filling in the form…");
    const end = await render(SHOW_SCENES.fill.component, { progress: 1, active: true });
    expect(end).toContain("Ana Ribeiro");
    expect(end).toContain("Sat 12 Oct");
    expect(end).toContain("press Send");
    for (const progress of POINTS) {
      const html = await render(SHOW_SCENES.fill.component, { progress, active: true });
      expect(html, `@ ${progress}`).not.toMatch(/is-on|is-pressed|Request sent/);
    }
  });

  it("pages: the same chat answers after the address changes", async () => {
    const start = await render(SHOW_SCENES.pages.component, { progress: 0.2, active: true });
    expect(start).toContain("Opening the page…");
    const end = await render(SHOW_SCENES.pages.component, { progress: 1, active: true });
    expect(end).toContain("<b>book</b>");
    expect(end).toContain("booking page");
    expect(end).toContain("I&#39;d like to book a family sitting");
  });

  it("cards: says what it is doing in the embed's own words, and ends on the payment link", async () => {
    expect(await render(SHOW_SCENES.cards.component, { progress: 0.18, active: true })).toContain("Checking availability…");
    expect(await render(SHOW_SCENES.cards.component, { progress: 0.5, active: true })).toContain("Creating your booking…");
    const end = await render(SHOW_SCENES.cards.component, { progress: 1, active: true });
    expect(end).toContain("Request sent");
    expect(end).toContain("A booking fee of €40 holds this.");
    expect(end).toContain("Pay €40");
  });

  /** The working lines are the embed's, not a paraphrase: a site owner who tries it sees these words. */
  it("uses the embed's own working lines and card headings", () => {
    const labels = readFileSync(new URL("../embed/src/chat/labels.ts", import.meta.url), "utf8");
    const cards = readFileSync(new URL("../embed/src/chat/cards-model.ts", import.meta.url), "utf8");
    for (const line of ["Filling in the form…", "Opening the page…", "Checking availability…", "Creating your booking…"]) {
      expect(labels, line).toContain(`t("${line}")`);
    }
    for (const heading of ["Available times", "Request sent"]) expect(cards, heading).toContain(`t("${heading}")`);
    expect(cards).toContain('t("A booking fee of {amount} holds this."');
    expect(cards).toContain('t("Pay {amount}"');
  });
});

describe("the band", () => {
  it("is drawn from the list, with the showcase inside it", () => {
    const page = readFileSync(new URL("../src/landing/LandingPage.vue", import.meta.url), "utf8");
    expect(page).toContain("band.id === 'guide'");
    expect(page).toContain("<ChatShowcase />");
    const showcase = readFileSync(new URL("../src/landing/ChatShowcase.vue", import.meta.url), "utf8");
    expect(showcase).toContain("chatSpotlights()");
    expect(showcase).toContain("chatTiles()");
    expect(showcase).toContain('href="/features"');
  });
});
