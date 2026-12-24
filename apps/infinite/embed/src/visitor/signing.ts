/**
 * DOCUMENTS TO SIGN, WITHOUT A DOCUMENT.
 *
 * Every answer here is read from the SERVER's description of the round (`GET visitor/signing/:id`, the
 * chat links' own `signingSummary` through `social/visitor-signing.ts`), never from anything the panel
 * remembers:
 *
 *   · WHICH STAGE this party is at: read, wait, agree, or sign. Consent is a stage of its own, in front
 *     of every capture control; the endpoint refuses a capture without it whatever the panel draws.
 *   · WHICH MODES to offer: the round's own effective set (`modes`), never one of ours.
 *   · WHICH GUIDANCE rows to print: the server's words, only for the modes offered.
 *
 * `signing-view.ts` draws it. Nothing here authorises anything: the device's signature establishes the
 * conversation, the worker turns it into this party's leg, and a documentId only narrows that set.
 */
import { t } from "../../../src/i18n/i18n.js";

export type SignMode = "drawn" | "typed" | "external";

export interface SigningDoc {
  documentId: string;
  name?: string;
  you?: { role: string; order?: number; state: string; signedAt?: string | null } | null;
  turn?: string[];
  canSign?: boolean;
  completedAt?: string | null;
  docHash?: string;
  modes?: unknown[];
  chain?: string;
  consentedAt?: string | null;
  html?: string;
  signerName?: string;
  consentStatement?: string;
  guidance?: { modes?: Array<{ mode: string; tier: string; guidance: string }>; boundary?: string; note?: string };
  externalMaxBytes?: number;
}

export type SignStage = "none" | "complete" | "read_only" | "signed_waiting" | "waiting" | "consent" | "sign";

/** The stage this party is at. The order is the rule: nothing to sign before consent is given. */
export function signStage(d: SigningDoc | null | undefined): SignStage {
  if (!d) return "none";
  if (d.completedAt) return "complete";
  if (!d.you) return "read_only";
  if (d.you.state === "signed") return "signed_waiting";
  if (!d.canSign) return "waiting";
  if (!d.consentedAt) return "consent";
  return "sign";
}

/** The modes to offer, and never a mode the round did not name. */
export function signModesOf(d: SigningDoc | null | undefined): SignMode[] {
  const modes = d && Array.isArray(d.modes) ? d.modes.filter((m): m is SignMode => m === "drawn" || m === "typed" || m === "external") : [];
  return modes.length ? modes : ["drawn", "typed"];
}

/** The mode to open on: the current one if it is still offered, else the first one that is. */
export function signModeFor(d: SigningDoc | null | undefined, current: SignMode): SignMode {
  const modes = signModesOf(d);
  return modes.includes(current) ? current : modes[0]!;
}

/** True once the paper belongs to somebody else's tool and can never be re-rendered. */
export function signChainIsExternal(d: SigningDoc | null | undefined): boolean {
  return !!d && d.chain === "external";
}

/** The guidance rows worth printing: the ones for the modes this round actually offers. */
export function signGuidanceRows(d: SigningDoc | null | undefined): Array<{ mode: string; tier: string; guidance: string }> {
  const rows = d?.guidance && Array.isArray(d.guidance.modes) ? d.guidance.modes : [];
  const offered = signModesOf(d) as string[];
  return rows.filter((m) => offered.includes(m.mode));
}

/** A role key as a person would say it (`buyer_agent` → "Buyer Agent"). */
export function roleLabel(role: unknown): string {
  return String(role ?? "")
    .replace(/_/g, " ")
    .replace(/\b\w/g, (c) => c.toUpperCase());
}

/** Whose turn it is, as words in the visitor's language ("Seller and Buyer"), or "". */
export function turnWords(d: SigningDoc, locale?: string): string {
  const names = (d.turn ?? []).map(roleLabel);
  try {
    return new Intl.ListFormat(locale, { type: "conjunction" }).format(names);
  } catch {
    return names.join(", ");
  }
}

/** The one sentence that says where a document stands for THIS party (the strip's card). */
export function signingStateLine(d: SigningDoc, locale?: string): string {
  if (d.completedAt) return t("Everyone signed");
  if (!d.you) return t("Shared with you");
  if (d.you.state === "signed") return t("You signed. Waiting for the others.");
  if (d.canSign) return t("Waiting for your signature");
  const who = turnWords(d, locale);
  return who ? t("Waiting for {who} to sign first", { who }) : t("Waiting");
}

/** The card's action word. */
export function signingCta(d: SigningDoc): string {
  return !d.completedAt && d.canSign ? t("Sign") : t("View");
}

/** The documents in a list answer, the ones with an id. */
export function signingDocs(body: unknown): SigningDoc[] {
  const list = body && typeof body === "object" ? (body as { documents?: unknown }).documents : null;
  return Array.isArray(list) ? list.filter((d): d is SigningDoc => !!d && typeof d === "object" && typeof (d as SigningDoc).documentId === "string") : [];
}

/** A picked file as the external return takes it, or the reason it cannot go (checked before any upload). */
export function externalRefusal(file: { size: number; head: string }, maxBytes: number | undefined): string | null {
  const max = maxBytes && maxBytes > 0 ? maxBytes : 20 * 1024 * 1024;
  if (file.size > max) return t("That file is larger than {n} MB.", { n: String(Math.round(max / (1024 * 1024))) });
  if (file.head !== "%PDF-") return t("That file is not a PDF. Upload the signed PDF itself.");
  return null;
}

/** The codes after which re-opening the document is the fix (the paper moved under the signer). */
export function reopenAfter(code: unknown): boolean {
  return code === "hash_mismatch" || code === "stale_artifact" || code === "mode_not_allowed";
}
