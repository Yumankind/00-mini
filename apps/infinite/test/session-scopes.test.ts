/**
 * The session token's scopes, read the worker's way (`lib/session-scopes.ts`), and the public
 * agent's switches (`lib/auto-reply.ts`). Both only decide what the Mini SHOWS; the worker decides
 * what happens.
 */
import { describe, expect, it } from "vitest";
import { hasScope, sessionClaims, tokenCovers } from "../src/lib/session-scopes.js";
import { channelSwitchFor, readAutoReplyOffBody, readPublicAgentChannels } from "../src/lib/auto-reply.js";

const b64 = (o: unknown) => btoa(JSON.stringify(o)).replace(/=+$/, "").replace(/\+/g, "-").replace(/\//g, "_");
const jwt = (payload: unknown) => `${b64({ alg: "HS256" })}.${b64(payload)}.sig`;

describe("hasScope, as the worker has it", () => {
  it("grants * everything, a parent its children, and an exact name itself", () => {
    expect(hasScope(["*"], "auto-reply:manage")).toBe(true);
    expect(hasScope(["business-data"], "business-data:update")).toBe(true);
    expect(hasScope(["auto-reply:read"], "auto-reply:read")).toBe(true);
    expect(hasScope(["auto-reply:read"], "auto-reply:manage")).toBe(false);
  });

  it("lets a deny win, on the name or on its parent", () => {
    expect(hasScope(["*", "-auto-reply:manage"], "auto-reply:manage")).toBe(false);
    expect(hasScope(["*", "-auto-reply"], "auto-reply:manage")).toBe(false);
  });

  it("gives a member's usual scopes neither knowledge write", () => {
    const member = ["read", "read:dm", "dm", "comment", "email:send", "email:read", "webchat:manage", "webchat:read"];
    expect(hasScope(member, "auto-reply:manage")).toBe(false);
    expect(hasScope(member, "business-data:update")).toBe(false);
  });
});

describe("the token's computers map", () => {
  it("reads each workspace's scopes, and nothing from a token that is not one", () => {
    const token = jwt({ sub: "u", computers: { c1: { psId: "p", scopes: ["*"], ownerId: "u" }, c2: { scopes: ["read"] } } });
    expect(sessionClaims(token)).toEqual({ c1: { scopes: ["*"], ownerId: "u" }, c2: { scopes: ["read"], ownerId: null } });
    expect(tokenCovers(token, "c1", "business-data:update")).toBe(true);
    expect(tokenCovers(token, "c2", "business-data:update")).toBe(false);
    expect(tokenCovers(token, "c3", "read")).toBe(false);
    expect(sessionClaims("not.a.token")).toEqual({});
    expect(sessionClaims("eyJ.session.signature")).toEqual({});
  });
});

describe("the public agent's switches", () => {
  const channels = readPublicAgentChannels({
    channels: [
      { channel: "social", platform: "instagram", enabled: true },
      { channel: "social", platform: "whatsapp", enabled: false },
      { channel: "email", platform: "email", enabled: true },
      { channel: "webchat", platform: "website" },
      "junk",
    ],
  });

  it("re-types the read and drops what it cannot read", () => {
    expect(channels).toHaveLength(3);
  });

  it("matches a social row by platform and the others by bucket", () => {
    expect(channelSwitchFor(channels, { channel: "social", platform: "instagram" })).toBe(true);
    expect(channelSwitchFor(channels, { channel: "social", platform: "whatsapp" })).toBe(false);
    expect(channelSwitchFor(channels, { channel: "email", platform: "email" })).toBe(true);
    expect(channelSwitchFor(channels, { channel: "webchat", platform: null })).toBeNull();
  });

  it("reads {off} and nothing else", () => {
    expect(readAutoReplyOffBody({ off: true })).toBe(true);
    expect(readAutoReplyOffBody({ off: "yes" })).toBeNull();
    expect(readAutoReplyOffBody(null)).toBeNull();
  });
});
