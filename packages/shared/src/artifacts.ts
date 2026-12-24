/**
 * COLLABORATIVE ARTIFACTS — the shapes the engine hands the Mac's UI.
 *
 */

export type ArtifactPerm = "read" | "comment" | "write" | "share";

export type ArtifactKind = "file" | "site" | "document" | "canvas" | "sheet" | "deck" | "diagram";

/** A link's level as it may READ. What a client may OFFER is the config's `linkLevels`. */
export type ArtifactLinkLevel = "none" | "read" | "comment" | "write";

/** One artifact as the pane lists it (the worker's `ArtifactWire`, minus what a list never shows). */
export interface ArtifactSummary {
  id: string;
  computerId: string;
  kind: ArtifactKind;
  title: string;
  /** The clean collab-page URL (`${collabOrigin}/a/${slug}`); carries no token. */
  url: string;
  visibility?: "workspace" | "private";
  headVersion: number;
  openComments: number;
  createdByName?: string;
  createdAt: string;
  updatedAt: string;
  lastActivityAt: string | null;
  /** The CALLER's perms on the REST list; absent on a stream document. */
  perms?: ArtifactPerm[];
  /** Engine-local: the workspace path this machine shared it from, when it did. */
  sharedFrom?: string;
  /** P2: people have edits that are not a version yet. Absent while editing is off. */
  livePending?: boolean;
  /** P2: principals with an edit-mode socket now. Absent while editing is off. */
  editors?: number;
  /** P2: "Freeze editing" is on — nobody writes through a link. Absent while editing is off. */
  editingFrozen?: boolean;
}

/** What the Mac's feature switch reads: the worker's config, reduced, or `{ enabled: false }`. */
export interface ArtifactsFeature {
  enabled: boolean;
  /** Why it is off: the worker has it off (`feature_off`), or this link lacks the scopes (`scope_missing`),
   *  or this agent is not the one that may use it (`not_eligible`: an unlinked agent), or no workspace. */
  reason?: "feature_off" | "scope_missing" | "not_eligible" | "not_connected";
  paused?: boolean;
  computerId?: string;
  collabOrigin?: string;
  /** What a client may OFFER. `write` is listed only while P2 editing is on. */
  linkLevels?: string[];
  /** What a link's level may READ as, for display. */
  displayLevels?: string[];
  noSignInLinks?: boolean;
  /**
   * The server's warnings before a no-sign-in link, shown as they are (never a copy of our own):
   * `noSignIn` for any level, `noSignInWrite` for a link that lets people edit.
   */
  linkLevelWarnings?: { noSignIn?: string; noSignInWrite?: string };
  linkExpiryOptions?: { id: string; days: number | null; default?: boolean }[];
  /** The invitation presets, in the server's order (`view`, `comment`, and `edit` while editing is on). */
  grantPresets?: { id: string; perms: ArtifactPerm[] }[];
  /** P2: kinds this workspace may create. */
  creatableKinds?: ArtifactKind[];
  /** P2: present and `enabled` only while the worker has live editing on. */
  editing?: { enabled: boolean; editableKinds?: ArtifactKind[] };
  you?: { canCreate: boolean; canShareExternally: boolean; canManage: boolean };
  plan?: { externalSharing: boolean };
}

export interface ArtifactLinkSummary {
  id: string;
  level: ArtifactLinkLevel;
  expiresAt: string | null;
  uses: number;
  maxUses: number | null;
  createdAt: string;
  revokedAt: string | null;
  /**
   * false = the link grants its level WITHOUT sign-in. Made on the
   * collab page behind its warning; this Mac shows it and can require sign-in, lower or revoke it.
   * Absent from an older worker = true.
   */
  requireSignIn?: boolean;
  /** Only right after a create or rotate: the link is shown once. */
  url?: string;
}

export interface ArtifactGrantSummary {
  id: string;
  /** An email, or a member's name. */
  who: string;
  kind: "member" | "email";
  perms: ArtifactPerm[];
  viaLinkId: string | null;
  acceptedAt: string | null;
  revokedAt: string | null;
}

/** The share sheet's one read about a workspace path. */
export interface ArtifactPathState {
  /** Artifacts this agent shared from the path, newest first (engine-local memory). */
  shared: { id: string; url?: string; title?: string; lastSeenHead: number; uploadedAt?: number }[];
  /** The path's newest modification (ms), so the sheet can offer "Update shared copy" when it moved. */
  modifiedAt: number;
  kind: "file" | "folder";
  canvas?: boolean;
}

/**
 * What a new version did to a room people may be editing. `merged` is set when the upload was
 * merged into live edits made since `base`; `kept` names paths whose deletion was not applied because
 * people changed them. `unchanged` means the upload equalled the head: no version was cut.
 */
export interface ArtifactMergeReport {
  base: number;
  over: number[];
  kept: string[];
}

/** "Update shared copy" (the Mac's sheet, the CLI, `artifact_update`). */
export interface ArtifactUpdateAnswer {
  artifactId: string;
  version: number;
  url: string;
  /** The artifact's title and kind as the platform holds them after this version — a client prints
   *  what it updated without a second read (the share answer carries the same two). */
  title: string;
  kind: ArtifactKind;
  /** The upload equalled the current version: nothing new was published. */
  unchanged?: boolean;
  /** Merged with live edits made since the version this Mac last saw. */
  merged?: ArtifactMergeReport;
  /** One sentence for a person or an agent: what happened. */
  said?: string;
}

// ── Sites: publishing an artifact as a website ───────────────────────────────
//
// The engine's relay of the worker's `SiteWire` and friends to web-vue and the `00` CLI. Every price,
// product, interval, name rule and refusal sentence stays on the server: these shapes carry what a
// client RENDERS (addresses, states, records, the server's own sentences), and `hostingUrl` is where
// the owner sets up hosting — the console, never a checkout started here.

export type SiteStatus = "pending" | "live" | "paused" | "archived";

/** One host as a client renders it: added, being checked, serving, or out of time. */
export type SiteHostState = "pending" | "verifying" | "active" | "failed";

export interface SiteHostSummary {
  host: string;
  /** `subdomain` is the free address; `brought` a domain the workspace connected. */
  kind: "subdomain" | "brought" | "bought";
  state: SiteHostState;
  primary: boolean;
  url: string;
  /** A brought domain until verified: the records to add, exactly as the worker computed them. */
  records?: { type: string; name: string; value: string }[];
  /** The server's apex guidance sentence, for a two-label domain. */
  apexGuidance?: string;
  verifyUntil?: string | null;
  lastCheckedAt?: string | null;
}

export interface SiteSummary {
  siteId: string;
  /** The free name (`<name>.<domain>`), null once a hold was released. */
  name: string | null;
  /** The primary host's URL. */
  url: string | null;
  status: SiteStatus;
  liveVersion: number | null;
  previousVersion: number | null;
  /** The artifact this site serves now (one at a time). */
  sourceArtifactId: string | null;
  hosts: SiteHostSummary[];
  hosting: { status: string; currentPeriodEnd: string | null; cancelAtPeriodEnd: boolean } | null;
  publishedAt: string | null;
  graceEndsAt: string | null;
  pausedAt: string | null;
  archivedAt: string | null;
  transfer: { month: string; usedBytes: number; allowanceBytes: number | null } | null;
  createdAt: string;
  /** Engine-built: the console's Sites page for this site, where the owner sets up hosting. */
  hostingUrl: string;
}

export interface SiteVersionSummary {
  n: number;
  artifactId: string;
  artifactVersion: number;
  files: number;
  bytes: number;
  live: boolean;
  createdAt: string;
}

/** `GET /api/agents/:id/artifacts/sites` — off (the worker has sites off, or this key cannot see them) or the list. */
export interface SitesAnswer {
  enabled: boolean;
  /** Why it is off: `feature_off` (404), `scope_missing`, `perm_missing` (this person may not publish), `not_connected`. */
  reason?: "feature_off" | "scope_missing" | "perm_missing" | "not_connected";
  /** The server's own sentence for `perm_missing` / `scope_missing`, shown as it is. */
  said?: string;
  sites?: SiteSummary[];
  you?: { canPublish: boolean; isOwner: boolean };
  /** The free-address domain, from the server. */
  domain?: string | null;
  /** The console's Sites page (where hosting and domains are managed). */
  consoleUrl?: string;
  /**
   * The artifact kinds a site serves, from the server.
   * Absent from a worker older than 2026-09-24; `publishableKinds()` then answers the contract's list.
   */
  publishableKinds?: string[];
}

export const PUBLISHABLE_KINDS_FALLBACK: readonly string[] = ["file", "site"];

/** The kinds a site serves: the sites read's own list, the contract's only when the read sends none. */
export function publishableKinds(read: { publishableKinds?: unknown } | null | undefined): string[] {
  const k = read?.publishableKinds;
  return Array.isArray(k) ? k.filter((x): x is string => typeof x === "string") : [...PUBLISHABLE_KINDS_FALLBACK];
}

/**
 * "Publish as website" is offered only where it can succeed: the sites
 * read answered (websites on, `enabled` not false), this person may publish (`you.canPublish`), and the
 * artifact is of a kind a site serves. The Mac's pane and share sheet and the 00 Mini all ask this.
 */
export function mayPublishArtifact(
  read: SitesAnswer | { enabled?: boolean; you?: { canPublish?: boolean } | null; publishableKinds?: unknown } | null | undefined,
  kind: string | null | undefined,
): boolean {
  if (!read || read.enabled === false || read.you?.canPublish !== true || !kind) return false;
  return publishableKinds(read).includes(kind);
}

/** A live availability check of a free name: the server's verdict and, when not available, its sentence. */
export interface SiteNameCheck {
  name: string;
  host?: string;
  available: boolean;
  code?: string;
  error?: string;
}

/**
 * How a site is named to a person: its primary address without the scheme, else its name, else its id.
 * One rule for the Mac's publish sheet and the 00 Mini's (both read `url`, `name`, `siteId`, the
 * engine's summary and the worker's wire alike).
 */
export function siteAddress(s: { url?: string | null; name?: string | null; siteId: string }): string {
  if (s.url) return s.url.replace(/^https?:\/\//, "").replace(/\/+$/, "");
  return s.name ?? s.siteId;
}

/**
 * A debounced availability check for a name being typed. Each keystroke restarts the wait; only the
 * answer to the LATEST name is delivered (a slow answer to an older one is dropped). An empty name
 * delivers `null` at once, so the sheet clears. A failed check delivers `{ available: false, error }`.
 */
export function nameChecker(
  check: (name: string) => Promise<SiteNameCheck>,
  deliver: (r: SiteNameCheck | null) => void,
  delayMs = 350,
): { input(name: string): void; cancel(): void } {
  // The ambient timers, read at call time (a test's fake timers apply): this package has no DOM or node lib.
  const clock = globalThis as unknown as { setTimeout(fn: () => void, ms: number): unknown; clearTimeout(t: unknown): void };
  let timer: unknown;
  let seq = 0;
  const cancel = () => {
    if (timer) clock.clearTimeout(timer);
    timer = undefined;
    seq++;
  };
  return {
    input(raw: string) {
      cancel();
      const name = raw.trim().toLowerCase();
      if (!name) return deliver(null);
      const mine = seq;
      timer = clock.setTimeout(() => {
        check(name).then(
          (r) => {
            if (mine === seq) deliver(r);
          },
          (e: Error) => {
            if (mine === seq) deliver({ name, available: false, error: e.message });
          },
        );
      }, delayMs);
    },
    cancel,
  };
}
