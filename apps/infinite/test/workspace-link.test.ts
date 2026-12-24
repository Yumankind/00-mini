/**
 * THE OVERBLAST LINK — the offer, the accept, the withdrawal.
 *
 * TWO LAYERS, ONE FILE. `registry/overblast-link.ts` is pure and is tested with numbers and strings;
 * `state/workspace-link.ts` is tested against a fake client, because the thing that can be wrong there
 * is WHICH call it makes and WHAT it does with each refusal.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  CONSOLE_CREDITS_PATH,
  CONSOLE_PLANS_PATH,
  CONSOLE_SIGN_IN_PATH,
  CONSOLE_SOCIAL_PATH,
  CONSOLE_WORKSPACE_PARAM,
  CONSOLE_WORKSPACE_PATH,
  consoleOrigin,
  consoleUrl,
  creditsPageUrl,
  linkFrom,
  minutesToAccept,
  offerPageUrl,
  plansPageUrl,
  signInPageUrl,
  socialPageUrl,
  withClock,
  workspacePageUrl,
  type OverblastLinkAnswer,
} from "../src/registry/overblast-link.js";
import type { OverblastAccepted, RegistryResult } from "../src/registry/client.js";

const APP = "iaa_abc123";
const OFFER = "iol_abcdefghijkmnpqr2345";
const NOW = Date.parse("2026-09-17T12:00:00.000Z");
/** 30 minutes after `NOW` — the worker's own offer window (`OVERBLAST_LINK_OFFER_TTL_SECONDS`). */
const IN_30 = new Date(NOW + 30 * 60_000).toISOString();

const answer = (over: Partial<OverblastLinkAnswer> = {}): OverblastLinkAnswer => ({
  status: "none",
  workspaceName: null,
  linkId: null,
  expiresAt: null,
  ...over,
});

// ── The pure half ───────────────────────────────────────────────────────────────────────────────

describe("the link, as a value", () => {
  it("reads the worker's three statuses", () => {
    expect(linkFrom(answer(), NOW)).toEqual({ state: "none" });
    expect(linkFrom(answer({ status: "active", workspaceName: "Blue Bottle" }), NOW)).toEqual({
      state: "linked",
      workspaceName: "Blue Bottle",
      since: null,
    });
    expect(linkFrom(answer({ status: "offered", workspaceName: "Blue Bottle", linkId: OFFER, expiresAt: IN_30 }), NOW)).toEqual({
      state: "offered",
      linkId: OFFER,
      workspaceName: "Blue Bottle",
      expiresAt: IN_30,
    });
  });

  it("keeps the workspace's name, which is what makes an offer recognisable", () => {
    // The one defence the offer-then-accept order needs: a stranger who owns a workspace can offer a
    // link to somebody else's agent, and the name on screen is what lets its owner say "not mine".
    const link = linkFrom(answer({ status: "offered", workspaceName: "Someone Else Ltd", linkId: OFFER, expiresAt: IN_30 }), NOW);
    expect(link.state === "offered" && link.workspaceName).toBe("Someone Else Ltd");
  });

  it("reads an offer that is already past its expiry as expired, not as an offer", () => {
    const stale = new Date(NOW - 1_000).toISOString();
    expect(linkFrom(answer({ status: "offered", workspaceName: "Blue Bottle", linkId: OFFER, expiresAt: stale }), NOW)).toEqual({
      state: "expired",
      workspaceName: "Blue Bottle",
    });
  });

  it("reads an offer with no usable id as no offer at all", () => {
    // An Accept button with nothing to send is worse than no card: it fails on the press, by which
    // time the person believes something happened.
    expect(linkFrom(answer({ status: "offered", expiresAt: IN_30 }), NOW)).toEqual({ state: "none" });
    expect(linkFrom(answer({ status: "offered", linkId: "nope", expiresAt: IN_30 }), NOW)).toEqual({ state: "none" });
    expect(linkFrom(answer({ status: "offered", linkId: OFFER, expiresAt: "soon" }), NOW)).toEqual({ state: "none" });
  });

  it("runs an offer out on the clock alone, and touches nothing else", () => {
    const offered = linkFrom(answer({ status: "offered", workspaceName: "Blue Bottle", linkId: OFFER, expiresAt: IN_30 }), NOW);
    expect(withClock(offered, NOW + 29 * 60_000)).toBe(offered);
    expect(withClock(offered, NOW + 31 * 60_000)).toEqual({ state: "expired", workspaceName: "Blue Bottle" });
    const linked = { state: "linked", workspaceName: "Blue Bottle", since: null } as const;
    expect(withClock(linked, NOW + 10 * 86_400_000)).toBe(linked);
  });

  it("counts the minutes up, never past zero, and never from a timestamp it cannot read", () => {
    expect(minutesToAccept(IN_30, NOW)).toBe(30);
    // Rounded up: the last partial minute is "1 minute left", which is true, and not "0", which is not.
    expect(minutesToAccept(new Date(NOW + 30_000).toISOString(), NOW)).toBe(1);
    expect(minutesToAccept(new Date(NOW - 60_000).toISOString(), NOW)).toBe(0);
    expect(minutesToAccept("not a date", NOW)).toBe(0);
  });
});

describe("where the offer is made", () => {
  it("sends the owner to the console's websites page with the agent and the way back", () => {
    const url = offerPageUrl(APP, "https://mini.example/app?pane=website", null, "https://console.overblast.app");
    expect(url).toBe("https://console.overblast.app/website-chat?app=iaa_abc123&return=https%3A%2F%2Fmini.example%2Fapp%3Fpane%3Dwebsite");
  });

  it("carries no key, no token and no signature — the id is on every snippet this agent has", () => {
    const url = offerPageUrl(APP, "https://mini.example/", null, "https://console.overblast.app") ?? "";
    expect(new URL(url).searchParams.get("app")).toBe(APP);
    expect([...new URL(url).searchParams.keys()].sort()).toEqual(["app", "return"]);
  });

  it("answers null rather than a half-built address", () => {
    expect(offerPageUrl("not-an-app", "https://mini.example/", null, "https://console.overblast.app")).toBeNull();
    expect(offerPageUrl(APP, "https://mini.example/", null, "")).toBeNull();
  });

  it("treats `off` and a placeholder host as no console, exactly as the relay's config does", () => {
    expect(consoleOrigin("https://console.overblast.app")).toBe("https://console.overblast.app");
    expect(consoleOrigin("off")).toBe("");
    expect(consoleOrigin("https://console.invalid")).toBe("");
    expect(consoleOrigin("not a url")).toBe("");
  });
});

/**
 * One builder, `consoleUrl`, and every page helper goes through it — so a helper that grew its own
 * `new URL` would be the one link in the product that lands on the wrong workspace, which is exactly
 * the bug being fixed. The console selects the workspace on load and strips the parameter; nothing
 * on this side depends on that, because an id is not a credential and an unknown one is ignored.
 */
describe("the workspace on a console link", () => {
  const CONSOLE = "https://console.overblast.app";
  const CID = "ws-a";

  it("is the page's own address when no workspace is given", () => {
    expect(consoleUrl("/features", null, CONSOLE)).toBe(`${CONSOLE}/features`);
    expect(consoleUrl("/features", undefined, CONSOLE)).toBe(`${CONSOLE}/features`);
    // An id of spaces is not an id: `?workspace=` with nothing after it is a parameter the console
    // would have to defend against, and this side has nothing to say about a workspace it has none of.
    expect(consoleUrl("/features", "   ", CONSOLE)).toBe(`${CONSOLE}/features`);
  });

  it("names the workspace when one is given, under the parameter the console reads", () => {
    expect(CONSOLE_WORKSPACE_PARAM).toBe("workspace");
    expect(consoleUrl("/features", CID, CONSOLE)).toBe(`${CONSOLE}/features?workspace=${CID}`);
    // Trimmed, and escaped, like every other value put into a query.
    expect(consoleUrl("/features", ` ${CID} `, CONSOLE)).toBe(`${CONSOLE}/features?workspace=${CID}`);
    expect(consoleUrl("/features", "a b", CONSOLE)).toBe(`${CONSOLE}/features?workspace=a+b`);
  });

  it("MERGES with a query the page already has rather than replacing it", () => {
    const url = new URL(consoleUrl("/login?redirect=/credits", CID, CONSOLE) ?? "");
    expect(url.pathname).toBe("/login");
    expect(url.searchParams.get("redirect")).toBe("/credits");
    expect(url.searchParams.get("workspace")).toBe(CID);
  });

  it("is null on a build with no console, and on an address that is not one", () => {
    expect(consoleUrl("/features", CID, "")).toBeNull();
    // A base that is not a URL at all. The PATH is resolved against the base, so there is no path
    // this can refuse: `::::` is a perfectly good relative one, and pretending otherwise would be a
    // test about `new URL` rather than about this file.
    expect(consoleUrl("/features", CID, "not a url")).toBeNull();
  });

  it("carries the id through every page helper, and nothing when there is none", () => {
    expect(plansPageUrl(CID, CONSOLE)).toBe(`${CONSOLE}${CONSOLE_PLANS_PATH}?workspace=${CID}`);
    expect(socialPageUrl(CID, CONSOLE)).toBe(`${CONSOLE}${CONSOLE_SOCIAL_PATH}?workspace=${CID}`);
    expect(creditsPageUrl(CID, CONSOLE)).toBe(`${CONSOLE}${CONSOLE_CREDITS_PATH}?workspace=${CID}`);

    // The two with a query of their own keep it, and gain the workspace beside it.
    const signIn = new URL(signInPageUrl(CID, CONSOLE) ?? "");
    expect(signIn.pathname).toBe(CONSOLE_SIGN_IN_PATH);
    expect(signIn.searchParams.get("redirect")).toBe(CONSOLE_CREDITS_PATH);
    expect(signIn.searchParams.get("workspace")).toBe(CID);
    const welcome = new URL(workspacePageUrl(CID, CONSOLE) ?? "");
    expect(welcome.pathname).toBe(CONSOLE_WORKSPACE_PATH);
    expect(welcome.searchParams.get("next")).toBe(CONSOLE_CREDITS_PATH);
    expect(welcome.searchParams.get("workspace")).toBe(CID);

    // And the offer page, which accepts one like every other helper — though the panel passes none,
    // because CHOOSING the workspace is the whole point of that page.
    const offer = new URL(offerPageUrl(APP, "https://mini.example/", CID, CONSOLE) ?? "");
    expect(offer.searchParams.get("app")).toBe(APP);
    expect(offer.searchParams.get("return")).toBe("https://mini.example/");
    expect(offer.searchParams.get("workspace")).toBe(CID);

    for (const url of [
      plansPageUrl(null, CONSOLE),
      socialPageUrl(null, CONSOLE),
      creditsPageUrl(null, CONSOLE),
      signInPageUrl(null, CONSOLE),
      workspacePageUrl(null, CONSOLE),
      offerPageUrl(APP, "https://mini.example/", null, CONSOLE),
    ]) {
      expect(url).not.toContain("workspace=");
    }
  });
});

// ── The store, against a fake client ────────────────────────────────────────────────────────────

interface Call {
  name: string;
  arg?: unknown;
}

const calls: Call[] = [];
let reads: RegistryResult<OverblastLinkAnswer>[] = [];
let accepts: RegistryResult<OverblastAccepted>[] = [];
let unlinks: RegistryResult<Record<string, never>>[] = [];
/** Null is "nothing claimed", which is what the store sees before an app exists. */
let claimed = true;

const refusal = (code: string, message: string, status: number) => ({ ok: false as const, code, message, status });

vi.mock("../src/state/registry.js", () => ({
  registryClient: () =>
    claimed
      ? {
          appId: APP,
          async getOverblast() {
            calls.push({ name: "getOverblast" });
            return reads.shift() ?? { ok: true, value: answer() };
          },
          async acceptOverblast(linkId: string) {
            calls.push({ name: "acceptOverblast", arg: linkId });
            return accepts.shift() ?? { ok: true, value: { status: "active", workspaceName: null, acceptedAt: null } };
          },
          async unlinkOverblast() {
            calls.push({ name: "unlinkOverblast" });
            return unlinks.shift() ?? { ok: true, value: {} };
          },
        }
      : null,
}));

const {
  acceptWorkspaceOffer,
  refreshWorkspaceLink,
  resetWorkspaceLinkState,
  withdrawWorkspaceLink,
  workspaceLink,
  workspaceLinkMinutes,
  workspaceOfferUrl,
} = await import("../src/state/workspace-link.js");

/** The pending offer the worker answers, as its GET spells it. */
const pending = (name: string | null = "Blue Bottle"): RegistryResult<OverblastLinkAnswer> => ({
  ok: true,
  value: answer({ status: "offered", workspaceName: name, linkId: OFFER, expiresAt: IN_30 }),
});

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(NOW);
  calls.length = 0;
  reads = [];
  accepts = [];
  unlinks = [];
  claimed = true;
});

afterEach(() => {
  resetWorkspaceLinkState();
  vi.useRealTimers();
});

describe("reading what a workspace has offered", () => {
  it("starts knowing nothing, and asks nothing while no app is claimed", async () => {
    claimed = false;
    expect(workspaceLink.value).toEqual({ state: "unknown" });
    await refreshWorkspaceLink();
    expect(workspaceLink.value).toEqual({ state: "unknown" });
    expect(calls).toEqual([]);
    expect(workspaceOfferUrl.value).toBeNull();
  });

  it("lists the pending offer with the workspace's name and the minutes it has left", async () => {
    reads = [pending()];
    await refreshWorkspaceLink();
    expect(calls).toEqual([{ name: "getOverblast" }]);
    expect(workspaceLink.value).toEqual({ state: "offered", linkId: OFFER, workspaceName: "Blue Bottle", expiresAt: IN_30 });
    // The number is read off the worker's timestamp, never counted down from a local start.
    expect(workspaceLinkMinutes.value).toBe(30);
  });

  it("counts the offer down on this browser's clock, without asking the worker again", async () => {
    reads = [pending()];
    await refreshWorkspaceLink();
    // Advancing the fake timers moves the clock the module reads, which is the whole mechanism.
    await vi.advanceTimersByTimeAsync(25 * 60_000);
    expect(workspaceLinkMinutes.value).toBe(5);
    expect(calls).toEqual([{ name: "getOverblast" }]);
  });

  it("lets an offer run out where it stands, keeping the name that was on it", async () => {
    reads = [pending()];
    await refreshWorkspaceLink();
    await vi.advanceTimersByTimeAsync(31 * 60_000);
    expect(workspaceLink.value).toEqual({ state: "expired", workspaceName: "Blue Bottle" });
    expect(workspaceLinkMinutes.value).toBeNull();
  });

  it("says a workspace is linked when the worker says active", async () => {
    reads = [{ ok: true, value: answer({ status: "active", workspaceName: "Blue Bottle" }) }];
    await refreshWorkspaceLink();
    expect(workspaceLink.value).toEqual({ state: "linked", workspaceName: "Blue Bottle", since: null });
  });

  it("turns a read that fails into a refusal with the worker's own code", async () => {
    // 404 is what a host older than §OB1 answers on this path, and it must read as "no workspace door
    // here", printed with its code, rather than as "no workspace linked".
    reads = [refusal("not_found", "Not found", 404)];
    await refreshWorkspaceLink();
    expect(workspaceLink.value).toEqual({ state: "refused", code: "not_found", message: "Not found" });
  });
});

describe("accepting an offer", () => {
  it("posts the id of the offer that was on screen, and nothing else", async () => {
    reads = [pending()];
    await refreshWorkspaceLink();
    accepts = [{ ok: true, value: { status: "active", workspaceName: "Blue Bottle", acceptedAt: "2026-09-17T12:01:00.000Z" } }];

    expect(await acceptWorkspaceOffer()).toBe(true);
    expect(calls).toEqual([{ name: "getOverblast" }, { name: "acceptOverblast", arg: OFFER }]);
    expect(workspaceLink.value).toEqual({
      state: "linked",
      workspaceName: "Blue Bottle",
      since: "2026-09-17T12:01:00.000Z",
    });
  });

  it("is made once: a second press has no offer left to accept", async () => {
    reads = [pending()];
    await refreshWorkspaceLink();
    await acceptWorkspaceOffer();
    expect(await acceptWorkspaceOffer()).toBe(false);
    expect(calls.filter((c) => c.name === "acceptOverblast")).toHaveLength(1);
  });

  it("sends one request when the button is pressed twice before the first answers", async () => {
    reads = [pending()];
    await refreshWorkspaceLink();
    const first = acceptWorkspaceOffer();
    const second = acceptWorkspaceOffer();
    expect(await second).toBe(false);
    expect(await first).toBe(true);
    expect(calls.filter((c) => c.name === "acceptOverblast")).toHaveLength(1);
  });

  it("accepts nothing while there is nothing offered", async () => {
    reads = [{ ok: true, value: answer() }];
    await refreshWorkspaceLink();
    expect(await acceptWorkspaceOffer()).toBe(false);
    expect(calls).toEqual([{ name: "getOverblast" }]);
  });

  it("turns the worker's 410 into the expired state, with the workspace still named", async () => {
    reads = [pending()];
    await refreshWorkspaceLink();
    accepts = [refusal("link_expired", "This offer has expired. Offers last 30 minutes; ask the workspace owner for a new one.", 410)];
    expect(await acceptWorkspaceOffer()).toBe(false);
    expect(workspaceLink.value).toEqual({ state: "expired", workspaceName: "Blue Bottle" });
  });

  it("prints the worker's 409s by name, because each one has a different next move", async () => {
    reads = [pending(), pending()];
    await refreshWorkspaceLink();
    accepts = [refusal("link_for_another_app", "That offer was made to a different agent.", 409)];
    expect(await acceptWorkspaceOffer()).toBe(false);
    expect(workspaceLink.value).toEqual({
      state: "refused",
      code: "link_for_another_app",
      message: "That offer was made to a different agent.",
    });

    await refreshWorkspaceLink();
    accepts = [refusal("link_revoked", "This offer was withdrawn.", 409)];
    expect(await acceptWorkspaceOffer()).toBe(false);
    expect(workspaceLink.value).toEqual({ state: "refused", code: "link_revoked", message: "This offer was withdrawn." });
  });
});

describe("declining and unlinking", () => {
  it("is one door: declining an offer and unlinking a workspace are the same call", async () => {
    reads = [pending()];
    await refreshWorkspaceLink();
    expect(await withdrawWorkspaceLink()).toBe(true);
    expect(workspaceLink.value).toEqual({ state: "none" });

    reads = [{ ok: true, value: answer({ status: "active", workspaceName: "Blue Bottle" }) }];
    await refreshWorkspaceLink();
    expect(await withdrawWorkspaceLink()).toBe(true);
    expect(workspaceLink.value).toEqual({ state: "none" });
    expect(calls.filter((c) => c.name === "unlinkOverblast")).toHaveLength(2);
  });

  it("says so when the worker had nothing of this agent's to withdraw", async () => {
    // The worker's 404 `no_link` is how a panel learns its state was stale, so it is shown, not hidden.
    reads = [{ ok: true, value: answer({ status: "active", workspaceName: "Blue Bottle" }) }];
    await refreshWorkspaceLink();
    unlinks = [refusal("no_link", "This agent has no workspace linked or offered.", 404)];
    expect(await withdrawWorkspaceLink()).toBe(false);
    expect(workspaceLink.value).toEqual({
      state: "refused",
      code: "no_link",
      message: "This agent has no workspace linked or offered.",
    });
  });
});
