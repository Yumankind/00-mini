// A SESSION burst from a browser: the agent goes to the cloud for one task, keeps working here, and
// the result MERGES home. The browser half of `apps/00d/src/burst-bundle.ts` (session mode) and
// `apps/00d/src/burst-merge.ts`, for 00 Mini's cloud sessions.
//
// THE FORMAT IS THE ENGINE'S, NOT A NEW ONE. The container that runs the task is the same 00d engine
// a Mac bursts to, and it imports this file with its own `importBundle`. So the payload is exactly
// what the engine's session export writes:
//
//   burst.json                 manifest v2, mode "session", the BASELINE, host "browser"
//   profile.json               who the agent is (brain re-pointed at the workspace's credits: see below)
//   workspace/<identity>       IDENTITY_FILES + IDENTITY_DIRS from @00/shared, each file hashed into
//                              the baseline
//   fs/<path>/...              the chosen folders, hashed into the baseline
//
// and a RESULT carries workspace/, fs/, home/sessions, home/timeline, home/sidecars, the baseline
// echoed back, and `carriesHome: true`. `apps/00d/test/browser-session-bundle.test.ts` proves both
// directions against the engine's own importer and exporter.
//
// WHAT A TAB CANNOT SEND. A chosen folder that is a git repository is REFUSED, by name: the engine
// sends a repo as a `git bundle` (git's offline transport) and merges it back as git, and a browser
// has no `git bundle`. Sending the working tree without its history would bring it home as plain
// files over a repo, which is worse than not sending it. Secrets never travel from a tab either (the
// vault is sealed by the person's password), and the result's secrets are not taken in.
//
// THE BRAIN. The tab's own brains (LiteRT, WebLLM, a sponsored purse, BYOK keys in the vault) do not
// exist in a container. The engine re-points a CLI brain or a local model server it cannot run; it
// knows nothing about browser providers. So the profile that travels is re-pointed HERE, at the
// container's own brain (`cloud-credits`, the workspace's credits), when the caller says so.

import {
  IDENTITY_DIRS,
  IDENTITY_FILES,
  classify,
  type BurstBaseline,
  type BurstManifest,
} from "@00/shared";
import { fromUtf8, utf8 } from "./bytes.js";
import { ignoreMatcherFor, MANIFEST_NAME } from "./bundle.js";
import { decryptBundle, encryptBundle } from "./crypto.js";
import { fail } from "./errors.js";
import { gunzip, gzip } from "./gzip.js";
import { readTar, tarPack, type TarEntry } from "./tar.js";
import type { AgentFs } from "./types.js";

/** Per-agent sidecar maps that ride home with the sessions they describe (burst-bundle.ts). */
export const SESSION_SIDECAR_FILES = [
  "session-titles.json",
  "session-origins.json",
  "session-starters.json",
  "session-folders.json",
  "session-finish.json",
  "session-share.json",
] as const;

/** Where the provenance of merged sessions is kept, as on the Mac (`cloud-sessions.json`). */
export const CLOUD_SESSIONS_MARK = "cloud-sessions.json";

async function sha256Hex(data: Uint8Array): Promise<string> {
  const copy = new Uint8Array(data.byteLength);
  copy.set(data);
  const digest = await globalThis.crypto.subtle.digest("SHA-256", copy.buffer);
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

/** A chosen path, checked the way the engine checks it (`assertSafeRelPath`). */
export function assertSafeSessionPath(p: string): string {
  const clean = p.replace(/^\.?\/+/, "").replace(/\/+$/, "");
  if (!clean || clean.startsWith("/") || clean.split("/").includes("..") || clean.includes("\0")) {
    fail("unsafe_bundle_path", `unsafe path: ${JSON.stringify(p.slice(0, 120))}`);
  }
  return clean;
}

async function exists(fs: AgentFs, path: string): Promise<boolean> {
  return (await fs.stat(path)) !== null;
}

/** Every file under `dir` (agent-root-relative), as `dir`-relative paths. Missing dir = none. */
async function filesUnder(fs: AgentFs, dir: string): Promise<string[]> {
  if (!(await exists(fs, dir))) return [];
  const out: string[] = [];
  for await (const entry of fs.walk(dir)) {
    const rel = entry.path.startsWith(`${dir}/`) ? entry.path.slice(dir.length + 1) : entry.path;
    out.push(rel);
  }
  return out.sort();
}

async function timelineIdsOf(fs: AgentFs): Promise<string[]> {
  const ids: string[] = [];
  for (const name of await filesUnder(fs, "timeline")) {
    if (!name.endsWith(".jsonl")) continue;
    for (const line of (await fs.readText(`timeline/${name}`)).split("\n")) {
      if (!line.trim()) continue;
      try {
        const id = (JSON.parse(line) as { id?: unknown }).id;
        if (typeof id === "string") ids.push(id);
      } catch {
        /* a torn line: not an id */
      }
    }
  }
  return ids;
}

/**
 * The chosen folders, checked the way the export will check them, so a caller can refuse BEFORE it
 * opens a lease (and spends a round trip on the workspace's hours) rather than after. Returns them
 * normalised. Throws `unsafe_bundle_path`, `session_path_missing` or `session_git_unsupported`.
 */
export async function checkSessionPaths(fs: AgentFs, paths: readonly string[]): Promise<string[]> {
  const clean = paths.map(assertSafeSessionPath);
  for (const rel of clean) {
    if (!(await exists(fs, `workspace/${rel}`))) fail("session_path_missing", `no such workspace folder: ${rel}`);
    if (await exists(fs, `workspace/${rel}/.git`)) {
      fail(
        "session_git_unsupported",
        `${rel} is a git repository, and a repository cannot travel from a browser yet (it would arrive without its history). Choose a folder that is not a repository, or run this from the Mac.`,
      );
    }
  }
  return clean;
}

export interface SessionExportOptions {
  /** The LEASE TOKEN: the worker hands it to the container too, and the key derives from it. */
  secret: string;
  /** Workspace-relative folders to take along (`projects/site`). Git repositories are refused. */
  paths?: string[];
  /**
   * The brain the COPY thinks with. Absent leaves the profile as it is. The Mini passes
   * `{ provider: "cloud-credits", model }`: the container's own provider, on the workspace's credits.
   */
  brain?: { provider: string; model: string };
  createdAt?: Date;
}

export interface SessionExport {
  bytes: Uint8Array;
  manifest: BurstManifest;
}

/**
 * Write a SESSION bundle (manifest v2) the engine's replica imports. The local agent is not touched:
 * it keeps working while the cloud runs, and the baseline is what lets the merge tell the two apart.
 */
export async function exportSessionBundle(fs: AgentFs, opts: SessionExportOptions): Promise<SessionExport> {
  let profile: Record<string, unknown>;
  try {
    profile = JSON.parse(await fs.readText("profile.json")) as Record<string, unknown>;
  } catch {
    return fail("agent_id_unknown", "this agent has no readable profile.json");
  }
  const agentId = typeof profile.id === "string" ? profile.id : "";
  if (!agentId) fail("agent_id_unknown", "profile.json carries no id");

  const ignore = await ignoreMatcherFor(fs);
  const ignoredWs = (wsRel: string) => classify(`workspace/${wsRel}`, ignore) === "ephemeral";
  const paths = await checkSessionPaths(fs, opts.paths ?? []);

  const entries: TarEntry[] = [];
  const baselineFiles: Record<string, string> = {};
  const pack = async (payloadPath: string, source: string, baselineKey: string | null) => {
    const data = await fs.readFile(source);
    entries.push({ path: payloadPath, kind: "file", data, mtime: 0 });
    if (baselineKey) baselineFiles[baselineKey] = await sha256Hex(data);
  };

  // The agent itself: identity, memory, skills, public knowledge. Same lists as the engine's.
  for (const f of IDENTITY_FILES) {
    const stat = await fs.stat(`workspace/${f}`);
    if (stat?.kind === "file") await pack(`workspace/${f}`, `workspace/${f}`, f);
  }
  for (const d of IDENTITY_DIRS) {
    for (const rel of await filesUnder(fs, `workspace/${d}`)) {
      if (ignoredWs(`${d}/${rel}`)) continue;
      await pack(`workspace/${d}/${rel}`, `workspace/${d}/${rel}`, `${d}/${rel}`);
    }
  }
  // The chosen folders, under fs/, hashed into the baseline like the engine's non-git paths.
  for (const rel of paths) {
    for (const sub of await filesUnder(fs, `workspace/${rel}`)) {
      if (ignoredWs(`${rel}/${sub}`)) continue;
      if (baselineFiles[`${rel}/${sub}`] !== undefined) continue; // an identity dir chosen twice
      await pack(`fs/${rel}/${sub}`, `workspace/${rel}/${sub}`, `${rel}/${sub}`);
    }
  }

  const travelling = opts.brain ? { ...profile, engine: "pi", model: { provider: opts.brain.provider, model: opts.brain.model } } : profile;
  entries.push({ path: "profile.json", kind: "file", data: utf8.encode(`${JSON.stringify(travelling, null, 2)}\n`), mtime: 0 });

  const baseline: BurstBaseline = {
    files: baselineFiles,
    sessions: (await filesUnder(fs, "sessions")).filter((f) => f.endsWith(".jsonl") && !f.includes("/")),
    timelineIds: await timelineIdsOf(fs),
  };
  const manifest: BurstManifest = {
    version: 2,
    agentId,
    mode: "session",
    ...(paths.length ? { paths } : {}),
    gitRepos: [],
    createdAt: (opts.createdAt ?? new Date()).toISOString(),
    baseline,
    host: "browser",
  };
  entries.unshift({ path: MANIFEST_NAME, kind: "file", data: utf8.encode(JSON.stringify(manifest, null, 2)), mtime: 0 });
  return { bytes: await encryptBundle(await gzip(tarPack(entries)), opts.secret), manifest };
}

// ── Coming home: the merge ──────────────────────────────────────────────────────────────────────

export interface SessionMergeConflict {
  path: string;
  kind: "both-changed" | "sidecar" | "git";
  detail: string;
}

export interface SessionMergeReport {
  applied: string[];
  conflicts: SessionMergeConflict[];
  /** Names the cloud copy held secrets under. Never taken in (see the header). */
  secretsLeftInCloud: number;
}

/** yyyymmddHHMM, the engine's `cloudStamp`. */
export function cloudStamp(now = new Date()): string {
  const p = (n: number) => String(n).padStart(2, "0");
  return `${now.getFullYear()}${p(now.getMonth() + 1)}${p(now.getDate())}${p(now.getHours())}${p(now.getMinutes())}`;
}

/** `notes/foo.md` → `notes/foo.cloud-<ts>.md`, the engine's `cloudSibling`. */
export function cloudSibling(rel: string, stamp: string): string {
  const slash = rel.lastIndexOf("/");
  const dir = slash >= 0 ? rel.slice(0, slash + 1) : "";
  const base = slash >= 0 ? rel.slice(slash + 1) : rel;
  const dot = base.lastIndexOf(".");
  const hasExt = dot > 0;
  const stem = hasExt ? base.slice(0, dot) : base;
  const ext = hasExt ? base.slice(dot) : "";
  return `${dir}${stem}.cloud-${stamp}${ext}`;
}

function sameBytes(a: Uint8Array, b: Uint8Array): boolean {
  if (a.byteLength !== b.byteLength) return false;
  for (let i = 0; i < a.byteLength; i++) if (a[i] !== b[i]) return false;
  return true;
}

async function readMaybe(fs: AgentFs, path: string): Promise<Uint8Array | null> {
  const stat = await fs.stat(path);
  if (!stat || stat.kind !== "file") return null;
  return fs.readFile(path);
}

function jsonObject(text: string | null): Record<string, unknown> {
  if (!text) return {};
  try {
    const parsed: unknown = JSON.parse(text);
    return parsed && typeof parsed === "object" && !Array.isArray(parsed) ? (parsed as Record<string, unknown>) : {};
  } catch {
    return {};
  }
}

/** The engine's per-file baseline rule (`reconcileFile`). */
async function reconcile(
  fs: AgentFs,
  cloud: Uint8Array,
  wsRel: string,
  baseline: BurstBaseline | undefined,
  stamp: string,
  report: SessionMergeReport,
): Promise<void> {
  const target = `workspace/${wsRel}`;
  const local = await readMaybe(fs, target);
  if (!local) {
    await fs.writeFile(target, cloud);
    report.applied.push(`${wsRel} added`);
    return;
  }
  if (sameBytes(local, cloud)) return;
  const was = baseline?.files[wsRel];
  if (was && was === (await sha256Hex(local))) {
    await fs.writeFile(target, cloud);
    report.applied.push(`${wsRel} updated from the cloud`);
    return;
  }
  const sibling = cloudSibling(wsRel, stamp);
  await fs.writeFile(`workspace/${sibling}`, cloud);
  const name = sibling.slice(sibling.lastIndexOf("/") + 1);
  report.conflicts.push({
    path: wsRel,
    kind: "both-changed",
    detail: baseline
      ? `both sides edited it - the cloud copy is beside it as ${name}`
      : `no baseline to compare against, so the cloud copy is beside it as ${name}`,
  });
}

export interface SessionMergeOptions {
  secret: string;
  now?: Date;
}

/**
 * Merge a RESULT bundle into this agent. The engine's `mergeSessionResult`, rule for rule:
 *
 *   1. sessions unite by filename, never overwritten; the ones that arrive are marked cloud-born
 *   2. timeline days unite by event id and re-sort by ts; cloud-born events get `cloud: true`
 *   3. sidecar maps unite by key, LOCAL winning every shared key
 *   4. MEMORY.md gets the cloud's new lines appended, never reordered or dropped
 *   5. identity files at the workspace root are LOCAL-WINS in silence
 *   6. every other workspace file, and the chosen folders, land by the baseline rule
 */
export async function mergeSessionResult(fs: AgentFs, bytes: Uint8Array, opts: SessionMergeOptions): Promise<SessionMergeReport & { manifest: BurstManifest }> {
  const tar = await gunzip(await decryptBundle(bytes, opts.secret));
  const files = new Map<string, Uint8Array>();
  let manifest: BurstManifest | undefined;
  for (const entry of readTar(tar)) {
    if (entry.kind !== "file") continue;
    const base = entry.path.slice(entry.path.lastIndexOf("/") + 1);
    if (base.startsWith("._")) continue; // AppleDouble junk from an old mac hub
    if (entry.path === MANIFEST_NAME) {
      try {
        manifest = JSON.parse(fromUtf8.decode(entry.data)) as BurstManifest;
      } catch {
        fail("bundle_manifest_unreadable", "this bundle's burst.json is not JSON");
      }
      continue;
    }
    files.set(entry.path, entry.data);
  }
  if (!manifest) return fail("bundle_manifest_missing", "this bundle has no burst.json at its root");
  if (manifest.mode !== "session") fail("bundle_mode_unsupported", `this is a ${manifest.mode} bundle, not a session result`);
  const profile = jsonObject(await fs.readText("profile.json").catch(() => null));
  if (profile.id !== manifest.agentId) {
    fail("bundle_agent_mismatch", `this result belongs to agent ${manifest.agentId}, not to this one`);
  }
  for (const key of Object.keys(manifest.baseline?.files ?? {})) assertSafeSessionPath(key);

  const report: SessionMergeReport = { applied: [], conflicts: [], secretsLeftInCloud: 0 };
  const baseline = manifest.baseline;
  const stamp = cloudStamp(opts.now);
  const under = (prefix: string) =>
    [...files.keys()].filter((p) => p.startsWith(prefix)).map((p) => p.slice(prefix.length)).sort();

  // 1. Sessions.
  const arrived: string[] = [];
  for (const name of under("home/sessions/")) {
    if (!name.endsWith(".jsonl") || name.includes("/")) continue;
    assertSafeSessionPath(name);
    if (await readMaybe(fs, `sessions/${name}`)) continue;
    await fs.writeFile(`sessions/${name}`, files.get(`home/sessions/${name}`)!);
    arrived.push(name.replace(/\.jsonl$/, ""));
  }
  if (arrived.length) {
    const mark = jsonObject(await fs.readText(CLOUD_SESSIONS_MARK).catch(() => null)) as Record<string, true>;
    for (const id of arrived) mark[id] = true;
    await fs.writeFile(CLOUD_SESSIONS_MARK, `${JSON.stringify(mark, null, 2)}\n`);
    report.applied.push(`${arrived.length} cloud session${arrived.length === 1 ? "" : "s"}`);
  }

  // 2. The timeline.
  const homeIds = new Set(baseline?.timelineIds ?? []);
  let newEvents = 0;
  for (const name of under("home/timeline/")) {
    if (!name.endsWith(".jsonl") || name.includes("/")) continue;
    assertSafeSessionPath(name);
    const parse = (text: string) =>
      text
        .split("\n")
        .filter((l) => l.trim())
        .map((raw) => {
          try {
            const o = JSON.parse(raw) as { id?: unknown; ts?: unknown };
            return { raw, id: typeof o.id === "string" ? o.id : undefined, ts: o.ts, parsed: true };
          } catch {
            return { raw, id: undefined, ts: undefined, parsed: false };
          }
        });
    const stampCloud = (l: ReturnType<typeof parse>[number]) => {
      if (!l.parsed || (l.id && homeIds.has(l.id))) return l;
      const o = JSON.parse(l.raw) as Record<string, unknown>;
      o.cloud = true;
      return { ...l, raw: JSON.stringify(o) };
    };
    const cloudLines = parse(fromUtf8.decode(files.get(`home/timeline/${name}`)!));
    const localText = await fs.readText(`timeline/${name}`).catch(() => null);
    if (localText === null) {
      const lines = cloudLines.map(stampCloud);
      await fs.writeFile(`timeline/${name}`, `${lines.map((l) => l.raw).join("\n")}\n`);
      newEvents += lines.length;
      continue;
    }
    const local = parse(localText);
    const seen = new Set(local.map((l) => l.id).filter((id): id is string => !!id));
    const merged = [...local];
    let added = 0;
    for (const line of cloudLines) {
      if (line.id && seen.has(line.id)) continue;
      if (line.id) seen.add(line.id);
      merged.push(stampCloud(line));
      added++;
    }
    if (!added) continue;
    const key = (v: unknown) => (typeof v === "number" ? String(v).padStart(20, "0") : typeof v === "string" ? v : "");
    const ordered = merged.filter((l) => l.parsed).sort((a, b) => key(a.ts).localeCompare(key(b.ts)));
    const torn = merged.filter((l) => !l.parsed);
    await fs.writeFile(`timeline/${name}`, `${[...ordered, ...torn].map((l) => l.raw).join("\n")}\n`);
    newEvents += added;
  }
  if (newEvents) report.applied.push(`${newEvents} new timeline event${newEvents === 1 ? "" : "s"}`);

  // 3. Sidecars.
  for (const name of SESSION_SIDECAR_FILES) {
    const cloudBytes = files.get(`home/sidecars/${name}`);
    if (!cloudBytes) continue;
    const cloud = jsonObject(fromUtf8.decode(cloudBytes));
    const local = jsonObject(await fs.readText(name).catch(() => null));
    let added = 0;
    for (const [key, value] of Object.entries(cloud)) {
      if (!(key in local)) {
        local[key] = value;
        added++;
      } else if (JSON.stringify(local[key]) !== JSON.stringify(value)) {
        report.conflicts.push({
          path: name,
          kind: "sidecar",
          detail: `"${key}" differs - kept the local value and dropped the cloud's (${JSON.stringify(value).slice(0, 80)})`,
        });
      }
    }
    if (added) {
      await fs.writeFile(name, `${JSON.stringify(local, null, 2)}\n`);
      report.applied.push(`${name}: ${added} new ${added === 1 ? "entry" : "entries"}`);
    }
  }

  // 4. MEMORY.md, appended.
  const cloudMemory = files.get("workspace/MEMORY.md");
  if (cloudMemory) {
    const localMemory = await fs.readText("workspace/MEMORY.md").catch(() => null);
    if (localMemory === null) {
      await fs.writeFile("workspace/MEMORY.md", cloudMemory);
      report.applied.push("MEMORY.md added");
    } else {
      const known = new Set(localMemory.split("\n"));
      const appended: string[] = [];
      for (const line of fromUtf8.decode(cloudMemory).split("\n")) {
        if (!line.trim() || known.has(line)) continue;
        known.add(line);
        appended.push(line);
      }
      if (appended.length) {
        const joined = localMemory.endsWith("\n") ? localMemory : `${localMemory}\n`;
        await fs.writeFile("workspace/MEMORY.md", `${joined}${appended.join("\n")}\n`);
        report.applied.push(`MEMORY.md: ${appended.length} line${appended.length === 1 ? "" : "s"} appended`);
      }
    }
  }

  // 5 + 6. The workspace: identity at the root stays local; everything else by the baseline rule.
  for (const rel of under("workspace/")) {
    assertSafeSessionPath(rel);
    if (!rel.includes("/") && (IDENTITY_FILES as readonly string[]).includes(rel)) continue;
    await reconcile(fs, files.get(`workspace/${rel}`)!, rel, baseline, stamp, report);
  }
  for (const rel of under("fs/")) {
    assertSafeSessionPath(rel);
    await reconcile(fs, files.get(`fs/${rel}`)!, rel, baseline, stamp, report);
  }
  // A git repository cannot have gone up from a browser, but a result is the replica's word: say so
  // rather than drop it silently.
  for (const repo of manifest.gitRepos ?? []) {
    report.conflicts.push({ path: repo.path, kind: "git", detail: "a git repository came back, and a browser cannot merge a git bundle - pick it up from the Mac" });
  }
  const secrets = files.get("agent-secrets.json");
  if (secrets) report.secretsLeftInCloud = Object.keys(jsonObject(fromUtf8.decode(secrets))).length;
  return { ...report, manifest };
}
