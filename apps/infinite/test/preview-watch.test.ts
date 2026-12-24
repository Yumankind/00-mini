/**
 * WHAT MAKES AN OPEN PREVIEW REFRESH. The agent has two ways to write a file: its own file tools,
 * which name the path (`file_changed`), and its shell, which only says a command ended
 * (`command_completed`). The watch has to be right about both, and quiet about everything that is not
 * on the page. The host's half (one reload per burst) is in preview-live.test.ts.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { MemoryFs } from "@00/agent-fs";
import { buildFileSet, buildPageSet, lookAtFolder, lookAtPage, missingOn } from "../src/power/preview-host.js";
import { createPreviewWatch, type Change, type PreviewWatch } from "../src/power/preview-watch.js";

const SITE = "workspace/projects/site";
const paths = (changes: Change[] | null): string[] | null => changes && changes.map((c) => `${c.gone ? "-" : "+"}${c.path}`);

let fs: MemoryFs;
let watch: PreviewWatch;
let applied: (string[] | null)[];

beforeEach(async () => {
  vi.useFakeTimers();
  fs = new MemoryFs();
  await fs.mkdir(`${SITE}/assets`);
  await fs.writeFile(`${SITE}/index.html`, "<h1>one</h1>");
  await fs.writeFile(`${SITE}/assets/app.css`, "h1{}");
  await fs.writeFile("workspace/index.html", '<link rel="stylesheet" href="late.css"><h1>top</h1>');
  watch = createPreviewWatch({ delayMs: 200 });
  applied = [];
});

afterEach(() => {
  watch.stop();
  vi.useRealTimers();
});

const note = (changes: Change[] | null): void => void applied.push(paths(changes));
const followFolder = async (): Promise<void> => {
  const set = await buildFileSet(fs, SITE, { entry: "index.html" });
  watch.follow(set.seen, () => lookAtFolder(fs, SITE), note);
};
const settle = (): Promise<unknown> => vi.advanceTimersByTimeAsync(250);

describe("what makes an open preview refresh", () => {
  it("sees one named write, and one written with the same size at the same instant", async () => {
    await followFolder();
    await fs.writeFile(`${SITE}/index.html`, "<h1>two</h1>");
    watch.touch(`${SITE}/index.html`);
    await settle();
    // A filesystem that cannot tell the time still refreshes for a path that was named.
    watch.touch(`${SITE}/index.html`);
    await settle();
    expect(applied).toEqual([[`+${SITE}/index.html`], [`+${SITE}/index.html`]]);
  });

  it("finds what a shell command wrote, added, moved and removed, with no path to go on", async () => {
    await followFolder();
    await fs.writeFile(`${SITE}/index.html`, "<h1>from bash</h1>");
    await fs.writeFile(`${SITE}/new.js`, "1");
    await fs.rename(`${SITE}/assets/app.css`, `${SITE}/assets/site.css`);
    watch.touch();
    await settle();
    expect(applied).toHaveLength(1);
    expect([...applied[0]!].sort()).toEqual(
      [`+${SITE}/assets/site.css`, `+${SITE}/index.html`, `+${SITE}/new.js`, `-${SITE}/assets/app.css`].sort(),
    );
  });

  it("does nothing for a command or a note that left the page alone", async () => {
    await followFolder();
    watch.touch();
    await settle();
    await fs.mkdir("workspace/memory");
    await fs.writeFile("workspace/memory/today.md", "x");
    watch.touch("workspace/memory/today.md");
    await settle();
    await fs.mkdir(`${SITE}/.git`);
    await fs.writeFile(`${SITE}/.git/HEAD`, "x");
    watch.touch(`${SITE}/.git/HEAD`);
    await settle();
    expect(applied).toEqual([]);
  });

  it("turns a burst of writes into one refresh", async () => {
    await followFolder();
    for (const text of ["a", "bb", "ccc"]) {
      await fs.writeFile(`${SITE}/index.html`, text);
      watch.touch(`${SITE}/index.html`);
      await vi.advanceTimersByTimeAsync(50);
    }
    await fs.writeFile(`${SITE}/assets/app.css`, "h1{color:red}");
    watch.touch(`${SITE}/assets/app.css`);
    await settle();
    expect(applied).toHaveLength(1);
    expect(applied[0]).toHaveLength(2);
  });

  it("picks up a file the page names that did not exist when it was opened", async () => {
    const set = await buildPageSet(fs, "workspace/index.html");
    expect(set.missing).toEqual(["late.css"]);
    watch.follow(set.seen, () => lookAtPage(fs, "workspace/index.html"), note);
    await fs.writeFile("workspace/unrelated.md", "x");
    await fs.writeFile("workspace/late.css", "h1{}");
    watch.touch();
    await settle();
    expect(applied).toEqual([["+workspace/late.css"]]);
    expect(await missingOn(fs, "workspace/index.html")).toEqual([]);
    // The page itself going away is a change like any other, not an error.
    await fs.remove("workspace/index.html");
    watch.touch();
    await settle();
    expect(applied[1]).toEqual(["-workspace/index.html", "-workspace/late.css"]);
    expect(await missingOn(fs, "workspace/index.html")).toEqual([]);
  });

  it("notices a write that landed while the page was still being opened", async () => {
    const set = await buildFileSet(fs, SITE, { entry: "index.html" });
    await fs.writeFile(`${SITE}/index.html`, "<h1>early</h1>");
    watch.touch(`${SITE}/index.html`);
    watch.follow(set.seen, () => lookAtFolder(fs, SITE), note);
    await settle();
    expect(applied).toEqual([[`+${SITE}/index.html`]]);
  });

  it("says so when the folder can no longer be followed, and survives a look that throws", async () => {
    const set = await buildFileSet(fs, SITE, { entry: "index.html" });
    watch.follow(set.seen, () => lookAtFolder(fs, SITE, { maxFiles: 1 }), note);
    watch.touch();
    await settle();
    expect(applied).toEqual([null]);
    let throws = true;
    watch.follow(set.seen, () => (throws ? Promise.reject(new Error("gone")) : lookAtFolder(fs, SITE)), note);
    watch.touch();
    await settle();
    throws = false;
    await fs.writeFile(`${SITE}/index.html`, "back");
    watch.touch();
    await settle();
    expect(applied).toEqual([null, [`+${SITE}/index.html`]]);
  });

  it("forgets a page the person has left, even when a look at it was under way", async () => {
    let release: () => void = () => undefined;
    const held = new Promise<void>((resolve) => (release = resolve));
    const set = await buildFileSet(fs, SITE, { entry: "index.html" });
    watch.follow(set.seen, () => held.then(() => []), note);
    watch.touch();
    await settle();
    watch.stop();
    release();
    await settle();
    watch.touch(`${SITE}/index.html`);
    await settle();
    expect(applied).toEqual([]);
  });

  it("looks again when something changed during a refresh", async () => {
    let release: () => void = () => undefined;
    const held = new Promise<void>((resolve) => (release = resolve));
    const set = await buildFileSet(fs, SITE, { entry: "index.html" });
    watch.follow(set.seen, () => lookAtFolder(fs, SITE), (changes) => {
      note(changes);
      return applied.length === 1 ? held : undefined;
    });
    await fs.writeFile(`${SITE}/index.html`, "first");
    watch.touch();
    await settle();
    await fs.writeFile(`${SITE}/index.html`, "second one");
    watch.touch();
    await settle();
    expect(applied).toHaveLength(1);
    release();
    await settle();
    expect(applied).toHaveLength(2);
  });
});
