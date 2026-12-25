/**
 * THE PIN ON WHAT A VISITOR DOWNLOADS.
 *
 * `dist/embed/e.js` is one script on somebody else's website, fetched on every page load of every
 * site running the embed, and the whole product at level 0: search the site, open a page, have a
 * control outlined. On 2026-09-11 it was 167.7 KB raw / 56.7 KB gzipped, and the source map said why
 * — the agent runtime, agent-fs (git included), the owner's setup wizard and the registry client
 * were all in it, none of which a visitor at level 0 can reach.
 *
 * They are lazy modules now (`embed/src/modules.ts`). THIS TEST IS WHAT KEEPS THEM THERE, and it is
 * static on purpose: running the real vite build takes seconds and needs a disk, so instead it walks
 * the IMPORT GRAPH from `loader.ts` exactly as a bundler would — following relative imports, ignoring
 * `import type` (erased before a byte is emitted) — and fails if anything the split removed can be
 * reached again. A regression here is a value import someone added, and the message names the path.
 *
 * The counterpart at build time is the source map: `npx vite build --config vite.embed.config.ts
 * --sourcemap` and then check that no `packages/` source is listed in `e.js.map`. That check and
 * this one must agree; if they ever do not, this parser is what is wrong.
 */

import { existsSync, readFileSync } from "node:fs";
import { dirname, relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { edgesOf } from "./import-edges.js";

export { edgesOf };

const here = dirname(fileURLToPath(import.meta.url));
const appRoot = resolve(here, "../..");
const ENTRY = resolve(appRoot, "embed/src/loader.ts");

/** The four the embed must not carry at level 0. A `import type` from any of them is fine. */
const FORBIDDEN_PACKAGES = ["@00/agent-runtime", "@00/agent-fs", "@00/agent-models", "@00/shared"];

/** The modules that MOVED, by path. Reaching one of these from the loader is the regression. */
const LAZY_ONLY = [
  "embed/src/brain-impl.ts",
  // FORM FILLING (2026-09-27): the tool, its refusal rules and its description. Only a model calls it, and
  // every model turn is in `m/brain.js`, so `e.js` carries the `tools.fill` switch and nothing else.
  "embed/src/tools/page-fill.ts",
  // THE REASSURANCE AFTER A SERVER ERROR (2026-09-28): the bubble, the card and the note are `m/reassure.js`,
  // fetched only after a 5xx from the site was delivered; `e.js` carries the rule (`journey/reassure-rule.ts`).
  "embed/src/reassure/view.ts",
  "embed/src/reassure/model.ts",
  "embed/src/entries/reassure.ts",
  "embed/src/model-entry.ts",
  "embed/src/panel/setup.ts",
  "embed/src/panel/setup-model.ts",
  "embed/src/panel/wizard-model.ts",
  "embed/src/registry/client.ts",
  "embed/src/registry/device.ts",
  // The device challenge's solver (2026-09-27): the SHA-256 and its worker thread, reached only by the
  // client when it registers.
  "embed/src/registry/pow.ts",
  // The lead FORM — three inputs and four validation sentences only a site with a
  // registry can show, in an open panel, where `m/chat.js` already is. `leadPrompt` and the
  // presence line stay in the core; `registry/lead-form.ts` does not.
  "embed/src/registry/lead-form.ts",
  "embed/src/registry/bundle.ts",
  "embed/src/entries/brain.ts",
  "embed/src/entries/setup.ts",
  "embed/src/entries/registry.ts",
  // The bloub face: ~50 KB of vendored engine behind one `{ kind: "bloub" }` in a site's settings.
  "embed/src/avatar/bloub-dom.ts",
  "embed/src/entries/avatar.ts",
  // The Looks row of the owner's wizard: its order, its labels and its two glyphs. A visitor never
  // sees a picker, so none of it belongs in the script every page load fetches.
  "src/avatars/looks.ts",
  // WEBSITE FEEDBACK (2026-09-12). The pick overlay, the anchored bubble and the record they build are
  // `m/feedback.js`: `capabilities.feedback` is OFF by default, so most sites must not download a byte
  // of it, and a site that turned it on fetches it on the press of the pointer. The one thing that DOES
  // stay in the loader is `feedback/prompt.ts` — one sentence `systemContext()` builds per turn.
  "embed/src/feedback/pick.ts",
  "embed/src/feedback/element.ts",
  "embed/src/feedback/pick-state.ts",
  "embed/src/entries/feedback.ts",
  // THE JOURNEY'S SENDING HALF (2026-09-12). `capabilities.telemetry` is OFF by default, so the batching
  // loop is `m/telemetry.js` and most sites download none of it. The BUFFER, the console hook, the
  // trigger evaluator and the two renderers ARE in `e.js` and are asserted below: they run at level 0
  // with no network at all, and the evaluator is what a rule is read by.
  "embed/src/journey/telemetry.ts",
  "embed/src/entries/telemetry.ts",
  // The picture reducer, which the Looks row's "a picture" entry needs and nothing at level 0 does.
  "src/avatars/picture.ts",
  // THE LINKED WORKSPACE. A link is two owners agreeing in a fixed order,
  // so the overwhelming majority of sites running this embed have no workspace and must not download
  // the brain provider, the tool bridge or the transcript poster to find that out. What DOES stay in
  // the loader is `overblast/seam.ts`: the module name, the two sentences and one predicate.
  "embed/src/overblast/session.ts",
  "embed/src/overblast/provider.ts",
  "embed/src/overblast/tools.ts",
  "embed/src/overblast/transcript.ts",
  "embed/src/overblast/wire.ts",
  "embed/src/entries/overblast.ts",
  // THE WEBSITE CHAT'S VISITOR SIDE (website chat phase 3): history, the card, the menu and the basket,
  // the forms, the pinned strip and the human check are `m/visitor.js`, for a linked site whose worker
  // serves the door. What stays in the loader is `visitor/seam.ts` and `visitor/prefill.ts`.
  "embed/src/visitor/ui.ts",
  "embed/src/visitor/model.ts",
  "embed/src/visitor/door.ts",
  // Phase 5: the history's IndexedDB cache. `e.js` keeps only its database NAME (`clear.ts`), for the clear.
  "embed/src/visitor/history-cache.ts",
  "embed/src/entries/visitor.ts",
  // A VISITOR'S EMAIL, TO GET A REQUEST BACK: the token and address rules ride in `m/visitor.js`,
  // the field and "Find my requests" are `m/recover.js`. `e.js` keeps one regular expression that opens the
  // panel for the emailed link.
  "embed/src/visitor/recover-model.ts",
  "embed/src/visitor/recover.ts",
  "embed/src/entries/recover.ts",
  // A VISITOR'S VOICE NOTE: the decisions ride in `m/visitor.js`, the recorder, the bar and the
  // player are `m/voice.js`. `e.js` keeps one conditional (a line's attachment may bring its own node).
  "embed/src/visitor/voice-model.ts",
  "embed/src/visitor/voice.ts",
  "embed/src/entries/voice.ts",
  // THE EMBED, NEXT (2026-09-25). The request and security-policy half of more logs is `m/failures.js`
  // (resource timing read buffered, so it may arrive late; the failed LOADS stay in `errors.ts`), and
  // monitoring without the chat is `w.js` and, for a copy of `e.js` whose chat is off, `m/monitor.js`.
  "embed/src/journey/failures.ts",
  // Per-page suggested questions: the digest and the door client are the workspace module's; what
  // `e.js` keeps is the owner's per-path matcher (`suggest/by-path.ts`).
  "embed/src/overblast/suggest.ts",
  "embed/src/entries/failures.ts",
  // PAGE PROMPTS (2026-09-27): the line the chat says by itself and its 1-to-5 question are `m/prompts.js`,
  // fetched only for a page whose address carries `?obp=` or an app the registry stamped `pagePrompts`. The
  // hand-off to the workspace module (`prompts/engage.ts`) is a chunk the two lazy modules share. `e.js`
  // keeps one regular expression, one stamp read and the module's name.
  "embed/src/prompts/model.ts",
  "embed/src/prompts/controller.ts",
  "embed/src/prompts/view.ts",
  "embed/src/prompts/start.ts",
  "embed/src/prompts/engage.ts",
  "embed/src/entries/prompts.ts",
  // THE CHAT'S EXTRAS (2026-09-27): the page guide, transcript cards, human tool lines and the phone sheet's
  // lock are `m/chat.js`, fetched on the panel's first open. `e.js` keeps `panel/chat-seam.ts` (types and one
  // loader), `panel/stick.ts` and the plain ring in `page/dom-bridge.ts`.
  "embed/src/chat/mount.ts",
  "embed/src/chat/labels.ts",
  "embed/src/chat/cards.ts",
  "embed/src/chat/cards-model.ts",
  "embed/src/chat/guide.ts",
  "embed/src/chat/guide-model.ts",
  "embed/src/chat/phone.ts",
  "embed/src/chat/css.ts",
  "embed/src/chat/connection-view.ts",
  "embed/src/chat/promo.ts",
  "embed/src/chat/in-place.ts",
  "embed/src/entries/chat.ts",
  // PROBLEM REPORTS IN THE CHAT (2026-10-15): the page API the feedback library borrows the device through, the
  // capabilities, `report_problem`, the card, the door and the anchor are `m/report.js` and its two on-demand
  // chunks. `e.js` keeps the module's name and one idle call; the key's own refusal (`report/sign.ts`) is
  // `m/registry.js`'s.
  "embed/src/report/mount.ts",
  "embed/src/report/api.ts",
  "embed/src/report/caps.ts",
  "embed/src/report/tool.ts",
  "embed/src/report/card.ts",
  "embed/src/report/door.ts",
  "embed/src/report/own.ts",
  "embed/src/report/anchor.ts",
  "embed/src/report/decorate.ts",
  "embed/src/report/meet.ts",
  "embed/src/report/sign.ts",
  "embed/src/entries/report.ts",
  "embed/src/monitor/run.ts",
  "embed/src/entries/monitor.ts",
  "embed/src/monitor-entry.ts",
  "src/avatars/bloub/bloub.ts",
  "src/avatars/bloub/engine/index.ts",
];

interface Walk {
  files: string[];
  bare: Map<string, string[]>;
}

/**
 * A specifier as a file on disk.
 *
 * Three spellings, because the tree has all three: this app writes `./x.js` (NodeNext), the VENDORED
 * bloub engine writes `./x` with no extension at all, and a folder means its `index.ts`. A resolver
 * that only knew the first read the engine as a missing file the day the avatar module started
 * importing it.
 */
function sourceFor(base: string): string {
  const candidates = [base.replace(/\.js$/, ".ts"), `${base}.ts`, `${base}/index.ts`];
  return candidates.find((c) => existsSync(c)) ?? candidates[0]!;
}

/** What a bundler would pull in, following VALUE imports only, from one entry. */
function walkFrom(entry: string): Walk {
  const seen = new Set<string>();
  const bare = new Map<string, string[]>();
  const queue: { file: string; via: string[] }[] = [{ file: entry, via: [] }];
  while (queue.length) {
    const { file, via } = queue.shift()!;
    if (seen.has(file)) continue;
    seen.add(file);
    const trail = [...via, relative(appRoot, file)];
    for (const edge of edgesOf(readFileSync(file, "utf8"))) {
      if (edge.typeOnly) continue;
      if (!edge.specifier.startsWith(".")) {
        if (!bare.has(edge.specifier)) bare.set(edge.specifier, trail);
        continue;
      }
      queue.push({ file: sourceFor(resolve(dirname(file), edge.specifier)), via: trail });
    }
  }
  return { files: [...seen].map((f) => relative(appRoot, f)), bare };
}

describe("the embed core, as a bundler would build it", () => {
  const walk = walkFrom(ENTRY);

  it("reaches the modules level 0 actually needs, so the walk is a walk and not a typo", () => {
    // A parser that silently matched nothing would pass every assertion below it.
    expect(walk.files.length).toBeGreaterThan(20);
    for (const needed of [
      "embed/src/loader.ts",
      // The one sentence about a pointed element that `systemContext()` builds per turn (2026-09-12).
      "embed/src/feedback/prompt.ts",
      // The journey at level 0 (2026-09-12): the ring, the console hook, the rules and the two
      // renderers, none of which makes a call. `feedback/read.ts` is the two pure element readers the
      // buffer shares with the pointer's descriptor builder, and is the cheap half of `element.ts`.
      "embed/src/journey/journey.ts",
      "embed/src/journey/errors.ts",
      "embed/src/journey/triggers.ts",
      "embed/src/journey/render.ts",
      "embed/src/journey/watch.ts",
      "embed/src/journey/consent.ts",
      "embed/src/feedback/read.ts",
      "embed/src/panel/panel.ts",
      "embed/src/crawl/crawler.ts",
      "embed/src/index/site-index.ts",
      "embed/src/tools/index.ts",
      // The workspace SEAM is level 0 (2026-09-17): whether to fetch `m/overblast.js` at all is a
      // decision the loader takes from the card, and the sentence a visitor reads when a person takes
      // the conversation over has to be sayable before any module has loaded.
      "embed/src/overblast/seam.ts",
      // Website chat phase 3: the host page's claim, the deep link and the gear reader run at load.
      "embed/src/visitor/seam.ts",
      "embed/src/visitor/prefill.ts",
      "src/mini/mini-css.ts",
    ]) {
      expect(walk.files, needed).toContain(needed);
    }
  });

  it("imports NOTHING from the four packages except as a type", () => {
    for (const pkg of FORBIDDEN_PACKAGES) {
      const via = walk.bare.get(pkg);
      expect(via ? `${pkg} reached through ${via.join(" → ")}` : "none", pkg).toBe("none");
    }
    // Nor a deep path into one of them, which would dodge the exact-name check above.
    for (const specifier of walk.bare.keys()) {
      expect(FORBIDDEN_PACKAGES.some((p) => specifier.startsWith(`${p}/`)), specifier).toBe(false);
    }
  });

  it("cannot reach the brain, the wizard or the registry client", () => {
    for (const lazy of LAZY_ONLY) expect(walk.files, lazy).not.toContain(lazy);
  });

  it("carries the face a site chose, but never the engine behind one of them", () => {
    // The pixel face is a string of `<rect>`s and the choice is a plain value, so both are in `e.js`
    // and a site on the default face makes no extra request at all. The bloub engine is not, and the
    // seam must reach it only through the module loader.
    expect(walk.files).toContain("src/avatars/choice.ts");
    expect(walk.files).toContain("embed/src/panel/avatar-seam.ts");
    const seam = readFileSync(resolve(appRoot, "embed/src/panel/avatar-seam.ts"), "utf8");
    expect(seam).toContain("AVATAR_MODULE");
  });

  it("keeps the markdown renderer out of the core, and the highlighter out of the chat's path", () => {
    // 2026-10-15: the renderer is `m/chat.js`'s, handed to the panel as it mounts (`ChatHost.markdown`), so
    // `e.js` carries none of it. The chat module uses `renderMarkdownPlain`, which does not reach the 9 KB
    // tokeniser, so the bundler drops it as dead code; asserted at the CALL, because the import edge is real.
    expect(walkFrom(ENTRY).files).not.toContain("src/lib/markdown-lite.ts");
    const chat = readFileSync(resolve(appRoot, "embed/src/chat/mount.ts"), "utf8");
    expect(chat).toContain("host.markdown?.(renderMarkdownPlain)");
    expect(chat).not.toMatch(/\brenderMarkdown\(/);
  });

  it("keeps every lazy module behind the one loader in modules.ts", () => {
    const modules = readFileSync(resolve(appRoot, "embed/src/modules.ts"), "utf8");
    for (const name of ["/m/brain.js", "/m/setup.js", "/m/registry.js", "/m/avatar.js", "/m/feedback.js", "/m/telemetry.js", "/m/overblast.js", "/m/chat.js", "/m/report.js"]) {
      expect(modules, name).toContain(name);
    }
    // The specifier must stay computed, or the bundler resolves it and inlines what it points at.
    expect(modules).toContain("@vite-ignore");
  });
});

describe("the lazy modules, as their own bundles", () => {
  it("each entry pulls its own half and nothing of the others", () => {
    const brain = walkFrom(resolve(appRoot, "embed/src/entries/brain.ts"));
    // The LIGHT subpath and never the index, which re-exports the owned agent's whole tool set
    // (packages/agent-runtime/src/light.ts; runtime-import-graph.test.ts walks what it reaches).
    expect(brain.bare.has("@00/agent-runtime/light")).toBe(true);
    expect(brain.bare.has("@00/agent-runtime")).toBe(false);
    expect(brain.bare.has("@00/agent-models")).toBe(true);
    expect(brain.files).not.toContain("embed/src/panel/setup.ts");
    expect(brain.files).not.toContain("embed/src/registry/client.ts");

    const setup = walkFrom(resolve(appRoot, "embed/src/entries/setup.ts"));
    expect(setup.files).toContain("embed/src/panel/setup.ts");
    expect(setup.bare.has("@00/agent-runtime")).toBe(false);

    const registry = walkFrom(resolve(appRoot, "embed/src/entries/registry.ts"));
    expect(registry.files).toContain("embed/src/registry/client.ts");
    expect(registry.files).toContain("embed/src/registry/device.ts");
    // The lead form rides with the chat's extras (2026-12-25): a site that is only monitored fetches the client without it.
    expect(registry.files).not.toContain("embed/src/registry/lead-form.ts");
    expect(walkFrom(resolve(appRoot, "embed/src/entries/chat.ts")).files).toContain("embed/src/registry/lead-form.ts");
    expect(registry.files).toContain("src/i18n/i18n.ts");
    expect(registry.files).not.toContain("embed/src/panel/panel.ts");
    expect(registry.bare.size).toBe(0);

    const feedback = walkFrom(resolve(appRoot, "embed/src/entries/feedback.ts"));
    expect(feedback.files).toContain("embed/src/feedback/pick.ts");
    expect(feedback.files).toContain("embed/src/feedback/element.ts");
    // Its own copy of the i18n table, like the registry module's: a separate bundle is a separate graph.
    expect(feedback.files).toContain("src/i18n/i18n.ts");
    expect(feedback.files).not.toContain("embed/src/panel/panel.ts");
    expect(feedback.bare.size).toBe(0);

    // The chat's extras draw into the panel through the seam and never import it, the visitor module or
    // the basket: a price on a card is written small in `chat/cards-model.ts` for exactly that reason.
    const chat = walkFrom(resolve(appRoot, "embed/src/entries/chat.ts"));
    expect(chat.files).toContain("embed/src/chat/guide.ts");
    expect(chat.files).not.toContain("embed/src/panel/panel.ts");
    expect(chat.files).not.toContain("embed/src/visitor/model.ts");
    expect(chat.bare.size).toBe(0);

    const telemetry = walkFrom(resolve(appRoot, "embed/src/entries/telemetry.ts"));
    expect(telemetry.files).toContain("embed/src/journey/telemetry.ts");
    // The LOOP and nothing else: the signing and the route are `m/registry.js`, which this module takes
    // as a `TelemetryWire` rather than importing — one key, one signer, one place a body is built.
    expect(telemetry.files).not.toContain("embed/src/registry/client.ts");
    expect(telemetry.files).not.toContain("embed/src/panel/panel.ts");
    expect(telemetry.bare.size).toBe(0);

    const overblast = walkFrom(resolve(appRoot, "embed/src/entries/overblast.ts"));
    expect(overblast.files).toContain("embed/src/overblast/provider.ts");
    expect(overblast.files).toContain("embed/src/overblast/transcript.ts");
    // The PROVIDER and nothing under it: the agent loop is `m/brain.js`, which is already in the
    // browser by the time a workspace brain is given to one, and two copies of it would be two.
    expect(overblast.bare.has("@00/agent-models")).toBe(true);
    expect(overblast.bare.has("@00/agent-runtime")).toBe(false);
    expect(overblast.files).not.toContain("embed/src/brain-impl.ts");
    // The device KEY stays in `m/registry.js`: this module is handed one signature at a time.
    expect(overblast.files).not.toContain("embed/src/registry/device.ts");
    expect(overblast.files).not.toContain("embed/src/registry/client.ts");
    expect(overblast.files).not.toContain("embed/src/panel/panel.ts");

    // Problem reports: the page API and the tool, and NOT the device key, which signs in `m/registry.js` beside
    // the refusal; nor the panel, which it is handed.
    const report = walkFrom(resolve(appRoot, "embed/src/entries/report.ts"));
    expect(report.files).toContain("embed/src/report/api.ts");
    expect(report.files).toContain("embed/src/report/tool.ts");
    expect(report.files).not.toContain("embed/src/registry/device.ts");
    expect(report.files).not.toContain("embed/src/registry/client.ts");
    expect(report.files).not.toContain("embed/src/report/sign.ts");
    expect(report.files).not.toContain("embed/src/panel/panel.ts");
    expect(report.bare.size).toBe(0);

    const avatar = walkFrom(resolve(appRoot, "embed/src/entries/avatar.ts"));
    expect(avatar.files).toContain("src/avatars/bloub/engine/engine.ts");
    // No framework behind a face: `vite.modules.config.ts` has no Vue plugin, and a runtime would be
    // ~60 KB on top of the engine it is there to draw.
    expect(avatar.bare.has("vue")).toBe(false);
    expect(avatar.files).not.toContain("embed/src/panel/panel.ts");
    expect(avatar.bare.size).toBe(0);
  });
});

describe("the edge reader itself", () => {
  it("tells a type import from a value one", () => {
    const source = [
      'import type { A } from "./a.js";',
      'import { type B, c } from "./b.js";',
      'import { type D, type E } from "./d.js";',
      'import "./side.js";',
      'export type { F } from "./f.js";',
      'export { g } from "./g.js";',
    ].join("\n");
    const byName = Object.fromEntries(edgesOf(source).map((e) => [e.specifier, e.typeOnly]));
    expect(byName).toEqual({
      "./a.js": true,
      "./b.js": false,
      "./d.js": true,
      "./side.js": false,
      "./f.js": true,
      "./g.js": false,
    });
  });

  it("does not read a sentence in a comment as an import", () => {
    expect(edgesOf('/* import { x } from "@00/agent-runtime" */\n// import y from "./z.js"\n')).toEqual([]);
  });
});
