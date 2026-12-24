/**
 * THE LANDING DOES NOT EXECUTE THE APP (2026-09-25).
 *
 * Measured with `npx vite build` the day this was fixed: the entry chunk every page of this origin
 * runs first was 1,784,618 bytes (584 KB at gzip -9), because `Root.vue` imported `App.vue`
 * statically and `main.ts` imported `state/activate-brain.ts` statically. `/`, `/features` and
 * `/demo` downloaded and ran the whole app, and only then asked for the 47 KB landing chunk. With
 * both imports made dynamic the entry is 152,362 bytes (56 KB at gzip -9).
 *
 * Both regressions are ONE LINE that type-checks perfectly, and neither is visible in any test that
 * renders a screen, so the source is pinned: no static import of either module may come back. And
 * the guard `main.ts` asks before loading the hand-off is pinned to BE the hand-off's own first
 * question, so the cheap check can never disagree with the expensive one it stands in for.
 */
import { existsSync, readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { CONNECT_PATH, isConnectUrl } from "../src/mini/nav.js";

const root = readFileSync(new URL("../src/Root.vue", import.meta.url), "utf8");
const main = readFileSync(new URL("../src/main.ts", import.meta.url), "utf8");
const handOff = readFileSync(new URL("../src/state/activate-brain.ts", import.meta.url), "utf8");

/** Every `import … from "x"` and bare `import "x"` at statement level — never an `import("x")`. */
function staticImports(source: string): string[] {
  return [...source.matchAll(/^\s*import\s+(?:type\s+)?(?:[^"'();]*?\s+from\s+)?["']([^"']+)["']/gm)].map((m) => m[1]!);
}

describe("Root.vue", () => {
  it("has no static import of App.vue — the app is a chunk of its own", () => {
    expect(staticImports(root).filter((spec) => /(^|\/)App\.vue$/.test(spec))).toEqual([]);
    expect(root).toContain('const App = defineAsyncComponent(() => import("./App.vue"));');
  });

  it("still mounts it in the same place in the five-way order", () => {
    const order = ["<AvatarGallery v-if", "<FeaturesPage v-else-if", "<DemoPage v-else-if", '<App v-else-if="isApp" />', "<LandingPage v-else />"];
    const at = order.map((tag) => root.indexOf(tag));
    expect(at.every((i) => i > -1), JSON.stringify(at)).toBe(true);
    expect([...at].sort((a, b) => a - b)).toEqual(at);
  });

  it("imports no other screen statically either", () => {
    for (const screen of ["AvatarGallery.vue", "FeaturesPage.vue", "DemoPage.vue", "LandingPage.vue"]) {
      expect(staticImports(root).some((spec) => spec.endsWith(screen)), screen).toBe(false);
    }
  });
});

describe("main.ts", () => {
  it("has no static import of state/activate-brain", () => {
    expect(staticImports(main).filter((spec) => spec.includes("activate-brain"))).toEqual([]);
    expect(main).toContain('await import("./state/activate-brain.js")');
  });

  it("asks the cheap question first, and only loads the hand-off on the return page", () => {
    const guard = main.indexOf("if (!isConnectUrl(location.href)) return false;");
    const load = main.indexOf('await import("./state/activate-brain.js")');
    expect(guard).toBeGreaterThan(-1);
    expect(load).toBeGreaterThan(guard);
    // …and the guard comes from the module with no imports, not from the one it is avoiding.
    expect(staticImports(main)).toContain("./mini/nav.js");
  });

  it("uses the same predicate the hand-off opens with, so the two cannot disagree", () => {
    // `handOffOverblastReturn` returns false for any URL `isConnectUrl` refuses, before it reads
    // anything else — which is what makes skipping it off the return page a no-op, not a guess.
    const body = handOff.slice(handOff.indexOf("export async function handOffOverblastReturn("));
    const first = body.slice(body.indexOf("{", body.indexOf(")")));
    expect(first).toMatch(/const url = href \?\? [^\n]+\n\s+if \(!isConnectUrl\(url\)\) return false;/);
    expect(handOff).toMatch(/import \{ isConnectUrl \} from "\.\.\/mini\/nav\.js";/);
  });

  it("the guard answers true on the return page, with its query, and false on every other screen", () => {
    expect(isConnectUrl(`https://mini.0-0.chat${CONNECT_PATH}?code=c1&state=s1`)).toBe(true);
    expect(isConnectUrl(`https://mini.0-0.chat${CONNECT_PATH}/?credits=1`)).toBe(true);
    for (const path of ["/", "/features", "/demo", "/demo/sessions", "/app", "/connect/sponsored", "/avatars"]) {
      expect(isConnectUrl(`https://mini.0-0.chat${path}`), path).toBe(false);
    }
  });

  it("still mounts nothing before the hand-off has been offered", () => {
    const offer = main.indexOf("await offeredToAnotherTab()");
    const mount = main.indexOf('createApp(Root).mount("#app")');
    expect(offer).toBeGreaterThan(-1);
    expect(mount).toBeGreaterThan(offer);
  });
});

describe("what the entry imports", () => {
  it("is only the small shell modules — nothing that reaches the agent runtime", () => {
    // The list is the budget. A new entry here is a question to ask on purpose: every page of the
    // origin runs it before the page somebody came to read.
    expect(staticImports(main).sort()).toEqual(
      ["./Root.vue", "./i18n/i18n.js", "./mini/nav.js", "./shims.js", "./state/language.js", "./state/update.js", "./style.css", "vue"].sort(),
    );
  });
});

/**
 * THE LANDING DOES NOT REACH THE AGENT RUNTIME EITHER (2026-09-25, the second half).
 *
 * With the app off the entry, `/` still downloaded `agent-*.js` — 952 KB, 320 KB at gzip -9 — because
 * `EmbedSection.vue` and `InstallSetup.vue` imported `state/registry.ts` (and `InstallSetup` also
 * `state/activate-brain.ts` and `state/site-settings.ts`), and all three stand on `state/agent.ts`.
 * They now arrive by one dynamic import when `#install` nears the viewport
 * (`landing/install-setup.ts::loadInstallState`).
 *
 * A build would show a regression as a number; this shows it as a PATH. It walks the landing's static
 * import graph from `LandingPage.vue` — `.ts` and `.vue` alike, type-only imports and `import()`
 * skipped, exactly the edges rollup puts in the landing chunk's static closure — and names the chain
 * that reaches a forbidden module, so the failure says which import to make lazy.
 */
const SRC = resolve(dirname(fileURLToPath(import.meta.url)), "../src");

/** The module a relative specifier names, the way Vite resolves it here (`.js` written for `.ts`). */
function resolveSpec(from: string, spec: string): string | null {
  if (!spec.startsWith(".")) return null;
  const base = resolve(dirname(from), spec);
  for (const candidate of [base, base.replace(/\.js$/, ".ts"), `${base}.ts`, `${base}/index.ts`]) {
    if (/\.(ts|vue)$/.test(candidate) && existsSync(candidate)) return candidate;
  }
  return null;
}

/** Value imports only: `import type` is erased, and a dynamic `import()` is a chunk boundary. */
function valueImports(file: string): string[] {
  const source = readFileSync(file, "utf8");
  const code = file.endsWith(".vue") ? [...source.matchAll(/<script\b[^>]*>([\s\S]*?)<\/script>/g)].map((m) => m[1]).join("\n") : source;
  return [...code.matchAll(/^\s*import\s+(?!type\s)(?:[^"'();]*?\s+from\s+)?["']([^"']+)["']/gm)].map((m) => m[1]!);
}

/** Every module statically reachable from `start`, each with the chain that reached it. */
function staticGraph(start: string): Map<string, string[]> {
  const seen = new Map<string, string[]>([[start, [start]]]);
  const queue = [start];
  while (queue.length > 0) {
    const file = queue.shift()!;
    for (const spec of valueImports(file)) {
      const next = resolveSpec(file, spec);
      if (!next || seen.has(next)) continue;
      seen.set(next, [...seen.get(file)!, next]);
      queue.push(next);
    }
  }
  return seen;
}

describe("the landing's static import graph", () => {
  const graph = staticGraph(resolve(SRC, "landing/LandingPage.vue"));
  const chain = (file: string) => (graph.get(file) ?? []).map((f) => f.slice(SRC.length + 1)).join(" → ");

  it("is walked at all — the walker sees the band that used to reach the registry", () => {
    expect(graph.has(resolve(SRC, "landing/EmbedSection.vue"))).toBe(true);
    expect(graph.has(resolve(SRC, "landing/InstallSetup.vue"))).toBe(true);
    expect(graph.has(resolve(SRC, "landing/install-setup.ts"))).toBe(true);
  });

  it("would see such a path if there were one: the app's own graph reaches state/agent", () => {
    const app = staticGraph(resolve(SRC, "App.vue"));
    expect(app.has(resolve(SRC, "state/agent.ts"))).toBe(true);
    expect(app.has(resolve(SRC, "state/registry.ts"))).toBe(true);
  });

  it("never reaches state/registry, state/agent, or the two state modules that stand on them", () => {
    for (const forbidden of ["state/registry.ts", "state/agent.ts", "state/activate-brain.ts", "state/site-settings.ts"]) {
      expect(chain(resolve(SRC, forbidden)), forbidden).toBe("");
    }
  });

  it("reaches them only through the one dynamic import in install-setup.ts", () => {
    const loader = readFileSync(resolve(SRC, "landing/install-setup.ts"), "utf8");
    for (const spec of ["../state/registry.js", "../state/activate-brain.js", "../state/site-settings.js"]) {
      expect(loader).toContain(`import("${spec}")`);
    }
    for (const file of ["landing/EmbedSection.vue", "landing/InstallSetup.vue", "landing/install-setup.ts", "landing/registry-live.ts"]) {
      expect(valueImports(resolve(SRC, file)).filter((spec) => spec.includes("/state/")), file).toEqual([]);
    }
  });
});
