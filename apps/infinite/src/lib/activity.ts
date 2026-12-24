/**
 * WHAT THE AGENT DID, IN ONE LINE — the thread's activity card.
 *
 * `lib/conversation.ts` already folds repeated calls of the SAME tool into one row ("read ×7").
 * That is the right grouping for the reducer and the wrong one for a reader: a turn that reads three
 * files, greps the workspace and writes one back is five rows of tool names where a person wanted
 * one sentence — "Read 3 files", and the rest behind a disclosure.
 *
 * So this is a SECOND fold, over the rows rather than over the events: consecutive tool rows become
 * one card, and the card is named after what the tools in it have in common. It is pure and it is
 * tested, because the naming is the whole of the feature — the component only draws the label it is
 * given and the rows behind it.
 */
import type { Row } from "./conversation.js";
import type { FileOp, FileRef } from "./file-preview.js";
import { t, tn } from "../i18n/i18n.js";

export type ToolRow = Row & { kind: "tool" };

export interface ActivityRow {
  kind: "activity";
  id: string;
  /** "Read 3 files", "Ran a command" — the sentence on the closed card. */
  label: string;
  state: "running" | "failed" | "done";
  /** Wall time of everything in the card. */
  ms: number;
  /** Every tool row folded in, in order, for the open card. */
  tools: ToolRow[];
  /**
   * THE DOCUMENTS THIS RUN OF TOOLS PRODUCED OR READ (2026-09-11 — the inline file cards).
   *
   * Empty for every activity that touched no readable file, which is most of them: a grep, a git
   * status and an `ls` leave nothing to show. When it is not empty the thread draws a `FileCard`
   * under the card for each one, because "Edited 1 file" with the email invisible underneath it is
   * the whole of the complaint this answers.
   */
  files: FileRef[];
}

/** What the thread draws: the reducer's rows, with runs of tool rows replaced by one card. */
export type ThreadRow = Exclude<Row, { kind: "tool" }> | ActivityRow;

type Family =
  | "read"
  | "search"
  | "edit"
  | "run"
  | "fetch"
  | "send"
  | "git"
  | "memory"
  | "secrets"
  | "media-models"
  | "image"
  | "video"
  | "other";

const FAMILY: Record<string, Family> = {
  read: "read",
  read_public: "read",
  stat: "read",
  ls: "read",
  find: "search",
  grep: "search",
  search_workspace: "search",
  write: "edit",
  edit: "edit",
  copy: "edit",
  move: "edit",
  delete: "edit",
  bash: "run",
  http_get: "fetch",
  // Its own family and not `fetch`: a card reading "Fetched 1 page" over a POST would describe a
  // send as a read, which is the one thing about this tool nobody should have to look twice at.
  http_post: "send",
  remember: "memory",
  list_secrets: "secrets",
  // The media tools on the workspace's AI credits (2026-09-24): the card said "media_models" and
  // "image_generate", the runtime's names, where every other tool says what it did.
  media_models: "media-models",
  image_generate: "image",
  video_generate: "video",
};

export function familyOf(name: string): Family {
  if (name.startsWith("git_")) return "git";
  return FAMILY[name] ?? "other";
}

/** `1 file` / `3 files` — the one place a count meets its noun, so no caller writes an "s". */
function count(n: number, one: string, many = `${one}s`): string {
  return `${n} ${n === 1 ? one : many}`;
}

/**
 * The sentence on a closed card. It says what was DONE, never which tool did it: "read ×3" is the
 * runtime's vocabulary and "Read 3 files" is a person's.
 */
export function activityLabel(tools: ToolRow[]): string {
  if (!tools.length) return "Worked";
  /**
   * A MIXED RUN SAYS WHAT EACH PART DID (2026-09-24). It used to read "Worked on 2 things" for a
   * run that wrote seven files and made one folder — a count of tool FAMILIES, which is nobody's
   * unit — while "and 5 more files" sat right under it. Each family now says its own sentence with
   * its own count, in the order the run did them, and past three the rest are counted rather than
   * listed, so the line stays one line.
   */
  const order: Family[] = [];
  const byFamily = new Map<Family, ToolRow[]>();
  for (const row of tools) {
    const family = familyOf(row.name);
    if (!byFamily.has(family)) {
      byFamily.set(family, []);
      order.push(family);
    }
    byFamily.get(family)!.push(row);
  }
  const parts = order.map((family) => familyPhrase(family, byFamily.get(family)!));
  const shown = parts.length > 3 ? [...parts.slice(0, 2), `${parts.length - 2} more`] : parts;
  const line = shown.length > 1 ? `${shown.slice(0, -1).join(", ")} and ${shown[shown.length - 1]}` : shown[0]!;
  // A tool's own name is never re-cased: `teleport` is what it is called.
  return order[0] === "other" ? line : line.charAt(0).toUpperCase() + line.slice(1);
}

/** One family's part of the line, lower-case first so it can stand second in a list. */
function familyPhrase(family: Family, tools: ToolRow[]): string {
  const calls = tools.reduce((sum, row) => sum + row.calls, 0);
  switch (family) {
    case "read":
      return `read ${count(calls, "file")}`;
    case "search":
      return "searched the workspace";
    case "edit":
      return `edited ${count(calls, "file")}`;
    case "run":
      return `ran ${count(calls, "command")}`;
    case "fetch":
      return `fetched ${count(calls, "page")}`;
    case "send":
      return `sent ${count(calls, "request")}`;
    case "git":
      return "worked with Git";
    case "memory":
      return "wrote to its memory";
    case "secrets":
      return "looked in the vault";
    // Translated, unlike the older families above: these three were written with the i18n pass, and
    // the keys are lower-case first for the same reason every phrase here is (the line capitalises
    // whichever phrase stands first).
    case "media-models":
      return t("checked the media models");
    case "image":
      return tn(calls, "generated an image", "generated {n} images");
    case "video":
      return tn(calls, "generated a video", "generated {n} videos");
    default:
      // An unknown tool is named rather than described — a wrong verb is worse than a bare name.
      return tools.map((row) => (row.calls > 1 ? `${row.name} ×${row.calls}` : row.name)).join(", ");
  }
}

export function activityState(tools: ToolRow[]): ActivityRow["state"] {
  if (tools.some((row) => row.running > 0)) return "running";
  return tools.some((row) => row.failed > 0) ? "failed" : "done";
}

/** A tool row's name in the vocabulary a card's badge uses. `null` = not a document operation. */
function opOf(name: string): FileOp | null {
  if (name === "write") return "write";
  if (name === "edit") return "edit";
  if (name === "read") return "read";
  return null;
}

/**
 * THE DOCUMENTS BEHIND A CARD, deduplicated and in the order the agent touched them.
 *
 * A file written and then read back in the same run is ONE card, and the op that survives is the
 * first one — "Written" is the interesting half of "written, then read to check". A row that FAILED
 * contributes nothing: there is no document at the end of a write that threw, and a card showing the
 * previous contents of a file the agent could not write would be actively misleading.
 *
 * The tool's last output rides along as `detail`, which is what a card falls back to when the file is
 * no longer readable (the agent moved it, or a later turn deleted it).
 */
export function filesOf(tools: ToolRow[]): FileRef[] {
  const out: FileRef[] = [];
  const at = new Map<string, number>();
  for (const row of tools) {
    const op = opOf(row.name);
    if (!op) continue;
    for (const path of row.paths ?? []) {
      const ref = fileOfRow(row, op, path);
      if (!ref) continue;
      const index = at.get(path);
      if (index === undefined) {
        at.set(path, out.length);
        out.push(ref);
        continue;
      }
      // The same file again, later in the run. A write or an edit outranks a read — "read, then
      // edited" is an edit, and must get the edit's card — the newest output is the fallback, and
      // the stamps add up so the card reads the file again.
      const before = out[index]!;
      const merged: FileRef = { path, op: before.op === "read" ? op : before.op };
      const detail = ref.detail ?? before.detail;
      if (detail) merged.detail = detail;
      if (before.stamp !== undefined || ref.stamp !== undefined) merged.stamp = (before.stamp ?? 0) + (ref.stamp ?? 0);
      out[index] = merged;
    }
  }
  return out;
}

/**
 * One path of one row, or null when there is nothing to show for it YET or at all.
 *
 * A row the reducer built carries `touched` (lib/conversation.ts), paired by call id: a path is shown
 * once a call on it has ENDED WELL — never while its call is still running, because a card that reads
 * a file its write has not written yet reports the file as gone — and it carries its own call's
 * output. A row without `touched` (built by hand, or before the field existed) keeps the old rule,
 * and hands the row's single output only to a row with a single path.
 */
function fileOfRow(row: ToolRow, op: FileOp, path: string): FileRef | null {
  if (row.touched) {
    const touch = row.touched[path];
    if (!touch || touch.done === 0) return null;
    return touch.detail ? { path, op, detail: touch.detail, stamp: touch.done } : { path, op, stamp: touch.done };
  }
  if (row.failed > 0) return null;
  return row.detail && (row.paths ?? []).length === 1 ? { path, op, detail: row.detail } : { path, op };
}

/**
 * How many cards a thread draws under one activity, and what it says about the rest.
 *
 * Three, because a turn that rewrote eleven files is a build and not a document — the cap keeps the
 * thread a conversation, and "and 8 more" is an honest pointer at the Files pane rather than eleven
 * excerpts nobody scrolls past.
 */
export const MAX_FILE_CARDS = 3;

export function visibleFiles(files: FileRef[], max = MAX_FILE_CARDS): { shown: FileRef[]; more: number } {
  return { shown: files.slice(0, max), more: Math.max(0, files.length - max) };
}

/**
 * HOW MANY FILES A RUN THAT ONLY READ THEM SHOWS, one line each.
 *
 *   *"show this md cards only when a file is edited; if a file is read, show it only in a one line
 *   tile (click to open)"*
 *
 * A read is not news: the agent looked at `BOOTSTRAP.md`, and a card with its first twelve lines
 * under that sentence pushed the answer a screen down. A WRITE is the news — the email, the page — so
 * a written or edited file keeps its card, and a file that was only read is one quiet line with the
 * name on it, which opens the same viewer the card's Open does. Eight lines before "and N more":
 * several reads in a row stay visible as lines, never folded into a disclosure to open.
 */
export const MAX_READ_TILES = 8;

/** One file under an activity, and which of the two looks it gets. */
export interface FileView {
  file: FileRef;
  look: "card" | "tile";
}

/**
 * The files under a card, in the order the agent touched them: written or edited ones as cards (at
 * most `MAX_FILE_CARDS`), read-only ones as one-line tiles (at most `MAX_READ_TILES`), and how many
 * of either did not fit.
 */
export function fileViews(files: FileRef[], maxCards = MAX_FILE_CARDS, maxTiles = MAX_READ_TILES): { shown: FileView[]; more: number } {
  const shown: FileView[] = [];
  let cards = 0;
  let tiles = 0;
  let more = 0;
  for (const file of files) {
    const look = file.op === "read" ? "tile" : "card";
    if (look === "card" ? cards >= maxCards : tiles >= maxTiles) {
      more += 1;
      continue;
    }
    if (look === "card") cards += 1;
    else tiles += 1;
    shown.push({ file, look });
  }
  return { shown, more };
}

/** The one word under a card's excerpt: `Markdown · written`. */
export function fileOpLabel(op: FileOp): string {
  return op === "write" ? "written" : op === "edit" ? "edited" : "read";
}


/** Rows in, rows to draw out. Anything that is not a tool row passes through untouched. */
export function foldActivity(rows: Row[]): ThreadRow[] {
  const out: ThreadRow[] = [];
  let run: ToolRow[] = [];
  const flush = (): void => {
    if (!run.length) return;
    out.push({
      kind: "activity",
      // The first row's id, so a card keeps its identity (and its open/closed state) while the run
      // it belongs to is still growing.
      id: `a${run[0]!.id}`,
      label: activityLabel(run),
      state: activityState(run),
      ms: run.reduce((sum, row) => sum + row.ms, 0),
      tools: run,
      files: filesOf(run),
    });
    run = [];
  };
  for (const row of rows) {
    if (row.kind === "tool") {
      run.push(row);
      continue;
    }
    flush();
    out.push(row);
  }
  flush();
  return out;
}

/** `1.4s`, `240ms` — a duration a person reads at a glance rather than counts the digits of. */
export function formatMs(ms: number): string {
  if (ms < 1000) return `${Math.round(ms)}ms`;
  if (ms < 60_000) return `${(ms / 1000).toFixed(1)}s`;
  const minutes = Math.floor(ms / 60_000);
  return `${minutes}m ${Math.round((ms % 60_000) / 1000)}s`;
}
