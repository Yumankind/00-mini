/**
 * THE WORKSPACE IS WHERE A WEBSITE CHAT IS CONFIGURED.
 *
 *  · the special tools (`tools.crawl`, `tools.localAi`, `tools.fill`): read, defaulted, and enforced;
 *  · the carrier says `bundle` when the settings door answered the agent's own `site.json`, and
 *    `workspace` only when a workspace document is in force;
 *  · with the workspace carrier, the owner's gear is a read-only summary with a link, not the wizard;
 *  · the face preview page the console frames: its request reader and its headers.
 */
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { VISITOR_FORBIDDEN_MARKERS } from "../../../../scripts/check-embed-bundle.mjs";
import { describe, expect, it } from "vitest";
import {
  DEFAULT_SITE_CONFIG,
  DEFAULT_TOOLS,
  TOOL_KEYS,
  ownerSetupOffered,
  resolveSiteConfig,
  toolOn,
  validateSiteConfig,
} from "../../embed/src/site-config.js";
import { applySpecialTools } from "../../embed/src/tools/index.js";
import {
  GRID_MESSAGE,
  PREVIEW_MESSAGE,
  decodePreviewQuery,
  gridStep,
  readGridRequest,
  readPreviewRequest,
} from "../../embed/src/entries/preview.js";
import { FACE_PREVIEW_PATH, PREVIEW_CSP, PREVIEW_FRAME_ANCESTORS, headersFor, kindFor } from "../../../infinite-site/src/headers.js";

const src = (path: string) => readFileSync(new URL(`../../${path}`, import.meta.url), "utf8");

describe("the special tools", () => {
  it("are the reader and the offer on, form filling off, when the document says nothing, and the document stays as it was", () => {
    const { config, notes } = validateSiteConfig({ intro: { name: "Shop" } });
    expect(config.tools).toBeUndefined();
    expect("tools" in config).toBe(false);
    expect(notes).toEqual([]);
    for (const key of TOOL_KEYS) expect(toolOn(config, key)).toBe(key !== "fill");
    expect(DEFAULT_TOOLS).toEqual({ crawl: true, localAi: true, fill: false, reassure: true });
    expect("tools" in DEFAULT_SITE_CONFIG).toBe(false);
  });

  it("is written complete when a document carries the block, an unknown tool dropped and said", () => {
    const { config, notes } = validateSiteConfig({ tools: { crawl: false, scraperPro: true } });
    expect(config.tools).toEqual({ crawl: false, localAi: true, fill: false, reassure: true });
    expect(toolOn(config, "crawl")).toBe(false);
    expect(notes.join(" ")).toContain("tools: unknown scraperPro dropped");
  });

  it("keeps the default for a value that is not a boolean, and says so", () => {
    const { config, notes } = validateSiteConfig({ tools: { localAi: "off" } });
    expect(config.tools).toEqual({ crawl: true, localAi: true, fill: false, reassure: true });
    expect(notes.some((n) => n.startsWith("tools.localAi"))).toBe(true);
  });

  it("offers no download on a workspace's chat unless its owner asked for it (2026-12-25)", () => {
    const read = (more: Record<string, unknown>) => toolOn(validateSiteConfig({ ownerKind: "workspace", ...more }).config, "localAi");
    expect(read({})).toBe(false);
    expect(read({ tools: { fill: true } })).toBe(false);
    expect(read({ tools: { localAi: true } })).toBe(true);
    expect(read({ brain: { mode: "local" } })).toBe(true);
    expect(read({ brain: { mode: "recommended" } })).toBe(false);
    // Nothing else moves, and a chat of its own keeps the offer: it may have no other brain.
    expect(validateSiteConfig({ ownerKind: "workspace", tools: { fill: true } }).config.tools).toEqual({ crawl: true, localAi: false, fill: true, reassure: true });
    expect(toolOn(validateSiteConfig({}).config, "localAi")).toBe(true);
  });

  it("keeps the reassurance after a server error on unless the document turns it off with a real false", () => {
    expect(toolOn(validateSiteConfig({}).config, "reassure")).toBe(true);
    expect(toolOn(validateSiteConfig({ tools: { reassure: false } }).config, "reassure")).toBe(false);
    const { config, notes } = validateSiteConfig({ tools: { reassure: "off" } });
    expect(toolOn(config, "reassure")).toBe(true);
    expect(notes.some((n) => n.startsWith("tools.reassure"))).toBe(true);
  });

  it("turns form filling on only for a real true", () => {
    expect(toolOn(validateSiteConfig({ tools: { fill: true } }).config, "fill")).toBe(true);
    const { config, notes } = validateSiteConfig({ tools: { fill: "yes" } });
    expect(toolOn(config, "fill")).toBe(false);
    expect(notes.some((n) => n.startsWith("tools.fill"))).toBe(true);
  });

  it("takes site_crawl out of the table when the local page reader is off, and nothing else", () => {
    const table = ["site_pages", "site_search", "site_crawl", "page_open"].map((name) => ({ schema: { name } })) as never[];
    const off = applySpecialTools(table, { tools: { crawl: false, localAi: true, fill: false, reassure: true } }) as unknown as { schema: { name: string } }[];
    expect(off.map((t) => t.schema.name)).toEqual(["site_pages", "site_search", "page_open"]);
    expect(applySpecialTools(table, {})).toBe(table);
    expect(applySpecialTools(table, { tools: { crawl: true, localAi: false, fill: false, reassure: true } })).toBe(table);
  });

  it("takes page_fill out unless form filling is on", () => {
    const table = ["page_current", "page_fill", "page_highlight"].map((name) => ({ schema: { name } })) as never[];
    const names = (config: Parameters<typeof applySpecialTools>[1]) =>
      (applySpecialTools(table, config) as unknown as { schema: { name: string } }[]).map((t) => t.schema.name);
    expect(names({})).toEqual(["page_current", "page_highlight"]);
    expect(names({ tools: { crawl: true, localAi: true, fill: false, reassure: true } })).toEqual(["page_current", "page_highlight"]);
    expect(names({ tools: { crawl: true, localAi: true, fill: true, reassure: true } })).toEqual(["page_current", "page_fill", "page_highlight"]);
  });

  it("is applied where the loader builds the table, and the panel draws no offer with localAi off", () => {
    const loader = src("embed/src/loader.ts");
    expect(loader).toContain("const tools = applySpecialTools(buildSiteTools({");
    expect(loader).toContain("}, capabilities), config);");
    const panel = src("embed/src/panel/panel.ts");
    expect(panel).toContain('const offerLocal = toolOn(deps.config, "localAi");');
    expect(panel).toContain("if (!brain && offerLocal && deps.localAi.blocked) {");
    expect(panel).toContain("} else if (!brain && offerLocal) {");
  });
});

describe("the launcher's word", () => {
  it("is cut at 32 as it always was, and now says so", () => {
    const { config, notes } = validateSiteConfig({ appearance: { launcherLabel: "x".repeat(40) } });
    expect(config.appearance.launcherLabel).toBe("x".repeat(32));
    expect(notes.some((n) => n.startsWith("appearance.launcherLabel"))).toBe(true);
    expect(validateSiteConfig({ appearance: { launcherLabel: "Ask us" } }).notes).toEqual([]);
  });
});

describe("which document is in force", () => {
  it("calls the settings door's answer the workspace's only when the worker said so", () => {
    expect(resolveSiteConfig({ remote: { intro: { name: "A" } }, remoteSource: "workspace" }).carrier).toBe("workspace");
    expect(resolveSiteConfig({ remote: { intro: { name: "A" } }, remoteSource: "bundle" }).carrier).toBe("bundle");
    // A copy held from before `source` was kept, or a host serving the bare file: the carrier's old name.
    expect(resolveSiteConfig({ remote: { intro: { name: "A" } } }).carrier).toBe("workspace");
    expect(resolveSiteConfig({ remote: { intro: { name: "A" } }, remoteSource: "" }).carrier).toBe("workspace");
  });

  it("hands the loader the worker's source", () => {
    expect(src("embed/src/loader.ts")).toContain("remoteSource: remoteConfig?.source ?? null,");
  });
});

describe("a visitor never meets the owner's settings on a workspace-controlled chat", () => {
  it("draws no gear where a workspace document is in force, whatever the snippet says", () => {
    // A 00 Mini's own snippet (a link key, no app id) offers the gear on its own settings...
    const mini = { ref: "ia_abcdefgh", linkPub: "x".repeat(43) };
    expect(ownerSetupOffered(mini, null, "site-file")).toBe(true);
    expect(ownerSetupOffered(mini, null, "bundle")).toBe(true);
    // ...and never once the workspace's document is the one in force: the gear is on EVERY visitor's
    // panel, so a summary saying who manages the chat would be shown to strangers.
    expect(ownerSetupOffered(mini, null, "workspace")).toBe(false);
    expect(ownerSetupOffered(null, null, "workspace")).toBe(false);
    // The short snippet and a workspace-owned snippet stay without one, as before.
    expect(ownerSetupOffered(mini, "iaa_abc", "bundle")).toBe(false);
    expect(ownerSetupOffered({ appId: "iaa_abc" }, null, "defaults")).toBe(false);
  });

  it("is the gate the loader passes the resolved carrier to, and the panel's only gear and setup nudge read it", () => {
    const loader = src("embed/src/loader.ts");
    expect(loader).toContain("const ownerSetup = ownerSetupOffered(snippetSite, srcAppId, resolved.carrier) && !workspaceOwnedConfig(");
    expect(loader).toContain('const needsSetup = resolved.carrier === "defaults" && ownerSetup;');
    const panel = src("embed/src/panel/panel.ts");
    // The one gear, drawn only when offered; the one path to the setup module is its click.
    expect(panel).toContain('deps.ownerSetup === false ? [close] : [gear, close]');
    expect(panel.match(/openSetup\(\)/g)?.length).toBe(1);
    expect(panel).toContain('gear.addEventListener("click", () => void openSetup());');
    expect(panel).toContain("let unset = deps.needsSetup && deps.ownerSetup !== false;");
    expect(loader.replace("if (/00recover=/.test(location.hash)) handle.open();", "")).not.toMatch(/location\.hash|openSetup|renderSetup/);
    expect(panel).not.toMatch(/location\.hash/);
  });

  it("draws nothing if the wizard were ever asked for on the workspace carrier", () => {
    const setup = src("embed/src/panel/setup.ts");
    const start = setup.indexOf("export function renderSetup(");
    expect(setup.slice(start, start + 800)).toContain('if (opts.carrier === "workspace") return { open() {}, close() {}, isOpen: () => false };');
  });

  it("carries the owner's words nowhere a visitor downloads: no embed source, no language file", () => {
    const walk = (dir: string): string[] =>
      readdirSync(dir, { withFileTypes: true }).flatMap((d) => (d.isDirectory() ? walk(join(dir, d.name)) : [join(dir, d.name)]));
    const embed = fileURLToPath(new URL("../../embed/src", import.meta.url));
    for (const file of walk(embed)) expect(readFileSync(file, "utf8")).not.toContain("Managed in your workspace settings");
    const i18n = fileURLToPath(new URL("../../public/i18n", import.meta.url));
    for (const file of readdirSync(i18n)) expect(readFileSync(join(i18n, file), "utf8")).not.toContain("Managed in your workspace settings");
    expect(VISITOR_FORBIDDEN_MARKERS).toContain("Managed in your workspace settings");
  });
});

describe("the face preview the console frames", () => {
  it("draws a face only after the embed's own validator accepts it", () => {
    const ok = readPreviewRequest({ type: PREVIEW_MESSAGE, avatar: { kind: "bloub", shape: "cloud", color: "vert" }, launcher: "face", label: " Help " });
    expect(ok).toMatchObject({ avatar: { kind: "bloub", shape: "cloud", color: "vert" }, valid: true, launcher: "face", label: "Help" });
    const bad = readPreviewRequest({ type: PREVIEW_MESSAGE, avatar: { kind: "bloub", shape: "banana", color: "vert" } });
    expect(bad).toMatchObject({ avatar: { kind: "pixel", face: "00" }, valid: false });
    expect(readPreviewRequest({ type: "something-else" })).toBeNull();
    expect(readPreviewRequest("nope")).toBeNull();
    expect(readPreviewRequest({ launcher: "bubble", theme: "sepia" })).toMatchObject({ launcher: "face-label", theme: "auto", label: "Ask us" });
  });

  it("reads a first paint from ?c=", () => {
    const json = JSON.stringify({ avatar: { kind: "pixel", face: "robot" }, theme: "dark" });
    const c = Buffer.from(json).toString("base64").replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
    expect(decodePreviewQuery(`?c=${c}`)).toMatchObject({ avatar: { kind: "pixel", face: "robot" }, theme: "dark", valid: true });
    expect(decodePreviewQuery("?c=%%%")).toBeNull();
    expect(decodePreviewQuery("")).toBeNull();
  });

  it("listens to its parent only, and imports the embed's renderer rather than a copy", () => {
    const entry = src("embed/src/entries/preview.ts");
    expect(entry).toContain("if (event.source !== win.parent) return;");
    expect(entry).toContain('import { mountFace, type FaceHandle } from "../panel/avatar-seam.js";');
    expect(src("embed/vite.modules.config.ts")).toContain('preview: "embed/src/entries/preview.ts",');
    const page = src("public/face-preview.html");
    expect(page).toContain('<script type="module" src="/m/preview.js"></script>');
    expect(page).toContain('id="face"');
    expect(page).toContain('id="pill"');
    expect(page).toContain("prefers-color-scheme: dark");
  });

  it("draws the whole family as a grid, each tile a face the embed's own validator accepts", () => {
    const shapes = ["circle", "pebble", "squircle", "capsule", "triangle", "hexagon", "cloud", "droplet"];
    const bloub = readGridRequest({ type: GRID_MESSAGE, kind: "bloub", color: "#1f8a70", selected: "cloud", options: [...shapes, "banana"].map((value) => ({ value, label: value })) })!;
    expect(bloub.options.map((o) => o.value)).toEqual(shapes); // "banana" is not a body: no tile
    expect(bloub.options.every((o) => o.choice.kind === "bloub" && o.choice.color === "#1f8a70")).toBe(true);
    expect(bloub).toMatchObject({ kind: "bloub", selected: "cloud", disabled: false, theme: "auto" });
    // A colour the embed cannot paint draws no tile at all, rather than a black one.
    expect(readGridRequest({ type: GRID_MESSAGE, kind: "bloub", color: "chartreuse", options: [{ value: "cloud", label: "Cloud" }] })!.options).toEqual([]);
    const pixel = readGridRequest({ type: GRID_MESSAGE, kind: "pixel", options: ["00", "cat", "dragon"].map((value) => ({ value, label: value })), disabled: true })!;
    expect(pixel.options.map((o) => o.value)).toEqual(["00", "cat"]);
    expect(pixel.disabled).toBe(true);
    expect(readGridRequest({ type: PREVIEW_MESSAGE, kind: "bloub", options: [] })).toBeNull();
    expect(readGridRequest({ type: GRID_MESSAGE, kind: "image", options: [] })).toBeNull();
    const many = readGridRequest({ type: GRID_MESSAGE, kind: "pixel", options: Array.from({ length: 40 }, () => ({ value: "cat", label: "Cat" })) })!;
    expect(many.options.length).toBe(16);
  });

  it("moves the selection with the arrow keys, round the ends, as a radio group does", () => {
    expect(gridStep(0, 8, "ArrowRight")).toBe(1);
    expect(gridStep(7, 8, "ArrowRight")).toBe(0);
    expect(gridStep(0, 8, "ArrowLeft")).toBe(7);
    expect(gridStep(3, 8, "ArrowDown")).toBe(4);
    expect(gridStep(3, 8, "Home")).toBe(0);
    expect(gridStep(3, 8, "End")).toBe(7);
    expect(gridStep(3, 8, "a")).toBe(3);
    expect(gridStep(0, 0, "ArrowRight")).toBe(-1);
  });

  it("posts a pick to its parent only, tiles are radios with a roving tab stop, and the parent's selected is what stays", () => {
    const entry = src("embed/src/entries/preview.ts");
    expect(entry).toContain('tile.setAttribute("role", "radio");');
    expect(entry).toContain('tile.setAttribute("aria-checked", String(option.value === req.selected));');
    expect(entry).toContain("tile.tabIndex = i === focusAt ? 0 : -1;");
    expect(entry).toContain("tell({ type: GRID_PICK, kind: current.kind, value });");
    expect(entry.match(/if \(event\.source !== win\.parent\) return;/g)?.length).toBe(2);
    const page = src("public/face-preview.html");
    expect(page).toContain('<div id="grid" role="radiogroup" aria-label="Faces"></div>');
    expect(page).toContain('.tile[aria-checked="true"]');
    expect(page).toContain("flex-wrap: wrap");
  });

  it("is served with its own policy: framed by the console, not isolated, nothing but this origin's scripts", () => {
    expect(kindFor(FACE_PREVIEW_PATH)).toBe("preview");
    expect(kindFor(`${FACE_PREVIEW_PATH}.html`)).toBe("preview");
    const h = headersFor(FACE_PREVIEW_PATH, "preview");
    expect(h["cross-origin-embedder-policy"]).toBeUndefined();
    expect(h["cross-origin-opener-policy"]).toBeUndefined();
    expect(h["cross-origin-resource-policy"]).toBe("cross-origin");
    expect(h["content-security-policy"]).toBe(PREVIEW_CSP);
    expect(PREVIEW_CSP).toContain("frame-ancestors https://console.overblast.app");
    expect(PREVIEW_CSP).toContain("script-src 'self'");
    expect(PREVIEW_CSP).not.toContain("unsafe-eval");
    expect(PREVIEW_FRAME_ANCESTORS).toContain("https://console.overblast.app");
    // Every other document keeps the shell's isolation.
    expect(kindFor("/index.html")).toBe("document");
  });
});
