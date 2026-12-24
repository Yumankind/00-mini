// The fix is not in the permission record, it is in the person's own allow list: the dialog's second
// button writes the host into `settings.network.allow` (or `allowPost`), which is the list the tool
// re-reads on its next call and the list the Network settings screen edits. So what this suite holds
// is the round trip — dialog to settings to policy to screen — plus the three rules the shortcut
// could quietly break: the exact host and never a wildcard, the two lists never leaking into each
// other, and the write landing BEFORE the waiting agent loop is released.

import { beforeEach, describe, expect, it, vi } from "vitest";
import { createSSRApp, shallowRef } from "vue";
import { renderToString } from "vue/server-renderer";
import { hostAllowed, postAllowed, type NetworkPolicy } from "@00/agent-runtime";
import { syncNetworkPolicy } from "../src/runtime/bootstrap.js";

/** The agent, as far as this screen is concerned: a settings document and a way to write it. */
const fake = {
  settingsValue: { selected: "auto" } as Record<string, unknown>,
  writes: 0,
  settings: () => fake.settingsValue,
  async saveSettings(next: Record<string, unknown>) {
    fake.writes += 1;
    fake.settingsValue = next;
  },
  async refreshBrains() {
    return [];
  },
};

vi.mock("../src/state/agent.js", () => ({ agent: shallowRef(fake) }));

const {
  allowHost,
  allowHostAndAnswer,
  allowedHosts,
  allowedPostHosts,
  forgetHost,
  hostOfUrl,
  normaliseHost,
  resetNetworkHosts,
  syncNetworkHosts,
} = await import("../src/state/network-hosts.js");
const { askPermission, current, resetApprovals } = await import("../src/state/approvals.js");
const NetworkPanel = (await import("../src/components/NetworkPanel.vue")).default;
const ApprovalsModal = (await import("../src/components/ApprovalsModal.vue")).default;

function network(): { allow?: string[]; allowPost?: string[] } | undefined {
  return fake.settingsValue.network as { allow?: string[]; allowPost?: string[] } | undefined;
}

async function render(): Promise<string> {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  return await renderToString(createSSRApp(NetworkPanel as any));
}

async function renderDialog(): Promise<string> {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  return await renderToString(createSSRApp(ApprovalsModal as any));
}

beforeEach(() => {
  fake.settingsValue = { selected: "auto" };
  fake.writes = 0;
  resetNetworkHosts();
  resetApprovals();
});

describe("what may go on a list", () => {
  it("takes a host in the spellings a person types, and refuses what is not one", () => {
    expect(normaliseHost("Example.COM")).toBe("example.com");
    expect(normaliseHost("  api.example.com  ")).toBe("api.example.com");
    expect(normaliseHost("https://example.com/docs?x=1")).toBe("example.com");
    // A port is dropped rather than kept: the matcher compares hostnames, so an entry carrying one
    // would look like a permission and match nothing at all.
    expect(normaliseHost("example.com:8080")).toBe("example.com");
    expect(normaliseHost("example.com.")).toBe("example.com");
    // The wildcard IS accepted here, because here is the settings field with the whole list in view.
    expect(normaliseHost("*.example.com")).toBe("*.example.com");
    expect(normaliseHost("*")).toBe("*");
    for (const bad of ["", "   ", "not a host", "under_score.com", "https://", "a..b"]) {
      expect(normaliseHost(bad), bad).toBeNull();
    }
  });

  it("takes only the exact hostname off a URL — an approval never infers a wildcard", () => {
    expect(hostOfUrl("https://api.example.com/v1/x?y=1")).toBe("api.example.com");
    expect(hostOfUrl("http://LOCALHOST:3000/x")).toBe("localhost");
    for (const bad of ["file:///etc/passwd", "data:text/html,x", "not a url", "", 42, null]) {
      expect(hostOfUrl(bad), String(bad)).toBeNull();
    }
  });
});

describe("the dialog's two choices", () => {
  it("writes the host the person approved into the reading list, and lets the call through", async () => {
    const decided = askPermission({ name: "http_get", tier: "confirm", args: { url: "https://api.example.com/x" } });
    expect(current.value?.name).toBe("http_get");

    const added = await allowHostAndAnswer(current.value!.id, "get", current.value!.args.url);

    expect(added).toBe("api.example.com");
    expect(await decided).toEqual({ allowed: true });
    // NOT `remember: "always"`: that word is the runtime's and is scoped to the TOOL, so it would
    // mean "fetch anything, anywhere, for ever" — the one thing nobody means by this button.
    expect(await decided).not.toHaveProperty("remember");
    expect(network()?.allow).toEqual(["api.example.com"]);
    // And the exact host, never the registrable domain and never a wildcard.
    expect(network()?.allow).not.toContain("example.com");
    expect(network()?.allow).not.toContain("*.example.com");
    // The reading answer left the sending list alone.
    expect(network()?.allowPost).toEqual([]);
    expect(current.value).toBeNull();
  });

  it("writes a POST approval into the OTHER list, and never into the reading one", async () => {
    await allowHost("get", "api.example.com");
    const decided = askPermission({
      name: "http_post",
      tier: "confirm",
      args: { url: "https://hooks.example.com/build", body: "{}" },
    });

    expect(await allowHostAndAnswer(current.value!.id, "post", current.value!.args.url)).toBe("hooks.example.com");
    expect(await decided).toEqual({ allowed: true });
    expect(network()?.allowPost).toEqual(["hooks.example.com"]);
    expect(network()?.allow).toEqual(["api.example.com"]);
  });

  it("releases the waiting loop even when the URL was not one, having written nothing", async () => {
    const decided = askPermission({ name: "http_get", tier: "confirm", args: { url: "not a url" } });
    expect(await allowHostAndAnswer(current.value!.id, "get", current.value!.args.url)).toBeNull();
    // The person pressed a button: the promise the loop is blocked on has to settle whatever the
    // argument looked like, or the run hangs holding a lock nobody can see.
    expect(await decided).toEqual({ allowed: true });
    expect(network()).toBeUndefined();
  });

  it("does not write the same host twice, however often the person presses it", async () => {
    await allowHost("get", "api.example.com");
    const writes = fake.writes;
    expect(await allowHost("get", "API.example.com")).toBe("api.example.com");
    expect(network()?.allow).toEqual(["api.example.com"]);
    expect(fake.writes).toBe(writes);
  });
});

describe("the policy the tools are holding", () => {
  it("answers `safe` for the approved host on the very next call, and only for the right tool", async () => {
    // The live object the tool table was built with at boot (runtime/bootstrap.ts).
    const policy: NetworkPolicy = { allow: [], allowPost: [] };
    expect(hostAllowed("api.example.com", policy)).toBe(false);

    const decided = askPermission({ name: "http_get", tier: "confirm", args: { url: "https://api.example.com/x" } });
    await allowHostAndAnswer(current.value!.id, "get", current.value!.args.url);
    await decided;
    syncNetworkPolicy(policy, fake.settingsValue as never);

    expect(hostAllowed("api.example.com", policy)).toBe(true);
    // The read approval bought the sender nothing, which is the whole reason there are two lists.
    expect(postAllowed("api.example.com", policy)).toBe(false);
  });

  it("refills the arrays the tools hold rather than replacing them", () => {
    const policy: NetworkPolicy = { allow: [], allowPost: [] };
    const allow = policy.allow;
    const allowPost = policy.allowPost;
    syncNetworkPolicy(policy, { selected: "auto", network: { allow: ["a.test"], allowPost: ["b.test"] } } as never);
    // Identity, not contents: the tools were built with THESE arrays and re-read them on every call,
    // so a fresh array here would type-check and quietly stop working in the app.
    expect(policy.allow).toBe(allow);
    expect(policy.allowPost).toBe(allowPost);
    expect(allow).toEqual(["a.test"]);
    expect(allowPost).toEqual(["b.test"]);
    // And a settings document with no network block at all empties them again.
    syncNetworkPolicy(policy, { selected: "auto" } as never);
    expect(allow).toEqual([]);
    expect(allowPost).toEqual([]);
  });
});

describe("the Network settings screen", () => {
  it("shows both lists empty before anything is approved", async () => {
    const html = await render();
    expect(html).toContain("Hosts your agent may read");
    expect(html).toContain("Hosts your agent may send to");
    expect(html).toContain("No hosts yet. Your agent asks before every one.");
    expect(html).toContain("Reading a host is never permission to send to it.");
  });

  it("lists what the person approved, each with a way to take it back", async () => {
    fake.settingsValue = {
      selected: "auto",
      network: { allow: ["api.example.com", "*.docs.test"], allowPost: ["hooks.example.com"] },
    };
    syncNetworkHosts();
    expect(allowedHosts.value).toEqual(["api.example.com", "*.docs.test"]);
    expect(allowedPostHosts.value).toEqual(["hooks.example.com"]);

    const html = await render();
    expect(html).toContain("api.example.com");
    expect(html).toContain("*.docs.test");
    expect(html).toContain("hooks.example.com");
    expect(html).not.toContain("No hosts yet.");
    // One Remove per host, across the two lists.
    expect(html.split("Remove").length - 1).toBeGreaterThanOrEqual(3);
  });

  it("removes one entry and leaves the other list untouched", async () => {
    fake.settingsValue = {
      selected: "auto",
      network: { allow: ["api.example.com", "docs.test"], allowPost: ["api.example.com"] },
    };
    syncNetworkHosts();

    await forgetHost("get", "api.example.com");

    expect(network()?.allow).toEqual(["docs.test"]);
    // The same name on the sending list is a DIFFERENT permission and is not withdrawn with it.
    expect(network()?.allowPost).toEqual(["api.example.com"]);
    expect(allowedHosts.value).toEqual(["docs.test"]);

    // A host that is not on the list writes nothing at all.
    const writes = fake.writes;
    await forgetHost("get", "nowhere.test");
    expect(fake.writes).toBe(writes);
  });

  it("keeps everything else in the settings document when it writes a host", async () => {
    fake.settingsValue = { selected: "local", overblast: { baseUrl: "https://x.test", model: "m" } };
    syncNetworkHosts();
    await allowHost("post", "hooks.example.com");
    expect(fake.settingsValue.selected).toBe("local");
    expect(fake.settingsValue.overblast).toEqual({ baseUrl: "https://x.test", model: "m" });
    expect(network()?.allowPost).toEqual(["hooks.example.com"]);
  });
});

describe("the dialog a network call draws", () => {
  it("asks about the HOST for a read, and offers once or always", async () => {
    void askPermission({ name: "http_get", tier: "confirm", args: { url: "https://api.example.com/v1/x" } });
    const html = await renderDialog();
    expect(html).toContain("Your agent wants to read api.example.com");
    expect(html).toContain("Just this once");
    expect(html).toContain("Always allow api.example.com");
    // The generic dialog's headline is about a CHANGE, and a GET changes nothing.
    expect(html).not.toContain("wants to make a change");
    // Nothing here offers to allow sending: that is the other list and the other question.
    expect(html).not.toContain("Allow sending to");
  });

  it("shows a send as what is going, and offers once or this host for POST", async () => {
    void askPermission({
      name: "http_post",
      tier: "confirm",
      args: {
        url: "https://hooks.example.com/build?token=1",
        body: `{"text":"the build is green"}`,
        contentType: "application/json",
        headers: { Authorization: "Bearer ${secret:HOOK}" },
      },
    });
    const html = await renderDialog();
    expect(html).toContain("Your agent wants to send to hooks.example.com");
    expect(html).toContain("POST hooks.example.com/build?token=1");
    expect(html).toContain("application/json");
    expect(html).toContain("Authorization");
    expect(html).toContain("the build is green");
    expect(html).toContain("Send once");
    expect(html).toContain("Allow sending to hooks.example.com");
    expect(html).not.toContain("Always allow");
    // Header NAMES and no values: the placeholder would be harmless (the loop resolves it only
    // after this promise settles) but a header value is where a token lives, and it has no business
    // on a screen somebody may be holding up in a meeting.
    expect(html).not.toContain("Bearer");
    expect(html).not.toContain("${secret:HOOK}");
  });

  it("says how much of a long body it is showing", async () => {
    void askPermission({
      name: "http_post",
      tier: "confirm",
      args: { url: "https://hooks.example.com/x", body: "y".repeat(900) },
    });
    const html = await renderDialog();
    expect(html).toContain("Showing the first 400 of 900 characters.");
  });

  it("leaves every other tool with the dialog it always had", async () => {
    void askPermission({ name: "write", tier: "confirm", args: { path: "workspace/notes.md" } });
    const html = await renderDialog();
    expect(html).toContain("Allow once");
    expect(html).toContain("Always allow");
    expect(html).toContain("workspace/notes.md");
    expect(html).not.toContain("Just this once");
  });

  it("treats an http_get with an unusable url as an ordinary confirmation", async () => {
    // No host means no host button: there is nothing a sticky approval could be about.
    void askPermission({ name: "http_get", tier: "confirm", args: { url: "file:///etc/passwd" } });
    const html = await renderDialog();
    expect(html).toContain("Allow once");
    expect(html).not.toContain("Just this once");
  });
});
