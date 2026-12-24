/**
 * THE DEVICE, READY BEFORE THE CLICK, AND ROBOTS LEFT OUT.
 *
 *   · `bot.ts`: the crawlers and AI fetchers the owner named, and WebDriver, are robots; a phone (a Cubot
 *     one included) is not.
 *   · `registry/connection.ts`: the state a panel draws, and a send held while connecting settles with it.
 *   · The loader's order (source pins): robots return before anything is read; the device is registered
 *     in idle time on a site whose app is known, and only when there is something to do; the Turnstile
 *     frame is gone; a local brain attaches no workspace brain; a failure is never silent.
 */
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { isBot } from "../../embed/src/bot.js";
import { createConnection } from "../../embed/src/registry/connection.js";

const loader = readFileSync(new URL("../../embed/src/loader.ts", import.meta.url), "utf8");

describe("robots", () => {
  it("knows the ones the owner named, and WebDriver", () => {
    for (const ua of [
      "Mozilla/5.0 (compatible; GPTBot/1.2; +https://openai.com/gptbot)",
      "Mozilla/5.0 AppleWebKit/537.36 (KHTML, like Gecko); compatible; ChatGPT-User/1.0; +https://openai.com/bot",
      "Mozilla/5.0 (compatible; OAI-SearchBot/1.0; +https://openai.com/searchbot)",
      "Mozilla/5.0 (compatible; Googlebot/2.1; +http://www.google.com/bot.html)",
      "Mozilla/5.0 (compatible; bingbot/2.0; +http://www.bing.com/bingbot.htm)",
      "Mozilla/5.0 (Macintosh) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/13.1 Safari/605.1.15 (Applebot/0.1)",
      "Mozilla/5.0 AppleWebKit/537.36 (KHTML, like Gecko; compatible; ClaudeBot/1.0; +claudebot@anthropic.com)",
      "Mozilla/5.0 (compatible; PerplexityBot/1.0; +https://perplexity.ai/perplexitybot)",
      "CCBot/2.0 (https://commoncrawl.org/faq/)",
      "facebookexternalhit/1.1 (+http://www.facebook.com/externalhit_uatext.php)",
      "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) HeadlessChrome/120.0.0.0 Safari/537.36",
    ]) {
      expect(isBot({ userAgent: ua }), ua).toBe(true);
    }
    expect(isBot({ webdriver: true, userAgent: "Mozilla/5.0 (iPhone)" })).toBe(true);
  });

  it("is not a phone or a desktop browser, a Cubot included", () => {
    for (const ua of [
      "Mozilla/5.0 (iPhone; CPU iPhone OS 18_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.5 Mobile/15E148 Safari/604.1",
      "Mozilla/5.0 (Linux; Android 10; Cubot KingKong 5 Pro) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0 Mobile Safari/537.36",
      "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/128.0 Safari/537.36 Edg/128.0",
      "Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148 [FBAN/FBIOS;FBAV/450.0]",
    ]) {
      expect(isBot({ webdriver: false, userAgent: ua }), ua).toBe(false);
    }
    expect(isBot(undefined)).toBe(false);
  });
});

describe("the connection a panel draws", () => {
  it("holds a send while connecting and lets it go when ready", async () => {
    const c = createConnection(() => {});
    const seen: string[] = [];
    c.subscribe((s) => seen.push(s));
    expect(await c.whenReady()).toBe(false); // nothing in flight: send now, at the level there is
    c.set("connecting");
    const held = c.whenReady();
    c.set("ready");
    expect(await held).toBe(true);
    expect(seen).toEqual(["idle", "connecting", "ready"]);
  });

  it("fails with one sentence, lets a held send go, and retries on the button", async () => {
    let retried = 0;
    const c = createConnection(() => retried++);
    c.set("connecting");
    const held = c.whenReady();
    c.set("failed", "That did not go through. Try again.");
    expect(await held).toBe(false);
    expect(c.sentence()).toBe("That did not go through. Try again.");
    c.retry();
    expect(retried).toBe(1);
    c.set("connecting");
    expect(c.sentence()).toBeNull();
  });
});

describe("the loader's order (source)", () => {
  it("returns for a robot before it reads or requests anything", () => {
    const start = loader.indexOf("export async function start()");
    const bot = loader.indexOf("if (isBot(navigator)) return null;", start);
    expect(bot).toBeGreaterThan(start);
    expect(bot).toBeLessThan(loader.indexOf("const script = ownScript();", start));
  });

  it("registers in idle time on a site whose app is known, and only when there is something to do", () => {
    // Two levels since 2026-10-15: a known app also fetches `m/report.js` in idle time, after this.
    expect(loader).toContain("if (registry.configured() && registry.state().appId) {");
    expect(loader).toContain("if (!registry.state().deviceId || config.visitorDetails === true) {");
    expect(loader).toContain("void registry.prewarm(prewarmOpts()).then((r) => {");
    // The report module is queued AFTER the registration's idle callback, so it finds the promise in flight.
    expect(loader.indexOf("void registry.prewarm(prewarmOpts())")).toBeLessThan(loader.indexOf("REPORT_MODULE).then"));
    expect(loader).toContain("const device = registry.state().deviceId ? null : await registry.prewarm(prewarmOpts());");
  });

  it("no longer runs the Turnstile frame, and verifies an older device instead", () => {
    expect(loader).not.toContain("runHumanCheck");
    expect(loader).toContain("verify: () => registry.verifyDevice(),");
  });

  it("attaches no workspace brain when the owner chose the visitor's own browser", () => {
    expect(loader).toContain('if (!session.provider || config.brain?.mode === "local") return connection.set("ready");');
  });

  it("never fails silently: a panel that does not draw the connection gets the sentence in the transcript", () => {
    expect(loader).toContain("if (!connectionDrawn) panel?.useBrain(fallbackBrain(), said);");
    expect(loader).toContain('if (connection.state() === "connecting") connectionFailed(null);');
  });
});
