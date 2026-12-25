/**
 * WEBSITE FEEDBACK — the five rules, each where it actually lives.
 *
 *   · WHAT was pointed at: the selector chain, the six roles, the words. Pure, against a fake DOM of
 *     plain objects, because `vitest.config.ts` runs this suite in node and a selector builder that
 *     needed a browser would be a selector builder nobody could test.
 *   · HOW BIG it may be on the wire: the 1024-character guarantee, and which field gives way first.
 *   · WHEN the screens are up: `pickNext`, a state machine, so "Escape during the bubble cancels but
 *     Escape after Send re-opens nothing" is a line of test rather than a browser somebody drives.
 *   · WHAT MAY LEAVE THE DEVICE: a post only after the bubble's Send, through the one door, carrying
 *     `element` — and `registry/client.ts` clipping it there and not before.
 *   · WHAT THE OWNER IS TOLD: the capability's round trip, and the prompt line the model reads.
 *
 */

import { describe, expect, it } from "vitest";
import {
  ELEMENT_JSON_MAX,
  SELECTOR_LEVELS,
  TEXT_MAX,
  clipDescriptor,
  cssPathFor,
  describeElement,
  elementLabel,
  labelOf,
  pageLabel,
  roleOf,
  roleWord,
  type ElementDescriptor,
  type ElementLike,
} from "../../embed/src/feedback/element.js";
import { pointedAtLine } from "../../embed/src/feedback/prompt.js";
import { IDLE, isAsking, isDone, isPicking, pickNext, type PickState } from "../../embed/src/feedback/pick-state.js";
import { createOwnerOutbox } from "../../embed/src/registry/send.js";
import type { InboxInput, InboxResult } from "../../embed/src/registry/client.js";
import { CAPABILITY_KEYS, DEFAULT_CAPABILITIES, validateSiteConfig } from "../../embed/src/site-config.js";
import { answersFromConfig, capabilityRows, wizardSiteConfig } from "../../embed/src/panel/wizard-model.js";
import { defaultAnswers } from "../../embed/src/panel/setup-model.js";

// ── a DOM of plain objects ──────────────────────────────────────────────────────────────────────

interface FakeEl extends ElementLike {
  parentElement: FakeEl | null;
  children: FakeEl[];
}

/**
 * One element. `kids` are attached both ways, so `parentElement` and `children` agree — which is what
 * the nth-of-type chain counts off, and the one thing a hand-built tree gets wrong.
 */
function node(tag: string, attrs: Record<string, string> = {}, kids: FakeEl[] = [], text = ""): FakeEl {
  const el: FakeEl = {
    tagName: tag.toUpperCase(),
    getAttribute: (name) => attrs[name] ?? null,
    parentElement: null,
    children: kids,
    textContent: text || kids.map((k) => k.textContent ?? "").join(""),
  };
  for (const kid of kids) kid.parentElement = el;
  return el;
}

/** Every element of a tree, so a test can answer "is this selector unique" by counting matches. */
function flatten(root: FakeEl): FakeEl[] {
  return [root, ...root.children.flatMap(flatten)];
}

/**
 * `isUnique`, for a fake tree: a selector is unique when exactly one node answers it.
 *
 * It understands the three shapes `cssPathFor` builds and nothing else, which is the point — a matcher
 * that could parse arbitrary CSS would be a second CSS engine in a test file. An `#id`, an
 * `tag[attr="value"]`, and a `>` chain of `tag:nth-of-type(n)` segments are the whole vocabulary.
 */
function matcher(root: FakeEl): (selector: string) => boolean {
  const all = flatten(root);
  const tagOf = (el: FakeEl): string => el.tagName.toLowerCase();
  const indexOf = (el: FakeEl): number => {
    const parent = el.parentElement;
    if (!parent) return 1;
    return parent.children.filter((k) => tagOf(k) === tagOf(el)).indexOf(el) + 1;
  };
  const matchesSegment = (el: FakeEl, segment: string): boolean => {
    const nth = /^([a-z0-9-]+):nth-of-type\((\d+)\)$/.exec(segment);
    if (nth) return tagOf(el) === nth[1] && indexOf(el) === Number(nth[2]);
    const attr = /^([a-z0-9-]+)\[([\w-]+)="(.*)"\]$/.exec(segment);
    // UNESCAPED, because the builder escapes: a matcher that compared the quoted form would call
    // every value containing a quote "not unique" and hide the very bug this file tests for.
    if (attr) {
      const value = attr[3]!.replace(/\\"/g, '"').replace(/\\\\/g, "\\");
      return tagOf(el) === attr[1] && el.getAttribute(attr[2]!) === value;
    }
    if (segment.startsWith("#")) return el.getAttribute("id") === segment.slice(1);
    return tagOf(el) === segment;
  };
  const matches = (el: FakeEl, selector: string): boolean => {
    const segments = selector.split(" > ");
    let cursor: FakeEl | null = el;
    for (let i = segments.length - 1; i >= 0; i--) {
      if (!cursor || !matchesSegment(cursor, segments[i]!)) return false;
      cursor = cursor.parentElement;
    }
    return true;
  };
  return (selector) => all.filter((el) => matches(el, selector)).length === 1;
}

// ── the selector ────────────────────────────────────────────────────────────────────────────────

describe("the selector a visitor's click produces", () => {
  it("is the id when the id is unique, because that is what an owner wants to paste", () => {
    const button = node("button", { id: "buy-now" });
    const root = node("main", {}, [node("div", {}, [button])]);
    expect(cssPathFor(button, matcher(root))).toBe("#buy-now");
  });

  it("refuses an id that is not a bare CSS name rather than emitting one that will not parse", () => {
    // `#2-for-1` is not a valid identifier, and `document.querySelector` throws on it. The chain is the
    // honest answer; a selector the owner's console refuses is worse than a longer one it accepts.
    const button = node("button", { id: "2-for-1" });
    const root = node("main", {}, [button]);
    expect(cssPathFor(button, matcher(root))).not.toContain("#2-for-1");
  });

  it("prefers a deliberate handle — data-testid, then name, then aria-label", () => {
    const one = node("button", { "data-testid": "checkout" });
    const two = node("input", { name: "email" });
    const three = node("a", { "aria-label": "Close", href: "/x" });
    const root = node("form", {}, [one, two, three]);
    const isUnique = matcher(root);
    expect(cssPathFor(one, isUnique)).toBe('button[data-testid="checkout"]');
    expect(cssPathFor(two, isUnique)).toBe('input[name="email"]');
    expect(cssPathFor(three, isUnique)).toBe('a[aria-label="Close"]');
  });

  it("counts siblings of the SAME TAG, and leaves the index out where there is only one", () => {
    const first = node("li", {}, [], "one");
    const second = node("li", {}, [], "two");
    const third = node("li", {}, [], "three");
    const list = node("ul", { id: "menu" }, [first, second, third]);
    // A SECOND list, because with only one the bare `li:nth-of-type(2)` is already unique and the
    // shortest unique path is what the builder is supposed to answer with.
    const other = node("ul", {}, [node("li", {}, [], "a"), node("li", {}, [], "b")]);
    const root = node("nav", {}, [list, other]);
    const isUnique = matcher(root);
    expect(cssPathFor(second, isUnique)).toBe("#menu > li:nth-of-type(2)");
    // A tag with one instance among its siblings needs NO index — the id above it is what makes it
    // unique, and `h1:nth-of-type(1)` would be two words saying one thing.
    const only = node("h1", {}, [], "Title");
    const hero = node("section", { id: "hero" }, [only]);
    const elsewhere = node("section", {}, [node("h1", {}, [], "Other")]);
    expect(cssPathFor(only, matcher(node("main", {}, [hero, elsewhere])))).toBe("#hero > h1");
  });

  it("lengthens the chain only until it is unique, and roots it on an ancestor's id in one hop", () => {
    const target = node("span", {}, [], "Price");
    const inner = node("div", {}, [target]);
    const outer = node("div", { id: "cart" }, [inner]);
    const twin = node("div", {}, [node("div", {}, [node("span", {}, [], "Price")])]);
    const root = node("main", {}, [outer, twin]);
    const selector = cssPathFor(target, matcher(root));
    expect(selector).toBe("#cart > div > span");
    // Shorter than the full path to the document root, which is the whole point of testing at every
    // length rather than emitting six levels and hoping.
    expect(selector.split(" > ")).toHaveLength(3);
  });

  it("stops at six levels, and answers with what it got rather than with nothing", () => {
    // A deliberately ambiguous tower: every level is a `div` with a twin, so no prefix is ever unique.
    const deepest = node("span", {}, [], "x");
    let cursor: FakeEl = deepest;
    for (let i = 0; i < 10; i++) cursor = node("div", {}, [cursor]);
    expect(cursor.tagName).toBe("DIV");
    // `() => false` is a page on which NOTHING is ever unique — the worst case, and the one where the
    // cap has to decide. The answer is the six deepest levels, ending on the element itself.
    const selector = cssPathFor(deepest, () => false);
    expect(selector.split(" > ")).toHaveLength(SELECTOR_LEVELS);
    expect(selector.endsWith("span")).toBe(true);
  });

  it("NEVER carries the words a person reads", () => {
    // A selector built out of visible text breaks the day the site is translated, and `:contains()` is
    // not CSS at all. The words go in `text`, where they belong.
    const button = node("button", {}, [], "Ajouter au panier");
    const root = node("main", {}, [button]);
    const selector = cssPathFor(button, matcher(root));
    expect(selector).not.toContain("Ajouter");
    expect(selector).not.toContain("contains");
  });

  it("escapes a quote in an attribute value rather than ending the selector early", () => {
    const button = node("button", { "data-testid": 'say "hi"' });
    const root = node("main", {}, [button]);
    expect(cssPathFor(button, matcher(root))).toBe('button[data-testid="say \\"hi\\""]');
  });
});

// ── the role and the words ──────────────────────────────────────────────────────────────────────

describe("what the element IS, as a visitor would name it", () => {
  it("reads the six roles off the tag", () => {
    expect(roleOf(node("button"))).toBe("button");
    expect(roleOf(node("a", { href: "/x" }))).toBe("link");
    expect(roleOf(node("h3"))).toBe("heading");
    expect(roleOf(node("img", { alt: "A shoe" }))).toBe("image");
    expect(roleOf(node("input", { type: "email" }))).toBe("input");
    expect(roleOf(node("p"))).toBe("text");
    // A `<div>` is text, and so is an anchor with nowhere to go — a link that links nowhere is words.
    expect(roleOf(node("div"))).toBe("text");
    expect(roleOf(node("a"))).toBe("text");
    // A submit input is a button, whatever its tag says.
    expect(roleOf(node("input", { type: "submit", value: "Pay" }))).toBe("button");
  });

  it("believes an explicit role over the tag, because a page that wrote one meant it", () => {
    expect(roleOf(node("div", { role: "button" }))).toBe("button");
    expect(roleOf(node("span", { role: "heading" }))).toBe("heading");
    expect(roleOf(node("div", { role: "searchbox" }))).toBe("input");
    // A role this build has no word for falls through to the tag rather than reaching the screen raw.
    expect(roleOf(node("p", { role: "presentation" }))).toBe("text");
  });

  it("names it by aria-label, then its words, then alt, placeholder, title and value", () => {
    expect(labelOf(node("button", { "aria-label": "Close the dialog" }, [], "✕"))).toBe("Close the dialog");
    expect(labelOf(node("button", {}, [], "  Buy   now \n"))).toBe("Buy now");
    expect(labelOf(node("img", { alt: "A red shoe" }))).toBe("A red shoe");
    expect(labelOf(node("input", { placeholder: "Your email" }))).toBe("Your email");
    expect(labelOf(node("button", { title: "Menu" }))).toBe("Menu");
    expect(labelOf(node("input", { type: "submit", value: "Pay" }))).toBe("Pay");
    expect(labelOf(node("div"))).toBe("");
  });

  it("cuts the words at 120 characters, because a section holds a whole page of them", () => {
    const long = node("section", {}, [], "x".repeat(400));
    expect(labelOf(long)).toHaveLength(TEXT_MAX);
  });

  it("labels the bubble with the role and the words, and with the role alone when there are none", () => {
    const descriptor = (over: Partial<ElementDescriptor> = {}): ElementDescriptor => ({
      selector: "#x", tag: "button", role: "button", text: "Buy now",
      rect: { x: 0, y: 0, w: 10, h: 10 }, viewport: { w: 800, h: 600 }, scrollY: 0, ...over,
    });
    expect(elementLabel(descriptor())).toBe("Button · Buy now");
    // "Image · " with nothing after it reads as a label that failed to load.
    expect(elementLabel(descriptor({ role: "image", text: "" }))).toBe("Image");
    expect(pageLabel()).toBe("This page");
    expect(roleWord("input")).toBe("Field");
  });
});

// ── the record, and the wire's 1024 characters ──────────────────────────────────────────────────

describe("the record that travels", () => {
  const context = {
    isUnique: () => true,
    rect: { left: 12.4, top: 220.6, width: 96.2, height: 40.1 },
    viewport: { w: 1280, h: 800 },
    scrollY: 240.9,
  };

  it("rounds every number, because a record is not a measurement", () => {
    const d = describeElement(node("button", { id: "buy" }, [], "Buy now"), context);
    expect(d).toEqual({
      selector: "#buy",
      tag: "button",
      role: "button",
      text: "Buy now",
      rect: { x: 12, y: 221, w: 96, h: 40 },
      viewport: { w: 1280, h: 800 },
      scrollY: 241,
    });
  });

  it("fits inside 1024 characters of JSON, giving up the WORDS before the selector", () => {
    const huge: ElementDescriptor = {
      selector: "div > ".repeat(220) + "span",
      tag: "span",
      role: "text",
      text: "y".repeat(TEXT_MAX),
      rect: { x: 1, y: 2, w: 3, h: 4 },
      viewport: { w: 1280, h: 800 },
      scrollY: 5,
    };
    expect(JSON.stringify(huge).length).toBeGreaterThan(ELEMENT_JSON_MAX);
    const clipped = clipDescriptor(huge);
    expect(JSON.stringify(clipped).length).toBeLessThanOrEqual(ELEMENT_JSON_MAX);
    // The selector is the field with a job to do, so it keeps two thirds of what is left.
    expect(clipped.selector.length).toBeGreaterThan(clipped.text.length);
    // No field is DROPPED: a record with `text` missing reads as an element with no words, which is a
    // different fact about the page.
    expect(Object.keys(clipped).sort()).toEqual(Object.keys(huge).sort());
    expect(clipped.rect).toEqual(huge.rect);
  });

  it("leaves a record that already fits exactly as it is", () => {
    const small: ElementDescriptor = {
      selector: "#buy", tag: "button", role: "button", text: "Buy now",
      rect: { x: 1, y: 2, w: 3, h: 4 }, viewport: { w: 800, h: 600 }, scrollY: 0,
    };
    expect(clipDescriptor(small)).toBe(small);
  });

  it("counts the JSON ESCAPES too, not the characters it can see", () => {
    // A selector full of quotes doubles in length once serialised; a clip that measured the raw string
    // would ship 1024 characters of source as 1300 characters of body.
    const quoted: ElementDescriptor = {
      selector: 'a[aria-label="' + '"'.repeat(600) + '"]',
      tag: "a", role: "link", text: '"'.repeat(TEXT_MAX),
      rect: { x: 0, y: 0, w: 0, h: 0 }, viewport: { w: 0, h: 0 }, scrollY: 0,
    };
    expect(JSON.stringify(clipDescriptor(quoted)).length).toBeLessThanOrEqual(ELEMENT_JSON_MAX);
  });
});

// ── what the model is told ──────────────────────────────────────────────────────────────────────

describe("the run context a pointed element produces", () => {
  const d: ElementDescriptor = {
    selector: "#buy", tag: "button", role: "button", text: "Buy now",
    rect: { x: 12, y: 221, w: 96, h: 40 }, viewport: { w: 1280, h: 800 }, scrollY: 240,
  };

  it("names the selector, so the agent can point at the same thing again", () => {
    const line = pointedAtLine(d);
    expect(line).toContain("#buy");
    expect(line).toContain("page_highlight");
    expect(line).toContain('"Buy now"');
    expect(line).toContain("1280×800");
    expect(line).toContain("240px");
  });

  it("is the empty string when nothing was pointed at, which systemContext's filter drops", () => {
    expect(pointedAtLine(null)).toBe("");
  });

  it("says nothing about words an element does not have", () => {
    expect(pointedAtLine({ ...d, text: "" })).not.toContain('""');
  });
});

// ── the state machine ───────────────────────────────────────────────────────────────────────────

describe("idle → picking → bubble → sent or cancelled", () => {
  const element: ElementDescriptor = {
    selector: "#buy", tag: "button", role: "button", text: "Buy now",
    rect: { x: 0, y: 0, w: 1, h: 1 }, viewport: { w: 1, h: 1 }, scrollY: 0,
  };

  it("walks the whole round on a press, a click and a Send", () => {
    let state: PickState = IDLE;
    expect(isPicking(state)).toBe(false);
    state = pickNext(state, { type: "point" });
    expect(state.phase).toBe("picking");
    expect(isPicking(state)).toBe(true);
    state = pickNext(state, { type: "pick", element });
    expect(state).toEqual({ phase: "bubble", target: element });
    expect(isAsking(state)).toBe(true);
    state = pickNext(state, { type: "send" });
    expect(state.phase).toBe("sent");
    expect(isDone(state)).toBe(true);
    // ONE ELEMENT PER PRESS: sending does not resume picking.
    expect(pickNext(state, { type: "pick", element }).phase).toBe("sent");
  });

  it("cancels from either half of a round, and cancelling forgets the target", () => {
    const picking = pickNext(IDLE, { type: "point" });
    expect(pickNext(picking, { type: "cancel" })).toEqual({ phase: "cancelled", target: null });
    const bubble = pickNext(picking, { type: "pick", element });
    expect(pickNext(bubble, { type: "cancel" })).toEqual({ phase: "cancelled", target: null });
  });

  it("does NOT eat an Escape that no round is waiting for — that one belongs to the panel", () => {
    expect(pickNext(IDLE, { type: "cancel" })).toBe(IDLE);
    const sent = pickNext(pickNext(pickNext(IDLE, { type: "point" }), { type: "pick", element }), { type: "send" });
    expect(pickNext(sent, { type: "cancel" })).toBe(sent);
  });

  it("lets the pointer be pressed again from either end state, and never from the middle", () => {
    const cancelled = pickNext(pickNext(IDLE, { type: "point" }), { type: "cancel" });
    expect(pickNext(cancelled, { type: "point" }).phase).toBe("picking");
    const sent = pickNext(pickNext(pickNext(IDLE, { type: "point" }), { type: "pick", element }), { type: "send" });
    expect(pickNext(sent, { type: "point" })).toEqual({ phase: "picking", target: null });
    // Not from the middle: the pointer is behind a minimised panel while picking, and the bubble's own
    // ✕ is how that round ends.
    const picking = pickNext(IDLE, { type: "point" });
    expect(pickNext(picking, { type: "point" })).toBe(picking);
  });

  it("opens the page bubble with no target, and never through picking", () => {
    const page = pickNext(IDLE, { type: "page" });
    expect(page).toEqual({ phase: "bubble", target: null });
    // Refused while a round is already up, so a stray press cannot replace the element somebody is
    // halfway through writing about.
    const picking = pickNext(IDLE, { type: "point" });
    expect(pickNext(picking, { type: "page" })).toBe(picking);
    expect(pickNext(page, { type: "page" })).toBe(page);
  });

  it("ignores an event that makes no sense where it arrives, rather than throwing on a page", () => {
    expect(pickNext(IDLE, { type: "pick", element })).toBe(IDLE);
    expect(pickNext(IDLE, { type: "send" })).toBe(IDLE);
  });
});

// ── the one door out of the device ──────────────────────────────────────────────────────────────

describe("what may leave the device (registry/send.ts)", () => {
  const element: ElementDescriptor = {
    selector: "#buy", tag: "button", role: "button", text: "Buy now",
    rect: { x: 12, y: 221, w: 96, h: 40 }, viewport: { w: 1280, h: 800 }, scrollY: 240,
  };

  function outbox(over: Partial<Parameters<typeof createOwnerOutbox>[0]> = {}) {
    const posted: InboxInput[] = [];
    const asked: string[] = [];
    const box = createOwnerOutbox({
      post: async (input) => {
        posted.push(input);
        return { ok: true, mid: "m1", createdAt: "2026-09-12T00:00:00Z" } satisfies InboxResult;
      },
      confirm: async (question) => {
        asked.push(question);
        return true;
      },
      context: () => ({ transcript: "visitor: it is broken", page: "/pricing?plan=pro" }),
      ...over,
    });
    return { box, posted, asked };
  }

  it("posts NOTHING until the bubble's Send is pressed", async () => {
    const { posted } = outbox();
    // Building the outbox, reading the context, holding a descriptor: none of those is a post.
    expect(posted).toEqual([]);
  });

  it("posts kind message with the element, the chat and the page — and asks nothing", async () => {
    const { box, posted, asked } = outbox();
    const sent = await box.sendFeedback({ text: "  it does not work on my phone  ", element });
    expect(sent.ok).toBe(true);
    expect(posted).toHaveLength(1);
    expect(posted[0]).toEqual({
      kind: "message",
      text: "it does not work on my phone",
      element,
      transcript: "visitor: it is broken",
      page: "/pricing?plan=pro",
    });
    // The bubble WAS the yes: a dialog over a box the person just filled in would be furniture.
    expect(asked).toEqual([]);
  });

  it("leaves the element out entirely for feedback about the page itself", async () => {
    const { box, posted } = outbox();
    await box.sendFeedback({ text: "the prices are hard to compare", element: null });
    expect(posted[0]).not.toHaveProperty("element");
    expect(posted[0]!.page).toBe("/pricing?plan=pro");
  });

  it("sends nothing at all for an empty bubble", async () => {
    const { box, posted } = outbox();
    const sent = await box.sendFeedback({ text: "   ", element });
    expect(sent.ok).toBe(false);
    expect(posted).toEqual([]);
  });

  it("says a refused post in the visitor's words, never the registry's", async () => {
    const { box } = outbox({
      post: async () => ({ ok: false, code: "inbox_full", message: "This agent's inbox is full." }),
    });
    expect(await box.sendFeedback({ text: "x", element })).toEqual({ ok: false, message: "That did not go through. Try again." });
  });

  it("registers the device BEFORE the body is built, like every other kind", async () => {
    const order: string[] = [];
    const { box } = outbox({
      prepare: async () => {
        order.push("prepare");
      },
      context: () => {
        order.push("context");
        return {};
      },
    });
    await box.sendFeedback({ text: "x", element });
    expect(order).toEqual(["prepare", "context"]);
  });
});

// ── the owner's switch ──────────────────────────────────────────────────────────────────────────

describe("the owner's own answer", () => {
  it("is off by default and named in the key list, straight after leads", () => {
    expect(DEFAULT_CAPABILITIES.feedback).toBe(false);
    expect([...CAPABILITY_KEYS].indexOf("feedback")).toBe([...CAPABILITY_KEYS].indexOf("leads") + 1);
  });

  it("is a row in the capabilities step, with its own honest line", () => {
    const row = capabilityRows().find((r) => r.key === "feedback");
    expect(row?.label).toBe("Point and send feedback");
    // Both halves of what pressing it does, and the dependency at the end.
    expect(row?.line).toContain("clicks anything on the page");
    expect(row?.line).toContain("sending you a message on as well");
  });

  it("round-trips: a site file with the pointer on re-opens the wizard with it on", () => {
    const answers = {
      ...defaultAnswers("https://shop.example"),
      brain: "local" as const,
      looks: "pixel" as const,
      looksFace: "00" as const,
      looksShape: "blob" as never,
      looksColor: "encre",
      personaPath: "",
      capabilities: { ...DEFAULT_CAPABILITIES, feedback: true },
    };
    const document = wizardSiteConfig(answers, "ia_test", "site-file");
    expect(document.capabilities.feedback).toBe(true);
    const { config } = validateSiteConfig(document);
    const reopened = answersFromConfig(config, "https://shop.example", { carrier: "site-file" });
    expect(reopened.capabilities.feedback).toBe(true);
    // And the same document comes back out, which is what the gear opening on the settings in force
    // means.
    expect(wizardSiteConfig(reopened, "ia_test", "site-file").capabilities).toEqual(document.capabilities);
  });
});
