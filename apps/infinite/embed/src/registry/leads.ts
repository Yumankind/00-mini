/**
 * WHEN TO ASK A VISITOR HOW TO REACH THEM, AND WHAT TRAVELS WITH THE ANSWER.
 *
 *   · `away`     — the owner is not online and the visitor has just sent them something. Whatever
 *                  happens next happens by email or by phone, so that is the moment to ask.
 *   · `no-reply` — the owner IS online, the visitor sent something, and `LEAD_WAIT_MS` of silence
 *                  went by. Online is a presence stamp, not a promise, and three minutes is where a
 *                  person stops waiting for a stranger's website to answer.
 *   · `stuck`    — the run errored, the brain refused, or the visitor asked for a human. Nothing is
 *                  waiting on a reply here; the panel simply has nothing left to offer.
 *
 * `leadPrompt` IS THAT DECISION AND NOTHING ELSE — no DOM, no clock of its own, no network. The panel
 * holds the four facts and asks; this file answers. That is what makes the three triggers a test
 * rather than a screen somebody has to sit in front of for three minutes.
 *
 * AND A FOURTH, WHICH THE VISITOR MAKES (2026-12-25): `person`. They asked for somebody, in so many words, so the
 * form comes whatever was asked before, and it no longer says "I could not answer that one" under an answer.
 *
 * WHAT IS IN THIS FILE AND WHAT IS NOT. This one is in `e.js`, so it carries only what the loader
 * genuinely needs: the decision, the presence line, the transcript that rides on EVERY owner message
 * (not only a lead), and the reading of a contact a MODEL produced. The form — its DOM, its
 * validation, its retention sentence — is `registry/lead-form.ts` in `m/registry.js`, beside the
 * client it posts through, and that file's header says why.
 */

import { t } from "../../../src/i18n/i18n.js";

export const LEAD_WAIT_MS = 180_000;

/** The contact the wire takes (`{ name?, email?, phone? }`), and the shape the form produces. */
export interface LeadContact {
  name?: string;
  email?: string;
  phone?: string;
}

export type LeadReason = "away" | "no-reply" | "stuck" | "person";

export interface LeadState {
  /** `capabilities.messages` AND `capabilities.leads`, and a registry to post to. */
  allowed: boolean;
  /** A form has already been put in front of this visitor. Asked once a visit, answered or not. */
  asked: boolean;
  /** A contact has already been sent. Then there is nothing left to ask for. */
  captured: boolean;
  /** The card's `ownerOnline`, refreshed by every poll. `null` = this browser has not been told. */
  ownerOnline: boolean | null;
  /** Milliseconds since the visitor's last message to the owner, or `null` when none is waiting. */
  waitedMs: number | null;
  /** The agent could not answer: the run errored, it refused, or the visitor asked for a person. */
  agentStuck: boolean;
  /** The visitor asked for a person (`asksForPerson`): their own request, so it is answered every time. */
  person?: boolean;
}

/**
 * Which of the three moments this is, or none.
 *
 * `ownerOnline: null` DELIBERATELY ASKS NOTHING on the two waiting branches: a browser that has not
 * been told whether the owner is there has no business telling a visitor the owner is away, and the
 * card is one request away on the next open. `stuck` does not read presence at all — an agent that
 * could not answer could not answer whoever is online.
 */
export function leadPrompt(state: LeadState): LeadReason | null {
  if (!state.allowed || state.captured) return null;
  if (state.person) return state.ownerOnline === false ? "away" : "person";
  if (state.asked) return null;
  if (state.waitedMs !== null) {
    if (state.ownerOnline === false) return "away";
    if (state.ownerOnline === true && state.waitedMs >= LEAD_WAIT_MS) return "no-reply";
  }
  return state.agentStuck ? "stuck" : null;
}

/**
 * The line under the header. `null` when this browser does not know — a row that guesses is worse
 * than no row, because "the owner is away" is a thing a visitor changes their plans over.
 *
 * `canLeave` is false where there is no form to leave anything in (the owner turned it off, or the details have
 * gone already): the row then says the fact and promises nothing. Where it is true, the row opens the form.
 */
export function presenceLine(ownerOnline: boolean | null, canLeave = true): string | null {
  if (ownerOnline !== false) return null;
  return canLeave ? t("The owner is away. Leave your details and they will get back to you") : t("The owner is away");
}

// ── the transcript that travels with EVERY owner message ────────────────────────────────────────

export interface TranscriptRow {
  who: "me" | "them" | "status";
  text: string;
}

export interface RenderedTranscript {
  text: string;
  /** True when lines were dropped from the top, which is what the prefix line admits to. */
  clipped: boolean;
}

/**
 * The conversation so far, as the owner's inbox should read it.
 *
 * `visitor:` and `agent:` are NOT translated — they are the field names of a record the owner reads in
 * their own agent, not words on a visitor's screen, and an inbox whose labels change with whichever
 * language the visitor's browser happened to ask for is an inbox nobody can grep. The one sentence
 * that IS on a screen is the clip notice, and that is keyed.
 *
 * STATUS ROWS ARE FURNITURE and are left out: "looking (site_search)…" is the panel talking to
 * itself. The owner's own replies come back through `ownerMessage`, which files them as `them`, so
 * they read as part of the conversation — which, from the transcript's point of view, they are.
 *
 * CLIPPED FROM THE TOP, WHOLE LINES FIRST. The worker answers `transcript_too_long` rather than
 * truncating, so the clip is ours to make and ours to admit to. The END of a conversation is the half
 * that says what the person wants; the beginning is the half they can repeat. A single line longer
 * than the cap on its own keeps its TAIL for the same reason.
 */
export function renderTranscript(rows: TranscriptRow[], cap: number): RenderedTranscript {
  const lines = rows
    .filter((row) => row.who !== "status" && row.text.trim())
    .map((row) => `${row.who === "me" ? "visitor" : "agent"}: ${row.text.trim()}`);
  const whole = lines.join("\n");
  if (cap <= 0) return { text: "", clipped: lines.length > 0 };
  if (whole.length <= cap) return { text: whole, clipped: false };

  const prefix = t("[earlier messages omitted]");
  const room = cap - prefix.length - 1;
  if (room <= 0) return { text: whole.slice(whole.length - cap), clipped: true };
  const kept = [...lines];
  while (kept.length > 1 && kept.join("\n").length > room) kept.shift();
  let tail = kept.join("\n");
  // One line that is itself longer than the room left: keep its end, which is where the ask is.
  if (tail.length > room) tail = tail.slice(tail.length - room);
  return { text: `${prefix}\n${tail}`, clipped: true };
}

/** The path and query the visitor is standing on. The ORIGIN is never sent — the worker reads it. */
export function clipPage(pathAndQuery: string, cap: number): string {
  return cap > 0 ? pathAndQuery.slice(0, cap) : "";
}

/**
 * A `contact` the MODEL produced, read into the wire's shape.
 *
 * The tool's parameter is an object, and a model that answers with one is the normal path. A model
 * that hands over a bare string anyway is not worth refusing a visitor's details over, so one is
 * sorted by what it looks like: an `@` is an address, six digits is a number, anything else is a
 * name — and a name alone is a contact the worker will refuse, which is the honest outcome.
 */
export function toContact(raw: unknown, maxField: number): LeadContact | undefined {
  const cut = (v: unknown): string => (typeof v === "string" ? v.trim().slice(0, maxField) : "");
  if (typeof raw === "string") {
    const s = raw.trim().slice(0, maxField);
    if (!s) return undefined;
    if (s.includes("@")) return { email: s };
    if ((s.match(/\d/g) ?? []).length >= 6) return { phone: s };
    return { name: s };
  }
  if (typeof raw !== "object" || raw === null || Array.isArray(raw)) return undefined;
  const v = raw as Record<string, unknown>;
  const contact: LeadContact = {
    ...(cut(v.name) ? { name: cut(v.name) } : {}),
    ...(cut(v.email) ? { email: cut(v.email) } : {}),
    ...(cut(v.phone) ? { phone: cut(v.phone) } : {}),
  };
  return Object.keys(contact).length ? contact : undefined;
}

/**
 * "I want to talk to a person", in the visitor's own words.
 *
 * WHY A KEYED LIST AND NOT A KEYWORD IN THE CODE: this is matched against what a person typed, and
 * what a person types is in their language. The phrases are therefore ONE translatable sentence —
 * comma-separated, and a translator writes the phrases their own visitors would use rather than a
 * word-for-word rendering of these. They are all MULTI-WORD on purpose: "human" on its own fires on
 * "is this human written?", and a form nobody asked for is worse than no form.
 */
export function asksForPerson(question: string): boolean {
  // Two lists: the second is the other half of how people ask it (2026-12-25), and stays its own key.
  const phrases = `${t(
    "talk to a human, talk to a person, speak to a human, speak to a person, speak to someone, contact a human, a real person, a real human, customer service, talk to the owner, speak to the owner, contact the owner",
  )},${t(
    "talk to someone, talk with a person, talk with a human, talk with someone, speak with a person, speak with a human, speak with someone, talk to your team, speak to your team, human agent, live agent",
  )}`;
  const q = question.toLowerCase();
  return phrases
    .split(",")
    .map((p) => p.trim().toLowerCase())
    .filter(Boolean)
    .some((p) => q.includes(p));
}
