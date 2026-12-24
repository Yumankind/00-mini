/**
 * Pinned, each because it would break quietly:
 *  1. UNSET EMBEDS NOTHING — no tag, no fetch, no default agent anywhere in the build.
 *  2. The tag is the console's snippet byte for byte, so the widget is
 *     the one a customer gets, and its `data-site` carries the app id and no link key.
 *  3. With only the id, the ref is read from the public card once; a failed read embeds nothing, and
 *     `stop()` before the read finishes means the tag is never written.
 *  4. It is mounted on `/` and `/features` only, from the shell (`Root.vue`).
 */
import { existsSync, readFileSync } from "node:fs";
import { afterEach, describe, expect, it, vi } from "vitest";
import { decodeDataSite } from "../embed/src/site-config.js";
import {
  demoAgent,
  mountSiteAgent,
  parseSiteAgent,
  refFromCard,
  siteAgent,
  siteAgentDataSite,
  siteAgentSnippet,
  wantsSiteAgent,
  type SiteAgentDoc,
  type SiteAgentTag,
} from "../src/landing/site-agent.js";

const APP = "iaa_abcdefghijklmnopqrst";
const REF = "ia_bvkxt5m_654v74m3eqcn";

/** A document of a dozen lines: enough to watch a tag go in and come out. */
function fakeDoc(): SiteAgentDoc & { appended: Array<SiteAgentTag & { attrs: Record<string, string> }>; removed: number } {
  const appended: Array<SiteAgentTag & { attrs: Record<string, string> }> = [];
  const doc = {
    appended,
    removed: 0,
    createElement() {
      const tag = {
        async: false,
        src: "",
        attrs: {} as Record<string, string>,
        setAttribute(name: string, value: string) {
          tag.attrs[name] = value;
        },
        remove() {
          const i = appended.indexOf(tag);
          if (i >= 0) appended.splice(i, 1);
          doc.removed += 1;
        },
      };
      return tag;
    },
    body: {
      append(node: SiteAgentTag) {
        appended.push(node as SiteAgentTag & { attrs: Record<string, string> });
      },
    },
    querySelectorAll() {
      return [];
    },
  };
  return doc;
}

afterEach(() => {
  vi.unstubAllEnvs();
});

describe("the build values", () => {
  it("embeds NOTHING when the id is unset — no tag and no card read", async () => {
    vi.stubEnv("VITE_MINI_SITE_AGENT_ID", "");
    expect(siteAgent()).toBeNull();
    const doc = fakeDoc();
    const fetchImpl = vi.fn();
    expect(mountSiteAgent({ doc, origin: "https://mini.0-0.chat", fetchImpl: fetchImpl as unknown as typeof fetch })).toBeNull();
    expect(doc.appended).toHaveLength(0);
    expect(fetchImpl).not.toHaveBeenCalled();
  });

  it("reads the id and the optional ref, and refuses anything else", () => {
    expect(parseSiteAgent(APP, REF)).toEqual({ appId: APP, ref: REF });
    expect(parseSiteAgent(` ${APP} `)).toEqual({ appId: APP, ref: null });
    expect(parseSiteAgent(APP, "not-a-ref")).toEqual({ appId: APP, ref: null });
    for (const bad of ["", "ia_bvkxt5m_654v74m3eqcn", "iaa_", "iaa_UPPER", "sk-obd-secret", null, 42]) {
      expect(parseSiteAgent(bad), String(bad)).toBeNull();
    }
    vi.stubEnv("VITE_MINI_SITE_AGENT_ID", APP);
    vi.stubEnv("VITE_MINI_SITE_AGENT_REF", REF);
    expect(siteAgent()).toEqual({ appId: APP, ref: REF });
  });

  it("gives the demo its own agent when named, and the site's when not", () => {
    vi.stubEnv("VITE_MINI_SITE_AGENT_ID", APP);
    expect(demoAgent()).toEqual({ appId: APP, ref: null });
    vi.stubEnv("VITE_MINI_DEMO_AGENT_ID", "iaa_demodemodemodemodemo");
    expect(demoAgent()).toEqual({ appId: "iaa_demodemodemodemodemo", ref: null });
  });

  it("has no agent baked into the site build: unset means unset", () => {
    const script = readFileSync(new URL("../../infinite-site/scripts/build-site.sh", import.meta.url), "utf8");
    expect(script).toContain('export VITE_MINI_SITE_AGENT_ID="${MINI_SITE_AGENT_ID:-}"');
    expect(script).toContain('export VITE_MINI_SITE_AGENT_REF="${MINI_SITE_AGENT_REF:-}"');
    expect(script).toContain('export VITE_MINI_DEMO_AGENT_ID="${MINI_DEMO_AGENT_ID:-}"');
    expect(script).not.toMatch(/iaa_[a-z2-7]{20}/);
    expect(script).not.toMatch(/OWNER_EMBED/);
  });
});

describe("the tag", () => {
  it("is the console's snippet, byte for byte", () => {
    const snippet = siteAgentSnippet("https://mini.0-0.chat", { appId: APP, ref: REF });
    expect(snippet).toBe(
      `<script async src="https://mini.0-0.chat/e/${REF}.js" data-site="${siteAgentDataSite({ appId: APP, ref: REF })}"></script>`,
    );
    // The descriptor is `{version, ref, appId}` — the app id, and NO link key: a workspace app never registers.
    expect(decodeDataSite(siteAgentDataSite({ appId: APP, ref: REF }))).toEqual({ version: 1, ref: REF, appId: APP });
  });

  it("matches server's workspaceSnippet template, when that checkout is here", () => {
    const worker = new URL("../../../../server/worker/src/infinite/workspace-apps.ts", import.meta.url);
    if (!existsSync(worker)) return;
    const source = readFileSync(worker, "utf8");
    expect(source).toContain(
      "return `<script async src=\"${embed}/e/${app.ref}.js\" data-site=\"${encodeDataSite({ version: 1, ref: app.ref, appId: app.id })}\"></script>`;",
    );
  });

  it("is written at once when the ref is configured", async () => {
    const doc = fakeDoc();
    const mounted = mountSiteAgent({ agent: { appId: APP, ref: REF }, doc, origin: "https://mini.0-0.chat/" })!;
    const tag = await mounted.ready;
    expect(tag).not.toBeNull();
    expect(doc.appended).toHaveLength(1);
    expect(doc.appended[0]!.src).toBe(`https://mini.0-0.chat/e/${REF}.js`);
    expect(doc.appended[0]!.async).toBe(true);
    expect(doc.appended[0]!.attrs["data-site"]).toBe(siteAgentDataSite({ appId: APP, ref: REF }));
    mounted.stop();
    expect(doc.appended).toHaveLength(0);
  });

  it("reads the ref from the public card when only the id is configured", async () => {
    const fetchImpl = vi.fn(async () => new Response(JSON.stringify({ appId: APP, ref: REF }), { status: 200 }));
    const doc = fakeDoc();
    const mounted = mountSiteAgent({
      agent: { appId: APP, ref: null },
      doc,
      origin: "https://0-0.chat",
      base: "https://brain.deployd.network/infinite",
      fetchImpl: fetchImpl as unknown as typeof fetch,
    })!;
    await mounted.ready;
    expect(fetchImpl).toHaveBeenCalledTimes(1);
    expect((fetchImpl.mock.calls[0] as unknown[])[0]).toBe(`https://brain.deployd.network/infinite/apps/${APP}`);
    expect(doc.appended[0]!.src).toBe(`https://0-0.chat/e/${REF}.js`);
  });

  it("embeds nothing when the card cannot be read, or names another app", async () => {
    for (const answer of [
      new Response("nope", { status: 404 }),
      new Response(JSON.stringify({ appId: "iaa_someoneelse", ref: REF }), { status: 200 }),
      new Response(JSON.stringify({ appId: APP, ref: "bad" }), { status: 200 }),
    ]) {
      const doc = fakeDoc();
      const mounted = mountSiteAgent({
        agent: { appId: APP, ref: null },
        doc,
        base: "https://brain.deployd.network/infinite",
        fetchImpl: (async () => answer) as unknown as typeof fetch,
      })!;
      expect(await mounted.ready).toBeNull();
      expect(doc.appended).toHaveLength(0);
    }
    expect(await refFromCard(APP, { base: "https://infinite-registry.invalid/infinite" })).toBeNull();
  });

  it("never writes the tag when stopped before the card answers", async () => {
    let release: (r: Response) => void = () => undefined;
    const fetchImpl = () => new Promise<Response>((resolve) => (release = resolve));
    const doc = fakeDoc();
    const mounted = mountSiteAgent({
      agent: { appId: APP, ref: null },
      doc,
      base: "https://brain.deployd.network/infinite",
      fetchImpl: fetchImpl as unknown as typeof fetch,
    })!;
    mounted.stop();
    release(new Response(JSON.stringify({ appId: APP, ref: REF }), { status: 200 }));
    expect(await mounted.ready).toBeNull();
    expect(doc.appended).toHaveLength(0);
  });
});

describe("where it is mounted", () => {
  it("is the landing shell only", () => {
    expect(wantsSiteAgent("https://mini.0-0.chat/")).toBe(true);
    expect(wantsSiteAgent("https://mini.0-0.chat/features")).toBe(true);
    for (const path of ["/app", "/demo", "/demo/cafe/menu", "/avatars"]) {
      expect(wantsSiteAgent(`https://mini.0-0.chat${path}`), path).toBe(false);
    }
  });

  it("is mounted by the shell, and the old owner embed is gone", () => {
    const root = readFileSync(new URL("../src/Root.vue", import.meta.url), "utf8");
    expect(root).toContain('import { mountSiteAgent, wantsSiteAgent, type MountedSiteAgent } from "./landing/site-agent.js";');
    expect(root).toContain("siteWidget = mountSiteAgent();");
    expect(existsSync(new URL("../src/landing/owner-embed.ts", import.meta.url))).toBe(false);
  });
});

