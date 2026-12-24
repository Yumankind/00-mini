/**
 * THE 00 MINI DEFERS TO THE WORKSPACE: the rule `state/site-settings.ts` feeds with the
 * settings door's answer, and the URL the read-only screens link to.
 */
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { managedBy, workspaceSettingsUrl } from "../src/state/site-managed.js";

describe("is this website chat controlled by its workspace", () => {
  it("is when the door answered a workspace document", () => {
    expect(managedBy("workspace", { intro: { name: "A" } })).toBe(true);
  });

  it("is when a workspace owns the agent, whatever answered", () => {
    expect(managedBy("bundle", { ownerKind: "workspace" })).toBe(true);
    expect(managedBy(null, { ownerKind: "workspace" })).toBe(true);
  });

  it("is not for the agent's own bundle, nothing at all, or a connected workspace that never saved", () => {
    expect(managedBy("bundle", { intro: {} })).toBe(false);
    expect(managedBy(null, null)).toBe(false);
    expect(managedBy("", { ownerKind: "key" })).toBe(false);
  });

  it("links to the console's workspace Settings, Website chat", () => {
    expect(workspaceSettingsUrl("https://console.overblast.app")).toBe("https://console.overblast.app/settings#website-chat");
    expect(workspaceSettingsUrl("https://console.overblast.app/")).toBe("https://console.overblast.app/settings#website-chat");
  });

  it("is what the state reads, and a managed chat is never saved from the Mini", () => {
    const state = readFileSync(new URL("../src/state/site-settings.ts", import.meta.url), "utf8");
    expect(state).toContain('export const siteSettingsManaged = computed(() => siteSettingsRoad.value !== "none" && managedBy(source.value, live.value));');
    expect(state).toMatch(/if \(activateWorkspaceId\.value && appId\(\)\) return "workspace";\s+if \(isClaimed\.value && agentRef\.value\) return "owner";\s+return "none";/);
    expect(state).toContain("if (siteSettingsManaged.value) return false;");
    // The source is taken from each of the three reads.
    expect(state).toContain('source.value = typeof body?.source === "string" ? body.source : null;');
    expect(state).toContain("source.value = result.value.source || null;");
    expect(state).toContain('if (published !== null) source.value = "bundle";');
  });
});
