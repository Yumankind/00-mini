/**
 * `m/recover.js` — A VISITOR'S EMAIL, DRAWN. A lazy module of its own, fetched by
 * the visitor module the first time a form, the basket or the card needs it; its stylesheet is injected into
 * the panel's shadow root with it, like the owner's wizard's.
 *
 *   · THE FIELD on a request form and the basket: "Your email, to get this back later", why (without it,
 *     only this browser can open it) and what for, in one line each; optional, never blocking. An address
 *     on file (the host page's claim, the name prompt's, the last one the worker emailed) is shown with
 *     Change instead.
 *   · FIND MY REQUESTS: an address in, the worker's one answer out, whatever the address.
 *
 * The decisions are `recover-model.ts`'s, where they can be tested without a document.
 */

import { t } from "../../../src/i18n/i18n.js";
import type { DoorAnswer } from "../overblast/wire.js";
import { cleanEmail, emailToSend, maskEmail, recoverLine } from "./recover-model.js";

const el = <K extends keyof HTMLElementTagNameMap>(tag: K, props: Partial<HTMLElementTagNameMap[K]> = {}, children: (Node | string)[] = []): HTMLElementTagNameMap[K] => {
  const node = document.createElement(tag);
  Object.assign(node, props);
  for (const c of children) node.append(c);
  return node;
};

/** The panel's own tokens only: no raw colour, no one-sided border, 16 px fields on a touch screen. */
export const RECOVER_CSS = `
.mv-email { display: flex; flex-direction: column; gap: 4px; }
.mv-email[hidden], .mv-email-known[hidden], .mv-find-answer[hidden] { display: none; }
.mv-email-known { display: flex; flex-wrap: wrap; align-items: center; gap: 2px 6px; font-size: 12px; color: var(--mini-ink); }
.mv-email-known b { font-weight: 600; overflow-wrap: anywhere; }
.mv-textbtn { border: 0; background: transparent; padding: 6px 2px; min-height: 32px; color: var(--mv-ink-accent, var(--mini-ink)); font: 600 12px/1.2 var(--mini-font); cursor: pointer; }
.mv-textbtn:focus-visible { outline: 2px solid var(--mini-accent); outline-offset: 2px; border-radius: 4px; }
.mv-find-answer { margin: 0; padding: 8px 10px; border-radius: var(--mini-r-sm); background: var(--mini-card); color: var(--mini-ink); font-size: 12.5px; }
`;

/** The stylesheet, once per shadow root. */
export function injectRecoverCss(shadow: ShadowRoot): void {
  if (shadow.querySelector("style[data-mini-recover]")) return;
  const style = el("style", { textContent: RECOVER_CSS });
  style.setAttribute("data-mini-recover", "1");
  shadow.append(style);
}

export interface EmailRow {
  el: HTMLElement;
  /** `{}` (none, or the one on file), `{ email }`, or `{ error }` with the sentence to show. */
  read(): { email?: string } | { error: string };
}

/** The optional field (or the address on file with Change) for a request or an order. */
export function emailRow(opts: { known: string | null; noun: "request" | "order" }): EmailRow {
  const known = cleanEmail(opts.known);
  const input = el("input", { type: "email", autocomplete: "email", maxLength: 200, placeholder: "ana@example.com" });
  input.inputMode = "email";
  input.dir = "ltr";
  const ask = el("label", { className: "mv-field mv-email" }, [
    el("span", { textContent: t("Your email, to get this back later") }),
    input,
    el("span", { className: "mv-note", textContent: opts.noun === "order" ? t("Without it, only this browser can open this order.") : t("Without it, only this browser can open this request.") }),
  ]);
  const change = el("button", { className: "mv-textbtn", type: "button", textContent: t("Change") });
  // Masked, and never put back in the field: kept, it is sent as nothing and the worker uses it.
  const shown = el("b", { textContent: maskEmail(known) ?? "" });
  shown.dir = "ltr";
  const onFile = el("div", { className: "mv-email-known" }, [el("span", { textContent: t("The link and updates go to") }), shown, change]);
  let asking = !known;
  ask.hidden = !asking;
  onFile.hidden = asking;
  change.addEventListener("click", () => {
    asking = true;
    input.value = "";
    ask.hidden = false;
    onFile.hidden = true;
    input.focus();
  });
  const privacy = el("p", {
    className: "mv-note",
    textContent: opts.noun === "order" ? t("We use your email only to send you a link and updates about this order.") : t("We use your email only to send you a link and updates about this request."),
  });
  return {
    el: el("div", { className: "mv-email" }, [ask, onFile, privacy]),
    read: () => emailToSend(input.value, asking),
  };
}

/** Find my requests, drawn into a sheet the visitor module opened. `send` is its door's `recover`. */
export function drawFind(opts: { body: HTMLElement; foot: HTMLElement; known: string | null; send(email: string): Promise<DoorAnswer> }): void {
  // The address this browser used before is offered masked, never typed into the field.
  const known = cleanEmail(opts.known);
  const input = el("input", { type: "email", autocomplete: "email", maxLength: 200, placeholder: "ana@example.com" });
  input.inputMode = "email";
  input.dir = "ltr";
  input.setAttribute("data-autofocus", "1");
  const answer = el("p", { className: "mv-find-answer" });
  answer.setAttribute("role", "status");
  answer.hidden = true;
  const error = el("p", { className: "mv-err" });
  error.setAttribute("role", "alert");
  opts.body.append(
    el("p", { className: "mv-note", textContent: t("Enter the email you gave with your request. We'll send a link that opens it in this browser.") }),
    el("label", { className: "mv-field" }, [el("span", { textContent: t("Email") }), input]),
    error,
    answer,
  );
  const send = el("button", { className: "mv-btn mv-primary", type: "button", textContent: t("Send link") });
  opts.foot.hidden = false;
  opts.foot.append(el("span", { className: "mv-grow" }), send);
  const go = async (given?: string): Promise<void> => {
    error.textContent = "";
    answer.hidden = true;
    const email = given ?? cleanEmail(input.value);
    if (!email) {
      error.textContent = t("Enter the email address you gave with your request.");
      return;
    }
    send.disabled = true;
    const line = recoverLine(await opts.send(email));
    send.disabled = false;
    if (!line.ok) {
      error.textContent = line.text;
      return;
    }
    // THE ONE ANSWER, the same for every address.
    answer.textContent = line.text;
    answer.hidden = false;
  };
  send.addEventListener("click", () => void go());
  if (known) {
    // "Use {path}" is the setup's same two words ("Use X"), already in every language file.
    const use = el("button", { className: "mv-textbtn", type: "button", textContent: t("Use {path}", { path: maskEmail(known) ?? "" }) });
    use.addEventListener("click", () => void go(known));
    error.before(use);
  }
  input.addEventListener("keydown", (ev) => {
    if (ev.key === "Enter") {
      ev.preventDefault();
      void go();
    }
  });
}
