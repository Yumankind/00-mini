/**
 * THE JOURNEY BUFFER, THE CONSOLE HOOK AND THE TWO RENDERERS.
 *
 * Everything under test here is pure or takes its browser as an argument, which is the whole reason the
 * feature was written in four files instead of one: the ring, the carry-over across a navigation, the
 * rules about what a click may say and the scrub on an error message are each a case rather than a
 * website somebody has to sit on.
 *
 * The three rules worth failing loudly are the three privacy ones — a query string never reaching the
 * buffer, a label never coming off something somebody typed into, and a login form's button never being
 * recorded at all.
 */

import { describe, expect, it } from "vitest";
import {
  CLICK_TEXT_MAX,
  cheapSelector,
  clickTarget,
  createJourney,
  isSessionId,
  newSessionId,
  strip,
  type JourneyStorage,
} from "../../embed/src/journey/journey.js";
import {
  argsToMessage,
  cleanSrc,
  errorEvent,
  errorHash,
  foldStack,
  installErrorHook,
  MSG_MAX,
  OWN_SRC,
  scrub,
} from "../../embed/src/journey/errors.js";
import {
  clock,
  describe as describeEvent,
  journeyContext,
  journeyTail,
  renderJourney,
} from "../../embed/src/journey/render.js";
import { footerNote, privacySignal, telemetryAllowed } from "../../embed/src/journey/consent.js";

/** A `Storage` that is a Map, so the carry-over across a navigation is two `createJourney` calls. */
function fakeStorage(): JourneyStorage & { map: Map<string, string> } {
  const map = new Map<string, string>();
  return {
    map,
    getItem: (k) => map.get(k) ?? null,
    setItem: (k, v) => void map.set(k, v),
    removeItem: (k) => void map.delete(k),
  };
}

/** An `ElementLike` a plain object can be — the same trick `feedback/element.ts` is tested with. */
interface FakeEl {
  tagName: string;
  attrs: Record<string, string>;
  text?: string;
  parent?: FakeEl | null;
  editable?: boolean;
  form?: FakeEl | null;
  hasPassword?: boolean;
}

function el(spec: FakeEl): never {
  const node = {
    tagName: spec.tagName,
    getAttribute: (name: string) => spec.attrs[name] ?? null,
    get parentElement() {
      return spec.parent ? el(spec.parent) : null;
    },
    children: [],
    textContent: spec.text ?? "",
    isContentEditable: spec.editable ?? false,
    closest: (selector: string) => (selector === "form" && spec.form ? el(spec.form) : null),
    querySelector: (selector: string) =>
      selector === 'input[type="password"]' && spec.hasPassword ? {} : null,
  };
  return node as never;
}

describe("the session and what never reaches the buffer", () => {
  it("mints a wire-shaped session id and keeps it for the tab", () => {
    const id = newSessionId((n) => new Uint8Array(n).fill(7));
    expect(isSessionId(id)).toBe(true);
    expect(id.length).toBeLessThanOrEqual(40);
    // The wire's own alphabet, and nothing that would need escaping in a path.
    expect(id).toMatch(/^[A-Za-z0-9_-]+$/);
    expect(isSessionId("has spaces")).toBe(false);
    expect(isSessionId("x".repeat(41))).toBe(false);
  });

  it("strips the query and the fragment AT CAPTURE, from a path or a whole URL", () => {
    // The single most important line in the feature: a search somebody typed, an unsubscribe token and
    // an OAuth code all live in a query string, and the only way none of them is ever recorded is to
    // take it off where the value is read.
    expect(strip("/search?q=my+email@example.com")).toBe("/search");
    expect(strip("https://shop.example/account/reset#code=abc123")).toBe("/account/reset");
    expect(strip("https://shop.example")).toBe("/");
    expect(strip("pricing")).toBe("/pricing");
  });

  it("records a page with its query already gone", () => {
    const journey = createJourney({ ref: "ia_x", session: null, local: null, now: () => 1000 });
    journey.record({ k: "page", path: strip("/checkout?cart=9911223344") });
    expect(journey.events()[0]!.path).toBe("/checkout");
  });
});

describe("the ring, and what crosses a navigation", () => {
  it("keeps only the last N and drops the oldest", () => {
    let t = 0;
    const journey = createJourney({ ref: "ia_x", session: null, local: null, max: 3, now: () => (t += 10) });
    for (const n of [1, 2, 3, 4, 5]) journey.record({ k: "chat", who: "visitor", text: `m${n}` });
    expect(journey.events().map((e) => e.text)).toEqual(["m3", "m4", "m5"]);
  });

  it("carries the last page entries into the next load of the same tab, and nothing else", () => {
    const session = fakeStorage();
    const first = createJourney({ ref: "ia_x", session, local: null, carry: 2, now: () => 5_000 });
    first.record({ k: "page", path: "/" });
    first.record({ k: "click", role: "link", text: "Pricing" });
    first.record({ k: "page", path: "/pricing" });
    first.record({ k: "page", path: "/pricing/teams" });

    const second = createJourney({ ref: "ia_x", session, local: null, carry: 2, now: () => 9_000 });
    // The SAME session: a navigation is not a new visit, so the id and the clock survive it.
    expect(second.sessionId()).toBe(first.sessionId());
    expect(second.startedAt()).toBe(first.startedAt());
    // Pages only, and only the last two. A click is this page load's business.
    expect(second.events().map((e) => `${e.k}:${e.path ?? ""}`)).toEqual(["page:/pricing", "page:/pricing/teams"]);
  });

  it("is namespaced by the app ref, so two widgets on one origin are two sessions", () => {
    const session = fakeStorage();
    const a = createJourney({ ref: "ia_a", session, local: null });
    const b = createJourney({ ref: "ia_b", session, local: null });
    expect(a.sessionId()).not.toBe(b.sessionId());
  });

  it("answers `returning` from one opaque id in localStorage, written once", () => {
    const local = fakeStorage();
    const first = createJourney({ ref: "ia_x", session: null, local });
    expect(first.returning()).toBe(false);
    expect([...local.map.values()]).toEqual([first.sessionId()]);

    // A second TAB is a second session id, and that is what "has been here before" means.
    const second = createJourney({ ref: "ia_x", session: null, local });
    expect(second.returning()).toBe(true);
    // Still one key, still one value: no counts, no timestamps, no pages.
    expect(local.map.size).toBe(1);
  });

  it("forgets everything, in memory and in both storages", () => {
    const session = fakeStorage();
    const local = fakeStorage();
    const journey = createJourney({ ref: "ia_x", session, local });
    journey.record({ k: "page", path: "/" });
    journey.forget();
    expect(journey.events()).toEqual([]);
    expect(session.map.size).toBe(0);
    expect(local.map.size).toBe(0);
  });

  it("folds a repeated error onto the first one and counts it, rather than filling the ring", () => {
    const journey = createJourney({ ref: "ia_x", session: null, local: null, now: () => 1 });
    const first = journey.record({ k: "error", msg: "boom", hash: "abcd1234" });
    expect(journey.record({ k: "error", msg: "boom", hash: "abcd1234" })).toBeNull();
    expect(journey.record({ k: "error", msg: "boom", hash: "abcd1234" })).toBeNull();
    expect(first!.count).toBe(3);
    expect(journey.events()).toHaveLength(1);
    expect(journey.seenError("abcd1234")).toBe(first);
  });

  it("hands every record to whoever is listening — the batcher's only door in", () => {
    const seen: string[] = [];
    const journey = createJourney({ ref: "ia_x", session: null, local: null, onEvent: (e) => seen.push(e.k) });
    journey.record({ k: "page", path: "/" });
    journey.record({ k: "scroll", depth: 50 });
    expect(seen).toEqual(["page", "scroll"]);
  });
});

describe("what counts as a click, and what must never be one", () => {
  it("reads a button, a link, a summary and an ARIA role", () => {
    expect(clickTarget(el({ tagName: "BUTTON", attrs: {}, text: "Buy now" }))).toMatchObject({
      role: "button",
      text: "Buy now",
    });
    expect(clickTarget(el({ tagName: "A", attrs: { href: "/pricing" }, text: "Pricing" }))).toMatchObject({
      role: "link",
    });
    expect(clickTarget(el({ tagName: "SUMMARY", attrs: {}, text: "More" }))).toMatchObject({ role: "button" });
    expect(clickTarget(el({ tagName: "DIV", attrs: { role: "menuitem" }, text: "Account" }))).toMatchObject({
      role: "button",
    });
  });

  it("refuses a paragraph, a bare div and an anchor with no href", () => {
    expect(clickTarget(el({ tagName: "P", attrs: {}, text: "Loose-leaf tea" }))).toBeNull();
    expect(clickTarget(el({ tagName: "DIV", attrs: {}, text: "wrapper" }))).toBeNull();
    expect(clickTarget(el({ tagName: "A", attrs: {}, text: "anchor" }))).toBeNull();
  });

  it("NEVER takes words from something a person typed into", () => {
    expect(clickTarget(el({ tagName: "INPUT", attrs: { type: "text", value: "ada@lovelace.org" } }))).toBeNull();
    expect(clickTarget(el({ tagName: "TEXTAREA", attrs: {}, text: "my whole message" }))).toBeNull();
    expect(clickTarget(el({ tagName: "SELECT", attrs: {}, text: "Portugal" }))).toBeNull();
    expect(clickTarget(el({ tagName: "DIV", attrs: {}, text: "a draft", editable: true }))).toBeNull();
  });

  it("refuses ANY control inside a form that has a password field in it", () => {
    // "Sign in" is a button, and a record of pressing it, at a time, on a path, is a record of somebody
    // signing in. The rule is about what the form MEANS, not about what the element is.
    const login = { tagName: "FORM", attrs: {}, hasPassword: true } satisfies FakeEl;
    expect(
      clickTarget(el({ tagName: "BUTTON", attrs: { type: "submit" }, text: "Sign in", form: login })),
    ).toBeNull();
    // The same button in an ordinary form is fine.
    expect(
      clickTarget(el({ tagName: "BUTTON", attrs: {}, text: "Search", form: { tagName: "FORM", attrs: {} } })),
    ).toMatchObject({ role: "button" });
  });

  it("clips a long label to the wire's own length", () => {
    const long = "Add the whole loose-leaf sampler to your basket right now and save".repeat(3);
    expect(clickTarget(el({ tagName: "BUTTON", attrs: {}, text: long }))!.text.length).toBe(CLICK_TEXT_MAX);
  });

  it("gives a cheap handle: the id where there is one, the tag where there is not", () => {
    expect(cheapSelector(el({ tagName: "BUTTON", attrs: { id: "buy-now" } }))).toBe("#buy-now");
    expect(cheapSelector(el({ tagName: "BUTTON", attrs: {} }))).toBe("button");
    // An id that is not a bare CSS name would need escaping, and a selector nobody can paste is worse
    // than the tag. The full unique path is the POINTER's job (`feedback/element.ts`).
    expect(cheapSelector(el({ tagName: "DIV", attrs: { id: "3 items" } }))).toBe("div");
  });
});

describe("the scrubber, the hash and the console hook", () => {
  it("takes out an address and a run of digits, and says what it took", () => {
    expect(scrub("failed for ada@lovelace.org")).toBe("failed for [email]");
    expect(scrub("order 99112233 not found")).toBe("order [number] not found");
    // The address goes first, or the digits inside one would leave `[number]@example.com`.
    expect(scrub("mail to a1234567@example.com bounced")).toBe("mail to [email] bounced");
    // Five digits is a year, a price or a line number, and taking it out would cost more than it saves.
    expect(scrub("failed at 12345")).toBe("failed at 12345");
  });

  it("hashes the same bug at two line numbers to one bucket", () => {
    const a = errorHash("Cannot read x of undefined at line 42", "/app.js");
    const b = errorHash("Cannot read x of undefined at line 88", "/app.js");
    expect(a).toBe(b);
    expect(a).toMatch(/^[0-9a-f]{8}$/);
    // A different FILE is a different bug, whatever the message says.
    expect(errorHash("Cannot read x of undefined", "/other.js")).not.toBe(a);
  });

  it("folds three stack frames into the message tail without repeating the message", () => {
    const stack = "TypeError: nope\n  at a (/1.js:1:1)\n  at b (/2.js:2:2)\n  at c (/3.js:3:3)\n  at d (/4.js:4:4)";
    const folded = foldStack("TypeError: nope", stack);
    expect(folded).toContain("at a (/1.js:1:1)");
    expect(folded).toContain("at c (/3.js:3:3)");
    expect(folded).not.toContain("at d (/4.js:4:4)");
    expect(folded.split("TypeError: nope")).toHaveLength(2);
    expect(folded.length).toBeLessThanOrEqual(MSG_MAX);
  });

  it("never stringifies an object a page handed to console.error", () => {
    class Basket {}
    const line = argsToMessage(["checkout failed", new Basket(), 5]);
    expect(line).toBe("checkout failed [Basket] 5");
    expect(argsToMessage([{ token: "secret" }])).toBe("[object]");
  });

  it("cleans a source URL of its query and fragment", () => {
    expect(cleanSrc("https://shop.example/app.js?v=2#x")).toBe("https://shop.example/app.js");
    expect(cleanSrc(undefined)).toBe("");
  });

  it("tags the embed's own errors so an owner can tell ours from theirs", () => {
    expect(errorEvent("error", "boom", { src: "https://mini.example/e/ia_x.js", own: true }).src).toBe(OWN_SRC);
    expect(errorEvent("error", "boom", { src: "https://shop.example/app.js" }).src).toBe("https://shop.example/app.js");
  });

  it("calls the page's own console through, and puts the original back", () => {
    const records: string[] = [];
    const calls: unknown[][] = [];
    const console = { error: (...args: unknown[]) => void calls.push(args), warn: () => {} };
    const original = console.error;
    const target = { addEventListener: () => {}, removeEventListener: () => {} };

    const undo = installErrorHook({ target, console, record: (e) => records.push(`${e.k} ${e.msg}`) });
    console.error("checkout broke for ada@lovelace.org");
    // The page's own call happened, with the page's own arguments.
    expect(calls).toEqual([["checkout broke for ada@lovelace.org"]]);
    expect(records).toEqual(["error checkout broke for [email]"]);
    undo();
    expect(console.error).toBe(original);
  });

  it("does not put the original back over somebody else's later wrapper", () => {
    const console = { error: () => {}, warn: () => {} };
    const undo = installErrorHook({
      target: { addEventListener: () => {}, removeEventListener: () => {} },
      console,
      record: () => {},
    });
    const theirs = (): void => {};
    console.error = theirs;
    undo();
    expect(console.error).toBe(theirs);
  });

  it("reads window.onerror and unhandledrejection through the listeners it added", () => {
    const listeners = new Map<string, (event: unknown) => void>();
    const target = {
      addEventListener: (type: string, fn: (event: unknown) => void) => void listeners.set(type, fn),
      removeEventListener: (type: string) => void listeners.delete(type),
    };
    const records: { k: string; msg?: string; line?: number }[] = [];
    installErrorHook({ target, console: {}, record: (e) => void records.push(e as never) });

    listeners.get("error")!({ message: "x is not a function", filename: "/app.js?v=1", lineno: 42 });
    listeners.get("unhandledrejection")!({ reason: new TypeError("nope") });
    expect(records.map((r) => r.k)).toEqual(["error", "error"]);
    expect(records[0]!.msg).toContain("x is not a function");
    expect(records[0]!.line).toBe(42);
    expect(records[1]!.msg).toContain("TypeError: nope");
  });

  it("never throws out of a listener, whatever the event is", () => {
    const listeners = new Map<string, (event: unknown) => void>();
    installErrorHook({
      target: { addEventListener: (t, f) => void listeners.set(t, f), removeEventListener: () => {} },
      console: {},
      record: () => {
        throw new Error("the recorder itself is broken");
      },
    });
    expect(() => listeners.get("error")!({ message: "boom" })).not.toThrow();
  });
});

describe("the two renderers", () => {
  const events = [
    { t: 0, k: "page" as const, path: "/" },
    { t: 43_000, k: "click" as const, role: "link", text: "Pricing", sel: "#nav-pricing" },
    { t: 61_000, k: "page" as const, path: "/pricing" },
    { t: 75_000, k: "scroll" as const, depth: 75 as const },
    { t: 88_000, k: "chat" as const, who: "visitor" as const, text: "is the team plan monthly?" },
    { t: 92_000, k: "error" as const, msg: "TypeError: cart.total is not a function", src: "/app.js", line: 12, count: 4 },
  ];

  it("counts the clock from the session's start, in mm:ss", () => {
    expect(clock(0)).toBe("0:00");
    expect(clock(75_000)).toBe("1:15");
    expect(clock(3_723_000)).toBe("1:02:03");
  });

  it("says each kind in one machine-readable line", () => {
    expect(describeEvent(events[1]!)).toBe('clicked link "Pricing" (#nav-pricing)');
    expect(describeEvent(events[3]!)).toBe("scrolled 75%");
    expect(describeEvent(events[4]!)).toBe("visitor: is the team plan monthly?");
    expect(describeEvent(events[5]!)).toBe("error TypeError: cart.total is not a function at /app.js:12 (×4)");
    expect(describeEvent({ t: 0, k: "resize", w: 375, h: 812 })).toBe("resized to 375×812");
    expect(describeEvent({ t: 0, k: "hidden" })).toBe("left the tab");
  });

  it("renders the last N as one line each", () => {
    expect(renderJourney(events, 2).split("\n")).toEqual([
      "1:28 visitor: is the team plan monthly?",
      "1:32 error TypeError: cart.total is not a function at /app.js:12 (×4)",
    ]);
    expect(renderJourney([], 10)).toBe("");
  });

  it("bounds the tail and drops WHOLE lines from the top", () => {
    const tail = journeyTail(events, "What they did before", 120);
    expect(tail.startsWith("\n\nWhat they did before\n")).toBe(true);
    expect(tail.length).toBeLessThanOrEqual(120);
    // The END is what survives — where the visitor is now.
    expect(tail).toContain("error TypeError");
    expect(tail).not.toContain("0:00 /");
    // No half-lines: everything after the heading is a whole rendered event.
    for (const line of tail.split("\n").slice(3)) expect(line).toMatch(/^\d+:\d\d /);
  });

  it("gives up entirely rather than emit a heading with nothing under it", () => {
    expect(journeyTail(events, "What they did before", 24)).toBe("");
    expect(journeyTail(events, "What they did before", 0)).toBe("");
    expect(journeyTail([], "What they did before", 1000)).toBe("");
  });

  it("tells the model where they have been and what the page is complaining about", () => {
    const context = journeyContext(events);
    expect(context).toContain("The visitor's recent path on this site:");
    expect(context).toContain("1:01 /pricing");
    expect(context).toContain("Recent errors and failures on this page");
    expect(context).toContain("cart.total is not a function");
    // The errors are their own block, not mixed into the path — two questions, two answers.
    expect(context.indexOf("recent path")).toBeLessThan(context.indexOf("Recent errors and failures"));
    expect(journeyContext([])).toBe("");
  });
});

describe("consent, and the sentence in the footer", () => {
  it("obeys Do Not Track and Global Privacy Control, whatever else says yes", () => {
    expect(privacySignal({ doNotTrack: "1" })).toBe(true);
    expect(privacySignal({ globalPrivacyControl: true })).toBe(true);
    expect(privacySignal({ msDoNotTrack: "1" })).toBe(true);
    expect(privacySignal({ doNotTrack: "0" })).toBe(false);
    expect(privacySignal(null)).toBe(false);
    // THE STRICT READING, recorded here because the other one is arguable: a browser-wide instruction
    // the person set themselves outranks a banner they clicked to make a box go away.
    expect(telemetryAllowed({ capability: true, wired: true, signal: true, consent: true })).toBe(false);
  });

  it("needs the owner, a registry, no signal, and no explicit no", () => {
    const base = { capability: true, wired: true, signal: false, consent: null } as const;
    expect(telemetryAllowed(base)).toBe(true);
    expect(telemetryAllowed({ ...base, capability: false })).toBe(false);
    expect(telemetryAllowed({ ...base, wired: false })).toBe(false);
    expect(telemetryAllowed({ ...base, consent: false })).toBe(false);
    expect(telemetryAllowed({ ...base, consent: true })).toBe(true);
  });

  it("says the true thing in the footer, not the reassuring one", () => {
    expect(footerNote(false)).toBe("on your device only");
    expect(footerNote(true)).toBe("shared with the site owner");
    // A site with telemetry on whose visitor has DNT set is sending nothing, so it says the old line.
    expect(footerNote(telemetryAllowed({ capability: true, wired: true, signal: true, consent: null }))).toBe(
      "on your device only",
    );
  });
});
