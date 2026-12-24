/**
 * Three bands of the Websites story admit that registration is dark on this deployment. That was a
 * string in the DATA, which meant the day the worker is switched on the page would go on apologising
 * until somebody remembered to edit a file. It is a measurement now, and what is worth testing is
 * the RULE — because the wrong rule is the dangerous outcome here: a page that decided the registry
 * was live because a static 404 answered would quietly delete an honest admission.
 */
import { readFileSync } from "node:fs";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  footnoteFor,
  probeRegistry,
  registryAnswered,
  registryLive,
  resetRegistryProbe,
} from "../src/landing/registry-live.js";
import { LANDING_SECTIONS, REGISTRY_FOOTNOTE } from "../src/landing/sections.js";

afterEach(() => {
  resetRegistryProbe();
  vi.unstubAllEnvs();
});

describe("registryAnswered", () => {
  it("is yes for a card, and yes for the worker's own refusal", () => {
    expect(registryAnswered({ ok: true, body: { appId: "ia_x", status: "unclaimed" } })).toBe(true);
    // `GET /apps/<a ref nobody holds>` is a 404 with a JSON body when the module is there. The body
    // is the proof; the status is not.
    expect(registryAnswered({ ok: false, body: { code: "not_found", error: "No such app." } })).toBe(true);
    expect(registryAnswered({ ok: false, body: { error: "No such app." } })).toBe(true);
  });

  it("is NO for a 404 that is somebody's static site rather than the registry", () => {
    // The exact case that would otherwise read as "it answered 404, so it is there": a deployment
    // with no registry module serves the site shell, and the shell is not JSON.
    expect(registryAnswered({ ok: false, body: null })).toBe(false);
    expect(registryAnswered({ ok: false, body: "<!doctype html>" })).toBe(false);
    expect(registryAnswered({ ok: false, body: 404 })).toBe(false);
    // JSON, but nothing the worker would ever say.
    expect(registryAnswered({ ok: false, body: { message: "Not Found" } })).toBe(false);
  });
});

describe("footnoteFor", () => {
  it("shows a band's footnote while the registry is dark", () => {
    for (const band of LANDING_SECTIONS.filter((s) => s.footnote)) {
      expect(footnoteFor(band, false)).toBe(REGISTRY_FOOTNOTE);
    }
  });

  it("takes it away the moment the registry answers", () => {
    for (const band of LANDING_SECTIONS) expect(footnoteFor(band, true)).toBeUndefined();
  });

  it("never invents one for a band that has none", () => {
    for (const band of LANDING_SECTIONS.filter((s) => !s.footnote)) {
      expect(footnoteFor(band, false)).toBeUndefined();
      expect(footnoteFor(band, true)).toBeUndefined();
    }
  });
});

describe("probeRegistry", () => {
  /** What this repo's own builds do: the base is the `.invalid` placeholder, so nothing is asked. */
  it("asks nothing at all while the base is the placeholder", async () => {
    const fetchImpl = vi.fn();
    expect(await probeRegistry(fetchImpl as unknown as typeof fetch)).toBe(false);
    expect(fetchImpl).not.toHaveBeenCalled();
    expect(registryLive.value).toBe(false);
  });

  it("asks the config route once, and only once, when there is a host", async () => {
    vi.stubEnv("VITE_INFINITE_API_BASE", "https://registry.example/infinite");
    const asked: string[] = [];
    const fetchImpl = vi.fn(async (input: unknown) => {
      asked.push(String(input));
      // The worker's own answer: a 200 and a JSON object. A 404 with a JSON body would also count
      // (`registryAnswered`), but this route is a 200 on purpose, so a live landing logs no error.
      return new Response(JSON.stringify({ embedOrigin: "https://mini.example" }), { status: 200 });
    });
    expect(await probeRegistry(fetchImpl as unknown as typeof fetch)).toBe(true);
    expect(registryLive.value).toBe(true);
    expect(fetchImpl).toHaveBeenCalledTimes(1);
    const url = asked[0];
    expect(url).toBe("https://registry.example/infinite/config");
    // A second caller — another band, a remount — gets the answer that is already in hand.
    await probeRegistry(fetchImpl as unknown as typeof fetch);
    expect(fetchImpl).toHaveBeenCalledTimes(1);
  });

  it("counts a network error as off rather than letting it out", async () => {
    vi.stubEnv("VITE_INFINITE_API_BASE", "https://registry.example/infinite");
    const fetchImpl = vi.fn(async () => {
      throw new TypeError("Failed to fetch");
    });
    await expect(probeRegistry(fetchImpl as unknown as typeof fetch)).resolves.toBe(false);
    expect(registryLive.value).toBe(false);
  });

  it("counts a static 404 page as off", async () => {
    vi.stubEnv("VITE_INFINITE_API_BASE", "https://registry.example/infinite");
    const fetchImpl = vi.fn(
      async () => new Response("<!doctype html><title>404</title>", { status: 404, headers: { "Content-Type": "text/html" } }),
    );
    expect(await probeRegistry(fetchImpl as unknown as typeof fetch)).toBe(false);
  });

  /**
   * THE PROBE MUST NOT MINT ANYTHING. The landing boots no agent, and a page that acquired a
   * registry identity just by being looked at would be a page that wrote a key nobody asked for.
   * The config route reads a public fact and writes nothing, and it is a 200, so a live landing
   * puts no red line in the console the way the old `/apps/<ref nobody holds>` probe did.
   */
  it("asks a route that mints nothing and answers 200", () => {
    const source = readFileSync(new URL("../src/landing/registry-live.ts", import.meta.url), "utf8");
    expect(source).toMatch(/fetchImpl\(`\$\{infiniteApiBase\(\)\}\/config`/);
    expect(source).not.toMatch(/PROBE_REF|\/apps\/\$\{/);
  });
});
