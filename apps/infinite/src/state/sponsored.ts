/**
 * THE SPONSORED SIGN-IN THIS BROWSER HOLDS — one person, one token, one allowance.
 *
 * ── WHERE THE TOKEN LIVES, AND THE ONE AWKWARD MOMENT ──────────────────────────────────────────
 *
 * `sponsored.personToken` in the VAULT, beside `overblast.deviceToken`, by `owned.vault.set` and
 * nowhere else: it is a credential, and `localStorage` is not a place this app keeps one
 * (`state/connections.ts::saveOverblast` is the rule this follows).
 *
 * The site sends the browser back to `/connect/sponsored` in a TAB OF ITS OWN, so the redemption
 * happens in a freshly booted app whose vault is locked. A token that
 * cannot be sealed is therefore HELD IN MEMORY for that tab and sealed the moment the vault opens —
 * `sealHeldSponsoredToken` is called by the vault store after a successful unlock and by the tile's
 * own inline vault form, which is exactly how `state/overblast-account.ts` carries its session.
 *
 * ── THE VERIFIER IS IN localStorage AND THAT IS NOT AN EXCEPTION TO THE RULE ABOVE ─────────────
 *
 * `lib/overblast-connect.ts` writes the argument out in full and it holds here word for word: the
 * trip ends in a different tab, so the two halves share no memory; a verifier opens nothing on its
 * own; and it is deleted the moment its code is redeemed or the half hour runs out.
 */
import { computed, ref } from "vue";
import type { ModelInfo, SponsoredBalance, SponsoredPayer } from "@00/agent-models";
import {
  CONNECT_PENDING_MS,
  challengeFor,
  pendingMatches,
  randomToken,
  readPending,
  type PendingConnect,
} from "../lib/overblast-connect.js";
import { isSponsoredConnectUrl } from "../mini/nav.js";
import {
  SPONSORED_CLIENT_ID,
  SPONSORED_PENDING_KEY,
  SPONSORED_TOPUP_KEY,
  readSponsoredReturn,
  sponsoredAuthorizeUrl,
  sponsoredOrigin,
  sponsoredRedirectUri,
  sponsoredTopUpUrl,
} from "../lib/sponsored-connect.js";
import {
  SponsoredApiError,
  allowanceCurrency,
  fetchSponsoredMe,
  redeemSponsoredCode,
  revokeSponsoredToken,
  type SponsoredAllowance,
  type SponsoredApp,
  type SponsoredPaid,
  type SponsoredPerson,
  type SponsoredPool,
  type SponsoredSponsor,
} from "../lib/sponsored-api.js";
import { money } from "../lib/overblast-api.js";
import { onSponsoredBalance } from "../lib/sponsored-balance.js";
import { watchPageHideForImpressions, wireSponsoredImpressions } from "../lib/sponsored-impressions.js";
import {
  isSponsoredAutoId,
  isSponsoredAutoRow,
  pickSponsoredModel,
  resetSponsoredCatalog,
  sponsoredAutoRow,
  sponsoredCatalog,
  stripSponsoredPrefix,
} from "../lib/sponsored-models.js";
import {
  MODEL_NOT_ALLOWED_CODE,
  isSponsoredShortage,
  onSponsoredRefusal,
  sponsoredShortageLine,
  type SponsoredRefusal,
} from "../lib/sponsored-refusal.js";
import { t } from "../i18n/i18n.js";
import { agent } from "./agent.js";
import {
  askForBrainCard,
  chooseBrain,
  forgetSponsoredPerson,
  saveSponsoredModel,
  saveSponsoredPerson,
  saveSponsoredRotate,
  settings,
} from "./connections.js";
import { showThread } from "./destination.js";

/** The vault name the person's token is sealed under. Plaintext name, sealed value, like every other. */
export const SPONSORED_TOKEN_SECRET = "sponsored.personToken";

/** The token for this tab. Mirrored into the vault whenever the vault will take it. */
const held = ref<string | null>(null);
/** Whether the vault has been read for a token yet in this tab. */
let readVault = false;

const person = ref<SponsoredPerson | null>(null);
const allowance = ref<SponsoredAllowance | null>(null);
const lastSponsor = ref<SponsoredSponsor | null>(null);
const paid = ref<SponsoredPaid | null>(null);
const app = ref<SponsoredApp | null>(null);
/** Which purse paid for the LAST answer, as that answer's own headers said. */
const lastPaidBy = ref<SponsoredPayer | null>(null);
/**
 * WHICH MODEL WROTE THE LAST ANSWER, bare, as that answer's own header said (2026-09-19).
 *
 * It is worth a ref of its own for exactly one screen: a browser writing with the app's AUTO rule
 * has asked somebody else to choose, so "which model is answering me" is a question only the last
 * answer can settle. It is null until one has, and it is dropped by every reset below, because it is
 * a fact about a turn and not about a person.
 */
const lastModel = ref<string | null>(null);
const pool = ref<SponsoredPool | null>(null);
/** The rows the pool will answer this person on, as `lib/sponsored-models.ts` read them. */
const models = ref<ModelInfo[]>([]);
/** The pool's last refusal of a SPEND, or null once an answer has been paid for. */
const refusal = ref<SponsoredRefusal | null>(null);
/**
 * ONE LINE OF NEWS, drawn as a toast beside the composer (`components/SponsoredToast.vue`).
 *
 * It is a store's ref and not a component's because the thing that produces it happens at BOOT: the
 * top-up return is read by `App.vue` on mount, seconds before the person's eyes are back on the
 * screen, and a notice owned by a tile nobody has opened would be a payment that changed nothing
 * visible. Null is "nothing to say", and pressing the toast is what clears it.
 */
const notice = ref<string | null>(null);
const busy = ref(false);
const reading = ref(false);
const failure = ref<string | null>(null);

export const sponsoredSignedIn = computed(() => Boolean(held.value));
export const sponsoredPerson = computed(() => person.value);
export const sponsoredAllowance = computed(() => allowance.value);
export const sponsoredLastSponsor = computed(() => lastSponsor.value);
/** The person's own paid balance and whether this app allows one. Null until `/me` has said. */
export const sponsoredPaid = computed(() => paid.value);
/** The app this token spends through, as the site names it. Null until `/me` has said. */
export const sponsoredApp = computed(() => app.value);
/** Which purse paid for the last answer: the pool, the app, or the person themself. */
export const sponsoredPaidBy = computed(() => lastPaidBy.value);
export const sponsoredPool = computed(() => pool.value);
/** Every model the pool serves this person, for the tile's own list. Empty until one has been read. */
export const sponsoredModels = computed(() => models.value);
/**
 * WHICH ROW WILL ANSWER, as the pool's door wants it spelled: `sponsored/<model>`.
 *
 * It is `lib/sponsored-models.ts::pickSponsoredModel`, the SAME call `runtime/bootstrap.ts` makes
 * over the same two values, so the tile cannot mark a row the brain is not actually using, and a
 * choice remembered in the older bare spelling is matched rather than stranded.
 */
export const sponsoredModel = computed(() => {
  // `settings` and not `agent.value.settings()`, for `vaultOpen`'s reason above: the method's answer
  // is not reactive, and a computed over it would name the first model this tab ever saw forever.
  return pickSponsoredModel(settings.value.sponsored?.model, models.value);
});
/** Which model the last sponsored answer was actually written by, bare. Null until one has said. */
export const sponsoredLastModel = computed(() => lastModel.value);
/**
 * THE SAME ROW AS A PERSON READS IT: the pool's own name for the model, with no purse in front.
 *
 * ── AND WHAT "AUTO" READS LIKE (2026-09-19) ────────────────────────────────────────────────────
 *
 * A browser writing with the app's own rule has asked somebody else to choose, so the honest line is
 * `Auto` and not the name of a model this app was never told about. The moment an answer DOES name
 * one (`x-sponsored-model`), the line becomes `Auto · <that model>`, which is the only way a person
 * sees what the rule is doing for them without leaving the screen.
 *
 * It is the model's own name where the list has a row for it and the bare id where it does not: an
 * app may rotate onto something it approved after this browser last read the catalogue, and a name
 * invented here would be worse than the id the pool itself used.
 *
 * NOT the auto row's own label, which is the sentence the PICKER needs ("Auto (the app chooses)")
 * and is far too long for a tile line already carrying a person and an allowance.
 */
export const sponsoredModelLabel = computed(() => {
  const id = sponsoredModel.value;
  if (!id) return "";
  if (isSponsoredAutoId(id)) {
    const used = stripSponsoredPrefix(lastModel.value ?? "");
    // A pool that answered `auto` to "which model was that" has said nothing, and is treated as
    // having said nothing: the alternative is a line reading `Auto · Auto`.
    if (!used || isSponsoredAutoId(used)) return t("Auto");
    const named = models.value.find((m) => stripSponsoredPrefix(m.id) === used);
    return `${t("Auto")} · ${named?.label || used}`;
  }
  return models.value.find((m) => m.id === id)?.label || stripSponsoredPrefix(id);
});
/** One line about the last top-up, or null. Drawn once, dismissed by a press or by the next one. */
export const sponsoredNotice = computed(() => notice.value);
export function dismissSponsoredNotice(): void {
  notice.value = null;
}
/**
 * IS THERE A WAY ON FROM THIS SHORTAGE, or only a date to wait for?
 *
 * The same `paid.allowed` the sentence branches on, said as the question a SCREEN asks: the tile
 * draws a Top up button on it, and the failed turn in the thread draws the same press after its
 * sentence. An
 * app that does not let people spend their own balance offers neither, because a shop nobody may buy
 * from is worse than no shop at all.
 */
export const sponsoredTopUpOffered = computed(
  () => Boolean(sponsoredShortage.value) && paid.value?.allowed === true && sponsoredHasSite.value,
);
export const sponsoredBusy = computed(() => busy.value);
export const sponsoredReading = computed(() => reading.value);
export const sponsoredError = computed(() => failure.value);
/**
 * THE FREE ROAD COULD NOT PAY, IN ONE SENTENCE, the tile's status and the failed turn's line.
 *
 * Null while the last sponsored answer was paid for, and null for a refusal that is not a shortage
 * (a dead token is `runErrorLine`'s sentence and a sign-in button, not a shop). The facts it stands
 * on are `/me`'s, which is why `noteSponsoredRefusal` below re-reads `/me` once: the numbers on the
 * tile, and the branch of this sentence, must be the ones that were true at the refusal.
 */
export const sponsoredShortage = computed(() => {
  if (!isSponsoredShortage(refusal.value)) return null;
  return sponsoredShortageLine({
    paidAllowed: paid.value?.allowed === true,
    balanceCents: paid.value?.balanceCents ?? null,
    paysExtras: app.value?.paysExtras === true,
    resetsAt: allowance.value?.resetsAt ?? null,
  });
});
/** True while there is a site to sign in to at all. The tile draws its button on it. */
export const sponsoredHasSite = computed(() => sponsoredOrigin() !== "");
/**
 * IS THE VAULT OPEN — as a ref this store is TOLD about, not a property it reads.
 *
 * IT IS PUSHED RATHER THAN PULLED because the alternative is a cycle: the vault store already imports
 * this module (it seals a held token after an unlock), and importing `vaultState` back would put two
 * stores in a loop for one boolean.
 */
const vaultOpen = ref(false);

/** Told by `state/vault.ts` whenever the vault's state is re-read. Not for anybody else to call. */
export function noteSponsoredVaultOpen(open: boolean): void {
  vaultOpen.value = open;
}

/**
 * A token this tab is holding that the vault has not taken yet.
 *
 * It is what the tile's inline vault form is drawn ON: a person who has just come back from the site
 * with a locked vault has a token in hand and nowhere to put it, and that is a form to fill rather
 * than a sentence to read.
 */
export const sponsoredNeedsVault = computed(() => Boolean(held.value) && !vaultOpen.value);

function say(err: unknown): void {
  failure.value = err instanceof Error ? err.message : String(err);
}

/** This app's own origin, or `""` in a context that has none (a test, a worker). */
function ownOrigin(): string {
  return typeof location === "undefined" ? "" : location.origin;
}

/**
 * The token this browser holds, from memory or from the vault.
 *
 * A locked vault answers null WITHOUT remembering that it did: the person may unlock a minute later
 * and the next ask has to find the token that was there all along. This is also what the brain's own
 * transport reads through (`runtime/bootstrap.ts` hands it this function), so a vault opening makes
 * the brain answer without anything being rebuilt.
 */
export async function loadSponsoredToken(): Promise<string | null> {
  if (held.value) return held.value;
  const owned = agent.value;
  if (!owned || !owned.vault.unlocked) return null;
  if (readVault) return held.value;
  const sealed = await owned.vault.get(SPONSORED_TOKEN_SECRET).catch(() => "");
  readVault = true;
  if (sealed) held.value = sealed;
  return held.value;
}

/**
 * THE IMPRESSION BEACON'S CREDENTIAL, handed over rather than imported (2026-09-19).
 *
 * `lib/sponsored-impressions.ts` reports what each sponsor was shown for, and it may not import this
 * module: it is a leaf, and a leaf reaching into a store is the import cycle `lib/sponsored-balance.ts`
 * was written to avoid. So the token travels the other way: the store hands the queue a READER at
 * load, and the queue holds a function rather than a secret.
 *
 * It is the SAME reader the brain's own transport is built with, which is what makes the two agree:
 * an impression is sent exactly when there was a credential to send the answer it counts.
 */
wireSponsoredImpressions(() => loadSponsoredToken());
/** And whatever is still waiting leaves with the page rather than with the tab that closed. */
watchPageHideForImpressions();

/**
 * Write the held token into the vault, if there is one and the vault will take it.
 *
 * Safe to call at any time and from anywhere: it does nothing when there is nothing to seal and
 * nothing when the vault is shut. Called after an unlock, and by the tile's own vault form.
 */
export async function sealHeldSponsoredToken(): Promise<void> {
  const owned = agent.value;
  if (!held.value || !owned || !owned.vault.unlocked) return;
  await owned.vault.set(SPONSORED_TOKEN_SECRET, held.value).catch(() => {
    /* a vault that refused the write still has a token in memory for this tab */
  });
  // The settings row is what tells the bootstrap which of the two sponsored roads to build, so it is
  // written HERE rather than at the redemption: a row naming a person whose token was never sealed
  // is a brain that cannot answer in the next tab.
  await saveSponsoredPerson({ id: person.value?.id ?? "", name: person.value?.displayName ?? undefined }).catch(() => {
    /* the token is sealed either way; the row is re-written on the next `/me` */
  });
}

// ── The trip out ──────────────────────────────────────────────────────────────────────────────────

/**
 * WHERE THE PERSON WAS WHEN THEY PRESSED IT - the two screens that draw the tile.
 *
 * `settings` is the Connections card, `app` is the composer's picker, which is the app itself and so
 * needs nothing done to get back to it.
 */
export type SponsoredSignInFrom = "settings" | "app";

/**
 * START THE SIGN-IN: mint a verifier, remember it, and open the pool's own sign-in page.
 *
 * Returns the URL it opened, which is also how a test with no window reads it. The tab is opened
 * with `noopener` for `startOverblastSignIn`'s reason: the site has no business reaching back into
 * this page, the way home is the registered redirect, and the shell is served
 * `Cross-Origin-Opener-Policy: same-origin` anyway.
 *
 * `from` rides in the pending record because the tab that comes home is a fresh boot with no memory
 * of the screen that sent it: without it, somebody who pressed Sign in on the Connections card comes
 * back to a plain thread and has to find their way to the card again to see that it worked.
 */
export async function startSponsoredSignIn(from: SponsoredSignInFrom = "app"): Promise<string | null> {
  failure.value = null;
  const redirectUri = sponsoredRedirectUri(ownOrigin());
  const siteOrigin = sponsoredOrigin();
  if (!redirectUri || !siteOrigin) {
    failure.value = "This build has no sponsored tokens site to sign in to.";
    return null;
  }
  try {
    const verifier = randomToken(32);
    const state = randomToken(16);
    const challenge = await challengeFor(verifier);
    const target = sponsoredAuthorizeUrl({ siteOrigin, redirectUri, challenge, state });
    if (!target) {
      failure.value = "This build has no sponsored tokens site to sign in to.";
      return null;
    }
    localStorage.setItem(
      SPONSORED_PENDING_KEY,
      JSON.stringify({ state, verifier, redirectUri, at: Date.now(), from }),
    );
    if (typeof window !== "undefined") window.open(target, "_blank", "noopener,noreferrer");
    return target;
  } catch (err) {
    say(err);
    return null;
  }
}

/**
 * THE RETURN.
 *
 * Called by `App.vue` on mount, because `/connect/sponsored` is one of the app's own URLs (see
 * `mini/nav.ts`): the site's tab lands there, the app boots as it always does, and this picks the
 * thread up. The query is stripped the moment it is read, the rule the claim link and the Overblast
 * return both keep: an authorization code is single use, and a URL that survived its own answer
 * would be redeemed again on the next reload and reported as a refusal.
 *
 * IT ACTS ON ITS OWN PATH AND ON NOTHING ELSE, which is the same guard the Overblast resume now
 * carries and for the same reason: two sites end their trip on this one origin with a `code` and a
 * `state` that look alike, and the one that reads first would otherwise spend, refuse or strip the
 * other one's answer.
 */
export async function resumeSponsoredConnect(href?: string): Promise<void> {
  const url = href ?? (typeof location === "undefined" ? "" : location.href);
  if (!isSponsoredConnectUrl(url)) return;
  const back = readSponsoredReturn(url);
  if (back.kind === "none") return;
  stripReturn();
  if (back.kind === "refused") {
    failure.value = back.reason;
    return;
  }
  // A TOP-UP IS NOT A SIGN-IN AND CARRIES NOTHING TO REDEEM. Same path, same `state` rule, and no
  // credential at all: what came back is news that a payment happened, and the answer to it is to
  // ask the site what the balance is now. It is awaited rather than left running, so a test and a
  // caller both see a finished trip; the waiting inside it is the schedule, not this call.
  if (back.kind === "topup") {
    await finishSponsoredTopUp(back.outcome, back.state);
    return;
  }
  await redeemSponsoredConnectCode(back.code, back.state);
}

/**
 * The code, checked against the `state` this browser issued, and traded for the person's token.
 *
 * Exported for the test, and for `redeemConnectCode`'s honest reason beyond it: this is one of the
 * two places a credential enters the app from a URL, and a function with a name is a thing a reader
 * can find.
 */
export async function redeemSponsoredConnectCode(code: string, state: string): Promise<boolean> {
  let pending: PendingConnect | null = null;
  try {
    pending = readPending(localStorage.getItem(SPONSORED_PENDING_KEY));
  } catch {
    pending = null;
  }
  if (!pendingMatches(pending, state) || !pending) {
    failure.value = "That sponsored sign-in did not start in this browser, so it was not finished.";
    return false;
  }
  // The verifier is spent whatever happens next: the code is single use at the site too, and a
  // verifier kept past its code is a secret with nothing left to open.
  try {
    localStorage.removeItem(SPONSORED_PENDING_KEY);
  } catch {
    /* a browser that will not forget it still signs in */
  }
  busy.value = true;
  failure.value = null;
  try {
    const session = await redeemSponsoredCode(sponsoredOrigin(), {
      clientId: SPONSORED_CLIENT_ID,
      code,
      codeVerifier: pending.verifier,
      redirectUri: pending.redirectUri,
    });
    held.value = session.personToken;
    person.value = session.person;
    if (session.allowance) allowance.value = session.allowance;
    await sealHeldSponsoredToken();
    // `/me` is the fuller answer — the allowance as it stands and who paid last — and it is not
    // allowed to undo the sign-in: a token that works and a `/me` that 503s is still a person signed
    // in, and the card simply has one less line on it. The catalogue is the same kind of extra: a
    // sign-in with no model list is a brain that is signed in and refused on its first sentence, so
    // it is read here, and its failure is the pool's public list rather than the sign-in's.
    await refreshSponsoredMe();
    await refreshSponsoredModels();
    // The brain is selected only once the token is somewhere it can be read from again. A shut vault
    // leaves the choice alone, and the tile's vault form finishes the job (`continueSponsoredAfterVault`).
    if (agent.value?.vault.unlocked) await chooseBrain("sponsored");
    // BACK WHERE THEY PRESSED IT. The address bar already says `/app` (`stripReturn`), which is the
    // right answer for the composer's tile; somebody who started from the Connections card is sent
    // to that card instead, by the one road the app already has for it - `App.vue` watches this and
    // shows Settings, `BrainCards.vue` opens the card and scrolls to it. The tile they arrive at is
    // the signed-in one, because everything above has already happened.
    if (pending.from === "settings") askForBrainCard("sponsored");
    return true;
  } catch (err) {
    say(err);
    return false;
  } finally {
    busy.value = false;
  }
}

// ── Topping the person's own balance up ───────────────────────────────────────────────────────────

/**
 * THE TRIP OUT, AND WHY IT IS THE SAME TAB.
 *
 * SAME TAB, where the sign-in opens a new one, and the difference is the difference between the two
 * trips. A sign-in ends by writing a credential, and a credential that landed in a tab somebody had
 * already closed would be lost; a top-up ends by changing a number the site already knows, so the
 * honest shape is the shape of a checkout everywhere else, which is that you leave and come back.
 * Coming back into THIS tab is also what lets `sessionStorage` hold the state (see
 * `SPONSORED_TOPUP_KEY`) and what makes the composer, once the return is read, the screen the person
 * is already looking at.
 *
 * WHAT IS REMEMBERED BESIDE THE STATE is the balance as it stood before they left. It is the whole
 * of the polling rule below: a webhook lands the credit a few seconds after Stripe sends the browser
 * home, so "has it arrived" is not a question about the number, it is a question about whether the
 * number MOVED.
 */
export async function startSponsoredTopUp(): Promise<string | null> {
  failure.value = null;
  const redirectUri = sponsoredRedirectUri(ownOrigin());
  const siteOrigin = sponsoredOrigin();
  const state = randomToken(16);
  const target = sponsoredTopUpUrl({ siteOrigin, redirectUri, state });
  if (!target) {
    failure.value = "This build has no sponsored tokens site to buy tokens on.";
    return null;
  }
  try {
    sessionStorage.setItem(
      SPONSORED_TOPUP_KEY,
      JSON.stringify({ state, at: Date.now(), beforeCents: paid.value?.balanceCents ?? null }),
    );
  } catch {
    /* a browser that will not remember it still pays; the return is then ignored, and `/me` is what
       the next open asks anyway */
  }
  if (typeof location !== "undefined") location.assign(target);
  return target;
}

/** What `startSponsoredTopUp` left behind, or null when this tab started nothing. */
interface PendingTopUp {
  state: string;
  at: number;
  beforeCents: number | null;
}

function readPendingTopUp(): PendingTopUp | null {
  try {
    const raw = sessionStorage.getItem(SPONSORED_TOPUP_KEY);
    if (!raw) return null;
    const o = JSON.parse(raw) as Partial<PendingTopUp>;
    if (typeof o.state !== "string" || !o.state) return null;
    return {
      state: o.state,
      at: typeof o.at === "number" ? o.at : 0,
      beforeCents: typeof o.beforeCents === "number" ? o.beforeCents : null,
    };
  } catch {
    return null;
  }
}

/**
 * WHEN THE BALANCE IS ASKED FOR AGAIN, in milliseconds after the return.
 *
 * The credit lands by STRIPE WEBHOOK, which is a second request to a second server that has not
 * necessarily finished by the time the browser is back on this page. So one read is not enough and a
 * spinner forever is not honest either: four reads over fifteen seconds, stopping the moment the
 * number moves, and a sentence that says the tokens are on their way if it has not.
 *
 * `0` is in the list on purpose. The first read is the one that answers the ordinary case, a webhook
 * that beat the redirect home, and it makes the schedule one list rather than a call and a list.
 */
export const SPONSORED_TOPUP_READS_MS = [0, 3_000, 8_000, 15_000] as const;

/** The gap before each read, which is what a timer takes. The list above is times FROM the return. */
function topUpWaits(): number[] {
  return SPONSORED_TOPUP_READS_MS.map((at, i) => at - (SPONSORED_TOPUP_READS_MS[i - 1] ?? 0));
}

/** The timers of a top-up still being waited on, so a second return cannot leave two running. */
let topUpTimers: ReturnType<typeof setTimeout>[] = [];

function stopTopUpWatch(): void {
  for (const timer of topUpTimers) clearTimeout(timer);
  topUpTimers = [];
}

/**
 * THE TOP-UP'S OWN RETURN, by URL, the twin of `resumeSponsoredConnect` and, on a real boot, the
 * same call: `App.vue` asks the sign-in resume on every mount and that one delegates here for a
 * `topup` return, because the two trips share a registered path and only the query tells them apart.
 *
 * It is exported for the caller that wants ONLY this half, and for a test that drives a return
 * without a document. A URL that is not this flow's is nothing, silently, as every resume in this
 * app is on somebody else's return.
 */
export async function resumeSponsoredTopUp(href?: string): Promise<void> {
  const url = href ?? (typeof location === "undefined" ? "" : location.href);
  if (!isSponsoredConnectUrl(url)) return;
  const back = readSponsoredReturn(url);
  if (back.kind !== "topup") return;
  stripReturn();
  await finishSponsoredTopUp(back.outcome, back.state);
}

/**
 * THE RETURN: check the state, ask what the balance is now, and say one thing about it.
 *
 * A STATE THAT DOES NOT MATCH IS IGNORED, and nothing else happens: a top-up return is not a
 * credential and there is nothing to refuse, so the honest response to a `state` this tab never
 * issued is a line in the console and a screen that does not change. That is deliberately weaker
 * than the sign-in's refusal, because the two are different risks: a stranger's `code` redeemed here
 * would put their token in this vault, and a stranger's `topup=done` would, at worst, make this app
 * read its own balance.
 *
 * ON `cancelled` THERE IS ONE READ AND NO SENTENCE. Somebody who pressed Back has not been told
 * anything they do not know, and the read is there only because a person can cancel at Stripe after
 * a card has already gone through on a previous attempt.
 */
export async function finishSponsoredTopUp(outcome: "done" | "cancelled", state: string): Promise<void> {
  const pending = readPendingTopUp();
  if (!pending || pending.state !== state) {
    console.warn("[sponsored] a top-up came back that this tab did not start; ignoring it");
    return;
  }
  try {
    sessionStorage.removeItem(SPONSORED_TOPUP_KEY);
  } catch {
    /* a browser that will not forget it re-reads one balance too many, and nothing worse */
  }
  stopTopUpWatch();
  // BACK WHERE THEY WERE. `stripReturn` has already put `/app` in the address bar; this is the store
  // that decides which pane is on screen, and the composer is where the balance is drawn.
  showThread();
  if (outcome === "cancelled") {
    await refreshSponsoredMe();
    return;
  }
  await watchTopUpBalance(pending.beforeCents);
}

/**
 * Ask `/me` on the schedule above until the balance has moved, then say so once.
 *
 * `beforeCents` NULL is read as "nothing was known", and then any balance at all is movement: a
 * person whose first ever top-up this is had no number to compare against, and waiting fifteen
 * seconds to tell them so would be the flow being pedantic about its own bookkeeping.
 */
async function watchTopUpBalance(beforeCents: number | null): Promise<void> {
  const moved = (): boolean => {
    const now = paid.value?.balanceCents;
    if (now === null || now === undefined) return false;
    return beforeCents === null ? now > 0 : now !== beforeCents;
  };
  const waits = topUpWaits();
  for (const [index, wait] of waits.entries()) {
    if (wait > 0) await sleep(wait);
    if (moved()) break;
    await refreshSponsoredMe();
    if (moved()) break;
    if (index === waits.length - 1) {
      // Paid, and the webhook has not landed yet. It is not an error and it is not a number to
      // invent, so it is the one sentence that is true of it.
      notice.value = t("Your tokens are on their way.");
      return;
    }
  }
  // THE MONEY IS IN, and the pool cannot have refused the last turn for want of it any more. The
  // shortage line goes with the same press that fixed it, rather than waiting for a turn to prove it.
  if ((paid.value?.balanceCents ?? 0) > 0) refusal.value = null;
  notice.value = t("Your balance is updated: {amount}", { amount: paidAmount() });
}

/** The balance as the card would print it, in the pool's own unit, or the bare number. */
function paidAmount(): string {
  const cents = paid.value?.balanceCents ?? 0;
  const currency = allowanceCurrency(allowance.value?.unit);
  return (currency ? money(cents, currency) : null) ?? String(cents);
}

/** A timer that a test with fake timers can drive, and the only wait on this road. */
function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => {
    const timer = setTimeout(resolve, ms);
    topUpTimers.push(timer);
  });
}

/** Take the `code` and `state` out of the address bar, leaving the app's own path. */
function stripReturn(): void {
  if (typeof window === "undefined" || typeof location === "undefined") return;
  try {
    const clean = new URL(window.location.href);
    for (const key of ["code", "state", "error", "error_description"]) clean.searchParams.delete(key);
    clean.pathname = "/app";
    window.history.replaceState(window.history.state, "", clean);
  } catch {
    /* an address bar that will not be rewritten is cosmetic; the code is already spent */
  }
}

/**
 * WHO THIS IS, WHAT IS LEFT, AND WHO PAID LAST — `GET /api/people/me`, the card's whole body.
 *
 * A refusal is reported and changes nothing that was already read: a network that dropped has not
 * told this browser that the allowance is gone, and a card that emptied itself on a 503 would be
 * inventing the worse of the two facts.
 */
export async function refreshSponsoredMe(): Promise<void> {
  const token = await loadSponsoredToken();
  if (!token) return;
  reading.value = true;
  try {
    const me = await fetchSponsoredMe(sponsoredOrigin(), token);
    if (me.person) person.value = me.person;
    if (me.allowance) allowance.value = me.allowance;
    lastSponsor.value = me.lastSponsor;
    if (me.paid) paid.value = me.paid;
    if (me.app) app.value = me.app;
    if (me.pool) pool.value = me.pool;
  } catch (err) {
    say(err);
    // A 401 is the ONE refusal that means the token itself is over. These tokens last thirty days
    // and are not refreshable — the way back is the same sign-in — so the honest thing is to stop
    // holding one that opens nothing, which turns the tile back into its sign-in button instead of
    // leaving somebody looking at a name and an allowance that no longer exist.
    if (err instanceof SponsoredApiError && err.status === 401) await forgetExpiredSponsored();
  } finally {
    reading.value = false;
  }
}

/**
 * AN ANSWER JUST ARRIVED, AND IT SAID WHAT IS LEFT.
 *
 * NO REQUEST IS MADE FOR A COMPLETE ANSWER, which is the whole point of the pool publishing the
 * figures on the spend: a `/me` after every sentence would be one request per message, and the
 * number it came back with would already be a message behind. So the headers are written straight
 * into the same refs `/me` writes, and the card, the tile and the composer repaint off them.
 *
 * `/me` IS ASKED FOR EXACTLY ONE REASON: a figure that was not in the headers. An older pool, a
 * proxy that strips what it does not know, a turn that spent nothing, all of them arrive here with
 * nothing to write, and the honest way to learn what is left then is to ask. It is the fallback and
 * never the road: a browser whose answers carry their balance never calls it at all.
 *
 * WHAT IS MERGED AND WHAT IS LEFT ALONE. The allowance's UNIT is the pool's own word for its money
 * and the headers do not carry it (they count cents and do not say whose), so the unit already read
 * is kept and a browser that has never read one asks `/me` for it, rather than this app deciding
 * that cents means dollars, which is the hardcoded business model the house rule forbids. The paid
 * balance is written only when the header was there, because that header is present only where the
 * app allows people to spend their own tokens: its absence is the app's answer about itself, and
 * `/me`'s `paid.allowed` is what settles it.
 */
export function noteSponsoredAnswer(balance: SponsoredBalance | null): void {
  if (!held.value) return;
  if (balance) {
    lastPaidBy.value = balance.paidBy;
    // WHAT AUTO BECAME. Only written when the answer named a model: a pool that sends no such header
    // has not stopped using the one it used last time, it has simply not said, and forgetting the
    // name on every unheadered answer would make the tile line flicker between two truths.
    if (balance.model) lastModel.value = balance.model;
    if (balance.sponsor) lastSponsor.value = { name: balance.sponsor.name, url: balance.sponsor.url ?? null };
    if (balance.paidCents !== null) paid.value = { allowed: true, balanceCents: balance.paidCents };
    if (balance.remainingCents !== null || balance.budgetCents !== null || balance.resetsAt) {
      const before = allowance.value;
      allowance.value = {
        unit: before?.unit ?? null,
        remainingCents: balance.remainingCents ?? before?.remainingCents ?? null,
        budgetCents: balance.budgetCents ?? before?.budgetCents ?? null,
        // What has been spent is a fact the headers do not send, and last week's figure is not it.
        usedCents: null,
        resetsAt: balance.resetsAt ?? before?.resetsAt ?? null,
        week: before?.week ?? null,
      };
    }
  }
  if (needsMe(balance)) void refreshSponsoredMe();
}

/** Is there still a figure this answer did not carry? Then, and only then, `/me` is asked. */
function needsMe(balance: SponsoredBalance | null): boolean {
  if (!balance) return true;
  if (balance.remainingCents === null) return true;
  // The unit is the pool's word for its money and no header carries it: without one, the numbers
  // above have nothing to be drawn in.
  return !allowance.value?.unit;
}

/** Told by `lib/sponsored-balance.ts` on every sponsored answer. Registered once, for this tab. */
onSponsoredBalance(noteSponsoredAnswer);

/**
 * THE POOL REFUSED A SPEND, kept, and `/me` asked once so the tile's numbers are the true ones.
 *
 * The re-read is the point of doing this in the store rather than in a component. A shortage is
 * exactly the moment somebody looks at the tile, and the figures on it are from before the turn that
 * was refused; worse, WHICH SENTENCE is true (`sponsoredShortage`) turns on `paid.allowed`, which a
 * browser that has only ever been paid for by the pool may never have read. So one `/me`, after a
 * shortage and after nothing else: a refusal that is not one is a dead token or a bad request, and
 * neither is answered by asking the site about somebody's allowance.
 *
 * `null`, an answer the pool paid for, clears it, which is how the tile stops saying that the
 * money ran out once the person has topped up or the week has turned.
 */
export function noteSponsoredRefusal(next: SponsoredRefusal | null): void {
  if (!held.value) return;
  refusal.value = next;
  if (isSponsoredShortage(next)) {
    void refreshSponsoredMe();
    return;
  }
  if (next?.status === 403 && next.code === MODEL_NOT_ALLOWED_CODE) void switchOffRefusedModel();
}

/**
 * THE APP NO LONGER APPROVES THE MODEL THIS BROWSER WAS WRITING WITH, answered in three moves and
 * a sentence (2026-09-19).
 *
 * An app's model policy is edited on sponsoredtokens.com and this browser is not told: the first
 * news of it is a `403 app_model_not_allowed` in the middle of somebody's sentence. What is wrong is
 * a settings row, not a credential and not an allowance, so:
 *
 *   1. THE LIST IS RE-READ, once, past the cache. `sponsoredCatalog` memoises per token precisely so
 *      that a tile opened twice is one fetch, and this is the one moment that memo is known to be
 *      stale, so it is dropped rather than worked around.
 *   2. THE CHOICE MOVES to the app's own auto rule where it published one, and to the first row it
 *      still lists where it did not. `sponsoredDefaultModel` is the same order, and this is that
 *      decision made a beat later for the browser that had already sent the sentence.
 *   3. AND NOTHING IS RE-SENT. The turn failed and stays failed, with the pool's own paragraph on it
 *      (`lib/brains.ts` keeps this code's words). A browser that quietly re-asked would spend
 *      somebody's allowance on a message they might not want twice, and would hide a change to the
 *      app they are using. The news is a NOTICE and not the shortage line, because nothing ran out.
 *
 * ONE RE-READ AT A TIME. A refused turn can report more than once (a stream that failed on its first
 * chunk, a retry above this layer), and two of these at once would be two fetches racing to write
 * one settings row.
 */
let switching = false;
async function switchOffRefusedModel(): Promise<void> {
  if (switching) return;
  switching = true;
  try {
    const before = sponsoredModel.value;
    const wasLabel = models.value.find((m) => m.id === before)?.label || stripSponsoredPrefix(before);
    resetSponsoredCatalog();
    await refreshSponsoredModels();
    const next = sponsoredAutoRow(models.value) ?? models.value[0];
    // A pool that still lists the refused row has not told this browser anything it can act on, so
    // nothing is moved and nothing is claimed: the turn's own sentence is the honest news.
    if (!next || next.id === before) return;
    if (!(await chooseSponsoredModel(next.id))) return;
    notice.value = t("{model} is not on this app's list any more, switched to {next}.", {
      model: wasLabel,
      // The picker's sentence is too long for a line of news, and `Auto` is what the tile will say.
      next: isSponsoredAutoRow(next) ? t("Auto") : next.label,
    });
  } finally {
    switching = false;
  }
}

/** Told by `lib/sponsored-refusal.ts` on every sponsored answer, refused or not. Once, for this tab. */
onSponsoredRefusal(noteSponsoredRefusal);

/**
 * THE MODELS THE POOL WILL ANSWER THIS PERSON ON.
 *
 * `lib/sponsored-models.ts` caches per token, so this is one fetch after a sign-in and nothing at
 * all on the calls that follow it — which is what lets the tile ask on every open. A read that
 * answered nothing leaves the list exactly as it was: a pool that could not be reached has not
 * stopped serving the rows it served a minute ago.
 */
export async function refreshSponsoredModels(): Promise<void> {
  const token = await loadSponsoredToken();
  if (!token) return;
  const rows = await sponsoredCatalog(sponsoredOrigin(), token);
  if (rows.length) models.value = rows;
}

/**
 * Write with a different row of the pool's (the tile's list).
 *
 * It answers false rather than throwing, for `chooseOverblastModel`'s reason: the tile draws
 * `sponsoredError`, and a "saved" line over a write that failed is the one outcome worth a branch.
 */
export async function chooseSponsoredModel(id: string): Promise<boolean> {
  const next = id.trim();
  // WHAT IS ALREADY STORED, and not what is currently in force. They part company exactly when it
  // matters: a row this browser only FALLS BACK to (the app dropped the stored one, so the computed
  // above already answers the new default) is a settings row that still names a model the app
  // refuses, and a guard on the computed would skip the write that fixes it.
  if (!next || next === settings.value.sponsored?.model) return false;
  failure.value = null;
  try {
    await saveSponsoredModel(next);
    // The model that wrote the last answer was the OLD row's, so it says nothing about this one.
    // It matters on the auto line, where a stale name would credit the app's rule with a choice
    // somebody has just taken away from it.
    lastModel.value = null;
    return true;
  } catch (err) {
    say(err);
    return false;
  }
}

/**
 * ── MAY THE LINE UNDER THE LAST ANSWER TURN? (2026-09-19) ──────────────────────────────────────
 *
 */
export const sponsoredRotate = computed(() => settings.value.sponsored?.rotate !== false);

/**
 * The switch, written. False rather than a throw, for `chooseSponsoredModel`'s reason: the tile
 * draws `sponsoredError`, and a switch that flipped back is the whole of the news.
 */
export async function chooseSponsoredRotate(on: boolean): Promise<boolean> {
  if (on === sponsoredRotate.value) return false;
  failure.value = null;
  try {
    await saveSponsoredRotate(on);
    return true;
  } catch (err) {
    say(err);
    return false;
  }
}

/**
 * THE TOKEN IS OVER: unseal it and drop the row, and do not go and revoke it.
 *
 * `disconnectSponsored` is a person giving a live token back and says so at the site; this is a
 * token the site has already refused, and a `DELETE` on it would be one more call to be answered
 * 401 by. Everything read about that person goes with it, because it was read with the credential
 * that just stopped working.
 */
export async function forgetExpiredSponsored(): Promise<void> {
  const owned = agent.value;
  await owned?.vault.remove(SPONSORED_TOKEN_SECRET).catch(() => {
    /* a shut vault, or nothing sealed: the memory half below is what this tab runs on */
  });
  await forgetSponsoredPerson().catch(() => {
    /* the row is gone already; the token above is the part that spends */
  });
  held.value = null;
  readVault = false;
  person.value = null;
  allowance.value = null;
  lastSponsor.value = null;
  paid.value = null;
  app.value = null;
  lastPaidBy.value = null;
  lastModel.value = null;
  pool.value = null;
  models.value = [];
  refusal.value = null;
  notice.value = null;
  // The next person reads their own catalogue: these rows were resolved for a caller who is gone.
  resetSponsoredCatalog();
}

/**
 * THE VAULT JUST OPENED WITH A TOKEN IN HAND, so finish what it was in the way of.
 *
 * The same shape as `continueAfterVault` in the activation: seal what is held, then do the one thing
 * the person was reaching for, which here is the brain becoming the chosen one. Nothing is decided
 * here that the redemption did not already decide.
 */
export async function continueSponsoredAfterVault(): Promise<boolean> {
  if (!held.value) return false;
  failure.value = null;
  try {
    await sealHeldSponsoredToken();
    await refreshSponsoredModels();
    await chooseBrain("sponsored");
    return true;
  } catch (err) {
    say(err);
    return false;
  }
}

/**
 * DISCONNECT: give the token back at the site, then forget it here.
 *
 * The local half happens WHATEVER the site says, the rule every other disconnect in this app keeps:
 * the person pressed it, and a token this browser has thrown away and unsealed is one it cannot
 * spend whether or not the revoke landed. Every step is attempted even if an earlier one failed, so
 * a half-forgotten credential is never the state somebody is left in.
 */
export async function disconnectSponsored(): Promise<void> {
  failure.value = null;
  const token = await loadSponsoredToken().catch(() => null);
  if (token) {
    await revokeSponsoredToken(sponsoredOrigin(), token).catch(() => {
      /* revoked already, or unreachable; either way this browser is done with it */
    });
  }
  const owned = agent.value;
  await owned?.vault.remove(SPONSORED_TOKEN_SECRET).catch(() => {
    /* nothing sealed, or a shut vault: the settings half below is what a brain runs on */
  });
  await forgetSponsoredPerson().catch(() => {
    /* the row is gone or was never written; the token above is the part that spends */
  });
  held.value = null;
  readVault = false;
  person.value = null;
  allowance.value = null;
  lastSponsor.value = null;
  paid.value = null;
  app.value = null;
  lastPaidBy.value = null;
  lastModel.value = null;
  pool.value = null;
  models.value = [];
  refusal.value = null;
  notice.value = null;
  // The next person reads their own catalogue: these rows were resolved for a caller who is gone.
  resetSponsoredCatalog();
}

/** How long a started sign-in is worth resuming. Re-exported so one window is quoted in one place. */
export const SPONSORED_PENDING_MS = CONNECT_PENDING_MS;

/** Test seam: the module as a browser that has never signed in. */
export function resetSponsoredAccount(): void {
  stopTopUpWatch();
  held.value = null;
  vaultOpen.value = false;
  readVault = false;
  person.value = null;
  allowance.value = null;
  lastSponsor.value = null;
  paid.value = null;
  app.value = null;
  lastPaidBy.value = null;
  lastModel.value = null;
  pool.value = null;
  models.value = [];
  refusal.value = null;
  notice.value = null;
  resetSponsoredCatalog();
  busy.value = false;
  reading.value = false;
  failure.value = null;
}
