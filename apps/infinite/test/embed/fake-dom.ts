/**
 * A FEW ELEMENTS, AND NO BROWSER (2026-10-15): enough of the DOM for the pieces that draw a handful of nodes into the
 * panel's shadow root (`panel/brand-wear.ts`, `report/nudge.ts`) to be run in node, the way this suite runs.
 * Selectors are the three shapes those files ask for: `.a.b`, `tag[attr]` and `[attr]`, searched depth first.
 */

type Listener = (event: { type: string }) => void;

/** The element `focus()` was last called on. */
export let focused: FakeEl | null = null;

export class FakeEl {
  children: FakeEl[] = [];
  parent: FakeEl | null = null;
  className = "";
  textContent: string | null = "";
  type = "";
  hidden = false;
  attrs: Record<string, string> = {};
  dataset: Record<string, string> = {};
  listeners: Record<string, Listener[]> = {};
  styleProps: Record<string, string> = {};
  style = {
    display: "",
    setProperty: (k: string, v: string) => void (this.styleProps[k] = v),
    removeProperty: (k: string) => void delete this.styleProps[k],
  };
  constructor(public tag: string) {}
  get isConnected(): boolean {
    let n: FakeEl | null = this;
    while (n.parent) n = n.parent;
    return n.tag === "#root";
  }
  setAttribute(k: string, v: string): void {
    this.attrs[k] = v;
  }
  getAttribute(k: string): string | null {
    return k in this.attrs ? this.attrs[k]! : null;
  }
  hasAttribute(k: string): boolean {
    return k in this.attrs;
  }
  removeAttribute(k: string): void {
    delete this.attrs[k];
  }
  addEventListener(type: string, fn: Listener): void {
    (this.listeners[type] ??= []).push(fn);
  }
  fire(type: string): void {
    for (const fn of this.listeners[type] ?? []) fn({ type });
  }
  append(...nodes: FakeEl[]): void {
    for (const n of nodes) {
      n.remove();
      n.parent = this;
      this.children.push(n);
    }
  }
  before(node: FakeEl): void {
    const p = this.parent!;
    node.remove();
    node.parent = p;
    p.children.splice(p.children.indexOf(this), 0, node);
  }
  focus(): void {
    focused = this;
  }
  replaceChildren(...nodes: FakeEl[]): void {
    for (const c of [...this.children]) c.remove();
    this.append(...nodes);
  }
  remove(): void {
    const p = this.parent;
    if (p) p.children.splice(p.children.indexOf(this), 1);
    this.parent = null;
  }
  matches(sel: string): boolean {
    const m = /^([a-z]*)(?:\[([\w-]+)\])?$/.exec(sel);
    if (m && (m[1] || m[2])) return (!m[1] || this.tag === m[1]) && (!m[2] || m[2] in this.attrs);
    const want = sel.replace(/^\./, "").split(".");
    const classes = this.className.split(" ");
    return want.every((w) => classes.includes(w));
  }
  querySelector<T = FakeEl>(sel: string): T | null {
    for (const c of this.children) {
      if (c.matches(sel)) return c as T;
      const deeper = c.querySelector<T>(sel);
      if (deeper) return deeper;
    }
    return null;
  }
}

/** `document.createElement`, for the code under test, and a root that counts as connected. */
export function installFakeDocument(): { root: FakeEl } {
  (globalThis as { document?: unknown }).document = { createElement: (tag: string) => new FakeEl(tag) };
  return { root: new FakeEl("#root") };
}

/** The panel's corner as `createPanel` builds it: `.mini` holding the panel and the launcher, in a root. */
export function fakeCorner(): { root: FakeEl; wrap: FakeEl; panel: FakeEl; launcher: FakeEl; tools: FakeEl } {
  const { root } = installFakeDocument();
  const wrap = new FakeEl("div");
  wrap.className = "mini";
  const panel = new FakeEl("div");
  panel.className = "mini-panel";
  const tools = new FakeEl("div");
  tools.className = "mini-tools";
  tools.hidden = true;
  panel.append(tools);
  const launcher = new FakeEl("button");
  launcher.className = "mini-launcher";
  wrap.append(panel, launcher);
  root.append(wrap);
  return { root, wrap, panel, launcher, tools };
}
