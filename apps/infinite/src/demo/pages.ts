/**
 * STUDIO VELA'S OWN PAGES — the demo shop's route table, as data and as a pure function.
 *
 * WHY THE DEMO HAS REAL URLS AND NOT TABS. The companion's whole job is to follow somebody around a
 * WEBSITE: `page_open` moves them, the journey buffer records a `page` event per navigation, and two
 * of the three demo triggers are keyed on a path (`site-config.ts`). A shop whose sections were tabs
 * would produce one page event for the entire visit and the owner view would have nothing to draw —
 * the demo would be demonstrating a widget on a single-page app while claiming to demonstrate one on
 * a website.
 *
 * They are CLIENT-ROUTED all the same (`history.pushState`, `src/mini/nav.ts::goTo`), because there is
 * one screen behind them and reloading the whole app per page would throw away the fake registry's
 * memory — which is the visitor's own journey, and the thing the owner view is there to show. A real
 * shop's server would answer each of these with a document; `isDemoUrl` matching the prefix is what
 * makes ours answer them from here.
 *
 * ENGLISH: Studio Vela is a fictional business and this is its own marketing copy. The
 * product UI wrapped around it — the bar, the owner view, customise, install — is keyed.
 */

export type DemoPageId = "home" | "portfolio" | "sessions" | "about" | "faq" | "contact";

/**
 * THE DEMO'S TWO BUSINESSES (2026-09-25): Studio Vela at `/demo`, and Café Mira at `/demo/cafe`
 * (`cafe.ts`). One origin, two fictional websites, and the bar says which one is on screen.
 */
export type DemoBusiness = "vela" | "cafe";

/** Which business a URL belongs to. Anything under `/demo/cafe` is the café; the rest is the studio. */
export function businessOf(url: string): DemoBusiness {
  let path: string;
  try {
    path = new URL(url, "https://0-0.chat").pathname;
  } catch {
    return "vela";
  }
  return path === "/demo/cafe" || path.startsWith("/demo/cafe/") ? "cafe" : "vela";
}

export interface DemoRoute {
  id: DemoPageId;
  /** The full path, which is what the address bar, the journey and the triggers all see. */
  path: string;
  /** What the shop's own navigation calls it. */
  label: string;
}

export const DEMO_ROOT = "/demo";

/**
 * The order is the shop's navigation, left to right. `home` first because its path is the root and
 * `pageFor` walks this list longest-first — see below.
 */
export const DEMO_ROUTES: DemoRoute[] = [
  { id: "home", path: "/demo", label: "Studio" },
  { id: "portfolio", path: "/demo/portfolio", label: "Portfolio" },
  { id: "sessions", path: "/demo/sessions", label: "Sessions" },
  { id: "about", path: "/demo/about", label: "About" },
  { id: "faq", path: "/demo/faq", label: "FAQ" },
  { id: "contact", path: "/demo/contact", label: "Book" },
];

/**
 * WHICH PAGE A URL MEANS. Anything under `/demo` that is not one of the five children is the home
 * page rather than a 404 — a demo whose fictional shop could show somebody a not-found screen would
 * be demonstrating nothing and looking broken while it did it.
 *
 * The trailing slash is stripped the way `nav.ts` strips it, so `/demo/faq/` and `/demo/faq` are one
 * page and not two rows in the owner's journey.
 */
export function pageFor(url: string): DemoRoute {
  let path: string;
  try {
    path = new URL(url, "https://0-0.chat").pathname.replace(/\/+$/, "") || "/";
  } catch {
    return DEMO_ROUTES[0]!;
  }
  // The knowledge page is a DOCUMENT and not a screen: it exists so the crawler has the studio's
  // sittings and FAQ in the index (`knowledge.ts` argues why it has to). When the companion answers
  // from it and offers to open it, the reader should land on the page a person would have read —
  // which is the FAQ, in the shop's own nav, and not on the home page by way of the fallback below.
  if (path === "/demo/knowledge") return DEMO_ROUTES.find((route) => route.id === "faq") ?? DEMO_ROUTES[0]!;
  return DEMO_ROUTES.find((route) => route.path === path) ?? DEMO_ROUTES[0]!;
}

/** The sittings the shop sells. Read by the Sessions page, and by the FAQ's answer about prices. */
export const DEMO_SESSIONS: { name: string; length: string; price: string; includes: string }[] = [
  {
    name: "Portrait sitting",
    length: "60 minutes",
    price: "£180",
    includes: "One person, two backdrops, eight edited frames.",
  },
  {
    name: "Family sitting",
    length: "90 minutes",
    price: "£260",
    includes: "Up to six people, room to move, twelve edited frames.",
  },
  {
    name: "Headshots",
    length: "45 minutes",
    price: "£140",
    includes: "One setup, three looks, four edited frames, delivered in two days.",
  },
  {
    name: "Newborn",
    length: "two hours, unhurried",
    price: "£240",
    includes: "At your pace, at the studio or at home within the city.",
  },
];

export const DEMO_FAQ: { q: string; a: string }[] = [
  {
    q: "How far ahead should I book?",
    a: "Two to three weeks for a portrait or headshots, four for a family sitting in December.",
  },
  {
    q: "Do you do family sessions?",
    a: "Yes. Family sittings run 90 minutes, take up to six people, and come with twelve edited frames.",
  },
  {
    q: "What should we wear?",
    a: "Whatever you would wear on a good day. Plain beats patterned under studio light, and bring a second layer.",
  },
  {
    q: "Where is the studio?",
    a: "A first-floor room with north light, ten minutes from the station. Step-free access by the side door.",
  },
  {
    q: "When do we get the photographs?",
    a: "A gallery within five working days, the edited frames within ten. Headshots in two.",
  },
  {
    q: "Can we reschedule?",
    a: "Once, free, up to 48 hours before. After that half the fee holds the new date.",
  },
];
