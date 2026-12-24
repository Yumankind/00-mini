import type { Capabilities } from "./agent.js";
import type { PromptImage } from "./session.js";

// ---------------------------------------------------------------------------
// Parked prompts — a turn that died on a provider usage limit, held until the window resets and
// then re-run on its own. The operator's message is kept, not lost, and the wait is visible.
// ---------------------------------------------------------------------------

/**
 * A CREDENTIAL failure found among the failures that led to a parking — the same classification the
 * `error` event carries (apps/00d/src/provider-credentials.ts), stored on the record so the parked card
 * can offer the login/key door instead of a three-week wait.
 *
 * It exists because a parked turn is not always what its headline says. A turn can die with the primary
 * engine refusing to run at all (no login) and only the FALLBACK hitting a usage limit — and the reset
 * stamp the fallback carried is then the only thing that got reported, so the operator reads "wait until
 * September" for a problem one click of "log in" would fix.
 */
export interface ParkedCredentialFailure {
  code: "no_provider_credentials" | "provider_credential_rejected" | "insufficient_credits";
  /**
   * The pi provider that failed. OPTIONAL since `insufficient_credits` joined the union: an empty
   * balance is classified from the platform's own marker in the error body, which is conclusive
   * without naming anybody, and a card that must invent a provider to render is a card that will.
   */
  provider?: string;
  keyName?: string;
  credentialKind?: "api_key" | "oauth";
  /** `insufficient_credits` only: whose balance ran out — the top-up's input, never a wait. */
  computerId?: string;
  /** The engine's operator-facing sentence — shown verbatim, never re-worded by a client. */
  message: string;
}

export interface ParkedPrompt {
  id: string;
  agentId: string;
  /** The session the turn belonged to, so the retry lands in the same conversation (CLI engines). */
  sessionId?: string;
  text: string;
  images?: PromptImage[];
  /** ISO time the vendor said the limit resets. Always vendor-provided — never our own estimate. */
  resetAt: string;
  /** The engine that hit the limit ("claude-cli", "pi", …) — for the operator's benefit, not routing. */
  engine: string;
  createdAt: string;
  /** Retries already spent. 0 until the first timer fires. */
  attempts: number;
  /** A `gave-up` record stays on disk on purpose: it IS the visible failure state. */
  status: "waiting" | "gave-up";
  lastError?: string;
  gaveUpAt?: string;
  /** A credential failure among the causes — see ParkedCredentialFailure. Absent is the common case. */
  credentialFailure?: ParkedCredentialFailure;
  /**
   * The OTHER engine that failed in the same turn for a reason that was NOT a usage limit.
   *
   * Present only when the two disagree: the record's own `engine` is always the one that actually hit
   * the limit (that is where the reset stamp came from), so this is the half of the story the reset time
   * cannot explain. Waiting will not fix it, and a card that shows only the countdown is telling the
   * operator to sit out a limit that was never their whole problem.
   */
  otherEngineFailure?: { engine: string; message: string };
}

// ---------------------------------------------------------------------------
// Secret requests — the agent asking the operator to add API key(s) to the vault (values entered
// securely in the UI, never in the chat).
// ---------------------------------------------------------------------------

export interface SecretRequestKey {
  /** Exact env var name, e.g. "GIPHY_API_KEY". */
  name: string;
  /** What it's for / where to get it (freeform, shown to the operator). */
  purpose?: string;
  /**
   * A value for this name is ALREADY resolvable for the asking agent — its own per-agent secret, or
   * the machine vault it falls back to. Answering therefore REPLACES what the agent uses today, so
   * the card asks for confirmation and the answer route demands `replace: true`.
   *
   * A boolean and nothing more: never the value, never its length, never where it came from beyond
   * "there is one" — a rotation prompt has no business describing the key it is rotating.
   */
  exists?: boolean;
}

export interface SecretRequest {
  id: string;
  agentId: string;
  keys: SecretRequestKey[];
  createdAt: string;
}

// ---------------------------------------------------------------------------
// Env grants — per-tool env scoping. A child process (bash / skill script / custom tool) receives
// only the vault keys the operator granted to its scope; everything else fails closed in the child.
// Scopes: "shell" (plain bash + scheduled scripts), "skill:<slug>", "tool:<name>".
// ---------------------------------------------------------------------------

export interface EnvGrant {
  scope: string;
  vars: string[];
  approvedAt: string;
  /** How the var list was proposed: curated skill metadata, code analysis, or the operator directly. */
  source: "metadata" | "analysis" | "operator";
  /** ISO expiry; absent = permanent. A grant past its expiry is treated as if it doesn't exist (keys
   *  stop reaching the tool) and is pruned on the next read. Chosen by the operator when approving. */
  expiresAt?: string;
}

/** Operator-selectable grant lifetimes. The engine turns a key into an `expiresAt` at approval time so
 *  there's one clock (no client skew). `forever` = no expiry. Kept in shared so web + notch agree. */
export const ENV_GRANT_TTLS = [
  { key: "1h", label: "1 hour", ms: 60 * 60 * 1000 },
  { key: "24h", label: "24 hours", ms: 24 * 60 * 60 * 1000 },
  { key: "1w", label: "1 week", ms: 7 * 24 * 60 * 60 * 1000 },
  { key: "1mo", label: "30 days", ms: 30 * 24 * 60 * 60 * 1000 },
  { key: "forever", label: "forever", ms: null },
] as const;
export type EnvGrantTtl = (typeof ENV_GRANT_TTLS)[number]["key"];

/** ISO expiry for a TTL key given the current time (ms), or undefined for `forever`/unknown keys. */
export function envGrantExpiry(ttl: string | undefined, nowMs: number): string | undefined {
  const entry = ENV_GRANT_TTLS.find((t) => t.key === ttl);
  return entry && entry.ms != null ? new Date(nowMs + entry.ms).toISOString() : undefined;
}

/**
 * The agent asking the operator to WIDEN its own capabilities (set_capabilities).
 *
 * Capabilities are the boundary the whole tool surface hangs off — `shell` in particular is what makes
 * arbitrary commands and agent-authored custom tools reachable. The agent may still narrow itself
 * whenever it likes; anything it wants turned ON becomes one of these and waits for the operator.
 */
export interface CapabilityRequest {
  id: string;
  agentId: string;
  /** Capability keys to turn ON — only ones currently off, so an approval always changes something. */
  enable: (keyof Capabilities)[];
  /** Why, in the agent's own words. Shown on the approval card, often as the only context. */
  reason?: string;
  createdAt: string;
}

/** Capabilities the agent must ASK to enable, in the order the approval card lists them. Everything
 *  here reaches outside the workspace, so it's the operator's call, not the agent's. */
export const CAPABILITY_RISK: Record<string, string> = {
  shell: "run any command on this machine — and load its own custom tools",
  // These two were ONE line that promised a machine and delivered a tab. Said apart, because the
  // difference is the whole point: a browser page is sandboxed and disposable; a desktop is every
  // window on the machine — the terminal, the file manager, whatever is already signed in.
  computer: "drive its browser (click, type, read pages)",
  desktop: "drive its whole screen — every window, not just the browser",
  pointer: "drive the companion cursor on YOUR Mac, in front of you — move, click, scroll and type (esc stops it)",
  coding: "run a coding CLI over your project folders",
  internet: "reach the internet",
  comms: "send messages out (still quarantined for approval)",
  schedule: "run itself on a schedule, unattended",
  media: "generate media with your provider keys",
  search: "search the web with your provider keys",
  files: "read and write files in its workspace",
};

/** The agent asking the operator to expose vault key(s) to one of its tools (request_env_access). */
export interface EnvGrantRequest {
  id: string;
  agentId: string;
  scope: string;
  vars: string[];
  reason?: string;
  createdAt: string;
  /** Of `vars`, the ones NOT yet in the vault — approving grants access, but the key still has no value
   *  until it's added (request_secret). Surfaced on the approval cards so the operator adds it first. */
  missing?: string[];
}

// ---------------------------------------------------------------------------
// Path grants — operator-approved access to a path OUTSIDE the agent's workspace. The file tools
// refuse everything outside the workspace by default; a grant widens that for one agent, one path,
// one mode, one lifetime. A hard denylist (engine data root, other agents, ~/.ssh, .env files) is
// enforced in the engine and no grant can override it.
// ---------------------------------------------------------------------------

export type PathGrantMode = "read" | "readwrite";
export type PathGrantScope = "session" | "24h" | "forever";

export interface PathGrant {
  /** Absolute and symlink-resolved at approval time — the location, not the name that reached it. */
  path: string;
  mode: PathGrantMode;
  scope: PathGrantScope;
  /** Set iff scope === "session": the grant applies to THAT session and no other. */
  sessionId?: string;
  approvedAt: string;
  /** Set iff scope === "24h". Absent for session (bounded by the session) and forever. */
  expiresAt?: string;
}

/** The agent asking the operator for a path outside its workspace (request_file_access). */
export interface PathGrantRequest {
  id: string;
  agentId: string;
  /** Resolved absolute path — what the operator is actually being asked about. */
  path: string;
  mode: PathGrantMode;
  /** Why, in the agent's words. Often the only context the operator has. */
  reason?: string;
  /** The session that asked, so "this session" has something to bind to. */
  sessionId?: string;
  createdAt: string;
}

/** Operator-selectable lifetimes, in the order the approval card offers them. Three tiers, not the
 *  five ENV_GRANT_TTLS uses: "how long may it read this folder?" is asked in the middle of something
 *  else, and a longer menu gets answered by picking the widest option. Kept in shared so the web app
 *  and the notch offer the same three. */
export const PATH_GRANT_SCOPES = [
  { key: "session", label: "this session" },
  { key: "24h", label: "24 hours" },
  { key: "forever", label: "forever" },
] as const;

/** What each mode actually hands over, for the approval card's one-liner. */
export const PATH_GRANT_MODE_RISK: Record<PathGrantMode, string> = {
  read: "read the files in this folder",
  readwrite: "read AND change the files in this folder",
};

/** The responsible ADMIN of a (headless) engine — the paired device whose hub receives admin prompts
 *  (pairing SAS, env/secret requests) in real time. Notification routing only: holding it grants NO
 *  extra data access, and the record never carries env vars or other sensitive values. */
export interface EngineOwner {
  /** Paired-device fingerprint of the admin's device. */
  fingerprint: string;
  /** That device's display name when it became owner. */
  name?: string;
  since: string;
  /** How ownership was (last) assigned: initial = first SSH pairing; claim = a co-owner device took
   *  it over; command = the server admin reassigned it from the box (00d owner …); file = someone
   *  edited owner.json by hand. Clients show a security warning for everything except "initial". */
  method: "initial" | "claim" | "command" | "file";
}

// ---------------------------------------------------------------------------
// File cards — the agent surfacing workspace files/folders in the chat, so the operator can preview
// them, click one to use it as context for the next message, or open it in Finder.
// ---------------------------------------------------------------------------

export interface FileEntry {
  /** Workspace-relative path. */
  path: string;
  name: string;
  kind: "file" | "folder";
  /** Lowercased extension without the dot (files only). */
  ext?: string;
  /** True for common image types — the UI shows a thumbnail. */
  isImage?: boolean;
  size?: number;
  /** Immediate children (folders only, when shown). */
  children?: FileEntry[];
}

export interface FilesShowPayload {
  agentId: string;
  /** Optional one-line caption shown above the files. */
  note?: string;
  items: FileEntry[];
}

/** One structured question in the agent's ```00-ask block (rendered as an interactive form in the
 *  agent's message); the operator's answers come back as a matching ```00-answers block. */
export interface AskQuestion {
  id: string;
  prompt: string;
  /** single = one option · multi = any number · text = free text (no options). */
  kind: "single" | "multi" | "text";
  options?: string[];
}
