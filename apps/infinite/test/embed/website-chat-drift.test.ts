/**
 * WHAT THE EMBED'S DOCS AND COPY SAY, HELD TO WHAT IT DOES (website chat P0, 2026-09-25).
 *
 *   · `capabilities.documents` / `memory` promised writing and remembering; the allow-list carries
 *     neither, so the field docs now say "read-only" and this pins the fact they describe.
 *   · The landing's free tier promised "the sponsored one" as a brain; the embed has no sponsored
 *     brain (its chain is the workspace's, then the visitor's own), and a workspace's website chat
 *     never uses one (decision D9).
 */
import { readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { EMBED_FORBIDDEN_TOOLS, EMBED_RUNTIME_TOOLS, EMBED_TOOL_ALLOWLIST } from "../../embed/src/tools/allowlist";
import { DOCUMENT_TOOL_NAMES, MEMORY_TOOL_NAMES } from "../../embed/src/tools/index";
import { INSTALL_FREE } from "../../src/landing/install-setup";

const HERE = dirname(fileURLToPath(import.meta.url));

describe("documents and memory, as the allow-list has them", () => {
  it("no writer and no remember ever reaches a model, whatever the switches say", () => {
    for (const name of [...DOCUMENT_TOOL_NAMES, ...MEMORY_TOOL_NAMES]) {
      expect(EMBED_TOOL_ALLOWLIST, name).not.toContain(name);
      expect(EMBED_FORBIDDEN_TOOLS as readonly string[], name).toContain(name);
    }
  });

  it("documents opens the read-only light table and nothing else", () => {
    expect([...EMBED_RUNTIME_TOOLS]).toEqual(["read", "ls", "grep", "find"]);
  });

  it("the field docs say so", () => {
    const source = readFileSync(resolve(HERE, "../../embed/src/site-config.ts"), "utf8");
    expect(source).toContain("THE THREAD FOLDER, READ-ONLY IN THE EMBED");
    expect(source).toContain("`remember`, which the embed does NOT carry");
  });
});

describe("the free tier's brain", () => {
  it("promises no sponsored brain", () => {
    for (const line of INSTALL_FREE) expect(line.toLowerCase()).not.toContain("sponsored");
  });

  it("the embed builds no sponsored provider", () => {
    const loader = readFileSync(resolve(HERE, "../../embed/src/loader.ts"), "utf8");
    expect(loader).not.toMatch(/sponsored/i);
  });
});
