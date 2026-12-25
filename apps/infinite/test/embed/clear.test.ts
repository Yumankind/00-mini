/**
 * "Clear memory" — the strongest promise the embed makes, and until 2026-09-11 the least true one.
 *
 * The QA pass pressed it and was told *"Cleared. Nothing about this site is kept on this device."*
 * while `sessionStorage["infinite-agent:ia_qa1"]` still held the visitor's own questions (a reload
 * brought them straight back), the knowledge reader still had the owner's FAQ, and the header still
 * said "8 pages known". So the test is about all four places, and about the sentence naming them.
 */

import { afterEach, describe, expect, it, vi } from "vitest";
import { HISTORY_DB, clearSiteMemory, clearedLine, parkKey } from "../../embed/src/clear.js";
import { createKnowledgeReader } from "../../embed/src/knowledge.js";
import { scratchFs } from "../../embed/src/tools/scratch-fs.js";
import { fakeFetch } from "./helpers.js";

/** A stand-in for `SiteIndex` with the two methods the clear needs. */
function fakeIndex(pages: number): { size(): number; clearAll(): Promise<void>; cleared: boolean } {
  let n = pages;
  const it = {
    size: () => n,
    async clearAll() {
      n = 0;
      it.cleared = true;
    },
    cleared: false,
  };
  return it;
}

/** `sessionStorage`, as much of it as the park uses. */
function fakeSession(seed: Record<string, string> = {}): { removeItem(k: string): void; map: Map<string, string> } {
  const map = new Map(Object.entries(seed));
  return { removeItem: (k) => void map.delete(k), map };
}

describe("clearSiteMemory", () => {
  const REF = "ia_qa1";

  it("clears the index, the parked transcript, the knowledge cache and the brain's folder", async () => {
    const index = fakeIndex(8);
    const session = fakeSession({ [parkKey(REF)]: '{"open":true,"transcript":[{"who":"me","text":"pricing"}]}' });
    let knowledgeForgotten = false;
    let brainForgotten = false;
    const scratch = scratchFs();
    await scratch.writeFile("threads/embed/note.md", "something");

    const cleared = await clearSiteMemory({
      index,
      ref: REF,
      session,
      knowledge: { forget: () => void (knowledgeForgotten = true) },
      brain: { forget: async () => void (brainForgotten = true) },
      scratch,
    });

    expect(index.size()).toBe(0);
    expect(session.map.has(parkKey(REF))).toBe(false);
    expect(knowledgeForgotten).toBe(true);
    expect(brainForgotten).toBe(true);
    expect(await scratch.stat("threads/embed/note.md")).toBeNull();
    expect(cleared).toEqual([
      "8 pages of this site",
      "this tab's conversation",
      "the pages it had read into memory",
      "what this chat had noted",
    ]);
  });

  it("names only what it actually cleared — a panel with no brain does not claim one", async () => {
    const cleared = await clearSiteMemory({ index: fakeIndex(1), ref: REF, session: fakeSession() });
    expect(cleared).toEqual(["1 page of this site", "this tab's conversation"]);
    expect(clearedLine(cleared)).toBe(
      "Cleared 1 page of this site and this tab's conversation. Nothing about this site is kept on this device.",
    );
  });

  it("keeps going when one step refuses — a private-mode browser still gets its index cleared", async () => {
    const index = fakeIndex(4);
    const cleared = await clearSiteMemory({
      index,
      ref: REF,
      session: {
        removeItem() {
          throw new Error("storage is not available in this context");
        },
      },
    });
    expect(index.size()).toBe(0);
    expect(cleared).toEqual(["4 pages of this site"]);
    expect(clearedLine(cleared)).not.toContain("conversation");
  });

  it("the transcript key it removes is the key the panel parks under", () => {
    expect(parkKey("ia_qa1")).toBe("infinite-agent:ia_qa1");
  });

  it("really empties the knowledge reader, budget and all", async () => {
    const fetchImpl = fakeFetch({
      "https://shop.example/faq.md": { body: "Refunds take five days.", headers: { "content-type": "text/markdown" } },
    });
    const knowledge = createKnowledgeReader({
      origin: "https://shop.example",
      paths: ["/faq.md"],
      fetchImpl: fetchImpl.fn,
    });
    expect(await knowledge.read("/faq.md")).toContain("Refunds");
    expect(fetchImpl.calls).toHaveLength(1);
    // Cached: a second read costs nothing…
    await knowledge.read("/faq.md");
    expect(fetchImpl.calls).toHaveLength(1);
    // …and after the clear the copy is gone, which is the whole point — it fetches again.
    await clearSiteMemory({ index: fakeIndex(0), ref: "ia_qa1", knowledge });
    expect(await knowledge.read("/faq.md")).toContain("Refunds");
    expect(fetchImpl.calls).toHaveLength(2);
  });
});

describe("the website chat's cached history (phase 5)", () => {
  afterEach(() => vi.unstubAllGlobals());

  it("is deleted with everything else, so the sentence stays true", async () => {
    const deleted: string[] = [];
    vi.stubGlobal("indexedDB", { deleteDatabase: (name: string) => void deleted.push(name) });
    const cleared = await clearSiteMemory({ index: fakeIndex(1), ref: "ia_qa1" });
    expect(deleted).toEqual([HISTORY_DB]);
    expect(HISTORY_DB).toBe("infinite-agent-history");
    // Silent: it is a copy of what the workspace keeps, not a thing of its own to name.
    expect(cleared).toHaveLength(1);
  });

  it("a browser that refuses IndexedDB still gets everything else cleared", async () => {
    vi.stubGlobal("indexedDB", {
      deleteDatabase: () => {
        throw new Error("SecurityError");
      },
    });
    const index = fakeIndex(2);
    await expect(clearSiteMemory({ index, ref: "ia_qa1" })).resolves.toHaveLength(1);
    expect(index.cleared).toBe(true);
  });
});
