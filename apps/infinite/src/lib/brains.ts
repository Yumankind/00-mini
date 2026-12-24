/**
 * The house rule about business models applies (`docs/…/no-hardcoded-business-models`): nothing here
 * names a price, a tier or a plan. Those come from the worker when a peer is actually reached for.
 */

import { t } from "../i18n/i18n.js";

export type BrainId = "local" | "sponsored" | "overblast" | "byok" | "remote";

export interface BrainPeer {
  id: BrainId;
  /**
   * `4` is NOT a fifth rung of the free-to-paid ladder the first four make: `remote` is off the
   * ladder altogether — it asks for no key, no account and no money, only a Mac the person already
   * owns and is already sitting in front of sometimes. It is last because it is the newest road and
   * because `auto` walks this order, not because it costs the most.
   */
  level: 0 | 1 | 2 | 3 | 4;
  label: string;
  /** One line of what it is. */
  blurb: string;
  /** One line of what it asks for, in the person's words. */
  needs: string;
  /** False for `local` only: the offline reducer greys the rest. */
  remote: boolean;
}

export const BRAIN_PEERS: BrainPeer[] = [
  {
    id: "local",
    level: 0,
    label: "Local AI",
    blurb: "A small model in this browser, on your own GPU. Private and offline.",
    needs: "Nothing — a one-time download.",
    remote: false,
  },
  {
    id: "sponsored",
    level: 1,
    label: "Sponsored",
    blurb: "Answers paid for by the sponsored pool, with a sponsor line under them.",
    needs: "A sign-in on sponsoredtokens.com, then the pool's own allowance.",
    remote: true,
  },
  {
    id: "overblast",
    level: 2,
    label: "Overblast",
    blurb: "Your workspace's credits and channels, as a brain for this browser.",
    needs: "Sign in to your 00 workspace; this browser gets its own revocable token.",
    remote: true,
  },
  {
    id: "byok",
    level: 3,
    label: "Your own key",
    blurb: "OpenAI, Anthropic, OpenRouter or any OpenAI-compatible endpoint.",
    needs: "The key, sealed in your vault.",
    remote: true,
  },
  {
    id: "remote",
    level: 4,
    label: "Your Mac",
    blurb: "Your Mac's agent thinks, with whatever brain it runs — Claude Code, Codex, its own key.",
    needs: "00 running on your Mac, and this browser admitted there.",
    remote: true,
  },
];

export function peer(id: BrainId): BrainPeer {
  const found = BRAIN_PEERS.find((p) => p.id === id);
  if (!found) throw new Error(`unknown brain ${id}`);
  return found;
}

/** A provider id from the contract (`byok:openai`) back to the card it belongs to. */
export function peerIdForProvider(providerId: string): BrainId | null {
  if (providerId.startsWith("byok:")) return "byok";
  // One Mac, one provider id — the contract's `remote-mac`, the card's `remote`.
  if (providerId === "remote-mac") return "remote";
  if (providerId === "local" || providerId === "sponsored" || providerId === "overblast") return providerId;
  return null;
}

/**
 * The vendors the BYOK card offers, as labels only. The BASE URLS are deliberately not here:
 * `@00/agent-models` already owns them (`BYOK_BASE_URLS`), and two copies of an endpoint is a way to
 * ship a stale one. `custom` is last, and is why this is not a closed set.
 */
export const BYOK_VENDORS = [
  { id: "openai", label: "OpenAI" },
  { id: "anthropic", label: "Anthropic" },
  { id: "openrouter", label: "OpenRouter" },
  { id: "custom", label: "Custom (OpenAI-compatible)" },
] as const;

export function byokProviderId(vendor: string): string {
  return `byok:${vendor}`;
}

/** The vault name a BYOK key is stored under — names are visible, values are sealed. */
export function byokSecretName(vendor: string): string {
  return `byok.${vendor}.apiKey`;
}

export function byokProblem(vendor: string, key: string, baseUrl: string): string | null {
  if (!vendor) return "Pick a vendor.";
  if (!key.trim()) return "Paste the key.";
  if (vendor === "custom" && !/^https:\/\/.+/.test(baseUrl.trim())) {
    return "A custom endpoint needs an https base URL.";
  }
  return null;
}

/** Overblast device tokens are `sk-obd`; anything else pasted in that field is a different secret. */
export function overblastTokenProblem(token: string): string | null {
  const t = token.trim();
  if (!t) return "Paste or mint a token first.";
  if (!t.startsWith("sk-obd")) return "An Overblast device token starts with sk-obd.";
  if (t.length < 16) return "That token looks truncated.";
  return null;
}

/**
 * A BROWSER THAT WAS NEVER ALLOWED TO ASK, said in words a person can act on.
 *
 * `http/cors.ts` in the worker allows PATH FAMILIES, and the credit-spending proxy is on none of
 * them: the four families that answer this origin are `/v1`, `/auth`, `/api/account` and
 * `/api/computers`, which is the whole activation, and `…/ai/…` is not among them. So a Mini that has just activated its brain perfectly can still be refused by its own
 * browser the first time it asks a question.
 *
 * What that looks like in a `catch` is a bare `TypeError`: "Failed to fetch" in Chrome, "Load
 * failed" in Safari, "NetworkError when attempting to fetch resource" in Firefox. None of them says
 * CORS, because the page is not allowed to know. Reported as they arrive, they read as "your
 * internet is broken", which sends somebody to check their wifi over a rule on our side.
 *
 * So the ONE case this rewrites is the selected brain being Overblast and the error being that
 * shape. Everything else is passed through untouched: the worker's own refusals are sentences
 * already, and a guess in place of one of those would be worse than the truth.
 */
const BLOCKED_BY_BROWSER = /failed to fetch|load failed|networkerror|cors|access-control/i;

/**
 * WHAT THE THROWN THING SAID BESIDES ITS SENTENCE — the status and the vendor's own code.
 *
 * `ProviderError` carries both (`@00/agent-models/src/errors.ts`) and the run path used to pass only
 * `err.message`, which is why this exists rather than a regular expression over prose: "your sign-in
 * has ended" and "that model is not in the pool" are a 401 and a 403 from the same door, and telling
 * them apart by the words they happen to arrive in is how a person is shown the wrong one of the two
 * on the day the site rewords a sentence.
 *
 * It is duck-typed, and deliberately: what reaches the catch is whatever the runtime rethrew, which
 * may be a `ProviderError` from another copy of the package or an ordinary `Error` that carries
 * neither field. Both answer `{}`, and the rule below then falls back to the message.
 */
export function runErrorDetails(err: unknown): { status?: number; vendorCode?: string } {
  if (!err || typeof err !== "object") return {};
  const o = err as { status?: unknown; vendorCode?: unknown };
  return {
    ...(typeof o.status === "number" && Number.isFinite(o.status) ? { status: o.status } : {}),
    ...(typeof o.vendorCode === "string" && o.vendorCode ? { vendorCode: o.vendorCode } : {}),
  };
}

/** The pool's own refusal for an id it does not serve. Its sentence is kept, never rewritten. */
export const POOL_ONLY_CODE = "person_token_pool_only";

/**
 * THE TWO REFUSALS AN APP'S MODEL POLICY CAN PRODUCE (2026-09-19), and why neither is reworded.
 *
 * An app on the pool may approve a list of models and an auto rule over them
 * (`lib/sponsored-models.ts`), and its door then has two things to say that it could not say before:
 *
 *   · `403 app_model_not_allowed`, the id sent is not approved, and the body names what is
 *     (`allowed: [ids]`). It is ACTED ON rather than read out: `state/sponsored.ts` re-reads the
 *     list, moves the choice onto a row that is still there, and says so in one sentence of its own.
 *     The pool's own paragraph stays the failed turn's text, because that turn really did fail.
 *   · `400 app_no_model_policy`, auto was asked of an app with no policy to auto over. It is a
 *     mismatch between a client and an app's configuration, the person is not who can fix it, and
 *     the worker's sentence is the only place that says which app and which rule. Shown as it came.
 *
 * They are named here rather than matched on prose for `sponsoredErrorLine`'s reason: a status and a
 * code are a contract, and a paragraph written by somebody else's worker is not.
 */
export const MODEL_NOT_ALLOWED_CODE = "app_model_not_allowed";
export const NO_MODEL_POLICY_CODE = "app_no_model_policy";

/** The refusals whose own words are the answer. See each one above for why it is on this list. */
const KEPT_VERBATIM = [POOL_ONLY_CODE, MODEL_NOT_ALLOWED_CODE, NO_MODEL_POLICY_CODE] as const;

/**
 * A SPONSORED SIGN-IN THAT HAS ENDED, said as the one thing a person can do about it.
 *
 * A person token lasts thirty days and cannot be refreshed: the way back is the same sign-in. So a
 * `401` from the spending door is not "something went wrong", it is "press that button again", and
 * the tile is already showing that button — `state/sponsored.ts` forgets a token the site refuses,
 * which turns the tile back into its sign-in.
 *
 * THE REFUSALS ABOUT A MODEL ARE LEFT ALONE, and that is the whole reason these are written
 * together. A person token spends the POOL, so a model id that is not the pool's is refused
 * `person_token_pool_only` with a sentence naming what was wrong, and an id the APP has not approved
 * is refused `app_model_not_allowed` the same way; rewriting either as "sign in again" would send
 * somebody back through a sign-in that was never the problem.
 * `runtime/bootstrap.ts::pickSponsoredModel` is what stops the first happening at all and
 * `state/sponsored.ts` is what answers the second; this is what they read like meanwhile.
 */
function sponsoredErrorLine(message: string, details: { status?: number; vendorCode?: string }): string {
  if (KEPT_VERBATIM.some((code) => details.vendorCode === code || message.includes(code))) return message;
  const unauthorized = details.status === 401 || /\b401\b|unauthorized|invalid[_ ]token|token[_ ]expired/i.test(message);
  if (!unauthorized) return message;
  return t("Your sponsored tokens sign-in has ended. Sign in again to keep answering with it.");
}

export function runErrorLine(
  message: string,
  selectedBrainId: string,
  details: { status?: number; vendorCode?: string } = {},
): string {
  if (selectedBrainId === "sponsored") return sponsoredErrorLine(message, details);
  if (selectedBrainId !== "overblast" || !BLOCKED_BY_BROWSER.test(message)) return message;
  return t(
    "Your Overblast brain is activated, but this build's proxy does not answer browsers yet, so the question never left this tab.",
  );
}
