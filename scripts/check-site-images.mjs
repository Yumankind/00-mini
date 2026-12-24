#!/usr/bin/env node
/**
 *   · a built page or chunk names a same-origin image (`"/demo/portraits/mariana-320.jpg"`,
 *     `https://mini.0-0.chat/og.png`) that is not a file in what `build-site.sh` put in
 *     `apps/infinite-site/public/` — a wrong path, a file never committed, or a copy that skipped it;
 *   · a file in `apps/infinite/public/` (the portraits, the share card, the icons) did not make it
 *     into the site's `public/` at all, so it answers the Worker's plain-text 404.
 *
 * So this reads the BUILT site folder: every `.html`, `.js`, `.css` and `.webmanifest` in it is
 * scanned for root-absolute image paths and absolute URLs on the product origin, and each must be a
 * file there; and every file under `apps/infinite/public/` must be there too. `build-site.sh` runs it
 * after the copy with `set -e`, so a site with a missing image is a build that fails, not a deploy.
 *
 * WHAT IT DOES NOT CHASE: paths under `/~/` (a script in the app's tab serves those) and `/p/` (a
 * published folder, served from R2), and relative paths (`logo.png` inside an agent's own workspace
 * is the agent's file, not the site's). A path built at runtime from pieces — the portraits'
 * `${PORTRAIT_DIR}/${slug}.jpg` — is covered by the second rule, because every portrait is a file in
 * `apps/infinite/public/demo/portraits/`, and by `apps/infinite/test/demo-portraits.test.ts`.
 *
 * Node, no dependencies, no build step:
 *     node scripts/check-site-images.mjs                        # apps/infinite-site/public
 *     node scripts/check-site-images.mjs path/to/built/site     # another built folder
 */

import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { dirname, join, relative, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";

const HERE = dirname(fileURLToPath(import.meta.url));
export const REPO_ROOT = resolve(HERE, "..");
export const DEFAULT_SITE = join(REPO_ROOT, "apps/infinite-site/public");
export const SOURCE_PUBLIC = join(REPO_ROOT, "apps/infinite/public");
/** The product origin. An absolute URL on it is a same-origin reference in disguise (og:image). */
export const PRODUCT_ORIGINS = ["https://mini.0-0.chat"];

export const IMAGE_EXT = /\.(png|jpe?g|webp|gif|svg|avif|ico)$/i;
/** Prefixes this site answers from something other than a file in `public/`. */
const NOT_FILES = ["/~/", "/p/", "/mediapipe/", "/litert/", "/onnx/", "/webllm/"];
/** The text files a page's references live in. Binaries, wasm and weights are never scanned. */
const SCANNED = /\.(html|m?js|css|webmanifest)$/i;

/**
 * The same-origin image paths named in one text: a quoted, parenthesised, `=`- or `,`-led root path
 * (`"/og.png"`, `url(/a/b.svg)`, `src=/x.jpg`, a srcset's second candidate) or an absolute URL on the
 * product origin. Returned as root paths, de-duplicated, without query or fragment.
 */
export function referencedImagePaths(text) {
  const out = new Set();
  const rooted = /["'`(=,]\s*(\/(?!\/)[A-Za-z0-9_\-./%@]+?\.(?:png|jpe?g|webp|gif|svg|avif|ico))(?=[?#"'`)\s,>]|$)/gi;
  for (const m of text.matchAll(rooted)) out.add(m[1]);
  for (const origin of PRODUCT_ORIGINS) {
    const esc = origin.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    const abs = new RegExp(`${esc}(\\/[A-Za-z0-9_\\-./%@]+?\\.(?:png|jpe?g|webp|gif|svg|avif|ico))(?=[?#"'\`)\\s,>]|$)`, "gi");
    for (const m of text.matchAll(abs)) out.add(m[1]);
  }
  return [...out].filter((p) => !NOT_FILES.some((prefix) => p.startsWith(prefix)) && !p.includes(".."));
}

/** Every file under `dir`, as root paths (`/demo/portraits/a.jpg`). */
export function filesUnder(dir) {
  const out = [];
  const walk = (d) => {
    for (const name of readdirSync(d)) {
      const full = join(d, name);
      if (statSync(full).isDirectory()) walk(full);
      else out.push("/" + relative(dir, full).split(sep).join("/"));
    }
  };
  if (existsSync(dir)) walk(dir);
  return out;
}

/**
 * The problems in one built site folder, as sentences. Empty means no page of it names an image it
 * does not have, and nothing in the app's `public/` was left behind.
 */
export function problemsIn(siteDir, sourcePublic = SOURCE_PUBLIC) {
  const problems = [];
  const have = new Set(filesUnder(siteDir));
  for (const file of have) {
    if (!SCANNED.test(file)) continue;
    const text = readFileSync(join(siteDir, file), "utf8");
    for (const path of referencedImagePaths(text)) {
      if (!have.has(decodeURI(path))) problems.push(`${file} names ${path}, which is not in the built site`);
    }
  }
  for (const file of filesUnder(sourcePublic)) {
    if (!have.has(file)) problems.push(`apps/infinite/public${file} was not copied into the built site`);
  }
  return problems;
}

function main() {
  const dir = resolve(process.argv[2] ?? DEFAULT_SITE);
  if (!existsSync(join(dir, "index.html"))) {
    console.error(`check-site-images: no index.html under ${dir} — build the site first`);
    process.exit(2);
  }
  const problems = problemsIn(dir);
  if (problems.length) {
    console.error("check-site-images: the built site would show missing images:");
    for (const p of problems) console.error(`  ${p}`);
    process.exit(1);
  }
  const images = filesUnder(dir).filter((f) => IMAGE_EXT.test(f)).length;
  console.log(`check-site-images: every referenced image is in the build (${images} image files), and all of apps/infinite/public was copied`);
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) main();
