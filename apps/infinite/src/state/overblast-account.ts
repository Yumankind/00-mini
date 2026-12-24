/**
 * THE OVERBLAST SESSION THIS BROWSER HOLDS, and the TWO tokens it is traded for.
 *
 * One `obs_` session per browser, minted by the sign-in in `lib/overblast-connect.ts` and sealed in
 * the vault beside the device token. Everything read afterwards is behind one of two short-lived
 * tokens that session buys, and this module is the only thing that holds any of the three.
 *
 * The workspaces, the balance, the entitlement and the device mint are `/api/*`, behind the INTERNAL
 * JWT (`overblastJwt`). The channels and the whole comms inbox are `/v1/*`, behind the SESSION JWT
 * (`overblastSessionJwt`). They are different signatures verified by different middleware and they
 * are not interchangeable — `lib/overblast-api.ts::mintSessionJwt` has the two walls written out.
 *
 * ── WHERE EACH ONE LIVES, AND WHY THEY LIVE IN DIFFERENT PLACES ────────────────────────────────
 *
 * The SESSION is a credential worth 180 days, so it goes where the `sk-obd` token goes: sealed in
 * the vault under `overblast.session`, by `owned.vault.set`, and nowhere else. `localStorage` is
 * not a place a credential is kept in this app (`state/connections.ts::saveOverblast` is the rule
 * this follows).
 *
 * The JWT is worth an hour and is held in MEMORY ONLY, never written anywhere. There is nothing to
 * gain by persisting an hour-long token that one POST re-mints, and a copy on disk is a copy that
 * can leak.
 *
 * ── THE ONE AWKWARD MOMENT: A SIGN-IN THAT LANDS IN A NEW TAB ──────────────────────────────────
 *
 * The console opens the approval page in a tab of its own and sends the browser back to
 * `/connect/overblast` THERE, so the redemption happens in a freshly booted app whose vault is
 * locked. A session that could not be sealed is therefore HELD IN
 * MEMORY for that tab and sealed the moment the vault opens: `sealHeldSession` is called by the
 * vault store after a successful unlock, and again by the activation before it mints, which is a
 * point where the vault must be open anyway because the device token is about to be written.
 */
import { computed, ref } from "vue";
import {
  appLogout,
  mintAccessToken,
  mintSessionJwt,
  type AccessToken,
  type ConnectSession,
  type SessionJwt,
} from "../lib/overblast-api.js";
import { hasScope, sessionClaims, type SessionWorkspaceClaim } from "../lib/session-scopes.js";
import { relayOrigin } from "../mac/config.js";
import { agent } from "./agent.js";

/** The vault name the session is sealed under. Plaintext name, sealed value, like every other. */
export const OVERBLAST_SESSION_SECRET = "overblast.session";

/** The session for this tab. Mirrored into the vault whenever the vault will take it. */
const held = ref<string | null>(null);
/** Who it belongs to, for the one line the modal shows. Memory only, and never a claim of anything. */
const account = ref<{ email: string; name: string } | null>(null);
/** The internal JWT, and when it stops being one. Memory only. */
let access: AccessToken | null = null;
/**
 * The SESSION JWT, and when it stops being one. Memory only, beside the other.
 *
 * TWO CACHES BECAUSE THERE ARE TWO TOKENS, not because there are two callers. One `obs_` session
 * buys both — the ES256 token `/api/*` verifies and the HS256 token `/v1` verifies — and they have
 * different issuers, different signatures and different expiry spellings. A single slot holding
 * "the token" would hand the wallet's door the inbox's key on whichever call came second, and the
 * worker would answer 401 on a credential this browser genuinely holds. See `mintSessionJwt`.
 */
let session: SessionJwt | null = null;
/** Whether the vault has been read for a session yet in this tab. */
let readVault = false;
/**
 * The session token's `computers` map, decoded (`lib/session-scopes.ts`), refreshed every time the
 * token is minted. Reactive, so the owner-only tools and switches appear and go with it. Never an
 * authority: the worker checks the same scopes on every call.
 */
const claims = ref<Record<string, SessionWorkspaceClaim>>({});

export const overblastSignedIn = computed(() => Boolean(held.value));
export const overblastAccount = computed(() => account.value);

/**
 * The session this browser holds, from memory or from the vault.
 *
 * A locked vault answers null WITHOUT remembering that it did: the person may unlock a minute later
 * and the next ask has to find the session that was there all along.
 */
export async function loadOverblastSession(): Promise<string | null> {
  if (held.value) return held.value;
  const owned = agent.value;
  if (!owned || !owned.vault.unlocked) return null;
  if (readVault) return held.value;
  const sealed = await owned.vault.get(OVERBLAST_SESSION_SECRET).catch(() => "");
  readVault = true;
  if (sealed) held.value = sealed;
  return held.value;
}

/** A fresh sign-in: hold it, seal it if the vault is open, and forget any older JWT. */
export async function rememberOverblastSession(fresh: ConnectSession): Promise<void> {
  held.value = fresh.sessionToken;
  account.value = { email: fresh.email, name: fresh.name };
  access = null;
  session = null;
  claims.value = {};
  await sealHeldSession();
}

/**
 * Write the held session into the vault, if there is one and the vault will take it.
 *
 * Safe to call at any time and from anywhere: it does nothing when there is nothing to seal, and
 * nothing when the vault is shut. Called after an unlock and before the mint.
 */
export async function sealHeldSession(): Promise<void> {
  const owned = agent.value;
  if (!held.value || !owned || !owned.vault.unlocked) return;
  await owned.vault.set(OVERBLAST_SESSION_SECRET, held.value).catch(() => {
    /* a vault that refused the write still has a session in memory for this tab */
  });
}

/**
 * The internal JWT, minted from the session and cached until a minute before it expires.
 *
 * The minute of slack is the honest amount: a token that expires while a checkout POST is in flight
 * is a 401 the person reads as "it broke", and re-minting is one cheap call.
 */
export async function overblastJwt(now: number = Date.now()): Promise<string> {
  if (access && access.expiresAt - 60_000 > now) return access.token;
  const live = await loadOverblastSession();
  if (!live) throw new Error("This browser is not signed in to Overblast.");
  access = await mintAccessToken(relayOrigin(), live, now);
  return access.token;
}

/**
 * The SESSION JWT for `/v1` and `/social`, minted from the same session and cached the same way.
 *
 * The minute of slack is `overblastJwt`'s, for its reason: the inbox re-reads every thirty seconds
 * and a token that expires between the check and the fetch is a list that empties itself in front of
 * somebody. Both caches are dropped together on a new sign-in and on a sign-out, because both are
 * derived from the one credential that changed.
 */
export async function overblastSessionJwt(now: number = Date.now()): Promise<string> {
  if (session && session.expiresAt - 60_000 > now) return session.token;
  const live = await loadOverblastSession();
  if (!live) throw new Error("This browser is not signed in to Overblast.");
  session = await mintSessionJwt(relayOrigin(), live, now);
  claims.value = sessionClaims(session.token);
  return session.token;
}

/**
 * Does the signed-in person hold `scope` on workspace `cid`, by the session token's own claims?
 * False before a token was minted, which is the conservative answer: owner-only things stay hidden
 * until the worker has said who this is. `ensureWorkspaceClaims` is how a caller asks it to say.
 */
export function overblastScopeCovers(cid: string | null | undefined, scope: string): boolean {
  if (!cid) return false;
  const claim = claims.value[cid];
  return claim ? hasScope(claim.scopes, scope) : false;
}

/** The claims map itself, for a watcher that must re-run when it changes. */
export const overblastClaims = computed(() => claims.value);

/** Mint (or reuse) the session token so the claims are known. Quiet when signed out or refused. */
export async function ensureWorkspaceClaims(): Promise<void> {
  try {
    await overblastSessionJwt();
  } catch {
    /* signed out, or the worker refused: the claims stay what they were, which hides owner tools */
  }
}

/**
 * Sign this browser out: revoke the session at the worker, then forget it here.
 *
 * The local half happens WHATEVER the worker says, the rule `state/companion.ts::disconnect` keeps:
 * the person pressed it, and a session this browser has thrown away and unsealed is one it cannot
 * use whether or not the revoke landed.
 */
export async function signOutOverblast(): Promise<void> {
  const live = await loadOverblastSession();
  if (live) {
    await appLogout(relayOrigin(), live).catch(() => {
      /* revoked or unreachable; either way this browser is done with it */
    });
  }
  const owned = agent.value;
  await owned?.vault.remove(OVERBLAST_SESSION_SECRET).catch(() => {
    /* nothing sealed, or a shut vault: the memory half below is what this browser runs on */
  });
  held.value = null;
  account.value = null;
  access = null;
  session = null;
  claims.value = {};
  readVault = false;
}

/** Test seam: the module as a browser that has never signed in. */
export function resetOverblastAccount(): void {
  held.value = null;
  account.value = null;
  access = null;
  session = null;
  claims.value = {};
  readVault = false;
}
