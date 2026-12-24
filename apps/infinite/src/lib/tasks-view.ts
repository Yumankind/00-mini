/**
 * THE TASKS VIEW'S PURE HALF — who a task is for, which group it lands in, and what a row says.
 *
 */
import type { TaskObject } from "@00/shared";
import { taskSummary, whoDoesIt, type AgentIdentity, type TaskDoer, type TaskSummary } from "@00/agent-runtime";

/** One task, as a row draws it: the store's summary plus the one thing a row needs on top of it. */
export interface TaskRow extends TaskSummary {
  /** `agent` or `human`, decided by {@link whoDoesIt} — never by whether a name is filled in. */
  doer: TaskDoer;
}

/** The three lists the pane draws, in the order it draws them. */
export interface TaskGroups {
  /** Open work the PERSON is expected to do. The heading people look at first. */
  mine: TaskRow[];
  /** Open work the agent has been given. */
  agent: TaskRow[];
  /** Finished, cancelled, archived — and drafts, which are saved work rather than work owed. */
  done: TaskRow[];
}

/** A task as a row. One reading, and it is this one. */
export function taskRow(task: TaskObject, agent: AgentIdentity): TaskRow {
  return { ...taskSummary(task), doer: whoDoesIt(task, agent) };
}

/**
 * The three groups, each newest first.
 *
 * A CLOSED TASK IS IN `done` WHOEVER IT WAS FOR, and that is the rule worth stating: "For you" is a
 * list of things to DO, so a task the agent finished has no business sitting under the person's
 * heading with a line through it. The done list is one list for the same reason — nobody reviewing
 * finished work cares which of the two did it, and the row still says.
 */
export function groupTasks(rows: TaskRow[]): TaskGroups {
  const byNewest = [...rows].sort((a, b) => (b.createdAt ?? "").localeCompare(a.createdAt ?? ""));
  return {
    mine: byNewest.filter((r) => !r.closed && r.doer === "human"),
    agent: byNewest.filter((r) => !r.closed && r.doer === "agent"),
    done: byNewest.filter((r) => r.closed),
  };
}

/** The two numbers the sidebar carries: open work, split by who owes it. */
export function taskCounts(rows: TaskRow[]): { mine: number; agent: number } {
  const groups = groupTasks(rows);
  return { mine: groups.mine.length, agent: groups.agent.length };
}

/**
 * WHERE A ROW CAME FROM, as one short string. Never null: a task with no origin at all came from the
 * person, and saying so is what makes the website ones stand out.
 *
 * A task from a website whose item never said which site (every item of the first worker round) says
 * `from your website` rather than inventing a domain.
 */
export function rowSource(row: TaskRow, labels: { website: string; you: string }): string {
  const host = row.tags.find((tag) => tag !== WEBSITE_TASK_TAG && !tag.includes(" "));
  if (host) return host;
  if (row.sourceMessageId) return labels.website;
  return labels.you;
}

/** The engine's own tag for a request somebody asked for in their own words (`SIMPLE_REQUEST_TAG`). */
export const WEBSITE_TASK_TAG = "request";

/**
 * "Tomorrow", "in 3 days", "2 days late" — a due date as the amount of time left, in the units a
 * sidebar row can carry. The UNIT IS RETURNED AND THE WORDS ARE NOT, exactly as `ageOf` does it in
 * `lib/inbox.ts`: a key built at runtime is a key `scripts/i18n-keys.mjs` cannot see, and a key no
 * reader can see is a key no translator is ever given.
 *
 * Days rather than hours, because a task's date is a day in a person's head even when it carries a
 * time; and `today` is its own answer rather than "in 0 days".
 */
export interface DueIn {
  unit: "today" | "tomorrow" | "days" | "late";
  /** Whole days, always positive. Zero for `today`, one for `tomorrow`. */
  value: number;
}

export function dueIn(iso: string | null, now = Date.now()): DueIn | null {
  if (!iso) return null;
  const at = Date.parse(iso);
  if (!Number.isFinite(at)) return null;
  // Midnight to midnight in the READER's own zone: a task due at 23:00 tonight is due today, not in
  // "0.96 days", and one due at 01:00 tomorrow is due tomorrow however few hours that is.
  const startOf = (ms: number): number => {
    const d = new Date(ms);
    return new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
  };
  const days = Math.round((startOf(at) - startOf(now)) / 86_400_000);
  if (days < 0) return { unit: "late", value: -days };
  if (days === 0) return { unit: "today", value: 0 };
  if (days === 1) return { unit: "tomorrow", value: 1 };
  return { unit: "days", value: days };
}

/** Whether a due date has passed — what makes a row's date red rather than grey. */
export function isLate(row: TaskRow, now = Date.now()): boolean {
  return !row.closed && dueIn(row.dueAt, now)?.unit === "late";
}
