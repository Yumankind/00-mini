/**
 * THE FILE CARDS UNDER AN ACTIVITY, as a person sees them.
 *
 * The rules — which files, whose output, when — are pure and pinned in `file-preview.test.ts`. What is
 * here is what a renderer or a source read can say about the two components: that the card tells a
 * file that is gone from a file that could not be read (2026-09-24, a card claimed a file it had just
 * written was "no longer in the workspace"), and that the thread keys a card by its stamp so a file
 * written again is read again.
 */
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { createSSRApp, h } from "vue";
import { renderToString } from "vue/server-renderer";
import type { AgentEvent } from "@00/agent-runtime";
import FileCard from "../src/components/FileCard.vue";
import FileTile from "../src/components/FileTile.vue";
import { MAX_FILE_CARDS, MAX_READ_TILES, fileViews, foldActivity, type ActivityRow } from "../src/lib/activity.js";
import { emptyConversation, reduceEvent } from "../src/lib/conversation.js";
import { tilePath, type FileRef } from "../src/lib/file-preview.js";

const cardSource = readFileSync(new URL("../src/components/FileCard.vue", import.meta.url), "utf8");
const threadSource = readFileSync(new URL("../src/components/ThreadPane.vue", import.meta.url), "utf8");

describe("the file card's failure line is honest", () => {
  it("says a file is gone only when stat says there is no such file", () => {
    expect(cardSource).toContain("if (!stat) missing.value = true;");
    expect(cardSource).toMatch(/v-else-if="text === null && failure && missing"[^>]*>\s*This file is no longer in the workspace\./);
  });

  it("says a file that is there could not be read, and why", () => {
    expect(cardSource).toContain('t("This file could not be read: {reason}", { reason: failure })');
  });
});

describe("the thread's cards", () => {
  it("are keyed by path and stamp, so a file written again is read again", () => {
    expect(threadSource).toContain(":key=\"`${view.file.path}:${view.file.stamp ?? 0}`\"");
  });
});


// eslint-disable-next-line @typescript-eslint/no-explicit-any
const render = (component: any, props: Record<string, unknown>) => renderToString(createSSRApp({ render: () => h(component, props) }));

const read = (path: string): FileRef => ({ path, op: "read", stamp: 1 });
const wrote = (path: string): FileRef => ({ path, op: "write", stamp: 1 });

describe("which look each file gets", () => {
  it("a read is a tile, a write or an edit is a card, in the order the agent touched them", () => {
    const { shown, more } = fileViews([read("workspace/BOOTSTRAP.md"), wrote("workspace/USER.md"), { path: "workspace/SOUL.md", op: "edit" }]);
    expect(shown.map((v) => [v.file.path, v.look])).toEqual([
      ["workspace/BOOTSTRAP.md", "tile"],
      ["workspace/USER.md", "card"],
      ["workspace/SOUL.md", "card"],
    ]);
    expect(more).toBe(0);
  });

  it("several reads stay several lines, up to the cap, and the rest are counted — never hidden in a fold", () => {
    const reads = Array.from({ length: MAX_READ_TILES + 2 }, (_, i) => read(`workspace/r${i}.md`));
    const writes = Array.from({ length: MAX_FILE_CARDS + 1 }, (_, i) => wrote(`workspace/w${i}.md`));
    const { shown, more } = fileViews([...reads, ...writes]);
    expect(shown.filter((v) => v.look === "tile")).toHaveLength(MAX_READ_TILES);
    expect(shown.filter((v) => v.look === "card")).toHaveLength(MAX_FILE_CARDS);
    expect(more).toBe(3);
  });

  it("a read call through the reducer ends as a tile, a write call as a card", () => {
    const events: AgentEvent[] = [
      { type: "tool_started", callId: "1", name: "read", args: { path: "BOOTSTRAP.md" } },
      { type: "tool_completed", callId: "1", name: "read", output: "# Bootstrap", ms: 1 },
      { type: "tool_started", callId: "2", name: "write", args: { path: "USER.md" } },
      { type: "tool_completed", callId: "2", name: "write", output: "Wrote 40 characters", ms: 1 },
    ];
    const state = events.reduce((acc, e) => reduceEvent(acc, e), emptyConversation());
    const card = foldActivity(state.rows)[0] as ActivityRow;
    expect(fileViews(card.files).shown.map((v) => v.look)).toEqual(["tile", "card"]);
  });
});

describe("the path on a tile", () => {
  it("drops the workspace prefix and splits the folder from the name", () => {
    expect(tilePath("workspace/BOOTSTRAP.md")).toEqual({ dir: "", name: "BOOTSTRAP.md" });
    expect(tilePath("workspace/files/kinds/notes.md")).toEqual({ dir: "files/kinds/", name: "notes.md" });
    expect(tilePath("threads/x/a.txt", "threads/x")).toEqual({ dir: "", name: "a.txt" });
    expect(tilePath("elsewhere/a.txt")).toEqual({ dir: "elsewhere/", name: "a.txt" });
    expect(tilePath("a.txt", "")).toEqual({ dir: "", name: "a.txt" });
  });
});

describe("what a tile and a card draw", () => {
  it("a tile is one button naming the file, with a quiet 'read' and no preview", async () => {
    const html = await render(FileTile, { file: read("workspace/files/kinds/notes.md") });
    expect(html.match(/<button/g)).toHaveLength(1);
    expect(html).toContain('aria-label="Open workspace/files/kinds/notes.md"');
    expect(html).toContain("files/kinds/");
    expect(html).toContain("notes.md");
    expect(html).toContain("read");
    // None of the card's preview: no excerpt, no rendered markdown, no footer.
    expect(html).not.toContain("fv-excerpt");
    expect(html).not.toContain("md-body");
    expect(html).not.toContain("Reading…");
    expect(html).not.toContain("not shown");
  });

  it("a written file still gets the card, with its preview area and footer", async () => {
    const html = await render(FileCard, { file: wrote("workspace/page.html") });
    expect(html).toContain("fv-card");
    expect(html).toContain("Reading…");
    expect(html).toContain("written");
    expect(html).toContain(">Open<");
  });

  it("pressing a tile opens the full-screen viewer on that file, as the card's Open does", () => {
    const tileSource = readFileSync(new URL("../src/components/FileTile.vue", import.meta.url), "utf8");
    expect(tileSource).toContain('@click="open()"');
    expect(tileSource).toContain("openViewer({ path: props.file.path, op: props.file.op })");
    expect(cardSource).toContain("openViewer({ path: props.file.path, op: props.file.op })");
  });

  it("the thread draws each file in the look it was given", () => {
    expect(threadSource).toContain('<FileCard v-if="view.look === \'card\'" :file="view.file" />');
    expect(threadSource).toContain('<FileTile v-else :file="view.file" />');
  });
});
