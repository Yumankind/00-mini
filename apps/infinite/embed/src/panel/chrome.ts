/**
 * Ten settings in `appearance` decide a corner, a shape, a size, a colour and a bubble — and the
 * whole of that decision is SIX ATTRIBUTES AND THREE VARIABLES on the one `.mini` element. Nothing
 * here measures anything, nothing here draws: `mini-css.ts` owns every pixel, so an owner changing
 * their mind costs six `setAttribute` calls and no layout of ours.
 *
 * WHY IT IS A PURE FUNCTION AND NOT A METHOD ON THE PANEL. Two surfaces apply it: the live widget
 * (`panel/panel.ts`, in the core) and the wizard's little mock page (`panel/setup.ts`, in
 * `m/setup.js`), which must show the owner exactly what they are about to get. One function means
 * the preview cannot drift from the thing, and it means the mapping is a table test rather than a
 * browser somebody has to sit in front of — the same trade `evaluateTriggers` and `leadPrompt` made.
 *
 * THE NUDGE AND THE REPLY DOT ARE HERE TOO, for the same reason: both are one-line rules about when
 * something is on screen, and a rule with a `setTimeout` wrapped round it is a rule no test can read.
 */

import { pathMatches } from "../journey/triggers.js";
import type { MiniLauncher, MiniNudge, SiteAppearance } from "../site-config.js";
import { MINI_FONT_STACK } from "./font.js";

/** The attributes and the variables, ready to be written. Strings, because that is what a DOM takes. */
export interface MiniChrome {
  /** `data-pos`, `data-launcher`, `data-size`, `data-radius`, `data-panel`, and `data-theme` when chosen. */
  attrs: Record<string, string>;
  /** `--mini-offset-x`, `--mini-offset-y`, `--mini-font` (Inter, `font.ts`), and `--mini-accent` when the owner picked one. */
  vars: Record<string, string>;
}

/**
 * A FACE LAUNCHER WITH NO FACE IS A BLANK BUTTON, so it becomes the label (the wizard says so on the
 * screen where the choice is made). It is resolved HERE rather than in the validator because it is a
 * fact about two fields together, and `site.json` must keep the owner's own answer: a site that turns
 * the face back on gets its round button back, which a document rewritten on load could not do.
 */
export function effectiveLauncher(appearance: Pick<SiteAppearance, "avatar" | "launcher">): MiniLauncher {
  return appearance.launcher === "face" && appearance.avatar.kind === "none" ? "label" : appearance.launcher;
}

export function miniChrome(appearance: SiteAppearance): MiniChrome {
  const attrs: Record<string, string> = {
    "data-pos": appearance.position,
    "data-launcher": effectiveLauncher(appearance),
    "data-size": appearance.size,
    "data-radius": appearance.radius,
    "data-panel": appearance.panel,
  };
  // `auto` writes NOTHING: the stylesheet's own `prefers-color-scheme` block is the auto answer, and
  // a `data-theme="auto"` attribute would be a third state two selectors would have to know about.
  if (appearance.theme !== "auto") attrs["data-theme"] = appearance.theme;
  const vars: Record<string, string> = {
    "--mini-offset-x": `${appearance.offset.x}px`,
    "--mini-offset-y": `${appearance.offset.y}px`,
    // INTER, ALWAYS: the face `font.ts` registered in the host document, by its own name.
    "--mini-font": MINI_FONT_STACK,
  };
  if (appearance.accent) vars["--mini-accent"] = appearance.accent;
  return { attrs, vars };
}

/**
 * The attributes written and the variables set, on one element, every time.
 *
 * `data-theme` and `--mini-accent` are TAKEN OFF FIRST because they are the two that can go away
 * again: everything else in `miniChrome` is always present, and the wizard's preview repaints on
 * every keystroke — an accent the owner cleared has to go back to the token rather than stick at the
 * last hex it was.
 */
export function applyChrome(node: HTMLElement, chrome: MiniChrome): void {
  node.removeAttribute("data-theme");
  node.style.removeProperty("--mini-accent");
  for (const [name, value] of Object.entries(chrome.attrs)) node.setAttribute(name, value);
  for (const [name, value] of Object.entries(chrome.vars)) node.style.setProperty(name, value);
}

/**
 * IS THE LAUNCHER MOUNTED ON THIS PAGE (`appearance.hideOn`)?
 *
 * The globs are the TRIGGERS' globs (`journey/triggers.ts`, `pathMatches`), so an owner who has
 * written `/checkout*` in one screen writes the same thing in the other. What is hidden is the
 * WIDGET and nothing else: the journey buffer, the crawl and the rules go on running, because a
 * checkout page an owner does not want a pill on is still a page they want to see in the timeline.
 */
export function hiddenOnPath(globs: readonly string[], path: string): boolean {
  return globs.some((glob) => pathMatches(glob, path));
}

/** Where a `once: "session"` nudge remembers itself. One key per ref, like the parked transcript. */
export function nudgeKey(ref: string): string {
  return `infinite-agent:nudge:${ref}`;
}

/**
 * SHOULD THE BUBBLE BE ON SCREEN? Every reason it is not, in the order a person would give them.
 *
 * `dismissed` is the ✕ or an open in THIS page load; `seen` is a `once: "session"` bubble that was
 * dismissed in an earlier one. Opening the panel counts as dismissing, which is the whole point of
 * the thing: a visitor who reached for the agent has had the invitation.
 */
export function nudgeShows(input: {
  nudge?: MiniNudge | undefined;
  elapsedMs: number;
  open: boolean;
  dismissed: boolean;
  seen: boolean;
}): boolean {
  const nudge = input.nudge;
  if (!nudge || input.open || input.dismissed) return false;
  if (nudge.once === "session" && input.seen) return false;
  return input.elapsedMs >= nudge.afterMs;
}

/**
 * SHOULD THE LAUNCHER WEAR THE REPLY DOT?
 *
 * Only when a reply ARRIVED WHILE THE PANEL WAS CLOSED — which is a narrow window on purpose: the
 * poll runs while the panel is open and never otherwise (`registry/poll.ts`), so this is the answer
 * in flight when the visitor closed the panel, and it is cleared the moment they open it again.
 * Nothing here starts a poll of its own; a background poll for a dot would be a call a visitor pays
 * for so that a corner of somebody's website can be green.
 */
export function replyDotShows(input: { enabled: boolean; open: boolean }): boolean {
  return input.enabled && !input.open;
}
