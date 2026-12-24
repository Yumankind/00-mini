/**
 * PAGE PROMPTS, DRAWN (2026-09-27). The only file of the feature that touches a document.
 *
 * TWO PLACES, ONE LINE:
 *
 *   · IN THE TRANSCRIPT, as the business's row (`mini-row them`), with the question under it when there is
 *     one. Put there through the panel's own `card` door (`VisitorSurface`), so the parked transcript and
 *     the starter chips are handled the way every other module's row is.
 *   · BESIDE THE LAUNCHER while the panel is closed, in the nudge the panel already has (`.mini-nudge`): a
 *     line in a closed panel is a line nobody reads, and opening a panel on somebody's website by itself is
 *     the one thing this must not do. Pressing the line opens the panel; its ✕ and opening the panel put
 *     it away, which is what the panel already does with the nudge.
 *
 * TEXT, NEVER HTML: every word the worker sent is `textContent`. The markdown renderer the agent's answers
 * go through is not used either, because this is the business's plain sentence and a `*` in it is a `*`.
 */

import { t } from "../../../src/i18n/i18n.js";
import type { VisitorSurface } from "../panel/panel.js";
import { bubbleText, type PromptController } from "./controller.js";
import { COMMENT_MAX, SCALE, type PagePrompt } from "./model.js";

/** The launcher's line is a teaser, not the bubble: the whole sentence is in the panel. */
const TEASER_MAX = 140;

export const PROMPT_CSS = `
.mini-pp-text{white-space:pre-wrap;unicode-bidi:plaintext}
.mini-pp-fb{margin-top:8px}
.mini-pp-text+.mini-pp-fb{padding-top:8px;border-top:1px solid var(--mini-line)}
.mini-pp-q{margin:0 0 8px;white-space:pre-wrap;unicode-bidi:plaintext}
.mini-pp-scale{display:flex;gap:6px}
.mini-pp-scale button{flex:1;min-width:34px;height:34px;border-radius:var(--mini-r-sm);border:1px solid var(--mini-line);background:transparent;color:var(--mini-ink);font:600 13px/1 var(--mini-font);cursor:pointer}
.mini-pp-scale button:hover{border-color:var(--mini-accent)}
.mini-pp-scale button[aria-pressed="true"]{background:var(--mini-ink);border-color:var(--mini-ink);color:var(--mini-void)}
.mini-pp-ends{display:flex;justify-content:space-between;font-size:11px;color:var(--mini-dim);margin-top:4px}
.mini-pp-form{display:flex;flex-direction:column;gap:6px;margin-top:8px}
.mini-pp-form textarea{font:inherit;font-size:16px;padding:7px 9px;border-radius:var(--mini-r-sm);border:1px solid var(--mini-line);background:var(--mini-void);color:var(--mini-ink);resize:vertical}
.mini-pp-form button{align-self:flex-end;border:0;border-radius:var(--mini-pill);padding:7px 14px;background:var(--mini-ink);color:var(--mini-void);font:600 12px/1.2 var(--mini-font);cursor:pointer}
.mini-pp-scale button:disabled,.mini-pp-form button:disabled{opacity:.6;cursor:default}
.mini-pp-thanks{margin:0;color:var(--mini-dim)}
.mini-pp-error{margin:6px 0 0;color:var(--mini-red);font-size:12px}
.mini-nudge[data-pp]>span{cursor:pointer}
`;

const el = <K extends keyof HTMLElementTagNameMap>(tag: K, props: Partial<HTMLElementTagNameMap[K]> = {}, children: (Node | string)[] = []): HTMLElementTagNameMap[K] => {
  const node = document.createElement(tag);
  Object.assign(node, props);
  for (const c of children) node.append(c);
  return node;
};

export interface PromptView {
  show(prompt: PagePrompt): void;
  update(): void;
}

export interface PromptViewOptions {
  surface: VisitorSurface;
  isOpen(): boolean;
  /** Bound late: the controller is built with this view's two methods. */
  controller(): PromptController;
}

export function createPromptView(o: PromptViewOptions): PromptView {
  const { surface } = o;
  if (!surface.shadow.querySelector("style[data-mini-pp]")) {
    const style = el("style", { textContent: PROMPT_CSS });
    style.setAttribute("data-mini-pp", "1");
    surface.shadow.append(style);
  }
  let box: HTMLElement | null = null;

  const drawQuestion = (): void => {
    const ctl = o.controller();
    const st = ctl.state;
    const question = st.prompt?.feedback?.question;
    if (!box || !question) return;
    // The comment's field keeps its focus and its caret across a redraw that does not remove it.
    const hadFocus = surface.shadow.activeElement?.tagName === "TEXTAREA" && box.contains(surface.shadow.activeElement);
    box.replaceChildren();
    // A question-only prompt already said its question as the row's words.
    if (st.prompt?.message.trim()) box.append(el("p", { className: "mini-pp-q", dir: "auto", textContent: question }));
    if (st.answered) {
      const thanks = el("p", { className: "mini-pp-thanks", textContent: t("Thanks for your feedback.") });
      thanks.setAttribute("role", "status");
      box.append(thanks);
      return;
    }
    const scale = el("div", { className: "mini-pp-scale" });
    for (let n = 1; n <= SCALE; n++) {
      const b = el("button", { type: "button", textContent: String(n), disabled: st.sending });
      b.setAttribute("aria-pressed", st.picked === n ? "true" : "false");
      b.setAttribute("aria-label", t("{n} out of {total}", { n: String(n), total: String(SCALE) }));
      b.addEventListener("click", () => ctl.score(n));
      scale.append(b);
    }
    const ends = el("div", { className: "mini-pp-ends" }, [el("span", { textContent: t("Not at all") }), el("span", { textContent: t("Very much") })]);
    ends.setAttribute("aria-hidden", "true");
    box.append(scale, ends);
    if (st.picked) {
      const field = el("textarea", { rows: 2, maxLength: COMMENT_MAX, value: st.comment, placeholder: t("Anything to add? (optional)") });
      field.setAttribute("aria-label", t("Anything to add? (optional)"));
      field.addEventListener("input", () => ctl.comment(field.value));
      const form = el("form", { className: "mini-pp-form" }, [field, el("button", { type: "submit", textContent: t("Send"), disabled: st.sending })]);
      form.addEventListener("submit", (e) => {
        e.preventDefault();
        void ctl.send();
      });
      box.append(form);
      if (hadFocus) field.focus({ preventScroll: true });
    }
    if (st.error) {
      const err = el("p", { className: "mini-pp-error", textContent: st.error });
      err.setAttribute("role", "alert");
      box.append(err);
    }
  };

  /** The nudge beside the launcher, lent for this line while the panel is closed. */
  const teaser = (words: string): void => {
    const nudge = surface.shadow.querySelector<HTMLElement>(".mini-nudge");
    const line = nudge?.querySelector<HTMLElement>("span");
    if (!nudge || !line || o.isOpen() || !surface.shadow.querySelector(".mini-launcher")) return;
    line.textContent = words.length > TEASER_MAX ? `${words.slice(0, TEASER_MAX - 1).trimEnd()}…` : words;
    line.dir = "auto";
    line.setAttribute("role", "button");
    line.setAttribute("aria-live", "polite");
    line.tabIndex = 0;
    if (!nudge.dataset.pp) {
      nudge.dataset.pp = "1";
      line.addEventListener("click", () => surface.open());
      line.addEventListener("keydown", (e) => {
        if (e.key === "Enter" || e.key === " ") {
          e.preventDefault();
          surface.open();
        }
      });
    }
    nudge.hidden = false;
  };

  return {
    show(prompt) {
      const words = bubbleText(prompt);
      const row = el("div", { className: "mini-row them" });
      row.dataset.pagePrompt = prompt.id;
      row.append(el("div", { className: "mini-pp-text", dir: "auto", textContent: words }));
      if (prompt.feedback) {
        box = el("div", { className: "mini-pp-fb" });
        box.setAttribute("role", "group");
        box.setAttribute("aria-label", prompt.feedback.question);
        row.append(box);
      }
      surface.card(row, words);
      drawQuestion();
      teaser(words);
    },
    update: drawQuestion,
  };
}
