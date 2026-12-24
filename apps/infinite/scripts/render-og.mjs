/**
 * Renders scripts/og-card.html to public/og.png at 1200 x 630 — the share card index.html names in
 * its og:image and twitter:image. Run from apps/infinite: `node scripts/render-og.mjs`.
 *
 * It uses the workspace's playwright-core and the machine's own Chrome (CHROME to override), and
 * installs nothing. test/landing-share-card.test.ts pins the file's size and dimensions.
 */
import { readdirSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const root = join(here, "..", "..", "..");
const pnpm = join(root, "node_modules", ".pnpm");
const pw = readdirSync(pnpm).find((d) => d.startsWith("playwright-core@"));
if (!pw) throw new Error("playwright-core is not in node_modules/.pnpm — this script installs nothing");
const { chromium } = await import(pathToFileURL(join(pnpm, pw, "node_modules", "playwright-core", "index.mjs")).href);

const browser = await chromium.launch({
  executablePath: process.env.CHROME ?? "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
});
const page = await browser.newPage({ viewport: { width: 1200, height: 630 }, deviceScaleFactor: 1 });
await page.goto(pathToFileURL(join(here, "og-card.html")).href);
await page.screenshot({ path: join(here, "..", "public", "og.png"), type: "png" });
await browser.close();
console.log("wrote public/og.png");
