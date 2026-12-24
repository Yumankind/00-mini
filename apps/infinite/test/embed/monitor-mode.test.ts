/**
 * CHAT AND MONITORING, SEPARATELY.
 *
 * The rule (`embed/src/monitor/mode.ts`), its copy in the site Worker (`apps/infinite-site/src/embed-mode.ts`)
 * held equal case by case, what the settings validator makes of the two switches and the workspace's
 * stamp, and which file the site Worker serves for a snippet.
 */

import { readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { afterEach, describe, expect, it, vi } from "vitest";
import { chatOn, embedMode, monitoringOn } from "../../embed/src/monitor/mode.js";
import { validateSiteConfig } from "../../embed/src/site-config.js";
import { embedModeOf, loaderFor } from "../../../infinite-site/src/embed-mode.js";
import worker from "../../../infinite-site/src/index.js";

const HERE = dirname(fileURLToPath(import.meta.url));
const loader = readFileSync(resolve(HERE, "../../embed/src/loader.ts"), "utf8");

const CASES: Array<[string, unknown, "chat" | "monitor" | "off"]> = [
  ["a document with neither key (every site in service)", {}, "chat"],
  ["telemetry on, no switches", { capabilities: { telemetry: true } }, "chat"],
  ["chat off, telemetry on", { chat: false, capabilities: { telemetry: true } }, "monitor"],
  ["chat off, nothing else", { chat: false }, "off"],
  ["chat off, monitoring on explicitly", { chat: false, monitoring: true }, "monitor"],
  ["chat off, monitoring off beats telemetry on", { chat: false, monitoring: false, capabilities: { telemetry: true } }, "off"],
  ["the workspace switch off, telemetry on (an existing site keeps monitoring)", { workspaceSwitch: "off", capabilities: { telemetry: true } }, "monitor"],
  ["the workspace switch off, chat true in the document", { chat: true, workspaceSwitch: "off", monitoring: true }, "monitor"],
  ["the workspace switch off, no monitoring", { workspaceSwitch: "off" }, "off"],
  ["a stamp that is not off", { workspaceSwitch: "on" }, "chat"],
  ["not an object", null, "chat"],
  ["an array", [], "chat"],
];

describe("the rule", () => {
  it.each(CASES)("%s", (_name, raw, mode) => {
    expect(embedMode(raw)).toBe(mode);
    expect(chatOn(raw)).toBe(mode === "chat");
  });

  it("the site Worker's copy answers every case the same (drift)", () => {
    for (const [name, raw] of CASES) expect(embedModeOf(raw), name).toBe(embedMode(raw));
  });

  it("monitoring is the old telemetry switch unless the document names it", () => {
    expect(monitoringOn({ capabilities: { telemetry: true } })).toBe(true);
    expect(monitoringOn({ monitoring: false, capabilities: { telemetry: true } })).toBe(false);
    expect(monitoringOn({})).toBe(false);
  });
});

describe("the settings validator", () => {
  it("leaves a document without the keys as it was (no chat key written, telemetry as set)", () => {
    const { config } = validateSiteConfig({ capabilities: { telemetry: true } });
    expect(config.chat).toBeUndefined();
    expect(config.monitoring).toBeUndefined();
    expect(config.capabilities.telemetry).toBe(true);
  });

  it("reads chat off from the document or from the workspace's stamp, and says which in the notes", () => {
    const own = validateSiteConfig({ chat: false });
    expect(own.config.chat).toBe(false);
    expect(own.notes).toContain("chat is switched off for this site");
    const stamped = validateSiteConfig({ workspaceSwitch: "off", ownerKind: "workspace" });
    expect(stamped.config.chat).toBe(false);
    expect(stamped.notes).toContain("the workspace's website switch is off: no chat on this site");
    // The stamps are known keys now, not "unknown field(s) dropped".
    expect(stamped.notes.join(" ")).not.toContain("unknown field");
  });

  it("an explicit monitoring switch sets capabilities.telemetry, so every reader of the old name agrees", () => {
    expect(validateSiteConfig({ monitoring: true }).config.capabilities.telemetry).toBe(true);
    const off = validateSiteConfig({ monitoring: false, capabilities: { telemetry: true } }).config;
    expect(off.capabilities.telemetry).toBe(false);
    expect(off.monitoring).toBe(false);
  });
});

describe("the chat loader honours the switch itself", () => {
  it("draws nothing and loads only the monitoring module when chat is off (source)", () => {
    const branch = loader.slice(loader.indexOf("if (config.chat === false) {"));
    const body = branch.slice(0, branch.indexOf("\n  }\n") + 4);
    expect(body).toContain("loadModule<MonitorModule>(productHost, MONITOR_MODULE)");
    expect(body).toContain("if (config.capabilities.telemetry)");
    expect(body).toMatch(/return \{ ref, carrier: resolved\.carrier, open: \(\) => \{\}/);
    // Before the panel, the crawl, the language and the brain are ever touched.
    const at = loader.indexOf("if (config.chat === false) {");
    for (const later of ["loadLanguage(wanted", "new Crawler(", "createPanel(", "attachShadow("]) {
      expect(loader.indexOf(later), later).toBeGreaterThan(at);
    }
  });
});

describe("which loader the site Worker serves", () => {
  afterEach(() => vi.restoreAllMocks());
  const BASE = { INFINITE_API_BASE: "https://brain.deployd.network/infinite" };
  const doc = (config: unknown, status = 200) =>
    vi.fn(async () => new Response(JSON.stringify({ appId: "iaa_abc", source: "workspace", config }), { status })) as unknown as typeof fetch;

  it("serves w.js for a workspace app whose chat is off, and asks the public settings door for it", async () => {
    const f = doc({ chat: false, monitoring: true });
    const got = await loaderFor(new URL("https://mini.0-0.chat/e/iaa_abc123.js"), BASE, f);
    expect(got).toEqual({ file: "/w.js", mode: "monitor" });
    expect((f as unknown as { mock: { calls: unknown[][] } }).mock.calls[0]![0]).toBe("https://brain.deployd.network/infinite/apps/iaa_abc123/site-config");
    expect(await loaderFor(new URL("https://mini.0-0.chat/e/iaa_abc123.js"), BASE, doc({ workspaceSwitch: "off" }))).toEqual({ file: "/w.js", mode: "off" });
  });

  it("serves e.js on every doubt", async () => {
    const off = doc({ chat: false, monitoring: true });
    const at = (path: string, env: { INFINITE_API_BASE?: string } = BASE, f = off) => loaderFor(new URL(`https://mini.0-0.chat${path}`), env, f);
    expect((await at("/e/iaa_abc123.js?chat=1")).file).toBe("/e.js"); // handed back by w.js
    expect((await at("/e/ia_mfx2k3_abcdefghijkl.js")).file).toBe("/e.js"); // a ref: a 00 Mini's snippet
    expect((await at("/e/iaa_abc123.js", {})).file).toBe("/e.js"); // no registry configured
    expect((await at("/e/iaa_abc123.js", BASE, doc(null, 404))).file).toBe("/e.js");
    expect((await at("/e/iaa_abc123.js", BASE, vi.fn(async () => { throw new Error("down"); }) as unknown as typeof fetch)).file).toBe("/e.js");
    expect((await at("/e/iaa_abc123.js", BASE, doc({ capabilities: { telemetry: true } }))).file).toBe("/e.js"); // chat on
    expect(off).not.toHaveBeenCalledWith(expect.stringContaining("ia_mfx2k3"), expect.anything());
  });

  it("answers the chosen file through the Worker, with the one header that says which", async () => {
    vi.stubGlobal("fetch", doc({ chat: false, capabilities: { telemetry: true } }));
    const env = {
      ...BASE,
      ASSETS: {
        fetch: async (request: Request) => {
          const path = new URL(request.url).pathname;
          return path === "/w.js" || path === "/e.js" ? new Response(`/*${path}*/`, { status: 200 }) : new Response("nf", { status: 404 });
        },
      },
      MODELS: {},
    } as unknown as Parameters<typeof worker.fetch>[1];
    const res = await worker.fetch(new Request("https://mini.0-0.chat/e/iaa_abc123.js"), env);
    expect(await res.text()).toBe("/*/w.js*/");
    expect(res.headers.get("x-00-embed")).toBe("monitor");
    expect(res.headers.get("cache-control")).toBe("public, no-cache");
    const chat = await worker.fetch(new Request("https://mini.0-0.chat/e/iaa_abc123.js?chat=1"), env);
    expect(await chat.text()).toBe("/*/e.js*/");
    expect(chat.headers.get("x-00-embed")).toBe("chat");
    vi.unstubAllGlobals();
  });

  it("answers a revalidating browser with a 304, never 'not built' or a miss (2026-09-27)", async () => {
    // `no-cache` makes every load send If-None-Match; the asset layer answers a 304 when nothing
    // changed. Treating that as a failure broke the loader (503) and the lazy modules (404).
    const ETAG = '"abc"';
    const env = {
      ASSETS: {
        fetch: async (request: Request) => {
          const path = new URL(request.url).pathname;
          const known = path === "/e.js" || path === "/w.js" || path === "/m/chat.js";
          if (!known) return new Response("nf", { status: 404 });
          if (request.headers.get("if-none-match") === ETAG) return new Response(null, { status: 304, headers: { etag: ETAG } });
          return new Response(`/*${path}*/`, { status: 200, headers: { etag: ETAG, "content-type": "text/javascript" } });
        },
      },
      MODELS: {},
    } as unknown as Parameters<typeof worker.fetch>[1];
    const conditional = { headers: { "if-none-match": ETAG } };
    const loader = await worker.fetch(new Request("https://mini.0-0.chat/e/ia_mfx2k3_abcdefghijkl.js", conditional), env);
    expect(loader.status).toBe(304);
    expect(loader.headers.get("cache-control")).toBe("public, no-cache");
    const moduleRes = await worker.fetch(new Request("https://mini.0-0.chat/m/chat.js", conditional), env);
    expect(moduleRes.status).toBe(304);
    expect(moduleRes.headers.get("cache-control")).toBe("public, no-cache");
    // And a first load still gets the bytes.
    const fresh = await worker.fetch(new Request("https://mini.0-0.chat/m/chat.js"), env);
    expect(fresh.status).toBe(200);
    expect(await fresh.text()).toBe("/*/m/chat.js*/");
  });
});
