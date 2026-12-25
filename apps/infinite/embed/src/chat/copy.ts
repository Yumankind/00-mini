/**
 * THE COPY BUTTON ON A CODE BLOCK (2026-12-25).
 *
 * `renderMarkdownPlain` writes the button; the app wires it in `MarkdownBlock.vue`, and in the website chat nobody
 * did: it was drawn, unstyled, and pressing it did nothing. One listener on the transcript serves every block, the
 * ones not written yet included, and the word is put in the panel's language when a block arrives.
 */
import { t } from "../../../src/i18n/i18n.js";

const SAID_MS = 1600;

/** The text of the block, on the clipboard; where the page may not write there, selected for the visitor's own copy. */
async function copyText(win: Window, pre: HTMLElement): Promise<boolean> {
  try {
    await win.navigator.clipboard.writeText((pre.textContent ?? "").replace(/\n$/, ""));
    return true;
  } catch {
    const range = win.document.createRange();
    range.selectNodeContents(pre);
    const selection = win.getSelection();
    selection?.removeAllRanges();
    selection?.addRange(range);
    try {
      return win.document.execCommand("copy");
    } catch {
      return false;
    }
  }
}

/**
 * A LINK TO THIS SITE STAYS IN THIS TAB (2026-12-25). The renderer opens every link in a new one, which is right for
 * somebody else's page and loses the conversation for our own: the chat lives in this tab. `open` is the page bridge's,
 * so an app moves without a load and a plain site loads with the chat kept. On a phone the chat covers the page, so
 * there the link keeps its new tab: the visitor sees what they pressed.
 */
export function siteLinks(body: HTMLElement, win: Window, open: (href: string) => unknown, phone: () => boolean): void {
  body.addEventListener("click", (event) => {
    if (event.defaultPrevented || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
    const link = (event.target as Element | null)?.closest?.<HTMLAnchorElement>(".mini-md a[href]");
    if (!link || link.origin !== win.location.origin || phone()) return;
    event.preventDefault();
    void open(link.href);
  });
}

export function copyButtons(body: HTMLElement, win: Window, label: () => string): void {
  const name = (): void => {
    for (const button of body.querySelectorAll<HTMLButtonElement>(".md-copy:not([data-named])")) {
      button.dataset.named = "";
      button.textContent = label();
    }
  };
  name();
  new MutationObserver(name).observe(body, { childList: true, subtree: true });

  body.addEventListener("click", (event) => {
    const button = (event.target as Element | null)?.closest?.<HTMLButtonElement>(".md-copy");
    const pre = button?.closest(".md-code")?.querySelector<HTMLElement>("pre");
    if (!button || !pre) return;
    void copyText(win, pre).then((copied) => {
      if (!copied) return; // the text is selected: the visitor's own copy finishes it
      button.textContent = t("Copied");
      win.setTimeout(() => {
        button.textContent = label();
      }, SAID_MS);
    });
  });
}
