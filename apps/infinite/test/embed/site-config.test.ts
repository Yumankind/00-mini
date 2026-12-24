import { describe, expect, it } from "vitest";
import {
  CAPABILITY_KEYS,
  DEFAULT_CAPABILITIES,
  DEFAULT_SITE_CONFIG,
  decodeDataSite,
  encodeDataSite,
  labelsOf,
  normalisePath,
  privacyUrlOf,
  resolveSiteConfig,
  validateSiteConfig,
} from "../../embed/src/site-config.js";
import { refFromSrc } from "../../embed/src/loader.js";
import { pixelFaceFor } from "../../embed/src/panel/avatar-seam.js";
import { PIXEL_FACE_CELLS } from "../../src/avatars/catalog.js";
import { PIXEL_FACE_NAMES } from "../../src/avatars/choice.js";

describe("site.json validation", () => {
  it("drops unknown fields rather than carrying them", () => {
    const { config, notes } = validateSiteConfig({ version: 1, evil: "rm -rf", tracking: { pixel: 1 } });
    expect("evil" in config).toBe(false);
    expect("tracking" in config).toBe(false);
    expect(notes.join(" ")).toContain("unknown field");
  });

  it("clamps depth to 1–2 and the TTL to a year", () => {
    const { config, notes } = validateSiteConfig({ depth: 9, ttlDays: 100000 });
    expect(config.depth).toBe(2);
    expect(config.ttlDays).toBe(365);
    expect(notes.some((n) => n.includes("depth clamped"))).toBe(true);
  });

  it("keeps at most 16 list entries", () => {
    const { config } = validateSiteConfig({ excludes: Array.from({ length: 40 }, (_, i) => `/x${i}`) });
    expect(config.excludes).toHaveLength(16);
  });

  it("refuses a path that could leave the origin", () => {
    const { config } = validateSiteConfig({
      knowledge: ["https://evil.example/x.md", "//evil.example/y.md", "/../../etc/passwd", "/faq.md", "faq2.md"],
    });
    expect(config.knowledge).toEqual(["/faq.md", "/faq2.md"]);
    expect(normalisePath("https://evil.example/x")).toBeNull();
  });

  it("keeps cookie names only for kind cookie, and never a value-looking name", () => {
    const { config } = validateSiteConfig({
      session: { kind: "cookie", cookies: ["session_id", "a=b", "x".repeat(200)], storageKeys: ["ignored"] },
    });
    expect(config.session.cookies).toEqual(["session_id", "x".repeat(64)]);
    expect(config.session.storageKeys).toEqual([]);
  });

  it("falls back to session kind none when the kind is not a kind", () => {
    const { config, notes } = validateSiteConfig({ session: { kind: "telepathy" } });
    expect(config.session.kind).toBe("none");
    expect(notes.join(" ")).toContain("telepathy");
  });

  it("caps the intro and defaults crawlAuthed to on", () => {
    const { config } = validateSiteConfig({ intro: { name: "n".repeat(200), line: 42 } });
    expect(config.intro.name).toHaveLength(64);
    expect(config.intro.line).toBe("");
    expect(config.crawlAuthed).toBe(true);
  });

  it("survives rubbish", () => {
    expect(validateSiteConfig(null).config).toEqual(DEFAULT_SITE_CONFIG);
    expect(validateSiteConfig("not json").config.depth).toBe(2);
  });
});

describe("what the agent may do", () => {
  it("defaults to the site tools on and documents and memory OFF", () => {
    const { config, notes } = validateSiteConfig({ version: 1 });
    expect(config.capabilities).toEqual({
      search: true,
      navigate: true,
      highlight: true,
      messages: true,
      // Asking for contact details rides in with `messages`, because the site tools are all on by
      // default and a lead form is the door `messages` already opened.
      leads: true,
      // The pointer does NOT ride in with it: a ring that follows the mouse over somebody's shop is
      // the most visible thing this widget does, so it joins the two file capabilities in being off
      // until the owner says otherwise (2026-09-12).
      feedback: false,
      // The two journey keys join it, and `telemetry` for the sharpest reason of the five: turning it
      // on changes what the panel PROMISES a visitor about their own words (2026-09-12).
      telemetry: false,
      errorsToAgent: false,
      documents: false,
      memory: false,
      // The two workspace keys are ON by default and unlike every other answer here they decide
      // nothing by themselves: without an ACTIVE Overblast link there is no workspace to use, and
      // the link is a decision two owners already took in a fixed order.
      workspace: true,
      tasks: true,
      // Pictures from visitors: kept in the workspace, so off until asked.
      attachments: false,
    });
    expect(DEFAULT_SITE_CONFIG.capabilities).toEqual(DEFAULT_CAPABILITIES);
    expect(notes).toEqual([]);
  });

  it("takes every key the owner set, and only booleans", () => {
    const { config, notes } = validateSiteConfig({
      capabilities: {
        search: false, navigate: false, highlight: false, messages: false, leads: false, feedback: false,
        telemetry: false, errorsToAgent: true, documents: true, memory: true, workspace: false, tasks: false, attachments: true,
      },
    });
    expect(config.capabilities).toEqual({
      search: false,
      navigate: false,
      highlight: false,
      messages: false,
      leads: false,
      feedback: false,
      telemetry: false,
      errorsToAgent: true,
      documents: true,
      memory: true,
      workspace: false,
      tasks: false,
      attachments: true,
    });
    expect(notes).toEqual([]);
  });

  it("takes the pointer's key too, and it is the one capability that is NOT on by default", () => {
    // A document that says nothing about it keeps it off; a document that asks for it gets it, and the
    // default is what makes the owner's press of that toggle a decision rather than an opt-out.
    expect(validateSiteConfig({ version: 1 }).config.capabilities.feedback).toBe(false);
    const { config, notes } = validateSiteConfig({ capabilities: { feedback: true } });
    expect(config.capabilities.feedback).toBe(true);
    // `messages` is on by default, so asking for the pointer alone is a complete answer.
    expect(notes).toEqual([]);
  });

  it("says the pointer does nothing with messages off, and KEEPS the owner's answer anyway", () => {
    // The same rule as `leads` one row above, and for the same reason: the feedback goes to the inbox,
    // and an owner who shuts that door for a month must get their own answer back when they open it.
    const { config, notes } = validateSiteConfig({ capabilities: { feedback: true, messages: false } });
    expect(config.capabilities.feedback).toBe(true);
    expect(notes.join(" ")).toContain("capabilities.feedback does nothing with capabilities.messages off");
  });

  it("says leads does nothing with messages off, and KEEPS the owner's answer anyway", () => {
    // Not rewritten, unlike `memory`: there is no tool to withhold, and an owner who turns messages
    // back on next month must find their own answer where they left it (site-config.ts says why).
    const { config, notes } = validateSiteConfig({ capabilities: { messages: false } });
    expect(config.capabilities.leads).toBe(true);
    expect(notes.join(" ")).toContain("capabilities.leads does nothing with capabilities.messages off");
  });

  it("keeps the default when a value is not true or false, and says which", () => {
    const { config, notes } = validateSiteConfig({ capabilities: { documents: "yes", search: 0 } });
    expect(config.capabilities.documents).toBe(false);
    expect(config.capabilities.search).toBe(true);
    expect(notes.join(" ")).toContain("capabilities.documents is not true or false");
    expect(notes.join(" ")).toContain("capabilities.search");
  });

  it("reports an unknown capability like every other unknown field, and drops it", () => {
    const { config, notes } = validateSiteConfig({ capabilities: { shell: true, documents: true } });
    expect("shell" in config.capabilities).toBe(false);
    expect(config.capabilities.documents).toBe(true);
    expect(notes.join(" ")).toContain("capabilities: unknown shell dropped");
  });

  it("says memory alone is not a grant, because remembering writes a file", () => {
    const { config, notes } = validateSiteConfig({ capabilities: { memory: true } });
    expect(config.capabilities.memory).toBe(true);
    expect(config.capabilities.documents).toBe(false);
    expect(notes.join(" ")).toContain("capabilities.memory needs capabilities.documents");
  });

  it("falls back to the defaults when the block is not an object at all", () => {
    const { config, notes } = validateSiteConfig({ capabilities: ["documents"] });
    expect(config.capabilities).toEqual(DEFAULT_CAPABILITIES);
    expect(notes.join(" ")).toContain("capabilities was not an object");
  });

  it("names the thirteen keys once, in the order the wizard asks them", () => {
    expect([...CAPABILITY_KEYS]).toEqual([
      "search", "navigate", "highlight", "messages", "leads", "feedback",
      "telemetry", "errorsToAgent", "documents", "memory",
      // The two workspace keys (2026-09-17) come last: they are the only pair that decides nothing
      // at all on a site with no Overblast link, which is most sites.
      "workspace", "tasks",
      // Pictures (website chat phase 3) after the pair they need.
      "attachments",
    ]);
    expect(Object.keys(DEFAULT_CAPABILITIES).sort()).toEqual([...CAPABILITY_KEYS].sort());
  });

  it("takes the two journey keys with no note and no dependency on messages", () => {
    // `notes` is a list of things that are WRONG, and the wizard's review reads it back as such; a
    // standing sentence about a capability the owner deliberately turned on would be noise in it on
    // every load. The consequence is said in the wizard's own row and on the visitor's own footer
    // (`journey/consent.ts`), which are the two places somebody reads it (2026-09-12).
    const { config, notes } = validateSiteConfig({ capabilities: { telemetry: true, messages: false } });
    expect(config.capabilities.telemetry).toBe(true);
    expect(config.capabilities.errorsToAgent).toBe(false);
    // `leads` off `messages` still warns; telemetry does not, because it posts through its own route.
    expect(notes.filter((n) => n.includes("telemetry"))).toEqual([]);
    expect(validateSiteConfig({ capabilities: { errorsToAgent: true } }).notes).toEqual([]);
  });

  it("carries the owner's rules, re-typed, and never a field they did not write", () => {
    const { config, notes } = validateSiteConfig({
      triggers: [
        { id: "hello", when: { path: "/pricing*", afterMs: 30_000 }, then: { say: "Hi", open: true }, once: "session" },
        { id: "bad", when: {}, then: {} },
      ],
    });
    expect(config.triggers).toHaveLength(1);
    expect(config.triggers[0]!.id).toBe("hello");
    expect(notes.join(" ")).toContain('trigger "bad" does nothing');
    // Absent is an empty list and not a note: a site with no rules is the ordinary site.
    expect(validateSiteConfig({ version: 1 }).config.triggers).toEqual([]);
    expect(DEFAULT_SITE_CONFIG.triggers).toEqual([]);
  });

  it("rides in every carrier, and the file's answer wins over the tag's", () => {
    const resolved = resolveSiteConfig({
      siteFile: { capabilities: { documents: true, memory: true } },
      snippet: { capabilities: { documents: false } },
    });
    expect(resolved.carrier).toBe("site-file");
    expect(resolved.config.capabilities.documents).toBe(true);
    expect(resolveSiteConfig({ snippet: { capabilities: { search: false } } }).config.capabilities.search).toBe(false);
    expect(resolveSiteConfig({}).config.capabilities).toEqual(DEFAULT_CAPABILITIES);
  });

  it("round-trips through the snippet attribute", () => {
    const doc = {
      version: 1,
      capabilities: {
        search: true, navigate: false, highlight: true, messages: true, leads: false, feedback: true,
        telemetry: true, errorsToAgent: false, documents: true, memory: true, workspace: true, tasks: false, attachments: false,
      },
    };
    const back = validateSiteConfig(decodeDataSite(encodeDataSite(doc)));
    expect(back.config.capabilities).toEqual(doc.capabilities);
    expect(back.notes).toEqual([]);
  });
});

describe("carrier precedence", () => {
  it("prefers the public bundle, then the site file, then the snippet, then defaults", () => {
    expect(resolveSiteConfig({ bundle: { ttlDays: 1 }, siteFile: { ttlDays: 2 }, snippet: { ttlDays: 3 } }).carrier).toBe("bundle");
    expect(resolveSiteConfig({ siteFile: { ttlDays: 2 }, snippet: { ttlDays: 3 } }).carrier).toBe("site-file");
    expect(resolveSiteConfig({ snippet: { ttlDays: 3 } }).carrier).toBe("snippet");
    expect(resolveSiteConfig({}).carrier).toBe("defaults");
  });

  it("ignores a site file whose ref is another app's, and reports it", () => {
    const resolved = resolveSiteConfig({
      siteFile: { ref: "ia_other_app", ttlDays: 2 },
      snippet: { ttlDays: 3 },
      ref: "ia_mine_1234",
    });
    expect(resolved.carrier).toBe("snippet");
    expect(resolved.config.ttlDays).toBe(3);
    expect(resolved.notes.join(" ")).toContain("ia_other_app");
  });

  it("accepts a site file whose ref matches", () => {
    const resolved = resolveSiteConfig({ siteFile: { ref: "ia_mine_1234", ttlDays: 2 }, ref: "ia_mine_1234" });
    expect(resolved.carrier).toBe("site-file");
    expect(resolved.config.ttlDays).toBe(2);
  });
});

describe("the snippet attribute", () => {
  it("round-trips base64url", () => {
    const doc = { version: 1, intro: { name: "Acme ✓", line: "hi" } };
    const encoded = encodeDataSite(doc);
    expect(encoded).not.toMatch(/[+/=]/);
    expect(decodeDataSite(encoded)).toEqual(doc);
  });

  it("answers null for junk rather than throwing", () => {
    expect(decodeDataSite("!!!not base64!!!")).toBeNull();
  });
});

describe("the ref in the script src", () => {
  it("reads /e/<ref>.js and nothing else", () => {
    expect(refFromSrc("https://host/e/ia_abc123_xyz.js")).toBe("ia_abc123_xyz");
    expect(refFromSrc("https://host/e/ia_abc.js?v=2")).toBe("ia_abc");
    expect(refFromSrc("https://host/assets/main.js")).toBeNull();
    expect(refFromSrc("https://host/e/../evil.js")).toBeNull();
  });
});

/**
 * WHAT THE AGENT LOOKS LIKE ON THIS SITE (§ "Looks").
 *
 * The avatar is the SAME value the app stores in `profile.json` (`src/avatars/choice.ts`), so the
 * validation is that module's and this block is about the block around it: the default, the notes a
 * wrong face produces, and the one field the app has no equivalent of — a launcher's own label.
 */
describe("what it looks like (appearance)", () => {
  it("is the 00 pixel face when nothing says otherwise", () => {
    const { config, notes } = validateSiteConfig({ version: 1 });
    // The whole block, because the whole block is filled: everything the widget wears now has a
    // default here, and the defaults are the widget exactly as it was before any of them existed.
    expect(config.appearance).toEqual({
      avatar: { kind: "pixel", face: "00" },
      position: "bottom-right",
      offset: { x: 16, y: 16 },
      launcher: "face-label",
      size: "m",
      theme: "auto",
      radius: "round",
      panel: "floating",
      hideOn: [],
      replyDot: true,
    });
    expect(notes).toEqual([]);
  });

  it("takes each of the three families the wizard can write", () => {
    for (const avatar of [
      { kind: "pixel", face: "cat" },
      { kind: "bloub", shape: "pebble", color: "turquoise" },
      { kind: "none" },
    ]) {
      const { config, notes } = validateSiteConfig({ appearance: { avatar } });
      expect(config.appearance.avatar, JSON.stringify(avatar)).toEqual(avatar);
      expect(notes).toEqual([]);
    }
  });

  it("takes a face brought from a Mac, rows and colours and no kind at all", () => {
    const mac = { rows: Array(8).fill("..aa.bb."), colors: { a: "#9b8cff", b: "#5cc8e8" } };
    const { config } = validateSiteConfig({ appearance: { avatar: mac } });
    expect(config.appearance.avatar).toEqual({ kind: "pixel", face: "custom", ...mac });
  });

  it("falls back to the mark and SAYS SO when the face is not one it can draw", () => {
    const { config, notes } = validateSiteConfig({ appearance: { avatar: { kind: "bloub", shape: "banana" } } });
    expect(config.appearance.avatar).toEqual({ kind: "pixel", face: "00" });
    expect(notes.join(" ")).toContain("appearance.avatar");
  });

  it("drops an unknown appearance field, like every other block", () => {
    const { config, notes } = validateSiteConfig({ appearance: { avatar: { kind: "none" }, css: "body{display:none}" } });
    expect("css" in config.appearance).toBe(false);
    expect(notes.join(" ")).toContain("unknown appearance field");
    const wrong = validateSiteConfig({ appearance: "big" });
    expect(wrong.config.appearance.avatar).toEqual({ kind: "pixel", face: "00" });
    expect(wrong.notes.join(" ")).toContain("appearance was not an object");
  });

  it("trims and caps the launcher's own label, and drops a blank one", () => {
    expect(validateSiteConfig({ appearance: { launcherLabel: "  Ask us " } }).config.appearance.launcherLabel).toBe("Ask us");
    expect(validateSiteConfig({ appearance: { launcherLabel: "x".repeat(99) } }).config.appearance.launcherLabel).toHaveLength(32);
    expect(validateSiteConfig({ appearance: { launcherLabel: "   " } }).config.appearance.launcherLabel).toBeUndefined();
    expect(validateSiteConfig({ appearance: { launcherLabel: 7 } }).config.appearance.launcherLabel).toBeUndefined();
  });

  it("gives every validation a FRESH appearance, not the module's own default object", () => {
    // `{ ...DEFAULT_SITE_CONFIG }` is a shallow copy; the day the defaults grew a nested object it
    // became a copy that SHARES it, and one caller's edit would be every later reader's default.
    const a = validateSiteConfig({}).config;
    const b = validateSiteConfig({}).config;
    expect(a.appearance).not.toBe(b.appearance);
    a.appearance.avatar = { kind: "none" };
    expect(b.appearance.avatar).toEqual({ kind: "pixel", face: "00" });
    expect(validateSiteConfig({}).config.appearance.avatar).toEqual({ kind: "pixel", face: "00" });
  });

  /**
   * WHERE IT SITS — one table, every field, and the refusal for each.
   *
   * These ten words are written onto `.mini` as `data-*` attributes and read by a stylesheet with a
   * rule per value (`test/embed/chrome.test.ts` pins the other side). So the ONLY safe answer to a
   * word this build does not know — a typo, a value from a newer wizard — is the default plus a note:
   * `data-pos="bottom-middle"` matches no rule at all and leaves the widget in the top-left corner of
   * somebody else's website.
   */
  it("takes every word of the six lists, and refuses everything else with a note", () => {
    const table = [
      ["position", "left-edge", "bottom-right"],
      ["launcher", "face", "face-label"],
      ["size", "l", "m"],
      ["theme", "dark", "auto"],
      ["radius", "square", "round"],
      ["panel", "drawer", "floating"],
    ] as const;
    for (const [field, good, fallback] of table) {
      const ok = validateSiteConfig({ appearance: { [field]: good } });
      expect(ok.config.appearance[field], field).toBe(good);
      expect(ok.notes, field).toEqual([]);

      for (const wrong of ["bottom-middle", "", 7, null, true, {}]) {
        const bad = validateSiteConfig({ appearance: { [field]: wrong } });
        expect(bad.config.appearance[field], `${field} = ${JSON.stringify(wrong)}`).toBe(fallback);
        expect(bad.notes.join(" "), field).toContain(`appearance.${field}`);
      }
      // An absent field is not a wrong one: it is the default, and it says nothing.
      expect(validateSiteConfig({ appearance: {} }).config.appearance[field], field).toBe(fallback);
    }
  });

  it("clamps the offsets to 0–200 and keeps the axis a centre position will not use", () => {
    expect(validateSiteConfig({ appearance: { offset: { x: 40, y: 0 } } }).config.appearance.offset).toEqual({ x: 40, y: 0 });
    expect(validateSiteConfig({ appearance: { offset: { x: 9000, y: -20 } } }).config.appearance.offset).toEqual({ x: 200, y: 0 });
    expect(validateSiteConfig({ appearance: { offset: { x: "40" } } }).config.appearance.offset).toEqual({ x: 16, y: 16 });
    expect(validateSiteConfig({ appearance: { offset: "far" } }).config.appearance.offset).toEqual({ x: 16, y: 16 });
    // Kept rather than zeroed for a centred widget: an owner who moves it back to a corner gets their
    // own number back, which a document rewritten on load could not do.
    const centred = validateSiteConfig({ appearance: { position: "bottom-center", offset: { x: 40, y: 8 } } });
    expect(centred.config.appearance.offset).toEqual({ x: 40, y: 8 });
  });

  it("takes a hex accent and keeps the token for anything else", () => {
    expect(validateSiteConfig({ appearance: { accent: "#5cc8e8" } }).config.appearance.accent).toBe("#5cc8e8");
    expect(validateSiteConfig({ appearance: { accent: "#fff" } }).config.appearance.accent).toBe("#fff");
    for (const wrong of ["mint", "rgb(0,0,0)", "#12345", 7]) {
      const bad = validateSiteConfig({ appearance: { accent: wrong } });
      expect(bad.config.appearance.accent, JSON.stringify(wrong)).toBeUndefined();
      expect(bad.notes.join(" ")).toContain("appearance.accent");
    }
    // Absent is the answer that is never wrong: the mint token is TWO hexes, light and dark.
    expect(validateSiteConfig({ appearance: {} }).config.appearance.accent).toBeUndefined();
  });

  it("takes at most twenty hide-on globs, same-origin and relative like every other path list", () => {
    const many = validateSiteConfig({
      appearance: { hideOn: Array.from({ length: 40 }, (_, i) => `/x${i}*`) },
    });
    expect(many.config.appearance.hideOn).toHaveLength(20);
    const hostile = validateSiteConfig({
      appearance: { hideOn: ["https://evil.example/x", "//evil.example", "/../secrets", "checkout*"] },
    });
    expect(hostile.config.appearance.hideOn).toEqual(["/checkout*"]);
    expect(validateSiteConfig({ appearance: { hideOn: "/checkout" } }).config.appearance.hideOn).toEqual([]);
  });

  it("drops a nudge with nothing to say, and clamps the one that has something", () => {
    const said = validateSiteConfig({ appearance: { nudge: { text: "  Need a hand? ", afterMs: 8000, once: "always" } } });
    expect(said.config.appearance.nudge).toEqual({ text: "Need a hand?", afterMs: 8000, once: "always" });
    expect(said.notes).toEqual([]);

    const long = validateSiteConfig({ appearance: { nudge: { text: "x".repeat(400), afterMs: 9_999_999 } } });
    expect(long.config.appearance.nudge?.text).toHaveLength(120);
    expect(long.config.appearance.nudge?.afterMs).toBe(120_000);
    // Anything that is not "always" is the careful answer: once a visit.
    expect(long.config.appearance.nudge?.once).toBe("session");
    expect(validateSiteConfig({ appearance: { nudge: { afterMs: 5 } } }).config.appearance.nudge).toBeUndefined();
    expect(validateSiteConfig({ appearance: { nudge: "hello" } }).notes.join(" ")).toContain("appearance.nudge");
    expect(validateSiteConfig({ appearance: {} }).config.appearance.nudge).toBeUndefined();
    // No delay of its own is four seconds, not zero: the bubble is a second thought, not a greeting.
    expect(validateSiteConfig({ appearance: { nudge: { text: "hi" } } }).config.appearance.nudge?.afterMs).toBe(4000);
  });

  it("keeps the reply dot on unless the document says false", () => {
    expect(validateSiteConfig({ appearance: {} }).config.appearance.replyDot).toBe(true);
    expect(validateSiteConfig({ appearance: { replyDot: false } }).config.appearance.replyDot).toBe(false);
    expect(validateSiteConfig({ appearance: { replyDot: "no" } }).config.appearance.replyDot).toBe(true);
  });

  it("gives every validation a FRESH offset and hideOn, not the module's own", () => {
    const a = validateSiteConfig({}).config;
    const b = validateSiteConfig({}).config;
    expect(a.appearance.offset).not.toBe(b.appearance.offset);
    a.appearance.offset.x = 99;
    a.appearance.hideOn.push("/gone");
    expect(validateSiteConfig({}).config.appearance.offset).toEqual({ x: 16, y: 16 });
    expect(validateSiteConfig({}).config.appearance.hideOn).toEqual([]);
  });

  it("survives the two carriers it can arrive in", () => {
    const doc = {
      version: 1,
      appearance: {
        avatar: { kind: "none" },
        launcherLabel: "Ask us",
        position: "left-edge",
        offset: { x: 0, y: 40 },
        launcher: "label",
        size: "l",
        theme: "dark",
        accent: "#5cc8e8",
        radius: "square",
        panel: "drawer",
        hideOn: ["/checkout*"],
        nudge: { text: "Need a hand?", afterMs: 8000, once: "always" },
        replyDot: false,
      },
    };
    expect(resolveSiteConfig({ snippet: decodeDataSite(encodeDataSite(doc)) }).config.appearance).toEqual(doc.appearance);
    expect(resolveSiteConfig({ siteFile: JSON.parse(JSON.stringify(doc)) }).config.appearance).toEqual(doc.appearance);
    // And the built-in defaults still answer with a face.
    expect(resolveSiteConfig({}).config.appearance.avatar).toEqual({ kind: "pixel", face: "00" });
  });
});

/**
 * THE FACE, AS MARKUP — `panel/avatar-seam.ts`'s half that needs no module and no DOM.
 *
 * The bloub half is a lazy module and is not exercised here (it needs a document and a clock); what
 * IS pinned is the part that ships inside `e.js`: which choice draws which cells, and the fact that
 * the four drawings it repeats are still the catalogue's.
 */
describe("the embed's pixel face", () => {
  it("draws the mark's three expressions for the mark", () => {
    const idle = pixelFaceFor({ kind: "pixel", face: "00" }, 26, false);
    const think = pixelFaceFor({ kind: "pixel", face: "00" }, 26, true);
    expect(idle).toContain('width="26"');
    expect(idle).not.toBe(think);
    // 64 cells and the plate behind them, whatever the face.
    expect(idle.match(/<rect /g)).toHaveLength(65);
  });

  it("holds a named drawing instead, and a custom one in its own colours", () => {
    const ghost = pixelFaceFor({ kind: "pixel", face: "ghost" }, 26, false);
    // A drawing does not borrow the mark's blink: busy or not, it is the same picture.
    expect(ghost).toBe(pixelFaceFor({ kind: "pixel", face: "ghost" }, 26, true));
    expect(ghost).not.toBe(pixelFaceFor({ kind: "pixel", face: "cat" }, 26, false));

    const custom = pixelFaceFor(
      { kind: "pixel", face: "custom", rows: Array(8).fill("a.b.a.b."), colors: { a: "#9b8cff", b: "#5cc8e8" } },
      26,
      false,
    );
    expect(custom).toContain('fill="#9b8cff"');
    expect(custom).toContain('fill="#5cc8e8"');
  });

  it("repeats exactly the catalogue's four drawings, which is what makes the copy safe", () => {
    // `avatar-seam.ts` cannot import the catalogue — that would drag the bloub engine into `e.js`
    // through its colour table — so the four non-mark faces are written out there. This is the pin.
    for (const name of PIXEL_FACE_NAMES) {
      if (name === "00") continue;
      const drawn = pixelFaceFor({ kind: "pixel", face: name }, 8, false);
      for (const row of PIXEL_FACE_CELLS[name]) {
        expect(typeof row).toBe("string");
      }
      const lit = (drawn.match(/fill="#eef1f3"/g) ?? []).length;
      expect(lit, name).toBe(PIXEL_FACE_CELLS[name].join("").split("").filter((c) => c === "#").length);
    }
  });
});

describe("privacyUrl (website chat phase 5)", () => {
  it("keeps an https address of at most 500 characters, trimmed, and nothing else", () => {
    expect(privacyUrlOf(" https://shop.test/privacy ")).toBe("https://shop.test/privacy");
    expect(privacyUrlOf(`https://shop.test/${"p".repeat(500 - 18)}`)).toHaveLength(500);
    expect(privacyUrlOf(`https://shop.test/${"p".repeat(500 - 17)}`)).toBeUndefined();
    for (const bad of ["http://shop.test/privacy", "javascript:alert(1)", "//shop.test/privacy", "/privacy", "https://", "", 42, null]) {
      expect(privacyUrlOf(bad)).toBeUndefined();
    }
  });

  it("travels in the settings document and is dropped with a note when it is not one", () => {
    expect(validateSiteConfig({ privacyUrl: "https://shop.test/privacy" }).config.privacyUrl).toBe("https://shop.test/privacy");
    const bad = validateSiteConfig({ privacyUrl: "http://shop.test/privacy" });
    expect(bad.config.privacyUrl).toBeUndefined();
    expect(bad.notes.join(" ")).toContain("privacyUrl");
    // Not an unknown field any more.
    expect(bad.notes.join(" ")).not.toContain("unknown field");
    expect("privacyUrl" in validateSiteConfig({}).config).toBe(false);
  });
});

describe("labels (website chat phase 5)", () => {
  it("keeps the four button words, trimmed, at most 32 characters, and drops the rest", () => {
    expect(labelsOf({ catalog: " Our cakes ", basket: "Your box", submit: "Book it", newRequest: "Ask us", colour: "red" })).toEqual({
      catalog: "Our cakes",
      basket: "Your box",
      submit: "Book it",
      newRequest: "Ask us",
    });
    expect(labelsOf({ catalog: "x".repeat(33), basket: "", submit: 7, newRequest: "   " })).toBeUndefined();
    expect(labelsOf({ catalog: "x".repeat(32) })).toEqual({ catalog: "x".repeat(32) });
    expect(labelsOf("Menu")).toBeUndefined();
    expect(labelsOf(null)).toBeUndefined();
  });

  it("travels in the settings document; none means the localised defaults", () => {
    expect(validateSiteConfig({ labels: { catalog: "Browse" } }).config.labels).toEqual({ catalog: "Browse" });
    const none = validateSiteConfig({ labels: {} });
    expect("labels" in none.config).toBe(false);
    expect(none.notes.join(" ")).not.toContain("unknown field");
  });
});
