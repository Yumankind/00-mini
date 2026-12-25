/**
 * TYPING IN THE CHAT, FROM THE FIRST MOMENT.
 *
 *   · A panel left open opens itself while it is being built, so nothing its open reads may be declared later.
 *   · A key pressed in the chat never reaches the page's own shortcuts.
 *   · What is typed while the chat connects is kept, and what is sent then goes when it is ready.
 *   · The send button is a magnifier only when the site search is what answers.
 */
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { createConnection } from "../../embed/src/registry/connection.js";

const read = (rel: string): string => readFileSync(new URL(`../../embed/src/${rel}`, import.meta.url), "utf8");
const loader = read("loader.ts");
const panel = read("panel/panel.ts");

describe("a page loaded with the chat open", () => {
  it("everything `onOpenChange` reads is declared before the panel is built, because the panel opens itself there", () => {
    const built = loader.indexOf("const handle = build();");
    const from = loader.indexOf("      onOpenChange: (open) => {");
    const body = loader.slice(from, loader.indexOf("\n      },", from));
    expect(built).toBeGreaterThan(0);
    expect(body).toContain("startersDue");
    // Only what runs in the closed-page case is asked of: a function called behind a flag that is false then is not.
    const guarded = new Set(["openStarters"]);
    const used = new Set([...body.replace(/\/\/.*$/gm, "").matchAll(/(?<![.\w])[a-zA-Z_]\w*/g)].map((m) => m[0]!));
    const late: string[] = [];
    for (const m of loader.matchAll(/^  (?:let|const) (\w+)/gm)) {
      if (m.index! > built && used.has(m[1]!) && !guarded.has(m[1]!)) late.push(m[1]!);
    }
    expect(late).toEqual([]);
    expect(loader.indexOf("  let startersDue = false;")).toBeLessThan(built);
    expect(loader.match(/let startersDue/g)).toHaveLength(1);
  });
});

describe("a key pressed in the chat", () => {
  /** The rule as the panel holds it, run on a plain EventTarget. */
  const stops = (over: Partial<KeyboardEvent>): boolean => {
    const at = panel.indexOf('for (const type of ["keydown", "keypress", "keyup"]) {');
    const js = panel.slice(at, panel.indexOf("\n  }\n", at) + 4).replace(" as KeyboardEvent", "");
    let stopped = false;
    const root = { on: {} as Record<string, (e: unknown) => void>, addEventListener(t: string, f: (e: unknown) => void) { this.on[t] = f; } };
    new Function("deps", js)({ shadow: root });
    expect(Object.keys(root.on)).toEqual(["keydown", "keypress", "keyup"]);
    root.on.keydown!({ metaKey: false, ctrlKey: false, altKey: false, ...over, stopPropagation: () => (stopped = true) });
    return stopped;
  };

  it("never leaves it: letters, digits, signs, Enter, Escape and the arrows", () => {
    for (const key of [..."abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789?/[].,;:!' ", "Enter", "Escape", "ArrowUp", "ArrowDown", "Backspace", "Tab"]) {
      expect(stops({ key }), key).toBe(true);
    }
  });

  it("⌘ and Ctrl combinations still reach the page; AltGr, which types a character, does not", () => {
    expect(stops({ key: "k", metaKey: true })).toBe(false);
    expect(stops({ key: "k", ctrlKey: true })).toBe(false);
    expect(stops({ key: "@", ctrlKey: true, altKey: true })).toBe(true);
  });

  it("is stopped on the root itself, after everything in the chat has heard it", () => {
    expect(panel.indexOf('key === "Escape" && sheet.hidden) setOpen(false)')).toBeLessThan(panel.indexOf('["keydown", "keypress", "keyup"]'));
  });
});

describe("typing while the chat connects", () => {
  const hold = panel.slice(panel.indexOf("const hold = "), panel.indexOf("const setOpen = "));
  const ask = panel.slice(panel.indexOf("const ask = async"), panel.indexOf("const feedbackOn"));

  it("the box is never disabled, and nothing takes the cursor again when the chat is ready", () => {
    expect(panel).not.toMatch(/input\.disabled\s*=/);
    expect(hold).not.toContain("disabled");
    expect(hold).not.toContain("focus()");
  });

  it("a line sent before the chat is ready is drawn at once, then waits for it", () => {
    expect(ask).toMatch(/say\("me", question\)[\s\S]*if \(!loaded\) \{\s*reveal\(\);\s*await firstOpen;\s*\}/);
    expect(ask.indexOf("await firstOpen")).toBeLessThan(ask.indexOf("heldForConnection(conn)"));
  });

  it("after a failure the next question tries the connection again, and waits for that", () => {
    expect(ask).toContain('if (conn?.state() === "failed") conn.retry();');
    // Retry says "connecting" in the same task, or the question would not be held for it.
    const read = loader.slice(loader.indexOf("const refreshCard = "), loader.indexOf("// ── the linked Overblast workspace"));
    expect(read.indexOf('connection.set("connecting")')).toBeLessThan(read.indexOf("registry.getApp(appId)"));
    const c = createConnection(() => c.set("connecting"));
    c.set("failed", "No.");
    c.retry();
    expect(c.state()).toBe("connecting");
  });
});

describe("the send button", () => {
  it("is an arrow while the chat loads, connects, answers or is about to try again; the magnifier is the site search's", () => {
    expect(panel).toContain("composerButton(stopRun !== null, loaded && !asking());");
    expect(panel).toContain('const asking = (): boolean => !!brain || /^(connecting|failed)$/.test(conn?.state() ?? "");');
  });

  it("a site with no workspace stops connecting when its card says so, and is a search again", () => {
    expect(loader).toMatch(/if \(!workspaceWanted\(overblast, capabilities\)\) \{[\s\S]{0,160}if \(connection\.state\(\) === "connecting"\) connection\.set\("idle"\);\s*return workspaceSettled\(\);/);
    // The background registration never settles a state the card's read owns.
    expect(loader).toContain('if (!fresh || reading || workspaceOpened || connection.state() !== "connecting") return;');
  });
});

describe("a chat closed while its agent answers", () => {
  it("is remembered closed: the end of an answer never says it is open", () => {
    const ask = panel.slice(panel.indexOf("const ask = async"), panel.indexOf("const feedbackOn"));
    expect(ask).toContain("if (!left) park(deps.ref, { open, transcript });");
    expect(ask).not.toContain("open: true");
  });
});

describe("a page's own words on the snippet", () => {
  it("data-title names the chat and data-pointer=off leaves the pointer out; without them nothing changes", () => {
    expect(loader).toContain('const pageTitle = script.getAttribute("data-title")?.trim().slice(0, 60);');
    expect(loader).toContain("if (pageTitle) config = { ...config, intro: { ...config.intro, name: pageTitle } };");
    expect(loader).toContain('noPointer: script.getAttribute("data-pointer") === "off",');
    expect(panel).toContain("pointBtn.hidden = !!deps.noPointer || !feedbackOn();");
  });
});
