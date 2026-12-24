/**
 * THE ONE FEATURE LIST. `/features` draws it, the split hero's two secondary links summarise it,
 * and (phase B) the tour's last slide links into it — which is the whole reason it is a data file
 * and not three pages of prose that drift apart.
 *
 * Two things would break quietly. A row in a group that is not in `FEATURE_GROUPS` renders NOWHERE,
 * because the page iterates the groups: the feature simply vanishes, with no error. And a `tryHref`
 * pointing at a path this origin does not answer is a "Try" button that lands on the landing page —
 * so every one of them is put through the real router here, not eyeballed.
 */
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import {
  FEATURES,
  FEATURE_GROUPS,
  builtGroups,
  featureLine,
  featureTitles,
  featuresIn,
  roadmap,
  type Feature,
} from "../src/landing/features.js";
import { LANDING_SECTIONS } from "../src/landing/sections.js";
import { isAppUrl, isAvatarsUrl, isDemoUrl, isFeaturesUrl } from "../src/mini/nav.js";

describe("every feature row", () => {
  it("is in a group the page actually shows", () => {
    const groups = new Set<string>(FEATURE_GROUPS);
    for (const row of FEATURES) expect(groups.has(row.group), `${row.title}: ${row.group}`).toBe(true);
  });

  it("says something, and says it once", () => {
    const titles = FEATURES.map((f) => f.title);
    expect(new Set(titles).size, "two rows share a title").toBe(titles.length);
    for (const row of FEATURES) {
      expect(row.title.length, row.title).toBeGreaterThan(2);
      expect(row.line.length, row.title).toBeGreaterThan(24);
      // DESIGN.md, "Voice": short, plain, no exclamation marks.
      expect(row.line, row.title).not.toContain("!");
    }
  });

  it("keeps the footnote honest where there is one", () => {
    const noted = FEATURES.filter((f) => f.footnote);
    // The plan asks for the footnotes to come from the handoff's "not done" lists, so there ARE
    // some: a feature page with none is the advertisement this file exists not to be.
    expect(noted.length).toBeGreaterThan(4);
    for (const row of noted) expect(row.footnote!.length, row.title).toBeGreaterThan(12);
  });

  it("fills every group with a row, built or on the roadmap", () => {
    for (const group of FEATURE_GROUPS) expect(FEATURES.filter((f) => f.group === group).length, group).toBeGreaterThan(0);
  });

  /** `/features` draws only the groups with a built row, so an all-roadmap group has no empty heading. */
  it("draws a group heading only where something in it is built", () => {
    for (const group of builtGroups()) expect(featuresIn(group).length, group).toBeGreaterThan(0);
    for (const group of FEATURE_GROUPS.filter((g) => !builtGroups().includes(g))) {
      expect(featuresIn(group), group).toEqual([]);
    }
  });
});

/**
 * THE ROADMAP (2026-09-25). Unbuilt rows are listed once, at the end of `/features`, each with its
 * reason — not in their groups in the accent colour, where they read as the page's headline.
 */
describe("the roadmap", () => {
  it("holds every unbuilt row, each with its reason, and none of them in a group", () => {
    const later = roadmap();
    expect(later.length).toBeGreaterThan(3);
    for (const row of later) {
      expect(row.footnote, row.title).toBeTruthy();
      expect(featuresIn(row.group)).not.toContain(row);
    }
  });

  it("no longer says 'Not built' in a row's own words: the section says it once", () => {
    for (const row of FEATURES) expect(row.footnote ?? "", row.title).not.toMatch(/^Not built/);
  });

  it("puts checkout on the roadmap, and points at the demo café's basket", () => {
    const row = roadmap().find((r) => r.title === "Menu, basket and checkout");
    expect(row?.tryHref).toBe("/demo/cafe");
  });

  it("is drawn by /features as its own section, with a Later badge on each row", () => {
    const page = readFileSync(new URL("../src/landing/FeaturesPage.vue", import.meta.url), "utf8");
    expect(page).toContain('id="roadmap"');
    expect(page).toContain(">Roadmap<");
    expect(page).toContain('class="features-later">Later<');
    // A limit is information, not an alarm: the footnote is the muted ink, not an accent.
    const note = /\.features-row-note\s*\{([^}]*)\}/.exec(page)?.[1] ?? "";
    expect(note).toContain("var(--mini-muted)");
    expect(note).not.toContain("accent");
  });

  it("follows the system theme: the page reads the site's tokens and names no colour", () => {
    const page = readFileSync(new URL("../src/landing/FeaturesPage.vue", import.meta.url), "utf8");
    expect(page).toContain('import "./mini-site.css";');
    const style = page.slice(page.indexOf("<style>"));
    expect(style).toContain("background: var(--mini-bg)");
    expect(style).not.toMatch(/#[0-9a-f]{3,8}\b/i);
  });
});

/**
 * The router's real answer, so this cannot pass on a route that was renamed.
 *
 * `/#anchor` is the landing, and the landing is the one screen no `isXUrl` claims — so it is checked
 * against `LANDING_SECTIONS` instead, which is stronger than a route check: a Try that scrolls to an
 * anchor nothing on the page carries is exactly as broken as one that 404s, and it is the failure a
 * renamed band would actually cause.
 */
function answered(href: string): boolean {
  if (href.startsWith("/#")) return LANDING_SECTIONS.some((s) => s.id === href.slice(2));
  return isAppUrl(href) || isAvatarsUrl(href) || isDemoUrl(href) || isFeaturesUrl(href);
}

describe("every Try link", () => {
  const tried: Feature[] = FEATURES.filter((f) => f.tryHref);

  it("exists on more than a couple of rows, or the page is a list with no doors", () => {
    expect(tried.length).toBeGreaterThan(6);
  });

  it("is a path on THIS origin — never an external URL", () => {
    for (const row of tried) {
      expect(row.tryHref!.startsWith("/"), `${row.title}: ${row.tryHref}`).toBe(true);
      expect(row.tryHref, row.title).not.toMatch(/^\/\//);
    }
  });

  it("is a route this origin answers", () => {
    for (const row of tried) expect(answered(row.tryHref!), `${row.title}: ${row.tryHref}`).toBe(true);
  });

  it("never points back at the page the reader is already on", () => {
    for (const row of tried) expect(isFeaturesUrl(row.tryHref!), row.title).toBe(false);
  });
});

describe("featureLine", () => {
  it("counts each half's own groups, and says how many carry a footnote", () => {
    const code = featureLine("code");
    const sites = featureLine("sites");
    expect(code).toContain("Files and terminal");
    expect(code).toContain("Git");
    expect(code).not.toContain("Your websites");
    expect(sites).toContain("Your websites");
    expect(sites).not.toContain("Files and terminal");
    for (const line of [code, sites]) {
      expect(line).toMatch(/^\d+ features · /);
      expect(line).toMatch(/\d+ on the roadmap/);
    }
  });

  it("counts honestly — the number is the rows, not the groups", () => {
    const count = Number(/^(\d+) features/.exec(featureLine("code"))![1]);
    const groups = ["Files and terminal", "Node and npm", "Git", "Preview", "Brains", "Vault", "Move and backup", "Tasks"];
    expect(count).toBe(FEATURES.filter((f) => groups.includes(f.group) && f.status !== "later").length);
  });

  it("leaves no group out of one half or the other", () => {
    const named = `${featureLine("code")} ${featureLine("sites")}`;
    for (const group of FEATURE_GROUPS) expect(named, group).toContain(group);
  });
});

describe("featureTitles — the hero's hover peek", () => {
  it("is the first rows of the side, in the list's own order", () => {
    const code = featureTitles("code", 3);
    expect(code).toHaveLength(3);
    // Not a curated three: a preview picked by hand is a fourth place the product is described, and
    // the one that would still be advertising a row the list had dropped.
    const expected = FEATURES.filter((f) => ["Files and terminal", "Node and npm", "Git", "Preview", "Brains", "Vault", "Move and backup", "Tasks"].includes(f.group))
      .slice(0, 3)
      .map((f) => f.title);
    expect(code).toEqual(expected);
  });

  it("never reaches across the seam into the other half", () => {
    const sites = featureTitles("sites", 3);
    const code = featureTitles("code", 3);
    expect(sites.some((title) => code.includes(title))).toBe(false);
  });

  it("asks for none, and for more than there are, without complaining", () => {
    expect(featureTitles("code", 0)).toEqual([]);
    expect(featureTitles("code", -2)).toEqual([]);
    expect(featureTitles("sites", 500).length).toBeGreaterThan(3);
  });
});
