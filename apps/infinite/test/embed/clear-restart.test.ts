/**
 * Before this, a clear emptied the device and left one status line in a blank panel: no greeting chips,
 * no local-AI card, no banner, and on a linked site the conversation came straight back from the worker's
 * history door on the next load. What is protected here:
 *
 *   · the worker's forget door is called after the local clear, only on a linked site with a registered
 *     device, and a door that refuses or throws never stops the local clear or its sentence;
 *   · the panel draws its intro from ONE function, at start and after a clear, and the clear empties the
 *     transcript (the confirmation is not remembered) so the empty panel really is empty again;
 *   · the loader hands the clear both brains of the visit, and the gate as the server half;
 *   · the chat module offers its banner again, before the chips, on the same terms as a first open.
 *
 * The panel has no DOM harness in this suite (node environment, no DOM library), so its wiring is pinned
 * in the source, as `panel-starters.test.ts` does; everything with no DOM in it is run for real.
 */

import { readFileSync } from "node:fs";
import { describe, expect, it, vi } from "vitest";
import { clearSiteMemory, forgetDoorOpen } from "../../embed/src/clear.js";
import { mountPromo } from "../../embed/src/chat/promo.js";

const src = (path: string): string => readFileSync(new URL(`../../${path}`, import.meta.url), "utf8");

function fakeIndex(): { size(): number; clearAll(): Promise<void>; cleared: boolean } {
  const it = {
    size: () => 3,
    async clearAll() {
      it.cleared = true;
    },
    cleared: false,
  };
  return it;
}

describe("the worker's history, forgotten after the local clear", () => {
  it("calls the forget door once, after everything on the device has gone", async () => {
    const order: string[] = [];
    const index = fakeIndex();
    const brain = { forget: vi.fn(async () => void order.push("brain")) };
    const server = { forgetVisitor: vi.fn(async () => void order.push("server")) };
    const cleared = await clearSiteMemory({ index, ref: "ia_x", brain, journey: { forget: () => void order.push("journey") }, server });
    expect(server.forgetVisitor).toHaveBeenCalledTimes(1);
    expect(order).toEqual(["brain", "journey", "server"]);
    expect(index.cleared).toBe(true);
    // The sentence names only what went from THIS device: the worker keeps the business's copy.
    expect(cleared.join(" ")).not.toMatch(/server|workspace|owner/i);
  });

  it("a door that refuses, rejects or throws still leaves the local clear done and said", async () => {
    for (const forgetVisitor of [
      async () => false,
      async () => {
        throw new Error("network down");
      },
      () => {
        throw new Error("module did not load");
      },
    ]) {
      const index = fakeIndex();
      const brain = { forget: vi.fn(async () => {}) };
      const cleared = await clearSiteMemory({ index, ref: "ia_x", brain, server: { forgetVisitor: forgetVisitor as () => Promise<unknown> } });
      expect(index.cleared).toBe(true);
      expect(brain.forget).toHaveBeenCalledTimes(1);
      expect(cleared).toHaveLength(2);
    }
  });

  it("does not wait for the worker: a door that never answers does not hold the restart", async () => {
    const never = new Promise<never>(() => {});
    const done = await Promise.race([
      clearSiteMemory({ index: fakeIndex(), ref: "ia_x", server: { forgetVisitor: () => never } }).then(() => "cleared"),
      new Promise((r) => setTimeout(() => r("held"), 50)),
    ]);
    expect(done).toBe("cleared");
  });

  it("is only asked for on a linked site whose worker serves the history, from a registered device", () => {
    const linked = { linked: true, visitor: true };
    expect(forgetDoorOpen(linked, "iad_one")).toBe(true);
    expect(forgetDoorOpen(linked, null)).toBe(false);
    expect(forgetDoorOpen(linked, "")).toBe(false);
    expect(forgetDoorOpen({ linked: false, visitor: false }, "iad_one")).toBe(false);
    // An older worker with no visitor door has no history door either, so nothing comes back to hide.
    expect(forgetDoorOpen({ linked: true, visitor: false }, "iad_one")).toBe(false);
  });

  it("the loader passes the gate only where the door is open, and both brains of the visit", () => {
    const loader = src("embed/src/loader.ts");
    const clear = loader.slice(loader.indexOf("clearMemory: () =>"), loader.indexOf("applyConfig: (next) =>"));
    expect(clear).toContain("server: forgetDoorOpen(overblast, registry.state().deviceId) ? registry : null,");
    expect(clear).toContain("for (const b of new Set([localBrain, workspaceBrain])) await b?.forget();");
    // The gate forwards to the lazy client; `e.js` carries one line of it.
    expect(src("embed/src/registry/gate.ts")).toContain("forgetVisitor: async () => !!(await (await reach())?.forgetVisitor()),");
  });
});

describe("the panel restarts: the intro, drawn by one function", () => {
  const panel = src("embed/src/panel/panel.ts");
  const intro = panel.slice(panel.indexOf("const drawIntro = ("), panel.indexOf("// ── the language, arriving after the panel was drawn"));
  // The footer's button and the About sheet's rows run the one function (`clearAll`).
  const handler = panel.slice(panel.indexOf("const clearAll = (after?: string): Promise<void> => {"), panel.indexOf("The owner's setup is a MODAL"));

  it("draws the chips, the local-AI card, the setup row and the chat module's part", () => {
    expect(intro).toContain("if (starterList.length && !resuming?.transcript.length) drawStarters(starterList);");
    expect(intro).toContain("if (offerCard) body.append(offerCard);");
    expect(intro).toContain('if (unset && !resuming) setupRow = say("status", t("No settings found for this site. The gear sets it up."));');
    expect(intro).toContain("chat?.intro?.();");
  });

  it("is the same function a first open calls, and the only place the intro is appended", () => {
    expect(panel).toContain("drawIntro(parked);");
    expect(panel.match(/drawIntro\(/g)).toHaveLength(3); // the first open, the clear, and a page the browser brings back with a newer conversation
    // The card is built, not appended, where it is made: only the intro puts it in the transcript.
    expect(panel.match(/body\.append\(offerCard\)/g)).toHaveLength(1);
    expect(panel).not.toContain("body.append(offer);");
  });

  it("after a clear: an empty transcript, a confirmation that is not remembered, then the intro", () => {
    const at = (s: string): number => handler.indexOf(s);
    // The confirmation is "Forget me"'s own sentence when that is what ran (`clearAll(after)`), the clear's otherwise.
    const said = 'say("status", after ?? clearedLine(cleared), false);';
    for (const s of ["transcript.length = 0;", "unsent.length = 0;", "body.replaceChildren();", said, "drawIntro();"]) {
      expect(at(s), s).toBeGreaterThan(-1);
    }
    expect(at("body.replaceChildren();")).toBeLessThan(at(said));
    expect(at(said)).toBeLessThan(at("drawIntro();"));
  });

  it("redraws the chips it last showed, including a page's own set", () => {
    expect(panel).toContain("let starterList = deps.config.intro.starters ?? [];");
    const draw = panel.slice(panel.indexOf("const drawStarters = ("), panel.indexOf("const drawStarters = (") + 200);
    expect(draw).toContain("starterList = questions;");
    const set = panel.slice(panel.indexOf("setStarters: (questions) => {"), panel.indexOf("useBrain: (next, note) => {"));
    expect(set).toContain("starterList = list;");
  });

  it("does not offer a local model again once one was downloaded", () => {
    const loaded = panel.slice(panel.indexOf("brain = loaded.brain;"), panel.indexOf("brain = loaded.brain;") + 400);
    expect(loaded).toContain("offerCard = null;");
  });
});

/** Enough of the DOM for `mountPromo`: children, classes, `before`, `querySelector` by class. */
class FakeNode {
  children: FakeNode[] = [];
  parent: FakeNode | null = null;
  className = "";
  textContent = "";
  innerHTML = "";
  href = "";
  target = "";
  rel = "";
  type = "";
  setAttribute(): void {}
  addEventListener(): void {}
  append(...nodes: FakeNode[]): void {
    for (const n of nodes) {
      n.parent = this;
      this.children.push(n);
    }
  }
  before(node: FakeNode): void {
    const p = this.parent!;
    node.parent = p;
    p.children.splice(p.children.indexOf(this), 0, node);
  }
  remove(): void {
    const p = this.parent;
    if (p) p.children.splice(p.children.indexOf(this), 1);
    this.parent = null;
  }
  querySelector(sel: string): FakeNode | null {
    const want = sel.replace(/^\./, "").split(".");
    return this.children.find((c) => want.every((w) => c.className.split(" ").includes(w))) ?? null;
  }
}

describe("the chat module's part of the intro: the banner on our sites", () => {
  it("is offered again after a clear, above the chips, as on a first open", () => {
    const body = new FakeNode();
    const doc = { createElement: () => new FakeNode() } as unknown as Document;
    const win = { location: { hostname: "overblast.app" }, localStorage: { getItem: () => null, setItem: () => {} } } as unknown as Window;
    // What `drawIntro` leaves after a clear: the confirmation, the chips, the local-AI card.
    for (const cls of ["mini-row status", "mini-starters", "mini-offer"]) {
      const n = new FakeNode();
      n.className = cls;
      body.append(n);
    }
    mountPromo({ doc, win, body: body as unknown as HTMLElement });
    expect(body.children.map((c) => c.className)).toEqual(["mini-row status", "mini-promo", "mini-starters", "mini-offer"]);
  });

  it("the module answers `intro` by removing any banner and mounting it again", () => {
    const mount = src("embed/src/chat/mount.ts");
    const intro = mount.slice(mount.indexOf("intro: () => {"), mount.indexOf("opened: () => sheet.opened(),"));
    expect(intro).toContain('host.body.querySelector(".mini-promo")?.remove();');
    expect(intro).toContain("mountPromo({ doc, win, body: host.body });");
  });
});
