#!/usr/bin/env node
/**
 * EVERY TRANSLATABLE SENTENCE IN 00 MINI, read out of the source.
 *
 * The key IS the English sentence (apps/infinite/src/i18n/i18n.ts), so there is no id table to keep
 * in step — but there is still one question a translator and a reviewer both need answered: what is
 * the complete list, today? This script answers it by reading every `t("…")` and
 * `tn(n, "…", "…")` call under `apps/infinite/src` and `apps/infinite/embed/src`, and writing the
 * sorted result to `apps/infinite/public/i18n/keys.json`.
 *
 * IT IS ALSO THE GATE. `apps/infinite/test/i18n-files.test.ts` imports `extractKeys` and runs it in
 * process, then checks each language file against the answer: no dead translations, no missing ones,
 * the same `{placeholders}` on both sides, nothing empty. A key built at runtime — `t(step.label)` —
 * is reported as `dynamic` and fails that test, because a key no reader can see is a key no
 * translator will ever be given.
 *
 * Node, no dependencies, no build step:
 *     node scripts/i18n-keys.mjs           # rewrite public/i18n/keys.json
 *     node scripts/i18n-keys.mjs --check   # print what it found, write nothing
 */

import { readdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { dirname, join, relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const HERE = dirname(fileURLToPath(import.meta.url));
export const REPO_ROOT = resolve(HERE, "..");

/** Where the sentences live. Both halves of the product: the PWA and the embed. */
export const SOURCE_ROOTS = [
  resolve(REPO_ROOT, "apps/infinite/src"),
  resolve(REPO_ROOT, "apps/infinite/embed/src"),
];

/** Where the list is written, beside the language files it describes. */
export const KEYS_FILE = resolve(REPO_ROOT, "apps/infinite/public/i18n/keys.json");

const SOURCE_EXT = /\.(ts|vue)$/;
const SKIP_DIR = new Set(["node_modules", "dist", ".git"]);
/**
 * The translation machinery itself. `i18n.ts` DEFINES `t` and `tn`, and a scanner looking for calls
 * cannot tell a definition from one — it would report the product's own source as a runtime key.
 */
const SKIP_FILE = /[/\\]src[/\\]i18n[/\\](i18n|vue)\.ts$/;
/**
 * VENDORED CODE IS NOT OUR COPY. `src/avatars/bloub/engine/` is upstream's, kept byte for byte under
 * MIT (`src/avatars/bloub/LICENSE-bloub`), and it is written in French with a doc comment that spells
 * a `t()` call of its OWN i18n layer — which this scanner would otherwise report as a runtime key in
 * a file nobody here may edit. Nothing in it is ever shown by this product: `bloub.ts` owns every
 * word a person reads about a bloub.
 */
const VENDORED = /[/\\]src[/\\]avatars[/\\]bloub[/\\]engine[/\\]/;

function* walk(dir) {
  for (const name of readdirSync(dir).sort()) {
    if (SKIP_DIR.has(name)) continue;
    const full = join(dir, name);
    if (statSync(full).isDirectory()) yield* walk(full);
    else if (SOURCE_EXT.test(name) && !name.endsWith(".d.ts") && !SKIP_FILE.test(full) && !VENDORED.test(full)) yield full;
  }
}

/**
 * One JavaScript string literal's body, as the runtime would see it. Only the escapes a sentence can
 * actually contain: anything else is left as written, because an over-clever unescape would invent a
 * key that does not match the one `t()` is called with at runtime.
 */
function unescape(raw) {
  return raw.replace(/\\(["'`\\nrt])/g, (_whole, ch) =>
    ch === "n" ? "\n" : ch === "r" ? "\r" : ch === "t" ? "\t" : ch,
  );
}

// A call to `t` that is not a property access (`this.t(`), not an identifier tail (`format(`), and
// not `tn(`. The body of the literal allows escaped anything and forbids an unescaped closing quote.
const T_CALL = /(?<![\w$.])t\(\s*(["'`])((?:\\.|(?!\1)[^\\])*)\1/g;
const TN_CALL = /(?<![\w$.])tn\(\s*[^,]+?,\s*(["'`])((?:\\.|(?!\1)[^\\])*)\1\s*,\s*(["'`])((?:\\.|(?!\3)[^\\])*)\3/g;
/**
 * `t(` and what comes after it, so a call whose first argument is not a literal can be reported. The
 * check is on the CAPTURE rather than in a lookahead: `\s*` backtracks, and a lookahead after it
 * happily matched a newline before the quote on a wrapped call.
 */
const T_OPENER = /(?<![\w$.])t\(([\s\S]{0,48})/g;

/**
 * Read the keys out of the tree.
 *
 * @param {string[]} roots directories to walk (defaults to both halves of 00 Mini)
 * @returns {{ keys: string[]; dynamic: { file: string; snippet: string }[] }}
 */
export function extractKeys(roots = SOURCE_ROOTS) {
  const keys = new Set();
  const dynamic = [];
  for (const root of roots) {
    for (const file of walk(root)) {
      const source = readFileSync(file, "utf8");
      const where = relative(REPO_ROOT, file);
      for (const m of source.matchAll(TN_CALL)) {
        keys.add(unescape(m[2]));
        keys.add(unescape(m[4]));
      }
      for (const m of source.matchAll(T_CALL)) {
        const key = unescape(m[2]);
        // A template literal with a hole in it is a key that changes per call: the same ban as a
        // computed one, caught here because the quote character alone cannot tell them apart.
        if (m[1] === "`" && /\$\{/.test(m[2])) dynamic.push({ file: where, snippet: `t(\`${m[2].slice(0, 40)}…\`)` });
        else keys.add(key);
      }
      for (const m of source.matchAll(T_OPENER)) {
        const after = m[1].replace(/^\s+/, "");
        if (/^["'`)]/.test(after)) continue;
        dynamic.push({ file: where, snippet: `t(${after.split("\n")[0]}` });
      }
    }
  }
  // Sorted by the sentence itself, so a diff of this file reads as prose rather than as churn.
  return { keys: [...keys].sort((a, b) => (a < b ? -1 : a > b ? 1 : 0)), dynamic };
}

function main() {
  const { keys, dynamic } = extractKeys();
  for (const bad of dynamic) console.warn(`[i18n] runtime key in ${bad.file}: ${bad.snippet}`);
  if (process.argv.includes("--check")) {
    console.log(`${keys.length} keys, ${dynamic.length} runtime key(s)`);
    return;
  }
  writeFileSync(KEYS_FILE, `${JSON.stringify(keys, null, 2)}\n`);
  console.log(`${keys.length} keys → ${relative(REPO_ROOT, KEYS_FILE)}`);
}

if (process.argv[1] && resolve(process.argv[1]) === resolve(fileURLToPath(import.meta.url))) main();
