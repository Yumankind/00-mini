/**
 * The platform's kill switches as 00 Mini reads them (`lib/platform-flags.ts`): the worker's rule,
 * fail-open, only the literal `false` turns anything off, and the newest version wins.
 */
import { beforeEach, describe, expect, it } from "vitest";
import { FLAGS_ALL_ON, parseFlags, readMiniPlatformFlags, resetMiniPlatformFlags } from "../src/lib/platform-flags.js";

const answer = (body: unknown, ok = true) => ({ ok, json: async () => body }) as unknown as Response;

beforeEach(() => resetMiniPlatformFlags());

describe("parseFlags", () => {
  it("turns cloud off only for the literal false", () => {
    expect(parseFlags({ flags: { cloudContainers: false }, notice: " paused " })).toEqual({ cloudContainers: false, notice: "paused" });
    expect(parseFlags({ flags: { cloudContainers: "false" } }).cloudContainers).toBe(true);
    expect(parseFlags(null)).toEqual(FLAGS_ALL_ON);
    expect(parseFlags([])).toEqual(FLAGS_ALL_ON);
  });
});

describe("readMiniPlatformFlags", () => {
  it("reads the newest version, relative to the index", async () => {
    const asked: string[] = [];
    const fetcher = (async (url: string) => {
      asked.push(url);
      if (url.endsWith("index.json")) return answer({ versions: [{ version: 1, url: "v/1.json" }, { version: 3, url: "v/3.json" }] });
      return answer({ flags: { cloudContainers: false } });
    }) as unknown as typeof fetch;
    expect((await readMiniPlatformFlags(fetcher, 0)).cloudContainers).toBe(false);
    expect(asked[1]).toBe("https://dl.0-0.chat/catalogs/platform-flags/v/3.json");
  });

  it("is all-on when the document cannot be read", async () => {
    const fetcher = (async () => {
      throw new Error("offline");
    }) as unknown as typeof fetch;
    expect(await readMiniPlatformFlags(fetcher, 0)).toEqual(FLAGS_ALL_ON);
    resetMiniPlatformFlags();
    expect(await readMiniPlatformFlags((async () => answer({}, false)) as unknown as typeof fetch, 0)).toEqual(FLAGS_ALL_ON);
  });
});
