import { readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { matchLandmark, planNoBrainReply, subjectOf } from "../../embed/src/panel/no-brain.js";
import { footerCredit } from "../../embed/src/panel/credit.js";
import { applyTranslations } from "../../src/i18n/i18n.js";
import {
  WELL_KNOWN_PATH,
  buildSiteConfig,
  checkSiteFile,
  defaultAnswers,
  isDevOrigin,
  sessionKindHelp,
  siteFileText,
  snippetFor,
} from "../../embed/src/panel/setup-model.js";
import { decodeDataSite, validateSiteConfig } from "../../embed/src/site-config.js";
import { fakeFetch } from "./helpers.js";

const HERE = dirname(fileURLToPath(import.meta.url));

describe("the no-brain helper", () => {
  it("turns 'where is X' into a search and a highlight", () => {
    const plan = planNoBrainReply("Where can I change my password?");
    expect(plan.intent).toBe("where");
    expect(plan.subject).toBe("change my password");
    expect(plan.steps.map((s) => s.tool)).toEqual(["site_search", "page_highlight"]);
  });

  it("turns 'how do I X' into a search and, failing that, a targeted round", () => {
    const plan = planNoBrainReply("How do I return a jumper");
    expect(plan.intent).toBe("how");
    expect(plan.steps.map((s) => s.tool)).toEqual(["site_search", "site_crawl"]);
    expect(plan.status).toContain("looking through");
  });

  it("turns 'open X' into a search and a navigation", () => {
    expect(planNoBrainReply("open the pricing page").steps.map((s) => s.tool)).toEqual(["site_search", "page_open"]);
  });

  it("falls back to a plain search", () => {
    const plan = planNoBrainReply("refund policy");
    expect(plan.intent).toBe("search");
    expect(plan.subject).toBe("refund policy");
  });

  it("strips the question shell", () => {
    expect(subjectOf("where is the basket?")).toBe("basket");
    expect(subjectOf("boots")).toBe("boots");
  });

  it("points at a landmark only when the match is real", () => {
    const landmarks = [
      { name: "Search our whole catalogue of products", ref: "e9" },
      { name: "Basket", ref: "e2" },
      { name: "Sign in", ref: "e3" },
    ];
    expect(matchLandmark("basket", landmarks)?.target).toBe("e2");
    expect(matchLandmark("sign in", landmarks)?.target).toBe("e3");
    expect(matchLandmark("delivery times", landmarks)).toBeNull();
  });
});

describe("the owner's setup flow", () => {
  const ref = "ia_abc123_xyz";
  const answers = {
    ...defaultAnswers("https://shop.example"),
    depth: 1,
    ttlDays: 3,
    excludes: ["/drafts", "https://evil.example/x"],
    crawlAuthed: true,
    sessionKind: "cookie" as const,
    cookies: ["session_id"],
    logoutPaths: ["/logout"],
    introName: "The Acme guide",
    introLine: "Ask me where anything is.",
    knowledge: ["/faq.md"],
  };

  it("says dev mode on a local origin", () => {
    expect(isDevOrigin("http://localhost:5173")).toBe(true);
    expect(isDevOrigin("http://127.0.0.1:8080")).toBe(true);
    expect(isDevOrigin("https://shop.example")).toBe(false);
  });

  it("warns that an HttpOnly cookie is invisible", () => {
    expect(sessionKindHelp("cookie")).toContain("HttpOnly");
    expect(sessionKindHelp("temporary")).toContain("never written to disk");
  });

  it("builds a site.json that the loader's own validator accepts unchanged", () => {
    const config = buildSiteConfig({ ...answers, carrier: "site-file" }, ref);
    expect(config.ref).toBe(ref);
    expect(config.excludes).toEqual(["/drafts"]);
    expect(config.session).toEqual({ kind: "cookie", cookies: ["session_id"], storageKeys: [], logoutPaths: ["/logout"] });

    const { config: revalidated, notes } = validateSiteConfig(JSON.parse(siteFileText(config)));
    expect(revalidated).toEqual(config);
    expect(notes).toEqual([]);
  });

  it("keeps the ref out of the snippet carrier, where it would be a lie", () => {
    const config = buildSiteConfig({ ...answers, carrier: "snippet" }, ref);
    expect(config.ref).toBeUndefined();
  });

  it("writes a bare snippet for the site file and a data-site one for the attribute", () => {
    const siteFileConfig = buildSiteConfig({ ...answers, carrier: "site-file" }, ref);
    expect(snippetFor("https://infinite.example/", ref, siteFileConfig, "site-file")).toBe(
      `<script async src="https://infinite.example/e/${ref}.js"></script>`,
    );

    const snippetConfig = buildSiteConfig({ ...answers, carrier: "snippet" }, ref);
    const tag = snippetFor("https://infinite.example", ref, snippetConfig, "snippet");
    const encoded = /data-site='([^']+)'/.exec(tag)![1]!;
    expect(decodeDataSite(encoded)).toEqual(snippetConfig);
  });

  it("re-checks the URL until the file answers, and spots another agent's file", async () => {
    const good = fakeFetch({
      [`https://shop.example${WELL_KNOWN_PATH}`]: { body: JSON.stringify({ ref }), headers: { "content-type": "application/json" } },
    });
    expect((await checkSiteFile("https://shop.example", ref, good.fn)).ok).toBe(true);

    const wrong = fakeFetch({
      [`https://shop.example${WELL_KNOWN_PATH}`]: { body: JSON.stringify({ ref: "ia_someone_else" }) },
    });
    const answer = await checkSiteFile("https://shop.example", ref, wrong.fn);
    expect(answer.ok).toBe(false);
    expect(answer.message).toContain("ia_someone_else");

    const missing = await checkSiteFile("https://shop.example", ref, fakeFetch({}).fn);
    expect(missing.ok).toBe(false);
    expect(missing.message).toContain("404");
  });
});

/**
 * THE ONE LINE OF ATTRIBUTION (`embed/src/panel/credit.ts`).
 *
 */
describe("the footer's credit", () => {
  it("links to the product origin's landing page, and to its root", () => {
    expect(footerCredit("https://infinite.example").href).toBe("https://infinite.example/");
    expect(footerCredit("http://localhost:5173").href).toBe("http://localhost:5173/");
    expect(footerCredit("https://staging.infinite.example").href).toBe("https://staging.infinite.example/");
  });

  it("says the product's name, and never translates it", () => {
    applyTranslations({}, null);
    expect(footerCredit("https://infinite.example").text).toBe("Powered by 00 Mini");
    applyTranslations({ "Powered by {product}": "Com tecnologia {product}" }, "pt");
    expect(footerCredit("https://infinite.example").text).toBe("Com tecnologia 00 Mini");
    // The word ORDER is the translator's: a language that puts the name first gets to.
    applyTranslations({ "Powered by {product}": "{product} 提供" }, "ja");
    expect(footerCredit("https://infinite.example").text).toBe("00 Mini 提供");
    applyTranslations({}, null);
  });

  it("is the FIRST thing in the footer, before Clear memory", () => {
    const source = readFileSync(resolve(HERE, "../../embed/src/panel/panel.ts"), "utf8");
    const row = /const footer = el\("div", \{ className: "mini-footer" \}, \[([^\]]*)\]\)/.exec(source)?.[1];
    // `privacy` (website chat phase 5) is the owner's privacy page, hidden when the settings carry none.
    expect(row?.split(",").map((name) => name.trim())).toEqual(["credit", "clear", "onlyHere", "privacy", "sponsor"]);
  });
});

describe("the credit follows the owner (D8, website chat phase 3)", () => {
  it("says Overblast and links there on a workspace's website chat, and 00 Mini on a Mini's own", () => {
    expect(footerCredit("https://mini.0-0.chat", "workspace")).toEqual({ text: "Powered by Overblast", href: "https://overblast.app/" });
    expect(footerCredit("https://mini.0-0.chat").text).toBe("Powered by 00 Mini");
    const panel = readFileSync(new URL("../../embed/src/panel/panel.ts", import.meta.url), "utf8");
    expect(panel).toContain('footerCredit(deps.productHost, deps.ownerSetup === false ? "workspace" : "mini")');
  });
});
