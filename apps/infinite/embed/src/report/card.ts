/**
 * THE REPORT CARD, DRAWN: "Report this problem", the summary in a box the visitor can edit, "Point at
 * it" where the page can be pointed at, Send and Cancel.
 *
 * It is drawn in the transcript through the panel's visitor surface (`VisitorSurface.card`), in the
 * closed shadow root like everything else, and built with `textContent` only: the summary is the
 * model's words, and nothing of them may become markup. Only Send sends, which is the whole of "the
 * model can propose, never file" on the screen; Cancel, Stop and a newer card are all a no.
 *
 * ONE CARD, AND ITS WORDS ARE KEPT (2026-12-25). Pressed twice it was two cards; a page change turned a half-written
 * report into a bare "Report this problem:". Now a second request takes the first one's place with what was written,
 * and the draft is in `sessionStorage` until it is sent, let go or cleared (`clear.ts`).
 *
 * "POINT AT IT" HAS TWO MEANINGS, and the card is told which. With the library on the page it hands
 * over at once (`pick: true`), because the library's sheet has its own picker and screenshot. Without
 * it, the card minimises the panel, puts the pointer's overlay up (`feedback/pick.ts::pickElement`,
 * fetched on the press as a chunk the pointer's module shares), and comes back with what was clicked
 * written under the box.
 */

import { applyTranslations, t } from "../../../src/i18n/i18n.js";
import type { VisitorSurface } from "../panel/panel.js";
import type { PageBridge } from "../page/bridge.js";
import type { ElementDescriptor } from "../feedback/element.js";
import type { FeedbackOpenResult } from "./api.js";
import type { CardAnswer, CardRequest } from "./tool.js";
import type { ReportCategory } from "./caps.js";

/** The kinds' names, written out so each is a key a translator is given (`scripts/i18n-keys.mjs`). */
const kindName = (c: ReportCategory): string =>
  c === "idea" ? t("Idea") : c === "question" ? t("Question") : c === "other" ? t("Other") : t("Bug");

/**
 * The few rules the card needs that the panel's `.mini-ask` does not already give it.
 *
 * ONE COLUMN, NO WRAPPING (2026-10-16). `.mini-ask` is a wrapping row whose paragraphs take
 * `flex-basis: 100%`, which is right for a row of buttons under a question. Turned into a column, the
 * same 100% is the card's height: the title filled the first column and everything else wrapped into
 * a second one beside it, wider than the card, so the box and the buttons ran off the panel's edge.
 * So the column never wraps, its paragraphs are their own height, and every child may shrink to the
 * card's width.
 */
export const REPORT_CSS = `
.mini-report { flex-direction: column; flex-wrap: nowrap; align-items: stretch; }
.mini-report > * { min-width: 0; }
.mini-report p { flex: none; }
.mini-report textarea {
  width: 100%; box-sizing: border-box; min-height: 64px; resize: vertical; margin: 0;
  font: inherit; font-size: 13px; line-height: 1.4; color: var(--mini-ink); background: var(--mini-void);
  border: 1px solid var(--mini-line); border-radius: 8px; padding: 8px;
}
.mini-report-about:empty { display: none; }
.mini-report-actions { display: flex; flex-wrap: wrap; gap: 6px; justify-content: flex-end; }
.mini-report-answer { display: flex; gap: 6px; margin-inline-start: auto; }
.mini-report-kinds { display: flex; flex-wrap: wrap; gap: 6px; }
.mini-report-kinds button { border-radius: 999px; padding: 4px 10px; font-weight: 500; }
.mini-report :disabled { opacity: .6; cursor: default; }
@media (pointer: coarse) { .mini-report-kinds button { min-height: 40px; padding: 4px 14px; } }
.mini-report-kinds button[aria-pressed="true"] { border-color: var(--mini-brand, var(--mini-ink)); background: var(--mini-brand-soft, var(--mini-panel)); }
`;

export interface CardDeps {
  surface: VisitorSurface;
  page: Pick<PageBridge, "ring">;
  language: () => string | null;
  translations: () => Record<string, string>;
  /** Where the draft is kept: one per app and tab. Null keeps none. */
  draftKey?: string | null;
}

const keepDraft = (key: string | null | undefined, text: string): void => {
  try {
    if (!key) return;
    if (text) sessionStorage.setItem(key, text);
    else sessionStorage.removeItem(key);
  } catch {
    /* storage refused: a draft lasts as long as the page, as it always did */
  }
};

/** The card on screen. `yield` takes its words for a newer one, or answers null while a report is on its way. */
let current: { box: HTMLElement; yield(): { words: string; element: ElementDescriptor | null } | null } | null = null;

const make = <K extends keyof HTMLElementTagNameMap>(tag: K, props: Partial<HTMLElementTagNameMap[K]> = {}): HTMLElementTagNameMap[K] =>
  Object.assign(document.createElement(tag), props);

/** The style, once per shadow root. */
function ensureStyle(shadow: ShadowRoot): void {
  if (shadow.querySelector("style[data-report]")) return;
  const style = make("style", { textContent: REPORT_CSS });
  style.dataset.report = "1";
  shadow.append(style);
}

/**
 * The pill says what to do while the panel is down to it, as the pointer's own round does
 * (`panel.ts::pickHint`): the same attribute, the same sentence, and the pill's own words put back.
 */
function pillHint(shadow: ShadowRoot): (text: string | null) => void {
  let before: string | null = null;
  return (text) => {
    const pill = shadow.querySelector<HTMLElement>(".mini-launcher");
    const label = pill?.lastElementChild as HTMLElement | null | undefined;
    if (!pill || !label) return;
    if (text !== null) {
      before ??= label.textContent;
      label.textContent = text;
      pill.setAttribute("data-picking", "");
    } else {
      if (before !== null) label.textContent = before;
      before = null;
      pill.removeAttribute("data-picking");
    }
  };
}

/** Draw the card and wait: for Send, or for a no. */
export function showReportCard(deps: CardDeps, request: CardRequest): Promise<CardAnswer> {
  applyTranslations(deps.translations(), deps.language());
  const { surface } = deps;
  ensureStyle(surface.shadow);
  if (!request.quiet) surface.open();
  const before = current?.box.isConnected ? current : null;
  const taken = before?.yield();
  // One is on its way: it is shown, and this one was not needed.
  if (before && !taken) {
    before.box.scrollIntoView?.({ block: "nearest" });
    return Promise.resolve({ send: false });
  }

  // ONE KIND IS NO CHOICE (2026-10-15, a "bugs only" key): the card says what it is and asks nothing more.
  const kinds = request.categories ?? [];
  let category: ReportCategory | undefined = request.category ?? (kinds.length === 1 ? kinds[0] : undefined);
  const title = kinds.length === 1 ? t("Report a problem") : t("Report this problem");
  const box = make("div", { className: "mini-ask mini-report" });
  box.setAttribute("role", "group");
  box.setAttribute("aria-label", title);
  const head = make("p", { textContent: title });
  const text = make("textarea", { value: taken?.words || request.summary, maxLength: 4000 });
  text.setAttribute("aria-label", title);
  const choice = make("div", { className: "mini-report-kinds" });
  choice.setAttribute("role", "group");
  choice.setAttribute("aria-label", t("Type"));
  const paintKinds = (): void => {
    for (const b of choice.children) b.setAttribute("aria-pressed", String((b as HTMLElement).dataset.kind === category));
  };
  if (kinds.length > 1) {
    category ??= kinds.includes("bug") ? "bug" : kinds[0];
    for (const kind of kinds) {
      const b = make("button", { type: "button", textContent: kindName(kind) });
      b.dataset.kind = kind;
      b.addEventListener("click", () => {
        category = kind;
        paintKinds();
      });
      choice.append(b);
    }
    paintKinds();
  }
  const about = make("p", { className: "mini-note mini-report-about" });
  const wrong = make("p", { className: "mini-note mini-report-about" });
  wrong.setAttribute("role", "alert");
  const actions = make("div", { className: "mini-report-actions" });
  const point = make("button", { type: "button", textContent: t("Point at something on the page") });
  const send = make("button", { type: "button", className: "yes", textContent: t("Send") });
  const cancel = make("button", { type: "button", textContent: t("Cancel") });
  // Cancel and Send are one answer and wrap together; on a narrow panel "Point at…" takes the line above.
  const answer = make("div", { className: "mini-report-answer" });
  answer.append(cancel, send);
  if (request.picker) actions.append(point);
  actions.append(answer);
  box.append(head, ...(kinds.length > 1 ? [choice] : []), text, about, wrong, actions);
  // Not a line of the conversation: what is remembered is the draft, then the report that was filed.
  surface.card(box, "");
  keepDraft(deps.draftKey, text.value.trim());
  text.addEventListener("input", () => keepDraft(deps.draftKey, text.value.trim()));

  let element: ElementDescriptor | null = taken?.element ?? null;
  if (element) about.textContent = element.selector;
  let pointing = false;

  return new Promise<CardAnswer>((first) => {
    /** Who hears the next answer: this call, then each Retry's. */
    let resolve = first;
    const busy = (on: boolean): void => {
      text.readOnly = on;
      for (const b of [point, cancel, send, ...choice.children]) (b as HTMLButtonElement).disabled = on;
    };
    let over = false;
    const letGo = (): void => {
      if (over) return;
      over = true;
      keepDraft(deps.draftKey, "");
      box.replaceChildren(make("p", { className: "mini-note", textContent: t("Nothing was sent.") }));
      current = null;
      resolve({ send: false });
    };
    const done = (result: FeedbackOpenResult): Promise<CardAnswer> | null => {
      if (!result.filed && !/cancel|closed|dismiss/.test(result.reason ?? "")) {
        busy(false);
        wrong.textContent = t("That did not go through. Try again.");
        send.textContent = t("Retry");
        return new Promise((next) => (resolve = next));
      }
      if (!result.filed) letGo();
      else {
        over = true;
        keepDraft(deps.draftKey, "");
        box.remove();
        current = null;
      }
      return null;
    };
    const go = (at: ElementDescriptor | null, pick: boolean): void => {
      wrong.textContent = "";
      send.textContent = t("Sending…");
      busy(true);
      resolve({ send: true, message: words(), element: at, pick, ...(category ? { category } : {}), done });
    };
    current = {
      box,
      yield: () => {
        if (send.disabled) return null;
        over = true;
        const kept = { words: text.value.trim(), element };
        box.remove();
        resolve({ send: false });
        return kept;
      },
    };
    request.signal?.addEventListener("abort", () => {
      if (!send.disabled) letGo();
    });
    const words = (): string => text.value.trim() || request.summary;

    send.addEventListener("click", () => {
      if (pointing) return;
      // An empty box is nothing to send: the box keeps the focus rather than the visitor being told off.
      if (!words()) return void text.focus();
      go(element, false);
    });
    cancel.addEventListener("click", () => {
      if (!pointing) letGo();
    });
    point.addEventListener("click", () => {
      if (pointing) return;
      // The library's sheet points for itself: Point at it is Send with `pick`, in the visitor's words.
      if (request.handOff) {
        if (!words()) return void text.focus();
        return go(null, true);
      }
      pointing = true;
      surface.closePanel();
      const hint = pillHint(surface.shadow);
      const host = surface.shadow.querySelector<HTMLElement>(".mini");
      void import("../feedback/pick.js")
        .then(async (mod) => {
          const picked = host
            ? await mod.pickElement({ page: deps.page, host, hint, language: deps.language(), translations: deps.translations() })
            : null;
          if (picked) {
            element = picked.element;
            about.textContent = picked.label;
          }
        })
        .catch(() => undefined)
        .finally(() => {
          pointing = false;
          hint(null);
          surface.open();
          send.focus();
        });
    });

    // Not from a visitor in the middle of a line in the composer, and not on a page that only put the draft back.
    const typing = surface.shadow.activeElement as HTMLInputElement | null;
    if (!request.quiet && !typing?.value) (request.pickFirst ? point : text).focus();
  });
}
