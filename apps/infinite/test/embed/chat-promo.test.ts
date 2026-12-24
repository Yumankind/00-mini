/**
 * The "Add a chat like this to your website" banner (`embed/src/chat/promo.ts`, 2026-09-27): only on our
 * own sites, never on a customer's or in the console, before the starter questions, and quiet for thirty
 * days once dismissed.
 */
import { describe, expect, it } from "vitest";
import { PROMO_DISMISS_KEY, PROMO_QUIET_MS, mountPromo, promoDismissed, promoFor } from "../../embed/src/chat/promo.js";

describe("promoFor: our sites only", () => {
  it("sends the 00 family to the Mini, and Overblast and Yumankind to the website chat page", () => {
    for (const host of ["0-0.chat", "mini.0-0.chat", "o-o.chat", "www.o-0.chat", "0-o.chat"]) {
      expect(promoFor(host)?.href, host).toBe("https://mini.0-0.chat/");
    }
    for (const host of ["overblast.app", "www.overblast.app", "yumankind.com", "www.yumankind.com"]) {
      expect(promoFor(host)?.href, host).toBe("https://overblast.app/channels#webchat");
    }
  });

  it("is nothing on a customer's site, a look-alike, or the console", () => {
    for (const host of ["example.com", "acme-bakery.sites.deployd.network", "not0-0.chat", "0-0.chat.evil.com", "console.overblast.app", ""]) {
      expect(promoFor(host), host).toBeNull();
    }
  });
});

describe("promoDismissed", () => {
  const store = (v: string | null) => ({ getItem: (k: string) => (k === PROMO_DISMISS_KEY ? v : null) });
  it("is quiet for thirty days after the ✕, then shows again", () => {
    const now = 10 * PROMO_QUIET_MS;
    expect(promoDismissed(store(String(now - 1000)), now)).toBe(true);
    expect(promoDismissed(store(String(now - PROMO_QUIET_MS - 1)), now)).toBe(false);
    expect(promoDismissed(store(null), now)).toBe(false);
    expect(promoDismissed(null, now)).toBe(false);
    expect(promoDismissed({ getItem: () => { throw new Error("blocked"); } }, now)).toBe(false);
  });
});

/** The slice of the DOM `mountPromo` touches, enough to see where the banner lands. */
class FakeNode {
  children: FakeNode[] = [];
  parent: FakeNode | null = null;
  className = "";
  textContent = "";
  innerHTML = "";
  attrs: Record<string, string> = {};
  listeners: Record<string, () => void> = {};
  href = "";
  target = "";
  rel = "";
  type = "";
  constructor(public tag: string) {}
  setAttribute(k: string, v: string) { this.attrs[k] = v; }
  addEventListener(k: string, fn: () => void) { this.listeners[k] = fn; }
  append(...nodes: FakeNode[]) { for (const n of nodes) { n.parent = this; this.children.push(n); } }
  before(node: FakeNode) { const p = this.parent!; node.parent = p; p.children.splice(p.children.indexOf(this), 0, node); }
  remove() { const p = this.parent; if (p) p.children.splice(p.children.indexOf(this), 1); this.parent = null; }
  querySelector(sel: string): FakeNode | null {
    const attr = /^\[([\w-]+)\]$/.exec(sel)?.[1];
    if (attr) return this.children.find((c) => attr in c.attrs) ?? null;
    const want = sel.replace(/^\./, "").split(".");
    for (const c of this.children) {
      const classes = c.className.split(" ");
      if (want.every((w) => classes.includes(w))) return c;
    }
    return null;
  }
}

function setup(hostname: string, rows: string[] = ["mini-row them", "mini-starters"]) {
  const body = new FakeNode("div");
  for (const cls of rows) { const n = new FakeNode("div"); n.className = cls; body.append(n); }
  const store = new Map<string, string>();
  const doc = { createElement: (tag: string) => new FakeNode(tag) } as unknown as Document;
  const win = {
    location: { hostname },
    localStorage: { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => void store.set(k, v) },
  } as unknown as Window;
  return { body, doc, win, store };
}

describe("mountPromo", () => {
  it("lands just before the starter questions on our site", () => {
    const { body, doc, win } = setup("overblast.app");
    expect(mountPromo({ doc, win, body: body as unknown as HTMLElement })).not.toBeNull();
    expect(body.children.map((c) => c.className)).toEqual(["mini-row them", "mini-promo", "mini-starters"]);
  });

  it("goes at the end of the intro when there are no starters", () => {
    const { body, doc, win } = setup("0-0.chat", ["mini-row them"]);
    mountPromo({ doc, win, body: body as unknown as HTMLElement });
    expect(body.children.map((c) => c.className)).toEqual(["mini-row them", "mini-promo"]);
  });

  it("draws nothing on a customer's site, once something has been said, or after the ✕", () => {
    const customer = setup("example.com");
    expect(mountPromo({ doc: customer.doc, win: customer.win, body: customer.body as unknown as HTMLElement })).toBeNull();
    const talking = setup("overblast.app", ["mini-row them", "mini-row me"]);
    expect(mountPromo({ doc: talking.doc, win: talking.win, body: talking.body as unknown as HTMLElement })).toBeNull();

    const ours = setup("overblast.app");
    const box = mountPromo({ doc: ours.doc, win: ours.win, body: ours.body as unknown as HTMLElement }) as unknown as FakeNode;
    const shut = box.children.find((c) => c.className === "mini-promo-x")!;
    shut.listeners.click!();
    expect(ours.body.querySelector(".mini-promo")).toBeNull();
    expect(ours.store.get(PROMO_DISMISS_KEY)).toBeTruthy();
    expect(mountPromo({ doc: ours.doc, win: ours.win, body: ours.body as unknown as HTMLElement })).toBeNull();
  });

  it("draws nothing over a returning visitor's conversation (2026-10-15: history before the banner)", () => {
    const back = setup("0-0.chat", []);
    const row = new FakeNode("div");
    row.className = "mini-row them";
    row.setAttribute("data-history", "1");
    back.body.append(row);
    expect(mountPromo({ doc: back.doc, win: back.win, body: back.body as unknown as HTMLElement })).toBeNull();
  });
});
