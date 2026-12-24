/**
 * A SHEET'S FOCUS, AS A RULE (the chat links' `watchDialogs`, `overblast-site/public/js/chat-ui.js`): what a
 * dialog counts as focusable, and where Tab goes from the edges. Pure, so it is a test.
 */

/** What Tab can land on inside a sheet. */
export const FOCUSABLE =
  'a[href],button:not([disabled]),input:not([disabled]):not([type="hidden"]),select:not([disabled]),textarea:not([disabled]),iframe,summary,[tabindex]:not([tabindex="-1"])';

/**
 * Where focus goes on Tab (or Shift+Tab), given the focused control's place among `count` focusables
 * (`-1` when focus is outside the sheet): the index to focus, or null to let the browser move normally.
 * It wraps at both ends, so focus never leaves an open dialog.
 */
export function trapTarget(index: number, count: number, shift: boolean): number | null {
  if (count <= 0) return null;
  if (index < 0) return shift ? count - 1 : 0;
  if (shift && index === 0) return count - 1;
  if (!shift && index === count - 1) return 0;
  return null;
}
