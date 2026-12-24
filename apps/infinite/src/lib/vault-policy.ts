/**
 * `vault.json` sits at the AGENT ROOT and `@00/shared`'s `classify()` calls it `record` — the class
 * that travels in a full move. That classification is right for the Mac, where a burst bundle goes
 * from one of the owner's machines to another over a channel the owner controls; it is wrong as a
 * DEFAULT for a file a person downloads to a shared laptop, mails to themselves, or hands to someone
 * at a Mac. So the class is left alone (`@00/shared` is the engine's contract and is not this app's
 * to redefine) and the EXPORT decides instead: every export path in this app passes an `include`
 * predicate that drops `vault.json` unless the person ticked *carry my secrets*.
 *
 */

import { t } from "../i18n/i18n.js";

/**
 * The vault's file name at the agent root — `VAULT_PATH` in @00/agent-runtime, spelled here so the
 * export predicates stay a pure string comparison with no package import. `test/vault-travel.test.ts`
 * pins the two together, because a rename in the package that this file did not follow would silently
 * put the vault back into every bundle.
 */
export const VAULT_FILE = "vault.json";

export type VaultKind = "password" | "passkey";

export interface VaultState {
  /** A vault has been created on this origin. */
  exists: boolean;
  unlocked: boolean;
  kind: VaultKind | null;
  /** Epoch ms of the last thing the person did; the idle clock runs from here. */
  lastActivity: number;
}

export const IDLE_LOCK_MS = 30 * 60 * 1000;

export function emptyVaultState(): VaultState {
  return { exists: false, unlocked: false, kind: null, lastActivity: 0 };
}

export function shouldLock(state: VaultState, now: number, idleMs = IDLE_LOCK_MS): boolean {
  if (!state.unlocked) return false;
  return now - state.lastActivity >= idleMs;
}

export function idleRemainingMs(state: VaultState, now: number, idleMs = IDLE_LOCK_MS): number {
  if (!state.unlocked) return 0;
  return Math.max(0, state.lastActivity + idleMs - now);
}

/** The line the shell surfaces so the idle lock is never a surprise. */
export function idleLine(state: VaultState, now: number, idleMs = IDLE_LOCK_MS): string | null {
  if (!state.unlocked) return null;
  const left = idleRemainingMs(state, now, idleMs);
  if (left === 0) return "Locked — idle.";
  const minutes = Math.ceil(left / 60000);
  if (minutes > 5) return null; // nobody needs a countdown for half an hour
  return `Locks in ${minutes} minute${minutes === 1 ? "" : "s"} unless you do something.`;
}

export function unlockPrompt(kind: VaultKind | null): string {
  if (kind === "passkey") return "Unlock with your passkey";
  return "Unlock with your password";
}

export function kindLabel(kind: VaultKind | null): string {
  if (kind === "passkey") return "Passkey (this device only)";
  if (kind === "password") return "Password";
  return "No vault yet";
}

export function travelNote(kind: VaultKind | null): string {
  if (kind === "passkey") {
    return "Your vault is held by this device's passkey, so it cannot travel. Re-wrap it under a password to carry it, or re-enter the keys on the far side.";
  }
  if (kind === "password") {
    return "Your vault can travel inside the file if you tick carry my secrets — the bundle is then encrypted twice.";
  }
  return "No secrets are stored yet, so nothing travels.";
}

export function canCarrySecrets(kind: VaultKind | null): boolean {
  return kind === "password";
}

// ── What an export carries, and what it says afterwards ───────────────────────────────────────────

/**
 * The `include` predicate every export in this app passes to `exportBundle`.
 *
 * It WRAPS the caller's base rule rather than replacing it (`fullModeInclude` from @00/agent-fs, which
 * already applies the four classes and the person's `.00ignore`), because the vault is one file and
 * the rest of the travel policy is not this app's to re-decide. One line, one exception, and the
 * exception is off by default.
 */
export function includeForExport(
  base: (relPath: string) => boolean,
  carrySecrets: boolean,
): (relPath: string) => boolean {
  return (rel) => {
    if (rel === VAULT_FILE && !carrySecrets) return false;
    return base(rel);
  };
}

/** Whether the tick may be offered at all, and the sentence to show when it may not. */
export interface CarryOffer {
  /** The tick is shown exactly when a password-wrapped vault exists to carry. */
  offered: boolean;
  label: string;
  reason: string | null;
}

export function carryOffer(kind: VaultKind | null, secretCount: number): CarryOffer {
  const label = `Carry my secrets (${secretCount} sealed)`;
  if (kind === null || secretCount === 0) return { offered: false, label, reason: null };
  if (!canCarrySecrets(kind)) return { offered: false, label, reason: travelNote(kind) };
  return { offered: true, label, reason: null };
}

/** The standing rule, said where the vault is managed rather than only where a bundle is made. */
export function exportDefaultLine(): string {
  return "Backups and moves leave the vault behind unless you tick carry my secrets on the screen that makes them.";
}

/** What the export says it did, so "silently" is never true in either direction. */
export function carriedLine(carried: boolean): string {
  return carried
    ? "Your sealed secrets travelled with it — the same password opens them on the far side."
    : "Your sealed secrets stayed in this browser.";
}

/** What a restore or a live receive reports about the bundle it just opened. */
export function arrivedLine(vaultPresent: boolean): string {
  return vaultPresent
    ? "It brought a sealed vault — unlock it with the password it was sealed under."
    : "No vault came with it, so any keys have to be entered again here.";
}

/** Same floor as the bundle passphrase, and for the same reason: it is the only key. */
export function passwordProblem(password: string): string | null {
  if (!password) return "A password is required.";
  if (password.length < 8) return "At least 8 characters.";
  return null;
}

/**
 * WHAT THIS PASSWORD COVERS, AND WHAT IT DOES NOT — the one sentence the gate owes a person before
 * it asks for anything (QA 2026-09-11, B4).
 *
 * The vault holds SECRETS. The agent's files, its sessions and its memory are ordinary bytes in this
 * origin's storage and nothing here encrypts them. A screen that does not say so reads as "the whole
 * agent is behind this password", which is exactly what made one mistyped password feel like a lost
 * agent — and it is not true, which is the reason `skipUnlock` can exist at all.
 *
 * A FUNCTION and not a const, since the languages landed: it is read on the gate, which is the first
 * screen a person sees, and a const would fix it in English before a language file has landed.
 */
export function vaultScopeLine(): string {
  return t("Your files, sessions and memory are not encrypted by this password; only your saved keys are.");
}

/** What the app says about itself while it runs with the vault left locked (state/vault.ts). */
export function lockedSecretsLine(secretCount: number): string {
  if (secretCount === 0) return "Your vault is locked. Nothing else is — your files, sessions and memory are open as usual.";
  return `Your vault is locked, so the ${secretCount} sealed ${
    secretCount === 1 ? "secret" : "secrets"
  } cannot be spent — everything that does not need one still works.`;
}

/**
 * THE ONLY HONEST THING A BROWSER CAN SAY ABOUT A PASSWORD IT NEVER STORES: how long it is.
 *
 * No entropy score, no green bar, no "strong": a meter that calls `Passw0rd!` strong because it has a
 * symbol is a lie told with a colour, and this password has no recovery behind it. Length is the one
 * property that is measured rather than guessed, so length is the one property that is reported.
 */
export function passwordStrengthLine(password: string): string {
  const n = [...password].length;
  if (n === 0) return "Length is the only thing measured here — nothing else about it is stored or scored.";
  const chars = `${n} character${n === 1 ? "" : "s"}`;
  if (n < 8) return `${chars} — ${8 - n} more before it can be used.`;
  if (n < 16) return `${chars}. Longer is the only thing that makes it harder to guess.`;
  return `${chars}. Length is no longer what limits it, and nothing here grades it further.`;
}

/**
 * Why a CREATION cannot go ahead: the floor first, then the confirmation. One sentence at a time,
 * because a form that lists two problems at once is answered by fixing neither.
 *
 * The second field exists because there is no way back (QA 2026-09-11, B4): "nobody can recover it,
 * including us" and one unconfirmed typing of it were being shown on the same screen.
 */
export function createProblem(password: string, again: string): string | null {
  const floor = passwordProblem(password);
  if (floor) return floor;
  if (!again) return "Type it a second time.";
  if (password !== again) return "The two do not match.";
  return null;
}

/**
 * A wrong password, said plainly and COUNTED — there is no lockout, and pretending otherwise would be
 * a threat this app cannot carry out. The count is this tab's, and dies with it.
 */
export function wrongPasswordLine(attempts: number): string {
  if (attempts <= 1) return "That did not open it.";
  return `That did not open it — ${attempts} tries. Nothing locks you out, and nothing about the password is stored.`;
}

// ── Adding a secret by hand ───────────────────────────────────────────────────────────────────────
//
// Until 2026-09-11 the ONLY writer into this vault was "Seal the key" on the BYOK card, so an SSH key
// or an API token a person wanted their agent to spend had no road in at all (QA G5). The name rule
// is the runtime's, not a new one: `${secret:NAME}` in packages/agent-runtime/src/secrets.ts matches
// `[A-Za-z0-9_.:-]+`, and a name this form accepted but that placeholder could not carry would be a
// secret that seals fine and can never be used.

/** The characters `${secret:NAME}` can carry — the runtime's own placeholder class, spelled once. */
export const SECRET_NAME_RE = /^[A-Za-z0-9_.:-]+$/;

export function secretNameProblem(name: string, existing: readonly string[] = []): string | null {
  const trimmed = name.trim();
  if (!trimmed) return "A name is needed — the agent sees the name and never the value.";
  if (!SECRET_NAME_RE.test(trimmed)) {
    return "Letters, numbers and . _ : - only, with no spaces — that is what ${secret:NAME} can carry.";
  }
  if (existing.includes(trimmed)) return `There is already a secret called ${trimmed}. Forget that one first.`;
  return null;
}

/** How the thing that was just sealed gets spent, shown beside the form rather than in a doc. */
export function secretUsageLine(name: string): string {
  return `Use it as \${secret:${name.trim() || "NAME"}} in a tool argument: the value is filled in as the tool runs, and never appears in the conversation.`;
}

/**
 * ONE sentence about travel in the vault pane, instead of the two that read as opposites (QA R9:
 * "your vault can travel if you tick…" one line above "backups and moves leave the vault behind
 * unless you tick…"). Both were true; together they read as a contradiction, so the default and the
 * exception are said in one breath, in that order.
 */
export function vaultTravelLine(kind: VaultKind | null): string {
  if (kind === "passkey") return travelNote("passkey");
  if (kind === "password") {
    return "Backups and moves leave your vault behind unless you tick carry my secrets on the screen that makes them — ticked, it rides inside the file, encrypted twice.";
  }
  return "No secrets are stored yet, so nothing travels.";
}

/** The agent sees NAMES only; values resolve at use. This is what the settings list may show. */
export function maskSecretValue(value: string): string {
  const v = value.trim();
  if (v.length <= 4) return "••••";
  return `••••${v.slice(-4)}`;
}
