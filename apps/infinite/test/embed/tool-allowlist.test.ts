/**
 * 00 MINI FOR WEBSITES IS THE LIGHT AGENT, AND THIS IS THE TEST THAT KEEPS IT ONE.
 *
 * `embed/src/tools/allowlist.ts` is the only list of names the embed may hand a model. These
 * assertions fail the day a new tool reaches the embed without being put on it, and the day one of
 * the owned agent's tools (00 Mini Code) is put on it by mistake.
 */
import { describe, expect, it } from "vitest";
import {
  ARTIFACT_TOOL_NAMES,
  COMMS_TOOL_NAMES,
  CLOUD_SESSION_TOOL_NAMES,
  OUTGOING_TOOL_NAMES,
  PUBLIC_KNOWLEDGE_TOOL_NAMES,
  fullTools,
  gitTools,
  type GitOps,
  type Tool,
} from "@00/agent-runtime";
import { LIGHT_TOOL_NAMES } from "@00/agent-runtime/light";
import { MemoryFs } from "@00/agent-fs";
import {
  EMBED_FORBIDDEN_TOOLS,
  EMBED_RUNTIME_TOOLS,
  EMBED_TOOL_ALLOWLIST,
  EMBED_WORKSPACE_TOOLS,
  allowEmbedTools,
  isEmbedTool,
} from "../../embed/src/tools/allowlist.js";
import { SITE_TOOL_NAMES } from "../../embed/src/tools/index.js";
import { embedToolTable } from "../../embed/src/brain-impl.js";
import { toToolSpec } from "../../embed/src/overblast/tools.js";
import { DEFAULT_CAPABILITIES } from "../../embed/src/site-config.js";

const tool = (name: string): Tool => ({
  schema: { name, description: name, parameters: { type: "object", properties: {} } },
  tier: "safe",
  async run() {
    return { output: "" };
  },
});

/** Every tool the OWNED agent can be built with: every option on, so nothing hides behind a flag. */
function ownedToolNames(): string[] {
  const fakeGit = {} as GitOps;
  const all = fullTools({
    fs: new MemoryFs(),
    shell: { available: true, run: async () => ({ stdout: "", stderr: "", exitCode: 0 }) } as never,
    git: fakeGit,
    secrets: { names: async () => [] } as never,
    network: { allow: [] },
    tasks: { agentId: "a1" } as never,
  }).map((t) => t.schema.name);
  return [
    ...all,
    ...gitTools(fakeGit).map((t) => t.schema.name),
    ...COMMS_TOOL_NAMES,
    ...OUTGOING_TOOL_NAMES,
    ...PUBLIC_KNOWLEDGE_TOOL_NAMES,
    ...CLOUD_SESSION_TOOL_NAMES,
    ...ARTIFACT_TOOL_NAMES,
    // The app's own additions (runtime/mac-run.ts, runtime/publish-tool.ts).
    "mac_run",
    "publish_site",
  ];
}

describe("the embed's allow-list", () => {
  it("covers every tool the site table can build", () => {
    for (const name of SITE_TOOL_NAMES) expect(isEmbedTool(name), name).toBe(true);
  });

  it("covers the runtime's light table, which is read-only", () => {
    for (const name of LIGHT_TOOL_NAMES) expect(isEmbedTool(name), name).toBe(true);
    // `read_public` is the site table's, so the runtime part names the other four.
    expect([...EMBED_RUNTIME_TOOLS].sort()).toEqual(LIGHT_TOOL_NAMES.filter((n) => n !== "read_public").sort());
  });

  it("never meets the owned agent's tools", () => {
    const allowed = new Set(EMBED_TOOL_ALLOWLIST);
    for (const name of EMBED_FORBIDDEN_TOOLS) expect(allowed.has(name), name).toBe(false);
  });

  it("forbids EVERY tool the owned agent has, including this round's channel, knowledge and cloud tools", () => {
    const forbidden = new Set<string>(EMBED_FORBIDDEN_TOOLS);
    const owned = ownedToolNames();
    // A floor, so a fullTools() that silently built nothing cannot pass the loop below.
    expect(owned.length).toBeGreaterThan(25);
    for (const name of owned) {
      if (LIGHT_TOOL_NAMES.includes(name as (typeof LIGHT_TOOL_NAMES)[number])) continue; // shared read-only table
      expect(forbidden.has(name), `${name} is an owned-agent tool and must be in EMBED_FORBIDDEN_TOOLS`).toBe(true);
      expect(isEmbedTool(name), name).toBe(false);
    }
    for (const name of ["outgoing_message", "auto_reply_status", "public_knowledge_read", "public_knowledge_edit", "cloud_session_start", "cloud_session_status", "artifact_share", "artifact_comments"]) {
      expect(owned, name).toContain(name);
    }
  });

  it("has no duplicates", () => {
    expect(new Set(EMBED_TOOL_ALLOWLIST).size).toBe(EMBED_TOOL_ALLOWLIST.length);
  });
});

describe("the table the embed's model is handed", () => {
  it("drops a name that is not on the list, whatever handed it in", () => {
    const table = embedToolTable(DEFAULT_CAPABILITIES, [tool("site_search"), tool("bash"), tool("inbox_reply"), tool("brand_new_tool")]);
    expect(table.map((t) => t.schema.name)).toEqual(["site_search"]);
  });

  it("drops the owned agent's tools even with every capability on", () => {
    const every = { ...DEFAULT_CAPABILITIES, documents: true, memory: true };
    const table = embedToolTable(every, ownedToolNames().map(tool));
    for (const t of table) expect(isEmbedTool(t.schema.name), t.schema.name).toBe(true);
    const names = table.map((t) => t.schema.name);
    for (const forbidden of EMBED_FORBIDDEN_TOOLS) expect(names).not.toContain(forbidden);
  });

  it("keeps the order of what it was given", () => {
    expect(allowEmbedTools([tool("page_open"), tool("site_pages")]).map((t) => t.schema.name)).toEqual(["page_open", "site_pages"]);
  });
});

describe("the worker's published workspace tools", () => {
  const row = (name: string) => ({ name, kind: "knowledge", description: "d", parameters: { type: "object", properties: {} } });

  it("keeps the names the allow-list carries", () => {
    for (const name of EMBED_WORKSPACE_TOOLS) expect(toToolSpec(row(name))?.name).toBe(name);
  });

  it("drops any other name, so a new worker tool cannot reach a visitor's page unreviewed", () => {
    for (const name of ["inbox_reply", "public_knowledge_edit", "bash", "list_team", "save_user_memory"]) {
      expect(toToolSpec(row(name)), name).toBeNull();
    }
  });
});
