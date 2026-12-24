/**
 * WHEN A TOOL CALL IS A DOCUMENT SOMEBODY WOULD WANT TO LOOK AT.
 *
 * SO THIS MODULE ANSWERS FOUR QUESTIONS, PURELY, so the components only paint:
 *
 *   1. Does this tool call touch a file at all, and which one — `fileRefOf(name, args)`. Only the
 *      three filesystem tools that name a document (`write`, `edit`, `read`); `bash` is deliberately
 *      not here, because `cat x.md` is a command whose output is already in the activity card and
 *      parsing a shell line to guess at a path is how a card ends up pointing at the wrong file.
 *   2. Is it TEXT a person reads — `isPreviewableFile(path)`. By extension, and never for a picture:
 *      images already have their road (`MarkdownBlock` resolves them into blob URLs) and a second
 *      one would draw them twice.
 *   3. What does it look like — `kindOf(path)`, four answers, because the card and the viewer draw
 *      markdown, code, plain text and HTML differently and nothing else differently.
 *   4. What is the first screenful — `excerpt(text)`, first lines then a character cap, with the
 *      count of what is not shown, so the card promises exactly as much as it delivers.
 *
 * WHY THE SIZE CAP IS HERE AND NOT IN THE COMPONENT. A card that reads a 40 MB log into a `<pre>` is
 * a frozen tab, and the decision "too big to show" is a rule about documents, not about rendering.
 */

/** What was done to the file. The card's badge and the viewer's header both say it. */
export type FileOp = "write" | "edit" | "read";

/** How the card and the viewer draw it. Four, because there are four drawings and no more. */
export type FileKind = "markdown" | "code" | "text" | "html";

/** One document a thread row points at. */
export interface FileRef {
  path: string;
  op: FileOp;
  /** The tool's own output, kept as the fallback for a card whose read fails. */
  detail?: string;
  /**
   * How many calls on this file have ENDED well (2026-09-24). A card is keyed by it, so a file
   * written again later in the same run is read again rather than shown as it was the first time.
   */
  stamp?: number;
}

/** Bigger than this and the card and the viewer say so rather than trying. */
export const PREVIEW_MAX_BYTES = 512_000;

/** The tools that name a document a person would read. */
const OP_BY_TOOL: Record<string, FileOp> = { write: "write", edit: "edit", read: "read" };

const MARKDOWN = new Set(["md", "markdown", "mdx"]);
const HTML = new Set(["html", "htm"]);
const CODE = new Set([
  "js", "jsx", "mjs", "cjs", "ts", "tsx", "css", "scss", "json", "jsonc", "jsonl",
  "yaml", "yml", "toml", "xml", "svg", "sh", "bash", "zsh", "py", "rs", "go", "rb",
  "sql", "vue", "ini", "conf", "env", "gitignore", "00ignore",
]);
const PLAIN = new Set(["txt", "text", "eml", "mbox", "log", "csv", "tsv", "rtf", "srt", "vtt", "ics"]);

/** `workspace/mail/notes.txt` → `txt`; a dotfile with no second dot has no extension. */
export function extensionOf(path: string): string {
  const name = path.slice(path.lastIndexOf("/") + 1);
  if (name.startsWith(".") && !name.includes(".", 1)) return name.slice(1).toLowerCase();
  const dot = name.lastIndexOf(".");
  return dot === -1 ? "" : name.slice(dot + 1).toLowerCase();
}

/** Text-ish by extension. Anything not named here is treated as bytes and gets no card. */
export function isPreviewableFile(path: string): boolean {
  const ext = extensionOf(path);
  return MARKDOWN.has(ext) || HTML.has(ext) || CODE.has(ext) || PLAIN.has(ext);
}

/** Text AND small enough to put on a screen. `size` of 0 means "not stat'ed yet", which passes. */
export function worthACard(path: string, size = 0): boolean {
  return isPreviewableFile(path) && size <= PREVIEW_MAX_BYTES;
}

export function kindOf(path: string): FileKind {
  const ext = extensionOf(path);
  if (MARKDOWN.has(ext)) return "markdown";
  if (HTML.has(ext)) return "html";
  if (CODE.has(ext)) return "code";
  return "text";
}

/** The word on the kind badge — the person's word, not the extension. */
export function kindLabel(path: string): string {
  const ext = extensionOf(path);
  const kind = kindOf(path);
  if (kind === "markdown") return "Markdown";
  if (kind === "html") return "HTML";
  if (kind === "code") return ext ? ext.toUpperCase() : "Code";
  if (ext === "eml" || ext === "mbox") return "Email";
  if (ext === "csv" || ext === "tsv") return ext.toUpperCase();
  return "Text";
}

/**
 * The fence language for a code excerpt put through `renderMarkdown`, so the card gets the
 * highlighter without reaching for `lib/highlight.ts` itself. An extension the highlighter has never
 * heard of is passed through and left plain, which is what it does with any unknown language.
 */
export function langOf(path: string): string {
  const ext = extensionOf(path);
  if (MARKDOWN.has(ext)) return "md";
  if (HTML.has(ext)) return "html";
  return ext;
}

/**
 * The title over the card: the file's own name, made readable. `meeting-notes.md` is "Meeting notes"
 * — the path is printed under it in full, so the title is allowed to be the friendly half.
 */
export function titleOf(path: string): string {
  const name = path.slice(path.lastIndexOf("/") + 1);
  const dot = name.lastIndexOf(".");
  const stem = dot > 0 ? name.slice(0, dot) : name;
  const words = stem.replace(/[-_]+/g, " ").replace(/\s+/g, " ").trim();
  if (!words) return name;
  return words.charAt(0).toUpperCase() + words.slice(1);
}

/**
 * A model may name a file relative to its sandbox (`email.md`) or from the agent root
 * (`workspace/email.md`), and the tool resolves both to the same place — so the card has to as well,
 * or it reads a path that is not there. This mirrors `resolveInSandbox` for the shapes a preview can
 * meet, and refuses anything that climbs out (`..`), which the tool would have refused too.
 */
export function resolveToolPath(raw: string, sandbox = "workspace"): string | null {
  const trimmed = (raw ?? "").trim();
  if (!trimmed || trimmed.includes("\0")) return null;
  const absolute = trimmed.startsWith("/");
  const out: string[] = [];
  for (const segment of trimmed.split("/")) {
    if (!segment || segment === ".") continue;
    if (segment === "..") {
      if (!out.length) return null;
      out.pop();
      continue;
    }
    out.push(segment);
  }
  if (!out.length) return null;
  const root = sandbox.replace(/^\/+|\/+$/g, "");
  const joined = out.join("/");
  if (!root) return joined;
  if (absolute) return joined === root || joined.startsWith(`${root}/`) ? joined : null;
  return joined === root || joined.startsWith(`${root}/`) ? joined : `${root}/${joined}`;
}

/** The document a tool call is about, or `null` when it is not about one. */
export function fileRefOf(name: string, args: Record<string, unknown>, sandbox = "workspace"): FileRef | null {
  const op = OP_BY_TOOL[name];
  if (!op) return null;
  const raw = args?.path;
  if (typeof raw !== "string") return null;
  const path = resolveToolPath(raw, sandbox);
  if (!path || !isPreviewableFile(path)) return null;
  return { path, op };
}

/**
 * A path as a one-line tile draws it: the folder part and the name, split so the FOLDER is what
 * gives way on a narrow screen (an ellipsis in the middle) and the name stays readable. The agent's
 * own `workspace/` prefix is dropped — every file here is in the workspace.
 */
export function tilePath(path: string, sandbox = "workspace"): { dir: string; name: string } {
  const root = `${sandbox.replace(/^\/+|\/+$/g, "")}/`;
  const shown = root !== "/" && path.startsWith(root) ? path.slice(root.length) : path;
  const cut = shown.lastIndexOf("/");
  return cut === -1 ? { dir: "", name: shown } : { dir: shown.slice(0, cut + 1), name: shown.slice(cut + 1) };
}

/** A file with no trailing newline still has its last line; the empty string is one empty line. */
export function lineCountOf(text: string): number {
  return text === "" ? 1 : text.split("\n").length;
}

export interface Excerpt {
  /** What the card shows. */
  text: string;
  /** How many lines of the file that is. */
  shown: number;
  /** How many lines the file has. */
  total: number;
  /** `total - shown`, the number the footer promises. */
  more: number;
  /** True when the character cap cut in before the line cap did. */
  clipped: boolean;
}

/**
 * The first screenful, under BOTH caps.
 *
 * Lines first, because a document is read in lines; characters second, because twelve lines of
 * minified JSON is one line of screen and forty of scrollbar. When the character cap bites, the cut
 * is made at the last line boundary that fits — a half-sentence reads as a bug, a whole short
 * paragraph reads as an excerpt.
 */
export function excerpt(text: string, opts: { lines?: number; chars?: number } = {}): Excerpt {
  const maxLines = opts.lines ?? 12;
  const maxChars = opts.chars ?? 800;
  const all = text.split("\n");
  const total = lineCountOf(text);
  let taken = all.slice(0, maxLines);
  let clipped = false;
  let body = taken.join("\n");
  if (body.length > maxChars) {
    clipped = true;
    const fitted: string[] = [];
    let used = 0;
    for (const line of taken) {
      if (fitted.length && used + line.length + 1 > maxChars) break;
      fitted.push(line);
      used += line.length + 1;
    }
    taken = fitted;
    body = fitted.join("\n");
    // One very long first line: cut it, because showing nothing is worse than showing its head.
    if (body.length > maxChars) body = `${body.slice(0, maxChars)}…`;
  }
  const shown = taken.length;
  return { text: body, shown, total, more: Math.max(0, total - shown), clipped };
}

/** `3 more lines` / `1 more line` / `null` when the card shows the whole file. */
export function moreLabel(cut: Excerpt): string | null {
  if (cut.more <= 0) return null;
  return `${cut.more} more ${cut.more === 1 ? "line" : "lines"}`;
}

/** `12 lines` — the footer's middle word, and the viewer header's. */
export function linesLabel(total: number): string {
  return `${total} ${total === 1 ? "line" : "lines"}`;
}

/**
 * A line with its markdown taken out — the least a RENDERED line and its source still share.
 *
 * `**10:30**` reads on screen as `10:30`, so a selection made in the rendered view can never be
 * found in the source by an exact search, which is most selections of most documents. Stripping the
 * marks from both sides is not a parse and does not try to be: it is enough to recognise a line.
 */
export function plainLine(line: string): string {
  return line
    .replace(/!?\[([^\]]*)\]\([^)]*\)/g, "$1")
    .replace(/[*_`~#>]/g, "")
    .replace(/\s+/g, " ")
    .trim();
}

/**
 * WHERE A SELECTION SITS IN THE FILE — `[first, last]`, 1-based, or `null`.
 *
 * Two passes, in order of how much they can be trusted. An exact, UNIQUE match against the source is
 * the real answer and is used whenever it exists (every selection made in the source view, and any
 * plain-prose selection in the rendered one). Otherwise the first and last lines of the selection are
 * matched with their markdown stripped, and the first line must be unique in the file — an anchor
 * that could be one of three places would give a line number that is confidently wrong, and a line
 * number that is confidently wrong is worse than the `null` the block simply omits.
 */
export function locateLines(source: string, selected: string): [number, number] | null {
  const needle = (selected ?? "").trim();
  if (!source || !needle) return null;
  const at = source.indexOf(needle);
  if (at !== -1 && source.indexOf(needle, at + 1) === -1) {
    const first = lineCountOf(source.slice(0, at));
    return [first, first + needle.split("\n").length - 1];
  }
  const lines = source.split("\n").map(plainLine);
  const wanted = needle.split("\n").map(plainLine).filter(Boolean);
  if (!wanted.length) return null;
  let first = -1;
  for (let i = 0; i < lines.length; i++) {
    if (!lines[i] || !lines[i]!.includes(wanted[0]!)) continue;
    if (first !== -1) return null; // ambiguous anchor: no answer beats a wrong one
    first = i;
  }
  if (first === -1) return null;
  let last = first;
  const tail = wanted[wanted.length - 1]!;
  for (let i = first; i < lines.length; i++) {
    if (lines[i] && lines[i]!.includes(tail)) {
      last = i;
      break;
    }
  }
  return [first + 1, Math.max(first, last) + 1];
}

/**
 * The excerpt as a fenced block, so a card can put code through `renderMarkdown` and get the
 * highlighter and nothing else. A body that already holds a fence of its own would end the block
 * early, so the fence grows past the longest run of backticks inside it.
 */
export function fencedExcerpt(path: string, body: string): string {
  const longest = Math.max(0, ...[...body.matchAll(/`+/g)].map((m) => m[0].length));
  const fence = "`".repeat(Math.max(3, longest + 1));
  return `${fence}${langOf(path)}\n${body}\n${fence}`;
}
