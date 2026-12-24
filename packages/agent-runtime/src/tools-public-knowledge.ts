/**
 * THE PUBLIC AGENT'S KNOWLEDGE, EDITED BY TALKING TO 00 MINI.
 *
 * ── WHAT IT EDITS, AND WHY THERE IS NO SECOND COPY ───────────────────────────────────────────
 *
 *   persona    `social/{cid}/system-prompt.md`   how it speaks and what it may do (50 KB cap)
 *   business   `social/{cid}/business-info.md`   what the business IS: hours, prices, FAQ
 *                                               (100 KB cap; every write archives the previous
 *                                               version, 50 kept, so an edit can be rolled back)
 *
 * The same two objects feed channel auto-replies (`social/auto-reply.ts`) and the embed's knowledge
 * door on a linked site (§OB2 injects the persona, §OB3 answers `read_business_info` from the business
 * document). The Mac writes them from `workspace/public/PERSONA.md` and `BUSINESS.md`. This file
 * writes them from a conversation. Nothing here keeps a local copy.
 *
 * ── THE EDIT IS SHOWN BEFORE IT IS MADE ──────────────────────────────────────────────────────
 *
 * `public_knowledge_edit` builds the whole new document, computes a line diff against what the worker
 * holds NOW, and asks the person with that diff in front of them. Only a yes writes. Like
 * `inbox_reply`, it asks every time and is never remembered: a standing yes to rewrite what a
 * business tells its customers is not an answer anyone means. That makes it stricter than the
 * runtime's `confirm` tier, whose "always" is exactly that standing yes.
 *
 * ── WHO GETS THE TOOLS ───────────────────────────────────────────────────────────────────────
 *
 * The bridge says which parts this person may write (`parts()`), from the scopes the worker itself put
 * in their session token: `auto-reply:manage` for the persona, `business-data:update` for the business
 * document. Today only an owner's `*` covers them. A host whose person may write neither registers no
 * tool at all, and the worker refuses the PUT regardless.
 */
import type { Tool } from "./api.js";

export type PublicKnowledgePart = "persona" | "business";

export const PUBLIC_KNOWLEDGE_PARTS: readonly PublicKnowledgePart[] = ["persona", "business"];

/** The worker's own caps (`auto-reply-settings.ts`), checked here so an oversized edit is refused before it is shown. */
export const PUBLIC_KNOWLEDGE_MAX_CHARS: Record<PublicKnowledgePart, number> = { persona: 50_000, business: 100_000 };

/** What the person is shown before an edit is applied. */
export interface PublicKnowledgeApproval {
  part: PublicKnowledgePart;
  /** The unified-style line diff (`diffLines`), what the dialog draws. */
  diff: string;
  /** One line: how many lines go and come. */
  summary: string;
  after: string;
}

/** The app's half: the worker's doors and the person. No fetch or Vue in its types. */
export interface PublicKnowledgeBridge {
  /** The parts this person may write, by the session token's scopes. Empty means no tools. */
  parts(): PublicKnowledgePart[];
  /** The document as the worker holds it now, raw (no signed URLs). Empty string when there is none. */
  read(part: PublicKnowledgePart): Promise<string>;
  /** Ask the person, with the diff in front of them. True is a yes and nothing else is. */
  askApply(request: PublicKnowledgeApproval): Promise<boolean>;
  /** The PUT. Called only after `askApply` answered true. */
  write(part: PublicKnowledgePart, text: string): Promise<{ version?: number }>;
}

// ── The diff ────────────────────────────────────────────────────────────────────────────────────

/** Lines kept around each change, like `diff -U2`. */
const CONTEXT = 2;
/** Above this many lines in the changed middle, no LCS: the middle is shown as removed then added. */
const LCS_LIMIT = 600;

type Op = { kind: " " | "-" | "+"; line: string };

function lcsOps(a: string[], b: string[]): Op[] {
  const n = a.length;
  const m = b.length;
  const table = new Uint32Array((n + 1) * (m + 1));
  const at = (i: number, j: number) => i * (m + 1) + j;
  for (let i = n - 1; i >= 0; i--) {
    for (let j = m - 1; j >= 0; j--) {
      table[at(i, j)] = a[i] === b[j] ? table[at(i + 1, j + 1)]! + 1 : Math.max(table[at(i + 1, j)]!, table[at(i, j + 1)]!);
    }
  }
  const ops: Op[] = [];
  let i = 0;
  let j = 0;
  while (i < n && j < m) {
    if (a[i] === b[j]) {
      ops.push({ kind: " ", line: a[i]! });
      i++;
      j++;
    } else if (table[at(i + 1, j)]! >= table[at(i, j + 1)]!) {
      ops.push({ kind: "-", line: a[i++]! });
    } else {
      ops.push({ kind: "+", line: b[j++]! });
    }
  }
  while (i < n) ops.push({ kind: "-", line: a[i++]! });
  while (j < m) ops.push({ kind: "+", line: b[j++]! });
  return ops;
}

/**
 * A line diff, `-` for a line that goes and `+` for one that comes, with two lines of context and
 * `…` where unchanged lines were folded away. Common head and tail are trimmed first, so the usual
 * edit (one section) costs nothing however long the document is.
 */
export function diffLines(before: string, after: string): { diff: string; removed: number; added: number } {
  const a = before.split("\n");
  const b = after.split("\n");
  let head = 0;
  while (head < a.length && head < b.length && a[head] === b[head]) head++;
  let tail = 0;
  while (tail < a.length - head && tail < b.length - head && a[a.length - 1 - tail] === b[b.length - 1 - tail]) tail++;
  const midA = a.slice(head, a.length - tail);
  const midB = b.slice(head, b.length - tail);
  const middle: Op[] =
    midA.length + midB.length <= LCS_LIMIT
      ? lcsOps(midA, midB)
      : [...midA.map((line) => ({ kind: "-" as const, line })), ...midB.map((line) => ({ kind: "+" as const, line }))];
  const ops: Op[] = [
    ...a.slice(0, head).map((line) => ({ kind: " " as const, line })),
    ...middle,
    ...a.slice(a.length - tail).map((line) => ({ kind: " " as const, line })),
  ];
  const keep = new Array<boolean>(ops.length).fill(false);
  ops.forEach((op, index) => {
    if (op.kind === " ") return;
    for (let k = Math.max(0, index - CONTEXT); k <= Math.min(ops.length - 1, index + CONTEXT); k++) keep[k] = true;
  });
  const out: string[] = [];
  let folded = false;
  ops.forEach((op, index) => {
    if (!keep[index]) {
      if (!folded) out.push("…");
      folded = true;
      return;
    }
    folded = false;
    out.push(`${op.kind} ${op.line}`);
  });
  return {
    diff: out.join("\n"),
    removed: ops.filter((op) => op.kind === "-").length,
    added: ops.filter((op) => op.kind === "+").length,
  };
}

// ── Reading the arguments ───────────────────────────────────────────────────────────────────────

function str(value: unknown): string {
  return typeof value === "string" ? value : "";
}

function partArg(value: unknown, allowed: readonly PublicKnowledgePart[]): PublicKnowledgePart | null {
  const name = str(value).trim().toLowerCase();
  const normal = name === "business_info" || name === "business-info" ? "business" : name === "system_prompt" ? "persona" : name;
  return (allowed as readonly string[]).includes(normal) ? (normal as PublicKnowledgePart) : null;
}

const LABEL: Record<PublicKnowledgePart, string> = {
  persona: "the public agent's persona",
  business: "the business information",
};

async function answering(run: () => Promise<string>): Promise<{ output: string; isError?: boolean }> {
  try {
    return { output: await run() };
  } catch (err) {
    return { output: err instanceof Error ? err.message : String(err), isError: true };
  }
}

/** The occurrences of `needle` in `haystack`, counted without overlap. */
function occurrences(haystack: string, needle: string): number {
  if (!needle) return 0;
  let count = 0;
  let from = 0;
  for (;;) {
    const at = haystack.indexOf(needle, from);
    if (at < 0) return count;
    count++;
    from = at + needle.length;
  }
}

/**
 * The new document, from the current one and ONE of the three edit shapes, or a sentence saying why
 * not. Exported for the test, which is where the three shapes are pinned.
 */
export function applyKnowledgeEdit(
  current: string,
  args: { text?: string; find?: string; replace?: string; append?: string },
): { after: string } | { refusal: string } {
  const shapes = [args.text !== undefined, args.find !== undefined, args.append !== undefined].filter(Boolean).length;
  if (shapes !== 1) return { refusal: "give exactly one of: text (the whole new document), find + replace, or append" };
  if (args.text !== undefined) return { after: args.text };
  if (args.append !== undefined) {
    if (!args.append.trim()) return { refusal: "append was empty" };
    const base = current.replace(/\s+$/, "");
    return { after: base ? `${base}\n\n${args.append.trim()}\n` : `${args.append.trim()}\n` };
  }
  const find = args.find ?? "";
  if (!find) return { refusal: "find was empty" };
  const count = occurrences(current, find);
  if (count === 0) return { refusal: "that text is not in the current document - read it first with public_knowledge_read and quote it exactly" };
  if (count > 1) return { refusal: `that text appears ${count} times - quote more of it so it names one place` };
  return { after: current.replace(find, args.replace ?? "") };
}

// ── The two tools ───────────────────────────────────────────────────────────────────────────────

/** `public_knowledge_read` - the documents as the worker holds them now. Safe: the owner's own reading. */
export function publicKnowledgeReadTool(bridge: PublicKnowledgeBridge): Tool {
  return {
    tier: "safe",
    schema: {
      name: "public_knowledge_read",
      description:
        "Read what the workspace's PUBLIC agent knows and how it speaks: the cloud agent that auto-replies " +
        "on every channel and answers visitors on the owner's website. part \"business\" is the business " +
        "information (hours, prices, services, FAQ); part \"persona\" is its instructions and tone. Read " +
        "before you propose an edit with public_knowledge_edit.",
      parameters: {
        type: "object",
        properties: {
          part: { type: "string", enum: [...PUBLIC_KNOWLEDGE_PARTS], description: "Which document. Absent reads both." },
        },
      },
    },
    async run(args) {
      return answering(async () => {
        const allowed = bridge.parts();
        const wanted = args.part === undefined ? allowed : [partArg(args.part, allowed)].filter((p): p is PublicKnowledgePart => !!p);
        if (!wanted.length) return `You cannot read that part here. Readable: ${allowed.join(", ") || "none"}.`;
        const out: Record<string, string> = {};
        for (const part of wanted) out[part] = await bridge.read(part);
        return JSON.stringify(out);
      });
    },
  };
}

/** `public_knowledge_edit` - propose an edit, show the diff, and write it only on the person's yes. */
export function publicKnowledgeEditTool(bridge: PublicKnowledgeBridge): Tool {
  return {
    tier: "safe",
    schema: {
      name: "public_knowledge_edit",
      description:
        "Change what the workspace's PUBLIC agent knows (part \"business\") or how it speaks (part " +
        "\"persona\"), when the owner tells you something changed: new hours, a new FAQ, a price. " +
        "YOU DO NOT CHANGE IT: the owner is shown the exact diff and only their yes writes it, and the " +
        "change reaches every channel's auto-replies and the website agent from their next message. " +
        "Give exactly one of: `find` + `replace` (quote the current text exactly, from " +
        "public_knowledge_read), `append` (a new section or FAQ entry), or `text` (the whole new " +
        "document). Keep the document's own headings and language. Answers {\"applied\": true} or " +
        "{\"applied\": false, \"reason\": ...}; \"declined\" is the owner's no, not something to retry.",
      parameters: {
        type: "object",
        properties: {
          part: { type: "string", enum: [...PUBLIC_KNOWLEDGE_PARTS], description: "business or persona." },
          find: { type: "string", description: "Text to replace, quoted exactly from the current document." },
          replace: { type: "string", description: "What replaces it." },
          append: { type: "string", description: "Markdown to add at the end, e.g. a new ## section." },
          text: { type: "string", description: "The whole new document. Prefer find/replace or append." },
        },
        required: ["part"],
      },
    },
    async run(args) {
      return answering(async () => {
        const allowed = bridge.parts();
        const part = partArg(args.part, allowed);
        if (!part) {
          return JSON.stringify({ applied: false, reason: `you cannot edit that part here - editable: ${allowed.join(", ") || "none"}` });
        }
        const before = await bridge.read(part);
        const edit = applyKnowledgeEdit(before, {
          ...(typeof args.text === "string" ? { text: args.text } : {}),
          ...(typeof args.find === "string" ? { find: args.find, replace: str(args.replace) } : {}),
          ...(typeof args.append === "string" ? { append: args.append } : {}),
        });
        if ("refusal" in edit) return JSON.stringify({ applied: false, reason: edit.refusal });
        if (edit.after === before) return JSON.stringify({ applied: false, reason: "that is already what it says - nothing to change" });
        const max = PUBLIC_KNOWLEDGE_MAX_CHARS[part];
        if (edit.after.length > max) {
          return JSON.stringify({ applied: false, reason: `${LABEL[part]} would be ${edit.after.length} characters; the workspace keeps at most ${max}` });
        }
        const { diff, removed, added } = diffLines(before, edit.after);
        const summary = `${LABEL[part]}: ${removed} line${removed === 1 ? "" : "s"} out, ${added} line${added === 1 ? "" : "s"} in`;
        const yes = await bridge.askApply({ part, diff, summary, after: edit.after });
        if (!yes) return JSON.stringify({ applied: false, reason: "declined" });
        const written = await bridge.write(part, edit.after);
        return JSON.stringify({
          applied: true,
          part,
          summary,
          ...(written.version !== undefined ? { version: written.version } : {}),
          reaches: "every channel's auto-replies and the website agent, from their next message",
        });
      });
    },
  };
}

/** Both tools, or none when this person may write neither part. */
export function publicKnowledgeTools(bridge: PublicKnowledgeBridge): Tool[] {
  if (!bridge.parts().length) return [];
  return [publicKnowledgeReadTool(bridge), publicKnowledgeEditTool(bridge)];
}

export const PUBLIC_KNOWLEDGE_TOOL_NAMES = ["public_knowledge_read", "public_knowledge_edit"] as const;
