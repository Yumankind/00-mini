// ⌘K FINDS FILES ON A FRESH LOAD — QA of 2026-09-11, G2.
//
// The palette's placeholder promised "Search commands and files…" and answered "Nothing matches" for
// every file name until the workspace panel had been opened once, because `refreshFiles()` was called
// only by the two panes that DRAW a tree. A reader of the tree that never draws one has to be able to
// ask for it, so the palette calls `ensureFiles()` when it opens.
//
// `ensureFiles` is the seam the component uses and the one a node runner can hold: the component adds
// one `void ensureFiles()` in its open-watcher and a "Reading your files…" line while the walk runs.
// The rule about WHEN a walk is owed is `treeIsStale`, pure, beside the tree it is about.

import { beforeEach, describe, expect, it, vi } from "vitest";
import { shallowRef } from "vue";
import { MemoryFs, scaffoldAgent } from "@00/agent-fs";
import { filesUnder, treeIsStale } from "../src/lib/files-tree.js";
import { rankItems } from "../src/lib/palette.js";

describe("when the tree is owed a walk", () => {
  it("treats empty and never-walked as stale, whatever the clock says", () => {
    expect(treeIsStale(0, 0, 1_000)).toBe(true);
    // The case the palette actually hit: a tree that is empty because nobody has ever asked for one.
    expect(treeIsStale(0, 999, 1_000)).toBe(true);
    expect(treeIsStale(3, 0, 1_000)).toBe(true);
  });

  it("leaves a fresh tree alone, so opening ⌘K four times costs one walk", () => {
    const now = 1_000_000;
    expect(treeIsStale(3, now - 1_000, now)).toBe(false);
    expect(treeIsStale(3, now, now)).toBe(false);
  });

  it("walks again once it is old enough for the agent to have written something", () => {
    const now = 1_000_000;
    expect(treeIsStale(3, now - 60_000, now)).toBe(true);
    expect(treeIsStale(3, now - 59_999, now)).toBe(false);
    expect(treeIsStale(3, now - 10_000, now, 5_000)).toBe(true);
  });
});

// ── The store, over a real filesystem ─────────────────────────────────────────────────────────────

const fs = new MemoryFs();
const fake = { fs, runtime: { on: () => () => undefined } };
vi.mock("../src/state/agent.js", () => ({ agent: shallowRef(fake) }));

const { ensureFiles, fileTree, filesAreStale, filesLoadedAt, refreshFiles, resetFiles } = await import(
  "../src/state/files.js"
);

describe("the palette asking for the files itself", () => {
  beforeEach(async () => {
    resetFiles();
    await scaffoldAgent(fs, { id: "ag_palette1", displayName: "Zero", emoji: "🟢" });
  });

  it("walks on the first ask, and the scaffolded workspace is searchable straight away", async () => {
    expect(fileTree.value).toEqual([]);
    expect(filesAreStale()).toBe(true);

    await ensureFiles();

    const paths = fileTree.value.flatMap((node) => filesUnder(node));
    expect(paths.length).toBeGreaterThan(0);
    // G2's exact repro: `agents`, typed into ⌘K on a fresh load, finds the scaffolded file.
    const items = paths.map((path) => ({ id: path, label: path, section: "File" }));
    expect(rankItems(items, "agents")[0]?.label).toMatch(/AGENTS\.md$/i);
    expect(filesLoadedAt.value).toBeGreaterThan(0);
    expect(filesAreStale()).toBe(false);
  });

  it("does not walk again while the answer is still fresh", async () => {
    await ensureFiles();
    const first = filesLoadedAt.value;
    await ensureFiles();
    expect(filesLoadedAt.value).toBe(first);
    // …and does when the window has passed, which is what `refreshFiles` is for underneath.
    await refreshFiles();
    expect(filesLoadedAt.value).toBeGreaterThanOrEqual(first);
  });

  it("forgets the stamp on a reset, so a restored agent is walked rather than assumed", async () => {
    await ensureFiles();
    resetFiles();
    expect(filesLoadedAt.value).toBe(0);
    expect(filesAreStale()).toBe(true);
  });
});
