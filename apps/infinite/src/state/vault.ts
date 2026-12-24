/**
 * The crypto is `createVault` in @00/agent-runtime and the WebAuthn ceremony is `lib/webauthn-prf.ts`.
 * What is here is the part the person experiences: locked on every entry, `Lock now` always one click
 * away, and the idle lock SURFACED rather than sprung — the package locks on access after 30 minutes
 * whether or not anyone is watching, so the shell watches the same clock and says so first.
 */
import { computed, ref } from "vue";
import { STAY_UNLOCKED_CHOICES_MS, STAY_UNLOCKED_DEFAULT_MS } from "@00/agent-runtime";
import {
  IDLE_LOCK_MS,
  carryOffer,
  emptyVaultState,
  idleLine,
  kindLabel,
  lockedSecretsLine,
  shouldLock,
  unlockPrompt,
  vaultTravelLine,
  wrongPasswordLine,
  type VaultKind,
  type VaultState,
} from "../lib/vault-policy.js";
import { agent } from "./agent.js";
import { rebuildBrains } from "./connections.js";
import { refreshFacts } from "./activate-brain.js";
import { sealHeldSession } from "./overblast-account.js";
import { noteSponsoredVaultOpen, sealHeldSponsoredToken } from "./sponsored.js";

const state = ref<VaultState>(emptyVaultState());
const names = ref<string[]>([]);
const error = ref<string | null>(null);
const busy = ref(false);
const now = ref(0);
/**
 * THE PERSON CHOSE TO RUN WITHOUT THEIR SECRETS — this tab only, and never written down.
 *
 * A locked vault used to stand in front of the WHOLE agent (QA 2026-09-11, B4): one full-screen gate
 * with one Unlock button, and behind it the chat, the files, the terminal, git and the export — none
 * of which this password encrypts. That is a dead end built on a false claim. So the gate keeps
 * asking on every entry, and it now also has a way past that is honest about what
 * is on the other side: the secrets stay sealed, the brains that need one stay unavailable BY NAME,
 * and Settings → Vault still offers Unlock.
 *
 */
const skipped = ref(false);
/**
 * HOW LONG THIS VAULT STAYS UNLOCKED ACROSS A RELOAD, as the panel's control reads it.
 *
 * The number itself lives in the vault's own file (`@00/agent-runtime`'s `stayUnlockedMs`), because
 * a boot has to read the policy before anything is open. This ref is the screen's copy of it, kept
 * in step by `refreshVault` for the reason `state/connections.ts` documents: a method's answer is
 * not reactive, and a `<select>` bound to one would show the first value this tab ever saw forever.
 */
const stayMs = ref(STAY_UNLOCKED_DEFAULT_MS);
/** This tab's count of wrong passwords. No lockout — see `wrongPasswordLine`. */
const wrongTries = ref(0);
let ticker: ReturnType<typeof setInterval> | null = null;

export const vaultState = computed(() => state.value);
export const secretNames = computed(() => names.value);
export const vaultError = computed(() => error.value);
export const vaultBusy = computed(() => busy.value);
export const vaultKindLabel = computed(() => kindLabel(state.value.kind));
export const vaultUnlockPrompt = computed(() => unlockPrompt(state.value.kind));
/** ONE sentence about travel, default first (QA R9 — the pane used to say it twice, both polarities). */
export const vaultTravelNote = computed(() => vaultTravelLine(state.value.kind));
export const vaultIdleLine = computed(() => idleLine(state.value, now.value));
/** The window, in ms; `0` is Off. What the Settings control shows as chosen. */
export const vaultStayUnlockedMs = computed(() => stayMs.value);
/** The choices that control offers, in the package's order: Off, 5, 15, 60 minutes. */
export const VAULT_STAY_CHOICES_MS = STAY_UNLOCKED_CHOICES_MS;
/**
 * Whether an export may offer *carry my secrets*, and why not when it may not.
 *
 * It lives here rather than in the two export stores because it is a property of the VAULT — the two
 * screens that ask the question must not be able to answer it differently, and a passkey vault has to
 * show the same one-line reason in Backup and in Move.
 */
export const vaultCarryOffer = computed(() => carryOffer(state.value.kind, names.value.length));
/**
 * THE GATE IS SHOWN: a vault exists, it is locked, and the person has not chosen to go on without it.
 *
 * `secretsLocked` is the other half and is the one every OTHER screen wants — a card that greys a
 * BYOK key, the line in the vault pane — because those stay true after the gate has been stepped past.
 */
export const needsUnlock = computed(() => state.value.exists && !state.value.unlocked && !skipped.value);
/** The vault exists and is shut, whether or not the gate is currently standing in front of it. */
export const secretsLocked = computed(() => state.value.exists && !state.value.unlocked);
/** True while the app is deliberately running with the vault shut, so a screen can say so. */
export const unlockSkipped = computed(() => skipped.value && secretsLocked.value);
/** What that state means, in the words of `lib/vault-policy.ts`. */
export const lockedLine = computed(() => lockedSecretsLine(names.value.length));

/**
 * "Continue without unlocking". It changes nothing about the vault: the key stays underived, the
 * sealed bytes stay sealed, and every provider that needs one keeps refusing by name.
 */
export function skipUnlock(): void {
  skipped.value = true;
}

export async function refreshVault(): Promise<void> {
  const owned = agent.value;
  if (!owned) return;
  const kind = await owned.vaultKind();
  // The window this vault is set to. In a `try` because a host whose vault is a stand-in (a test's,
  // an older build's) simply has no opinion about it, and the default is the honest answer then.
  try {
    stayMs.value = await owned.vault.stayUnlockedMs();
  } catch {
    stayMs.value = STAY_UNLOCKED_DEFAULT_MS;
  }
  const list = await owned.vault.list().catch(() => [] as string[]);
  names.value = list;
  state.value = {
    exists: kind !== null,
    unlocked: owned.vault.unlocked,
    kind,
    lastActivity: state.value.lastActivity,
  };
  // The sponsored store keeps its own ref for this one boolean rather than reading a field that is
  // not reactive; `state/sponsored.ts::noteSponsoredVaultOpen` says why it is pushed and not pulled.
  noteSponsoredVaultOpen(state.value.unlocked);
}

/**
 * Asked ONCE, by `App.vue`, before `refreshVault`, so the gate is never drawn over a vault that is
 * about to open itself, which would be a password prompt that vanished while somebody was typing
 * into it. Everything about whether it may happen at all is the package's (`Vault.resume`): the
 * window, the setting, and every reason to refuse.
 *
 * `rebuildBrains` afterwards for `unlock`'s reason, spelled out there: the providers were built
 * while the vault was still shut, and a brain that is answering while its row says "unlock your
 * vault" is the app disagreeing with itself.
 */
export async function resumeUnlocked(): Promise<boolean> {
  const owned = agent.value;
  if (!owned) return false;
  let ok = false;
  try {
    ok = await owned.vault.resume();
  } catch {
    // A host with no key store, or a browser that blocks storage: the gate asks, as it always did.
    ok = false;
  }
  if (ok) await rebuildBrains();
  await refreshVault();
  touchVault();
  return ok;
}

/**
 * Change the window, and say whether it took. `0` is Off, which also throws away the key parked a
 * moment ago rather than waiting for the next lock.
 */
export async function setStayUnlocked(ms: number): Promise<boolean> {
  const owned = agent.value;
  if (!owned) return false;
  error.value = null;
  try {
    await owned.vault.setStayUnlockedMs(ms);
    stayMs.value = await owned.vault.stayUnlockedMs();
    return true;
  } catch (err) {
    error.value = err instanceof Error ? err.message : String(err);
    return false;
  }
}

export function touchVault(at = Date.now()): void {
  if (!state.value.unlocked) return;
  state.value = { ...state.value, lastActivity: at };
}

export async function createVaultWith(kind: VaultKind, password?: string): Promise<boolean> {
  const owned = agent.value;
  if (!owned) return false;
  busy.value = true;
  error.value = null;
  try {
    if (kind === "passkey") await owned.createVaultWithPasskey();
    else await owned.createVaultWithPassword(password ?? "");
    // The refresh has to land BEFORE the touch: `touchVault` only counts activity on an unlocked
    // vault, and until the refresh runs this store still believes it is locked — so touching first
    // left `lastActivity` at zero and the idle line said "Locked — idle." the instant it opened.
    await refreshVault();
    // A vault that has just been MADE changes the same rows: the three sealed peers stop asking for a
    // vault and start asking for the thing they actually need.
    await rebuildBrains();
    touchVault();
    return true;
  } catch (err) {
    error.value = err instanceof Error ? err.message : String(err);
    return false;
  } finally {
    busy.value = false;
  }
}

export async function unlock(password?: string): Promise<boolean> {
  const owned = agent.value;
  if (!owned) return false;
  busy.value = true;
  error.value = null;
  try {
    const ok = await owned.unlockVault(password);
    if (ok) {
      // Open again: the skip was a way PAST the gate, not a setting, so it ends where it started.
      skipped.value = false;
      wrongTries.value = 0;
      // An Overblast sign-in that landed in a freshly booted tab is held in memory until there is
      // somewhere sealed to put it (`state/overblast-account.ts` says why). This is that moment.
      void sealHeldSession();
      // And the sponsored person's token, held by the same tab for the same reason: the site's
      // redirect lands in a freshly booted app whose vault is shut (`state/sponsored.ts`).
      void sealHeldSponsoredToken();
    } else {
      wrongTries.value += 1;
      error.value = wrongPasswordLine(wrongTries.value);
    }
    await refreshVault();
    if (ok) await rebuildBrains();
    // AND THE WORKSPACE IS READ AGAIN (2026-09-24). A browser whose vault was shut at boot answered
    // "signed out" to the boot's read (the session is sealed in here), so every workspace fact — the
    // plan the upgrade banner asks about among them — stayed unread until somebody opened the modal.
    // Quiet: a failure is the same "not read" it already was.
    if (ok) void refreshFacts().catch(() => undefined);
    touchVault();
    return ok;
  } catch (err) {
    error.value = err instanceof Error ? err.message : String(err);
    return false;
  } finally {
    busy.value = false;
  }
}

export async function lockNow(): Promise<void> {
  const owned = agent.value;
  if (!owned) return;
  owned.vault.lock();
  await rebuildBrains();
  await refreshVault();
}

/**
 * PUT SOMETHING IN THE VAULT BY HAND — an SSH key, a token, anything the agent should spend without
 * ever seeing (QA 2026-09-11, G5: the pane could list and forget, and only the BYOK card could write).
 *
 * The brains are refreshed afterwards for the same reason `removeSecret` refreshes them: a provider's
 * readiness is partly "is my key in there", and a card still saying "needs a key" one second after
 * the key was sealed is the app disagreeing with itself.
 */
export async function addSecret(name: string, value: string): Promise<boolean> {
  const owned = agent.value;
  if (!owned) return false;
  busy.value = true;
  error.value = null;
  try {
    await owned.vault.set(name.trim(), value);
    await refreshVault();
    await rebuildBrains();
    return true;
  } catch (err) {
    error.value = err instanceof Error ? err.message : String(err);
    return false;
  } finally {
    busy.value = false;
  }
}

export async function removeSecret(name: string): Promise<void> {
  const owned = agent.value;
  if (!owned) return;
  await owned.vault.remove(name);
  await refreshVault();
  await rebuildBrains();
}

/**
 * One timer for the countdown line AND the lock itself. The package locks on access; a browser tab
 * that is throttled in the background will not tick, which is exactly why the package does not rely
 * on a timer either. Two independent checks, same 30 minutes.
 */
export function startVaultClock(everyMs = 15_000): () => void {
  now.value = Date.now();
  ticker = setInterval(() => {
    now.value = Date.now();
    if (shouldLock(state.value, now.value, IDLE_LOCK_MS)) void lockNow();
  }, everyMs);
  return () => {
    if (ticker) clearInterval(ticker);
    ticker = null;
  };
}

export function resetVaultState(): void {
  state.value = emptyVaultState();
  stayMs.value = STAY_UNLOCKED_DEFAULT_MS;
  names.value = [];
  error.value = null;
  busy.value = false;
  skipped.value = false;
  wrongTries.value = 0;
}
