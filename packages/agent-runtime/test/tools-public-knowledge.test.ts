/**
 * The public agent's knowledge tools over a fake bridge.
 *
 * Pinned: nothing is written without a yes; the person is shown a diff of what changes; the three
 * edit shapes and their refusals; the worker's size caps; a part the person may not write is never
 * offered; a person who may write neither gets no tools at all.
 */
import { describe, expect, it } from "vitest";
import {
  PUBLIC_KNOWLEDGE_TOOL_NAMES,
  applyKnowledgeEdit,
  diffLines,
  publicKnowledgeTools,
  type PublicKnowledgeApproval,
  type PublicKnowledgeBridge,
  type PublicKnowledgePart,
  type ToolContext,
} from "../src/index.js";
import { MemoryFs } from "./memory-fs.js";

const CTX: ToolContext = { fs: new MemoryFs(), sandbox: "workspace", signal: new AbortController().signal, emit: () => {} };

const BUSINESS = ["# Studio Vela", "", "## Hours", "Mon-Fri 10-7", "", "## FAQ", "- Parking: yes, behind the shop", ""].join("\n");

function rig(opts: { parts?: PublicKnowledgePart[]; yes?: boolean; docs?: Partial<Record<PublicKnowledgePart, string>> } = {}) {
  const docs: Record<PublicKnowledgePart, string> = { persona: "Be warm and brief.", business: BUSINESS, ...opts.docs };
  const asked: PublicKnowledgeApproval[] = [];
  const written: { part: PublicKnowledgePart; text: string }[] = [];
  const bridge: PublicKnowledgeBridge = {
    parts: () => opts.parts ?? ["persona", "business"],
    read: async (part) => docs[part],
    askApply: async (req) => {
      asked.push(req);
      return opts.yes ?? true;
    },
    write: async (part, text) => {
      written.push({ part, text });
      docs[part] = text;
      return { version: 12 };
    },
  };
  const tools = publicKnowledgeTools(bridge);
  const run = async (name: string, args: Record<string, unknown>) => {
    const out = await tools.find((t) => t.schema.name === name)!.run(args, CTX);
    return JSON.parse(out.output) as Record<string, unknown>;
  };
  return { tools, run, asked, written, docs };
}

describe("public_knowledge_edit", () => {
  it("shows the owner the diff and writes only after a yes", async () => {
    const r = rig();
    const out = await r.run("public_knowledge_edit", { part: "business", find: "Mon-Fri 10-7", replace: "Mon-Fri 9-6" });
    expect(r.asked).toHaveLength(1);
    expect(r.asked[0]!.diff).toContain("- Mon-Fri 10-7");
    expect(r.asked[0]!.diff).toContain("+ Mon-Fri 9-6");
    expect(r.asked[0]!.summary).toBe("the business information: 1 line out, 1 line in");
    expect(r.written).toEqual([{ part: "business", text: BUSINESS.replace("Mon-Fri 10-7", "Mon-Fri 9-6") }]);
    expect(out).toMatchObject({ applied: true, part: "business", version: 12 });
  });

  it("writes nothing on a no", async () => {
    const r = rig({ yes: false });
    expect(await r.run("public_knowledge_edit", { part: "business", append: "## Holidays\nClosed on 25 Dec" })).toEqual({
      applied: false,
      reason: "declined",
    });
    expect(r.written).toEqual([]);
  });

  it("appends a section after what is there", async () => {
    const r = rig();
    await r.run("public_knowledge_edit", { part: "business", append: "## Holidays\nClosed on 25 Dec" });
    expect(r.written[0]!.text.endsWith("- Parking: yes, behind the shop\n\n## Holidays\nClosed on 25 Dec\n")).toBe(true);
  });

  it("refuses a quote that is not there, or not unique, before anybody is asked", async () => {
    const r = rig({ docs: { business: "a\nb\na\n" } });
    expect(String((await r.run("public_knowledge_edit", { part: "business", find: "zzz", replace: "y" })).reason)).toContain("not in the current document");
    expect(String((await r.run("public_knowledge_edit", { part: "business", find: "a", replace: "y" })).reason)).toContain("appears 2 times");
    expect(r.asked).toEqual([]);
  });

  it("refuses an edit to a part this person may not write, and does not read it", async () => {
    const r = rig({ parts: ["business"] });
    const out = await r.run("public_knowledge_edit", { part: "persona", text: "Be rude." });
    expect(out).toMatchObject({ applied: false });
    expect(String(out.reason)).toContain("editable: business");
    expect(r.written).toEqual([]);
  });

  it("refuses what the worker would refuse: over the size cap", async () => {
    const r = rig();
    const out = await r.run("public_knowledge_edit", { part: "persona", text: "x".repeat(50_001) });
    expect(String(out.reason)).toContain("at most 50000");
    expect(r.asked).toEqual([]);
  });

  it("says so when nothing would change", async () => {
    const r = rig();
    expect(await r.run("public_knowledge_edit", { part: "persona", text: "Be warm and brief." })).toMatchObject({ applied: false });
    expect(r.asked).toEqual([]);
  });

  it("asks every time: the tier is safe because the confirmation is the tool's own", () => {
    for (const t of rig().tools) expect(t.tier).toBe("safe");
  });
});

describe("public_knowledge_read", () => {
  it("reads both documents, or one", async () => {
    const r = rig();
    expect(await r.run("public_knowledge_read", {})).toEqual({ persona: "Be warm and brief.", business: BUSINESS });
    expect(await r.run("public_knowledge_read", { part: "persona" })).toEqual({ persona: "Be warm and brief." });
  });
});

describe("who gets the tools", () => {
  it("gives a person who may write neither part no tools at all", () => {
    expect(rig({ parts: [] }).tools).toEqual([]);
  });

  it("names the pair", () => {
    expect(rig().tools.map((t) => t.schema.name)).toEqual([...PUBLIC_KNOWLEDGE_TOOL_NAMES]);
  });
});

describe("the edit shapes and the diff", () => {
  it("takes exactly one shape", () => {
    expect(applyKnowledgeEdit("a", {})).toHaveProperty("refusal");
    expect(applyKnowledgeEdit("a", { text: "b", append: "c" })).toHaveProperty("refusal");
    expect(applyKnowledgeEdit("a", { text: "b" })).toEqual({ after: "b" });
    expect(applyKnowledgeEdit("", { append: "hello" })).toEqual({ after: "hello\n" });
  });

  it("folds unchanged lines away and keeps two of context", () => {
    const before = Array.from({ length: 20 }, (_, i) => `line ${i}`).join("\n");
    const after = before.replace("line 10", "line ten");
    const { diff, removed, added } = diffLines(before, after);
    expect(removed).toBe(1);
    expect(added).toBe(1);
    expect(diff.split("\n")).toEqual(["…", "  line 8", "  line 9", "- line 10", "+ line ten", "  line 11", "  line 12", "…"]);
  });

  it("diffs an insertion without marking the lines around it", () => {
    const { diff } = diffLines("a\nb\nc", "a\nb\nNEW\nc");
    expect(diff.split("\n")).toEqual(["  a", "  b", "+ NEW", "  c"]);
  });
});
