/**
 * THE FOUR PEOPLE-DOORS OF SPONSOREDTOKENS, and the shapes they answer with.
 *
 * `lib/overblast-api.ts` is the model, down to the reason the readers are exported separately: every
 * response goes through a `read…` that takes `unknown` and answers a narrow type, so a site that
 * grows a field, drops one or answers a 503 naming a missing binding can never become an
 * `undefined.toFixed` on somebody's screen — and the shapes are pinned by a test with no fetch in it.
 *
 *   POST   /api/people/connect/token   the authorization code, traded for this person's token
 *   GET    /api/people/me              who they are, what is left, who paid last, the pool
 *   DELETE /api/people/token           give the token back
 *
 * (The fourth door is the spend itself, `POST /api/v1/chat/completions`, and it is not here: it is
 * the TRANSPORT's, in `@00/agent-models`, because the brain dials it and this app never does.)
 *
 * ── EVERY FIELD IS OPTIONAL-TOLERANT, ON PURPOSE ───────────────────────────────────────────────
 *
 * The person half of that site is being built in parallel with this one. A field that is not there
 * yet reads as null and the screen simply leaves that line out; a field that arrives later starts
 * being drawn with no change here. Nothing is defaulted to a NUMBER — an allowance this app invented
 * would be a promise about somebody else's pool, and the house rule against hardcoded business
 * models is exactly about that (`docs/…/no-hardcoded-business-models`): the unit, the amount and the
 * reset are the pool's to say, and this side renders what came back.
 */
import { t } from "../i18n/i18n.js";
import { money } from "./overblast-api.js";

/** A refusal from the site, with the status and the code it named, so a screen can say which. */
export class SponsoredApiError extends Error {
  readonly status: number;
  readonly code: string | null;
  constructor(message: string, status: number, code: string | null) {
    super(message);
    this.name = "SponsoredApiError";
    this.status = status;
    this.code = code;
  }
}

export interface SponsoredCallOptions {
  method?: "GET" | "POST" | "DELETE";
  /** `Authorization: Bearer …` — the person's own `sk-st-p-…` on the two calls that carry one. */
  bearer?: string;
  body?: unknown;
}

/** One call, and the one place the JSON headers are spelled. DELETE carries no body and no type. */
export async function personCall(origin: string, path: string, options: SponsoredCallOptions = {}): Promise<unknown> {
  if (!origin) throw new SponsoredApiError("This build has no sponsored tokens site to talk to.", 0, "no_origin");
  const headers: Record<string, string> = { accept: "application/json" };
  if (options.bearer) headers.authorization = `Bearer ${options.bearer}`;
  if (options.body !== undefined) headers["content-type"] = "application/json";
  const res = await fetch(`${origin}${path}`, {
    method: options.method ?? "GET",
    headers,
    ...(options.body === undefined ? {} : { body: JSON.stringify(options.body) }),
  });
  const text = await res.text().catch(() => "");
  let parsed: unknown = null;
  try {
    parsed = text ? JSON.parse(text) : null;
  } catch {
    parsed = null;
  }
  if (!res.ok) {
    const o = (parsed ?? {}) as Record<string, unknown>;
    const message = typeof o.error === "string" && o.error ? o.error : `sponsoredtokens answered ${res.status}`;
    const code = typeof o.code === "string" && o.code ? o.code : null;
    throw new SponsoredApiError(message, res.status, code);
  }
  return parsed;
}

function str(value: unknown): string {
  return typeof value === "string" ? value : "";
}

function num(value: unknown): number | null {
  return typeof value === "number" && Number.isFinite(value) ? value : null;
}

// ── The shapes ────────────────────────────────────────────────────────────────────────────────────

/** Who is signed in. The id is never drawn; the display name is the whole reason `/me` is read. */
export interface SponsoredPerson {
  id: string;
  displayName: string | null;
}

/**
 * WHAT IS LEFT, IN THE POOL'S OWN UNIT.
 *
 * The pool counts in `usd_cents` today and says so in `unit` — a weekly budget, what has been spent
 * of it, and when it comes back. `unit` is a WORD FROM THE SITE and is deliberately not translated
 * here: this app does not know the pool's vocabulary and must not invent one, which is why
 * `allowanceLine` has holes in it rather than a noun. A unit that is a cents unit is formatted as
 * money by `allowanceCurrency`; anything else is drawn as the number and the word, untouched, so a
 * pool that starts counting answers instead of money needs no change on this side.
 *
 * `remaining` and `limit` are read as fallbacks for the same two facts, because that is how a pool
 * counting something other than money would spell them.
 */
export interface SponsoredAllowance {
  unit: string | null;
  remainingCents: number | null;
  budgetCents: number | null;
  usedCents: number | null;
  /** ISO, when the pool says the budget comes back. */
  resetsAt: string | null;
  /** The week this budget belongs to, as the pool labels it. Carried, drawn nowhere yet. */
  week: string | null;
}

/**
 * THE PERSON'S OWN PAID BALANCE, and whether this app lets them spend it at all.
 *
 * Two facts and not one, because they fail apart: an app that does not allow it answers
 * `allowed: false` and there is no line to draw, and an app that does allow it can still answer a
 * balance of null (never topped up, or not read). `allowed` is the gate the buy link hangs off, and
 * a balance with no `allowed` beside it is not a reason to offer somebody a shop.
 */
export interface SponsoredPaid {
  allowed: boolean;
  balanceCents: number | null;
}

/**
 * WHICH APP THIS TOKEN IS SPENDING THROUGH, as the site names it.
 *
 * `paysExtras` is the app paying for answers beyond the pool's allowance, the fact behind the
 * "paid by <app>" line. The name is the site's own, never one this build spells: the Mini is
 * `app_00mini` over there and what that app is CALLED is the site's to say.
 */
export interface SponsoredApp {
  id: string;
  name: string | null;
  paysExtras: boolean;
}

/** Who paid for the last answer, as the site reports them. `url` is where the name links. */
export interface SponsoredSponsor {
  name: string;
  url: string | null;
}

/** What is left in the public pool as a whole. Drawn nowhere yet; read because `/me` sends it. */
export interface SponsoredPool {
  remainingCents: number | null;
}

/** The token the redemption answers with, and who it belongs to. */
export interface SponsoredSession {
  personToken: string;
  /** ISO, when the site says when it stops working. Null when it does not say. */
  expiresAt: string | null;
  person: SponsoredPerson;
  allowance: SponsoredAllowance | null;
}

/** Everything `GET /api/people/me` says. Each half is null when that half was not answered. */
export interface SponsoredMe {
  person: SponsoredPerson | null;
  allowance: SponsoredAllowance | null;
  lastSponsor: SponsoredSponsor | null;
  pool: SponsoredPool | null;
  /** The person's own paid balance, and whether this app allows one (additive, 2026-09-18). */
  paid: SponsoredPaid | null;
  /** The app the token spends through, and whether it pays for extras (additive, 2026-09-18). */
  app: SponsoredApp | null;
}

// ── The readers ───────────────────────────────────────────────────────────────────────────────────

export function readPerson(body: unknown): SponsoredPerson | null {
  const o = (body ?? {}) as Record<string, unknown>;
  const id = str(o.id);
  const displayName = str(o.displayName).trim();
  if (!id && !displayName) return null;
  return { id, displayName: displayName || null };
}

/**
 * The allowance, or null when the site sent nothing worth drawing.
 *
 * An object with a `resetsAt` and no amount is still an allowance — "comes back on Tuesday" is a
 * fact — but an object with none of the four fields is not, and a card that drew it would show an
 * empty line under somebody's name.
 */
export function readAllowance(body: unknown): SponsoredAllowance | null {
  if (!body || typeof body !== "object") return null;
  const o = body as Record<string, unknown>;
  const allowance: SponsoredAllowance = {
    unit: str(o.unit).trim() || null,
    remainingCents: num(o.remainingCents) ?? num(o.remaining),
    budgetCents: num(o.budgetCents) ?? num(o.limit),
    usedCents: num(o.usedCents),
    resetsAt: str(o.resetsAt) || null,
    week: str(o.week) || null,
  };
  const empty =
    allowance.remainingCents === null &&
    allowance.budgetCents === null &&
    allowance.usedCents === null &&
    allowance.unit === null &&
    !allowance.resetsAt;
  return empty ? null : allowance;
}

/** The sponsor, or null. A sponsor with no name is nobody, whatever else came with it. */
export function readSponsor(body: unknown): SponsoredSponsor | null {
  if (!body || typeof body !== "object") return null;
  const o = body as Record<string, unknown>;
  const name = str(o.name).trim();
  if (!name) return null;
  const url = str(o.url).trim();
  // Only a link a browser will open, the rule `parseSponsorFooter` keeps on the other side.
  return { name, url: /^https?:\/\//i.test(url) ? url : null };
}

/**
 * The paid half, or null when the site said nothing about it.
 *
 * `allowed` is read strictly, the boolean `true` and nothing else, because this is a door onto
 * somebody's money: a site that answers `"maybe"` has not allowed anything, and a truthy string
 * would open a shop the app never offered. A balance with no `allowed` is still read, so a screen
 * can show what somebody has without being told they may spend it here.
 */
export function readPaid(body: unknown): SponsoredPaid | null {
  if (!body || typeof body !== "object") return null;
  const o = body as Record<string, unknown>;
  const balanceCents = num(o.balanceCents) ?? num(o.balance);
  const allowed = o.allowed === true;
  if (!allowed && balanceCents === null) return null;
  return { allowed, balanceCents };
}

/** The app, or null. An app with no id is nobody, whatever else came with it. */
export function readApp(body: unknown): SponsoredApp | null {
  if (!body || typeof body !== "object") return null;
  const o = body as Record<string, unknown>;
  const id = str(o.id).trim();
  const name = str(o.name).trim();
  if (!id && !name) return null;
  return { id, name: name || null, paysExtras: o.paysExtras === true };
}

export function readPool(body: unknown): SponsoredPool | null {
  if (!body || typeof body !== "object") return null;
  const remainingCents = num((body as Record<string, unknown>).remainingCents);
  return remainingCents === null ? null : { remainingCents };
}

/**
 * The redemption's answer.
 *
 * THE TOKEN'S SHAPE IS NOT CHECKED HERE, and that is deliberate where the Overblast reader does
 * check for `obs_`. That one guards a paste box a person can put the wrong secret into; this token
 * never touches a keyboard — it arrives from one door, in one field, and the only thing this side
 * can honestly say about it is whether it is there. `sk-st-p-<12>.<43>` is its shape today, thirty
 * days long and not refreshable, and a build that pinned that spelling would be the thing to fix on
 * the day the site lengthens it.
 */
export function readSponsoredSession(body: unknown): SponsoredSession {
  const o = (body ?? {}) as Record<string, unknown>;
  const personToken = str(o.personToken).trim();
  if (!personToken) {
    throw new SponsoredApiError("That sign-in did not come back with a token.", 200, "no_token");
  }
  return {
    personToken,
    expiresAt: str(o.expiresAt) || null,
    person: readPerson(o.person) ?? { id: "", displayName: null },
    allowance: readAllowance(o.allowance),
  };
}

export function readSponsoredMe(body: unknown): SponsoredMe {
  const o = (body ?? {}) as Record<string, unknown>;
  return {
    person: readPerson(o.person),
    allowance: readAllowance(o.allowance),
    lastSponsor: readSponsor(o.lastSponsor),
    pool: readPool(o.pool),
    paid: readPaid(o.paid),
    app: readApp(o.app),
  };
}

// ── The calls ─────────────────────────────────────────────────────────────────────────────────────

export const PERSON_TOKEN_PATH = "/api/people/connect/token";
export const PERSON_ME_PATH = "/api/people/me";
export const PERSON_REVOKE_PATH = "/api/people/token";

export async function redeemSponsoredCode(
  origin: string,
  input: { clientId: string; code: string; codeVerifier: string; redirectUri: string },
): Promise<SponsoredSession> {
  // The wire spells the verifier and the redirect in snake_case, which is PKCE's own spelling and
  // the site's; the camelCase above is this app's. One translation, here, rather than snake_case
  // leaking through every caller.
  const body = {
    code: input.code,
    code_verifier: input.codeVerifier,
    client_id: input.clientId,
    redirect_uri: input.redirectUri,
  };
  return readSponsoredSession(await personCall(origin, PERSON_TOKEN_PATH, { method: "POST", body }));
}

export async function fetchSponsoredMe(origin: string, personToken: string): Promise<SponsoredMe> {
  return readSponsoredMe(await personCall(origin, PERSON_ME_PATH, { bearer: personToken }));
}

/** Give the token back. The caller forgets it locally whatever this answers. */
export async function revokeSponsoredToken(origin: string, personToken: string): Promise<void> {
  await personCall(origin, PERSON_REVOKE_PATH, { method: "DELETE", bearer: personToken });
}

// ── What the card draws ───────────────────────────────────────────────────────────────────────────

/**
 * IS THIS UNIT MONEY, AND IN WHICH CURRENCY? `usd_cents` → `usd`, and nothing else is money.
 *
 * The suffix is the whole rule, so a pool that starts counting `eur_cents` is formatted correctly
 * with no change here, and one that counts `answers` is not mistaken for a currency and shown as
 * `$12.00`. `Intl` is what refuses an unknown code, inside `money`.
 */
export function allowanceCurrency(unit: string | null | undefined): string | null {
  const value = (unit ?? "").trim().toLowerCase();
  if (!value.endsWith("_cents")) return null;
  const code = value.slice(0, -"_cents".length);
  return /^[a-z]{3}$/.test(code) ? code : null;
}

/**
 * "$3.40 of $5.00 left this week" — what is left, of what, in the pool's own unit.
 *
 * Both halves are values in holes rather than words in the key, for the reason the shape above
 * gives: this app does not know the pool's vocabulary and it does not name its currency. The shorter
 * sentence is for a pool that reports what is left and not what the budget was, and null is for one
 * that reported neither — a pool that has said only when it resets, whose reset line then stands
 * alone. NO NUMBER IS INVENTED anywhere on this road: a missing figure is a missing line.
 */
export function allowanceLine(allowance: SponsoredAllowance | null): string | null {
  const remaining = allowance?.remainingCents;
  if (remaining === null || remaining === undefined) return null;
  const currency = allowanceCurrency(allowance?.unit);
  const asMoney = (cents: number): string | null => (currency ? money(cents, currency) : null);
  const budget = allowance?.budgetCents;
  const left = asMoney(remaining) ?? (allowance?.unit ? `${remaining} ${allowance.unit}` : String(remaining));
  if (budget !== null && budget !== undefined && budget > 0) {
    const whole = asMoney(budget) ?? String(budget);
    return t("{remaining} of {budget} left this week", { remaining: left, budget: whole });
  }
  return t("{amount} left", { amount: left });
}

/**
 * "Resets 21 Sept, 09:00" — when the week's budget comes back, in this browser's own locale.
 *
 * Null for a missing or unparsable stamp, because a card that printed `Invalid Date` under somebody's
 * name would be worse than one that says nothing about when their allowance returns.
 */
export function allowanceResetLine(allowance: SponsoredAllowance | null): string | null {
  const raw = allowance?.resetsAt;
  if (!raw) return null;
  const at = new Date(raw);
  if (Number.isNaN(at.getTime())) return null;
  return t("Resets {when}", { when: at.toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" }) });
}

/**
 * "Your own tokens: $12.00", what the PERSON has of their own, beside what the pool allows them.
 *
 * Two things gate it, and both are the site's word rather than this app's: the app has to allow
 * people to spend their own tokens at all (`paid.allowed`), and there has to be a balance to name.
 * The currency comes from the ALLOWANCE's unit for the reason `allowanceLine` gives, the pool names
 * its own money, and the balance headers count cents without saying whose, so a pool whose unit has
 * not been read yet prints the bare number rather than a dollar sign it made up.
 */
export function paidBalanceLine(paid: SponsoredPaid | null, allowance: SponsoredAllowance | null): string | null {
  if (!paid?.allowed) return null;
  const cents = paid.balanceCents;
  if (cents === null || cents === undefined) return null;
  const currency = allowanceCurrency(allowance?.unit);
  const amount = (currency ? money(cents, currency) : null) ?? String(cents);
  return t("Your own tokens: {amount}", { amount });
}

/**
 * WHICH PURSE PAID FOR THE LAST ANSWER, in one sentence.
 *
 * Three states and three sentences, because they are three different pieces of news: the pool paid
 * and its sponsor is named, the APP paid because the person is past their allowance, or the person
 * paid out of their own balance. A purse nobody named falls back to the sponsor line, which is what
 * every sponsored answer said before this existed.
 *
 * NOTHING IS INVENTED: an `app` turn whose app nobody named falls back to the sponsor's name, and a
 * pool turn with no sponsor at all is no line rather than a sentence with a hole in it.
 */
export function paidByLine(
  paidBy: "pool" | "app" | "person" | null,
  names: { sponsor?: string | null; app?: string | null },
): string | null {
  if (paidBy === "person") return t("paid from your own tokens");
  const app = names.app?.trim() || names.sponsor?.trim();
  if (paidBy === "app") return app ? t("this answer was paid by {app}", { app }) : null;
  const sponsor = names.sponsor?.trim();
  return sponsor ? t("sponsored by {name}", { name: sponsor }) : null;
}
