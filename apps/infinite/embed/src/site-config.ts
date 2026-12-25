/**
 * `site.json` — the owner's settings, and the three carriers they can arrive in.
 *
 * WHY a validator this paranoid for a file the owner wrote themselves: the loader runs inside a
 * stranger's page, and the document reaches it from a URL anyone who can write the site root can
 * write. So nothing is trusted by shape: every field is re-typed, every list is clamped, every path
 * is forced same-origin-relative, and **unknown fields are dropped** rather than carried.
 * The output of `validateSiteConfig` is built fresh, so nothing that was not asked for survives.
 *
 */

import { chatOn, monitoringOn } from "./monitor/mode.js";
import { loaderAppId } from "./site-config-id.js";
import type { StartersForPath } from "./suggest/by-path.js";
import { defaultAvatarChoice, isHexColor, parseAvatarChoice, type AvatarChoice } from "../../src/avatars/choice.js";
import { ENGLISH, languageByCode } from "../../src/i18n/languages.js";
import { validateTriggers, type Trigger } from "./journey/triggers.js";
import { isHeaderIdentity, type HeaderIdentity } from "./header-identity.js";

export type SessionKind = "cookie" | "localStorage" | "temporary" | "none";

export interface SessionConfig {
  kind: SessionKind;
  /** kind: cookie — NAMES only. A value is never read into the index. */
  cookies: string[];
  /** kind: localStorage — names only. */
  storageKeys: string[];
  /** Paths that mean "this person just signed out", whatever the signal says. */
  logoutPaths: string[];
}

/**
 * WHAT THE AGENT MAY DO ON THIS SITE — the owner's decision, taken in setup.
 *
 * WHY A SEPARATE VOCABULARY FROM THE TOOL NAMES: the owner is not configuring a tool table, they are
 * answering eight questions about their own website, and the table is free to grow inside an answer
 * they already gave. `search` is the index (`site_pages`, `site_search`, `site_grep`, `site_crawl`);
 * `navigate` is the page tools that move and read (`page_current`, `page_open`, `page_scroll_to`,
 * `page_describe`); `highlight` is the one that draws (`page_highlight`); `messages` is the door out
 * of the device (`send_to_owner`); `documents` and `memory` are the runtime's own file tools on the
 * light agent's THREAD FOLDER — in memory, on the visitor's device, never the owner's site.
 *
 * `documents` AND `memory` DEFAULT OFF, and that is the point of the field. An embedded agent's job
 * is to guide a visitor around a website; writing files while it does is a capability the owner has
 * to ask for, out loud, in their own setup. `read_public` is not in this list — the knowledge files
 * are named in the same document (`knowledge`), so declaring one IS the permission.
 */
export interface SiteCapabilities {
  /** The site index: `site_pages`, `site_search`, `site_grep`, `site_crawl`. */
  search: boolean;
  /** The page tools that move and read: `page_current`, `page_open`, `page_scroll_to`, `page_describe`. */
  navigate: boolean;
  /** `page_highlight` — the only tool that draws anything over the host page. */
  highlight: boolean;
  /** `send_to_owner`, where a registry exists at all. */
  messages: boolean;
  /**
   * MAY IT ASK A VISITOR FOR A NAME, AN EMAIL OR A PHONE NUMBER?
   *
   * It is a separate question from `messages` and not a finer grade of it, because the two answers
   * belong to two different kinds of owner. A documentation site wants `messages` — a visitor can
   * report a broken page — and wants nothing whatever to do with collecting contact details. A shop
   * wants both. So this defaults ON, with `messages`, and turning it off leaves every other half of
   * the inbox working: the visitor can still write to the owner, they are simply never shown a form.
   *
   * It is ONLY MEANINGFUL WITH `messages` ON — there is no door to post a lead through otherwise —
   * and it is deliberately not forced to match: an owner who turns messages off for a month must get
   * their own answer back when they turn it on again, which is not true of a field the document
   * rewrites. The panel reads both (`leadPrompt`'s `allowed`), and `capabilityBlock` says so in the
   * owner's notes when a document grants one without the other.
   */
  leads: boolean;
  /**
   * MAY A VISITOR POINT AT SOMETHING ON THE PAGE AND SEND FEEDBACK ABOUT IT?
   *
   * *"on the embedded version can the owner optionally activate website feedback, where the final user
   * can click to send feedback about a page or specific elements"* — and the word in that sentence
   * that this field is here for is **optionally**. A pointer that puts a ring round whatever the mouse
   * is over is the most visible thing this widget does to somebody else's website, and the owner of a
   * shop who wants a site guide and nothing else must not find one in their composer. So it DEFAULTS
   * OFF, like `documents` and `memory`, and for the same reason: it is a capability the owner asks for
   * out loud.
   *
   * It is ONLY MEANINGFUL WITH `messages` ON, because the feedback goes to the owner's inbox and
   * `messages` is that door. Like `leads`, the answer is KEPT rather than rewritten when the door is
   * shut — an owner who turns messages off for a month gets their own answer back — and the wizard's
   * row and `capabilityBlock`'s note both say so.
   */
  feedback: boolean;
  /**
   * MAY WHAT THE VISITOR DID ON THIS SITE BE SENT TO THE OWNER?
   *
   * *"capture the visitor's journey (pages, clicks, scroll, screen size — never input text) so the owner
   * can later set up agent triggers … and see what happened"*, plus *"one consolidated timeline per
   * visitor, mixing the journey with the chat"*. This is the SENDING half of that, and only the sending
   * half: the buffer itself (`journey/journey.ts`) runs at level 0 with no network, because it is what
   * the trigger evaluator reads and triggers need no registry at all.
   *
   * IT DEFAULTS OFF, and it is the one capability whose being on CHANGES WHAT THE PANEL SAYS ABOUT
   * ITSELF: the footer stops reading *"on your device only"* and reads *"shared with the site owner"*
   * instead (`journey/consent.ts`, `footerNote`; one line since 2026-09-27, it used to wrap). That
   * is honesty over reassurance, and it is the reason this is a capability rather than a setting — an
   * owner turning it on is agreeing to their visitors being told.
   *
   * Two things override it without asking the owner: `navigator.doNotTrack === "1"` and
   * `navigator.globalPrivacyControl === true` turn it off regardless, and the site's own cookie banner
   * can call `window.__00mini.consent(false)` to stop it and drop whatever was buffered.
   */
  telemetry: boolean;
  /**
   * MAY THE AGENT READ THIS PAGE'S CONSOLE (2026-09-12)?
   *
   * Separate from `telemetry` and NOT a finer grade of it, because the two answers belong to two
   * different owners. A shop that wants nothing sent anywhere still wants *"why can't I check out?"*
   * answered with the `TypeError` the page just threw, on the visitor's own device, by a model that can
   * see it. A site that wants the journeys in its inbox is a different decision.
   *
   * With either of the two on, the console hook is installed (`journey/errors.ts`) and the last three
   * errors reach the run's context. With BOTH off, nothing on the host page's `console` is touched at
   * all — two function wrappers on somebody else's console is a thing to be asked for.
   */
  errorsToAgent: boolean;
  /**
   * THE THREAD FOLDER, READ-ONLY IN THE EMBED (the truth since the allow-list, 2026-09-25). On it opens
   * the runtime's read-only light table (`read`, `ls`, `grep`, `find`) over the visit's own thread
   * folder; nothing more. The writers it was named for (`write`, `edit`, `delete`, `move`, `copy`,
   * `remember`) are on `EMBED_FORBIDDEN_TOOLS` (`tools/allowlist.ts`) and never reach a model on
   * somebody else's site, so with this on the agent still creates and edits no file. The field keeps
   * its name because stored `site.json` files carry it.
   */
  documents: boolean;
  /**
   * `remember`, which the embed does NOT carry (`EMBED_FORBIDDEN_TOOLS`), so today this switch changes
   * nothing a visitor can see. Kept, like `documents`, because stored files carry it and the setup
   * wizard still asks; a later round decides whether it goes or `remember` comes back.
   */
  memory: boolean;
  /**
   * MAY THIS SITE USE THE OVERBLAST WORKSPACE IT IS LINKED TO (§OB3)?
   *
   * It is only ever a question on a LINKED app: the app card's `overblast.linked` says whether there
   * is a workspace at all, and this says whether the owner wants it used here. With both true the
   * embed gains three things and loses none. The workspace's brain answers the turn (§OB2), its
   * business info and public knowledge base join the site's own as two more tools (§OB3), and each
   * exchange is written into the workspace's website inbox (§OB4). The site's own `knowledge` files
   * and the public bundle still load, because the workspace ADDS knowledge and replaces nothing.
   *
   * It DEFAULTS ON, unlike the five that default off, for the reason §OB3 gives: a link is itself a
   * deliberate act taken by two owners in a fixed order (§OB1), so an owner who has one has already
   * said yes. Turning it off keeps one site at level 0 without revoking the link for the others.
   */
  workspace: boolean;
  /**
   * MAY A VISITOR FILE A REQUEST WITH THAT WORKSPACE (§OB3b)?
   *
   * A booking, an order, a question that becomes a job. A separate answer from `workspace` because
   * reading a business's opening hours and filing something in its task system are two different
   * things to agree to. The trust is the VISITOR's either way: the worker runs every one of these
   * through the website chat's own visitor rules, so only public forms are offered and a field the
   * visitor may not set is refused by name.
   *
   * It DEFAULTS ON with `workspace`, because publishing a form as public is the workspace's own
   * opt-in and there is nothing to file where no form is public. It needs `workspace` as well: the
   * task tools sit on the same door as the knowledge tools.
   */
  tasks: boolean;
  /**
   * MAY A VISITOR SEND A PICTURE? A photo in the chat's forms
   * — the image or file question a booking or a repair form asks — kept in the linked workspace's storage
   * under the visitor's own folder (pictures only, 5 MB). Only meaningful on a site linked to a workspace,
   * and the worker reads the same answer from the same document before it takes a byte. Off by default.
   */
  attachments: boolean;
}

/**
 * The twelve keys, in the order the wizard asks them and the review reads them back.
 *
 * `leads` and `feedback` sit straight after `messages` because all three are questions about the same
 * door, and an owner reading the list top to bottom should meet them there rather than three rows
 * later. `telemetry` and `errorsToAgent` come next because they are the same question about a
 * different door — what leaves, and what the agent may look at — and the two file capabilities stay
 * last, where they have always been.
 *
 * The two WORKSPACE keys (2026-09-17) come after the file pair rather than beside `messages`, which
 * is the door they most resemble. They are the only two an owner can answer that do nothing at all
 * on most sites: without a live Overblast link (§OB1) there is no workspace to reach, and an owner
 * meeting them first would be reading about a feature their site does not have.
 */
export const CAPABILITY_KEYS = [
  "search", "navigate", "highlight", "messages", "leads", "feedback",
  "telemetry", "errorsToAgent", "documents", "memory",
  "workspace", "tasks", "attachments",
] as const;

export const DEFAULT_CAPABILITIES: SiteCapabilities = {
  search: true,
  navigate: true,
  highlight: true,
  messages: true,
  leads: true,
  // OFF by default, all five of them: see the notes on SiteCapabilities. `feedback` joins the two file
  // capabilities rather than the two inbox ones because of what it DOES to the host page — a ring that
  // follows the mouse over somebody's shop is the owner's decision, not ours — and the two journey
  // keys join them because one of them changes what the panel promises a visitor about their own words.
  feedback: false,
  telemetry: false,
  errorsToAgent: false,
  documents: false,
  memory: false,
  // ON by default, both of them, and only ever consulted on an app the card says is linked (§OB3):
  // the link is the consent, and this pair is how an owner takes it back one site at a time.
  workspace: true,
  tasks: true,
  // OFF by default: a picture a visitor sends is kept in the workspace's
  // storage and shown to the team, which is an owner's decision to make out loud.
  attachments: false,
};

/**
 * Two extras the Mini for websites offers beyond the capability list, each ONE switch the owner sets in
 * the workspace (the console's Settings, Website chat) or in the gear:
 *
 * WHY A BLOCK OF ITS OWN AND NOT TWO MORE CAPABILITIES: a capability is what the agent may DO on the
 * owner's site, and the review reads them back as permissions. These two are about what the widget
 * spends on the VISITOR's device (their bandwidth, their memory), and an owner turning one off is not
 * narrowing a permission. The rule is the capabilities' own, though: ALLOW-LISTED, an unknown key
 * dropped with a note, a value that is not a boolean keeps the default. `crawl` and `localAi` default
 * ON, which is what every embed did before the block existed, and `fill` OFF, which is also what they did; the block is OPTIONAL in the document and written
 * complete only when a document carries one, so a document without it stays byte-identical.
 */
export interface SiteTools {
  crawl: boolean;
  localAi: boolean;
  fill: boolean;
  reassure: boolean;
}

export const TOOL_KEYS = ["crawl", "localAi", "fill", "reassure"] as const;
export type ToolKey = (typeof TOOL_KEYS)[number];

export const DEFAULT_TOOLS: SiteTools = { crawl: true, localAi: true, fill: false, reassure: true };

/** Is this special tool on for this document? Absent block or key: the default (`DEFAULT_TOOLS`). */
export function toolOn(config: Pick<SiteConfig, "tools">, key: ToolKey): boolean {
  return config.tools?.[key] ?? DEFAULT_TOOLS[key];
}

/**
 * The tools block, re-typed by `boolBlock` (the capabilities' own reader, so it costs `e.js` almost
 * nothing): undefined when the document carries none, so a document without it stays as it was.
 */
export function toolsBlock(v: unknown, notes: string[]): SiteTools | undefined {
  return v == null ? undefined : boolBlock(v, TOOL_KEYS, DEFAULT_TOOLS, "tools", notes);
}

/**
 * WHAT THE AGENT LOOKS LIKE ON THIS SITE — the owner's decision, taken in setup ("Looks").
 *
 * `avatar` is the same `AvatarChoice` the app stores in `profile.json` (`src/avatars/choice.ts`), so
 * one vocabulary covers both surfaces and a face is described one way wherever it lives. The default
 * is the 00 pixel face, which is what every embed drew before this field existed — an owner who
 * never opens the wizard sees no change.
 *
 * `{ kind: "none" }` IS A REAL ANSWER HERE and not in the app: a widget in the corner of somebody
 * else's website is their furniture, and some brands want the label alone. It means no face anywhere
 * — the launcher is its text, and the panel's header starts at the name.
 *
 * `launcherLabel` overrides what the pill says. `intro.name` is what the PANEL is called and it is
 * usually the same word, but a launcher is four words of screen furniture at the bottom of a page
 * ("Ask us", "Help") while the panel's title is the agent's name, and an owner who wants them
 * different should not have to choose. Blank falls back to `intro.name`, then to the business's name, the website's, "Chat".
 */
/**
 * EVERY ONE OF THESE IS OPTIONAL IN THE DOCUMENT AND COMPLETE IN THE OUTPUT, the rule `capabilities`
 * already follows: a site file that says nothing about looks gets the whole block filled with the
 * values that draw exactly what every embed drew before the block existed, so an owner who never
 * opens the wizard sees no change. The one field that is genuinely absent when it is not chosen is
 * `accent` — "the mint token" is not a hex this file may write down, because the token is two
 * different hexes (light and dark) and `mini-css.ts` owns both.
 *
 * THE POSITION IS PHYSICAL, and that is a ruling rather than an oversight. Everything else in the
 * widget is a logical property so an Arabic panel mirrors itself (`mini-css.ts`, `[dir="rtl"]`), but
 * a corner is furniture on somebody's page: an owner who put the pill bottom-left because their own
 * chat lives bottom-right means the left of the screen, in every language. Only the panel's insides
 * turn round.
 */
export type MiniPosition = "bottom-right" | "bottom-left" | "bottom-center" | "right-edge" | "left-edge";
/** face-label is the pill as it always was; face is a round button; label is the pill with no face. */
export type MiniLauncher = "face-label" | "face" | "label";
export type MiniSize = "s" | "m" | "l";
/** `auto` is `prefers-color-scheme`, which is what the widget has always followed. */
export type MiniTheme = "auto" | "light" | "dark";
/** round is today's 18/10 px; soft is 10/6; square is 4/2. */
export type MiniRadius = "round" | "soft" | "square";
/** floating is the card in the corner; drawer is full height against the launcher's own edge. */
export type MiniPanelStyle = "floating" | "drawer";

/**
 * THE LITTLE SPEECH BUBBLE BESIDE THE LAUNCHER, after a delay, while the panel is closed.
 *
 * `once: "session"` remembers it in `sessionStorage` — the visit, not the browser — so a person who
 * dismissed it is left alone for the rest of their visit and greeted again tomorrow. `"always"` is
 * every page load, which is a real answer for a shop that wants the line on the checkout page.
 */
export interface MiniNudge {
  text: string;
  afterMs: number;
  once: "session" | "always";
}

export interface SiteAppearance {
  avatar: AvatarChoice;
  launcherLabel?: string;
  position: MiniPosition;
  /** Pixels from the corner, per axis. The axis a centre or an edge position does not use is kept and ignored. */
  offset: { x: number; y: number };
  launcher: MiniLauncher;
  size: MiniSize;
  theme: MiniTheme;
  /** A hex, validated like a bloub's custom colour. Absent ⇒ `mini-css.ts`'s own mint, both themes. */
  accent?: string;
  radius: MiniRadius;
  panel: MiniPanelStyle;
  /** Path globs (the triggers' own rule) where the launcher is not mounted at all. */
  hideOn: string[];
  nudge?: MiniNudge;
  /** A dot on the launcher when an owner's reply arrived while the panel was closed. */
  replyDot: boolean;
}

export const MINI_POSITIONS: readonly MiniPosition[] = [
  "bottom-right", "bottom-left", "bottom-center", "right-edge", "left-edge",
];
export const MINI_LAUNCHERS: readonly MiniLauncher[] = ["face-label", "face", "label"];
export const MINI_SIZES: readonly MiniSize[] = ["s", "m", "l"];
export const MINI_THEMES: readonly MiniTheme[] = ["auto", "light", "dark"];
export const MINI_RADII: readonly MiniRadius[] = ["round", "soft", "square"];
export const MINI_PANELS: readonly MiniPanelStyle[] = ["floating", "drawer"];

/** A nudge with no delay of its own: long enough to have read the page, short enough to be seen. */
export const DEFAULT_NUDGE_MS = 4000;

/**
 * EVERYTHING IN `appearance` EXCEPT THE FACE AND THE WORD — the block the "Where it sits" screen
 * edits as one value. Held as the DOCUMENT's own shape rather than as ten flat answers, the choice
 * `triggers` already made and for the same reason: a second representation is a second thing to keep
 * in step with the validator.
 */
export type MiniLook = Omit<SiteAppearance, "avatar" | "launcherLabel">;

/** The block as every embed has always drawn it. Built fresh, like `defaultSiteConfig`. */
export function defaultAppearance(): SiteAppearance {
  return {
    avatar: defaultAvatarChoice(),
    position: "bottom-right",
    offset: { x: 16, y: 16 },
    launcher: "face-label",
    size: "m",
    theme: "auto",
    radius: "round",
    panel: "floating",
    hideOn: [],
    replyDot: true,
  };
}

export interface SiteConfig {
  version: number;
  /** Site file only: binds the file to the ref, which is the ownership proof. */
  ref?: string;
  /**
   * The owner's ed25519 LINK public key, base64url of the raw 32 bytes.
   *
   */
  linkPub?: string;
  /**
   * THE APP THIS SNIPPET ALREADY IS (§OB1, and the worker's `workspace-apps.ts`).
   *
   * A 00 Mini's app is created by the first visitor who reaches for the owner, so the snippet carries
   * no id and this field is absent. An app a WORKSPACE created is different: it exists before the
   * snippet does, it is already claimed and already linked, and its `data-site` therefore carries
   * `appId` and no `linkPub`. That is how the loader knows to skip registration entirely.
   *
   * It matters beyond registration: the app card is addressed by app id, and the card is what says
   * whether a workspace is linked. Without this field a first-time visitor to a linked site would
   * have to register something before the embed could learn it had a workspace at all.
   */
  appId?: string;
  depth: number;
  includes: string[];
  excludes: string[];
  ttlDays: number;
  /** Paths added to the built-in state-change guard. */
  doNotTouch: string[];
  crawlAuthed: boolean;
  session: SessionConfig;
  /**
   * `starters` (2026-09-25): up to three questions the OWNER wrote, drawn as chips in the empty
   * panel (`panel/panel.ts`). Optional in the document; absent means no chips, which is what every
   * embed drew before the field existed.
   */
  intro: {
    name: string;
    line: string;
    starters?: string[];
    askName?: boolean;
    /** The owner's questions for particular pages: `/menu`, or `/workshops/*` for a section. */
    startersByPath?: StartersForPath[];
    /** "Suggest questions for each page". Absent is on; only `false` is written. */
    suggestPerPage?: false;
  };
  /** Same-origin paths the agent may read as public knowledge, ≤ 256 KB in total. */
  knowledge: string[];
  /**
   * What language the panel speaks: `"auto"` (the page's own `<html lang>`, then the visitor's
   * browser), `"en"`, or one of `src/i18n/languages.ts`. The strings are fetched from the PRODUCT's
   * origin when they are needed and are never in `e.js` — see src/i18n/i18n.ts.
   */
  language: string;
  /** What the agent may DO here. Always complete: every key, always a boolean. */
  capabilities: SiteCapabilities;
  /** What it LOOKS like here. Always complete: always an avatar, even if that avatar is "none". */
  appearance: SiteAppearance;
  /**
   * SAY SOMETHING WHEN… — at most `MAX_TRIGGERS` rules, read off the journey
   * buffer and evaluated in `journey/triggers.ts`. Needs no registry and no brain: a `say` is the
   * owner's own line, put in the transcript by the panel, which is why this is a level-0 setting.
   */
  triggers: Trigger[];
  /**
   * THE OWNER'S PRIVACY PAGE (website chat phase 5): "Privacy" in the panel's footer, opened in a new tab
   * by the visitor's own press. `https:` only and at most `LIMITS.privacyUrl` characters, the worker's
   * write door's own rule; anything else is dropped with a note, and absent means no link.
   */
  privacyUrl?: string;
  /**
   * THE WORKSPACE'S OWN WORDS FOR FOUR BUTTONS (website chat phase 5; the console's Settings tab): the
   * catalogue button, the basket, the send button (the basket's and a form's), the new-request button.
   * Trimmed, at most `LIMITS.label` characters, unknown keys dropped; an absent key is the embed's own
   * localised, neutral default. The platform ships the mechanism, never a vertical's vocabulary.
   */
  labels?: Partial<Record<LabelKey, string>>;
  /**
   * THE CHAT SWITCH (2026-09-25, `monitor/mode.ts`): false draws no launcher, no panel and calls no brain.
   * Off by an explicit `chat: false` or the registry's `workspaceSwitch: "off"` stamp. Monitoring
   * is then all this embed does, if that switch is on. Absent means on (a document built by hand, the
   * wizard's own); readers ask `config.chat !== false`.
   */
  chat?: boolean;
  /**
   * THE MONITORING SWITCH: the journey and the faults, sent to the owner's Visitors tab. It IS
   * `capabilities.telemetry`, which is kept equal to it, because every reader of the old name keeps
   * working that way; an explicit `monitoring` in the document sets both. Absent means
   * `capabilities.telemetry`.
   */
  monitoring?: boolean;
  /** The special tools. Optional; readers ask `toolOn(config, key)`. */
  tools?: SiteTools;
  /**
   * THE BRAIN THE OWNER CHOSE. Absent, and
   * the two cloud modes, answer on the workspace (the worker picks the model); `local` is the visitor's
   * own browser, so no workspace brain is attached and the panel offers the on-device model.
   */
  brain?: { mode: BrainMode; modelId?: string };
  /** The opt-in visitor details (2026-09-27): sent once per tab after registering, and only when true. */
  visitorDetails?: true;
  /**
   * WHAT THE HEADER SHOWS BEFORE THE AGENT'S NAME:
   * `face`, `logo` or `name`, exactly as the owner chose it. Absent is `face`. The choice is kept as given
   * and resolved where it is drawn, so a `logo` chosen before there is a logo is still `logo` later.
   */
  header?: { identity: HeaderIdentity };
}

export const LABEL_KEYS = ["catalog", "basket", "submit", "newRequest"] as const;
export type LabelKey = (typeof LABEL_KEYS)[number];

/** Which carrier the settings in force came from — shown in the owner panel. */
export type Carrier = "workspace" | "bundle" | "site-file" | "snippet" | "defaults";

export interface ResolvedSiteConfig {
  config: SiteConfig;
  carrier: Carrier;
  /** Human lines for the owner panel: a rejected site file, a clamped field, a ref mismatch. */
  notes: string[];
}

/** Hard caps. Lists are short on purpose: this is configuration, not a database. */
export const LIMITS = {
  listEntries: 16,
  nameChars: 64,
  pathChars: 256,
  introName: 64,
  introLine: 200,
  /** Suggested questions: three chips fit a phone-width panel on two lines; more is a menu. */
  introStarters: 3,
  introStarterChars: 80,
  /** The launcher pill is one line of furniture at the bottom of a page; longer wraps or clips. */
  launcherLabel: 32,
  knowledgeBytes: 256 * 1024,
  /** Pixels from a corner. Further in than a phone is wide is not an offset, it is a mistake. */
  offsetPx: 200,
  /** Path globs for "not here". The same twenty a trigger list is capped at. */
  hideOn: 20,
  /** A nudge is one short sentence; the panel behind it is where a conversation goes. */
  nudgeChars: 120,
  /** Two minutes. A bubble that waits longer than a visit is a bubble nobody sees. */
  nudgeAfterMs: 120_000,
  /** The worker's write door's cap on `privacyUrl`. */
  privacyUrl: 500,
  /** The console's cap on one button word (`labels`). */
  label: 32,
} as const;

/** The four button words: strings, trimmed, at most `LIMITS.label`, known keys only; undefined for none. */
export function labelsOf(v: unknown): SiteConfig["labels"] {
  if (!isRecord(v)) return undefined;
  const out: Partial<Record<LabelKey, string>> = {};
  for (const key of LABEL_KEYS) {
    const word = typeof v[key] === "string" ? (v[key] as string).trim() : "";
    if (word && word.length <= LIMITS.label) out[key] = word;
  }
  return Object.keys(out).length ? out : undefined;
}

/** An `https:` address of at most `LIMITS.privacyUrl` characters, or undefined. */
export function privacyUrlOf(v: unknown): string | undefined {
  const url = typeof v === "string" ? v.trim() : "";
  if (!url || url.length > LIMITS.privacyUrl) return undefined;
  try {
    return new URL(url).protocol === "https:" ? url : undefined;
  } catch {
    return undefined;
  }
}

export const DEFAULT_SITE_CONFIG: SiteConfig = {
  version: 1,
  depth: 2,
  includes: [],
  excludes: [],
  ttlDays: 7,
  doNotTouch: [],
  crawlAuthed: true,
  session: { kind: "none", cookies: [], storageKeys: [], logoutPaths: [] },
  intro: { name: "", line: "" },
  knowledge: [],
  language: "auto",
  capabilities: { ...DEFAULT_CAPABILITIES },
  appearance: defaultAppearance(),
  triggers: [],
};

/**
 * `"auto"`, `"en"`, or a language we have a file for. Anything else — a typo, a code we do not
 * speak — is `"auto"`, which is the answer that is never wrong: it reads the page the snippet is on.
 */
export function normaliseLanguage(v: unknown): string {
  if (typeof v !== "string") return "auto";
  const wanted = v.trim();
  if (wanted === "auto" || wanted === ENGLISH.code) return wanted;
  return languageByCode(wanted)?.code ?? "auto";
}

/**
 * A FRESH copy of the defaults, nested objects included.
 *
 * `{ ...DEFAULT_SITE_CONFIG }` is a shallow copy, and the day the defaults grew an `appearance`
 * object it became a copy that shares it: a caller that set `config.appearance.avatar` would have
 * been editing the module-level default for every later reader. Every route out of this file now
 * goes through here.
 */
export function defaultSiteConfig(): SiteConfig {
  return {
    ...DEFAULT_SITE_CONFIG,
    includes: [],
    excludes: [],
    doNotTouch: [],
    knowledge: [],
    session: { ...DEFAULT_SITE_CONFIG.session, cookies: [], storageKeys: [], logoutPaths: [] },
    capabilities: { ...DEFAULT_CAPABILITIES },
    appearance: defaultAppearance(),
    triggers: [],
  };
}

/** Raw 32 bytes, base64url, unpadded — the worker's `isLinkPub` by shape rather than by decoding. */
export const LINK_PUB_RE = /^[A-Za-z0-9_-]{43}$/;

const isRecord = (v: unknown): v is Record<string, unknown> =>
  typeof v === "object" && v !== null && !Array.isArray(v);

const clampInt = (v: unknown, lo: number, hi: number, fallback: number): number => {
  const n = typeof v === "number" ? Math.trunc(v) : Number.NaN;
  if (!Number.isFinite(n)) return fallback;
  return n < lo ? lo : n > hi ? hi : n;
};

const str = (v: unknown, max: number): string => (typeof v === "string" ? v.slice(0, max).trim() : "");

/** A cookie or storage key: a name, not a value, not a path. */
const nameList = (v: unknown): string[] => {
  if (!Array.isArray(v)) return [];
  const out: string[] = [];
  for (const raw of v) {
    const s = str(raw, LIMITS.nameChars);
    if (s && !/[\s;=]/.test(s) && !out.includes(s)) out.push(s);
    if (out.length >= LIMITS.listEntries) break;
  }
  return out;
};

/**
 * A path list. Same-origin and relative is the rule, so anything carrying a scheme, an authority or
 * a `..` segment is dropped rather than repaired — a "path" that could point at another host is the
 * one thing this file must never be able to say.
 */
export const pathList = (v: unknown, cap: number = LIMITS.listEntries): string[] => {
  if (!Array.isArray(v)) return [];
  const out: string[] = [];
  for (const raw of v) {
    const p = normalisePath(raw);
    if (p && !out.includes(p)) out.push(p);
    if (out.length >= cap) break;
  }
  return out;
};

/**
 * The capability block, re-typed key by key.
 *
 * Same rule as every other field and for the same reason: a document that says
 * `"documents": "yes"` must not become a yes. Anything that is not a boolean leaves the DEFAULT in
 * place — which for `documents` and `memory` is off — and says so in the owner's notes, and a key
 * that is not one of the eight is dropped and reported like any other unknown field.
 */
/**
 * ONE READER FOR A BLOCK OF SWITCHES (the capabilities, the special tools): the defaults, each known key
 * taken only as a boolean (anything else keeps the default, said by name), an unknown key dropped and
 * said. Shared so a second block costs `e.js` a call rather than a copy.
 */
function boolBlock<K extends string>(v: unknown, keys: readonly K[], defaults: Record<K, boolean>, name: string, notes: string[]): Record<K, boolean> {
  const out = { ...defaults };
  if (v === undefined) return out;
  if (!isRecord(v)) {
    notes.push(`${name} was not an object; the defaults were used`);
    return out;
  }
  const unknown = Object.keys(v).filter((k) => !(keys as readonly string[]).includes(k));
  if (unknown.length) notes.push(`${name}: unknown ${unknown.slice(0, 8).join(", ")} dropped`);
  for (const key of keys) {
    const given = v[key];
    if (given === undefined) continue;
    if (typeof given === "boolean") out[key] = given;
    else notes.push(`${name}.${key} is not true or false; the default was kept`);
  }
  return out;
}

function capabilityBlock(v: unknown, notes: string[]): SiteCapabilities {
  const out: SiteCapabilities = boolBlock(v, CAPABILITY_KEYS, DEFAULT_CAPABILITIES, "capabilities", notes);
  // `remember` writes a file, so memory without documents would name a tool that cannot be
  // registered (tools/index.ts states the rule). Said here rather than silently half-granted.
  if (out.memory && !out.documents) notes.push("capabilities.memory needs capabilities.documents; it stays off");
  // A switch whose door is shut: a lead and feedback post to the inbox (`messages`), and the task tools
  // sit on the workspace door (§OB3b). The answer is KEPT rather than rewritten (see each field's own
  // note), so these are notes and not corrections. One loop since 2026-09-25, to keep `e.js` in budget.
  for (const [key, door] of [["leads", "messages"], ["feedback", "messages"], ["tasks", "workspace"]] as const) {
    if (out[key] && !out[door]) notes.push(`capabilities.${key} does nothing with capabilities.${door} off`);
  }
  /**
   * `telemetry` AND `errorsToAgent` GET NO NOTE, and that is deliberate.
   *
   * `notes` is a list of things that are WRONG with the document — a rejected file, a clamped number, a
   * grant that cannot be honoured — and the wizard's review reads it back as such. A permanent sentence
   * about a capability the owner deliberately turned on would be noise in that list on every single
   * load, for ever.
   *
   * The consequence an owner must not discover afterwards — that turning `telemetry` on changes what
   * the panel PROMISES their visitors — is said where they turn it on (`capabilityRows`, the wizard's
   * "What it may do") and shown on the visitors' own screens (`journey/consent.ts`, `footerNote`).
   * Neither of them has a dependency on `messages` either: the journey posts through its own route.
   */
  return out;
}

/**
 * The appearance block, re-typed.
 *
 * The avatar goes through `parseAvatarChoice`, which is strict by design: a document that says
 * `{ kind: "bloub", shape: "banana" }` gets the 00 face and a note, never a half-built choice and
 * never an exception — this runs inside a stranger's page on every load.
 */
export function normaliseAppearance(v: unknown, notes: string[] = []): SiteAppearance {
  const out = defaultAppearance();
  if (v === undefined) return out;
  if (!isRecord(v)) {
    notes.push("appearance was not an object; the 00 face was used");
    return out;
  }
  const known = new Set([
    "avatar", "launcherLabel", "position", "offset", "launcher", "size", "theme", "accent",
    "radius", "panel", "hideOn", "nudge", "replyDot",
  ]);
  const unknown = Object.keys(v).filter((k) => !known.has(k));
  if (unknown.length) notes.push(`unknown appearance field(s) dropped: ${unknown.slice(0, 8).join(", ")}`);

  if (v.avatar !== undefined) {
    const choice = parseAvatarChoice(v.avatar);
    if (choice) out.avatar = choice;
    else notes.push("appearance.avatar is not a face this build can draw; the 00 face was used");
  }
  // Cut to the pill's 32 characters, as it always was, and now SAID: the worker's write door
  // refuses a longer one (or one that is not text) by name, and the two validators share fixtures.
  if (v.launcherLabel !== undefined && !(typeof v.launcherLabel === "string" && v.launcherLabel.trim().length <= LIMITS.launcherLabel)) {
    notes.push("appearance.launcherLabel is not a word of at most 32 characters");
  }
  const label = str(v.launcherLabel, LIMITS.launcherLabel);
  if (label) out.launcherLabel = label;

  /**
   * ONE SHAPE FOR SIX FIELDS. Each is a word out of a short list, and the answer to anything else — a
   * typo, a number, a value from a newer build — is the DEFAULT plus a note, never a half-applied
   * attribute: these words are written onto `.mini` as `data-*`, and a `data-pos="bottom-middle"`
   * would match no rule at all and leave the widget in the top-left corner of somebody's page.
   */
  const word = <T extends string>(key: string, list: readonly T[], fallback: T): T => {
    const given = v[key];
    if (given === undefined) return fallback;
    if (typeof given === "string" && (list as readonly string[]).includes(given)) return given as T;
    notes.push(`appearance.${key} is not one of ${list.join(", ")}; "${fallback}" was used`);
    return fallback;
  };
  out.position = word("position", MINI_POSITIONS, out.position);
  out.launcher = word("launcher", MINI_LAUNCHERS, out.launcher);
  out.size = word("size", MINI_SIZES, out.size);
  out.theme = word("theme", MINI_THEMES, out.theme);
  out.radius = word("radius", MINI_RADII, out.radius);
  out.panel = word("panel", MINI_PANELS, out.panel);

  if (v.offset !== undefined) {
    const o = isRecord(v.offset) ? v.offset : {};
    out.offset = {
      x: clampInt(o.x, 0, LIMITS.offsetPx, out.offset.x),
      y: clampInt(o.y, 0, LIMITS.offsetPx, out.offset.y),
    };
  }
  // The bloub's own rule (`avatars/choice.ts`), because it is the same question: a colour an owner
  // typed, going straight into a CSS variable. Anything else keeps the mint token — which is TWO
  // hexes, light and dark, and is therefore never written down in this file.
  if (isHexColor(v.accent)) out.accent = v.accent;
  else if (v.accent !== undefined) notes.push("appearance.accent is not a hex colour; the mint accent was kept");
  out.hideOn = pathList(v.hideOn, LIMITS.hideOn);
  if (typeof v.replyDot === "boolean") out.replyDot = v.replyDot;
  const nudge = nudgeBlock(v.nudge, notes);
  if (nudge) out.nudge = nudge;
  return out;
}

/** The bubble beside the launcher. A nudge with no words is not a nudge, so it is dropped whole. */
function nudgeBlock(v: unknown, notes: string[]): MiniNudge | undefined {
  const given = isRecord(v) ? v : {};
  const text = str(given.text, LIMITS.nudgeChars);
  if (!text) {
    if (v !== undefined) notes.push("appearance.nudge has nothing to say and was dropped");
    return undefined;
  }
  return {
    text,
    afterMs: clampInt(given.afterMs, 0, LIMITS.nudgeAfterMs, DEFAULT_NUDGE_MS),
    once: given.once === "always" ? "always" : "session",
  };
}

/**
 * The owner's suggested questions, re-typed: strings only, trimmed, non-empty, each ≤ 80 characters
 * (a longer one is dropped whole rather than cut mid-word), no duplicates, at most three. `{}` when
 * there are none, so a document without the field stays byte-identical to what it was.
 */
function starterList(raw: unknown, notes: string[]): { starters?: string[] } {
  if (raw === undefined) return {};
  if (!Array.isArray(raw)) {
    notes.push("intro.starters is not a list; no suggested questions");
    return {};
  }
  const out: string[] = [];
  for (const item of raw) {
    if (typeof item !== "string") continue;
    const q = item.trim().replace(/\s+/g, " ");
    if (!q || q.length > LIMITS.introStarterChars || out.includes(q)) continue;
    out.push(q);
    if (out.length === LIMITS.introStarters) break;
  }
  if (out.length < raw.length) notes.push(`intro.starters kept ${out.length} of ${raw.length}`);
  return out.length ? { starters: out } : {};
}

/**
 * The owner's per-page questions, re-typed: at most 20 entries, each a same-origin path (a
 * trailing `/*` for a section) and one to three questions under `starterList`'s rules. An entry that is
 * wrong is dropped whole and said in the notes. `{}` when there are none, as `starterList` does.
 */
function startersByPathList(raw: unknown, notes: string[]): { startersByPath?: StartersForPath[] } {
  if (raw === undefined) return {};
  if (!Array.isArray(raw)) {
    notes.push("intro.startersByPath is not a list; no per-page questions");
    return {};
  }
  const out: StartersForPath[] = [];
  for (const item of raw.slice(0, 20)) {
    const entry = isRecord(item) ? item : {};
    const path = typeof entry.path === "string" ? entry.path.trim() : "";
    const shapeOk = path.startsWith("/") && !path.startsWith("//") && !/[?#\s]/.test(path) && (!path.includes("*") || /^[^*]*\/\*$/.test(path)) && path.length <= LIMITS.pathChars;
    const { starters } = starterList(entry.starters, []);
    if (!shapeOk || !starters || out.some((e) => e.path === path)) continue;
    out.push({ path, starters });
  }
  if (out.length < raw.length) notes.push(`intro.startersByPath kept ${out.length} of ${raw.length}`);
  return out.length ? { startersByPath: out } : {};
}

export function normalisePath(raw: unknown): string | null {
  const s = str(raw, LIMITS.pathChars);
  if (!s) return null;
  if (s.includes("://") || s.startsWith("//") || s.includes("\\")) return null;
  const p = s.startsWith("/") ? s : `/${s}`;
  if (p.split("/").some((seg) => seg === "..")) return null;
  return p;
}

/** The brain's three modes, in the shared fixtures' order (`vocabulary.brainModes`). */
export const BRAIN_MODES = ["local", "recommended", "model"] as const;
export type BrainMode = (typeof BRAIN_MODES)[number];

/** `brain`, re-typed; a bad one is dropped with a note naming the field (the worker refuses the same ones). */
function brainOf(v: unknown, tools: SiteTools | undefined, notes: string[]): SiteConfig["brain"] {
  if (v == null) return;
  const { mode, modelId } = (isRecord(v) ? v : {}) as { mode?: BrainMode; modelId?: string };
  const bad = !BRAIN_MODES.includes(mode!)
    ? "brain"
    : mode === "model" && !/^[\w.-]+\/[\w.:-]+$/.test(String(modelId))
      ? "brain.modelId"
      : mode === "local" && tools?.localAi === false
        ? "brain"
        : "";
  if (bad) return void notes.push(`${bad} ignored`);
  return mode === "model" ? { mode, modelId } : { mode: mode! };
}

/**
 * Re-type a parsed `site.json` into a `SiteConfig`. Never throws: a malformed document degrades
 * field by field to the defaults and says so in `notes`.
 */
export function validateSiteConfig(input: unknown): { config: SiteConfig; notes: string[] } {
  const notes: string[] = [];
  if (!isRecord(input)) return { config: defaultSiteConfig(), notes: ["settings were not an object; defaults used"] };

  const known = new Set([
    "version", "ref", "linkPub", "appId", "depth", "includes", "excludes", "ttlDays", "doNotTouch",
    "crawlAuthed", "session", "intro", "knowledge", "language", "capabilities", "appearance",
    "triggers", "privacyUrl", "labels", "chat", "monitoring", "workspaceSwitch", "ownerKind", "tools",
    "brain", "visitorDetails", "header",
  ]);
  const dropped = Object.keys(input).filter((k) => !known.has(k));
  if (dropped.length) notes.push(`unknown field(s) dropped: ${dropped.slice(0, 8).join(", ")}`);

  const sessionIn = isRecord(input.session) ? input.session : {};
  const kinds: SessionKind[] = ["cookie", "localStorage", "temporary", "none"];
  const kind = kinds.includes(sessionIn.kind as SessionKind) ? (sessionIn.kind as SessionKind) : "none";
  if (sessionIn.kind !== undefined && kind !== sessionIn.kind) notes.push(`session.kind "${String(sessionIn.kind)}" is not a kind; "none" used`);

  const introIn = isRecord(input.intro) ? input.intro : {};
  const ref = typeof input.ref === "string" && /^ia_[a-z0-9_]{4,64}$/i.test(input.ref) ? input.ref : undefined;
  // 32 bytes of base64url is exactly 43 characters, unpadded. Checked by shape here so a typo is a
  // note in the owner panel rather than a `bad_link_pub` from a worker they cannot see.
  const linkPub = typeof input.linkPub === "string" && LINK_PUB_RE.test(input.linkPub) ? input.linkPub : undefined;
  if (input.linkPub !== undefined && !linkPub) {
    notes.push("linkPub is not an ed25519 public key (43 base64url characters); registration will be refused");
  }

  // The same shape `registry/state.ts` re-types an id with, for the same reason: this one is put in
  // a URL the embed then calls, so a document that says anything else says nothing.
  const appId = typeof input.appId === "string" && /^iaa_[A-Za-z0-9_-]{1,60}$/.test(input.appId) ? input.appId : undefined;
  if (input.appId !== undefined && !appId) notes.push("appId is not an app id (iaa_…); it was dropped");

  const privacyUrl = privacyUrlOf(input.privacyUrl);
  const labels = labelsOf(input.labels);
  if (input.privacyUrl !== undefined && input.privacyUrl !== null && input.privacyUrl !== "" && !privacyUrl) notes.push("privacyUrl is not an https address of at most 500 characters; it was dropped");

  const depth = clampInt(input.depth, 1, 2, DEFAULT_SITE_CONFIG.depth);
  if (input.depth !== undefined && depth !== input.depth) notes.push(`depth clamped to ${depth} (1–2)`);
  const ttlDays = clampInt(input.ttlDays, 1, 365, DEFAULT_SITE_CONFIG.ttlDays);
  if (input.ttlDays !== undefined && ttlDays !== input.ttlDays) notes.push(`ttlDays clamped to ${ttlDays} (1–365)`);

  // CHAT AND MONITORING (2026-09-25): read by the one rule in `monitor/mode.ts`, and the monitoring
  // switch written back onto `capabilities.telemetry` so every reader of the old name agrees with it.
  const capabilities = capabilityBlock(input.capabilities, notes);
  const monitoring = monitoringOn(input);
  capabilities.telemetry = monitoring;
  const chat = chatOn(input);
  let tools = toolsBlock(input.tools, notes);
  const brain = brainOf(input.brain, tools, notes);
  if (input.ownerKind === "workspace" && brain?.mode !== "local" && (input.tools as Partial<SiteTools> | undefined)?.localAi !== true) {
    tools = { ...(tools ?? DEFAULT_TOOLS), localAi: false };
  }
  if (input.visitorDetails != null && typeof input.visitorDetails !== "boolean") notes.push("visitorDetails ignored");
  if (!chat) notes.push(input.workspaceSwitch === "off" ? "the workspace's website switch is off: no chat on this site" : "chat is switched off for this site");

  const config: SiteConfig = {
    version: clampInt(input.version, 1, 1_000_000, 1),
    ...(ref ? { ref } : {}),
    ...(linkPub ? { linkPub } : {}),
    ...(appId ? { appId } : {}),
    depth,
    includes: pathList(input.includes),
    excludes: pathList(input.excludes),
    ttlDays,
    doNotTouch: pathList(input.doNotTouch),
    crawlAuthed: typeof input.crawlAuthed === "boolean" ? input.crawlAuthed : true,
    session: {
      kind,
      cookies: kind === "cookie" ? nameList(sessionIn.cookies) : [],
      storageKeys: kind === "localStorage" ? nameList(sessionIn.storageKeys) : [],
      logoutPaths: pathList(sessionIn.logoutPaths),
    },
    intro: {
      name: str(introIn.name, LIMITS.introName),
      line: str(introIn.line, LIMITS.introLine),
      ...starterList(introIn.starters, notes),
      ...(introIn.askName === true ? { askName: true } : {}),
      ...startersByPathList(introIn.startersByPath, notes),
      ...(introIn.suggestPerPage === false ? { suggestPerPage: false as const } : {}),
    },
    knowledge: pathList(input.knowledge),
    language: normaliseLanguage(input.language),
    capabilities,
    appearance: normaliseAppearance(input.appearance, notes),
    // Rule by rule, dropped WHOLE where one is unusable and named in the owner's notes when it is —
    // `journey/triggers.ts` argues why half-keeping a rule is the dangerous shape.
    triggers: validateTriggers(input.triggers, notes),
    ...(privacyUrl ? { privacyUrl } : {}),
    ...(labels ? { labels } : {}),
    // Written only when they say something the document's other keys do not: a round trip of a document
    // without them is byte-identical (the wizard's own output, the demo's).
    ...(chat ? {} : { chat: false }),
    ...(typeof input.monitoring === "boolean" ? { monitoring } : {}),
    ...(tools ? { tools } : {}),
    ...(brain ? { brain } : {}),
    ...(input.visitorDetails === true ? { visitorDetails: true as const } : {}),
    ...headerOf(input.header, notes),
  };
  return { config, notes };
}

/**
 * `header: { identity }` as the worker's write door reads it: absent or null is no choice (the face); one of
 * the three is kept as given; anything else is refused by name and the face stands.
 */
function headerOf(raw: unknown, notes: string[]): { header?: { identity: HeaderIdentity } } {
  // Anything without an `identity` (absent, null, not an object) is no choice: the face. The worker's
  // write door refuses a malformed one by name; the embed, reading a stranger's page, just draws the face.
  const identity = (raw as { identity?: unknown } | null | undefined)?.identity;
  if (identity == null) return {};
  if (!isHeaderIdentity(identity)) {
    notes.push("header.identity is unknown");
    return {};
  }
  return { header: { identity } };
}

/** `data-site='<base64url site.json>'` — the carrier for hosts where only a script tag can be pasted. */
export function decodeDataSite(attr: string): unknown | null {
  try {
    const b64 = attr.replace(/-/g, "+").replace(/_/g, "/");
    const pad = b64 + "=".repeat((4 - (b64.length % 4)) % 4);
    const bin = typeof atob === "function" ? atob(pad) : Buffer.from(pad, "base64").toString("binary");
    const bytes = Uint8Array.from(bin, (c) => c.charCodeAt(0));
    return JSON.parse(new TextDecoder().decode(bytes));
  } catch {
    return null;
  }
}

// `loaderAppId` (the short snippet's app id) lives in `site-config-id.ts` since 2026-09-25, so the
// monitoring loader can read a file name without carrying this validator.
export { loaderAppId };

/**
 * IS THE OWNER'S GEAR OFFERED ON THIS SITE? (website chat P0, 2026-09-25)
 *
 * No for an app a WORKSPACE owns: its snippet carries `appId` and no `linkPub` (see `appId` above), its
 * settings live in the workspace (the Overblast console, the phone, the Mac), and there is no link key
 * in any browser that could save what a gear wizard produced. Drawing the gear there showed every
 * visitor an "Owner setup" button that could only ever end in a file nobody would upload. A 00 Mini's
 * own snippet (no `appId`, or one with its `linkPub`) keeps it: the gear is how that owner sets up.
 */
export function ownerSetupOffered(snippet: unknown, loaderAppId: string | null = null, carrier: Carrier | null = null): boolean {
  if (loaderAppId || carrier === "workspace") return false;
  if (!snippet || typeof snippet !== "object" || Array.isArray(snippet)) return true;
  const s = snippet as { appId?: unknown; linkPub?: unknown };
  const workspaceOwned = typeof s.appId === "string" && s.appId.length > 0 && !s.linkPub;
  return !workspaceOwned;
}

export function encodeDataSite(config: unknown): string {
  const bytes = new TextEncoder().encode(JSON.stringify(config));
  let bin = "";
  for (const b of bytes) bin += String.fromCharCode(b);
  const b64 = typeof btoa === "function" ? btoa(bin) : Buffer.from(bin, "binary").toString("base64");
  return b64.replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

export interface CarrierInput {
  /**
   * CARRIER 1 SINCE 2026-09-18: the settings the REGISTRY serves for this app, from
   * `GET <base>/apps/:id/site-config`.
   *
   * It is above the signed bundle because a WORKSPACE cannot sign one: the bundle's signature is the
   * owner's link key and it lives in a single browser, so an owner who saves their website agent's
   * settings from a workspace (or from another machine) has nowhere else to put them. The route
   * itself answers the workspace-authored document first and the bundle's own `site.json` second, so
   * a site with no workspace behind it resolves to exactly what it resolved to before.
   */
  remote?: unknown | null;
  /**
   * WHICH DOCUMENT THAT DOOR ANSWERED: the worker's `source`, `workspace` or `bundle`. The
   * carrier is `bundle` when the door answered the agent's own published `site.json`, so "managed in
   * the workspace" (`panel/managed.ts`) is said only where a workspace document is actually in force.
   * Absent or anything else (a copy held from before, a host serving the bare file) reads as the
   * workspace's, which is what this carrier has always been called.
   */
  remoteSource?: string | null;
  /** Phase 3: the claimed app's signed public bundle. The typed hook is here now, unfed. */
  bundle?: unknown | null;
  /** GET /.well-known/infinite-agent.json, same origin. */
  siteFile?: unknown | null;
  /** The `data-site` attribute, already base64url-decoded. */
  snippet?: unknown | null;
  /** The ref the loaded script carries; a site file naming another ref is ignored. */
  ref?: string;
  /**
   * The app id the short snippet's file name carries (`loaderAppId`). A site file that names THIS app
   * is this app's, whatever ref it also names: the workspace's verification file carries both.
   */
  appId?: string | null;
}

/**
 * Pick the settings in force. The first carrier that yields a usable document wins; a site file
 * whose `ref` names a different app is not merged, not partially used — it is ignored, and the
 * owner panel says so, because a mismatch means the file belongs to somebody else's snippet.
 */
export function resolveSiteConfig(input: CarrierInput): ResolvedSiteConfig {
  const notes: string[] = [];

  if (input.remote != null) {
    const { config, notes: n } = validateSiteConfig(input.remote);
    return { config, carrier: input.remoteSource === "bundle" ? "bundle" : "workspace", notes: [...notes, ...n] };
  }

  if (input.bundle != null) {
    const { config, notes: n } = validateSiteConfig(input.bundle);
    return { config, carrier: "bundle", notes: [...notes, ...n] };
  }

  if (input.siteFile != null) {
    const { config, notes: n } = validateSiteConfig(input.siteFile);
    const sameApp = !!input.appId && config.appId === input.appId;
    if (input.ref && config.ref && config.ref !== input.ref && !sameApp) {
      notes.push(
        `the site file at /.well-known/infinite-agent.json names ref ${config.ref}, but this page loads ${input.ref} — the file was ignored`,
      );
    } else {
      return { config, carrier: "site-file", notes: [...notes, ...n] };
    }
  }

  if (input.snippet != null) {
    const { config, notes: n } = validateSiteConfig(input.snippet);
    return { config, carrier: "snippet", notes: [...notes, ...n] };
  }

  return { config: defaultSiteConfig(), carrier: "defaults", notes };
}
