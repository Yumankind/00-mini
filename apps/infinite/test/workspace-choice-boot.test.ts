/**
 * THE WORKSPACE SURVIVES A RELOAD (2026-09-24). The live test of shared artifacts found a signed-in
 * Mini with none of its workspace tools after a page reload: `activateWorkspaceId` lived only in
 * memory and only the activation modal re-read it, so comms, the public agent's knowledge, cloud
 * sessions and the artifact tools all stayed off. Pinned: the choice is remembered and recalled, it is
 * forgotten on sign-out, and the app reads the account at boot, after the vault.
 */
import { readFileSync } from "node:fs";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { WORKSPACE_CHOICE_KEY, recallWorkspaceChoice, rememberWorkspaceChoice } from "../src/state/activate-brain.js";

const store = new Map<string, string>();
beforeEach(() => {
  store.clear();
  (globalThis as { localStorage?: unknown }).localStorage = {
    getItem: (k: string) => (store.has(k) ? store.get(k)! : null),
    setItem: (k: string, v: string) => void store.set(k, String(v)),
    removeItem: (k: string) => void store.delete(k),
  };
});
afterEach(() => {
  delete (globalThis as { localStorage?: unknown }).localStorage;
});

const read = (p: string) => readFileSync(new URL(`../src/${p}`, import.meta.url), "utf8");

describe("the chosen workspace is remembered across a reload", () => {
  it("remembers, recalls and forgets", () => {
    expect(recallWorkspaceChoice()).toBeNull();
    rememberWorkspaceChoice("ws_abc123");
    expect(store.get(WORKSPACE_CHOICE_KEY)).toBe("ws_abc123");
    expect(recallWorkspaceChoice()).toBe("ws_abc123");
    rememberWorkspaceChoice(null);
    expect(recallWorkspaceChoice()).toBeNull();
  });

  it("refuses a stored value that is not an id", () => {
    store.set(WORKSPACE_CHOICE_KEY, "javascript:alert(1)");
    expect(recallWorkspaceChoice()).toBeNull();
  });

  it("survives a browser whose storage throws", () => {
    (globalThis as { localStorage?: unknown }).localStorage = {
      getItem: () => {
        throw new Error("denied");
      },
      setItem: () => {
        throw new Error("denied");
      },
      removeItem: () => {
        throw new Error("denied");
      },
    };
    expect(() => rememberWorkspaceChoice("ws_x")).not.toThrow();
    expect(recallWorkspaceChoice()).toBeNull();
  });

  it("is written where the workspace is chosen, read back as the known one, and cleared on sign-out", () => {
    const src = read("state/activate-brain.ts");
    expect(src).toMatch(/workspaceId: id, hasCredits: false \};\n\s*rememberWorkspaceChoice\(id\);/);
    expect(src).toContain("const known = facts.value.workspaceId ?? recallWorkspaceChoice();");
    expect(src).toMatch(/workspaceId: chosen \};\n\s*rememberWorkspaceChoice\(chosen\);/);
    expect(src).toMatch(/await forgetOverblast\(\);\n\s*rememberWorkspaceChoice\(null\);/);
  });
});

describe("the app reads the account at boot", () => {
  it("calls refreshFacts after the vault resumes", () => {
    const app = read("App.vue");
    const vault = app.indexOf("await resumeUnlocked();");
    const facts = app.indexOf("void refreshFacts().catch(() => undefined);");
    expect(vault).toBeGreaterThan(-1);
    expect(facts).toBeGreaterThan(vault);
  });
});
