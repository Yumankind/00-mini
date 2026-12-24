/**
 * STUDIO VELA'S OWN `site.json` — the settings the companion on `/demo` runs under.
 *
 * ── HOW THE REF AND THE FILE PAIR, WHICH IS THE ONE THING TO UNDERSTAND HERE ───────────────────
 *
 * A site file is served at `/.well-known/infinite-agent.json` on the WEBSITE's origin, and the loader
 * fetches it once per open and caches it by ETag (`embed/src/loader.ts::loadSiteFile`). On `/demo` the
 * website's origin IS this app's origin — and a website has exactly ONE of that file.
 *
 * It used to be this one: the shop's settings shipped as an ordinary static asset at that path, which
 * was the road a real owner's own server uses and therefore the honest one to demonstrate. Since
 * 2026-09-18 the path belongs to THIS SITE's own agent (`public/.well-known/infinite-agent.json`
 * names the site owner's ref and link key, and the landing mounts that embed), so a shop reading it
 * would introduce itself as the product it is standing inside. The document is therefore this module,
 * and Studio Vela's own route serves it from memory (`site-file.ts`) — the road its knowledge file and
 * its sitemap already travel, for the same reason: on this origin the fiction has to serve the
 * fiction.
 *
 * It carries NO `ref`, deliberately. `resolveSiteConfig` ignores a site file whose `ref` names a
 * different app from the one the page loaded (`embed/src/site-config.ts`), and the ref on `/demo` is
 * THIS BROWSER's — minted in IndexedDB on first use, different for every reader, and unknowable to a
 * file checked into git. A file with no `ref` is not a weaker file: the field exists so that an owner
 * who pastes somebody else's snippet onto their site does not silently inherit their settings, and a
 * file that names no app makes no such claim. The pairing on `/demo` is therefore by ORIGIN alone,
 * which is what it always is for a single-agent website.
 *
 * ── WHAT IS TURNED ON, AND WHY EACH ONE ────────────────────────────────────────────────────────
 *
 * Everything the Websites story promises, so that the demo IS the story rather than a subset of it:
 * `search` and `navigate` and `highlight` (it answers from the shop's own pages and shows you where),
 * `messages` and `leads` (it can hand a visitor to a person), `feedback` (the pointer), `telemetry`
 * (the owner view has a journey to draw), `errorsToAgent` (the Break something link is answerable).
 * `documents` and `memory` stay OFF — nothing on a portrait studio's website needs the agent writing
 * files, and turning them on because they exist is exactly the habit the defaults argue against.
 *
 * And ONE `knowledge` file, which phase D added and `src/demo/knowledge.ts` argues at length: the
 * shop's six URLs are client-routed and answer with the app shell, so a level-0 crawl of them held
 * nothing and the first question found nothing to answer from.
 *
 * The three triggers are the plan's: a nudge on the sessions page after eight seconds, a wink on
 * the FAQ, and an offer of help when the page has thrown.
 */
import type { SiteConfig } from "../../embed/src/site-config.js";
import { CAFE_KNOWLEDGE_PATH, CAFE_NAME, CAFE_ROOT, CAFE_ROUTES } from "./cafe.js";

/** The demo shop's host, as every surface of the demo spells it. */
export const DEMO_SITE_NAME = "Studio Vela";

/**
 * 43 characters of base64url — the shape `LINK_PUB_RE` demands, and nobody's key. See the header:
 * the demo's registry verifies nothing, so this is a placeholder that keeps the document VALID rather
 * than a credential. A real site's copy of this field comes out of the app's install block.
 */
export const DEMO_LINK_PUB = "9pQmXvT2kR7wNcL4hJ8dYb3AeF6gZsU0iOoPrK1vMnE";

/**
 * The document, built fresh on every call.
 *
 * A FUNCTION AND NOT A CONST, the rule `defaultSiteConfig()` already follows and for the same reason:
 * the customise panel hands this to `validateSiteConfig` with its own `appearance` merged over it, and
 * a shared module-level object would be edited under every later reader.
 */
export function demoSiteConfig(): SiteConfig {
  return {
    version: 1,
    linkPub: DEMO_LINK_PUB,
    depth: 2,
    includes: ["/demo"],
    // The café lives under `/demo/cafe` on the same origin, and it is another business's website.
    excludes: ["/demo/cafe"],
    ttlDays: 7,
    doNotTouch: [],
    crawlAuthed: true,
    session: { kind: "none", cookies: [], storageKeys: [], logoutPaths: [] },
    intro: {
      name: DEMO_SITE_NAME,
      line: "Ask about sittings, prices, or how to book.",
      // The owner's own suggested questions, drawn as chips in the empty panel (2026-09-25).
      starters: ["Which sitting suits a family of five?", "How much are headshots?", "Where is the studio?"],
    },
    knowledge: ["/demo/knowledge.md"],
    language: "auto",
    capabilities: {
      search: true,
      navigate: true,
      highlight: true,
      messages: true,
      leads: true,
      feedback: true,
      telemetry: true,
      errorsToAgent: true,
      documents: false,
      memory: false,
      // The demo shop has no Overblast workspace of its own (§OB1's link is two owners agreeing),
      // so these two decide nothing here. Spelled out rather than spread, like every other answer in
      // this file: the demo is what a complete `site.json` looks like.
      workspace: true,
      tasks: true,
      // No pictures on the demo: nothing a visitor sends is kept.
      attachments: false,
    },
    appearance: {
      // A bloub, because the Faces scene promises one and a demo that shipped the default pixel mark
      // would be advertising a choice it had not made.
      avatar: { kind: "bloub", shape: "pebble", color: "#2c8f8a" },
      launcherLabel: "Ask us",
      position: "bottom-right",
      offset: { x: 16, y: 16 },
      launcher: "face-label",
      size: "m",
      theme: "auto",
      accent: "#2c8f8a",
      radius: "round",
      panel: "floating",
      hideOn: [],
      replyDot: true,
    },
    triggers: [
      {
        id: "sessions-nudge",
        when: { path: "/demo/sessions", afterMs: 8000, noChat: true },
        then: { say: "Family, newborn or headshots — I can tell you what each sitting includes." },
        once: "session",
      },
      {
        id: "faq-wink",
        when: { path: "/demo/faq" },
        then: { mood: { motion: "wink", forMs: 1600 } },
        once: "page",
      },
      {
        id: "error-help",
        when: { error: true },
        then: {
          open: true,
          say: "Something on this page just broke. Tell me what you were doing and I will pass it on.",
        },
        once: "session",
      },
    ],
  };
}

/**
 * CAFÉ MIRA'S DOCUMENT — the demo's second business (`cafe.ts`), in the same complete shape as Studio
 * Vela's, with its own name, knowledge file, suggested questions, launcher words and colour.
 */
export function cafeSiteConfig(): SiteConfig {
  const vela = demoSiteConfig();
  return {
    ...vela,
    linkPub: CAFE_LINK_PUB,
    includes: [CAFE_ROOT],
    excludes: [],
    intro: {
      name: CAFE_NAME,
      line: "Ask about the menu, what's vegan, or when we're open.",
      starters: ["What's vegan?", "What goes with a flat white?", "When are you open?"],
    },
    knowledge: [CAFE_KNOWLEDGE_PATH],
    appearance: {
      ...vela.appearance,
      avatar: { kind: "bloub", shape: "cloud", color: "#b4532a" },
      launcherLabel: "Ask the café",
      position: "bottom-left",
      accent: "#b4532a",
    },
    triggers: [
      {
        id: "menu-nudge",
        when: { path: CAFE_ROUTES[1]!.path, afterMs: 9000, noChat: true },
        then: { say: "Not sure what to pick? Tell me what you like and I'll point you to it." },
        once: "session",
      },
    ],
  };
}

/** A second placeholder key, for the same reason as `DEMO_LINK_PUB`: the café is nobody's registered site. */
export const CAFE_LINK_PUB = "Qm7vN2cXr8LkT4hW9pB3dZs6FjA0eYu5iOoPqK1gMnE";
