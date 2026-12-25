/**
 *   · the row above the composer (`chat/connection-view.ts`, in `m/chat.js`), drawn against a fake document;
 *   · the send held while connecting and delivered when it settles (`panel/send-state.ts`, in `e.js`);
 *   · the failure said as a transcript line only when the module that draws the row never loaded;
 *   · and the loader's side of the bargain: a panel that has `connection()` gets no transcript note.
 */
import { readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it, vi } from "vitest";
import { bindConnection, connectionView, type RowDoc } from "../../embed/src/chat/connection-view.js";
import { heldForConnection, sayFailureWithoutRow } from "../../embed/src/panel/send-state.js";
import { createConnection } from "../../embed/src/registry/connection.js";

class FakeEl {
  className = "";
  textContent: string | null = null;
  hidden = false;
  type = "";
  children: FakeEl[] = [];
  attrs: Record<string, string> = {};
  listeners: Record<string, Array<() => void>> = {};
  placedBefore: FakeEl | null = null;
  constructor(readonly tagName: string) {}
  append(...nodes: FakeEl[]): void {
    this.children.push(...nodes);
  }
  before(node: FakeEl): void {
    node.placedBefore = this;
  }
  setAttribute(k: string, v: string): void {
    this.attrs[k] = v;
  }
  toggleAttribute(k: string, on: boolean): void {
    if (on) this.attrs[k] = "";
    else delete this.attrs[k];
  }
  addEventListener(type: string, fn: () => void): void {
    (this.listeners[type] ??= []).push(fn);
  }
  click(): void {
    for (const fn of this.listeners.click ?? []) fn();
  }
}

function drawn() {
  const made: FakeEl[] = [];
  const doc: RowDoc = {
    createElement: (tag: string) => {
      const node = new FakeEl(tag);
      made.push(node);
      return node as unknown as HTMLElement;
    },
  };
  const composer = new FakeEl("form");
  const retried = vi.fn();
  const c = createConnection(retried);
  bindConnection(doc, composer as unknown as Element, c);
  const row = made[0]!;
  const [words, button] = row.children as [FakeEl, FakeEl];
  return { c, row, words, button, retried, composer };
}

describe("the row above the composer", () => {
  it("is drawn before the composer, and hidden while there is nothing to say", () => {
    const { row, composer } = drawn();
    expect(row.placedBefore).toBe(composer);
    expect(row.attrs.role).toBe("status");
    expect(row.hidden).toBe(true);
  });

  it("says Connecting securely… while connecting, with the thinking shimmer and no button", () => {
    const { c, row, words, button } = drawn();
    c.set("connecting");
    expect(row.hidden).toBe(false);
    expect(words.textContent).toBe("Connecting securely…");
    expect("data-busy" in row.attrs).toBe(true);
    expect(button.hidden).toBe(true);
  });

  it("says the loader's one sentence on failure, with Retry that calls retry()", () => {
    const { c, row, words, button, retried } = drawn();
    c.set("failed", "That did not go through. Try again.");
    expect(row.hidden).toBe(false);
    expect(words.textContent).toBe("That did not go through. Try again.");
    expect(button.hidden).toBe(false);
    expect(button.textContent).toBe("Retry");
    expect("data-busy" in row.attrs).toBe(false);
    button.click();
    expect(retried).toHaveBeenCalledTimes(1);
  });

  it("clears the failure on the next connecting, and goes on ready", () => {
    const { c, row, words, button } = drawn();
    c.set("failed", "Nope.");
    c.set("connecting");
    expect(words.textContent).toBe("Connecting securely…");
    expect(button.hidden).toBe(true);
    c.set("ready");
    expect(row.hidden).toBe(true);
  });

  it("never draws an empty failure", () => {
    expect(connectionView("failed", null)!.text).toBe("That did not go through. Try again.");
    expect(connectionView("idle", null)).toBeNull();
    expect(connectionView("ready", null)).toBeNull();
  });
});

describe("a send while connecting", () => {
  it("goes at once when nothing is in flight", () => {
    expect(heldForConnection(null)).toBeNull();
    expect(heldForConnection(createConnection(() => {}))).toBeNull();
  });

  it("is held, and delivered when the connection is ready", async () => {
    const c = createConnection(() => {});
    c.set("connecting");
    const sent: string[] = [];
    const ask = async (q: string) => {
      await heldForConnection(c);
      sent.push(q);
    };
    const pending = ask("Do you have a table for two?");
    await Promise.resolve();
    expect(sent).toEqual([]);
    c.set("ready");
    await pending;
    expect(sent).toEqual(["Do you have a table for two?"]);
  });

  it("is delivered on a failure too, never dropped (the panel answers with the brain it has)", async () => {
    const c = createConnection(() => {});
    c.set("connecting");
    const held = heldForConnection(c)!;
    c.set("failed", "No.");
    await expect(held).resolves.toBe(false);
  });
});

describe("the failure as a transcript line", () => {
  it("is said only when the module that draws the row never loaded", () => {
    const c = createConnection(() => {});
    const said: string[] = [];
    let missing = false;
    sayFailureWithoutRow(c, () => missing, (text) => said.push(text));
    c.set("failed", "Could not connect.");
    expect(said).toEqual([]);
    missing = true;
    c.set("connecting");
    c.set("failed", "Could not connect.");
    expect(said).toEqual(["Could not connect."]);
  });

  it("is the loader's, skipped for a panel that has connection() — which the embed's panel has", () => {
    const here = dirname(fileURLToPath(import.meta.url));
    const loader = readFileSync(resolve(here, "../../embed/src/loader.ts"), "utf8");
    const panel = readFileSync(resolve(here, "../../embed/src/panel/panel.ts"), "utf8");
    expect(loader).toContain("connectionDrawn = typeof drawsConnection === \"function\";");
    expect(loader).toContain("if (!connectionDrawn) panel?.useBrain(fallbackBrain(), said);");
    expect(panel).toMatch(/connection\?\(c: Connection\): void;/);
    expect(panel).toMatch(/\n    connection: \(c\) => \{\n      conn = c;/);
    expect(panel).toContain("await Promise.race([heldForConnection(conn), new Promise((r) => setTimeout(r, HOLD_MS))]);");
  });
});
