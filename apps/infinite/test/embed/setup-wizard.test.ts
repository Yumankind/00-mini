/**
 * The owner's setup wizard, in the parts a node test can hold: the walk, the refusals, the review,
 * and — the one that matters — the two documents step 5 hands over.
 *
 * WHY THE ROUND TRIP IS THE POINT. The owner may get one paste. Whatever the wizard prints has to
 * come back out of the loader's own reader unchanged: `siteFileText` → `validateSiteConfig`, and the
 * `data-site` attribute → `decodeDataSite` → `validateSiteConfig`. If a field the wizard collects
 * cannot survive that trip it is a field that does not exist, however nice the screen looked.
 */

import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { WELL_KNOWN_PATH } from "../../embed/src/panel/setup-model.js";
import {
  LOOKS_COLOR_IDS,
  PERSONA_SUGGESTION,
  SITE_FILE_NAME,
  afterErrorLine,
  answersFromConfig,
  capabilityRows,
  monitoringOffReason,
  monitoringToolRows,
  carrierOutputs,
  defaultWizardAnswers,
  firstInvalidStep,
  launcherRows,
  looksAvatar,
  looksColors,
  mockSpot,
  panelRows,
  positionRows,
  radiusRows,
  sizeRows,
  summarise,
  themeRows,
  whereLines,
  validateStep,
  wizardKnowledge,
  wizardSteps,
  wizardSiteConfig,
  type WizardAnswers,
} from "../../embed/src/panel/wizard-model.js";
import {
  CAPABILITY_KEYS,
  DEFAULT_CAPABILITIES,
  DEFAULT_TOOLS,
  MINI_LAUNCHERS,
  MINI_PANELS,
  MINI_POSITIONS,
  MINI_RADII,
  MINI_SIZES,
  MINI_THEMES,
  decodeDataSite,
  defaultAppearance,
  validateSiteConfig,
  type MiniLook,
} from "../../embed/src/site-config.js";
import { MAX_TRIGGERS, SAY_MAX, type Trigger } from "../../embed/src/journey/triggers.js";
import { LOOKS_CSS, MINI_CSS } from "../../src/mini/mini-css.js";
import { BLOUB_COLORS } from "../../src/avatars/catalog.js";
import { isAvatarColor } from "../../src/avatars/choice.js";

const REF = "ia_abc123_xyz";
const ORIGIN = "https://shop.example";
const HOST = "https://infinite.example";

const filled = (over: Partial<WizardAnswers> = {}): WizardAnswers => ({
  ...defaultWizardAnswers(ORIGIN),
  introName: "The Acme guide",
  introLine: "Ask me where anything is.",
  depth: 1,
  ttlDays: 3,
  excludes: ["/drafts"],
  doNotTouch: ["/cart"],
  crawlAuthed: true,
  sessionKind: "cookie",
  cookies: ["session_id"],
  logoutPaths: ["/logout"],
  personaPath: PERSONA_SUGGESTION,
  knowledge: ["/faq.md"],
  brain: "local",
  ...over,
});

describe("the walk", () => {
  it("asks the seven questions in the order a person can answer them", () => {
    expect(wizardSteps().map((s) => s.id)).toEqual([
      "intro", "read", "capabilities", "looks", "triggers", "knowledge", "review",
    ]);
  });

  it("asks what it SAYS ON ITS OWN after Looks, and before the optional knowledge screen", () => {
    // An owner who has just decided what the agent looks like is in the mood to decide what it says;
    // the knowledge files are a different afternoon's job (2026-09-12).
    const ids = wizardSteps().map((s) => s.id);
    expect(ids.indexOf("triggers")).toBe(ids.indexOf("looks") + 1);
    expect(ids.indexOf("triggers")).toBeLessThan(ids.indexOf("knowledge"));
  });

  it("has no brain screen of its own, and nothing points at one", () => {
    const ids = wizardSteps().map((s) => s.id);
    expect(ids).not.toContain("brain");
    for (const line of summarise(filled(), REF)) expect(ids, line.label).toContain(line.step);
  });

  it("asks what it LOOKS like after both permission screens, never before", () => {
    const ids = wizardSteps().map((s) => s.id);
    // An owner deciding what an agent may touch on their site is not in the mood to pick a colour,
    // and the permission questions are the ones that decide whether they install it at all.
    expect(ids.indexOf("looks")).toBe(ids.indexOf("capabilities") + 1);
  });

  it("asks what it may DO right after what it may read", () => {
    const ids = wizardSteps().map((s) => s.id);
    expect(ids.indexOf("capabilities")).toBe(ids.indexOf("read") + 1);
  });

  it("marks the two optional screens and nothing else as skippable", () => {
    expect(wizardSteps().filter((s) => s.optional).map((s) => s.id)).toEqual(["triggers", "knowledge"]);
  });

  it("gives every step a question and a line under it", () => {
    for (const step of wizardSteps()) {
      expect(step.title.length, step.id).toBeGreaterThan(3);
      expect(step.help.length, step.id).toBeGreaterThan(20);
      expect(step.label.length, step.id).toBeLessThan(12);
    }
  });
});

describe("what each step refuses", () => {
  it("lets an owner through with nothing typed at all: the defaults are a working agent", () => {
    const empty = defaultWizardAnswers(ORIGIN);
    for (const step of wizardSteps()) expect(validateStep(step.id, empty), step.id).toBeNull();
    expect(firstInvalidStep(empty)).toBe(-1);
  });

  it("refuses an intro longer than the document would keep", () => {
    // The NAME is typed on Looks since 2026-09-11, so that is the screen that refuses a long one.
    expect(validateStep("looks", filled({ introName: "n".repeat(65) }))).toContain("64");
    expect(validateStep("intro", filled({ introLine: "l".repeat(201) }))).toContain("200");
    expect(validateStep("looks", filled({ introName: "n".repeat(64) }))).toBeNull();
    expect(validateStep("intro", filled({ introName: "n".repeat(65) }))).toBeNull();
  });

  it("asks a dev origin for a domain that is a domain", () => {
    expect(validateStep("intro", filled({ finalDomain: "example.com" }))).toContain("https://");
    expect(validateStep("intro", filled({ finalDomain: "https://example.com" }))).toBeNull();
  });

  it("keeps depth and the TTL inside the loader's clamps", () => {
    expect(validateStep("read", filled({ depth: 3 }))).toContain("1 or 2");
    expect(validateStep("read", filled({ ttlDays: 0 }))).toContain("365");
    expect(validateStep("read", filled({ ttlDays: 400 }))).toContain("365");
  });

  it("will not take a session kind with nothing named, which would index and never forget", () => {
    expect(validateStep("read", filled({ sessionKind: "cookie", cookies: [] }))).toContain("cookie");
    expect(validateStep("read", filled({ sessionKind: "localStorage", storageKeys: [] }))).toContain("key");
    // Off, and the question does not apply: the answers are kept but nothing is indexed behind a login.
    expect(validateStep("read", filled({ crawlAuthed: false, sessionKind: "cookie", cookies: [] }))).toBeNull();
    expect(validateStep("read", filled({ sessionKind: "none" }))).toBeNull();
  });

  it("never blocks on the optional step or on the brain", () => {
    expect(validateStep("knowledge", filled({ personaPath: "", knowledge: [] }))).toBeNull();
    // The brain is a block of Looks now, and every one of its three answers is a finished site.
    for (const brain of ["local", "router", "later"] as const) {
      expect(validateStep("looks", filled({ brain })), brain).toBeNull();
    }
  });

  it("names the first step that is wrong, so Next can refuse on the right screen", () => {
    expect(firstInvalidStep(filled({ ttlDays: 0 }))).toBe(1);
    // The name is Looks's, which is the fourth screen.
    expect(firstInvalidStep(filled({ introName: "n".repeat(200) }))).toBe(3);
    expect(firstInvalidStep(filled({ introLine: "l".repeat(300) }))).toBe(0);
  });
});

describe("what it may do", () => {
  it("asks one question per key of the document, in the document's order", () => {
    expect(capabilityRows().map((r) => r.key)).toEqual([...CAPABILITY_KEYS]);
    for (const row of capabilityRows()) {
      expect(row.label.length, row.key).toBeGreaterThan(3);
      expect(row.line.length, row.key).toBeGreaterThan(30);
    }
  });

  it("is honest about what a document is: the visitor's device, never the owner's site", () => {
    const documents = capabilityRows().find((r) => r.key === "documents")!;
    expect(documents.line).toContain("thread folder on the visitor's device");
    expect(documents.line).toContain("never touches your site");
    // What the allow-list makes true: the rows promise nothing that writes.
    expect(documents.line).toContain("It never writes a file");
    expect(documents.label).not.toMatch(/create|edit/i);
    const memory = capabilityRows().find((r) => r.key === "memory")!;
    expect(memory.line).toContain("changes nothing yet");
    expect(memory.line).not.toMatch(/keeps notes/i);
  });

  it("offers pictures from visitors as its own row, off by default (website chat phase 3)", () => {
    const row = capabilityRows().find((r) => r.key === "attachments")!;
    expect(row.label).toBe("Take pictures from visitors");
    expect(row.line).toContain("Pictures only, up to 5 MB");
    expect(DEFAULT_CAPABILITIES.attachments).toBe(false);
  });

  it("names, on the telemetry row, the three things an owner must not find out afterwards", () => {
    const row = capabilityRows().find((r) => r.key === "telemetry")!;
    // What never travels, what the visitor is told, and the door their cookie banner can call.
    expect(row.line).toContain("Never what visitors type, and never a request's body or headers");
    expect(row.line).toContain("tells visitors their visit is shared with you");
    // Monitoring: what it collects, and for how long.
    expect(row.line).toContain("files that failed to load, failed requests (the address without its query");
    expect(row.line).toContain("anything your security policy blocked");
    expect(row.line).toContain("Kept for 35 days");
    expect(row.line).toContain("window.__00mini.consent(false)");
    expect(row.line).toContain("not to be tracked is obeyed");
  });

  it("says out loud that reading the console sends nothing anywhere", () => {
    const row = capabilityRows().find((r) => r.key === "errorsToAgent")!;
    expect(row.line).toContain("Nothing is sent anywhere");
    expect(row.line).toContain("stays on their device");
  });

  it("starts with documents and memory off, like the loader's defaults", () => {
    const answers = defaultWizardAnswers(ORIGIN);
    expect(answers.capabilities).toEqual(DEFAULT_CAPABILITIES);
    expect(answers.capabilities.documents).toBe(false);
    expect(answers.capabilities.memory).toBe(false);
    expect(validateStep("capabilities", answers)).toBeNull();
  });

  it("refuses remembering without documents, because remembering writes a file", () => {
    const wrong = filled({ capabilities: { ...DEFAULT_CAPABILITIES, memory: true } });
    expect(validateStep("capabilities", wrong)).toContain("working files");
    expect(firstInvalidStep(wrong)).toBe(2);
    expect(validateStep("capabilities", filled({ capabilities: { ...DEFAULT_CAPABILITIES, memory: true, documents: true } }))).toBeNull();
  });

  it("lets an owner turn everything off — a launcher that only says hello is a legal answer", () => {
    const nothing = filled({
      capabilities: {
        search: false, navigate: false, highlight: false, messages: false, leads: false, feedback: false,
        telemetry: false, errorsToAgent: false, documents: false, memory: false, workspace: false, tasks: false, attachments: false,
      },
    });
    expect(validateStep("capabilities", nothing)).toBeNull();
    expect(wizardSiteConfig(nothing, REF, "site-file").capabilities.search).toBe(false);
  });

  it("ships a document that never grants memory without documents", () => {
    const config = wizardSiteConfig(filled({ capabilities: { ...DEFAULT_CAPABILITIES, memory: true } }), REF, "site-file");
    expect(config.capabilities.memory).toBe(false);
    expect(validateSiteConfig(config).notes).toEqual([]);
  });

  it("reads the answers back on the review, on and off, and sends Change to this step", () => {
    const lines = summarise(filled({ capabilities: { ...DEFAULT_CAPABILITIES, documents: true, memory: true } }), REF);
    const by = Object.fromEntries(lines.map((l) => [l.label, l.value]));
    // The wording the allow-list makes true: the embed reads its working files and writes none.
    expect(by["May do"]).toContain("Read its working files");
    expect(by["May do"]).toContain("Remember things");
    // The three still off in that answer, and the review says so rather than reading "nothing" over
    // toggles the owner never touched (2026-09-12: the pointer, then the two journey keys).
    expect(by["Turned off"]).toBe("Point and send feedback, Monitoring: see what visitors do, Let it read this page's errors, Take pictures from visitors");
    // "May do", "Turned off", and (2026-09-28) "After a server error".
    expect(lines.filter((l) => l.step === "capabilities")).toHaveLength(3);

    const plain = Object.fromEntries(summarise(defaultWizardAnswers(ORIGIN), REF).map((l) => [l.label, l.value]));
    // The six that start off, in the order `CAPABILITY_KEYS` names them (pictures since phase 3).
    expect(plain["Turned off"]).toBe(
      "Point and send feedback, Monitoring: see what visitors do, Let it read this page's errors, Read its working files, Remember things, Take pictures from visitors",
    );
    expect(plain["May do"]).toContain("Search this site");
  });

  it("carries the block in BOTH carriers, byte for byte through the loader's reader", () => {
    const answers = filled({ capabilities: { ...DEFAULT_CAPABILITIES, highlight: false, documents: true, memory: true } });
    const out = carrierOutputs(answers, REF, HOST);
    const fromFile = validateSiteConfig(JSON.parse(out.fileText));
    expect(fromFile.config.capabilities).toEqual(answers.capabilities);
    expect(fromFile.notes).toEqual([]);

    const attr = /data-site='([^']+)'/.exec(out.snippet)?.[1];
    const fromTag = validateSiteConfig(decodeDataSite(attr!));
    expect(fromTag.config.capabilities).toEqual(answers.capabilities);
    expect(fromTag.notes).toEqual([]);
  });
});

describe("say something when… (2026-09-12)", () => {
  const hello: Trigger = {
    id: "hello",
    when: { path: "/pricing*", afterMs: 30_000 },
    then: { say: "Questions about a plan? Ask me.", open: true },
    once: "session",
  };

  it("puts the rules in the document and reads them back unchanged", () => {
    const answers = filled({ triggers: [hello] });
    const config = wizardSiteConfig(answers, REF, "site-file");
    expect(config.triggers).toEqual([hello]);
    // THE ROUND TRIP: the gear opens on the settings in force, and pressing Done rebuilds the same
    // document — which is the property that stops a re-open from silently erasing the rules.
    expect(wizardSiteConfig(answersFromConfig(config, ORIGIN), REF, "site-file")).toEqual(config);
  });

  it("hands the editor its OWN objects, so Discard can actually discard", () => {
    const config = wizardSiteConfig(filled({ triggers: [hello] }), REF, "site-file");
    const answers = answersFromConfig(config, ORIGIN);
    answers.triggers[0]!.then.say = "edited";
    answers.triggers[0]!.when.path = "/edited";
    expect(config.triggers[0]!.then.say).toBe("Questions about a plan? Ask me.");
    expect(config.triggers[0]!.when.path).toBe("/pricing*");
  });

  it("refuses a rule with nothing to do, and one whose line is too long", () => {
    expect(validateStep("triggers", filled({ triggers: [{ id: "x", when: {}, then: {} }] }))).toContain(
      "needs something to do",
    );
    const long = filled({ triggers: [{ id: "x", when: {}, then: { say: "x".repeat(SAY_MAX + 1) } }] });
    expect(validateStep("triggers", long)).toContain("longer than");
    expect(validateStep("triggers", filled({ triggers: [hello] }))).toBeNull();
    // No rules at all is the ordinary answer and the screen is skippable.
    expect(validateStep("triggers", filled())).toBeNull();
  });

  it("refuses more rules than the document will carry", () => {
    const many = Array.from({ length: MAX_TRIGGERS + 1 }, (_, i) => ({ ...hello, id: `r${i}` }));
    expect(validateStep("triggers", filled({ triggers: many }))).toContain(String(MAX_TRIGGERS));
    expect(firstInvalidStep(filled({ triggers: many }))).toBe(4);
  });

  it("reads the rules back on the review as sentences, and sends Change to this step", () => {
    const lines = summarise(filled({ triggers: [hello] }), REF);
    const line = lines.find((l) => l.label === "Says something when")!;
    expect(line.value).toBe('On /pricing*, after 30 s: open the panel, say "Questions about a plan? Ask me."');
    expect(line.step).toBe("triggers");
    // A site with no rules says so rather than reading blank.
    const none = summarise(filled(), REF).find((l) => l.label === "Says something when")!;
    expect(none.value).toBe("never — it waits to be asked");
  });

  it("carries the rules in BOTH carriers, through the loader's own reader", () => {
    const answers = filled({ triggers: [hello] });
    const out = carrierOutputs(answers, REF, HOST);
    expect(validateSiteConfig(JSON.parse(out.fileText)).config.triggers).toEqual([hello]);
    expect(validateSiteConfig(JSON.parse(out.fileText)).notes).toEqual([]);

    const attr = /data-site='([^']+)'/.exec(out.snippet)?.[1];
    expect(validateSiteConfig(decodeDataSite(attr!)).config.triggers).toEqual([hello]);
  });

  it("never ships a rule the loader would drop", () => {
    // The wizard's own document goes through `validateTriggers` on the way out, so a rule the review
    // screen read back and the loader would refuse cannot reach the file at all.
    const config = wizardSiteConfig(filled({ triggers: [{ id: "bad id", when: {}, then: { open: true } }] }), REF, "site-file");
    expect(config.triggers).toEqual([]);
    expect(validateSiteConfig(config).notes).toEqual([]);
  });
});

describe("the persona file", () => {
  it("rides in front of the knowledge list, because site.json has one list", () => {
    expect(wizardKnowledge(filled())).toEqual([PERSONA_SUGGESTION, "/faq.md"]);
  });

  it("is not listed twice when it is also in the knowledge list", () => {
    expect(wizardKnowledge(filled({ knowledge: ["/faq.md", PERSONA_SUGGESTION] }))).toEqual([PERSONA_SUGGESTION, "/faq.md"]);
  });

  it("is simply absent when it was skipped", () => {
    expect(wizardKnowledge(filled({ personaPath: "" }))).toEqual(["/faq.md"]);
  });

  it("cannot point off the origin", () => {
    const config = wizardSiteConfig(filled({ personaPath: "https://evil.example/p.md" }), REF, "site-file");
    expect(config.knowledge).toEqual(["/faq.md"]);
  });
});

describe("the review", () => {
  it("reads back every answer, and says where each one was given", () => {
    const lines = summarise(filled(), REF);
    const by = Object.fromEntries(lines.map((l) => [l.label, l.value]));
    expect(by["Name"]).toBe("The Acme guide");
    expect(by["Reads"]).toBe(ORIGIN);
    expect(by["Depth on load"]).toContain("1");
    expect(by["Keep a page for"]).toBe("3 day(s)");
    expect(by["Never these paths"]).toBe("/drafts");
    expect(by["Do not touch"]).toBe("/cart");
    expect(by["Signed-in pages"]).toContain("own device");
    expect(by["Session"]).toContain("session_id");
    expect(by["Sign-out paths"]).toBe("/logout");
    expect(by["Persona file"]).toBe(PERSONA_SUGGESTION);
    expect(by["Knowledge files"]).toContain("/faq.md");
    expect(by["Brain"]).toContain("visitor's device");
    expect(new Set(lines.map((l) => l.step))).toEqual(
      new Set(["looks", "intro", "read", "capabilities", "triggers", "knowledge"]),
    );
  });

  it("says what a blank answer will mean rather than leaving a gap", () => {
    const by = Object.fromEntries(summarise(defaultWizardAnswers(ORIGIN), REF).map((l) => [l.label, l.value]));
    expect(by["Name"]).toBe("00 Mini");
    expect(by["Only these paths"]).toBe("all of them");
    expect(by["Never these paths"]).toContain("built-in guard");
    expect(by["Persona file"]).toBe("none");
    expect(by["Sign-out paths"]).toContain("guessed");
  });

  it("reads back the CLAMPED document, not the raw answer", () => {
    const by = Object.fromEntries(summarise(filled({ introName: "n".repeat(80) }), REF).map((l) => [l.label, l.value]));
    expect(by["Name"]).toHaveLength(64);
  });

  it("says the brain honestly, including that later is a real answer", () => {
    const later = summarise(filled({ brain: "later" }), REF).find((l) => l.label === "Brain")!;
    expect(later.value).toContain("later");
    const router = summarise(filled({ brain: "router" }), REF).find((l) => l.label === "Brain")!;
    expect(router.value).toContain("router");
  });
});

describe("the two carriers step 5 hands over", () => {
  const out = carrierOutputs(filled(), REF, HOST);

  it("names the file and where it goes", () => {
    expect(out.path).toBe(WELL_KNOWN_PATH);
    expect(out.filename).toBe(SITE_FILE_NAME);
    expect(WELL_KNOWN_PATH.endsWith(SITE_FILE_NAME)).toBe(true);
  });

  it("round-trips the site file through the loader's own reader, unchanged", () => {
    const { config, notes } = validateSiteConfig(JSON.parse(out.fileText));
    expect(config).toEqual(out.fileConfig);
    expect(notes).toEqual([]);
    expect(config.ref).toBe(REF);
  });

  it("round-trips the script tag's data-site through decodeDataSite, unchanged", () => {
    const attr = /data-site='([^']+)'/.exec(out.snippet)?.[1];
    expect(attr, out.snippet).toBeTruthy();
    const { config, notes } = validateSiteConfig(decodeDataSite(attr!));
    expect(config).toEqual(out.snippetConfig);
    expect(notes).toEqual([]);
    // The ref binds a FILE to a snippet; inside the snippet it would be a claim about itself.
    expect(config.ref).toBeUndefined();
  });

  it("says the same thing both ways, apart from that ref", () => {
    const { ref: _dropped, ...file } = out.fileConfig;
    expect(out.snippetConfig).toEqual(file);
  });

  it("points both tags at this ref on the product host", () => {
    expect(out.bareSnippet).toBe(`<script async src="${HOST}/e/${REF}.js"></script>`);
    expect(out.snippet).toContain(`src="${HOST}/e/${REF}.js"`);
  });

  it("carries the owner's agent key in both, and only when it is one", () => {
    const key = "a".repeat(43);
    const withKey = carrierOutputs(filled({ linkPub: key }), REF, HOST);
    expect(withKey.fileConfig.linkPub).toBe(key);
    expect(withKey.snippetConfig.linkPub).toBe(key);
    expect(carrierOutputs(filled({ linkPub: "nope" }), REF, HOST).fileConfig.linkPub).toBeUndefined();
  });

  it("reaches every field the loader's reader accepts", () => {
    // Nothing the site-config reader takes may become unreachable from the wizard.
    const reachable = new Set(Object.keys(out.fileConfig));
    for (const field of [
      "version", "ref", "linkPub", "depth", "includes", "excludes", "ttlDays", "doNotTouch",
      "crawlAuthed", "session", "intro", "knowledge", "capabilities",
    ]) {
      if (field === "linkPub") continue; // asked for on step 4, proven above
      expect(reachable.has(field), field).toBe(true);
    }
    const full = carrierOutputs(filled({ includes: ["/help"], storageKeys: [], linkPub: "b".repeat(43) }), REF, HOST);
    expect(full.fileConfig.includes).toEqual(["/help"]);
  });
});

describe("the modal's stylesheet", () => {
  it("styles every class the wizard writes, in the one stylesheet both widgets render", () => {
    for (const name of [
      "mini-modal", "mini-modal-backdrop", "mini-wizard", "mini-steps", "mini-step", "mini-field",
      "mini-chips", "mini-chip", "mini-cards", "mini-card", "mini-wizard-foot",
      "mini-caps", "mini-cap", "mini-cap-dot",
      // The Looks row, which the app's own Settings → Looks writes too.
      "mini-looks", "mini-looks-row", "mini-looks-arrow", "mini-looks-track", "mini-looks-item",
      "mini-looks-face", "mini-looks-name", "mini-looks-of", "mini-looks-swatches", "mini-looks-swatch",
      "mini-looks-pick", "mini-looks-hex",
    ]) {
      expect(MINI_CSS, name).toContain(`.${name}`);
    }
    /**
     * The row's block is ALSO exported on its own, because the app injects it into its own document:
     * `MiniWidget` puts the whole sheet in a shadow root, which a pane of the app cannot reach. If
     * these two ever came apart, the two screens would stop being one design.
     */
    expect(MINI_CSS).toContain(LOOKS_CSS);
    for (const pos of ["far", "near", "current"]) expect(LOOKS_CSS).toContain(`[data-pos="${pos}"]`);
    // And it stands on its own: no `.mini` ancestor, since in the app there is none above it.
    expect(LOOKS_CSS).not.toMatch(/\.mini\s+\.mini-looks/);
    // The switch reads as on from the attribute alone, the same shape as .mini-crawl[data-done].
    expect(MINI_CSS).toContain(".mini-cap[data-on]");
    expect(MINI_CSS).toContain('.mini-card[data-picked="1"]');
    expect(MINI_CSS).toContain("rgba(0,0,0,.45)");
    expect(MINI_CSS).toContain("max-width: 560px");
    expect(MINI_CSS).toContain("max-height: calc(100vh - 48px)");
  });
});

/**
 * THE GEAR OPENS ON THE SETTINGS IN FORCE.
 *
 * The wizard's last screen hands over a WHOLE document, so a blank starting point is not a fresh
 * start — it is an erasure that the review screen reads back as if the owner had asked for it. The
 * QA pass of 2026-09-11 opened the gear on a live site file carrying two excludes, a do-not-touch
 * path, a cookie session, an intro and a knowledge file, and was offered every one of them empty.
 */
describe("re-opening the gear", () => {
  // `language` is in here on purpose: it is the field that was left out of `answersFromConfig` when
  // the languages and this reader met in a merge, and an owner on Portuguese was offered "auto".
  const live = wizardSiteConfig(
    filled({ includes: ["/help"], linkPub: "c".repeat(43), language: "pt" }),
    REF,
    "site-file",
  );

  it("reads every field of the document back as the starting answers", () => {
    const answers = answersFromConfig(live, ORIGIN);
    expect(answers.introName).toBe("The Acme guide");
    expect(answers.introLine).toBe("Ask me where anything is.");
    expect(answers.depth).toBe(1);
    expect(answers.ttlDays).toBe(3);
    expect(answers.includes).toEqual(["/help"]);
    expect(answers.excludes).toEqual(["/drafts"]);
    expect(answers.doNotTouch).toEqual(["/cart"]);
    expect(answers.crawlAuthed).toBe(true);
    expect(answers.sessionKind).toBe("cookie");
    expect(answers.cookies).toEqual(["session_id"]);
    expect(answers.logoutPaths).toEqual(["/logout"]);
    expect(answers.personaPath).toBe(PERSONA_SUGGESTION);
    expect(answers.knowledge).toEqual(["/faq.md"]);
    expect(answers.capabilities).toEqual(live.capabilities);
    expect(answers.linkPub).toBe("c".repeat(43));
    expect(answers.avatar).toEqual(live.appearance.avatar);
    expect(answers.launcherLabel).toBe(live.appearance.launcherLabel ?? "");
    expect(answers.language).toBe("pt");
    // WHERE IT SITS, field for field (2026-09-12). The gear hands over a WHOLE document, so a
    // setting this reader forgot is a setting the next Done silently erases.
    expect(answers.look.position).toBe(live.appearance.position);
    expect(answers.look.offset).toEqual(live.appearance.offset);
    expect(answers.look.launcher).toBe(live.appearance.launcher);
    expect(answers.look.size).toBe(live.appearance.size);
    expect(answers.look.theme).toBe(live.appearance.theme);
    expect(answers.look.accent).toBe(live.appearance.accent);
    expect(answers.look.radius).toBe(live.appearance.radius);
    expect(answers.look.panel).toBe(live.appearance.panel);
    expect(answers.look.hideOn).toEqual(live.appearance.hideOn);
    expect(answers.look.nudge).toEqual(live.appearance.nudge);
    expect(answers.look.replyDot).toBe(live.appearance.replyDot);
  });

  it("rebuilds the same document — an owner who changes one word keeps the rest", () => {
    const reopened = answersFromConfig(live, ORIGIN);
    expect(wizardSiteConfig(reopened, REF, "site-file")).toEqual(live);

    const renamed = { ...reopened, introName: "Qadira Tea Guide" };
    const next = wizardSiteConfig(renamed, REF, "site-file");
    expect(next.intro.name).toBe("Qadira Tea Guide");
    expect({ ...next, intro: live.intro }).toEqual(live);
  });

  it("keeps a persona at a path of the owner's own choosing, in the list where it was", () => {
    const own = wizardSiteConfig(filled({ personaPath: "/who-we-are.md" }), REF, "site-file");
    const answers = answersFromConfig(own, ORIGIN);
    expect(answers.personaPath).toBe("");
    expect(answers.knowledge).toEqual(["/who-we-are.md", "/faq.md"]);
    expect(wizardSiteConfig(answers, REF, "site-file")).toEqual(own);
  });

  it("survives the loader's own reader, which is the document that will actually be in force", () => {
    const { config } = validateSiteConfig(JSON.parse(JSON.stringify(live)));
    expect(wizardSiteConfig(answersFromConfig(config, ORIGIN), REF, "site-file")).toEqual(live);
  });

  it("re-derives the two answers the document does not carry", () => {
    expect(answersFromConfig(live, ORIGIN).brain).toBe("router");
    const noKey = wizardSiteConfig(filled({ linkPub: "" }), REF, "site-file");
    expect(answersFromConfig(noKey, ORIGIN).brain).toBe("local");
    expect(answersFromConfig(noKey, ORIGIN).carrier).toBe("site-file");
    expect(answersFromConfig(noKey, ORIGIN, { carrier: "snippet" }).carrier).toBe("snippet");
  });
});

/**
 * "LOOKS" — the face a site wears, and the one answer the app's own picker refuses to offer.
 *
 * The three levers (family, body, colour) collapse into ONE `AvatarChoice` in `looksAvatar`, and
 * that value is what the document carries; a screen that kept a fourth copy of it is how a review
 * reads back a face nobody will see.
 */
/**
 * The DOCUMENT half is `test/embed/site-config.test.ts`'s table and the MAPPING half is
 * `test/embed/chrome.test.ts`; what is pinned here is the wizard's own contract — that the screen
 * offers exactly the words the validator accepts, that the miniature moves when the answers do, and
 * that a round trip through the document loses none of it.
 */
describe("where it sits", () => {
  const LOOK = {
    position: "left-edge" as const,
    offset: { x: 0, y: 40 },
    launcher: "label" as const,
    size: "l" as const,
    theme: "dark" as const,
    accent: "#5cc8e8",
    radius: "square" as const,
    panel: "drawer" as const,
    hideOn: ["/checkout*"],
    nudge: { text: "Need a hand?", afterMs: 8000, once: "always" as const },
    replyDot: false,
  };

  it("writes the defaults every embed already wore when the owner touches nothing", () => {
    const config = wizardSiteConfig(filled(), REF, "site-file");
    expect(config.appearance.position).toBe("bottom-right");
    expect(config.appearance.offset).toEqual({ x: 16, y: 16 });
    expect(config.appearance.launcher).toBe("face-label");
    expect(config.appearance.size).toBe("m");
    expect(config.appearance.theme).toBe("auto");
    expect(config.appearance.radius).toBe("round");
    expect(config.appearance.panel).toBe("floating");
    expect(config.appearance.hideOn).toEqual([]);
    expect(config.appearance.replyDot).toBe(true);
    expect(config.appearance.accent).toBeUndefined();
    expect(config.appearance.nudge).toBeUndefined();
  });

  it("carries every answer into the document and back out of it, unchanged", () => {
    const config = wizardSiteConfig(filled({ look: LOOK }), REF, "site-file");
    expect(config.appearance).toMatchObject(LOOK);
    // Through the LOADER'S own reader, which is the document that will actually be in force.
    const { config: inForce } = validateSiteConfig(JSON.parse(JSON.stringify(config)));
    expect(wizardSiteConfig(answersFromConfig(inForce, ORIGIN), REF, "site-file")).toEqual(config);
  });

  it("drops a half-typed nudge on the way out, because a bubble with nothing to say is not one", () => {
    const config = wizardSiteConfig(
      filled({ look: { ...LOOK, nudge: { text: "   ", afterMs: 8000, once: "session" } } }),
      REF,
      "site-file",
    );
    expect(config.appearance.nudge).toBeUndefined();
  });

  it("offers exactly the words the validator accepts, in the validator's own order", () => {
    expect(positionRows().map((r) => r.id)).toEqual([...MINI_POSITIONS]);
    expect(launcherRows().map((r) => r.id)).toEqual([...MINI_LAUNCHERS]);
    expect(sizeRows().map((r) => r.id)).toEqual([...MINI_SIZES]);
    expect(themeRows().map((r) => r.id)).toEqual([...MINI_THEMES]);
    expect(radiusRows().map((r) => r.id)).toEqual([...MINI_RADII]);
    expect(panelRows().map((r) => r.id)).toEqual([...MINI_PANELS]);
    for (const row of [...positionRows(), ...launcherRows(), ...sizeRows(), ...themeRows(), ...radiusRows(), ...panelRows()]) {
      expect(row.label.trim(), row.id).not.toBe("");
    }
    // Only the positions carry an icon, and each one draws its own corner.
    expect(positionRows().every((r) => r.glyph?.startsWith("<svg"))).toBe(true);
    expect(new Set(positionRows().map((r) => r.glyph)).size).toBe(5);
    expect(sizeRows().every((r) => r.glyph === undefined)).toBe(true);
  });

  it("moves the block on the little page with the answers", () => {
    const at = (over: Partial<MiniLook>): Record<string, string> =>
      mockSpot({ ...defaultAppearance(), ...over });
    // A corner pins two sides; the centre pins one and pulls itself back by half its own width.
    expect(at({})).toMatchObject({ bottom: "5px", right: "5px" });
    expect(at({ position: "bottom-left", offset: { x: 96, y: 0 } })).toMatchObject({ bottom: "4px", left: "8px" });
    expect(at({ position: "bottom-center" })).toMatchObject({ left: "50%", marginLeft: "-22px" });
    expect(at({ position: "right-edge" })).toMatchObject({ right: "0px", top: "50%", width: "11px" });
    expect(at({ position: "left-edge" })).toMatchObject({ left: "0px", width: "11px" });
    // The size and the launcher change the block itself, and the corners change its corners.
    expect(at({ size: "s" }).height).toBe("12px");
    expect(at({ size: "l" }).height).toBe("17px");
    expect(at({ launcher: "face" })).toMatchObject({ width: "14px", height: "14px" });
    expect(at({ radius: "round" }).borderRadius).toBe("999px");
    expect(at({ radius: "square" }).borderRadius).toBe("1px");
    // Nothing of the previous answer survives: the caller clears cssText, so an old side must not
    // come back through this object either.
    expect(at({ position: "bottom-left" }).right).toBeUndefined();
  });

  it("reads itself back on the review in the words the segments used", () => {
    const config = wizardSiteConfig(filled({ look: LOOK }), REF, "site-file");
    const lines = summarise(filled({ look: LOOK }), REF);
    const line = (label: string): string => lines.find((l) => l.label === label)?.value ?? "";
    expect(line("Where it sits")).toBe("Left edge");
    expect(line("The launcher")).toBe("Word only · Large");
    expect(line("The panel")).toBe("Full height · Square · Dark");
    expect(line("Hidden on")).toBe("/checkout*");
    expect(line("A word before they ask")).toBe("Need a hand?");
    // Every one of them sends the owner back to the screen it was answered on.
    for (const label of ["Where it sits", "The launcher", "The panel", "Hidden on", "A word before they ask"]) {
      expect(lines.find((l) => l.label === label)?.step, label).toBe("looks");
    }
    expect(whereLines(config.appearance).where).toBe("Left edge");
    // And the empty answers read as sentences rather than as blanks.
    const bare = summarise(filled(), REF);
    expect(bare.find((l) => l.label === "Hidden on")?.value).toBe("nowhere — it is on every page");
    expect(bare.find((l) => l.label === "A word before they ask")?.value).toBe("none");
  });
});

describe("the Looks step", () => {
  it("writes the 00 pixel face by default, which is what every embed wore before it existed", () => {
    const config = wizardSiteConfig(filled(), REF, "site-file");
    expect(config.appearance.avatar).toEqual({ kind: "pixel", face: "00" });
    expect(config.appearance.launcherLabel).toBeUndefined();
  });

  it("turns the levers into one bloub, and writes no expression at all", () => {
    const config = wizardSiteConfig(
      filled({ looks: "bloub", looksShape: "pebble", looksColor: "turquoise" }),
      REF,
      "site-file",
    );
    // Three fields, not four: the mood picker is gone and `neutre` is not written down (choice.ts).
    expect(config.appearance.avatar).toEqual({ kind: "bloub", shape: "pebble", color: "turquoise" });
    expect([...LOOKS_COLOR_IDS]).toContain("turquoise");
  });

  /**
   * THE EIGHTEEN COLOURS are written out as literals in `wizard-model.ts` so that `m/setup.js` does
   * not import `catalog.ts` and, through it, a second copy of the ~50 KB vendored engine. This is the
   * whole justification for that duplication — and it is not academic: five of the twelve upstream
   * hexes in the old six-colour list were this app's accents rather than the engine's own, so the
   * swatch an owner pressed was not the colour their visitors got.
   */
  it("offers the same eighteen colours the app does, hex for hex", () => {
    const mine = looksColors();
    expect(mine.map((c) => c.hex)).toEqual(BLOUB_COLORS.map((c) => c.hex));
    expect(mine.map((c) => c.id)).toEqual(BLOUB_COLORS.map((c) => (c.from === "bloub" ? c.id : c.hex)));
    expect(mine.map((c) => c.id)).toEqual([...LOOKS_COLOR_IDS]);
    // Every one of them is a colour a stored face may carry.
    for (const c of mine) expect(isAvatarColor(c.id), c.id).toBe(true);
  });

  it("takes a colour of the owner's own, straight from the browser's picker", () => {
    const config = wizardSiteConfig(filled({ looks: "bloub", looksColor: "#112233" }), REF, "site-file");
    expect(config.appearance.avatar).toEqual({ kind: "bloub", shape: "circle", color: "#112233" });
    // And the loader's own reader keeps it, which is the half a site actually runs on.
    const { config: read, notes } = validateSiteConfig(JSON.parse(JSON.stringify(config)));
    expect(read.appearance.avatar).toEqual(config.appearance.avatar);
    expect(notes).toEqual([]);
    expect(answersFromConfig(read, ORIGIN).looksColor).toBe("#112233");
  });

  it("names each of the five pixel drawings, and re-opens the row on the one in force", () => {
    for (const face of ["00", "cat", "robot", "ghost", "heart"] as const) {
      const config = wizardSiteConfig(filled({ looks: "pixel", looksFace: face }), REF, "site-file");
      expect(config.appearance.avatar, face).toEqual({ kind: "pixel", face });
      expect(answersFromConfig(config, ORIGIN).looksFace, face).toBe(face);
    }
  });

  it("says no face at all, which only this surface may say", () => {
    const config = wizardSiteConfig(filled({ looks: "none" }), REF, "site-file");
    expect(config.appearance.avatar).toEqual({ kind: "none" });
  });

  it("keeps a pixel face the document already carried, as the row's own picture entry", () => {
    // A site.json written by hand, or copied out of an agent that came off a Mac wearing a drawing.
    // Opening the gear and pressing Done must not replace it: the row re-opens ON the picture entry,
    // which is the only one that can carry a custom face, and arrowing off it is what leaves it.
    const custom = { kind: "pixel" as const, face: "custom" as const, rows: Array(8).fill("aa..aa.."), colors: { a: "#4ade9b" } };
    const answers = filled({ looks: "picture", avatar: custom });
    expect(looksAvatar(answers)).toEqual(custom);
    const config = wizardSiteConfig(answers, REF, "site-file");
    expect(config.appearance.avatar).toEqual(custom);
    const reopened = answersFromConfig(config, ORIGIN);
    expect(reopened.looks).toBe("picture");
    expect(wizardSiteConfig(reopened, REF, "site-file").appearance.avatar).toEqual(custom);
    // And arrowing onto a named drawing is what replaces it — nothing keeps a fourth copy.
    expect(looksAvatar({ ...answers, looks: "pixel", looksFace: "cat" })).toEqual({ kind: "pixel", face: "cat" });
  });

  it("carries the launcher's own label, trimmed and capped", () => {
    const config = wizardSiteConfig(filled({ launcherLabel: "  Ask us  " }), REF, "site-file");
    expect(config.appearance.launcherLabel).toBe("Ask us");
    const long = wizardSiteConfig(filled({ launcherLabel: "x".repeat(80) }), REF, "site-file");
    expect(long.appearance.launcherLabel).toHaveLength(32);
  });

  it("refuses a label the document would silently cut", () => {
    expect(validateStep("looks", filled({ launcherLabel: "Ask us" }))).toBeNull();
    expect(validateStep("looks", filled({ launcherLabel: "x".repeat(40) }))).toContain("longer than");
  });

  it("round-trips every family through the document and back", () => {
    for (const answers of [
      filled(),
      filled({ looks: "none" }),
      filled({ looks: "bloub", looksShape: "hexagon", looksColor: "rose", launcherLabel: "Ask us" }),
    ]) {
      const config = wizardSiteConfig(answers, REF, "site-file");
      // Through the LOADER's own reader, which is the document that will be in force on the site.
      const { config: read } = validateSiteConfig(JSON.parse(JSON.stringify(config)));
      expect(read.appearance).toEqual(config.appearance);
      const reopened = answersFromConfig(read, ORIGIN);
      expect(reopened.looks).toBe(answers.looks);
      expect(wizardSiteConfig(reopened, REF, "site-file")).toEqual(config);
    }
  });

  it("re-opens a bloub on its own body and colour, and anything else on the defaults", () => {
    const bloub = wizardSiteConfig(filled({ looks: "bloub", looksShape: "cloud", looksColor: "violet" }), REF, "site-file");
    const back = answersFromConfig(bloub, ORIGIN);
    expect([back.looks, back.looksShape, back.looksColor]).toEqual(["bloub", "cloud", "violet"]);

    const none = answersFromConfig(wizardSiteConfig(filled({ looks: "none" }), REF, "site-file"), ORIGIN);
    // The levers are still somewhere sensible, so switching to bloub on the re-opened screen works.
    expect([none.looks, none.looksShape, none.looksColor]).toEqual(["none", "circle", LOOKS_COLOR_IDS[0]]);
  });

  it("reads the face and the label back on the review, pointing at the screen that set them", () => {
    const lines = summarise(filled({ looks: "bloub", looksShape: "droplet", looksColor: "bleu", launcherLabel: "Ask us" }), REF);
    const by = Object.fromEntries(lines.map((l) => [l.label, l]));
    expect(by["Face"]!.value).toContain("droplet");
    expect(by["Face"]!.value).toContain("blue");
    expect(by["Face"]!.step).toBe("looks");
    expect(by["Launcher label"]!.value).toBe("Ask us");

    const bare = Object.fromEntries(summarise(filled(), REF).map((l) => [l.label, l.value]));
    expect(bare["Face"]).toContain("00");
    // No label of its own: the pill says what the panel is called.
    expect(bare["Launcher label"]).toBe("The Acme guide");

    const none = Object.fromEntries(summarise(filled({ looks: "none" }), REF).map((l) => [l.label, l.value]));
    expect(none["Face"]).toContain("None");
  });
});

describe("the switch under Monitoring (2026-09-28, tools.reassure: the bubble and the team's email, one switch)", () => {
  it("is the reassurance alone, and its line says the team is emailed once a workspace is linked", () => {
    const rows = monitoringToolRows();
    // The retired `tools.errorEmail` has no row.
    expect(rows.map((r) => r.key)).toEqual(["reassure"]);
    expect(rows[0]!.label).toBe("Reassure after a server error");
    // The console's line, adapted: a 00 Mini site not linked to a workspace has nobody to write to yet.
    expect(rows[0]!.line).toBe(
      "When a request to your site fails with a server error (5xx) or one of its scripts crashes, the chat tells the visitor, who can add a note, and we email your team once this site is linked to an Overblast workspace. Needs Monitoring on.",
    );
    expect(monitoringOffReason()).toBe("Off while Monitoring is off. Turn Monitoring on to use it.");
  });

  it("is drawn right after the Monitoring row, disabled with the reason while it is off", () => {
    const setup = readFileSync(new URL("../../embed/src/panel/setup.ts", import.meta.url), "utf8");
    expect(setup).toContain('if (row.key === "telemetry") list.append(...monitoringToolSwitches());');
    expect(setup).toContain("button.disabled = !answers.capabilities.telemetry;");
    expect(setup).toContain("why.hidden = answers.capabilities.telemetry;");
  });

  it("the review says what happens after a server error", () => {
    const on = { ...DEFAULT_CAPABILITIES, telemetry: true };
    expect(afterErrorLine({ capabilities: { ...DEFAULT_CAPABILITIES, telemetry: false }, tools: { ...DEFAULT_TOOLS } })).toBe("nothing — Monitoring is off");
    expect(afterErrorLine({ capabilities: on, tools: { ...DEFAULT_TOOLS } })).toBe("the chat reassures the visitor");
    expect(afterErrorLine({ capabilities: on, tools: { ...DEFAULT_TOOLS, reassure: false } })).toBe("nothing");
    const line = summarise(filled({ capabilities: on }), REF).find((l) => l.label === "After a server error")!;
    expect(line).toEqual({ label: "After a server error", value: "the chat reassures the visitor", step: "capabilities" });
  });

  it("writes no tools block at the defaults, and the whole block when one differs", () => {
    expect(wizardSiteConfig(filled(), REF, "site-file").tools).toBeUndefined();
    const off = wizardSiteConfig(filled({ tools: { ...DEFAULT_TOOLS, reassure: false } }), REF, "site-file");
    expect(off.tools).toEqual({ crawl: true, localAi: true, fill: false, reassure: false });
    // The loader reads it back as written.
    expect(validateSiteConfig(JSON.parse(JSON.stringify(off))).config.tools).toEqual(off.tools);
  });

  it("carries the tools it does not draw through a re-open, so a re-save never turns one off", () => {
    const doc = validateSiteConfig({ tools: { fill: true, crawl: false } }).config;
    const answers = answersFromConfig(doc, ORIGIN);
    expect(answers.tools).toEqual({ crawl: false, localAi: true, fill: true, reassure: true });
    expect(wizardSiteConfig(answers, REF, "site-file").tools).toEqual({ crawl: false, localAi: true, fill: true, reassure: true });
  });

  it("never writes the retired tools.errorEmail back, and an old one turns nothing off", () => {
    const doc = validateSiteConfig({ tools: { errorEmail: false, fill: true } }).config;
    expect("errorEmail" in (doc.tools ?? {})).toBe(false);
    const answers = answersFromConfig(doc, ORIGIN);
    expect(answers.tools.reassure).toBe(true);
    expect(wizardSiteConfig(answers, REF, "site-file").tools).toEqual({ crawl: true, localAi: true, fill: true, reassure: true });
  });
});
