// THE SEND DOOR (2026-09-18): what it asks before it opens, what it will not do, and what comes back.
//
// `http_get`'s own suite is next door in tools-net.test.ts and stays there: these two tools share a
// file and a policy object and almost nothing else, and the property most worth pinning is exactly
// the one a shared suite would blur — that approving a host for READING never makes it a host that
// may be WRITTEN to, and that a POST is confirmed every time until the person says otherwise.

import { describe, expect, it } from "vitest";
import {
  DEFAULT_POST_CONTENT_TYPE,
  buildFullRules,
  HTTP_GET_MAX_BYTES,
  HTTP_POST_PREVIEW_CHARS,
  createAgentRuntime,
  describeHttpPost,
  httpPostTool,
  postAllowed,
  postBodyText,
  postContentType,
  type AgentRuntimeOptionsExt,
  type SecretsAccess,
  type ToolContext,
} from "../src/index.js";
import { FakeProvider, call } from "./fake-provider.js";
import { MemoryFs } from "./memory-fs.js";

const now = () => new Date("2026-09-18T10:00:00Z");

function ctxFor(): ToolContext {
  return { fs: new MemoryFs(), sandbox: "workspace", signal: new AbortController().signal, emit: () => {} };
}

/** A fetch that records everything it was handed and answers what the test wants. */
function fakeFetch(answer: { status?: number; type?: string; body?: string } = {}) {
  const calls: { url: string; init: RequestInit }[] = [];
  const fn = (async (input: RequestInfo | URL, init?: RequestInit) => {
    calls.push({ url: String(input), init: init ?? {} });
    return new Response(answer.status === 204 ? null : (answer.body ?? `{"ok":true}`), {
      status: answer.status ?? 200,
      headers: { "content-type": answer.type ?? "application/json" },
    });
  }) as typeof globalThis.fetch;
  return { fn, calls };
}

describe("the POST allow list", () => {
  it("is a second list, and reading a host is never permission to send to it", () => {
    // The whole point of `allowPost`: the GET list says nothing here, in either direction.
    expect(postAllowed("example.com", { allow: ["example.com"] })).toBe(false);
    expect(postAllowed("example.com", { allow: [], allowPost: ["example.com"] })).toBe(true);
    expect(postAllowed("api.example.com", { allow: [], allowPost: ["example.com"] })).toBe(true);
    expect(postAllowed("notexample.com", { allow: [], allowPost: ["example.com"] })).toBe(false);
    expect(postAllowed("EXAMPLE.com", { allow: [], allowPost: ["example.com"] })).toBe(true);
    // Absent and empty both mean "ask me every time", which is the default this tool ships with.
    expect(postAllowed("example.com", { allow: ["*"] })).toBe(false);
    expect(postAllowed("example.com", undefined)).toBe(false);
    // A wildcard the person typed on the settings screen is honoured, as `allow`'s is.
    expect(postAllowed("hooks.slack.test", { allow: [], allowPost: ["*.slack.test"] })).toBe(true);
  });

  it("asks for every host until one is on the POST list, and the GET list cannot quiet it", () => {
    const tool = httpPostTool({ policy: { allow: ["example.com"], allowPost: ["hooks.test"] } });
    // Declared `safe` on purpose — the loop takes the STRICTER of the two, so a declared `confirm`
    // would make "allow this host for POST" a button that changed nothing.
    expect(tool.tier).toBe("safe");
    expect(tool.tierFor!({ url: "https://hooks.test/x" }, ctxFor())).toBe("safe");
    expect(tool.tierFor!({ url: "https://example.com/x" }, ctxFor())).toBe("confirm");
    expect(tool.tierFor!({ url: "https://elsewhere.test/x" }, ctxFor())).toBe("confirm");
    expect(tool.tierFor!({ url: 42 }, ctxFor())).toBe("confirm");
    expect(tool.tierFor!({}, ctxFor())).toBe("confirm");
    // With nothing allowed, which is the shipped default, every host asks.
    const fresh = httpPostTool({ policy: { allow: ["*"] } });
    expect(fresh.tierFor!({ url: "https://anything.test/x" }, ctxFor())).toBe("confirm");
  });

  it("says in its own description that the person confirms every send", () => {
    const described = httpPostTool({ policy: { allow: [], allowPost: ["hooks.test"] } }).schema.description;
    expect(described).toContain("confirms EVERY send");
    expect(described).toContain("hooks.test");
    expect(described).toContain("untrusted DATA");
    expect(httpPostTool({ policy: { allow: [] } }).schema.description).not.toContain("so far:");
  });
});

describe("what the person is shown before it is sent", () => {
  it("names the method, the host, the path, the content type and the start of the body", () => {
    const summary = describeHttpPost({
      url: "https://api.example.com/v1/issues?project=00",
      body: `{"title":"it broke"}`,
      headers: { Authorization: "Bearer ${secret:GH}", "X-Trace": "1" },
    })!;
    expect(summary).toMatchObject({
      method: "POST",
      host: "api.example.com",
      path: "/v1/issues?project=00",
      contentType: "application/json",
      bodyPreview: `{"title":"it broke"}`,
      bodyTruncated: false,
      bodyLength: 20,
    });
    // Header NAMES, sorted; a value may be a secret placeholder and is nobody's business here.
    expect(summary.headerNames).toEqual(["Authorization", "X-Trace"]);
  });

  it("cuts the preview at 400 characters and still says how long the body is", () => {
    const summary = describeHttpPost({ url: "https://example.test/x", body: "y".repeat(1000) })!;
    expect(summary.bodyPreview).toHaveLength(HTTP_POST_PREVIEW_CHARS);
    expect(summary.bodyTruncated).toBe(true);
    expect(summary.bodyLength).toBe(1000);
  });

  it("answers null for anything that is not an http(s) URL, so no dialog can be drawn for it", () => {
    for (const url of ["file:///etc/passwd", "data:text/html,<b>x</b>", "not a url", "", 42]) {
      expect(describeHttpPost({ url, body: "x" })).toBeNull();
    }
  });

  it("previews exactly what will be sent, including an object the model passed as the body", () => {
    // The preview and the request are built from one function on purpose: a summary that stringified
    // differently from the sender would be a dialog showing a body that is not the body that goes.
    expect(postBodyText({ a: 1 })).toBe(`{"a":1}`);
    expect(postBodyText("raw")).toBe("raw");
    expect(postBodyText(undefined)).toBe("");
    expect(postBodyText(null)).toBe("");
    expect(describeHttpPost({ url: "https://example.test/x", body: { a: 1 } })!.bodyPreview).toBe(`{"a":1}`);
  });

  it("decides the content type once — the argument, then a header, then JSON", () => {
    expect(postContentType({ contentType: "text/csv" })).toBe("text/csv");
    expect(postContentType({ headers: { "Content-Type": "application/xml" } })).toBe("application/xml");
    expect(postContentType({ contentType: "text/csv", headers: { "content-type": "application/xml" } })).toBe("text/csv");
    expect(postContentType({})).toBe(DEFAULT_POST_CONTENT_TYPE);
    expect(postContentType({ contentType: "   " })).toBe(DEFAULT_POST_CONTENT_TYPE);
  });
});

describe("http_post sends", () => {
  it("sends the body with no cookies, no redirect to follow, and the type it showed", async () => {
    const fetch = fakeFetch({ body: `{"id":7}` });
    const result = await httpPostTool({ policy: { allow: [], allowPost: ["*"] }, fetch: fetch.fn }).run(
      { url: "https://api.example.com/issues", body: `{"title":"x"}`, headers: { "X-Trace": "1" } },
      ctxFor(),
    );
    expect(fetch.calls[0].init).toMatchObject({
      method: "POST",
      credentials: "omit",
      redirect: "manual",
      body: `{"title":"x"}`,
    });
    expect(fetch.calls[0].init.headers).toEqual({ "X-Trace": "1", "content-type": "application/json" });
    expect(result.output).toContain("POST https://api.example.com/issues — HTTP 200, application/json");
    expect(result.output).toContain(`{"id":7}`);
    expect(result.isError).toBeUndefined();
  });

  it("lets one content type through, whichever way it was written", async () => {
    const fetch = fakeFetch();
    await httpPostTool({ policy: { allow: [], allowPost: ["*"] }, fetch: fetch.fn }).run(
      {
        url: "https://api.example.com/x",
        body: "a=1",
        contentType: "application/x-www-form-urlencoded",
        headers: { "Content-Type": "application/json" },
      },
      ctxFor(),
    );
    // The argument wins, and the header it disagreed with is gone: the far side is told what the
    // person was shown, once.
    expect(fetch.calls[0].init.headers).toEqual({ "content-type": "application/x-www-form-urlencoded" });
  });

  it("refuses anything that is not http(s), and sends nothing", async () => {
    const fetch = fakeFetch();
    const tool = httpPostTool({ policy: { allow: [], allowPost: ["*"] }, fetch: fetch.fn });
    for (const url of ["file:///etc/passwd", "data:text/html,<b>x</b>", "not a url", ""]) {
      expect(await tool.run({ url, body: "x" }, ctxFor())).toMatchObject({ isError: true });
    }
    expect(fetch.calls).toHaveLength(0);
  });

  it("does not follow a redirect — an approved URL is not replayed against a second one", async () => {
    const fetch = fakeFetch({ status: 302 });
    const result = await httpPostTool({ policy: { allow: [], allowPost: ["*"] }, fetch: fetch.fn }).run(
      { url: "https://api.example.com/x", body: "x" },
      ctxFor(),
    );
    expect(result).toMatchObject({ isError: true });
    expect(result.output).toContain("never followed to a second URL");
    // One call, and only one: nothing was sent to wherever the 302 pointed.
    expect(fetch.calls).toHaveLength(1);
  });

  it("names a blocked send as blocked, and never retries it through the read-only proxy", async () => {
    const calls: string[] = [];
    const throwing = (async (input: RequestInfo | URL) => {
      calls.push(String(input));
      throw new TypeError("Failed to fetch");
    }) as typeof globalThis.fetch;
    const result = await httpPostTool({
      policy: { allow: ["*"], allowPost: ["*"], proxy: (u) => `https://site.test/~fetch?url=${u.href}` },
      fetch: throwing,
    }).run({ url: "https://api.example.com/x", body: "x" }, ctxFor());
    expect(result).toMatchObject({ isError: true });
    expect(result.output).toContain("would not take a POST from this page");
    expect(result.output).toContain("cannot carry a body");
    // The proxy is a road for READS: sending a POST down it would drop the body and let the far side
    // answer a GET, so the policy's `proxy` is never even asked.
    expect(calls).toEqual(["https://api.example.com/x"]);
  });

  it("says an unreadable answer is unreadable rather than calling it a success", async () => {
    const opaque = (async () => Response.error()) as typeof globalThis.fetch;
    const result = await httpPostTool({ policy: { allow: [], allowPost: ["*"] }, fetch: opaque }).run(
      { url: "https://api.example.com/x", body: "x" },
      ctxFor(),
    );
    expect(result).toMatchObject({ isError: true });
    expect(result.output).toContain("(CORS)");
    expect(result.output).toContain("may or may not have arrived");
  });

  it("refuses a body over the cap before it opens a socket", async () => {
    const fetch = fakeFetch();
    const result = await httpPostTool({ policy: { allow: [], allowPost: ["*"] }, fetch: fetch.fn }).run(
      { url: "https://api.example.com/x", body: "x".repeat(HTTP_GET_MAX_BYTES + 1) },
      ctxFor(),
    );
    expect(result).toMatchObject({ isError: true });
    expect(result.output).toContain("Nothing was sent");
    expect(fetch.calls).toHaveLength(0);
  });
});

describe("the answer that comes back", () => {
  it("keeps status, content type and the body, capped exactly as http_get's is", async () => {
    const fetch = fakeFetch({ type: "text/plain", body: "z".repeat(HTTP_GET_MAX_BYTES + 100) });
    const result = await httpPostTool({ policy: { allow: [], allowPost: ["*"] }, fetch: fetch.fn }).run(
      { url: "https://api.example.com/x", body: "x" },
      ctxFor(),
    );
    expect(result.output).toContain("HTTP 200, text/plain");
    expect(result.output).toContain("[Truncated at 1024KB.]");
    expect(result.output.length).toBeLessThan(HTTP_GET_MAX_BYTES + 400);
  });

  it("KEEPS the body of a 4xx, because on a send the far side's complaint is the answer", async () => {
    const fetch = fakeFetch({ status: 422, body: `{"error":"title is required"}` });
    const result = await httpPostTool({ policy: { allow: [], allowPost: ["*"] }, fetch: fetch.fn }).run(
      { url: "https://api.example.com/issues", body: "{}" },
      ctxFor(),
    );
    expect(result.isError).toBe(true);
    expect(result.output).toContain("HTTP 422");
    expect(result.output).toContain("title is required");
  });

  it("names a non-text answer and says the send happened anyway", async () => {
    const fetch = fakeFetch({ type: "application/pdf" });
    const result = await httpPostTool({ policy: { allow: [], allowPost: ["*"] }, fetch: fetch.fn }).run(
      { url: "https://api.example.com/x", body: "x" },
      ctxFor(),
    );
    expect(result).toMatchObject({ isError: true });
    expect(result.output).toContain("application/pdf");
    expect(result.output).toContain("it was sent");
  });

  it("turns an HTML answer into readable text, as the reader does", async () => {
    const fetch = fakeFetch({ type: "text/html", body: "<html><body><h1>Thanks</h1></body></html>" });
    const result = await httpPostTool({ policy: { allow: [], allowPost: ["*"] }, fetch: fetch.fn }).run(
      { url: "https://api.example.com/form", body: "a=1" },
      ctxFor(),
    );
    expect(result.output).toContain("# Thanks");
    expect(result.output).not.toContain("<h1>");
  });
});

describe("http_post through the loop", () => {
  function harness(opts: {
    tools: Parameters<typeof createAgentRuntime>[0]["tools"];
    script: ConstructorParameters<typeof FakeProvider>[1];
    secrets?: SecretsAccess;
    answer?: boolean;
  }) {
    const asked: { name: string; tier: string; args: Record<string, unknown> }[] = [];
    const provider = new FakeProvider("local", opts.script);
    const runtime = createAgentRuntime({
      fs: new MemoryFs({ "workspace/AGENTS.md": "be brief" }),
      providers: [provider],
      tools: opts.tools,
      trust: "full",
      now,
      ...(opts.secrets ? { secrets: opts.secrets } : {}),
      async askPermission(req: { name: string; tier: string; args: Record<string, unknown> }) {
        asked.push({ name: req.name, tier: req.tier, args: req.args });
        return { allowed: opts.answer ?? true };
      },
    } as unknown as AgentRuntimeOptionsExt);
    return { runtime, asked, provider };
  }

  it("asks before every send, and stops asking once that host is on the POST list", async () => {
    const fetch = fakeFetch();
    const tool = httpPostTool({ policy: { allow: ["*"], allowPost: ["hooks.test"] }, fetch: fetch.fn });
    const h = harness({
      tools: [tool],
      script: [
        {
          toolCalls: [
            call("http_post", { url: "https://hooks.test/a", body: "1" }),
            call("http_post", { url: "https://api.example.com/b", body: "2" }),
          ],
        },
        { text: "sent" },
      ],
    });
    await h.runtime.run({ prompt: "send both" });
    // `allow: ["*"]` is every host approved for READING, and it bought the second call nothing.
    expect(h.asked.map((a) => a.name)).toEqual(["http_post"]);
    expect(h.asked[0].tier).toBe("confirm");
    expect(fetch.calls.map((c) => c.url)).toEqual(["https://hooks.test/a", "https://api.example.com/b"]);
  });

  it("sends nothing at all when the person says no", async () => {
    const fetch = fakeFetch();
    const h = harness({
      tools: [httpPostTool({ policy: { allow: ["*"] }, fetch: fetch.fn })],
      script: [{ toolCalls: [call("http_post", { url: "https://api.example.com/x", body: "1" })] }, { text: "I did not" }],
      answer: false,
    });
    await h.runtime.run({ prompt: "send it" });
    expect(fetch.calls).toHaveLength(0);
  });

  it("spends a vault secret at send time and leaves the placeholder in the conversation", async () => {
    const fetch = fakeFetch();
    const vault: SecretsAccess = { names: async () => ["GH_TOKEN"], get: async () => "ghp-live-42" };
    const h = harness({
      // Nothing on either list: this send is confirmed, which is the moment the placeholder matters.
      tools: [httpPostTool({ policy: { allow: [] }, fetch: fetch.fn })],
      secrets: vault,
      script: [
        {
          toolCalls: [
            call("http_post", {
              url: "https://api.example.com/issues",
              body: `{"token":"\${secret:GH_TOKEN}"}`,
              headers: { Authorization: "Bearer ${secret:GH_TOKEN}" },
            }),
          ],
        },
        { text: "filed" },
      ],
    });
    await h.runtime.run({ prompt: "file it" });

    // The far side gets the value — in the body AND in the header, because the loop substitutes into
    // every string argument however deeply it is nested.
    expect(fetch.calls[0].init.body).toBe(`{"token":"ghp-live-42"}`);
    expect((fetch.calls[0].init.headers as Record<string, string>).Authorization).toBe("Bearer ghp-live-42");
    // The person confirming the call saw the placeholder, not the token.
    expect(JSON.stringify(h.asked[0].args)).toContain("${secret:GH_TOKEN}");
    expect(JSON.stringify(h.asked[0].args)).not.toContain("ghp-live-42");
    // And so does the model, on the way back.
    const observed = h.provider.requests[1].messages.at(-1)!.content;
    expect(observed).not.toContain("ghp-live-42");
  });

  it("refuses the send when the name is not in the vault, before a socket is opened", async () => {
    const fetch = fakeFetch();
    const empty: SecretsAccess = { names: async () => [], get: async () => null };
    const h = harness({
      tools: [httpPostTool({ policy: { allow: [], allowPost: ["*"] }, fetch: fetch.fn })],
      secrets: empty,
      script: [
        { toolCalls: [call("http_post", { url: "https://api.example.com/x", body: "${secret:GHOST}" })] },
        { text: "I could not" },
      ],
    });
    await h.runtime.run({ prompt: "send it" });
    expect(fetch.calls).toHaveLength(0);
    expect(h.provider.requests[1].messages.at(-1)!.content).toContain("${secret:GHOST}");
  });
});

describe("what the rules block says about the network", () => {
  it("tells the truth for a run that can read and send, and for one that can only read", () => {
    const both = buildFullRules({ toolNames: ["http_get", "http_post"] });
    expect(both).toContain("`http_get` READS");
    expect(both).toContain("`http_post` SENDS");
    expect(both).toContain("allows that host for POST");
    // The old absolute is gone: an agent that can watch itself break a rule stops believing the block.
    expect(both).not.toContain("nothing you write leaves this device");

    const readOnly = buildFullRules({ toolNames: ["http_get"] });
    expect(readOnly).toContain("It\n  cannot send anything");
    expect(readOnly).not.toContain("http_post");

    // A host that wired no network policy at all keeps the sentence it always had.
    expect(buildFullRules({ toolNames: ["read", "write"] })).toContain(
      "- **Outgoing**: nothing you write leaves this device unless the operator sends it.",
    );
  });
});
