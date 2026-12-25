/**
 * With the chat on the page the feedback library hides its own floating button and its error pill, and the chat
 * carries both of their jobs:
 *
 *   · THE ENTRY: "Report a problem" in the panel's tools row (above the composer, beside the menu and a new
 *     request), shown only while a report can be made (`report/caps.ts`). It opens the same report card as
 *     `report_problem`, without the agent (`trigger: button`).
 *   · THE NUDGE: `InfiniteAgent.feedback.nudge({ text, reason })`, the library's error prompt said as a small bubble
 *     from the launcher. The library has already applied the feedback contract's quiet rules; the chat's own rule
 *     on top is never while the panel is open or the visitor is typing in it. It answers when the bubble has GONE:
 *     `{ shown: false }` when it was not shown, else `{ shown: true, outcome }`, `tapped`, `dismissed` (the ✕, or the
 *     visitor opened the chat instead) or `expired` (it went by itself after `NUDGE_MS`, the clock paused while the
 *     pointer or the focus is on it). A tap opens the report with `trigger: error_prompt`.
 *
 * The bubble wears the nudge's own clothes (`.mini-nudge`, `mini-css.ts`), so it is the theme's and the brand's like
 * the rest of the corner, says itself politely (`aria-live`), and moves only where motion is welcome.
 */

import { t } from "../../../src/i18n/i18n.js";

/** How long a bubble stays when nobody touches it. */
export const NUDGE_MS = 8000;
/** The longest line a bubble says; a library's sentence past it is cut on a word. */
export const NUDGE_MAX = 140;

export type NudgeOutcome = "tapped" | "dismissed" | "expired";
export interface NudgeResult {
  shown: boolean;
  outcome?: NudgeOutcome;
}
export interface NudgeRequest {
  text?: unknown;
  reason?: unknown;
}

/** The bubble's and the entry's few rules: the tools row for a site with no visitor module, and the motion. */
export const NUDGE_CSS = `
.mini-tools { display: flex; flex-wrap: wrap; gap: 6px; padding: 7px 12px 8px; background: var(--mini-card); border-top: 1px solid var(--mini-line); }
.mini-report-entry { border: 1px solid var(--mini-line); border-radius: 999px; padding: 5px 11px; background: transparent; color: var(--mini-ink); font: 600 12px/1.2 var(--mini-font); cursor: pointer; }
.mini-report-entry:hover { border-color: var(--mini-accent); }
.mini-report-nudge { border-inline-start: 3px solid var(--mini-brand, var(--mini-accent)); }
.mini-report-nudge > button:first-child { flex: 1; border: 0; padding: 0; background: transparent; color: var(--mini-ink); font: inherit; text-align: start; cursor: pointer; }
@media (pointer: coarse) { .mini-report-entry { min-height: 40px; padding: 5px 14px; } }
@media (prefers-reduced-motion: no-preference) {
  .mini-report-nudge { animation: mini-rise .16s ease-out; }
}
`;

/** The line a bubble says: text, trimmed, one line, at most `NUDGE_MAX` characters. Empty means none. */
export function nudgeText(raw: unknown): string {
  const text = typeof raw === "string" ? raw.replace(/\s+/g, " ").trim() : "";
  if (text.length <= NUDGE_MAX) return text;
  const cut = text.slice(0, NUDGE_MAX - 1);
  return `${cut.slice(0, cut.lastIndexOf(" ") > 40 ? cut.lastIndexOf(" ") : cut.length)}…`;
}

/** Whether the chat would show one now: the rule `nudge` applies before drawing anything. Pure. */
export function nudgeAllowed(s: { text: string; available: boolean; open: boolean; typing: boolean; launcher: boolean; showing: boolean }): boolean {
  return !!s.text && s.available && !s.open && !s.typing && s.launcher && !s.showing;
}

export interface NudgeDeps {
  shadow: ShadowRoot;
  /** A report can be made now (`report/api.ts::capabilities().available`). */
  available(): boolean;
  isOpen(): boolean;
  /** The tap: the report, opened with `trigger: error_prompt`. */
  report(): void;
  /** Put the panel's language into this bundle's table before a word is drawn. */
  speak?(): void;
  now?: () => number;
}

/** The style, once per shadow root. */
export function ensureNudgeCss(shadow: ShadowRoot): void {
  if (shadow.querySelector("style[data-report-nudge]")) return;
  const style = document.createElement("style");
  style.setAttribute("data-report-nudge", "");
  style.textContent = NUDGE_CSS;
  // Before a worn brand, so the brand's sheet stays the last word (`panel/brand-wear.ts`).
  const brand = shadow.querySelector("style[data-mini-brand]");
  if (brand) brand.before(style);
  else shadow.append(style);
}

/** `nudge`, bound to one panel. One bubble at a time; a second ask while one is up is not shown. */
export function createNudger(deps: NudgeDeps): (req?: NudgeRequest) => Promise<NudgeResult> {
  let showing = false;
  return (req = {}) => {
    const { shadow } = deps;
    const wrap = shadow.querySelector<HTMLElement>(".mini");
    const launcher = shadow.querySelector<HTMLElement>(".mini-launcher");
    const panel = shadow.querySelector<HTMLElement>(".mini-panel");
    const text = nudgeText(req.text);
    const allowed = nudgeAllowed({
      text,
      available: deps.available(),
      open: deps.isOpen(),
      typing: !!wrap?.hasAttribute("data-typing"),
      launcher: !!launcher?.isConnected && launcher.style.display !== "none",
      showing,
    });
    if (!allowed || !wrap || !launcher) return Promise.resolve({ shown: false });
    showing = true;
    deps.speak?.();
    ensureNudgeCss(shadow);

    const bubble = document.createElement("div");
    bubble.className = "mini-nudge mini-report-nudge";
    bubble.setAttribute("role", "status");
    bubble.setAttribute("aria-live", "polite");
    if (typeof req.reason === "string") bubble.dataset.reason = req.reason.slice(0, 40);
    const say = document.createElement("button");
    say.type = "button";
    say.textContent = text;
    const shut = document.createElement("button");
    shut.type = "button";
    shut.className = "mini-nudge-x";
    shut.textContent = "✕";
    shut.setAttribute("aria-label", t("Dismiss"));
    bubble.append(say, shut);
    launcher.before(bubble);

    return new Promise<NudgeResult>((resolve) => {
      let left = NUDGE_MS;
      let since = (deps.now ?? Date.now)();
      let timer: ReturnType<typeof setTimeout> | undefined;
      let held = 0;
      const end = (outcome: NudgeOutcome): void => {
        if (!showing) return;
        showing = false;
        clearTimeout(timer);
        watch?.disconnect();
        bubble.remove();
        resolve({ shown: true, outcome });
        if (outcome === "tapped") deps.report();
      };
      const run = (): void => {
        since = (deps.now ?? Date.now)();
        timer = setTimeout(() => end("expired"), left);
      };
      // THE CLOCK STOPS WHILE SOMEBODY IS ON IT: a pointer reading it, or a keyboard that reached it.
      const pause = (): void => {
        if (held++ > 0) return;
        clearTimeout(timer);
        left = Math.max(1500, left - ((deps.now ?? Date.now)() - since));
      };
      const resume = (): void => {
        if (--held === 0) run();
      };
      bubble.addEventListener("pointerenter", pause);
      bubble.addEventListener("pointerleave", resume);
      bubble.addEventListener("focusin", pause);
      bubble.addEventListener("focusout", resume);
      say.addEventListener("click", () => end("tapped"));
      shut.addEventListener("click", () => end("dismissed"));
      // The visitor opened the chat another way: the bubble has had its answer.
      const watch = panel && typeof MutationObserver === "function" ? new MutationObserver(() => panel.dataset.open === "1" && end("dismissed")) : null;
      watch?.observe(panel!, { attributes: true, attributeFilter: ["data-open"] });
      run();
    });
  };
}

/**
 * THE ENTRY, in the tools row. `paint` is called whenever the answer may have changed (an announcement, a forget):
 * the button shows while a report can be made, and the row shows while anything in it does.
 */
export function mountEntry(deps: { tools: HTMLElement; shadow: ShadowRoot; available(): boolean; open(): void; speak?(): void }): { paint(): void } {
  ensureNudgeCss(deps.shadow);
  const entry = document.createElement("button");
  entry.type = "button";
  entry.className = "mini-report-entry";
  entry.hidden = true;
  entry.addEventListener("click", () => deps.open());
  deps.tools.append(entry);
  return {
    paint: () => {
      deps.speak?.();
      entry.textContent = t("Report a problem");
      entry.hidden = !deps.available();
      deps.tools.hidden = ![...deps.tools.children].some((c) => !(c as HTMLElement).hidden);
    },
  };
}
