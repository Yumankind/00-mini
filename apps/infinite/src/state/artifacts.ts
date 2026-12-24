/**
 * COLLABORATIVE ARTIFACTS IN 00 MINI — the gate, the list, and the five acts.
 *
 * 00 Mini is a main-agent host WHILE it is connected to an Overblast workspace, so it gets what the Mac
 * gets there: share a copy of its own workspace files (a file, or a folder as a small site), update it,
 * read and answer the comments, pull a version back, see the workspace's list with open-comment
 * counts, and open one on the collab page. Not connected, none of it is offered (the gate is `off`).
 *
 * THE GATE is the worker's config read (`GET /v1/artifacts/computers/:cid/config`): a 404 is the feature
 * dark, and anything else that fails reads as off too. Re-read when the workspace changes.
 *
 * OPENING is a new browser tab on `<collabOrigin>/x/handoff#code=<code>` — the code in the
 * FRAGMENT, which never reaches a server, and the collab page takes it out of history before it posts.
 * The tab is reserved inside the click, before the handoff is minted, so a popup blocker lets it through.
 *
 * A shared artifact is a COPY. What this browser remembers per agent (kv, `00.artifacts.<agentId>`) is
 * which workspace path each artifact came from and the last version it saw — the base `artifact_update`
 * sends, so a version someone else uploaded is a refusal to ask about and never an overwrite.
 *
 * LIVE EDITING, only while the config says `editing.enabled`: people edit
 * on the collab page, which this app opens in a new tab like any artifact (there is no editor in the
 * Mini). An update is MERGED into their edits from that base (the answer says so, or "no changes"); a
 * pull saves their edits as a version first when this person may write; a Markdown file can be shared
 * `as: "document"`.
 *
 * DESIGN CANVASES, only while the config lists `canvas` in `creatableKinds`: a workspace folder
 * holding `canvas.json` and a page per frame at `frames/<id>/index.html` can be shared `as: "canvas"`.
 * The folder is checked here before any call (`canvasShareRefusal` from `@00/shared`: a file, a folder
 * without `canvas.json`, or a layout that breaks the rules is one sentence), then it goes up exactly as a
 * site folder does, with `canvas.json` as its entry. The collab page shows it; the Mini lists and opens it.
 */
import { computed, ref } from "vue";
import type {
  ArtifactPullResult,
  ArtifactPullVersion,
  ArtifactShareRequest,
  ArtifactShareResult,
  ArtifactThread,
  ArtifactUpdateResult,
} from "@00/agent-runtime";
import {
  addComment,
  artifactsConfig,
  commitVersion,
  createArtifact,
  createSiteFor,
  createGrants,
  createLink,
  getArtifact,
  listArtifactsFor,
  listComments,
  listSitesFor,
  markDone,
  mintHandoff,
  missingBlobs,
  publishArtifact,
  putBlob,
  readArtifact,
  readSite,
  readSites,
  settleArtifact,
  siteNameCheck,
  versionFile,
  versionManifest,
  type MiniArtifact,
  type MiniArtifactsConfig,
  type MiniSite,
  type MiniSitesRead,
} from "../lib/artifacts-api.js";
import { CANVAS_LAYOUT_FILE, canvasShareRefusal, mayPublishArtifact, type SiteNameCheck } from "@00/shared";
import { consoleOrigin } from "../registry/overblast-link.js";
import { OverblastApiError } from "../lib/overblast-api.js";
import { kvGet, kvSet } from "../lib/kv.js";
import { relayOrigin } from "../mac/config.js";
import { activateWorkspaceId } from "./activate-brain.js";
import { agent } from "./agent.js";
import { overblastSessionJwt, overblastSignedIn } from "./overblast-account.js";

// ── The gate ────────────────────────────────────────────────────────────────────────────────────

const config = ref<MiniArtifactsConfig | null>(null);
const configFor = ref<string | null>(null);
const rows = ref<MiniArtifact[]>([]);

export type ArtifactsGate = "off" | "ready";

/** Ready only while signed in, a workspace is selected, and ITS worker said the feature is on. */
export const artifactsGate = computed<ArtifactsGate>(() =>
  overblastSignedIn.value && activateWorkspaceId.value && configFor.value === activateWorkspaceId.value && config.value?.enabled
    ? "ready"
    : "off",
);
export const artifactsConfigNow = computed(() => config.value);
/** P2: the selected workspace's worker has live editing on (the config's `editing.enabled`). */
export const artifactsEditingOn = computed(() => artifactsGate.value === "ready" && config.value?.editing?.enabled === true);
/** The glyph a row of this kind shows (TablerIcon names): a design canvas has its own, `artboard`. */
export function artifactKindGlyph(kind: MiniArtifact["kind"]): string {
  return kind === "site" ? "folder" : kind === "document" ? "file-text" : kind === "canvas" ? "artboard" : "file";
}

export const artifactsCanvasOn = computed(() => artifactsGate.value === "ready" && (config.value?.creatableKinds ?? []).includes("canvas"));
export const artifactRows = computed(() => rows.value);
export const artifactsOpenComments = computed(() => rows.value.reduce((n, r) => n + r.openComments, 0));

/** Read the config for the selected workspace. Any failure is "off" — the feature is dark by default. */
export async function refreshArtifactsGate(): Promise<void> {
  const cid = activateWorkspaceId.value;
  if (!cid || !overblastSignedIn.value) {
    config.value = null;
    configFor.value = null;
    rows.value = [];
    return;
  }
  try {
    const jwt = await overblastSessionJwt();
    const cfg = await artifactsConfig(relayOrigin(), jwt, cid);
    config.value = cfg && typeof cfg === "object" ? { ...cfg, enabled: cfg.enabled !== false } : null;
  } catch {
    config.value = null;
  }
  configFor.value = cid;
}

function ready(): { origin: string; cid: string } {
  const cid = activateWorkspaceId.value;
  if (artifactsGate.value !== "ready" || !cid) throw new Error("Sharing for review needs a connected Overblast workspace that offers it.");
  return { origin: relayOrigin(), cid };
}

function paused(): void {
  if (config.value?.paused) throw new Error("Sharing new artifacts is paused on the platform right now. Reading and replying still work.");
}

/** The worker's sentence, with the one refusal this app can name better. */
function said(err: unknown): Error {
  if (err instanceof OverblastApiError) {
    if (err.code === "plan_required") return new Error("Sharing with people outside the workspace needs the Overblast Plan on this workspace.");
    if (err.code === "capability_missing") return new Error("This workspace does not let you share with people outside it.");
    if (err.code === "kind_not_available") return new Error("That kind of artifact is not available on this workspace yet.");
    return new Error(err.message);
  }
  return err instanceof Error ? err : new Error(String(err));
}

// ── What this browser remembers per agent ───────────────────────────────────────────────────────

interface Remembered {
  path?: string;
  lastSeenHead: number;
  uploadedAt?: number;
}

const memKey = () => `00.artifacts.${agent.value?.profile.id ?? "none"}`;

async function remembered(): Promise<Record<string, Remembered>> {
  const got = await kvGet<Record<string, Remembered>>(memKey());
  return got && typeof got === "object" ? got : {};
}

async function remember(aid: string, patch: Partial<Remembered>): Promise<void> {
  const all = await remembered();
  const prev = all[aid];
  const next: Remembered = { ...{ lastSeenHead: 0 }, ...prev, ...patch };
  if (prev && patch.lastSeenHead !== undefined) next.lastSeenHead = Math.max(prev.lastSeenHead, patch.lastSeenHead);
  all[aid] = next;
  await kvSet(memKey(), JSON.parse(JSON.stringify(all)));
}

/** The artifact this browser most recently shared FROM a workspace path, or null. */
export async function sharedFromPath(rel: string): Promise<string | null> {
  const want = rel.replace(/^workspace\//, "").replace(/^\/+|\/+$/g, "");
  const hits = Object.entries(await remembered())
    .filter(([, r]) => r.path === want)
    .sort((a, b) => (b[1].uploadedAt ?? 0) - (a[1].uploadedAt ?? 0));
  return hits[0]?.[0] ?? null;
}

// ── Reading the workspace (the agent's own files) ───────────────────────────────────────────────

const SEGMENT = /^[A-Za-z0-9._-]+$/;
const INLINE_MAX = 5 * 1024 * 1024;
const FILE_MAX = 25 * 1024 * 1024;

/** The publish door's rule for one path inside an artifact, or null when it passes. */
export function pathRefusal(rel: string): string | null {
  if (!rel || rel.length > 255) return "too long";
  const segs = rel.split("/");
  if (segs.length > 10) return "nested too deep";
  for (const s of segs) {
    if (!s || s.startsWith(".")) return "hidden or empty name";
    if (!SEGMENT.test(s)) return "only letters, digits, dot, dash and underscore";
  }
  return null;
}

/** A single file's own name made acceptable (a file artifact's one path is a label, nothing links to it). */
export function safeFileName(name: string): string {
  const out = name.normalize("NFKD").replace(/[̀-ͯ]/g, "").replace(/[^A-Za-z0-9._-]+/g, "-").replace(/^[.-]+/, "").replace(/-+/g, "-");
  return out.slice(-120) || "file";
}

export interface Packed {
  /** `canvas`: a folder read by `packCanvas`, entry `canvas.json`. */
  kind: "file" | "site" | "canvas";
  entry: string;
  files: { path: string; bytes: Uint8Array; sha256: string; size: number }[];
}

async function sha256(bytes: Uint8Array): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", bytes as unknown as ArrayBuffer);
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

/** Read a workspace path (`projects/site`, not `workspace/projects/site`) into what an upload sends. */
export async function packWorkspacePath(rel: string): Promise<Packed> {
  const owned = agent.value;
  if (!owned) throw new Error("The agent is not ready yet.");
  const clean = rel.replace(/^\/+|\/+$/g, "").replace(/^workspace\//, "");
  if (!clean || clean.split("/").some((s) => s === ".." || s === ".")) throw new Error("Share a file or folder inside the workspace.");
  const full = `workspace/${clean}`;
  const st = await owned.fs.stat(full);
  if (!st) throw new Error("That path does not exist in the workspace.");
  if (st.kind === "file") {
    if (st.size > FILE_MAX) throw new Error("That file is larger than 25 MB, the most one shared file may be.");
    const bytes = await owned.fs.readFile(full);
    const name = safeFileName(clean.split("/").pop() ?? "file");
    return { kind: "file", entry: name, files: [{ path: name, bytes, sha256: await sha256(bytes), size: bytes.byteLength }] };
  }
  const files: Packed["files"] = [];
  const refused: string[] = [];
  for await (const { path } of owned.fs.walk(full, { maxEntries: 2001 })) {
    const inner = path.slice(full.length + 1);
    if (!inner || inner.split("/").some((s) => s.startsWith(".") || s === "node_modules")) continue;
    if (pathRefusal(inner)) {
      refused.push(inner);
      continue;
    }
    const bytes = await owned.fs.readFile(path);
    if (bytes.byteLength > FILE_MAX) {
      refused.push(inner);
      continue;
    }
    files.push({ path: inner, bytes, sha256: await sha256(bytes), size: bytes.byteLength });
  }
  if (refused.length) throw new Error(`These files cannot be shared as they are named or sized: ${refused.slice(0, 8).join(", ")}. Rename or remove them, then share again.`);
  if (!files.length) throw new Error("That folder has no files to share.");
  if (files.length > 2000) throw new Error("That folder has more than 2,000 files.");
  const paths = files.map((f) => f.path);
  const top = paths.filter((p) => !p.includes("/"));
  const entry = paths.includes("index.html") ? "index.html" : top.find((p) => /\.html?$/i.test(p)) ?? top[0] ?? paths[0]!;
  return { kind: "site", entry, files };
}

/** Does a workspace folder hold `canvas.json` at its top (the sheet offers "as a design canvas" then)? */
export async function hasCanvasLayout(rel: string): Promise<boolean> {
  const owned = agent.value;
  const clean = rel.replace(/^\/+|\/+$/g, "").replace(/^workspace\//, "");
  if (!owned || !clean) return false;
  try {
    return (await owned.fs.stat(`workspace/${clean}/${CANVAS_LAYOUT_FILE}`))?.kind === "file";
  } catch {
    return false;
  }
}

/**
 * Read a workspace folder as a design canvas: refused before any call when it is a file, has no
 * `canvas.json`, or its layout breaks the rules or names a page the folder does not hold.
 */
export async function packCanvas(rel: string): Promise<Packed> {
  const owned = agent.value;
  if (!owned) throw new Error("The agent is not ready yet.");
  const clean = rel.replace(/^\/+|\/+$/g, "").replace(/^workspace\//, "");
  const st = clean ? await owned.fs.stat(`workspace/${clean}`) : null;
  if (st?.kind === "file") throw new Error(canvasShareRefusal("file", null, () => false)!);
  if (st && !(await hasCanvasLayout(clean))) throw new Error(canvasShareRefusal("folder", null, () => false)!);
  const packed = await packWorkspacePath(rel);
  const layout = packed.files.find((f) => f.path === CANVAS_LAYOUT_FILE);
  const paths = new Set(packed.files.map((f) => f.path));
  const why = canvasShareRefusal("folder", layout ? new TextDecoder().decode(layout.bytes) : null, (p) => paths.has(p));
  if (why) throw new Error(why);
  return { ...packed, kind: "canvas", entry: CANVAS_LAYOUT_FILE };
}

async function uploadVersion(origin: string, jwt: string, aid: string, packed: Packed, extra: { label?: string; baseVersion?: number } = {}) {
  // A document names no entry (it opens at doc.html): `entry: ""` sends none.
  const manifest = packed.files.map(({ path, sha256: s, size }) => ({ path, sha256: s, size }));
  const { missing } = await missingBlobs(origin, jwt, aid, manifest);
  const want = new Set(missing ?? []);
  const sent = new Set<string>();
  for (const f of packed.files) {
    if (!want.has(f.sha256) || sent.has(f.sha256)) continue;
    await putBlob(origin, jwt, aid, f.sha256, f.bytes);
    sent.add(f.sha256);
  }
  return commitVersion(origin, jwt, aid, { files: manifest, ...(packed.entry ? { entry: packed.entry } : {}), ...extra });
}

function base64(bytes: Uint8Array): string {
  let s = "";
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(s);
}

// ── The acts (the tools' bridge and the sheet both call these) ──────────────────────────────────

const DOCUMENT_MARKDOWN_MAX = 2 * 1024 * 1024;

export async function shareFromWorkspace(req: ArtifactShareRequest): Promise<ArtifactShareResult> {
  const { origin, cid } = ready();
  paused();
  const asDocument = req.as === "document";
  const asCanvas = req.as === "canvas";
  if (asDocument && !config.value?.editing?.enabled) throw new Error("Documents are not available on this workspace: live editing is not on for it.");
  if (asCanvas && !artifactsCanvasOn.value) throw new Error("Design canvases are not available on this workspace.");
  const packed = asCanvas ? await packCanvas(req.path) : await packWorkspacePath(req.path);
  if (asDocument && (packed.kind !== "file" || !/\.(md|markdown)$/i.test(req.path))) throw new Error("Only a Markdown (.md) file can be shared as a document.");
  const jwt = await overblastSessionJwt();
  const title = (req.title?.trim() || req.path.split("/").filter(Boolean).pop()?.replace(asDocument ? /\.(md|markdown)$/i : /$^/, "") || "Shared file").slice(0, 120);
  try {
    let art: MiniArtifact | null;
    let version: number;
    if (asDocument) {
      const f = packed.files[0]!;
      if (f.size > DOCUMENT_MARKDOWN_MAX) throw new Error("That Markdown file is larger than 2 MB, the most one document may start from.");
      // One call: the worker parses the Markdown with its one parser and cuts version 1.
      const r = await createArtifact(origin, jwt, cid, { title, kind: "document", from: { markdown: new TextDecoder().decode(f.bytes) } });
      art = readArtifact(r.artifact);
      version = r.version?.n ?? art?.headVersion ?? 1;
    } else if (packed.kind === "file" && packed.files[0]!.size <= INLINE_MAX) {
      const f = packed.files[0]!;
      const r = await createArtifact(origin, jwt, cid, { title, kind: "file", entry: f.path, files: [{ path: f.path, base64: base64(f.bytes) }] });
      art = readArtifact(r.artifact);
      version = r.version?.n ?? art?.headVersion ?? 1;
    } else {
      const r = await createArtifact(origin, jwt, cid, { title, kind: packed.kind });
      const created = readArtifact(r.artifact);
      if (!created) throw new Error("The worker did not describe the new artifact.");
      const up = await uploadVersion(origin, jwt, created.id, packed);
      art = readArtifact(up.artifact) ?? created;
      version = up.version.n;
    }
    if (!art) throw new Error("The worker did not describe the new artifact.");
    await remember(art.id, { path: req.path.replace(/^workspace\//, ""), lastSeenHead: version, uploadedAt: Date.now() });
    const out: ArtifactShareResult = { artifactId: art.id, url: art.url, version, invited: [], skipped: [] };
    if (asDocument) out.kind = "document";
    if (asCanvas) out.kind = "canvas";
    const problems: string[] = [];
    if (req.emails?.length) {
      try {
        const g = await createGrants(origin, jwt, art.id, { emails: req.emails, perms: req.perms ?? "comment", ...(req.note ? { note: req.note } : {}), notify: true });
        out.invited = (g.grants ?? []).map((x) => x.subject?.email ?? x.subject?.name ?? "").filter(Boolean);
        out.skipped = g.skipped ?? [];
      } catch (err) {
        problems.push(`Inviting people: ${said(err).message}`);
      }
    }
    if (req.link) {
      try {
        const l = await createLink(origin, jwt, art.id, { level: req.link.level, expires: req.link.expires ?? "7d" });
        if (l.link.url) out.linkUrl = l.link.url;
      } catch (err) {
        problems.push(`Making a link: ${said(err).message}`);
      }
    }
    if (problems.length) out.problems = problems;
    void refreshArtifactList();
    return out;
  } catch (err) {
    throw said(err);
  }
}

/** One sentence for what a new version did. */
export function updateSaid(n: number, merged: { base: number; over: number[]; kept: string[] } | null | undefined, unchanged: boolean): string {
  if (unchanged) return `No changes: this is the same as version ${n}, so nothing new was published.`;
  if (!merged) return `Version ${n} is what people see now.`;
  const kept = merged.kept.length ? ` Kept ${merged.kept.join(", ")}: people changed ${merged.kept.length === 1 ? "it" : "them"}, so the deletion was not applied.` : "";
  return `Merged with live edits: made from version ${merged.base}${merged.over.length ? `, merged over ${merged.over.join(", ")}` : ""}, and nobody's edits were overwritten. Version ${n} is what people see now.${kept}`;
}

export async function updateFromWorkspace(req: { id: string; path?: string; label?: string; overwrite?: boolean }): Promise<ArtifactUpdateResult> {
  const { origin } = ready();
  paused();
  const mem = (await remembered())[req.id];
  const path = req.path || mem?.path;
  if (!path) throw new Error("This agent did not share that artifact here, so it does not know which file it came from: pass the workspace path.");
  const jwt = await overblastSessionJwt();
  try {
    const current = readArtifact((await getArtifact(origin, jwt, req.id)).artifact);
    if (!current) throw new Error("No artifact with that id is visible here.");
    const packed = current.kind === "canvas" ? await packCanvas(path) : await packWorkspacePath(path);
    if (current.kind === "document") {
      if (packed.kind !== "file" || !/\.(md|markdown)$/i.test(path)) throw new Error("That artifact is a document; update it from a Markdown (.md) file.");
      packed.files[0]!.path = "doc.md";
      packed.entry = "";
    } else if (packed.kind !== current.kind) {
      throw new Error(current.kind === "file" ? "That artifact is a single file; update it from a file." : "That artifact is a folder; update it from a folder.");
    }
    if (current.kind === "file" && current.entry) {
      packed.files[0]!.path = current.entry;
      packed.entry = current.entry;
    }
    const baseVersion = req.overwrite ? current.headVersion : (mem?.lastSeenHead ?? current.headVersion);
    const up = await uploadVersion(origin, jwt, req.id, packed, { ...(req.label ? { label: req.label } : {}), baseVersion });
    await remember(req.id, { path, lastSeenHead: up.version.n, uploadedAt: Date.now() });
    void refreshArtifactList();
    const unchanged = up.unchanged === true;
    const merged = up.merged ?? null;
    return {
      artifactId: req.id,
      version: up.version.n,
      url: readArtifact(up.artifact)?.url ?? current.url,
      ...(unchanged ? { unchanged: true } : {}),
      ...(merged ? { merged: { base: merged.base, over: [...(merged.over ?? [])], kept: [...(merged.kept ?? [])] } } : {}),
      said: updateSaid(up.version.n, merged, unchanged),
    };
  } catch (err) {
    if (err instanceof OverblastApiError && err.code === "base_version_moved") {
      throw new Error(
        "Someone uploaded a newer version of this artifact since this workspace last saw it. Nothing was overwritten. " +
          "Ask the person whether to replace it (artifact_update with overwrite: true), or bring it back first with artifact_pull.",
      );
    }
    if (err instanceof OverblastApiError && err.code === "merge_conflict") {
      const paths = Array.isArray(err.body?.paths) ? (err.body.paths as unknown[]).filter((x): x is string => typeof x === "string") : [];
      throw new Error(
        `Nothing was applied: people changed ${paths.length ? paths.join(", ") : "a file"} since the version this workspace last saw, ` +
          "and it cannot be merged. Tell the person which file and ask before trying again: artifact_pull keeps their change, " +
          "artifact_update with overwrite: true uses yours once they have said so.",
      );
    }
    throw said(err);
  }
}

interface RawComment {
  id: string;
  threadId: string;
  parentId: string | null;
  author?: { name?: string };
  body: string;
  anchor: unknown;
  state: "open" | "done" | null;
  createdAt: string;
  deleted?: boolean;
}

/** Group the flat list by thread. Exported for its test. */
export function groupThreads(list: RawComment[]): ArtifactThread[] {
  const roots = new Map<string, ArtifactThread>();
  for (const c of list) {
    if (c.parentId === null || c.id === c.threadId) {
      roots.set(c.id, { id: c.id, anchor: c.anchor, author: c.author?.name ?? "Someone", body: c.deleted ? "(removed)" : c.body, state: c.state, replies: [] });
    }
  }
  for (const c of list) {
    if (c.parentId === null || c.id === c.threadId) continue;
    roots.get(c.threadId)?.replies.push({ id: c.id, author: c.author?.name ?? "Someone", body: c.deleted ? "(removed)" : c.body, createdAt: c.createdAt });
  }
  return [...roots.values()];
}

export async function readThreads(id: string, state: "open" | "done" | "all") {
  const { origin } = ready();
  const jwt = await overblastSessionJwt();
  const all: RawComment[] = [];
  let cursor: string | undefined;
  let openCount = 0;
  try {
    for (let page = 0; page < 6; page++) {
      const r = await listComments(origin, jwt, id, state, cursor);
      all.push(...((r.comments ?? []) as RawComment[]));
      openCount = r.openCount ?? openCount;
      if (!r.nextCursor) break;
      cursor = r.nextCursor;
    }
  } catch (err) {
    throw said(err);
  }
  return { threads: groupThreads(all), openCount };
}

export async function replyInThread(req: { id: string; commentId: string; text: string; resolve: boolean }) {
  const { origin } = ready();
  const jwt = await overblastSessionJwt();
  try {
    const { comment } = await addComment(origin, jwt, req.id, { body: req.text, parentId: req.commentId });
    let resolved = false;
    if (req.resolve) {
      await markDone(origin, jwt, req.id, comment.threadId);
      resolved = true;
    }
    return { comment: { id: comment.id, threadId: comment.threadId }, resolved };
  } catch (err) {
    throw said(err);
  }
}

export async function pullIntoWorkspace(req: { id: string; version?: ArtifactPullVersion; into: string }): Promise<ArtifactPullResult> {
  const { origin } = ready();
  const owned = agent.value;
  if (!owned) throw new Error("The agent is not ready yet.");
  const into = req.into.replace(/^\/+|\/+$/g, "").replace(/^workspace\//, "");
  if (!into || into.split("/").some((s) => s === ".." || s === ".")) throw new Error("`into` must be a folder inside the workspace.");
  const jwt = await overblastSessionJwt();
  const want = req.version ?? "live";
  const extra: Omit<ArtifactPullResult, "version" | "files" | "path"> = {};
  try {
    if (want === "live" && config.value?.editing?.enabled) {
      const now = readArtifact((await getArtifact(origin, jwt, req.id)).artifact);
      if (now?.perms?.includes("write")) {
        try {
          extra.settledNow = !(await settleArtifact(origin, jwt, req.id)).deduped;
        } catch (err) {
          if (!(err instanceof OverblastApiError && err.status === 404)) {
            extra.settledNow = false;
            extra.livePending = true;
            extra.problem = `Saving people's latest edits first failed (${said(err).message}); the last saved version was pulled instead.`;
          }
        }
      } else if (now?.livePending) extra.livePending = true;
    }
    const v = await versionManifest(origin, jwt, req.id, typeof want === "number" ? want : "head");
    for (const f of v.files) {
      if (pathRefusal(f.path)) throw new Error(`The artifact holds a file this workspace will not write: ${f.path}.`);
    }
    for (const f of v.files) {
      const bytes = await versionFile(origin, jwt, req.id, v.version.n, f.path);
      const target = `workspace/${into}/${f.path}`;
      await owned.fs.mkdir(target.slice(0, target.lastIndexOf("/")));
      await owned.fs.writeFile(target, bytes);
    }
    await remember(req.id, { lastSeenHead: v.version.n });
    return { version: v.version.n, files: v.files.length, path: into, ...extra };
  } catch (err) {
    throw said(err);
  }
}

// ── The list and the sheet's own acts ───────────────────────────────────────────────────────────

export async function refreshArtifactList(): Promise<void> {
  if (artifactsGate.value !== "ready") {
    rows.value = [];
    return;
  }
  const { origin, cid } = ready();
  const jwt = await overblastSessionJwt();
  const r = await listArtifactsFor(origin, jwt, cid);
  rows.value = (r.artifacts ?? []).map(readArtifact).filter((a): a is MiniArtifact => !!a);
}

export async function makeLink(aid: string, level: "read" | "comment", expires: string): Promise<string> {
  const { origin } = ready();
  paused();
  const jwt = await overblastSessionJwt();
  try {
    return (await createLink(origin, jwt, aid, { level, expires })).link.url ?? "";
  } catch (err) {
    throw said(err);
  }
}

export async function invitePeople(aid: string, emails: string[], perms: "view" | "comment"): Promise<{ invited: number; skipped: string[] }> {
  const { origin } = ready();
  paused();
  const jwt = await overblastSessionJwt();
  try {
    const r = await createGrants(origin, jwt, aid, { emails, perms, notify: true });
    return { invited: (r.grants ?? []).length, skipped: (r.skipped ?? []).map((s) => `${s.email ?? "?"} (${s.code})`) };
  } catch (err) {
    throw said(err);
  }
}

/** The URL the collab page's handoff script reads the code from: the post URL's origin, a fragment. */
export function handoffFragmentUrl(postUrl: string, code: string): string {
  return `${new URL(postUrl).origin}/x/handoff#code=${encodeURIComponent(code)}`;
}

/** Open an artifact in a new tab, signed in as the person. Call from the click itself. */
export async function openArtifactTab(aid: string): Promise<void> {
  const tab = typeof window !== "undefined" ? window.open("", "_blank") : null;
  try {
    if (tab) tab.opener = null;
  } catch {
    /* a cross-origin handle may refuse the write */
  }
  try {
    const { origin, cid } = ready();
    const jwt = await overblastSessionJwt();
    const h = await mintHandoff(origin, jwt, cid, { artifactId: aid });
    const url = handoffFragmentUrl(h.postUrl, h.code);
    if (tab && !tab.closed) tab.location.href = url;
    else if (typeof window !== "undefined") window.open(url, "_blank", "noopener,noreferrer");
  } catch (err) {
    try {
      tab?.close();
    } catch {
      /* already gone */
    }
    throw said(err);
  }
}

// ── Publish as website ─────────────────────────────────────────────
//
// The Mini publishes DIRECTLY: its session JWT is the person's own credential, which the worker's
// sites routes and `/v1/artifacts/:aid/publish` judge as the person (a publisher: the owner, or
// `artifacts.publish`). The entry is offered only where it can succeed (`mayPublishArtifact` from
// `@00/shared`, the Mac's rule: the read answered, `you.canPublish`, and a kind a site serves from the
// read's `publishableKinds`). Refusals are the server's sentences; hosting is bought in the console.

const sitesRead = ref<MiniSitesRead | null>(null);
const sitesFor = ref<string | null>(null);

/** The selected workspace's sites read, or null (websites off, this person may not publish, not read yet). */
export const artifactSitesNow = computed(() => (artifactsGate.value === "ready" && sitesFor.value === activateWorkspaceId.value ? sitesRead.value : null));

/** "Publish as website" belongs on an artifact of this kind, for this person, now. */
export function mayPublishKind(kind: string | null | undefined): boolean {
  return mayPublishArtifact(artifactSitesNow.value, kind);
}

/** Read the workspace's sites. A 404 (websites off) or a 403 (may not publish) reads as no entry. */
export async function refreshArtifactSites(): Promise<void> {
  if (artifactsGate.value !== "ready") {
    sitesRead.value = null;
    sitesFor.value = null;
    return;
  }
  const { origin, cid } = ready();
  try {
    const jwt = await overblastSessionJwt();
    sitesRead.value = readSites(await listSitesFor(origin, jwt, cid));
  } catch {
    sitesRead.value = null;
  }
  sitesFor.value = cid;
}

/** A name being typed: available, or the server's own sentence for why not (thrown, for `nameChecker`). */
export async function checkSiteAddress(name: string): Promise<SiteNameCheck> {
  const { origin } = ready();
  const jwt = await overblastSessionJwt();
  try {
    const r = await siteNameCheck(origin, jwt, name);
    return { name: r.name, host: r.host, available: r.available === true };
  } catch (err) {
    throw said(err);
  }
}

/** The owner claims a free address; the list is read again so the sheet can choose it. */
export async function claimSiteAddress(name: string): Promise<MiniSite> {
  const { origin, cid } = ready();
  const jwt = await overblastSessionJwt();
  try {
    const site = readSite((await createSiteFor(origin, jwt, cid, name)).site);
    if (!site) throw new Error("The address was claimed, but the answer could not be read. Open the sheet again.");
    await refreshArtifactSites();
    return site;
  } catch (err) {
    throw said(err);
  }
}

/** A publish the server refused: its sentence, and what the sheet branches on. */
export class PublishRefusal extends Error {
  constructor(
    message: string,
    readonly code: string | null,
    /** `hosting_required`: whether the caller is the owner (who can set hosting up). */
    readonly owner: boolean,
  ) {
    super(message);
    this.name = "PublishRefusal";
  }
}

/** Publish a version (the head when absent) to a site. `replace` only after the person said yes. */
export async function publishArtifactToSite(aid: string, siteId: string, opts: { versionN?: number; replace?: boolean } = {}): Promise<MiniSite | null> {
  const { origin } = ready();
  const jwt = await overblastSessionJwt();
  try {
    const r = await publishArtifact(origin, jwt, aid, {
      siteId,
      ...(opts.versionN !== undefined ? { versionN: opts.versionN } : {}),
      ...(opts.replace ? { replace: true } : {}),
    });
    await refreshArtifactSites();
    return readSite(r.site);
  } catch (err) {
    if (err instanceof OverblastApiError) throw new PublishRefusal(err.message, err.code, err.body.owner === true);
    throw said(err);
  }
}

/** Where the owner sets hosting up for a site: the console's Sites page on it (never a checkout here). */
export function siteHostingUrl(siteId: string): string {
  const where = consoleOrigin();
  if (!where) return "";
  const qs = new URLSearchParams({ setup: siteId });
  if (activateWorkspaceId.value) qs.set("workspace", activateWorkspaceId.value);
  return `${where}/sites?${qs.toString()}`;
}

/** Test seam. */
export function resetArtifacts(): void {
  config.value = null;
  configFor.value = null;
  rows.value = [];
  sitesRead.value = null;
  sitesFor.value = null;
}
