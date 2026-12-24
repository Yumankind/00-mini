/**
 * Checked FIRST in `loader.ts::start`, before a single IndexedDB read or request: a crawler or an AI
 * agent gets the loader script and nothing else. No launcher, no crawl, no registration, no telemetry.
 * The registry client checks again before it registers (`registry/client.ts`), which also covers the
 * monitoring loader, and the worker refuses the ones that get through anyway and counts them as `bot`
 *.
 *
 * COMPACT ON PURPOSE, because it ships in `e.js` on every page load: `bot/` is how every crawler writes
 * its name and version (Googlebot/2.1, bingbot/2.0, Applebot/0.1, GPTBot/1.2, OAI-SearchBot/1.0,
 * ClaudeBot/1.0, PerplexityBot/1.0, CCBot/2.0 …) and no browser does; the rest are the fetchers that act
 * for a person and name themselves otherwise. Never a bare `bot`: a Cubot phone says "Cubot" in its
 * User-Agent. No look-behind, because a pattern an old Safari cannot parse is an embed that never
 * starts. The worker's list is longer (it is not downloaded by anybody).
 */
export const BOT_UA =
  /bot\/|spider|crawler|Slurp|ChatGPT-User|Claude-User|Perplexity-User|facebookexternalhit|meta-externalagent|HeadlessChrome|Lighthouse|PhantomJS/i;

/** True for an automated browser: WebDriver says so, or the User-Agent names a crawler or a headless tool. */
export function isBot(nav: { webdriver?: boolean; userAgent?: string } | undefined): boolean {
  return !!nav && (nav.webdriver === true || BOT_UA.test(nav.userAgent || ""));
}
