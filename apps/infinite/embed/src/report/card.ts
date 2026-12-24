/**
 * THE REPORT CARD, DRAWN: "Report this problem", the summary in a box the visitor can edit, "Point at
 * it" where the page can be pointed at, Send and Cancel.
 *
 * It is drawn in the transcript through the panel's visitor surface (`VisitorSurface.card`), in the
 * closed shadow root like everything else, and built with `textContent` only: the summary is the
 * model's words, and nothing of them may become markup. It answers once, on Send or Cancel; nothing
 * else resolves it, which is the whole of "the model can propose, never file" on the screen.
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
.mini-report-kinds button[aria-pressed="true"] { border-color: var(--mini-brand, var(--mini-ink)); background: var(--mini-brand-soft, var(--mini-panel)); }
`;

export interface CardDeps {
  surface: VisitorSurface;
  page: Pick<PageBridge, "ring">;
  language: () => string | null;
  translations: () => Record<string, string>;
}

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

/** Draw the card and wait. The returned promise resolves on Send or Cancel and on nothing else. */
export function showReportCard(deps: CardDeps, request: CardRequest): Promise<CardAnswer> {
  applyTranslations(deps.translations(), deps.language());
  const { surface } = deps;
  ensureStyle(surface.shadow);
  surface.open();

  // ONE KIND IS NO CHOICE (2026-10-15, a "bugs only" key): the card says what it is and asks nothing more.
  const kinds = request.categories ?? [];
  let category: ReportCategory | undefined = request.category ?? (kinds.length === 1 ? kinds[0] : undefined);
  const title = kinds.length === 1 ? t("Report a problem") : t("Report this problem");
  const box = make("div", { className: "mini-ask mini-report" });
  box.setAttribute("role", "group");
  box.setAttribute("aria-label", title);
  const head = make("p", { textContent: title });
  const text = make("textarea", { value: request.summary, maxLength: 4000 });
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
  const actions = make("div", { className: "mini-report-actions" });
  const point = make("button", { type: "button", textContent: t("Point at something on the page") });
  const send = make("button", { type: "button", className: "yes", textContent: t("Send") });
  const cancel = make("button", { type: "button", textContent: t("Cancel") });
  // Cancel and Send are one answer and wrap together; on a narrow panel "Point at…" takes the line above.
  const answer = make("div", { className: "mini-report-answer" });
  answer.append(cancel, send);
  if (request.picker) actions.append(point);
  actions.append(answer);
  box.append(head, ...(kinds.length > 1 ? [choice] : []), text, about, actions);
  surface.card(box, `${title}: ${request.summary}`);

  let element: ElementDescriptor | null = null;
  let pointing = false;

  return new Promise<CardAnswer>((resolve) => {
    const finish = (answer: CardAnswer, note: string): void => {
      box.replaceChildren(make("p", { className: "mini-note", textContent: note }));
      resolve(answer);
    };
    const words = (): string => text.value.trim() || request.summary;

    send.addEventListener("click", () => {
      if (pointing) return;
      // An empty box is nothing to send: the box keeps the focus rather than the visitor being told off.
      if (!words()) return void text.focus();
      finish({ send: true, message: words(), element, pick: false, ...(category ? { category } : {}) }, t("Sending…"));
    });
    cancel.addEventListener("click", () => {
      if (pointing) return;
      finish({ send: false }, t("Nothing was sent."));
    });
    point.addEventListener("click", () => {
      if (pointing) return;
      // The library's sheet points for itself: Point at it is Send with `pick`, in the visitor's words.
      if (request.handOff) {
        if (!words()) return void text.focus();
        finish({ send: true, message: words(), element: null, pick: true, ...(category ? { category } : {}) }, t("Sending…"));
        return;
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

    (request.pickFirst ? point : text).focus();
  });
}
