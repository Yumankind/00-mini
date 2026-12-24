/**
 * COLLABORATIVE ARTIFACTS — the worker's `/v1/artifacts…` addresses, and nothing that decides anything
 *. `lib/comms-api.ts`'s shape: thin calls through `lib/overblast-api.ts`'s
 * `call`, so there is one reader of the worker's `{error, code}` refusal body.
 *
 */
import { OverblastApiError, call } from "./overblast-api.js";

const enc = encodeURIComponent;

export interface MiniArtifact {
  id: string;
  computerId: string;
  kind: "file" | "site" | "document" | "canvas";
  title: string;
  url: string;
  entry: string;
  headVersion: number;
  openComments: number;
  lastActivityAt: string | null;
  updatedAt: string;
  perms?: string[];
  /** P2: people have edits that are not a version yet. */
  livePending?: boolean;
}

export interface MiniArtifactsConfig {
  enabled: boolean;
  paused: boolean;
  collabOrigin: string;
  linkLevels: string[];
  linkExpiryOptions: { id: string; days: number | null; default?: boolean }[];
  /** The invitation presets, in the server's order (`edit` joins them while editing is on). */
  grantPresets?: { id: string; perms: string[] }[];
  creatableKinds?: string[];
  editing?: { enabled: boolean; editableKinds?: string[] };
  you?: { canCreate: boolean; canShareExternally: boolean; canManage: boolean };
  plan?: { externalSharing: boolean };
}

/** Read a row defensively: a row without an id, a workspace or a URL is not one this app can show. */
export function readArtifact(raw: unknown): MiniArtifact | null {
  if (!raw || typeof raw !== "object") return null;
  const r = raw as Record<string, unknown>;
  if (typeof r.id !== "string" || typeof r.computerId !== "string" || typeof r.url !== "string") return null;
  return {
    id: r.id,
    computerId: r.computerId,
    kind: r.kind === "site" || r.kind === "document" || r.kind === "canvas" ? r.kind : "file",
    title: typeof r.title === "string" ? r.title : "",
    url: r.url,
    entry: typeof r.entry === "string" ? r.entry : "",
    headVersion: Number(r.headVersion ?? 0) || 0,
    openComments: Number(r.openComments ?? 0) || 0,
    lastActivityAt: typeof r.lastActivityAt === "string" ? r.lastActivityAt : null,
    updatedAt: typeof r.updatedAt === "string" ? r.updatedAt : "",
    ...(Array.isArray(r.perms) ? { perms: r.perms.filter((p): p is string => typeof p === "string") } : {}),
    ...(r.livePending === true ? { livePending: true } : {}),
  };
}

export const artifactsConfig = (origin: string, jwt: string, cid: string) =>
  call(origin, `/v1/artifacts/computers/${enc(cid)}/config`, { bearer: jwt }) as Promise<MiniArtifactsConfig>;

export const listArtifactsFor = (origin: string, jwt: string, cid: string) =>
  call(origin, `/v1/artifacts/computers/${enc(cid)}?limit=100`, { bearer: jwt }) as Promise<{ artifacts?: unknown[]; nextCursor?: string | null }>;

export const createArtifact = (
  origin: string,
  jwt: string,
  cid: string,
  body: { title: string; kind: "file" | "site" | "document" | "canvas"; entry?: string; files?: { path: string; base64: string }[]; from?: { markdown: string } },
) => call(origin, `/v1/artifacts/computers/${enc(cid)}`, { method: "POST", bearer: jwt, body }) as Promise<{ artifact: unknown; version: { n: number } | null }>;

export const getArtifact = (origin: string, jwt: string, aid: string) =>
  call(origin, `/v1/artifacts/${enc(aid)}`, { bearer: jwt }) as Promise<{ artifact: unknown }>;

export const missingBlobs = (origin: string, jwt: string, aid: string, files: { path: string; sha256: string; size: number }[]) =>
  call(origin, `/v1/artifacts/${enc(aid)}/uploads`, { method: "POST", bearer: jwt, body: { files } }) as Promise<{ missing?: string[] }>;

export const putBlob = (origin: string, jwt: string, aid: string, sha256: string, bytes: Uint8Array) =>
  call(origin, `/v1/artifacts/${enc(aid)}/blobs/${enc(sha256)}`, { method: "PUT", bearer: jwt, bytes });

export const commitVersion = (
  origin: string,
  jwt: string,
  aid: string,
  body: { files: { path: string; sha256: string; size: number }[]; entry?: string; label?: string; baseVersion?: number },
) =>
  call(origin, `/v1/artifacts/${enc(aid)}/versions`, { method: "POST", bearer: jwt, body }) as Promise<{
    version: { n: number };
    artifact: unknown;
    merged?: { base: number; over: number[]; kept: string[] } | null;
    /** The upload equalled the head: nothing was cut. */
    unchanged?: boolean;
  }>;

export const settleArtifact = (origin: string, jwt: string, aid: string) =>
  call(origin, `/v1/artifacts/${enc(aid)}/settle`, { method: "POST", bearer: jwt, body: {} }) as Promise<{ version: { n: number } | null; deduped: boolean }>;

export const versionManifest = (origin: string, jwt: string, aid: string, n: number | "head") =>
  call(origin, `/v1/artifacts/${enc(aid)}/versions/${n === "head" ? "head" : enc(String(n))}`, { bearer: jwt }) as Promise<{
    version: { n: number };
    entry: string;
    files: { path: string; size: number }[];
  }>;

/** One file's bytes — raw, so not through `call`'s JSON reader. */
export async function versionFile(origin: string, jwt: string, aid: string, n: number, path: string): Promise<Uint8Array> {
  const res = await fetch(`${origin}/v1/artifacts/${enc(aid)}/versions/${enc(String(n))}/files/${path.split("/").map(enc).join("/")}`, {
    headers: { authorization: `Bearer ${jwt}` },
  });
  if (!res.ok) {
    const body = (await res.json().catch(() => ({}))) as { error?: unknown; code?: unknown };
    throw new OverblastApiError(typeof body.error === "string" ? body.error : `the worker answered ${res.status}`, res.status, typeof body.code === "string" ? body.code : null);
  }
  return new Uint8Array(await res.arrayBuffer());
}

export const listComments = (origin: string, jwt: string, aid: string, state: string, cursor?: string) =>
  call(origin, `/v1/artifacts/${enc(aid)}/comments?state=${enc(state)}&limit=50${cursor ? `&cursor=${enc(cursor)}` : ""}`, { bearer: jwt }) as Promise<{
    comments?: unknown[];
    openCount?: number;
    nextCursor?: string | null;
  }>;

export const addComment = (origin: string, jwt: string, aid: string, body: { body: string; parentId: string }) =>
  call(origin, `/v1/artifacts/${enc(aid)}/comments`, { method: "POST", bearer: jwt, body }) as Promise<{ comment: { id: string; threadId: string } }>;

export const markDone = (origin: string, jwt: string, aid: string, id: string) =>
  call(origin, `/v1/artifacts/${enc(aid)}/comments/${enc(id)}/done`, { method: "POST", bearer: jwt });

export const createLink = (origin: string, jwt: string, aid: string, body: { level: "read" | "comment"; expires: string }) =>
  call(origin, `/v1/artifacts/${enc(aid)}/links`, { method: "POST", bearer: jwt, body }) as Promise<{ link: { id: string; url?: string } }>;

export const listLinks = (origin: string, jwt: string, aid: string) =>
  call(origin, `/v1/artifacts/${enc(aid)}/links`, { bearer: jwt }) as Promise<{ links?: { id: string; level: string; revokedAt: string | null; expiresAt: string | null }[] }>;

export const rotateLink = (origin: string, jwt: string, aid: string, lid: string) =>
  call(origin, `/v1/artifacts/${enc(aid)}/links/${enc(lid)}/rotate`, { method: "POST", bearer: jwt }) as Promise<{ link: { id: string; url?: string } }>;

export const revokeLink = (origin: string, jwt: string, aid: string, lid: string) =>
  call(origin, `/v1/artifacts/${enc(aid)}/links/${enc(lid)}`, { method: "DELETE", bearer: jwt });

export const createGrants = (origin: string, jwt: string, aid: string, body: { emails: string[]; perms: "view" | "comment"; note?: string; notify: boolean }) =>
  call(origin, `/v1/artifacts/${enc(aid)}/grants`, { method: "POST", bearer: jwt, body }) as Promise<{
    grants?: { subject?: { kind: string; email?: string; name?: string } }[];
    skipped?: { email?: string; code: string }[];
  }>;

export const mintHandoff = (origin: string, jwt: string, cid: string, body: { artifactId: string; thread?: string }) =>
  call(origin, `/v1/artifacts/computers/${enc(cid)}/handoff`, { method: "POST", bearer: jwt, body }) as Promise<{ code: string; postUrl: string }>;

// ── Publish as website ────────────────────────────────────
//
// The session JWT is a person's credential with no key ceiling, so the worker judges it as it judges
// the person: the sites list and publishing need a PUBLISHER (the owner, or `artifacts.publish`),
// claiming an address the owner. A 404 is websites off; a 403 is this person may not publish.

/** A site as the Mini's publish sheet reads it: the worker's wire, only what the sheet shows. */
export interface MiniSite {
  siteId: string;
  name: string | null;
  url: string | null;
  status: string;
  liveVersion: number | null;
  /** The artifact the site serves now (a site serves one at a time). */
  sourceArtifactId: string | null;
}

/** The sites read (`GET /v1/sites/computers/:cid/sites`), read defensively. */
export interface MiniSitesRead {
  sites: MiniSite[];
  you: { canPublish: boolean; isOwner: boolean };
  domain: string | null;
  /** The kinds a site serves; absent from a worker older than 2026-09-24. */
  publishableKinds?: string[];
}

export function readSite(raw: unknown): MiniSite | null {
  if (!raw || typeof raw !== "object") return null;
  const r = raw as Record<string, unknown>;
  if (typeof r.siteId !== "string") return null;
  const src = r.source && typeof r.source === "object" ? (r.source as Record<string, unknown>) : null;
  return {
    siteId: r.siteId,
    name: typeof r.name === "string" ? r.name : null,
    url: typeof r.url === "string" ? r.url : null,
    status: typeof r.status === "string" ? r.status : "",
    liveVersion: typeof r.liveVersion === "number" ? r.liveVersion : null,
    sourceArtifactId: src && typeof src.artifactId === "string" ? src.artifactId : null,
  };
}

export function readSites(raw: unknown): MiniSitesRead {
  const r = (raw && typeof raw === "object" ? raw : {}) as Record<string, unknown>;
  const you = (r.you && typeof r.you === "object" ? r.you : {}) as Record<string, unknown>;
  return {
    sites: (Array.isArray(r.sites) ? r.sites : []).map(readSite).filter((s): s is MiniSite => !!s),
    you: { canPublish: you.canPublish === true, isOwner: you.isOwner === true },
    domain: typeof r.domain === "string" ? r.domain : null,
    ...(Array.isArray(r.publishableKinds) ? { publishableKinds: r.publishableKinds.filter((k): k is string => typeof k === "string") } : {}),
  };
}

export const listSitesFor = (origin: string, jwt: string, cid: string) =>
  call(origin, `/v1/sites/computers/${enc(cid)}/sites`, { bearer: jwt }) as Promise<unknown>;

/** Is `<name>.<domain>` free? A taken or invalid name is a refusal carrying the server's sentence. */
export const siteNameCheck = (origin: string, jwt: string, name: string) =>
  call(origin, `/v1/sites/names/${enc(name)}`, { bearer: jwt }) as Promise<{ name: string; host: string; available: boolean }>;

/** The owner claims a free address; the site waits for hosting (set up in the console) before it serves. */
export const createSiteFor = (origin: string, jwt: string, cid: string, name: string) =>
  call(origin, `/v1/sites/computers/${enc(cid)}/sites`, { method: "POST", bearer: jwt, body: { name } }) as Promise<{ site: unknown }>;

/** A copy of one version goes live on the site; `replace` only after the person said yes. */
export const publishArtifact = (origin: string, jwt: string, aid: string, body: { siteId: string; versionN?: number; replace?: boolean }) =>
  call(origin, `/v1/artifacts/${enc(aid)}/publish`, { method: "POST", bearer: jwt, body }) as Promise<{ site: unknown }>;
