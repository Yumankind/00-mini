/**
 * THE FILES A PERSON ON THE TEAM SENT (2026-12-25), read off the reply poll and drawn into the row that says who
 * they are from. Both halves are in `m/registry.js`, which has the answer in its hands: `e.js` passes one function on.
 *
 * WHAT IS TRUSTED IS LITTLE. A URL is `https:` or it is no file, a name is one plain line (no line breaks, none of the
 * marks that turn a name round so "exe.pdf" reads as what it is not), and there are at most four, whatever came.
 * A picture is a small image that opens; everything else is a link with the file's name, in a new tab that knows
 * nothing about this one.
 */
import { t } from "../../../src/i18n/i18n.js";

export interface TeamFile {
  name: string;
  type: "image" | "video" | "audio" | "file";
  url: string;
}

export const TEAM_FILES_MAX = 4;
export const FILE_NAME_MAX = 120;

/** The answer's `files`, re-typed. Anything it is not sure of is left out; an older server has none. */
export function teamFiles(raw: unknown): TeamFile[] {
  const out: TeamFile[] = [];
  for (const item of Array.isArray(raw) ? raw : []) {
    const f = (item ?? {}) as { name?: unknown; type?: unknown; url?: unknown };
    if (out.length >= TEAM_FILES_MAX) break;
    if (typeof f.url !== "string" || f.url.length > 2048 || !/^https:\/\/[^\s]+$/.test(f.url)) continue;
    const name = (typeof f.name === "string" ? f.name : "")
      .replace(/[\u200e\u200f\u202a-\u202e\u2066-\u2069]/g, "")
      .replace(/[\s\u0000-\u001f\u007f]+/g, " ")
      .trim()
      .slice(0, FILE_NAME_MAX);
    out.push({ name: name || t("File"), type: f.type === "image" || f.type === "video" || f.type === "audio" ? f.type : "file", url: f.url });
  }
  return out;
}

/** What the line says in words when it came with none: the transcript, the screen reader and the next page read it. */
export const filesLine = (files: TeamFile[]): string => files.map((f) => f.name).join(", ");

/**
 * Into the row. `drawn` is a row the history door drew: its pictures and voice notes are there already, and its
 * other files are not. Once per row, however often the line is answered.
 */
export function drawTeamFiles(row: HTMLElement, files: TeamFile[], wordless: boolean, drawn = false): void {
  if (row.dataset.files) return;
  row.dataset.files = "1";
  // The names are the links below; said twice they are a riddle. (`hidden`, so a later repaint of the words keeps it.)
  const words = row.querySelector<HTMLElement>(".mini-md");
  if (wordless && !drawn && words && row.classList.contains("owner")) words.hidden = true;
  for (const f of files) {
    if (drawn && (f.type === "image" || f.type === "audio")) continue;
    const link = Object.assign(document.createElement("a"), { href: f.url, target: "_blank", rel: "noopener noreferrer", className: "mini-file", textContent: f.name });
    if (f.type === "image") {
      const img = Object.assign(document.createElement("img"), { src: f.url, alt: f.name, className: "mini-pic", loading: "lazy" as const });
      // A picture that will not load is still a file with a name.
      img.onerror = () => link.replaceChildren(f.name);
      link.replaceChildren(img);
    }
    row.append(link);
  }
}
