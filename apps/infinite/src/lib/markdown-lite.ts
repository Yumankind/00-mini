/**
 * Markdown, small enough to read in one sitting — the thread's answers and the editor's preview.
 *
 * WHY NOT A DEPENDENCY. The app's promise is "no install, offline, works with nothing"; marked and
 * markdown-it are 30–60 KB gzipped for a feature that renders what an agent actually writes: prose,
 * lists, tables, quotes, links, pictures and fenced code. This is those, nested lists and task lists
 * included, in one file with no imports.
 *
 * WHY IT ESCAPES FIRST AND ALWAYS. The text being rendered is what a MODEL wrote, and the model has
 * read web pages. So every character of input is HTML-escaped BEFORE any markup is added, and no
 * rule ever emits an attribute it did not build itself: a link's href is checked against a scheme
 * allowlist (`javascript:` is dropped to `#`), an image that is not http(s) is emitted with NO `src`
 * at all (see `MarkdownBlock.vue`, which fills one in from the agent's own filesystem), and raw HTML
 * in the source stays visible as text rather than becoming markup. That makes this renderer safe to
 * put in the app's own document — the PREVIEW pane, which renders untrusted HTML on purpose, is a
 * sandboxed iframe instead, and the two must not be confused.
 *
 * WHAT IT DOES NOT DO ITSELF. The copy button in a fenced block's header is emitted here but WIRED
 * by the component, through one delegated listener: a renderer that returned live handlers would be
 * a renderer that had to be trusted with the document, and this one only ever returns a string.
 *
 * AND THE COLOURING IS NOW A PARAMETER (2026-09-11). `renderMarkdown` still colours fenced code with
 * `lib/highlight.ts` and every caller in the app is unchanged; `renderMarkdownPlain` renders the same
 * markdown with the source merely ESCAPED, which is what the EMBED uses. The reason is bytes: the
 * embed loader is one script on a stranger's website with a 60 KB budget, and a 9 KB tokeniser
 * for prose answers about a shop's returns policy is not a trade that page load can make. Because the
 * import is reached from `renderMarkdown` ALONE, a bundle that only uses the plain one drops the
 * highlighter with it — which `test/embed/bundle-budget.test.ts` and the source-map check both pin.
 */
import { highlight } from "./highlight.js";

/** How a fenced block's source becomes HTML. It must escape everything it emits. */
export type Highlighter = (code: string, lang: string) => string;

const SAFE_SCHEME = /^(?:https?:|mailto:|#|\/|\.{0,2}\/)/i;
/** `blob:` and `data:` are ours — `MarkdownBlock.vue` writes them after it has read the bytes. */
const IMG_SCHEME = /^(?:https?:|blob:|data:image\/)/i;

export function escapeHtml(text: string): string {
  return text
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

/** A link target we are willing to put in an `href`. Anything else becomes `#`. */
export function safeHref(href: string): string {
  const trimmed = href.trim();
  return SAFE_SCHEME.test(trimmed) ? trimmed : "#";
}

/**
 * An image's two answers: a web picture keeps its URL, and anything else (`shot.png`,
 * `workspace/projects/site/logo.svg`) is a WORKSPACE PATH that only the agent's filesystem can
 * resolve. The second kind is emitted without a `src`, so the browser never fires a request for a
 * path it cannot reach, and `data-md-src` carries the path to whoever can.
 */
export function imageSrc(src: string): { src: string | null; path: string | null } {
  const trimmed = src.trim();
  if (IMG_SCHEME.test(trimmed)) return { src: trimmed, path: null };
  if (/^[a-z][a-z0-9+.-]*:/i.test(trimmed)) return { src: null, path: null }; // some other scheme: neither
  return { src: null, path: trimmed.replace(/^\.\//, "") };
}

/** Inline rules, applied to already-escaped text: code, bold, italic, strikethrough, links, images. */
export function renderInline(escaped: string): string {
  let out = escaped;
  // Code first: what is inside a backtick span must not then be read as emphasis.
  const codes: string[] = [];
  out = out.replace(/`([^`]+)`/g, (_all, body: string) => {
    codes.push(body);
    return `\u0000CODE${codes.length - 1}\u0000`;
  });
  out = out.replace(/!\[([^\]]*)\]\(([^)\s]+)\)/g, (_all, alt: string, src: string) => {
    const resolved = imageSrc(src);
    if (resolved.src) return `<img src="${resolved.src}" alt="${alt}" loading="lazy" />`;
    if (resolved.path) return `<img data-md-src="${resolved.path}" alt="${alt}" loading="lazy" />`;
    return `<img alt="${alt}" />`;
  });
  out = out.replace(/\[([^\]]+)\]\(([^)\s]+)\)/g, (_all, label: string, href: string) =>
    `<a href="${safeHref(href)}" target="_blank" rel="noopener noreferrer">${label}</a>`,
  );
  // A bare URL on its own is a link too — an agent writes them constantly and a blue word is easier
  // to reach than a copied line. Only http(s), and never inside an `href` we have just written.
  out = out.replace(/(^|[\s(])(https?:\/\/[^\s<>")]+)/g, (_all, before: string, url: string) =>
    `${before}<a href="${url}" target="_blank" rel="noopener noreferrer">${url}</a>`,
  );
  /**
   * THE TAGS BUILT ABOVE ARE LIFTED OUT BEFORE EMPHASIS RUNS (2026-09-11, with `_italic_`).
   *
   * Every `<` the MODEL wrote became `&lt;` in `escapeHtml`, so the only angle brackets left in
   * `out` are the ones the three rules above just emitted — and one of them carries an underscore:
   * `target="_blank"`. An italic rule that could see it would pair that underscore with the next
   * real `_` in the paragraph and swallow the whole link into an `<em>`. Lifting the tags out is
   * also what lets emphasis SPAN one (`_see [here](x) now_`), which merely excluding `<` would not.
   */
  const tags: string[] = [];
  out = out.replace(/<[^>]+>/g, (tag) => {
    tags.push(tag);
    return `\u0000TAG${tags.length - 1}\u0000`;
  });
  out = out.replace(/\*\*([^*]+)\*\*/g, "<strong>$1</strong>");
  out = out.replace(/(^|[^*])\*([^*]+)\*/g, "$1<em>$2</em>");
  /**
   * THE UNDERSCORE PAIR, with the one piece of care it needs (QA 2026-09-11, G8).
   *
   * The scaffolded `IDENTITY.md` — the first file anybody opens in the editor, and the one the
   * rendered view opens by default — says `**Vibe:** _(to be set during the onboarding interview)_`,
   * and the underscores were showing raw.
   *
   * `_` IS NOT `*`: it must not fire inside a word, or `some_var_name` and every other snake_case
   * identifier an agent writes turns into italics. So both ends are bounded — a non-word character
   * (or nothing) before the opener, a non-word character (or nothing) after the closer — which is
   * where CommonMark's "intraword emphasis is disallowed for `_`" lands too. A code span never
   * reaches this line at all: it was lifted out at the top of the function.
   */
  out = out.replace(/(^|[^A-Za-z0-9_])__([^_]+?)__(?![A-Za-z0-9_])/g, "$1<strong>$2</strong>");
  out = out.replace(/(^|[^A-Za-z0-9_])_([^_]+?)_(?![A-Za-z0-9_])/g, "$1<em>$2</em>");
  out = out.replace(/~~([^~]+)~~/g, "<del>$1</del>");
  out = out.replace(/\u0000TAG(\d+)\u0000/g, (_all, i: string) => tags[Number(i)] ?? "");
  return out.replace(/\u0000CODE(\d+)\u0000/g, (_all, i: string) => `<code>${codes[Number(i)]}</code>`);
}

/* ── A TOOL CALL LOOKS LIKE A TOOL CALL ───────────────────────────────────────────────────────────
 *
 * WHY THIS IS THE RENDERER'S PROBLEM. A local model with no native function calling is given the
 * PROMPT-TOOL FALLBACK (`packages/agent-models/src/tool-fallback.ts`): it is told to answer with
 * `{"tool_call": {"name": …, "arguments": {…}}}` and nothing else, and the provider strips those
 * objects out of the FINAL message before the runtime emits it. Two gaps are left, and both of them
 * are what a person actually sees:
 *
 * 1. THE STREAM ARRIVES FIRST. `runtime.ts` emits an `agent_delta` per chunk, so the raw JSON is
 *    typed into the bubble character by character and only replaced when `agent_message` lands. On a
 *    270M brain that is most of the turn.
 * 2. WHAT THE PARSER COULD NOT CONSUME STAYS. A truncated object, a missing brace, a `"tool_call"`
 *    whose body is not an object — the parser skips it and the text keeps it.
 *
 * So this pre-pass finds the same three shapes the parser accepts — a `<tool_call>` wrapper, a fenced
 * `json`/`tool_call` block, a bare balanced object whose root is `tool_call` or `function` — plus the
 * two the parser never sees: a TRAILING PARTIAL object (a call still being typed) and a malformed one
 * that is unmistakably a call. Each becomes a compact chip, never prose and never raw JSON.
 *
 * IT IS DELIBERATELY NARROW. Only a JSON OBJECT becomes a chip: a fenced block or an inline span that
 * merely talks about tool calls is left exactly as it was, which is why the scan skips every fenced
 * region it did not itself claim and every inline code span.
 */

/** A tool call as the pre-pass found it: where it is, what could be read, and whether it is done. */
export interface ToolCallSpan {
  /** Where the call starts in the source text. */
  start: number;
  /** One past its last character. */
  end: number;
  /** The tool's name — `""` while the text has not got that far. */
  name: string;
  /** The arguments as read. `{}` when there are none, or none could be salvaged. */
  args: Record<string, unknown>;
  /** The object runs to the end of the text unclosed: a call still being typed. */
  partial: boolean;
  /** Clearly a call, but not valid JSON. Drawn from what could be salvaged, never as raw JSON. */
  malformed: boolean;
  /** Identical consecutive calls fold into ONE span; this is how many it stands for. */
  count: number;
}

/** How much of one argument's value survives before an ellipsis. A chip is a label, not a payload. */
export const TOOL_ARG_MAX = 60;

const CALL_ROOT = /^\{\s*"(?:tool_call|function)"/;
const NAME_IN = /"name"\s*:\s*"([^"]*)/;
const ARGS_IN = /"(?:arguments|parameters|input)"\s*:\s*\{/;
/** Which fence languages may hold a call. `""` is here because a small model labels nothing. */
const CALL_LANGS = new Set(["", "json", "jsonc", "tool_call", "toolcall"]);

interface Span {
  start: number;
  end: number;
}

/** A region that is a call CONTAINER: the whole of it is replaced, backticks or wrapper tags and all. */
interface Region extends Span {
  /** Where the payload starts and ends inside it. */
  inner: number;
  innerEnd: number;
  /** Whether a bare `{"name": …, "arguments": …}` root counts here — true only where Hermes writes one. */
  bare: boolean;
  /** False when the container was still being typed and has no closing tag or fence yet. */
  closed: boolean;
}

function asObject(value: unknown): Record<string, unknown> | null {
  return typeof value === "object" && value !== null && !Array.isArray(value) ? (value as Record<string, unknown>) : null;
}

/**
 * Every top-level `{…}` between `from` and `to`, and where an unclosed one began. String-aware, so a
 * brace inside a quoted value neither opens nor closes an object — the same scan the fallback parser
 * does, kept here because this module imports nothing (the embed carries it).
 */
function objectsIn(text: string, from: number, to: number): { spans: Span[]; open: number } {
  const spans: Span[] = [];
  let depth = 0;
  let start = -1;
  let inString = false;
  let escaped = false;
  for (let i = from; i < to; i++) {
    const ch = text[i];
    if (inString) {
      if (escaped) escaped = false;
      else if (ch === "\\") escaped = true;
      else if (ch === '"') inString = false;
      continue;
    }
    if (ch === '"') inString = true;
    else if (ch === "{") {
      if (depth === 0) start = i;
      depth++;
    } else if (ch === "}") {
      depth--;
      if (depth === 0 && start !== -1) {
        spans.push({ start, end: i + 1 });
        start = -1;
      } else if (depth < 0) depth = 0;
    }
  }
  return { spans, open: depth > 0 ? start : -1 };
}

/** Valid JSON that IS a call → its name and arguments. Anything else → `null`. */
function readCall(source: string, bare: boolean): { name: string; args: Record<string, unknown> } | null {
  let parsed: unknown;
  try {
    parsed = JSON.parse(source);
  } catch {
    return null;
  }
  const root = asObject(parsed);
  if (!root) return null;
  const body = asObject(root.tool_call) ?? asObject(root.function) ?? (bare ? root : null);
  if (!body) return null;
  const name = typeof body.name === "string" ? body.name : "";
  if (!name) return null;
  const raw = body.arguments ?? body.parameters ?? body.input;
  // A model that has seen OpenAI's wire format writes the arguments as a JSON *string*.
  if (typeof raw === "string") {
    try {
      return { name, args: asObject(JSON.parse(raw)) ?? {} };
    } catch {
      return { name, args: {} };
    }
  }
  return { name, args: asObject(raw) ?? {} };
}

/** A call that will not parse, read with regexes: the name, and whichever arguments are legible. */
function salvageCall(source: string): { name: string; args: Record<string, unknown> } {
  const name = NAME_IN.exec(source)?.[1] ?? "";
  const args: Record<string, unknown> = {};
  const at = source.search(ARGS_IN);
  if (at !== -1) {
    const body = source.slice(at);
    const pair = /"([A-Za-z0-9_.\-]+)"\s*:\s*(?:"([^"\\]*)"|(-?\d+(?:\.\d+)?|true|false|null))/g;
    for (let m = pair.exec(body); m; m = pair.exec(body)) {
      if (m[2] !== undefined) args[m[1]!] = m[2];
      else if (m[3] !== undefined) args[m[1]!] = m[3] === "true" ? true : m[3] === "false" ? false : m[3] === "null" ? null : Number(m[3]);
    }
  }
  return { name, args };
}

/** `{"too`, `{"tool_call":{"name": "page_hig` — the beginning of a call, however far it has got. */
function looksLikeCallStart(source: string): boolean {
  if (CALL_ROOT.test(source)) return true;
  const head = source.replace(/^\{\s*/, "{");
  // Under three characters `{"` could be the start of any object at all, and a chip that flickered
  // onto every opening brace in a streamed answer would be worse than the raw JSON.
  if (head.length < 3) return false;
  return '{"tool_call"'.startsWith(head) || '{"function"'.startsWith(head);
}

/** Every fenced block in the text, closed or still open, with where its source sits inside it. */
function fencesIn(text: string): (Region & { lang: string })[] {
  const marks: { at: number; len: number; lang: string }[] = [];
  const fence = /^[ \t]*```(\S*)[ \t]*$/gm;
  for (let m = fence.exec(text); m; m = fence.exec(text)) {
    marks.push({ at: m.index, len: m[0].length, lang: (m[1] ?? "").toLowerCase() });
  }
  const out: (Region & { lang: string })[] = [];
  for (let i = 0; i < marks.length; i += 2) {
    const open = marks[i]!;
    const close = marks[i + 1];
    const inner = Math.min(open.at + open.len + 1, text.length);
    const bare = open.lang === "tool_call" || open.lang === "toolcall";
    out.push(
      close
        ? { start: open.at, end: close.at + close.len, inner, innerEnd: close.at, lang: open.lang, bare, closed: true }
        : { start: open.at, end: text.length, inner, innerEnd: text.length, lang: open.lang, bare, closed: false },
    );
  }
  return out;
}

const WRAP_OPEN = "<tool_call>";
const WRAP_CLOSE = "</tool_call>";

/** The `<tool_call>` wrappers, including one still waiting for its closing tag at the end. */
function wrappersIn(text: string): Region[] {
  const out: Region[] = [];
  const wrap = /<tool_call>([\s\S]*?)<\/tool_call>/gi;
  for (let m = wrap.exec(text); m; m = wrap.exec(text)) {
    const end = m.index + m[0].length;
    out.push({ start: m.index, end, inner: m.index + WRAP_OPEN.length, innerEnd: end - WRAP_CLOSE.length, bare: true, closed: true });
  }
  const last = text.toLowerCase().lastIndexOf(WRAP_OPEN);
  if (last !== -1 && !out.some((w) => w.start === last)) {
    out.push({ start: last, end: text.length, inner: last + WRAP_OPEN.length, innerEnd: text.length, bare: true, closed: false });
  }
  return out;
}

/**
 * The trailing unclosed object as a span. A BLANK LINE inside it means the model stopped writing JSON
 * and went back to prose, so the span is cut there and what is above it is read as a call that got cut
 * off rather than one still being typed — the prose below stays prose.
 */
function typingSpan(text: string, open: number, limit: number): ToolCallSpan {
  const source = text.slice(open, limit);
  const gap = source.search(/\n[ \t]*\n/);
  if (gap === -1) {
    return { start: open, end: limit, name: NAME_IN.exec(source)?.[1] ?? "", args: {}, partial: true, malformed: false, count: 1 };
  }
  return { start: open, end: open + gap, ...salvageCall(source.slice(0, gap)), partial: false, malformed: true, count: 1 };
}

function completeSpan(span: Span, call: { name: string; args: Record<string, unknown> }, malformed: boolean): ToolCallSpan {
  return { ...span, name: call.name, args: call.args, partial: false, malformed, count: 1 };
}

/**
 * A container's calls, or `null` when it is not a call container after all — prose between the
 * objects, an object that is not a call, nothing in it. `null` leaves the block as ordinary markdown,
 * which is what keeps a `json` fence of real data a `json` fence of real data.
 */
function regionCalls(text: string, region: Region & { lang?: string }): ToolCallSpan[] | null {
  const { spans, open } = objectsIn(text, region.inner, region.innerEnd);
  const found: ToolCallSpan[] = [];
  let at = region.inner;
  for (const span of spans) {
    if (text.slice(at, span.start).trim()) return null;
    const source = text.slice(span.start, span.end);
    const call = readCall(source, region.bare);
    if (call) found.push(completeSpan(span, call, false));
    else if (CALL_ROOT.test(source) || (region.bare && NAME_IN.test(source))) found.push(completeSpan(span, salvageCall(source), true));
    else return null;
    at = span.end;
  }
  if (open !== -1) {
    // An unclosed object is a call being typed — but only in a container that is itself still open.
    if (region.closed) return null;
    const source = text.slice(open, region.innerEnd);
    if (!looksLikeCallStart(source) && !(region.bare && NAME_IN.test(source))) return null;
    found.push(typingSpan(text, open, region.innerEnd));
  } else if (text.slice(at, region.innerEnd).trim()) {
    return null;
  }
  if (!found.length) return null;
  // The container goes with its contents: the backticks or the wrapper tags are part of the call.
  found[0]!.start = region.start;
  found[found.length - 1]!.end = region.end;
  return found;
}

/**
 * The tool-call JSON in a piece of model output, in source order, with identical consecutive calls
 * folded into one span (a small model that has decided on a call writes it three, six, twelve times).
 */
export function toolCallSpans(text: string): ToolCallSpan[] {
  if (!text.includes("{")) return [];
  const found: ToolCallSpan[] = [];
  // Chars a BARE scan must not read: every fenced block and every inline code span, claimed or not.
  const blocked = new Uint8Array(text.length);
  const block = (from: number, to: number): void => {
    for (let i = Math.max(0, from); i < Math.min(to, text.length); i++) blocked[i] = 1;
  };

  const containers: Region[] = [];
  for (const wrapper of wrappersIn(text)) {
    block(wrapper.start, wrapper.end);
    containers.push(wrapper);
  }
  for (const fence of fencesIn(text)) {
    block(fence.start, fence.end);
    if (CALL_LANGS.has(fence.lang)) containers.push(fence);
  }
  // Inline code, read only where no fence already owns the backtick.
  const inline = /`[^`]+`/g;
  for (let m = inline.exec(text); m; m = inline.exec(text)) {
    if (!blocked[m.index]) block(m.index, m.index + m[0].length);
  }

  for (const container of containers.sort((a, b) => a.start - b.start)) {
    const calls = regionCalls(text, container);
    if (calls) found.push(...calls);
  }

  // The bare objects, one unblocked stretch at a time — a stray brace inside a fence must not carry
  // its depth into the prose that follows it.
  let i = 0;
  while (i < text.length) {
    while (i < text.length && blocked[i]) i++;
    let to = i;
    while (to < text.length && !blocked[to]) to++;
    if (to > i) {
      const { spans, open } = objectsIn(text, i, to);
      for (const span of spans) {
        const source = text.slice(span.start, span.end);
        const call = readCall(source, false);
        if (call) found.push(completeSpan(span, call, false));
        else if (CALL_ROOT.test(source)) found.push(completeSpan(span, salvageCall(source), true));
      }
      // A partial only counts at the very END of the text: anywhere else it is just broken JSON.
      if (open !== -1 && to === text.length) {
        if (looksLikeCallStart(text.slice(open))) found.push(typingSpan(text, open, text.length));
      }
    }
    i = to;
  }

  found.sort((a, b) => a.start - b.start);
  const out: ToolCallSpan[] = [];
  for (const span of found) {
    const last = out[out.length - 1];
    if (last && span.start < last.end) continue; // nested or overlapping: the outer one won
    if (
      last &&
      !last.partial &&
      !span.partial &&
      last.name === span.name &&
      stableArgs(last.args) === stableArgs(span.args) &&
      !text.slice(last.end, span.start).trim()
    ) {
      last.end = span.end;
      last.count += 1;
      continue;
    }
    out.push(span);
  }
  return out;
}

/** JSON with sorted keys, so two spellings of the same arguments compare equal. */
function stableArgs(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(stableArgs).join(",")}]`;
  if (value && typeof value === "object") {
    const rec = value as Record<string, unknown>;
    return `{${Object.keys(rec).sort().map((k) => `${JSON.stringify(k)}:${stableArgs(rec[k])}`).join(",")}}`;
  }
  return JSON.stringify(value) ?? "null";
}

function clipArg(text: string): string {
  const flat = text.replace(/\s+/g, " ").trim();
  return flat.length > TOOL_ARG_MAX ? `${flat.slice(0, TOOL_ARG_MAX - 1)}…` : flat;
}

/** One argument as a chip reads it: a string without its quotes, anything nested as compact JSON. */
export function toolArgText(value: unknown): string {
  if (typeof value === "string") return clipArg(value);
  if (value === null || typeof value === "number" || typeof value === "boolean") return String(value);
  return clipArg(JSON.stringify(value) ?? "");
}

/**
 * A span as the chip that replaces it. EVERY character goes through `escapeHtml` — this is model
 * output, and a tool call is the one place in an answer where the model is writing structure.
 */
export function toolCallChip(span: ToolCallSpan): string {
  if (span.partial) {
    return `<span class="md-toolcall md-toolcall-typing">${escapeHtml(span.name)}…</span>`;
  }
  const name = span.name || "tool";
  const pairs = Object.entries(span.args).map(([key, value]) => `${key}: ${toolArgText(value)}`).join(" · ");
  const args = pairs ? `<span class="md-toolcall-args">${escapeHtml(pairs)}</span>` : "";
  const count = span.count > 1 ? `<span class="md-toolcall-count">×${span.count}</span>` : "";
  return `<span class="md-toolcall" data-tool="${escapeHtml(name)}"><span class="md-toolcall-name">${escapeHtml(name)}</span>${args}${count}</span>`;
}

interface Block {
  kind: "p" | "h" | "ul" | "ol" | "code" | "quote" | "hr" | "table";
  level?: number;
  lang?: string;
  rows: string[];
}

const ITEM = /^(\s*)([-*+]|\d+[.)])\s+(.*)$/;
const HR = /^(-{3,}|\*{3,}|_{3,})\s*$/;

/** Group the lines into blocks. Split out so a test can pin the grouping without reading HTML. */
export function blocksOf(markdown: string): Block[] {
  const out: Block[] = [];
  const lines = markdown.replace(/\r\n?/g, "\n").split("\n");
  let i = 0;
  while (i < lines.length) {
    const line = lines[i]!;

    const fence = /^\s*```(\S*)\s*$/.exec(line);
    if (fence) {
      const rows: string[] = [];
      i++;
      while (i < lines.length && !/^\s*```/.test(lines[i]!)) rows.push(lines[i++]!);
      i++; // the closing fence, or the end of the file
      out.push({ kind: "code", lang: fence[1] || "", rows });
      continue;
    }
    if (/^\s*$/.test(line)) {
      i++;
      continue;
    }
    if (HR.test(line)) {
      out.push({ kind: "hr", rows: [] });
      i++;
      continue;
    }
    const heading = /^(#{1,6})\s+(.*)$/.exec(line);
    if (heading) {
      out.push({ kind: "h", level: heading[1]!.length, rows: [heading[2]!] });
      i++;
      continue;
    }
    if (/^\s*\|.*\|\s*$/.test(line) && /^\s*\|[\s:|-]+\|\s*$/.test(lines[i + 1] ?? "")) {
      const rows: string[] = [];
      while (i < lines.length && /^\s*\|.*\|\s*$/.test(lines[i]!)) rows.push(lines[i++]!);
      out.push({ kind: "table", rows });
      continue;
    }
    if (/^\s*>\s?/.test(line)) {
      const rows: string[] = [];
      while (i < lines.length && /^\s*>\s?/.test(lines[i]!)) rows.push(lines[i++]!.replace(/^\s*>\s?/, ""));
      out.push({ kind: "quote", rows });
      continue;
    }
    const item = ITEM.exec(line);
    if (item) {
      // The WHOLE list, indentation kept: nesting is read from the leading spaces in `renderList`,
      // not from the grouping, so one block is one list however deep it goes.
      const rows: string[] = [];
      while (i < lines.length) {
        const next = lines[i]!;
        if (ITEM.test(next) && !HR.test(next)) {
          rows.push(next);
          i++;
          continue;
        }
        // A continuation line: indented, not blank, not a new block. It belongs to the item above.
        if (/^\s{2,}\S/.test(next) && !/^\s*```/.test(next)) {
          rows.push(next);
          i++;
          continue;
        }
        break;
      }
      out.push({ kind: /^\d/.test(item[2]!) ? "ol" : "ul", rows });
      continue;
    }
    const rows: string[] = [];
    while (
      i < lines.length &&
      !/^\s*$/.test(lines[i]!) &&
      !/^(#{1,6}\s|\s*```|\s*[-*+]\s|\s*>\s?|\s*\d+[.)]\s|\s*\|)/.test(lines[i]!) &&
      !HR.test(lines[i]!)
    ) {
      rows.push(lines[i++]!);
    }
    // A paragraph that swallowed nothing would loop forever; the line is its own paragraph instead.
    if (!rows.length) rows.push(lines[i++]!);
    out.push({ kind: "p", rows });
  }
  return out;
}

function tableCells(row: string): string[] {
  return row.trim().replace(/^\||\|$/g, "").split("|").map((c) => c.trim());
}

interface Item {
  indent: number;
  ordered: boolean;
  text: string;
  /** `null` when the item is not a task; the checkbox state otherwise. */
  done: boolean | null;
  children: Item[];
}

/** Rows with their leading spaces → a tree of items. Two spaces of indent is one level. */
export function listItems(rows: string[]): Item[] {
  const flat: Item[] = [];
  for (const row of rows) {
    const match = ITEM.exec(row);
    if (!match) {
      // A continuation line: more of the item above, joined with a space.
      const last = flat[flat.length - 1];
      if (last) last.text = `${last.text} ${row.trim()}`;
      continue;
    }
    const text = match[3]!;
    const task = /^\[([ xX])\]\s+(.*)$/.exec(text);
    flat.push({
      indent: match[1]!.length,
      ordered: /^\d/.test(match[2]!),
      text: task ? task[2]! : text,
      done: task ? task[1]!.toLowerCase() === "x" : null,
      children: [],
    });
  }
  const roots: Item[] = [];
  const stack: Item[] = [];
  for (const item of flat) {
    while (stack.length && stack[stack.length - 1]!.indent >= item.indent) stack.pop();
    const parent = stack[stack.length - 1];
    if (parent) parent.children.push(item);
    else roots.push(item);
    stack.push(item);
  }
  return roots;
}

function renderItems(items: Item[], ordered: boolean): string {
  const tasks = items.some((item) => item.done !== null);
  const tag = ordered ? "ol" : "ul";
  const body = items
    .map((item) => {
      const inner = renderInline(escapeHtml(item.text));
      const nested = item.children.length ? renderItems(item.children, item.children[0]!.ordered) : "";
      if (item.done === null) return `<li>${inner}${nested}</li>`;
      // `disabled` because the box is a picture of the file's state, not a control over it: a click
      // that ticked it would change nothing on disk and would be a lie about having done so.
      const box = `<input type="checkbox" disabled${item.done ? " checked" : ""} />`;
      return `<li class="md-task${item.done ? " is-done" : ""}">${box}<span>${inner}${nested}</span></li>`;
    })
    .join("");
  return `<${tag}${tasks ? ' class="md-tasks"' : ""}>${body}</${tag}>`;
}

/**
 * A fenced block: the language on a header line, a copy button beside it, and the source put through
 * the highlighter — which escapes every character it emits, as this file does.
 */
function renderCode(lang: string, source: string, colour: Highlighter): string {
  const label = lang ? escapeHtml(lang) : "code";
  const attr = lang ? ` data-lang="${escapeHtml(lang)}"` : "";
  const head = `<div class="md-code-head"><span class="md-lang">${label}</span><button type="button" class="md-copy">Copy</button></div>`;
  return `<div class="md-code"${attr}>${head}<pre${attr}><code>${colour(source, lang)}</code></pre></div>`;
}

function render(markdown: string, colour: Highlighter): string {
  const out: string[] = [];
  for (const block of blocksOf(markdown)) {
    const inline = (text: string): string => renderInline(escapeHtml(text));
    switch (block.kind) {
      case "code":
        out.push(renderCode(block.lang ?? "", block.rows.join("\n"), colour));
        break;
      case "h":
        out.push(`<h${block.level}>${inline(block.rows[0] ?? "")}</h${block.level}>`);
        break;
      case "hr":
        out.push("<hr />");
        break;
      case "ul":
      case "ol":
        out.push(renderItems(listItems(block.rows), block.kind === "ol"));
        break;
      case "quote":
        // A quote can hold blocks of its own — a list in an aside is ordinary in an agent's notes.
        out.push(`<blockquote>${render(block.rows.join("\n"), colour)}</blockquote>`);
        break;
      case "table": {
        const [head, divider, ...body] = block.rows;
        // `:---`, `:---:` and `---:` are the three alignments a table row may ask for.
        const aligns = tableCells(divider ?? "").map((cell) => {
          const left = cell.startsWith(":");
          const right = cell.endsWith(":");
          return left && right ? "center" : right ? "right" : left ? "left" : "";
        });
        const attr = (i: number): string => (aligns[i] ? ` style="text-align:${aligns[i]}"` : "");
        const headCells = tableCells(head ?? "").map((c, i) => `<th${attr(i)}>${inline(c)}</th>`).join("");
        const bodyRows = body
          .map((row) => `<tr>${tableCells(row).map((c, i) => `<td${attr(i)}>${inline(c)}</td>`).join("")}</tr>`)
          .join("");
        out.push(`<table><thead><tr>${headCells}</tr></thead><tbody>${bodyRows}</tbody></table>`);
        break;
      }
      default:
        out.push(`<p>${inline(block.rows.join("\n")).replace(/\n/g, "<br />")}</p>`);
    }
  }
  return out.join("\n");
}

/**
 * The tool-call pre-pass, then the markdown.
 *
 * Each span is lifted OUT of the source and stood in for by a `\u0000TC<n>\u0000` marker, which is
 * put back as its chip once the whole document (blockquotes and all) has been rendered. Lifting is
 * what makes the chip work at all: a fenced call must not reach the fence rule, a bare one must not
 * be read as a paragraph of prose, and the marker survives escaping, the inline rules and the block
 * grouping untouched because none of them can see a NUL.
 */
function renderWithToolCalls(markdown: string, colour: Highlighter): string {
  const spans = toolCallSpans(markdown);
  if (!spans.length) return render(markdown, colour);
  const chips: string[] = [];
  let source = "";
  let at = 0;
  for (const span of spans) {
    source += `${markdown.slice(at, span.start)}\u0000TC${chips.length}\u0000`;
    chips.push(toolCallChip(span));
    at = span.end;
  }
  source += markdown.slice(at);
  return render(source, colour).replace(/\u0000TC(\d+)\u0000/g, (_all, i: string) => chips[Number(i)] ?? "");
}

/**
 * Markdown → HTML, safe to put in the app's own document (see the module header), with fenced code
 * coloured by `lib/highlight.ts` unless the caller hands in its own.
 */
export function renderMarkdown(markdown: string, opts?: { highlight?: Highlighter }): string {
  return renderWithToolCalls(markdown, opts?.highlight ?? highlight);
}

/**
 * The same renderer with NO highlighter: fenced code is escaped and nothing else. What the embed
 * loader uses, and the reason the highlighter is reachable from `renderMarkdown` alone — see the
 * module header.
 */
export function renderMarkdownPlain(markdown: string): string {
  return renderWithToolCalls(markdown, escapeHtml);
}
