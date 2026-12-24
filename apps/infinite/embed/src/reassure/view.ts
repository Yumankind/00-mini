/**
 * `m/reassure.js`, DRAWN: the bubble by the launcher's face, and the card it opens.
 *
 * THE BUBBLE is the owner's nudge's own furniture (`.mini-nudge`, in `e.js`'s stylesheet): one calm sentence
 * beside the launcher, a ✕, `role="status"`, no red, no icon of alarm. The sentence is a button; pressing it
 * opens the panel on THE CARD, which says what happened in plain words, what the site's team received (the
 * same facts, and nothing the visitor typed), and offers one optional note, sent onto that fault.
 *
 * With the panel already open there is no bubble: the card is drawn as a status row in the conversation,
 * folded to its first sentence and a "Show details". `model.ts` holds every rule this file obeys.
 */

import { applyTranslations, currentLanguage, t } from "../../../src/i18n/i18n.js";
import { NOTE_MAX, checkNote, faultFacts, markShown, placement, sendNote, shownCount, type ReassureHost } from "./model.js";

/**
 * The one sentence, said by the bubble and kept by the conversation. A function: the scanner reads literals.
 * "We've let the site's team know" only where the registry said the team is emailed (`host.alerted`).
 */
const lead = (alerted: boolean): string =>
  alerted
    ? t("Something may have gone wrong on this page. We've let the site's team know.")
    : t("Something may have gone wrong on this page. It has been reported to the site's team.");

/** The card's own look, beside `.mini-offer`'s: a hairline card, calm ink, the panel's primary button. */
const CSS = `
.mini-calm-say { border: 0; background: transparent; color: var(--mini-ink); font: inherit; text-align: start; cursor: pointer; padding: 0; }
.mini-calm-say:hover { text-decoration: underline; }
.mini-calm-card { align-self: stretch; display: flex; flex-direction: column; gap: 8px; padding: 10px 12px; border: 1px solid var(--mini-line); border-radius: var(--mini-r-md); background: var(--mini-card); color: var(--mini-ink); font: 400 12.5px/1.45 var(--mini-font); }
.mini-calm-card:focus { outline: none; }
.mini-calm-card:focus-visible { box-shadow: 0 0 0 2px color-mix(in srgb, var(--mini-accent) 40%, transparent); }
.mini-calm-card p { margin: 0; }
.mini-calm-card b { font-weight: 600; }
.mini-calm-details, .mini-calm-card form { display: flex; flex-direction: column; gap: 8px; margin: 0; }
.mini-calm-card form { gap: 6px; }
.mini-calm-details[hidden] { display: none; }
.mini-calm-card .mini-calm-dim { color: var(--mini-dim); font-size: 12px; }
.mini-calm-card p { overflow-wrap: anywhere; }
.mini-calm-card label { font-weight: 500; font-size: 12px; }
.mini-calm-card textarea { box-sizing: border-box; width: 100%; min-height: 64px; resize: vertical; border: 1px solid var(--mini-line); border-radius: var(--mini-r-sm); background: var(--mini-void); color: var(--mini-ink); padding: 7px 9px; font: 400 13px/1.4 var(--mini-font); }
@media (pointer: coarse) { .mini-calm-card textarea { font-size: 16px; } }
.mini-calm-row { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; }
.mini-calm-card button { border: 1px solid var(--mini-line); background: transparent; color: var(--mini-ink); border-radius: var(--mini-r-sm); padding: 6px 12px; cursor: pointer; font: 600 12px/1.2 var(--mini-font); }
.mini-calm-card button.yes { background: var(--mini-ink); color: var(--mini-void); border-color: var(--mini-ink); }
.mini-calm-card button:disabled { opacity: .5; cursor: default; }
.mini-calm-card button.mini-calm-more { align-self: flex-start; border: 0; padding: 0; font-weight: 500; text-decoration: underline; color: var(--mini-dim); }
`;

const el = <K extends keyof HTMLElementTagNameMap>(tag: K, props: Partial<HTMLElementTagNameMap[K]> = {}, kids: (Node | string)[] = []): HTMLElementTagNameMap[K] => {
  const node = document.createElement(tag);
  Object.assign(node, props);
  node.append(...kids);
  return node;
};

/** Pages already told, for THIS document: a single-page app's new route is a new page view. */
const toldHere = new Set<string>();

const sessionStore = (): Storage | null => {
  try {
    return sessionStorage;
  } catch {
    return null;
  }
};

export function reassure(host: ReassureHost): void {
  // Another bundle, another copy of the i18n table: speak the language the panel already speaks.
  const code = host.language();
  if (code !== currentLanguage()) applyTranslations(host.translations(), code);
  const shadow = host.surface.shadow;
  const wizard = shadow.querySelector<HTMLElement>(".mini-wizard");
  const launcher = shadow.querySelector<HTMLElement>(".mini-launcher");
  const store = sessionStore();
  const path = typeof location === "undefined" ? "/" : location.pathname;
  const where = placement({
    open: host.isOpen(),
    setup: !!wizard?.isConnected && !wizard.hidden,
    launcher: !!launcher?.isConnected,
    shownHere: toldHere.has(path),
    shownInSession: shownCount(store, host.ref),
  });
  if (!where) return;
  toldHere.add(path);
  markShown(store, host.ref);
  if (!shadow.querySelector("style[data-mini-calm]")) {
    const style = el("style", { textContent: CSS });
    style.setAttribute("data-mini-calm", "1");
    shadow.append(style);
  }
  if (where === "row" || !launcher) drawCard(host, false);
  else drawBubble(host, launcher);
}

function drawBubble(host: ReassureHost, launcher: HTMLElement): void {
  const say = el("button", { type: "button", className: "mini-calm-say", textContent: lead(host.alerted), title: t("Show details") });
  const shut = el("button", { type: "button", className: "mini-nudge-x", textContent: "✕" });
  shut.setAttribute("aria-label", t("Dismiss"));
  const bubble = el("div", { className: "mini-nudge mini-calm" }, [say, shut]);
  bubble.setAttribute("role", "status");
  // One bubble at a time: the owner's own nudge steps aside while this one speaks.
  host.surface.shadow.querySelectorAll<HTMLElement>(".mini-nudge:not(.mini-calm)").forEach((n) => (n.hidden = true));
  launcher.before(bubble);

  // THE PANEL OPENED SOME OTHER WAY (the launcher, a rule): the bubble goes and the card takes its place in
  // the conversation, folded. The launcher is hidden while the panel is open, which is what is watched.
  const watch = new MutationObserver(() => {
    if (!host.isOpen()) return;
    gone();
    drawCard(host, false);
  });
  const gone = (): void => {
    watch.disconnect();
    bubble.remove();
  };
  watch.observe(launcher, { attributes: true, attributeFilter: ["style"] });
  shut.addEventListener("click", gone);
  say.addEventListener("click", () => {
    gone();
    host.surface.open();
    drawCard(host, true).focus({ preventScroll: true });
  });
}

/** The card, in the conversation. Folded to its first sentence unless the visitor asked for the details. */
function drawCard(host: ReassureHost, open: boolean): HTMLElement {
  const facts = faultFacts(host.fault, host.startedAt, currentLanguage());
  const card = el("div", { className: "mini-calm-card", tabIndex: -1 });
  card.setAttribute("role", "group");
  card.setAttribute("aria-label", t("Something may have gone wrong"));

  const more = el("button", { type: "button", className: "mini-calm-more", textContent: t("Show details") });
  const details = el("div", { className: "mini-calm-details" });

  const status = el("p", { className: "mini-calm-dim" });
  status.setAttribute("role", "status");
  const noteId = `mini-calm-note-${Math.random().toString(36).slice(2, 8)}`;
  const box = el("textarea", { id: noteId, maxLength: NOTE_MAX, rows: 3 });
  const send = el("button", { type: "submit", className: "yes", textContent: t("Send") });
  const form = el("form", {}, [
    el("label", { htmlFor: noteId, textContent: t("Anything you'd like to add? (optional)") }),
    box,
    el("div", { className: "mini-calm-row" }, [send, status]),
  ]);
  const noteBox = el("div", {}, [form]);
  form.addEventListener("submit", (ev) => {
    ev.preventDefault();
    const note = checkNote(box.value);
    if (!note.ok) {
      status.textContent = note.reason === "empty" ? "" : t("A note is plain text of up to {n} characters.", { n: NOTE_MAX });
      return;
    }
    send.disabled = true;
    box.disabled = true;
    status.textContent = t("Sending…");
    void sendNote(host, note.text).then((ok) => {
      if (ok) {
        noteBox.replaceChildren(el("p", { textContent: t("Thanks — the team will see your note.") }));
        return;
      }
      send.disabled = false;
      box.disabled = false;
      status.textContent = t("Your note could not be sent. Try again in a moment.");
    });
  });

  details.append(
    el("p", {
      textContent: facts.script
        ? t("A script on this page stopped with an error at {time}.", { time: facts.time })
        : t("A request to this site failed (error {status}) at {time}.", { status: facts.status, time: facts.time }),
    }),
    el("p", { className: "mini-calm-dim" }, [
      el("b", { textContent: `${t("What the site's team received")}: ` }),
      facts.script
        ? t("The error's message, the script's address ({url}) and the time. Nothing you typed, and no personal details.", { url: facts.url })
        : t("The address of the request ({url}), the error code and the time. Nothing you typed, and no personal details.", { url: facts.url }),
    ]),
    noteBox,
  );
  details.hidden = !open;
  more.hidden = open;
  more.setAttribute("aria-expanded", open ? "true" : "false");
  more.addEventListener("click", () => {
    details.hidden = false;
    more.hidden = true;
    more.setAttribute("aria-expanded", "true");
    box.focus({ preventScroll: true });
  });

  card.append(el("p", { textContent: lead(host.alerted) }), more, details);
  host.surface.card(card, lead(host.alerted));
  return card;
}
