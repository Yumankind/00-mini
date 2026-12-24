/**
 * `page_open` used to be `location.assign()`: the page reloaded, the embed's JavaScript died with it and
 * the agent's turn ended half-way, with the visitor on the right page and nobody pointing at anything.
 * Most sites the embed sits on are single-page apps, and their routers can change the page without a
 * load, so this tries that first:
 *
 *   · `history.pushState(null, "", url)`, then a synthetic `popstate`. Vue Router (Nuxt, and so the
 *     Overblast console) and React Router both re-read `location` on popstate and draw the route; a
 *     `null` state is what Vue Router treats as a fresh entry and stamps with its own.
 *   · Then it WATCHES whether that drew anything: a MutationObserver on the body, until the DOM has
 *     changed and gone quiet for `quietMs`, or `maxMs` at the most.
 *   · MOVED when enough of the page was replaced (`minNodes`, counting each added or removed element
 *     with everything inside it, because a router swaps a whole subtree in one mutation), or when the
 *     title or the main heading changed (a route that reuses its component and changes only its text).
 *
 * Nothing drew (a classic multi-page site, or a router that ignores popstate, as some Next.js setups
 * do) answers `false`, and `page/dom-bridge.ts` falls back to a real load with `location.replace`,
 * because this already pushed the entry and `assign` would leave Back pointing at the same URL twice.
 *
 * WHY IT IS IN `m/chat.js` AND NOT `e.js`: `e.js` is at its byte budget, and a model turn can only
 * run on a panel that was opened, which is what fetches this module. Before it lands, and if it never
 * does, `page_open` is the old plain load, which the resume note (`panel/resume.ts`) now carries on from.
 *
 * The embed's own nodes are not the page changing: anything under `[data-infinite-agent]` (the shadow
 * host, the highlight layer) is ignored, so a ring being cleared never counts as a route drawing.
 */

export const IN_PLACE_QUIET_MS = 300;
export const IN_PLACE_MAX_MS = 2_500;
/**
 * Twenty elements in or out. A carousel's slide, a clock's text or a cookie banner fading in stays under
 * it inside 2.5 s; a route swapping its content in and the old content out is well over it.
 */
export const IN_PLACE_MIN_NODES = 20;

const OURS = "[data-infinite-agent]";

/** The slice of a node this reads. A test builds plain objects of this shape. */
interface NodeLike {
  nodeType: number;
  parentElement?: { closest?(s: string): unknown } | null;
  closest?(s: string): unknown;
  getElementsByTagName?(tag: string): { length: number };
}

interface RecordLike {
  type: string;
  target: NodeLike;
  addedNodes: ArrayLike<NodeLike>;
  removedNodes: ArrayLike<NodeLike>;
}

/** The slice of a browser this needs. */
export interface InPlaceWindow {
  history: { pushState(state: unknown, title: string, url?: string): void; state: unknown };
  dispatchEvent(event: unknown): unknown;
  PopStateEvent: new (type: string, init?: { state?: unknown }) => unknown;
  MutationObserver: new (cb: (records: RecordLike[]) => void) => {
    observe(target: unknown, options: Record<string, boolean>): void;
    disconnect(): void;
  };
  document: { body: unknown; title: string; querySelector(selector: string): { textContent: string | null } | null };
}

export interface InPlaceOptions {
  quietMs?: number;
  maxMs?: number;
  minNodes?: number;
}

const ours = (n: NodeLike): boolean => {
  const el = n.nodeType === 1 ? n : n.parentElement;
  return !!el?.closest?.(OURS);
};

/** An element counts with everything inside it; a text node counts once. */
const weigh = (n: NodeLike): number => (n.nodeType === 1 ? 1 + (n.getElementsByTagName?.("*").length ?? 0) : 1);

/**
 * Push `href`, tell the router, and answer whether the page visibly changed: `true` moved, `false`
 * pushed and nothing drew, `null` could not even push (and so left history as it was).
 */
export function navigateInPlace(win: InPlaceWindow, href: string, opts: InPlaceOptions = {}): Promise<boolean | null> {
  const quietMs = opts.quietMs ?? IN_PLACE_QUIET_MS;
  const maxMs = opts.maxMs ?? IN_PLACE_MAX_MS;
  const minNodes = opts.minNodes ?? IN_PLACE_MIN_NODES;
  const doc = win.document;
  const face = (): string => `${doc.title}\n${doc.querySelector("h1")?.textContent?.trim() ?? ""}`;
  const before = face();

  return new Promise((resolve) => {
    let weight = 0;
    let quiet: ReturnType<typeof setTimeout> | undefined;
    let cap: ReturnType<typeof setTimeout> | undefined;
    let observer: InstanceType<InPlaceWindow["MutationObserver"]> | undefined;
    const done = (): void => {
      clearTimeout(quiet);
      clearTimeout(cap);
      observer?.disconnect();
      resolve(weight >= minNodes || face() !== before);
    };
    try {
      observer = new win.MutationObserver((records) => {
        let seen = 0;
        for (const r of records) {
          if (ours(r.target)) continue;
          if (r.type === "characterData") seen++;
          for (const list of [r.addedNodes, r.removedNodes]) {
            for (let i = 0; i < list.length; i++) if (!ours(list[i]!)) seen += weigh(list[i]!);
          }
        }
        if (!seen) return;
        weight += seen;
        // Quiet is measured from the LAST change: a router that fetches and then draws in two bursts is
        // read after the second one.
        clearTimeout(quiet);
        quiet = setTimeout(done, quietMs);
      });
      observer.observe(doc.body, { childList: true, subtree: true, characterData: true });
      win.history.pushState(null, "", href);
    } catch {
      observer?.disconnect();
      resolve(null);
      return;
    }
    cap = setTimeout(done, maxMs);
    try {
      win.dispatchEvent(new win.PopStateEvent("popstate", { state: win.history.state }));
    } catch {
      /* the site's own listener threw; whether the page drew is still what decides */
    }
  });
}
