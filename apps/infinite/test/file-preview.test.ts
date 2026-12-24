import { beforeEach, describe, expect, it } from "vitest";
import type { AgentEvent } from "@00/agent-runtime";
import {
  PREVIEW_MAX_BYTES,
  excerpt,
  extensionOf,
  fencedExcerpt,
  fileRefOf,
  isPreviewableFile,
  kindLabel,
  kindOf,
  langOf,
  lineCountOf,
  linesLabel,
  locateLines,
  moreLabel,
  plainLine,
  resolveToolPath,
  titleOf,
  worthACard,
} from "../src/lib/file-preview.js";
import { MAX_FILE_CARDS, fileOpLabel, filesOf, foldActivity, visibleFiles, type ToolRow } from "../src/lib/activity.js";
import { emptyConversation, reduceEvent, type ConversationState } from "../src/lib/conversation.js";
import { FILE_FENCE, lineRangeLabel, textSelectionBlock, withFileContext } from "../src/power/inspector-context.js";
import {
  clearViewerSelection,
  closeViewer,
  openViewer,
  resetViewer,
  setViewerSelection,
  setViewerTotalLines,
  takeFileContext,
  viewerOpen,
  viewerPath,
  viewerSelection,
  viewerSelectionChip,
} from "../src/state/viewer.js";

/**
 * THE INLINE FILE CARDS AND THE FULL-SCREEN READER (2026-09-11).
 *
 * Everything a card decides before it draws anything: whether a tool call is about a document, which
 * document, how it should look, and how much of it fits. The components are four lines of template
 * over these answers, which is the point — a card that shows the wrong file or promises more lines
 * than it has is a bug you find by asserting, not by looking.
 */

describe("what counts as a previewable file", () => {
  it("reads an extension, including a bare dotfile's", () => {
    expect(extensionOf("workspace/mail/note.TXT")).toBe("txt");
    expect(extensionOf("workspace/.gitignore")).toBe("gitignore");
    expect(extensionOf("workspace/Makefile")).toBe("");
    expect(extensionOf("workspace/archive.tar.gz")).toBe("gz");
  });

  it("says yes to text a person reads and no to bytes", () => {
    for (const path of ["a.md", "a/b.txt", "mail.eml", "site/index.html", "app.ts", "data.csv", "conf.yaml"]) {
      expect(isPreviewableFile(path), path).toBe(true);
    }
    for (const path of ["shot.png", "clip.mp4", "model.onnx", "a.pdf", "archive.zip", "Makefile"]) {
      expect(isPreviewableFile(path), path).toBe(false);
    }
  });

  it("refuses a file too big to put on a screen, and passes one that has not been stat'ed", () => {
    expect(worthACard("a.md")).toBe(true);
    expect(worthACard("a.md", PREVIEW_MAX_BYTES)).toBe(true);
    expect(worthACard("a.md", PREVIEW_MAX_BYTES + 1)).toBe(false);
    expect(worthACard("a.png", 10)).toBe(false);
  });

  it("sorts a path into one of the four drawings", () => {
    expect(kindOf("workspace/email.md")).toBe("markdown");
    expect(kindOf("workspace/site/index.html")).toBe("html");
    expect(kindOf("workspace/app.ts")).toBe("code");
    expect(kindOf("workspace/mail.eml")).toBe("text");
    // Anything unknown falls to plain text rather than being coloured as code it is not.
    expect(kindOf("workspace/notes")).toBe("text");
  });

  it("names the kind in a person's words, not the extension's", () => {
    expect(kindLabel("a.md")).toBe("Markdown");
    expect(kindLabel("a.html")).toBe("HTML");
    expect(kindLabel("a.ts")).toBe("TS");
    expect(kindLabel("a.eml")).toBe("Email");
    expect(kindLabel("a.csv")).toBe("CSV");
    expect(kindLabel("a.txt")).toBe("Text");
  });

  it("hands the highlighter a language it knows", () => {
    expect(langOf("a.markdown")).toBe("md");
    expect(langOf("a.htm")).toBe("html");
    expect(langOf("a.ts")).toBe("ts");
    expect(langOf("a.txt")).toBe("txt");
  });

  it("makes a title out of a file name", () => {
    expect(titleOf("workspace/meeting-notes.md")).toBe("Meeting notes");
    expect(titleOf("workspace/email.md")).toBe("Email");
    expect(titleOf("workspace/.gitignore")).toBe(".gitignore");
    expect(titleOf("workspace/a_b_c.txt")).toBe("A b c");
  });
});

describe("the path a tool call names", () => {
  it("resolves a sandbox-relative path the way the tool does", () => {
    expect(resolveToolPath("email.md")).toBe("workspace/email.md");
    expect(resolveToolPath("./mail/email.md")).toBe("workspace/mail/email.md");
    expect(resolveToolPath("workspace/email.md")).toBe("workspace/email.md");
    expect(resolveToolPath("/workspace/email.md")).toBe("workspace/email.md");
  });

  it("refuses what the tool would have refused", () => {
    expect(resolveToolPath("../secrets.md")).toBeNull();
    expect(resolveToolPath("/etc/passwd")).toBeNull();
    expect(resolveToolPath("")).toBeNull();
    expect(resolveToolPath("   ")).toBeNull();
  });

  it("finds the document behind write, edit and read, and nothing behind anything else", () => {
    expect(fileRefOf("write", { path: "email.md", content: "hi" })).toEqual({ path: "workspace/email.md", op: "write" });
    expect(fileRefOf("edit", { path: "workspace/app.ts" })).toEqual({ path: "workspace/app.ts", op: "edit" });
    expect(fileRefOf("read", { path: "mail.eml" })).toEqual({ path: "workspace/mail.eml", op: "read" });
    // `bash` is deliberately not a road: `cat x.md` is a command, and guessing a path out of a shell
    // line is how a card ends up pointing at the wrong file.
    expect(fileRefOf("bash", { command: "cat email.md" })).toBeNull();
    expect(fileRefOf("grep", { path: "email.md" })).toBeNull();
    expect(fileRefOf("write", { path: "shot.png" })).toBeNull();
    expect(fileRefOf("write", { content: "no path" })).toBeNull();
  });
});

describe("the excerpt", () => {
  const twenty = Array.from({ length: 20 }, (_, i) => `line ${i + 1}`).join("\n");

  it("counts lines the way a file does", () => {
    expect(lineCountOf("")).toBe(1);
    expect(lineCountOf("a")).toBe(1);
    expect(lineCountOf("a\nb")).toBe(2);
    expect(lineCountOf("a\n")).toBe(2);
  });

  it("takes the first lines and says how many it left", () => {
    const cut = excerpt(twenty, { lines: 12 });
    expect(cut.shown).toBe(12);
    expect(cut.total).toBe(20);
    expect(cut.more).toBe(8);
    expect(cut.text.split("\n")).toHaveLength(12);
    expect(cut.text.startsWith("line 1\n")).toBe(true);
    expect(moreLabel(cut)).toBe("8 more lines");
  });

  it("promises nothing more when the whole file fits", () => {
    const cut = excerpt("one\ntwo");
    expect(cut).toMatchObject({ shown: 2, total: 2, more: 0, clipped: false });
    expect(moreLabel(cut)).toBeNull();
  });

  it("stops at the character cap on a line boundary, not mid-sentence", () => {
    const wide = Array.from({ length: 12 }, () => "x".repeat(100)).join("\n");
    const cut = excerpt(wide, { lines: 12, chars: 300 });
    expect(cut.clipped).toBe(true);
    expect(cut.text.length).toBeLessThanOrEqual(300);
    expect(cut.text.split("\n").every((l) => l.length === 100)).toBe(true);
    expect(cut.more).toBeGreaterThan(0);
  });

  it("cuts one very long first line rather than showing nothing of it", () => {
    const cut = excerpt("y".repeat(5000), { lines: 12, chars: 800 });
    expect(cut.clipped).toBe(true);
    expect(cut.text.endsWith("…")).toBe(true);
    expect(cut.text.length).toBe(801);
  });

  it("counts one line and many lines in the same place", () => {
    expect(linesLabel(1)).toBe("1 line");
    expect(linesLabel(40)).toBe("40 lines");
  });

  it("fences an excerpt past any backticks inside it, so the block cannot end early", () => {
    expect(fencedExcerpt("a.ts", "const x = 1")).toBe("```ts\nconst x = 1\n```");
    const withFence = fencedExcerpt("a.md", "```\ncode\n```");
    expect(withFence.startsWith("````md\n")).toBe(true);
    expect(withFence.endsWith("\n````")).toBe(true);
  });
});

describe("where a selection sits in the file", () => {
  const email = [
    "# Tomorrow's meeting",
    "",
    "Hi Ana,",
    "",
    "Quick note: I moved our meeting to **10:30** so we can go",
    "through the Q3 numbers first.",
    "",
    "Thanks,",
    "Sam",
  ].join("\n");

  it("strips the marks a rendered line does not show", () => {
    expect(plainLine("  **bold** and `code`  ")).toBe("bold and code");
    expect(plainLine("## A [link](https://x.test) here")).toBe("A link here");
  });

  it("answers exactly when the text is in the source verbatim and once", () => {
    expect(locateLines(email, "Hi Ana,")).toEqual([3, 3]);
    expect(locateLines(email, "Thanks,\nSam")).toEqual([8, 9]);
  });

  it("still finds a selection made in the RENDERED view, where the marks are gone", () => {
    // What the browser hands back has `10:30` where the file has `**10:30**`.
    const selected = "Quick note: I moved our meeting to 10:30 so we can go\nthrough the Q3 numbers first.";
    expect(locateLines(email, selected)).toEqual([5, 6]);
  });

  it("refuses to guess when the anchor could be one of several lines", () => {
    expect(locateLines("same\nsame\nsame", "same")).toBeNull();
  });

  it("answers nothing for an empty selection or an empty file", () => {
    expect(locateLines(email, "   ")).toBeNull();
    expect(locateLines("", "anything")).toBeNull();
    expect(locateLines(email, "a sentence that is not in the file")).toBeNull();
  });
});

describe("the documents behind an activity card", () => {
  function toolRow(over: Partial<ToolRow> & { name: string }): ToolRow {
    return { kind: "tool", id: "r1", calls: 1, running: 0, failed: 0, ms: 1, ...over };
  }

  it("keeps the tool's own output as the card's fallback", () => {
    const files = filesOf([toolRow({ name: "write", paths: ["workspace/a.md"], detail: "Wrote 3 lines" })]);
    expect(files).toEqual([{ path: "workspace/a.md", op: "write", detail: "Wrote 3 lines" }]);
  });

  it("shows a file written and then read back once, as written", () => {
    const files = filesOf([
      toolRow({ name: "write", id: "r1", paths: ["workspace/a.md"] }),
      toolRow({ name: "read", id: "r2", paths: ["workspace/a.md", "workspace/b.txt"] }),
    ]);
    expect(files).toEqual([
      { path: "workspace/a.md", op: "write" },
      { path: "workspace/b.txt", op: "read" },
    ]);
  });

  it("shows nothing for a write that failed — there is no document at the end of it", () => {
    expect(filesOf([toolRow({ name: "write", failed: 1, paths: ["workspace/a.md"] })])).toEqual([]);
  });

  it("ignores every tool that does not name a document", () => {
    expect(filesOf([toolRow({ name: "grep" }), toolRow({ name: "bash" })])).toEqual([]);
  });

  it("caps the cards and counts the rest", () => {
    const many = Array.from({ length: 5 }, (_, i) => ({ path: `workspace/f${i}.md`, op: "write" as const }));
    const { shown, more } = visibleFiles(many);
    expect(shown).toHaveLength(MAX_FILE_CARDS);
    expect(more).toBe(2);
    expect(visibleFiles(many.slice(0, 2))).toEqual({ shown: many.slice(0, 2), more: 0 });
  });

  it("names the operation the way the card's footer says it", () => {
    expect(fileOpLabel("write")).toBe("written");
    expect(fileOpLabel("edit")).toBe("edited");
    expect(fileOpLabel("read")).toBe("read");
  });
});

describe("the reducer keeping the path a tool was pointed at", () => {
  function run(events: AgentEvent[], from: ConversationState = emptyConversation()): ConversationState {
    return events.reduce((state, event) => reduceEvent(state, event), from);
  }

  it("stores one path per call, deduplicated inside a folded row", () => {
    const state = run([
      { type: "tool_started", callId: "1", name: "write", args: { path: "email.md", content: "hi" } },
      { type: "tool_completed", callId: "1", name: "write", output: "ok", ms: 4 },
      { type: "tool_started", callId: "2", name: "write", args: { path: "notes.md" } },
      { type: "tool_started", callId: "3", name: "write", args: { path: "email.md" } },
    ]);
    expect(state.rows).toHaveLength(1);
    expect(state.rows[0]).toMatchObject({
      kind: "tool",
      name: "write",
      calls: 3,
      paths: ["workspace/email.md", "workspace/notes.md"],
    });
  });

  it("keeps no path for a tool that names no document, and none for a picture", () => {
    const state = run([
      { type: "tool_started", callId: "1", name: "bash", args: { command: "ls" } },
      { type: "tool_started", callId: "2", name: "read", args: { path: "shot.png" } },
    ]);
    for (const row of state.rows) expect(row).not.toHaveProperty("paths");
  });

  it("hands the activity card the documents its tools touched", () => {
    const state = run([
      { type: "tool_started", callId: "1", name: "write", args: { path: "email.md", content: "hi" } },
      { type: "tool_completed", callId: "1", name: "write", output: "Wrote 3 lines", ms: 4 },
    ]);
    const [card] = foldActivity(state.rows);
    expect(card).toMatchObject({
      kind: "activity",
      label: "Edited 1 file",
      files: [{ path: "workspace/email.md", op: "write", detail: "Wrote 3 lines" }],
    });
  });
});

// ── THE LIVE RUN OF 2026-09-24 ────────────────────────────────────────────────────────────────────
// Seven `write` calls in one run. The card for `page.html`, drawn the instant its call STARTED, read a
// file that was not written yet and said "This file is no longer in the workspace."; the card for
// `notes.md` showed "Wrote 1488 characters to files/kinds/page.html" — the row's LAST output, handed
// to every path in the row. Each result is now paired with its own call by id, and a card waits for
// its call to end.
describe("each file card gets its own call's result, and only once that call has ended", () => {
  function run(events: AgentEvent[], from: ConversationState = emptyConversation()): ConversationState {
    return events.reduce((state, event) => reduceEvent(state, event), from);
  }
  const started = (callId: string, path: string, name = "write"): AgentEvent => ({ type: "tool_started", callId, name, args: { path } });
  const done = (callId: string, output: string, name = "write"): AgentEvent => ({ type: "tool_completed", callId, name, output, ms: 1 });
  const cardFiles = (state: ConversationState) => (foldActivity(state.rows)[0] as { files: unknown[] }).files;

  it("pairs out-of-order results in a parallel batch with the calls that produced them", () => {
    const state = run([
      started("a", "files/kinds/page.html"),
      started("b", "files/kinds/notes.md"),
      started("c", "files/kinds/list.txt"),
      done("c", "Wrote 12 characters to files/kinds/list.txt"),
      done("a", "Wrote 1488 characters to files/kinds/page.html"),
      done("b", "Wrote 300 characters to files/kinds/notes.md"),
    ]);
    expect(cardFiles(state)).toEqual([
      { path: "workspace/files/kinds/page.html", op: "write", detail: "Wrote 1488 characters to files/kinds/page.html", stamp: 1 },
      { path: "workspace/files/kinds/notes.md", op: "write", detail: "Wrote 300 characters to files/kinds/notes.md", stamp: 1 },
      { path: "workspace/files/kinds/list.txt", op: "write", detail: "Wrote 12 characters to files/kinds/list.txt", stamp: 1 },
    ]);
  });

  it("draws no card for a file whose call is still running — its file may not exist yet", () => {
    const state = run([started("a", "page.html"), started("b", "notes.md"), done("b", "Wrote notes")]);
    expect(cardFiles(state)).toEqual([{ path: "workspace/notes.md", op: "write", detail: "Wrote notes", stamp: 1 }]);
  });

  it("a failed call hides only its own file, not the whole row's", () => {
    const state = run([
      started("a", "page.html"),
      started("b", "notes.md"),
      { type: "tool_failed", callId: "a", name: "write", error: "disk full" },
      done("b", "Wrote notes"),
    ]);
    expect(cardFiles(state)).toEqual([{ path: "workspace/notes.md", op: "write", detail: "Wrote notes", stamp: 1 }]);
  });

  it("a failure after a success keeps the success's output and the card", () => {
    const state = run([
      started("a", "page.html"),
      done("a", "Wrote v1"),
      started("b", "page.html"),
      { type: "tool_failed", callId: "b", name: "write", error: "refused" },
    ]);
    expect(cardFiles(state)).toEqual([{ path: "workspace/page.html", op: "write", detail: "Wrote v1", stamp: 1 }]);
    const row = state.rows[0] as { touched: Record<string, unknown> };
    expect(row.touched["workspace/page.html"]).toEqual({ running: 0, done: 1, failed: true, detail: "Wrote v1" });
  });

  it("a file written twice gets a new stamp, so its card reads it again", () => {
    const once = run([started("a", "page.html"), done("a", "Wrote v1")]);
    const twice = run([started("b", "page.html"), done("b", "Wrote v2")], once);
    expect(cardFiles(twice)).toEqual([{ path: "workspace/page.html", op: "write", detail: "Wrote v2", stamp: 2 }]);
  });

  it("read, then edited, is an edit — the card is the edit's", () => {
    const state = run([started("a", "notes.md", "read"), done("a", "…", "read"), started("b", "notes.md", "edit"), done("b", "Edited", "edit")]);
    expect(cardFiles(state)).toEqual([{ path: "workspace/notes.md", op: "edit", detail: "Edited", stamp: 2 }]);
  });

  it("a result for a call the row never saw changes nothing about its files", () => {
    const state = run([started("a", "page.html"), { type: "tool_completed", callId: "zzz", name: "write", output: "?", ms: 1 }]);
    expect(cardFiles(state)).toEqual([]);
  });

  it("a hand-built row with several paths does not hand them all the row's one output", () => {
    const row: ToolRow = { kind: "tool", id: "r1", name: "write", calls: 2, running: 0, failed: 0, ms: 1, detail: "Wrote b", paths: ["workspace/a.md", "workspace/b.md"] };
    expect(filesOf([row])).toEqual([
      { path: "workspace/a.md", op: "write" },
      { path: "workspace/b.md", op: "write" },
    ]);
  });
});

describe("the block a message about a file carries", () => {
  it("names the file and says the person is only looking at it", () => {
    const block = textSelectionBlock({ path: "workspace/email.md" });
    expect(block.startsWith("```" + FILE_FENCE)).toBe(true);
    expect(block).toContain("workspace/email.md");
    expect(block).toContain("the person is looking at this file");
    expect(block).not.toContain("selection:");
    expect(block.endsWith("```")).toBe(true);
  });

  it("carries the selection, and says out loud that it is not the whole file", () => {
    const block = textSelectionBlock({
      path: "workspace/email.md",
      text: "Hi Ana — can we move tomorrow?",
      lines: [3, 4],
      total: 40,
    });
    expect(block).toContain("Hi Ana — can we move tomorrow?");
    expect(block).toContain("3–4 of 40");
    expect(block).toContain("SELECTED");
  });

  it("omits a line range it could not work out", () => {
    const block = textSelectionBlock({ path: "a.md", text: "x", lines: null });
    expect(block).not.toContain("lines:");
  });

  it("says a range one line long as one number", () => {
    expect(lineRangeLabel([7, 7], 40)).toBe("7 of 40");
    expect(lineRangeLabel([7, 9])).toBe("7–9");
    expect(lineRangeLabel(null)).toBe("");
  });

  it("puts the block first and the person's words last", () => {
    const message = withFileContext("make this shorter", { path: "a.md", text: "long paragraph" });
    expect(message.indexOf("```" + FILE_FENCE)).toBe(0);
    expect(message.endsWith("make this shorter")).toBe(true);
  });

  it("sends the block alone when nothing was typed, and nothing at all with no context", () => {
    expect(withFileContext("", { path: "a.md" }).endsWith("```")).toBe(true);
    expect(withFileContext("hello", null)).toBe("hello");
  });
});

describe("the viewer's state", () => {
  beforeEach(() => resetViewer());

  it("opens on a file and closes back to nothing", () => {
    expect(viewerOpen.value).toBe(false);
    openViewer({ path: "workspace/email.md", op: "write" });
    expect(viewerOpen.value).toBe(true);
    expect(viewerPath.value).toBe("workspace/email.md");
    closeViewer();
    expect(viewerOpen.value).toBe(false);
    expect(viewerPath.value).toBeNull();
  });

  it("drops the selection when a second file replaces the first", () => {
    openViewer({ path: "a.md" });
    setViewerSelection({ text: "one paragraph", lines: [1, 1] });
    expect(viewerSelection.value).not.toBeNull();
    openViewer({ path: "b.md" });
    expect(viewerSelection.value).toBeNull();
  });

  it("treats a whitespace-only selection as no selection", () => {
    openViewer({ path: "a.md" });
    setViewerSelection({ text: "   \n ", lines: null });
    expect(viewerSelection.value).toBeNull();
    expect(viewerSelectionChip.value).toBeNull();
  });

  it("counts the characters the chip promises", () => {
    openViewer({ path: "a.md" });
    setViewerSelection({ text: "abcd", lines: [2, 2] });
    expect(viewerSelectionChip.value).toBe("selection (4 characters)");
    setViewerSelection({ text: "a", lines: null });
    expect(viewerSelectionChip.value).toBe("selection (1 character)");
    clearViewerSelection();
    expect(viewerSelectionChip.value).toBeNull();
  });

  it("spends the selection on one message and keeps the file for the next", () => {
    openViewer({ path: "workspace/email.md" });
    setViewerTotalLines(40);
    setViewerSelection({ text: "a paragraph", lines: [3, 4] });
    expect(takeFileContext()).toEqual({
      path: "workspace/email.md",
      text: "a paragraph",
      lines: [3, 4],
      total: 40,
    });
    // The viewer stays open on the same file — people ask two or three things about one document —
    // and the SELECTION is gone, so it cannot ride along on the next message.
    expect(viewerOpen.value).toBe(true);
    expect(takeFileContext()).toEqual({ path: "workspace/email.md", total: 40 });
  });

  it("carries nothing at all when no file is open, which is every message in the thread", () => {
    expect(takeFileContext()).toBeNull();
  });
});
