/**
 * SUGGESTED QUESTIONS FOR EACH PAGE, THE EMBED'S HALF.
 *
 * The order (the owner's per-path override, else generated for the page, else the general starters), the
 * per-path matcher, the settings validator's reading of `intro.startersByPath` / `suggestPerPage`, the
 * digest a page produces (from a small fake DOM, so no document is needed), and the tab's cache in front
 * of the workspace's suggestions door.
 */

import { readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { matchStarterPath, startersForPath } from "../../embed/src/suggest/by-path.js";
import { validateSiteConfig } from "../../embed/src/site-config.js";
import { cleanQuestions, createSuggester, digestKey, pageDigest } from "../../embed/src/overblast/suggest.js";
import type { WorkspaceDoor } from "../../embed/src/overblast/wire.js";

const HERE = dirname(fileURLToPath(import.meta.url));
const loader = readFileSync(resolve(HERE, "../../embed/src/loader.ts"), "utf8");

describe("the owner's per-path questions", () => {
  const entries = [
    { path: "/menu", starters: ["Vegan options?"] },
    { path: "/workshops/*", starters: ["When are the workshops?"] },
    { path: "/workshops/pottery", starters: ["Is clay included?"] },
    { path: "/shop/*", starters: ["Do you ship?"] },
    { path: "/shop/gift-cards/*", starters: ["How long is a card valid?"] },
  ];

  it("matches a path exactly, and a section by its prefix, the most specific first", () => {
    expect(startersForPath(entries, "/menu")).toEqual(["Vegan options?"]);
    expect(startersForPath(entries, "/menu/")).toEqual(["Vegan options?"]);
    expect(startersForPath(entries, "/workshops")).toEqual(["When are the workshops?"]);
    expect(startersForPath(entries, "/workshops/weaving")).toEqual(["When are the workshops?"]);
    expect(startersForPath(entries, "/workshops/pottery")).toEqual(["Is clay included?"]);
    expect(startersForPath(entries, "/shop/gift-cards/50")).toEqual(["How long is a card valid?"]);
    expect(startersForPath(entries, "/shop/mugs")).toEqual(["Do you ship?"]);
    expect(startersForPath(entries, "/workshopsX")).toBeNull();
    expect(startersForPath(entries, "/about")).toBeNull();
    expect(startersForPath(undefined, "/menu")).toBeNull();
    expect(matchStarterPath("/*", "/anything")).toBeGreaterThanOrEqual(0);
  });

  it("is read by the settings validator like the starters, dropping what is wrong and saying so", () => {
    const { config, notes } = validateSiteConfig({
      intro: {
        startersByPath: [
          { path: "/menu", starters: [" Vegan  options? ", "x".repeat(81)] },
          { path: "menu", starters: ["No slash?"] },
          { path: "/a*b", starters: ["Bad star?"] },
          { path: "/menu", starters: ["Twice?"] },
          { path: "/workshops/*", starters: ["When?"] },
          { path: "/empty", starters: [] },
        ],
        suggestPerPage: false,
      },
    });
    expect(config.intro.startersByPath).toEqual([
      { path: "/menu", starters: ["Vegan options?"] },
      { path: "/workshops/*", starters: ["When?"] },
    ]);
    expect(config.intro.suggestPerPage).toBe(false);
    expect(notes).toContain("intro.startersByPath kept 2 of 6");
    // Absent means on, and nothing is written for it.
    expect(validateSiteConfig({ intro: { suggestPerPage: true } }).config.intro.suggestPerPage).toBeUndefined();
  });
});

// ── A fake DOM, just enough for `pageDigest` ────────────────────────────────────────────────────────

interface FakeNode {
  nodeType: number;
  nodeValue?: string;
  tagName?: string;
  attrs?: Record<string, string>;
  children?: FakeNode[];
  parentElement: FakeNode | null;
}
const el = (tagName: string, children: (FakeNode | string)[] = [], attrs: Record<string, string> = {}): FakeNode => {
  const node: FakeNode = { nodeType: 1, tagName: tagName.toUpperCase(), attrs, children: [], parentElement: null };
  for (const c of children) {
    const child = typeof c === "string" ? { nodeType: 3, nodeValue: c, parentElement: null } : c;
    child.parentElement = node;
    node.children!.push(child);
  }
  return node;
};
const textOf = (n: FakeNode): string => (n.nodeType === 3 ? n.nodeValue ?? "" : (n.children ?? []).map(textOf).join(""));
const all = (n: FakeNode): FakeNode[] => [n, ...(n.children ?? []).flatMap(all)];
const decorate = (n: FakeNode): FakeNode => {
  const e = n as FakeNode & Record<string, unknown>;
  e.textContent = textOf(n);
  e.getAttribute = (k: string) => n.attrs?.[k] ?? null;
  e.hasAttribute = (k: string) => !!n.attrs && k in n.attrs;
  e.closest = (sel: string) => {
    for (let p: FakeNode | null = n; p; p = p.parentElement) if (sel === "[data-infinite-agent]" && p.attrs && "data-infinite-agent" in p.attrs) return p;
    return null;
  };
  (n.children ?? []).forEach(decorate);
  return n;
};
function fakeDocument(body: FakeNode, opts: { title?: string; lang?: string; description?: string } = {}): Document {
  const html = decorate(el("html", [body], opts.lang ? { lang: opts.lang } : {}));
  const nodes = all(html);
  return {
    title: opts.title ?? "",
    body,
    documentElement: html,
    querySelectorAll: (sel: string) => (sel === "h1, h2, h3" ? nodes.filter((n) => ["H1", "H2", "H3"].includes(n.tagName ?? "")) : []),
    querySelector: (sel: string) => {
      if (sel.startsWith("meta")) return opts.description ? { getAttribute: () => opts.description } : null;
      if (sel.startsWith("main")) return nodes.find((n) => n.tagName === "MAIN") ?? null;
      return null;
    },
    createTreeWalker: (root: FakeNode) => {
      const texts = all(root).filter((n) => n.nodeType === 3);
      let i = -1;
      return { nextNode: () => texts[++i] ?? null };
    },
  } as unknown as Document;
}

describe("the page digest", () => {
  const page = () =>
    fakeDocument(
      el("body", [
        el("nav", ["Home Shop Menu"]),
        el("main", [
          el("h1", ["Pottery workshops"]),
          el("p", ["Every Saturday, 45 euros."]),
          el("form", [el("input", [], { value: "secret@person.example" }), "Your email"]),
          el("script", ["window.token = 'abc'"]),
          el("h2", ["Prices"]),
          el("p", ["Groups up to 8."]),
        ]),
        el("div", [el("h2", ["Chat title"]), "Our widget text"], { "data-infinite-agent": "root" }),
      ]),
      { title: "Workshops — Clay & Co", lang: "pt-PT", description: "Hands-on classes." },
    );

  it("carries the title, the headings, the description, the main text and the page's lang, and nothing typed or ours", () => {
    const { lang, digest } = pageDigest(page());
    expect(lang).toBe("pt-PT");
    expect(digest.title).toBe("Workshops — Clay & Co");
    expect(digest.headings).toEqual(["Pottery workshops", "Prices"]);
    expect(digest.description).toBe("Hands-on classes.");
    expect(digest.text).toBe("Pottery workshops Every Saturday, 45 euros. Prices Groups up to 8.");
    const all = JSON.stringify(digest);
    for (const never of ["Home Shop Menu", "secret@person.example", "Your email", "token", "Our widget text", "Chat title"]) expect(all).not.toContain(never);
  });

  it("caps the main text", () => {
    const long = fakeDocument(el("body", [el("main", [el("p", ["word ".repeat(1000)])])]));
    expect(pageDigest(long).digest.text.length).toBeLessThanOrEqual(1500);
  });
});

describe("the tab's cache in front of the door", () => {
  function fakeDoor(answer: () => { status: number; body: unknown }) {
    const calls: { url: string; body: unknown; headers: Record<string, string> }[] = [];
    const door: WorkspaceDoor = {
      base: "https://brain.example/infinite",
      appId: "iaa_abc",
      sign: async () => ({ "x-infinite-device": "d1", "x-infinite-signature": "sig" }),
      fetchImpl: (async (url: string, init?: RequestInit) => {
        calls.push({ url, body: JSON.parse(String(init?.body)), headers: init?.headers as Record<string, string> });
        const a = answer();
        return new Response(JSON.stringify(a.body), { status: a.status });
      }) as unknown as typeof fetch,
    };
    return { door, calls };
  }
  const store = () => {
    const m = new Map<string, string>();
    return { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => void m.set(k, v), m };
  };
  const doc = (text: string) => fakeDocument(el("body", [el("main", [el("h1", ["Menu"]), el("p", [text])])]), { title: "Menu", lang: "en" });

  it("asks the signed door once per page and content, and answers again from the tab", async () => {
    const { door, calls } = fakeDoor(() => ({ status: 200, body: { questions: ["Vegan options?", "Open Sunday?", "x".repeat(90)], cached: false } }));
    const s = store();
    const suggester = createSuggester(door, s);
    expect(await suggester.forPage("/menu", doc("Soup of the day."))).toEqual(["Vegan options?", "Open Sunday?"]);
    expect(await suggester.forPage("/menu", doc("Soup of the day."))).toEqual(["Vegan options?", "Open Sunday?"]);
    expect(calls).toHaveLength(1);
    expect(calls[0]!.url).toBe("https://brain.example/infinite/apps/iaa_abc/overblast/suggestions");
    expect(calls[0]!.headers["x-infinite-signature"]).toBe("sig");
    expect(calls[0]!.body).toMatchObject({ path: "/menu", lang: "en", digest: { title: "Menu", headings: ["Menu"] } });
    expect(JSON.stringify(calls[0]!.body)).not.toContain("?");
    expect([...s.m.keys()]).toEqual(["00sq:iaa_abc:/menu"]);
    // Changed content is asked about again.
    await suggester.forPage("/menu", doc("New: vegan lasagne."));
    expect(calls).toHaveLength(2);
  });

  it("stops asking for the tab once the door says the owner turned it (or the chat) off", async () => {
    const { door, calls } = fakeDoor(() => ({ status: 403, body: { code: "suggestions_off" } }));
    const suggester = createSuggester(door, store());
    expect(await suggester.forPage("/a", doc("A"))).toEqual([]);
    expect(await suggester.forPage("/b", doc("B"))).toEqual([]);
    expect(calls).toHaveLength(1);
  });

  it("answers [] on any other failure, so the general starters show", async () => {
    const { door } = fakeDoor(() => ({ status: 429, body: { code: "site_daily_cap" } }));
    expect(await createSuggester(door, store()).forPage("/a", doc("A"))).toEqual([]);
    expect(cleanQuestions(["a?", 3, "a?", "  b?  "])).toEqual(["a?", "b?"]);
    expect(digestKey("en", { title: "t", headings: [], description: "", text: "x" })).toMatch(/^[0-9a-f]{8}$/);
  });
});

describe("the loader's order (source)", () => {
  const body = loader.slice(loader.indexOf("const refreshStarters = (path: string): Promise<unknown> => {"));
  const fn = body.slice(0, body.indexOf("\n  };\n"));

  it("override, then the workspace's generated set unless the owner turned it off, then the general starters", () => {
    const own = fn.indexOf("startersForPath(config.intro.startersByPath, path)");
    const generated = fn.indexOf("config.intro.suggestPerPage === false ? null : workspace?.suggest");
    const general = fn.indexOf("list.length ? list : general");
    expect(own).toBeGreaterThan(-1);
    expect(generated).toBeGreaterThan(own);
    expect(general).toBeGreaterThan(generated);
    // An answer for a page the visitor already left is not drawn.
    expect(fn).toContain("location.pathname === path");
  });

  it("runs on every route, when the workspace opens, and for an override on arrival", () => {
    expect(loader).toContain("const routeListeners: ((path: string) => void)[] = [refreshStarters];");
    // When the workspace opens, if the panel is open; a prefetch for a closed panel leaves it to the open (2026-10-15).
    expect(loader).toMatch(/if \(panel\?\.isOpen\(\)\) openStarters\(\);\n    else startersDue = true;[\s\S]{0,300}if \(!session\.provider \|\| config\.brain\?\.mode === "local"\) return connection\.set\("ready"\);/);
    expect(loader).toContain("const pending = refreshStarters(location.pathname);");
    expect(loader).toContain("if (config.intro.startersByPath?.length) refreshStarters(location.pathname);");
  });
});
