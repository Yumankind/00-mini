/**
 * EVERY FEATURE, ONCE — the single list `/features` draws, the split hero's secondary links
 * summarise, and (phase B) the tour's last slide links into.
 *
 * WHY ONE FILE. The plan asks for it in as many words: "built from one data file so the tour,
 * the reel captions and this page cannot disagree". Three hand-written lists of what the product
 * does is three lists that drift, and the one that drifts is always the one making a promise.
 *
 * ENGLISH, like the rest of the landing's marketing copy: the keyed strings are the
 * product's own UI, and this is a page about the product.
 */

/** The groups, in the order `/features` shows them — "grouped by what the browser gives it". */
export const FEATURE_GROUPS = [
  "Files and terminal",
  "Node and npm",
  "Git",
  "Preview",
  "Brains",
  "Vault",
  "Move and backup",
  "Your websites",
  "Website chat",
  "Tasks",
  "Languages",
  "Looks",
] as const;

export type FeatureGroup = (typeof FEATURE_GROUPS)[number];

export interface Feature {
  /** One of `FEATURE_GROUPS`. The test holds this to the list; a typo would make a headless row. */
  group: FeatureGroup;
  /** The feature, named the way a person would say it. */
  title: string;
  /** One line. What it actually does, not what it enables. */
  line: string;
  /** Where the road stops, when it stops short. Absent means the row is true as written. */
  footnote?: string;
  status?: "later";
  /**
   * A deep link into the thing itself, on THIS origin — `/app`, `/avatars`, `/demo`. Never an
   * external URL and never a route nothing answers: a "Try" that 404s is worse than no Try, and the
   * test pins every one of these against the router.
   */
  tryHref?: string;
  /**
   * A TABLER GLYPH NAME, for the rows the landing draws as tiles (`ChatShowcase.vue`). `/features`
   * draws no icons, so only the "Website chat" rows carry one; the showcase test holds each of them
   * to a glyph `TablerIcon.vue` actually has, because an unknown name renders as nothing at all.
   */
  icon?: string;
  /**
   * THE LANDING'S SPOTLIGHT FOR THIS ROW, when it has one: the id of its moving figure in
   * `scenes/show/index.ts`. The `#guide` band draws these rows large, each with its figure, and the
   * other "Website chat" rows as tiles under them — so the band and `/features` are the same twelve
   * sentences, and a row reworded here is reworded in both places.
   */
  showcase?: "point" | "fill" | "pages" | "cards";
}

/** The whole product, one row at a time. */
export const FEATURES: Feature[] = [
  // ── Files and terminal ───────────────────────────────────────────────────────────────────────
  {
    group: "Files and terminal",
    title: "A real filesystem",
    line: "Files live in the browser's own storage, with a tree, an editor and the agent writing beside you.",
    tryHref: "/app",
  },
  {
    group: "Files and terminal",
    title: "A terminal",
    line: "A shell with the commands built in — ls, cat, grep, sed, git — running on those same files.",
    footnote: "Built-in commands only. There is no bash: the browser has no process to run one in.",
    tryHref: "/app",
  },
  {
    group: "Files and terminal",
    title: "Delete, move, copy, stat",
    line: "The whole file toolset is wired to the agent, not just read and write.",
  },
  // ── Node and npm ─────────────────────────────────────────────────────────────────────────────
  {
    group: "Node and npm",
    title: "node runs your script",
    line: "A JavaScript runtime in a worker, on the tab's own files. No container and no machine.",
    tryHref: "/app",
  },
  {
    group: "Node and npm",
    title: "npm install",
    line: "Packages install into the tab's own node_modules and are there the next time you open it.",
  },
  {
    group: "Node and npm",
    title: "Python",
    line: "A Python runtime in the same shape as node.",
    footnote: "Deferred with the rest of phase 6: voice, image and video tools, SSH, containers.",
    status: "later",
  },
  // ── Git ──────────────────────────────────────────────────────────────────────────────────────
  {
    group: "Git",
    title: "Clone, commit, log, diff",
    line: "Real Git on the browser's filesystem, with a panel that shows the diff before you commit.",
    tryHref: "/app",
  },
  {
    group: "Git",
    title: "Push and pull",
    line: "Through the companion on your Mac, which holds the credentials the browser cannot.",
    footnote: "The browser cannot reach a git host directly: no companion, no push.",
  },
  // ── Preview ──────────────────────────────────────────────────────────────────────────────────
  {
    group: "Preview",
    title: "A dev server on a virtual port",
    line: "The service worker serves the page you are building, beside the chat.",
    tryHref: "/app",
  },
  {
    group: "Preview",
    title: "Browser automation",
    line: "Driving a page, filling a form, taking a screenshot.",
    footnote: "The owned agent cannot drive another page yet.",
    status: "later",
  },
  // ── Brains ───────────────────────────────────────────────────────────────────────────────────
  {
    group: "Brains",
    title: "A model on your own GPU",
    line: "Gemma and friends download once and run on this device. Offline after that, and free.",
    tryHref: "/app",
  },
  {
    group: "Brains",
    title: "Your own keys",
    line: "OpenAI, Anthropic and the rest, with the key sealed in the vault and spent by the tools.",
    tryHref: "/app",
  },
  {
    group: "Brains",
    title: "Streaming answers",
    line: "The answer appears as it is written, at whatever speed the brain writes it.",
  },
  {
    group: "Brains",
    title: "A cloud brain",
    line: "Optional: a sponsored allowance, or your own Overblast workspace's credits, billed by use.",
  },
  // ── Vault ────────────────────────────────────────────────────────────────────────────────────
  {
    group: "Vault",
    title: "Encrypted at rest",
    line: "The vault opens with a passkey or a password, and the tools spend what is in it without seeing it.",
    tryHref: "/app",
  },
  {
    group: "Vault",
    title: "Embedded agents hold no secrets",
    line: "The widget on somebody else's website never carries a key of yours.",
  },
  // ── Move and backup ──────────────────────────────────────────────────────────────────────────
  {
    group: "Move and backup",
    title: "The whole agent is one file",
    line: "Download a sealed .00agent, keep it, restore it, or hand it to the 00 Mac app.",
    tryHref: "/app",
  },
  {
    group: "Move and backup",
    title: "A QR code and six words",
    line: "Scan on the other device and the move flow opens there.",
    footnote: "The file road works today. The live hand-over over the relay is not switched on yet.",
  },
  {
    group: "Move and backup",
    title: "Backup to R2",
    line: "A copy kept off this device, so a cleared browser is not a lost agent.",
    footnote: "Today the off-device copy is the .00agent file you download yourself.",
    status: "later",
  },
  // ── Your websites ────────────────────────────────────────────────────────────────────────────
  {
    group: "Your websites",
    title: "One script tag",
    line: "The same widget on any site you own. No account, and nothing to host.",
    tryHref: "/demo",
  },
  {
    group: "Your websites",
    title: "Works with any website",
    line: "WordPress, Wix, Squarespace and the rest — one script tag, and there is no integration to wait for.",
    // The landing's own band, which is the only page that draws the eleven marks and the trademark
    // line. A `#hash` Try is new here; `landing-features.test.ts` holds it to a real section id.
    tryHref: "/#anywhere",
  },
  {
    group: "Your websites",
    title: "Answers from your pages",
    line: "It reads the page it is on, answers from it, and opens the page the answer came from.",
    tryHref: "/demo",
  },
  {
    group: "Your websites",
    title: "The visitor's journey",
    line: "Every step of a visit, the conversation, and the row where the page threw an error.",
    tryHref: "/demo",
  },
  {
    group: "Your websites",
    title: "Leads",
    line: "When it cannot answer, it asks for a way to reach them and tells you.",
    tryHref: "/demo",
  },
  {
    group: "Your websites",
    title: "Your workspace behind it",
    line: "Link the widget to an Overblast workspace: its brain, its knowledge, and every visitor in your console.",
  },
  {
    group: "Your websites",
    title: "Menu, basket and checkout",
    line: "A visitor browses what you sell, fills a basket in the chat, and gets a payment link.",
    footnote: "Planned for the website chat. The demo café shows the menu and the basket, and says where checkout will go.",
    status: "later",
    tryHref: "/demo/cafe",
  },
  {
    group: "Website chat",
    title: "Shows you where things are",
    line: "Its face flies to the thing you asked about with a pointer, scrolls it into view, lights it up and explains it in a speech bubble.",
    icon: "pointer",
    showcase: "point",
    tryHref: "/demo",
  },
  {
    group: "Website chat",
    title: "Fills in the form, you press Save",
    line: "It types into text boxes, dropdowns, checkboxes and radio buttons, then points at the Save or Send button and leaves the press to you.",
    // The switch and the refusals are the claim's limits, so they sit in the row rather than in the
    // FAQ: `tools.fill` defaults to false, and the refusal list is page-fill.ts's own.
    footnote: "Off until the site owner turns it on. It never touches passwords, one-time codes or payment details.",
    icon: "forms",
    showcase: "fill",
  },
  {
    group: "Website chat",
    title: "Keeps going on the next page",
    line: "It opens another page of your site and carries on there: in place on app-like sites, and picking the task back up after the reload on classic ones.",
    icon: "route",
    showcase: "pages",
    tryHref: "/demo",
  },
  {
    group: "Website chat",
    title: "Answers with cards",
    line: "A price list, the free times, an order sent with a secure payment link, or the visitor's own requests, drawn as a card rather than a paragraph.",
    // The cards are drawn from what a workspace's tools answer; with no workspace linked there are
    // no prices, times or orders to draw, and the row says so rather than letting the picture imply it.
    footnote: "Prices, times, orders and requests come from a linked Overblast workspace.",
    icon: "layout-cards",
    showcase: "cards",
  },
  {
    group: "Website chat",
    title: "Says what it is doing",
    line: "“Checking availability…”, “Placing your order…”, “Thinking…”: plain words while it works, never the name of a tool.",
    icon: "message-dots",
  },
  {
    group: "Website chat",
    title: "Made for phones",
    line: "A full-screen chat, a text box that grows as you write, and the page held still behind it.",
    icon: "device-mobile",
    tryHref: "/demo",
  },
  {
    group: "Website chat",
    title: "No CAPTCHA",
    line: "A quiet check in the background instead of puzzles. Known bots and crawlers never get the chat at all.",
    icon: "robot-off",
  },
  {
    group: "Website chat",
    title: "You choose the brain",
    line: "The visitor's own device, for free, or a cloud brain on your workspace's credits: the recommended one, or a model you pick.",
    icon: "brain",
  },
  {
    group: "Website chat",
    title: "Visitor insights, if you want them",
    line: "Country, device, browser and the pages they visited, beside each conversation, and a log of the devices and bots kept out, by day and country.",
    footnote: "Off unless you turn it on. Shown in your Overblast workspace.",
    icon: "chart-bar",
  },
  {
    group: "Website chat",
    title: "Never shows a visitor an error",
    // 00 Mini's widget, linked to a workspace that cannot answer (credits spent, a paused brain), says
    // one calm line and goes on from the site's own pages (`WORKSPACE_QUIET`). It is not the Overblast
    // channel's "we'll reply here" pause, which is a different path, so this row does not promise it.
    line: "If your workspace cannot answer, out of credits or paused, the visitor reads one calm line and the chat carries on from your own pages.",
    icon: "circle-check",
  },
  {
    group: "Website chat",
    title: "Always the latest version",
    line: "One line on your site, and every improvement reaches it on the next page load. There is nothing to update.",
    icon: "refresh",
  },
  {
    group: "Website chat",
    title: "Private by design",
    line: "It never reads what is typed into a field, skips anything marked data-infinite-private, and masks anything shaped like a key or a token.",
    icon: "eye-off",
  },
  // ── Tasks ────────────────────────────────────────────────────────────────────────────────────
  {
    group: "Tasks",
    title: "Schedules and watchers",
    line: "Work that runs on a clock, or when a file changes.",
    footnote: "In the browser agent. The Mac app has both today.",
    status: "later",
  },
  {
    group: "Tasks",
    title: "Cloud burst",
    line: "Handing a long job to a machine that is not this tab.",
    footnote: "In the browser agent. The Mac app bursts; a tab has nowhere to burst to yet.",
    status: "later",
  },
  // ── Languages ────────────────────────────────────────────────────────────────────────────────
  {
    group: "Languages",
    title: "Thirty-two languages",
    line: "The whole interface, including the widget on your website, in the visitor's own language.",
    tryHref: "/app",
  },
  {
    group: "Languages",
    title: "Right to left",
    line: "Arabic, Hebrew, Persian and Urdu lay the app out the other way round.",
  },
  // ── Looks ────────────────────────────────────────────────────────────────────────────────────
  {
    group: "Looks",
    title: "A face with moods",
    line: "Sixteen expressions and fourteen motions, on a pixel face, a bloub, a photo or an icon.",
    tryHref: "/avatars",
  },
  {
    group: "Looks",
    title: "Where it sits",
    line: "Corner, size, drawer or bubble, light or dark — on your site, your choice.",
    tryHref: "/demo",
  },
  {
    group: "Looks",
    title: "Dark and light",
    line: "Both are first class, and the page follows the system unless you say otherwise.",
  },
];

/**
 * WHICH GROUPS BELONG TO WHICH HALF of the split — the hero's two secondary links summarise their
 * own side, and a link that promised the other half's features would be the wrong promise on the
 * wrong button.
 */
const SIDE_GROUPS: Record<"code" | "sites", readonly FeatureGroup[]> = {
  code: ["Files and terminal", "Node and npm", "Git", "Preview", "Brains", "Vault", "Move and backup", "Tasks"],
  sites: ["Your websites", "Website chat", "Looks", "Languages"],
};

/** Every BUILT feature in a group, in list order. The `later` rows are the Roadmap's. */
export function featuresIn(group: FeatureGroup): Feature[] {
  return FEATURES.filter((f) => f.group === group && f.status !== "later");
}

/**
 * THE `#guide` BAND'S TWO HALVES, out of the one list: the rows with a moving figure (drawn large) and
 * the rest of the group (drawn as tiles). Built rows only, in list order, so the band's order is this
 * file's order and a roadmap row can never be spotlit.
 */
export function chatSpotlights(): Feature[] {
  return featuresIn("Website chat").filter((f) => f.showcase);
}
export function chatTiles(): Feature[] {
  return featuresIn("Website chat").filter((f) => !f.showcase);
}

/** What is not built yet, in list order: `/features`' Roadmap section. */
export function roadmap(): Feature[] {
  return FEATURES.filter((f) => f.status === "later");
}

/** The groups that have at least one built row, so an all-roadmap group draws no empty heading. */
export function builtGroups(): FeatureGroup[] {
  return FEATURE_GROUPS.filter((group) => featuresIn(group).length > 0);
}

/**
 * THE FIRST FEW TITLES ON A SIDE — what the hero's secondary link shows on hover.
 *
 * They are the first rows of `FEATURES` in list order rather than a hand-picked three, and that is
 * deliberate: a curated preview would be a fourth place the product is described, and the one that
 * would still be advertising a feature the list below had dropped. The list's own order is the
 * editorial decision, made once, in the file the page is drawn from.
 */
export function featureTitles(side: "code" | "sites", count = 3): string[] {
  const groups = SIDE_GROUPS[side];
  return FEATURES.filter((f) => groups.includes(f.group) && f.status !== "later")
    .slice(0, Math.max(0, count))
    .map((f) => f.title);
}

/**
 * The hover title on a half's secondary link: what the reader would find on the other side of it,
 * counted honestly — including how much of it is not live, because a count that quietly included
 * four unbuilt rows is the drift this file exists to prevent.
 */
export function featureLine(side: "code" | "sites"): string {
  const groups = SIDE_GROUPS[side];
  const rows = FEATURES.filter((f) => groups.includes(f.group) && f.status !== "later");
  const later = FEATURES.filter((f) => groups.includes(f.group) && f.status === "later").length;
  const head = `${rows.length} features · ${groups.join(", ")}`;
  return later === 0 ? head : `${head} · ${later} on the roadmap`;
}
