/**
 * WHAT THE LANDING PAGE SAYS — the copy and the section table, as data.
 *
 * WHY THE WORDS LIVE IN A MODULE. Two readers need them: the page draws them, and the agent floating
 * over the page is TOLD about them, so that "where do I set the vault?" can end with the page
 * scrolled to `#vault` rather than with a paragraph. A section list hand-written twice would drift,
 * and the drift would be an agent pointing at an anchor that no longer exists.
 *
 */

export interface LandingSection {
  /** The anchor, without the `#`. The agent scrolls to these. */
  id: string;
  /** The heading a person reads, and the name the agent uses for the place. */
  title: string;
  /** One line, for the agent's map of the page. */
  summary: string;
  /**
   * WHERE THE ROAD STOPS, when it stops short of what the band shows. Absent means the band is true
   * as written.
   *
   * Added in phase D's copy pass, because three of these bands were not. The owner's own view of a
   * visit, the journey and the lead all travel through the REGISTRY, and the registry is dark on this
   * deployment: `VITE_INFINITE_API_BASE` is unset in every build this repo makes, so the widget on a
   * stranger's site answers `not_connected` before it makes a call (`embed/src/registry/api-base.ts`,
   * and `features.ts`'s "Registration for extra power" row says the same thing in the same words).
   * Showing those three as though they shipped is the one thing DESIGN.md's voice rules out, and the
   * page that says it plainly is the page a reader believes about everything else.
   */
  footnote?: string;
}

/**
 * THE ONE HONEST LINE THE THREE REGISTRY BANDS CARRY. Written once: three bands making the same
 * admission in three slightly different sentences is three chances to soften it by accident.
 */
export const REGISTRY_FOOTNOTE =
  "Not switched on yet. Registration is dark on this deployment, so this is real on the demo and nowhere else.";

/**
 * The order of the page, and the agent's index of it.
 *
 * SINCE THE SPLIT THESE ARE THE WEBSITES STORY. The hero is the two
 * halves, and scrolling off it hands the page to the Websites half — so the bands below are that
 * half's story, told in order, and the last one is the Code half's single line back to `/app?tour`.
 * The Code half's own full story is the tour and `/features`, which is why none of it is here.
 *
 * The `summary` is not just the agent's note any more: it is the one sentence the band SHOWS under
 * its title. Two readers, one sentence, and no way for the page to promise something the agent's map
 * has never heard of.
 */
export const LANDING_SECTIONS: LandingSection[] = [
  { id: "corner", title: "It sits in the corner", summary: "A launcher on your own pages that opens into a conversation, and answers from the page it found the answer on." },
  { id: "guide", title: "It shows you, and it does the typing", summary: "Ask where something is and its face flies there, points and explains. Ask for help with a form and it fills it in, then leaves the button for you to press." },
  { id: "owner", title: "You see it, live", summary: "The same conversation in your own view, as it happens, with the visitor given a name and a face.", footnote: REGISTRY_FOOTNOTE },
  { id: "journey", title: "Every step, and what broke", summary: "Which pages they opened, what they clicked, how far they read — and the runtime error the page threw at them.", footnote: REGISTRY_FOOTNOTE },
  { id: "leads", title: "When it needs a person", summary: "It asks for a way to reach them rather than inventing an answer, and the lead arrives with the whole conversation attached.", footnote: REGISTRY_FOOTNOTE },
  { id: "faces", title: "It has a face, and moods", summary: "A pixel face, a bloub, a photo or an icon — sixteen expressions, and it reacts to how the conversation is going." },
  { id: "placement", title: "Put it where you like", summary: "Corner, size, drawer or bubble, light or dark, your colour and your words." },
  // Drawn by `ProvidersStrip.vue` rather than by the story's own band markup, because the same strip
  // is at the bottom of `/demo`'s Install slide-over — but the title and the sentence are HERE, like
  // every other band's, so the agent's map of the page and the words on it are the one list.
  { id: "anywhere", title: "Works with any website", summary: "One script tag, pasted once. No plugin, no build step." },
  { id: "install", title: "Paste one line", summary: "One script tag, minted here, ready to paste. No account, nothing to host, and nothing to pay." },
  // 2026-09-25: "never by us" read as "we never pay" to some readers and "we never charge" to others.
  // The sentence now says what happens, and nothing about who.
  { id: "free", title: "Free", summary: "Local brains cost nothing. A cloud brain is optional and billed by use." },
  // `#faq` closes the Websites story. It is the last band before the door back
  // to the Code half, because the questions on it are the ones a reader has after they have seen
  // everything and before they decide — and because an answer that follows the claim it qualifies
  // is an answer; one that precedes it is a warning.
  { id: "faq", title: "Questions", summary: "What it costs, where the data lives, which browsers, your own keys, and how it goes on your site." },
  { id: "code", title: "Building something?", summary: "00 Mini Code is the same agent in your tab: files, a terminal, Git, npm and a live preview." },
];

/**
 * THE PROMISE, AND WHO IT IS FOR (2026-09-25 redesign). The hero's visible `<h1>` and the one line
 * under it, said before either product is named, because a reader has to know what the family is
 * before they can choose a door. The promise is the sentence the split hero kept in a pill on its
 * seam; the lead names the two readers the two cards below are for.
 */
export const PROMISE = "An AI agent you don't install.";
export const PROMISE_LEAD = "It runs in a browser tab: yours when you are building, your visitors' when they have a question.";

/**
 * THE FREE SENTENCE, IN ONE PLACE.
 *
 * The plan ends BOTH halves of the hero on it, and the story has a band of its own for it. Three
 * places, one string: a promise about money written out three times is a promise that ends up
 * slightly different in one of them, and the one that drifts is the one somebody quotes back.
 */
export const FREE_LINE = ((): string => {
  const free = LANDING_SECTIONS.find((section) => section.id === "free")!;
  return `${free.title}. ${free.summary}`;
})();

/** `#code` — what shipped in the power shell. */
export const CODE_POINTS: { icon: string; title: string; body: string }[] = [
  {
    icon: "folder",
    title: "Files and an editor",
    body: "A real filesystem in the browser's own storage, a tree, and an editor with the agent writing beside you.",
  },
  {
    icon: "tools",
    title: "A terminal",
    body: "A shell with the commands built in — ls, cat, grep, sed, git — running on those same files, not on a server.",
  },
  {
    icon: "brain",
    title: "Node and npm",
    body: "node runs your script in a worker, and npm installs into the tab's own node_modules. No container, no machine.",
  },
  {
    icon: "world",
    title: "A live preview",
    body: "A dev server on a virtual port, served by the service worker, so the page you are building opens beside the chat.",
  },
  {
    icon: "refresh",
    title: "Git",
    body: "Init, status, diff, commit, branch — the history lives in the same storage as the files it belongs to.",
  },
  {
    icon: "sparkles",
    title: "One runtime",
    body: "The same agent loop 00 runs on a Mac, on a server and in a container. Here the host is a tab.",
  },
];

export interface ModelRow {
  name: string;
  size: string;
  role: string;
  licence: string;
  /** Under the Gemma Terms of Use rather than Apache-2.0 — linked, never summarised. */
  gemma?: boolean;
  vision?: boolean;
}

export const MODELS: ModelRow[] = [
  { name: "Gemma 4 E2B", size: "2.0 GB", role: "The default on a laptop. Text.", licence: "Apache-2.0" },
  { name: "Gemma 4 E4B", size: "3.0 GB", role: "Stronger, same machine. Text.", licence: "Apache-2.0" },
  { name: "Gemma 4 12B", size: "6.0 GB", role: "If you have the VRAM for it. Text.", licence: "Apache-2.0" },
  { name: "Gemma 3n E2B", size: "3.0 GB", role: "Sees pictures.", licence: "Gemma terms", gemma: true, vision: true },
  { name: "Gemma 3n E4B", size: "4.3 GB", role: "The same, larger.", licence: "Gemma terms", gemma: true, vision: true },
  { name: "Gemma 3 1B", size: "0.7 GB", role: "Small desktops and good phones.", licence: "Gemma terms", gemma: true },
  { name: "Gemma 3 270M", size: "0.25 GB", role: "Phones, and the embed's local AI.", licence: "Gemma terms", gemma: true },
];

export const GEMMA_TERMS_URL = "https://dl.0-0.chat/litert/GEMMA_TERMS.md";
export const GEMMA_NOTICE_URL = "https://dl.0-0.chat/litert/NOTICE.txt";
export const TERMS_URL = "https://0-0.chat/terms";
export const PRIVACY_URL = "https://0-0.chat/privacy";

/** `#embed` — the two halves of the promise to a site owner. */
export const EMBED_CAN = [
  "Know every page of your site, and which one answers the question.",
  "Search the words on those pages, not a summary of them.",
  "Open the right page, and carry on with the task once it is there.",
  "Fly its face to the button, point at it and say what it does.",
  "Fill in a form for the visitor, when you switch that on.",
  "Read the knowledge files you list — your FAQ, your persona.",
];

/**
 * WHAT IT WILL NOT DO. The first line changed on 2026-09-27, when form filling shipped: "never clicks,
 * fills or submits" stopped being true the day an owner can turn `tools.fill` on. What is still true
 * is the part a site owner is actually trusting — the press is always the visitor's, filling is the
 * owner's choice and off by default, and the fields a stranger must never type into are refused by
 * name (`embed/src/tools/page-fill.ts`).
 */
export const EMBED_CANNOT = [
  "It never clicks or submits anything: the visitor presses the button. It fills in a form only if you allow it, and never a password, a one-time code or payment details.",
  "It reads your origin only, with plain GETs, and never follows a link off your site.",
  "It has no vault and holds no secrets — an embedded agent has nothing worth stealing.",
  "What it reads stays in the visitor's browser. Not uploaded, not to us, not to you.",
];

export interface FaqItem {
  q: string;
  a: string;
  /**
   * Where the answer sends a reader who wants to do the thing rather than read about it. A `#hash`
   * is one of this page's own bands and `landing-sections.test.ts` holds it to `LANDING_SECTIONS` —
   * an answer pointing at an anchor no band carries is as broken as one pointing at a 404.
   */
  links?: { href: string; label: string }[];
}

/**
 * THREE OF THE SIX OLD ANSWERS SURVIVED, BECAUSE THEY WERE STILL TRUE — where the agent lives (now
 * inside "where does my data live"), what a hosted brain costs, and the browser row. The rest were
 * written for a page that was one product, and the page is two: a reader on this half is a SITE
 * OWNER, so the questions that earn their place are the ones about somebody else's visitors, their
 * law and their CMS. What was dropped was not deleted — "what if I clear my browser data" and "can
 * I leave" are the Code half's questions and live on `/features`.
 *
 * EVERY ANSWER IS CHECKED AGAINST THE CODE IT DESCRIBES, not against the pitch: the privacy one
 * against `embed/src/journey/consent.ts` (which is stricter than the law asks and says so in its own
 * header), the browsers one against the WebGPU row in `features.ts`, the companion one against
 * `companion/client.ts`'s six words.
 */
export const FAQ: FaqItem[] = [
  {
    q: "Is it really free?",
    a: "Yes. Nothing to install, no account, nothing to host. A brain on your own device costs you the download and then nothing at all. A cloud brain is optional and billed by use.",
    links: [{ href: "#free", label: "What free means here" }],
  },
  {
    q: "Where does my data live?",
    a: "In the browser it is running in — the agent's files, its sessions and its memory are in that browser's own storage, and a different browser is a different agent. Nothing leaves unless you send it. On a website, the companion in the corner reads your pages and answers from them with nothing going anywhere; only a registered site sends the conversation on, to your own inbox.",
    links: [{ href: "#owner", label: "The owner's view" }],
  },
  {
    q: "Does it work offline?",
    a: "The app does, once it has been opened: it installs itself, its files are local and a model on your device answers with no network at all. A hosted brain needs the network, and the composer says which one is answering. The companion on a website needs your pages, which the visitor's browser already has.",
  },
  {
    q: "Which browsers?",
    a: "The app wants a current desktop browser — Chromium (Chrome, Edge, Arc, Brave) or Safari — and a local brain wants WebGPU on top of that; without WebGPU the app still runs, says so, and a hosted brain answers instead. The companion on your website is far smaller and runs on any modern browser, desktop or phone.",
  },
  {
    q: "Can I bring my own keys?",
    a: "Yes. OpenAI, Anthropic, Google, OpenRouter and the rest: the key is sealed in this browser's vault, the tools spend it without seeing it, and it is never sent anywhere but to the provider it belongs to.",
    links: [{ href: "/features", label: "Every feature, one line each" }],
  },
  {
    q: "How do I install it on my website?",
    a: "One script tag, pasted once, anywhere before the end of the page. There is no plugin, no build step and no account — the tag on this page is already yours, keys and all.",
    links: [
      { href: "#install", label: "Copy the tag" },
      { href: "#anywhere", label: "Where it goes on WordPress, Wix, Squarespace…" },
    ],
  },
  {
    q: "Is it open source?",
    a: "Yes, Apache-2.0. The whole browser agent — the app, the embed and the tests — is one public repository you can read, fork and run yourself.",
    links: [{ href: "https://github.com/Yumankind/00-mini", label: "github.com/Yumankind/00-mini" }],
  },
  {
    q: "What about GDPR and consent on my website?",
    a: "Journeys and errors are off until you turn them on, and even then a visitor's own browser wins: Do Not Track and Global Privacy Control stop everything being sent, whatever a banner said. Your cookie banner can say no faster through one hook — window.__00mini.consent(false) stops the sending and drops whatever was queued. The panel's footer says which of the two it is, rather than the more reassuring one.",
  },
  {
    q: "Can it talk to the 00 Mac app?",
    a: "On the same computer, yes. The companion is the 00 app on your Mac; you pair it once with six words it shows you, and after that the browser agent can push to a git host, use the credentials a tab may not hold, and hand the whole agent over as one file.",
  },
];

/** One line naming every anchor, for the agent's context on the landing page. */
export function sectionMapLine(sections: LandingSection[] = LANDING_SECTIONS): string {
  return sections.map((s) => `#${s.id} ${s.title}`).join(" · ");
}
