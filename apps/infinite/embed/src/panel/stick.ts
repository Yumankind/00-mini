/**
 * `SLACK` is a line and a half: a finger that stopped a few pixels short of the end still means "at the end".
 */

export const SLACK = 40;

export interface Scrolled {
  scrollTop: number;
  scrollHeight: number;
  clientHeight: number;
}

/** True when the view is within `SLACK` of its end, or has nothing to scroll. */
export function atBottom(el: Scrolled): boolean {
  return el.scrollHeight - el.scrollTop - el.clientHeight < SLACK;
}
