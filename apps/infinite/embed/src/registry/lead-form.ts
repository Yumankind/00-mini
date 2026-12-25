/**
 * THE LEAD FORM ITSELF — and it is in `m/chat.js`, not in `e.js`.
 *
 * WHY HERE AND NOT IN THE PANEL. `e.js` is one script on every page load of every site running the
 * embed, and the whole product at level 0 is a site search. A lead form is none of that: it is three
 * inputs, four validation sentences, a retention promise and a heading, and it only ever appears on a
 * site that has a registry — which is to say a site that, by the time the form is wanted, has already
 * fetched THIS module to post something through. So the DOM and the validation ride with the client
 * they talk to, and the loader keeps only the decision to show one (`registry/leads.ts`, `leadPrompt`)
 * and the presence line above it. Measured: the core grew 1.0 KB gzipped for that decision; the form
 * would have cost it another 1.9 KB it can never use at level 0.
 *
 * WHAT THE PANEL STILL OWNS: when to ask, what the last question was, and whether the transcript that
 * travels was clipped. This file asks, validates, and posts through the one door.
 *
 * IT IS ITS OWN BUNDLE, so it is its own copy of `src/i18n/i18n.ts` with an empty table — the same
 * situation `m/setup.js` is in. The panel hands over the table it is already speaking rather than
 * making this one fetch the same file a second time.
 */

import { applyTranslations, t, tn } from "../../../src/i18n/i18n.js";
import type { LeadContact, LeadReason } from "./leads.js";

export interface ContactFields {
  name: string;
  email: string;
  phone: string;
}

export type ContactCheck = { ok: true; contact: LeadContact } | { ok: false; error: string };

/**
 * PLAIN RULES, NO LIBRARY. The only question worth answering here is "could this possibly reach the
 * person" — the worker decides what it accepts and a mail server decides whether the address exists.
 * Anything stricter rejects real addresses (a `+` tag, a long suffix, a unicode local part) to catch
 * typos it cannot catch anyway.
 */
export const EMAIL_RE = /^[^\s@]+@[^\s@.]+(?:\.[^\s@.]+)+$/;
/** Digits and the punctuation phone numbers are written with, and at least six actual digits. */
export const PHONE_RE = /^[+()\-.\s\d]+$/;

/**
 * The form's Send, decided.
 *
 * EMAIL OR PHONE, one of the two, because the wire refuses a lead whose contact object has neither
 * (`contact_required`) and a visitor should hear that from the form rather than from a 400. A NAME
 * alone is not a way to reach anybody, which is the whole point of the block.
 */
export function validateContact(fields: ContactFields, maxField: number): ContactCheck {
  const name = fields.name.trim();
  const email = fields.email.trim();
  const phone = fields.phone.trim();

  if ([name, email, phone].some((v) => v.length > maxField)) {
    return { ok: false, error: t("Keep each of these under {max} characters.", { max: maxField }) };
  }
  if (email && !EMAIL_RE.test(email)) return { ok: false, error: t("That email does not look right.") };
  if (phone && (!PHONE_RE.test(phone) || (phone.match(/\d/g) ?? []).length < 6)) {
    return { ok: false, error: t("That phone number does not look right.") };
  }
  if (!email && !phone) {
    return { ok: false, error: t("Add an email or a phone number so they can reply.") };
  }
  return {
    ok: true,
    contact: { ...(name ? { name } : {}), ...(email ? { email } : {}), ...(phone ? { phone } : {}) },
  };
}

/** The one heading every form wears. */
export function leadHeading(): string {
  return t("Leave a way to reach you");
}

/** The line that says which of the three moments this is. `away` needs none — the row above said it. */
export function leadNote(reason: LeadReason): string | null {
  if (reason === "no-reply") return t("No reply yet. Leave your details and the owner will get back to you.");
  if (reason === "person") return t("Leave your details and a person will get back to you.");
  if (reason === "stuck") return t("I could not answer that one. Leave your details and a person will.");
  return null;
}

/** The `text` of a lead nobody asked a question first. */
export function leadFallbackText(): string {
  return t("Contact request");
}

/**
 * `retentionHours` as a period a person reads. The wire sends 48 (free) or 720 (paid); those two are
 * whole sentences of their own because "720 hours" is not a thing anybody says. Anything else is
 * counted in hours rather than divided — an arithmetic surprise in a promise about somebody's data is
 * the wrong place to be clever.
 */
export function retentionPhrase(hours: number | null | undefined): string | null {
  if (typeof hours !== "number" || !Number.isFinite(hours) || hours <= 0) return null;
  const whole = Math.trunc(hours);
  if (whole === 720) return t("30 days");
  if (whole === 48) return t("48 hours");
  return tn(whole, "{n} hour", "{n} hours");
}

/** What the visitor is told once the lead has left the device. ONE sentence, ONE hole in it. */
export function sentLine(hours: number | null | undefined): string {
  const period = retentionPhrase(hours);
  return period ? t("Sent. The owner keeps this for {period}.", { period }) : t("Sent. The owner will see it.");
}

export interface LeadFormOptions {
  reason: LeadReason;
  /** The visitor's last question — the `text` the lead carries, so the owner reads what it is about. */
  question: string;
  /**
   * From the app card — READ AFTER the post, not at render, because the post is what teaches a
   * first-visit browser the app id and therefore the card. `null` ⇒ the sentence says the owner will
   * see it and promises no window, which is the honest answer when nothing has said.
   */
  retentionHours: () => number | null;
  maxContactFieldLength: number;
  /**
   * `createOwnerOutbox.sendLead` — the one door, and the form's Send is the yes it takes.
   *
   * `clipped` DESCRIBES THE BODY THAT ACTUALLY WENT, which is why it comes back with the answer and
   * is not asked for beforehand: the caps the transcript is clipped against arrive with the device
   * registration, which this very call performs on a browser's first message. Asked before, it would
   * be read off the fallbacks and disagree with what was sent — in both directions, as the live QA of
   * 2026-09-11 found once each way.
   */
  submit: (input: { text: string; contact: LeadContact }) => Promise<{ ok: boolean; message: string; clipped?: boolean }>;
  /** Told once a contact has been accepted, so the panel stops asking for this visit. */
  onCaptured: () => void;
  /** The table the panel is already speaking (`src/i18n/i18n.ts` — this bundle has its own). */
  language: string | null;
  translations: Record<string, string>;
}

/** The form's own sheet, in this lazy bundle and not in `e.js` (2026-12-25): the rows are drawn here and nowhere else. */
export const LEAD_CSS = `
.mini-lead { border: 1px solid var(--mini-accent); border-radius: var(--mini-r-md); padding: 10px; display: flex; flex-wrap: wrap; gap: 8px; }
.mini-lead > p { margin: 0; flex-basis: 100%; font-size: 12px; }
.mini-lead-head { font-weight: 600; }
.mini-lead-field {
  flex: 1 1 100%; min-width: 0; padding: 7px 9px; border-radius: 10px; border: 1px solid var(--mini-line);
  background: var(--mini-void); color: var(--mini-ink); font: inherit; font-size: 13px;
}
.mini-lead-error:empty { display: none; }
.mini-lead-error { color: var(--mini-red); font-size: 11px; }
.mini-lead button {
  border: 1px solid var(--mini-line); background: transparent; color: var(--mini-ink);
  border-radius: 10px; padding: 6px 12px; cursor: pointer; font: 600 12px/1.2 var(--mini-font);
}
.mini-lead button.yes { background: var(--mini-ink); color: var(--mini-void); border-color: var(--mini-ink); }
.mini-lead button[disabled] { opacity: .55; cursor: default; }
@media (pointer: coarse) { .mini-lead button, .mini-lead-field { min-height: 40px; font-size: 16px; } .mini-lead button { font-size: 13px; } }
`;

const el = <K extends keyof HTMLElementTagNameMap>(
  tag: K,
  props: Partial<HTMLElementTagNameMap[K]> = {},
): HTMLElementTagNameMap[K] => Object.assign(document.createElement(tag), props);

/**
 * Draw it. Nothing is posted until Send, and Send is the confirmation `registry/send.ts` asks for —
 * its header argues why a second dialog over a box the person just filled in would be furniture.
 */
export function renderLeadForm(host: HTMLElement, opts: LeadFormOptions): void {
  applyTranslations(opts.translations, opts.language);

  const box = el("div", { className: "mini-lead" });
  box.append(el("style", { textContent: LEAD_CSS }));
  box.append(el("p", { className: "mini-lead-head", textContent: leadHeading() }));
  const note = leadNote(opts.reason);
  if (note) box.append(el("p", { className: "mini-note", textContent: note }));

  const field = (placeholder: string, type: string, autocomplete: AutoFill): HTMLInputElement => {
    const node = el("input", { type, placeholder, className: "mini-lead-field", autocomplete });
    node.setAttribute("aria-label", placeholder);
    box.append(node);
    return node;
  };
  // Standard autocomplete names so a password manager can offer what it holds. NOTHING is pre-filled
  // by us: a form on a stranger's website that arrives already knowing somebody is a form that has
  // been told something this product makes a point of never knowing.
  const name = field(t("Your name"), "text", "name");
  const email = field(t("Email"), "email", "email");
  const phone = field(t("Phone"), "tel", "tel");

  const error = el("p", { className: "mini-lead-error" });
  error.setAttribute("role", "alert");
  const send = el("button", { className: "yes", type: "button", textContent: t("Send") });
  const no = el("button", { type: "button", textContent: t("No thanks") });
  box.append(error, send, no);

  const submit = (): void => {
    const checked = validateContact(
      { name: name.value, email: email.value, phone: phone.value },
      opts.maxContactFieldLength,
    );
    if (!checked.ok) {
      error.textContent = checked.error;
      return;
    }
    error.textContent = "";
    send.disabled = true;
    no.disabled = true;
    const settle = (message: string): void => {
      // A refused post leaves the form OPEN: unlike a confirm, nothing has been spent, and the
      // visitor can fix an address or try again. The registry's own sentence is what they read.
      error.textContent = message;
      send.disabled = false;
      no.disabled = false;
    };
    void opts
      .submit({ text: opts.question.trim() || leadFallbackText(), contact: checked.contact })
      .then((result) => {
        if (!result.ok) return settle(result.message);
        opts.onCaptured();
        box.replaceChildren(el("p", { className: "mini-note", textContent: sentLine(opts.retentionHours()) }));
        // Said out loud: "never truncate silently" is the rule the clip exists under.
        if (result.clipped) box.append(el("p", { className: "mini-note", textContent: t("[earlier messages omitted]") }));
      })
      .catch(() => settle(t("That did not go through. Try again.")));
  };

  send.addEventListener("click", submit);
  for (const input of [name, email, phone]) {
    input.addEventListener("keydown", (e) => {
      const key = e as KeyboardEvent;
      if (key.key !== "Enter" || key.isComposing) return;
      key.preventDefault();
      submit();
    });
  }
  no.addEventListener("click", () => {
    box.replaceChildren(el("p", { className: "mini-note", textContent: t("Nothing was sent.") }));
  });

  // THE CURSOR STAYS WHERE IT IS (2026-12-25): the form comes by itself, seconds or minutes after a message, and taking
  // the focus put the rest of the visitor's next sentence in "Your name" and a phone's keyboard over the answer.
  // The panel moves it here only when the visitor pressed for the form (`panel.ts::showLead`).
  host.append(box);
}
