/**
 * THE PAGE'S OWN TABLE OF CONTENTS. It is data because two readers need it — the page draws it, the
 * agent is told it — and the thing that would break quietly is a mismatch: an anchor the agent can
 * name and the page does not have, or the two drifting out of the order DESIGN.md fixed.
 */
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { FAQ, FREE_LINE, LANDING_SECTIONS, MODELS, REGISTRY_FOOTNOTE, sectionMapLine } from "../src/landing/sections.js";

// `guide` joined second on 2026-09-27: what the chat does (points, fills, carries on, cards), drawn by
// `ChatShowcase.vue` straight after the band that introduces the chat.
const EXPECTED = ["corner", "guide", "owner", "journey", "leads", "faces", "placement", "anywhere", "install", "free", "faq", "code"];

function landingMarkup(): string {
  // The story bands are drawn from the list itself by `LandingPage.vue`; two have a component of
  // their own — `#install` because the tag it mints is real and there must be exactly one of it,
  // `#anywhere` because the demo's Install slide-over ends on the same eleven marks.
  const files = ["LandingPage", "PromiseHero", "EmbedSection", "ProvidersStrip"];
  return files.map((name) => readFileSync(new URL(`../src/landing/${name}.vue`, import.meta.url), "utf8")).join("\n");
}

describe("the landing sections", () => {
  it("are the plan's ids, in the plan's order", () => {
    expect(LANDING_SECTIONS.map((s) => s.id)).toEqual(EXPECTED);
  });

  it("every one of them is actually on the page", () => {
    const markup = landingMarkup();
    // `EmbedSection` writes its id literally; the rest are bound from the list, which is the point —
    // the page cannot carry an anchor the agent's map has never heard of, or the other way round.
    expect(markup).toContain('id="install"');
    expect(markup).toContain('id="anywhere"');
    expect(markup).toContain(':id="band.id"');
  });

  it("says something about each one, for the agent's map", () => {
    for (const section of LANDING_SECTIONS) {
      expect(section.title.length, section.id).toBeGreaterThan(3);
      expect(section.summary.length, section.id).toBeGreaterThan(20);
    }
    expect(sectionMapLine()).toContain("#corner It sits in the corner");
    expect(sectionMapLine()).toContain("#code Building something?");
  });

  /**
   * `#faq`. Nine questions, and the ones pinned by name are the ones a reader
   * about to paste a script tag into somebody else's website actually asks — money, data, the law.
   * A question that quietly disappeared in a copy pass is a question the page stopped answering.
   */
  it("answers the questions that matter, and every answer says something", () => {
    expect(FAQ).toHaveLength(9);
    for (const item of FAQ) {
      expect(item.q, item.q).toMatch(/\?$/);
      expect(item.a.length, item.q).toBeGreaterThan(40);
    }
    const asked = FAQ.map((f) => f.q.toLowerCase()).join(" | ");
    for (const subject of ["free", "data live", "offline", "browsers", "keys", "website", "open source", "gdpr", "mac app"]) {
      expect(asked, subject).toContain(subject);
    }
  });

  /** The free answer and the free band are the same promise, in the words the rest of the page uses. */
  it("says the same thing about money in the FAQ as everywhere else", () => {
    const free = FAQ.find((f) => f.q.startsWith("Is it really free"))!;
    // 2026-09-25: "never by us" read two opposite ways. Both places now say what happens instead.
    expect(free.a).toContain("A cloud brain is optional and billed by use.");
    expect(FREE_LINE).toContain("A cloud brain is optional and billed by use.");
    expect(`${free.a} ${FREE_LINE}`).not.toContain("never by us");
  });

  /**
   * A "read more" that goes nowhere is worse than none. A `#hash` has to be a band this page
   * carries — the rule `landing-features.test.ts` applies to `/features`' Try links, applied to the
   * FAQ's, because a renamed band is what would actually break them.
   */
  it("links only to anchors this page has, or to a real route", () => {
    const ids = new Set(LANDING_SECTIONS.map((s) => s.id));
    for (const item of FAQ) {
      for (const link of item.links ?? []) {
        expect(link.label.length, link.href).toBeGreaterThan(3);
        if (link.href.startsWith("#")) expect(ids, link.href).toContain(link.href.slice(1));
        else expect(link.href, link.href).toMatch(/^(https:\/\/|\/)/);
      }
    }
  });

  /** The rows are `<details>`, which is keyboard-reachable and findable without a line of script. */
  it("draws the questions as details rows, each answer labelled with its own question", () => {
    const markup = landingMarkup();
    expect(markup).toContain("<details");
    expect(markup).toContain('class="faq-q"');
    expect(markup).toContain(':aria-label="item.q"');
  });

  it("names the licence of every model row, and links Gemma's terms rather than summarising them", () => {
    expect(MODELS.length).toBeGreaterThan(0);
    for (const model of MODELS) {
      expect(model.licence, model.name).toBeTruthy();
      expect(model.size, model.name).toMatch(/GB$/);
    }
    expect(MODELS.filter((m) => m.gemma).length).toBeGreaterThan(0);
  });

  it("keeps the voice: no exclamation marks in the copy", () => {
    const copy = [
      ...LANDING_SECTIONS.flatMap((s) => [s.title, s.summary, s.footnote ?? ""]),
      ...FAQ.flatMap((f) => [f.q, f.a]),
      ...MODELS.map((m) => m.role),
      FREE_LINE,
      REGISTRY_FOOTNOTE,
    ];
    for (const line of copy) expect(line, line).not.toContain("!");
  });

  /**
   * THE HONEST FOOTNOTE (phase D's copy pass). The owner's own view of a visit, the journey and the
   * lead all travel through a registry that is DARK on this deployment — `VITE_INFINITE_API_BASE` is
   * unset in every build this repo makes, so the widget on a stranger's site answers `not_connected`
   * before it makes a call. `features.ts` said so in its own row; these three bands showed it as
   * shipped. DESIGN.md's voice rules that out, and the page that says it plainly is the page a reader
   * believes about everything else.
   */
  it("footnotes exactly the bands that need a registry, and no others", () => {
    const noted = LANDING_SECTIONS.filter((s) => s.footnote).map((s) => s.id);
    expect(noted).toEqual(["owner", "journey", "leads"]);
    for (const id of noted) {
      expect(LANDING_SECTIONS.find((s) => s.id === id)!.footnote).toBe(REGISTRY_FOOTNOTE);
    }
    expect(REGISTRY_FOOTNOTE.toLowerCase()).toContain("not switched on");
  });

  it("draws the footnote through the live rule rather than straight from the data", () => {
    const markup = landingMarkup();
    expect(markup).toContain("noteFor(band)");
    expect(markup).toContain("footnoteFor");
  });

  it("builds the free sentence from the band rather than repeating it", () => {
    const free = LANDING_SECTIONS.find((s) => s.id === "free")!;
    expect(FREE_LINE).toBe(`${free.title}. ${free.summary}`);
    expect(FREE_LINE.startsWith("Free.")).toBe(true);
    const pages = ["PromiseHero", "FeaturesPage"].map((name) =>
      readFileSync(new URL(`../src/landing/${name}.vue`, import.meta.url), "utf8"),
    );
    for (const source of pages) {
      expect(source).toContain("FREE_LINE");
      // Never typed out a second time beside the import.
      expect(source).not.toContain("Local brains cost nothing");
    }
  });

  it("gives the footer a door to the feature list", () => {
    const footer = readFileSync(new URL("../src/landing/LandingFooter.vue", import.meta.url), "utf8");
    expect(footer).toContain('href="/features"');
  });
});
