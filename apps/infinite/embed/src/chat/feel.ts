/**
 * A short vibration for a MOMENT, never for an ordinary button: something was really sent, something went wrong, or
 * the answer came after a wait long enough to have looked away. Only on a touch screen, only while the page is in
 * front, and never for a person whose phone asks for less movement. The page asks the browser and the phone's own
 * vibration setting has the last word. An iPhone's browsers give a website no vibration at all: there it is silence.
 */
export type Moment = "answer" | "done" | "problem";

const PATTERN: Record<Moment, number | number[]> = { answer: 10, done: [14, 70, 24], problem: [28, 60, 28] };
/** An answer quicker than this was watched arriving. */
export const LOOKED_AWAY_MS = 2500;
/** Two moments this close are one: the card and the words of the same request. */
const TOGETHER_MS = 1200;
const LAST = "__mini_felt";

export function feel(moment: Moment, win: Window = window, now = Date.now()): boolean {
  const nav = win.navigator as Navigator & { vibrate?: (p: number | number[]) => boolean };
  const says = (q: string): boolean => !!win.matchMedia?.(q).matches;
  if (!nav.vibrate || win.document.hidden || !says("(pointer: coarse)") || says("(prefers-reduced-motion: reduce)")) return false;
  // On the window, because the chat and the screens over it are two bundles with one hand holding the phone.
  const felt = win as unknown as Record<string, number | undefined>;
  if (now - (felt[LAST] ?? 0) < TOGETHER_MS) return false;
  felt[LAST] = now;
  try {
    return nav.vibrate(PATTERN[moment]);
  } catch {
    return false;
  }
}

/** Cards that say something was really done, not only looked up. */
export const isDone = (tool: string): boolean =>
  tool === "create_todo" || tool === "edit_task" || tool === "request_task_edit" || tool === "report_problem";

/**
 * WHAT IS SAID NOW COMES IN; WHAT IS PUT BACK IS SIMPLY THERE. A row or a card added while the chat is open gets
 * `data-in` for the stylesheet. A conversation redrawn (history, a page coming back) arrives as a batch and is left alone.
 */
export function bringIn(added: Node[], open: boolean): number {
  const said = added.filter(
    (n): n is Element => n instanceof Element && !n.hasAttribute("data-history") && /\bmini-(row|tcard|ask|promo)\b/.test(n.className),
  );
  if (!open || said.length > 2) return 0;
  for (const n of said) n.setAttribute("data-in", "");
  return said.length;
}
