#!/usr/bin/env node
/**
 * STAMP THE SITE AGENT INTO THE BUILT SITE FILE — mini.0-0.chat's `/.well-known/infinite-agent.json`
 * (2026-09-25). Run by `apps/infinite-site/scripts/build-site.sh` after the copy, over `public/`.
 *
 * The source file (`apps/infinite/public/.well-known/infinite-agent.json`) names NO agent: it is the
 * landing's settings — which pages to read, the knowledge file, the launcher's words — for whichever
 * website chat this deployment carries. Which one that is, is a build fact (`MINI_SITE_AGENT_ID`,
 * optionally `MINI_SITE_AGENT_REF`), and this script writes it into the BUILT copy only:
 *
 *   · `appId` — so a first-time visitor's widget learns its app from the site file and reads the
 *     card (and finds the workspace's brain) on its first open, and never registers anything;
 *   · `ref`, when given — so the file applies to that agent alone, and a widget running under any
 *     other ref on this origin ignores it (`embed/src/site-config.ts::resolveSiteConfig`).
 *
 * With `MINI_SITE_AGENT_ID` unset it changes nothing, and it never writes a key of any kind: the app
 * id and the ref are both public, printed in every snippet.
 */
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

export const SITE_FILE = ".well-known/infinite-agent.json";
export const APP_ID_RE = /^iaa_[a-z0-9]{1,48}$/;
export const REF_RE = /^ia_[a-z2-7]{6,9}_[a-z2-7]{12}$/;

/**
 * The document with the agent written in, or `null` when there is nothing valid to write. Pure. A
 * malformed ref is dropped (the app id alone still helps); a malformed id writes nothing at all.
 */
export function stampSiteFile(doc, env) {
  const appId = typeof env?.MINI_SITE_AGENT_ID === "string" ? env.MINI_SITE_AGENT_ID.trim() : "";
  if (!APP_ID_RE.test(appId)) return null;
  const ref = typeof env?.MINI_SITE_AGENT_REF === "string" ? env.MINI_SITE_AGENT_REF.trim() : "";
  const out = { ...doc };
  // The agent's names lead the document, where a reader of the file looks for them.
  const head = { version: out.version ?? 1, ...(REF_RE.test(ref) ? { ref } : {}), appId };
  delete out.version;
  delete out.ref;
  delete out.appId;
  // A link key belongs to a link-key app; a workspace app has none, and the loader must not try one.
  delete out.linkPub;
  return { ...head, ...out };
}

function main() {
  const dir = resolve(process.argv[2] ?? "apps/infinite-site/public");
  const file = join(dir, SITE_FILE);
  if (!existsSync(file)) {
    console.error(`stamp-site-agent: no ${SITE_FILE} under ${dir}`);
    process.exit(2);
  }
  const doc = JSON.parse(readFileSync(file, "utf8"));
  const stamped = stampSiteFile(doc, process.env);
  if (!stamped) {
    console.log("stamp-site-agent: MINI_SITE_AGENT_ID is unset (or not an iaa_ id), so the site file names no agent");
    return;
  }
  writeFileSync(file, `${JSON.stringify(stamped, null, 2)}\n`);
  console.log(`stamp-site-agent: ${SITE_FILE} now names ${stamped.appId}${stamped.ref ? ` (${stamped.ref})` : ""}`);
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) main();
