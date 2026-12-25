/**
 * The owner's setup, as a WIZARD — one question a screen, in order, with a review at the end.
 * The modal that renders it is setup.ts; everything decidable without a DOM is here.
 *
 */

import {
  DEFAULT_TOOLS,
  LIMITS,
  normalisePath,
  type MiniLauncher,
  type MiniLook,
  type MiniPanelStyle,
  type MiniPosition,
  type MiniRadius,
  type MiniSize,
  type MiniTheme,
  type SiteAppearance,
  type SiteCapabilities,
  type SiteConfig,
  type SiteTools,
} from "../site-config.js";
import { AVATAR_BLOUB_SHAPES, type AvatarBloubShape, type AvatarChoice, type PixelFaceName } from "../../../src/avatars/choice.js";
import { t } from "../../../src/i18n/i18n.js";
import { PICKABLE_LANGUAGES } from "../../../src/i18n/languages.js";
import { MAX_TRIGGERS, SAY_MAX, type Trigger } from "../journey/triggers.js";
import {
  WELL_KNOWN_PATH,
  buildSiteConfig,
  defaultAnswers,
  siteFileText,
  snippetFor,
  type SetupAnswers,
} from "./setup-model.js";

export type WizardStepId = "intro" | "read" | "capabilities" | "looks" | "triggers" | "knowledge" | "review";

export interface WizardStep {
  id: WizardStepId;
  /** The word in the progress row. One word where it can be, because six must fit on a phone. */
  label: string;
  /** The one question this screen asks. */
  title: string;
  /** The line under it. Short, plain, and true. */
  help: string;
  /** Optional steps show a Skip; nothing in them is needed to finish. */
  optional: boolean;
}

/**
 * The seven screens, in the reader's language.
 *
 * A FUNCTION AND NOT A CONST ARRAY, since 2026-09-11: a const is built when this module loads, and
 * that is before `renderSetup` has put the panel's translation table into this bundle
 * (src/i18n/i18n.ts — `m/setup.js` is a separate bundle with a table of its own). Seven small objects
 * per paint is nothing; seven English strings on a Portuguese screen is the bug this shape removes.
 */
export function wizardSteps(): WizardStep[] {
  return [
    {
      id: "intro",
      label: t("Line"),
      title: t("The line under the name"),
      help: t("What a visitor reads at the top of the panel. The name itself is on the Looks screen."),
      optional: false,
    },
    {
      id: "read",
      label: t("Reading"),
      title: t("What it may read"),
      help: t("It only ever reads this one site. Here you say how much of it, and what to leave alone."),
      optional: false,
    },
    {
      id: "capabilities",
      label: t("Doing"),
      title: t("What it may do"),
      help: t("Reading is one half; this is the other. Two of these start off, and stay off unless you say so."),
      optional: false,
    },
    {
      id: "looks",
      label: t("Looks"),
      title: t("What it looks like"),
      help: t("Its face, its name, the word on the button that opens it, the language it speaks and the brain that answers."),
      optional: false,
    },
    {
      // AFTER LOOKS, and before Knowledge. An owner who has just decided what the
      // agent looks like is in the mood to decide what it SAYS; the knowledge files are a different
      // afternoon's job, which is why they are the optional screen and this one sits in front of them.
      id: "triggers",
      label: t("Rules"),
      title: t("Say something when…"),
      help: t("Have it speak up on its own — on a page, after a while, at an error. Nothing here is needed."),
      optional: true,
    },
    {
      id: "knowledge",
      label: t("Knowledge"),
      title: t("Knowledge and persona"),
      help: t("Text files on your own site the agent may quote. You can skip this and add them later."),
      optional: true,
    },
    {
      id: "review",
      label: t("Install"),
      title: t("Review and install"),
      help: t("Every answer, then the two ways to carry it. Either one works; you do not need both."),
      optional: false,
    },
  ];
}

/**
 * Which brain the owner picked on step 4.
 *
 * `router` is the ONLY value that involves an account, it is offered only when this build can talk
 * to a registry at all, and it is never the default. A site set up on `local` is finished.
 */
export type BrainChoice = "local" | "router" | "later";

/**
 * WHICH ENTRY OF THE LOOKS ROW the owner is on — the six kinds `avatars/looks.ts` lists.
 *
 * The levers a kind needs (a pixel drawing's name, a bloub's body and colour) are held on the answers
 * BESIDE this rather than only inside the avatar, so that arrowing past a face and coming back does
 * not lose a colour somebody just picked. The avatar itself is always derived — `looksAvatar` is the
 * one value that is written, and nothing downstream keeps a second copy of it.
 */
export type LooksChoice = "pixel" | "bloub" | "picture" | "image" | "icon" | "none";

/**
 * THE EIGHTEEN COLOURS the Looks screen offers: upstream's twelve, then this app's six accents.
 *
 * WRITTEN OUT AS LITERALS, like the shape names in `src/avatars/choice.ts` and the pixel cells in
 * `panel/avatar-seam.ts`. `catalog.ts` assembles the same eighteen for the app, and importing it here
 * would pull `bloub/bloub.ts` and the ~50 KB vendored engine into `m/setup.js` — a second copy of it,
 * beside the one `m/avatar.js` already carries, for a screen that draws swatches. `setup-wizard.test.ts`
 * asserts this list against `BLOUB_COLORS` hex for hex, so the duplication cannot drift.
 *
 * `id` IS WHAT IS STORED, which is why the six accents carry their hex as their id: upstream's twelve
 * have ids `resolveBloubColor` resolves, and ours are tokens it knows nothing about.
 *
 * (The twelve hexes were WRONG here until 2026-09-11 — five of them were this app's accents rather
 * than upstream's, so the swatch an owner pressed was not the colour the face came out. They are the
 * engine's own values now, which is what the new test pins.)
 *
 * A FUNCTION for the same reason `wizardSteps` is one: the NAMES are read by a person and a const
 * would fix them in English at module-load, before this bundle has a translation table.
 */
export function looksColors(): { id: string; name: string; hex: string }[] {
  return [
    { id: "encre", name: t("Ink"), hex: "#0a0a0c" },
    { id: "brun", name: t("Brown"), hex: "#8b5e3c" },
    { id: "rouge", name: t("Red"), hex: "#e8483f" },
    { id: "orange", name: t("Orange"), hex: "#f08a24" },
    { id: "ambre", name: t("Amber"), hex: "#f0b429" },
    { id: "vert", name: t("Green"), hex: "#3ecf8e" },
    { id: "turquoise", name: t("Turquoise"), hex: "#2fbfa0" },
    { id: "bleu", name: t("Blue"), hex: "#3b93f0" },
    { id: "violet", name: t("Violet"), hex: "#8b5cf6" },
    { id: "rose", name: t("Pink"), hex: "#e152b0" },
    { id: "gris", name: t("Grey"), hex: "#a3a3a3" },
    { id: "creme", name: t("Cream"), hex: "#f1efe9" },
    { id: "#4ade9b", name: t("00 Mint"), hex: "#4ade9b" },
    { id: "#5cc8e8", name: t("00 Cyan"), hex: "#5cc8e8" },
    { id: "#ecc36b", name: t("00 Amber"), hex: "#ecc36b" },
    { id: "#f0555f", name: t("00 Coral"), hex: "#f0555f" },
    { id: "#e879c9", name: t("00 Magenta"), hex: "#e879c9" },
    { id: "#8b8b96", name: t("00 Slate"), hex: "#8b8b96" },
  ];
}

/** The ids alone, in the order the screen offers them — needed where no word is shown. */
export const LOOKS_COLOR_IDS = [
  "encre", "brun", "rouge", "orange", "ambre", "vert", "turquoise", "bleu", "violet", "rose", "gris", "creme",
  "#4ade9b", "#5cc8e8", "#ecc36b", "#f0555f", "#e879c9", "#8b8b96",
] as const;

export interface WizardAnswers extends SetupAnswers {
  brain: BrainChoice;
  /** Which entry of the row the owner is on, kept apart from `avatar` so the levers survive it. */
  looks: LooksChoice;
  /** Which of the five pixel drawings, when the row is on a pixel entry. The mark is the default. */
  looksFace: PixelFaceName;
  looksShape: AvatarBloubShape;
  looksColor: string;
  /**
   * The persona file — one path, kept apart from `knowledge` so the wizard can ask for it by name
   * and suggest the standard place for it. It is merged into `knowledge` (first, deduped) when the
   * document is built: `site.json` has one list, and adding a field to it would be a field the
   * loader's validator drops.
   */
  personaPath: string;
}

/**
 * The toggles of step 3, each with ONE honest line.
 *
 * The line for `documents` is the one that matters and it is written to be read twice: what the
 * agent would write is a file in its own thread folder, in memory, on the VISITOR's device — never
 * a file on the owner's site, which nothing in this product can write to at all.
 */
export interface CapabilityRow {
  key: keyof SiteCapabilities;
  label: string;
  line: string;
}

export function capabilityRows(): CapabilityRow[] {
  return [
    {
      key: "search",
      label: t("Search this site"),
      line: t("Reads its index of your pages and answers from them. With this off it cannot look anything up."),
    },
    {
      key: "navigate",
      label: t("Open and describe pages"),
      line: t("Takes the visitor to a page of this site and says what is on it. Same origin only, always."),
    },
    {
      key: "highlight",
      label: t("Point at things"),
      line: t("Outlines a control on the page it is on. It never presses it — the visitor does."),
    },
    {
      key: "messages",
      label: t("Send you a message"),
      line: t("A lead, a question or a task, after the visitor confirms it word for word. Needs registering first."),
    },
    {
      key: "leads",
      label: t("Ask for contact details"),
      line: t("Shows a short form for a name, email or phone when you are away or it cannot answer. Needs sending you a message on as well."),
    },
    {
      // The line names the two halves of what pressing the pointer does — the ring on the host page
      // and the note in the owner's inbox — because they are two different things to say yes to, and
      // it ends on the same sentence `leads` ends on, for the same reason: one door, one dependency.
      key: "feedback",
      label: t("Point and send feedback"),
      line: t("Puts a pointer in the composer: the visitor clicks anything on the page and sends you a note about it. Needs sending you a message on as well."),
    },
    {
      // The line names the three things that travel and the one thing that never does, and it ends on
      // the sentence the owner most needs before pressing it: their visitors are told. The consent hook
      // is named here because the wizard is where a person building a cookie banner will look for it.
      key: "telemetry",
      // MONITORING: the same switch under its new name, and the line now names the
      // failures it records and how long they are kept, because that is what an owner is agreeing to.
      label: t("Monitoring: see what visitors do"),
      line: t(
        "Sends you each visit as one timeline (pages, single-page app routes included, clicks, scroll, screen size and the chat) and what went wrong: console errors and warnings, files that failed to load, failed requests (the address without its query, the status and the time) and anything your security policy blocked. Never what visitors type, and never a request's body or headers. Kept for 35 days. The panel tells visitors their visit is shared with you, and a browser asking not to be tracked is obeyed. Your cookie banner can call window.__00mini.consent(false) to stop it.",
      ),
    },
    {
      key: "errorsToAgent",
      label: t("Let it read this page's errors"),
      line: t(
        "The agent sees the console errors on the page the visitor is standing on, so it can answer why something is broken. Nothing is sent anywhere — this one stays on their device.",
      ),
    },
    {
      // THE TRUTH SINCE THE ALLOW-LIST: on a website these open the
      // read-only light table (`read`, `ls`, `grep`, `find`) over the visit's own thread folder, and
      // nothing that writes — `write`, `edit` and `remember` never reach a model in the embed. The rows
      // said "create and edit" and "keeps notes", which the embed has never been able to do.
      key: "documents",
      label: t("Read its working files"),
      line: t("Lets it read, list and search the files in its own thread folder on the visitor's device. It never writes a file, and never touches your site."),
    },
    {
      key: "memory",
      label: t("Remember things"),
      line: t("Kept for a later version: a website agent writes no notes today, so this changes nothing yet. Needs its working files on as well."),
    },
    {
      // The two workspace rows (2026-09-17). Both lines end on the same condition, because both are
      // answers about something most sites do not have: with no Overblast workspace linked to this
      // site neither changes anything at all, and the row has to say so where it is read.
      key: "workspace",
      label: t("Use your Overblast workspace"),
      line: t(
        "Answers on your workspace's brain and its knowledge, and puts each conversation in your website inbox where your team can take over. Does nothing until a workspace is linked to this site.",
      ),
    },
    {
      key: "tasks",
      label: t("Take bookings and orders"),
      line: t(
        "Lets a visitor fill one of your public forms through the chat: a booking, an order, a request. It reaches your task list as the visitor, never as you. Needs your workspace on as well.",
      ),
    },
    {
      // Website chat phase 3: off by default, because a picture is kept in the workspace.
      key: "attachments",
      label: t("Take pictures from visitors"),
      line: t("Lets a visitor add a picture to a form in the chat, kept in your workspace's storage. Pictures only, up to 5 MB. Needs your workspace on as well."),
    },
  ];
}

/**
 * THE SWITCH UNDER MONITORING, drawn right after the Monitoring
 * row because it only ever acts on what monitoring delivered: with it off it does nothing, so the screen
 * disables it and says why (`monitoringOffReason`). ONE switch for the visitor's bubble and the email to the
 * site's team (the retired `tools.errorEmail` has no row). Its line is the console's, adapted: a 00 Mini
 * site that is not linked to an Overblast workspace has nobody the registry could write to, so it says the
 * email starts once one is linked. A list, so a later row under Monitoring has a place to go.
 */
export interface MonitoringToolRow {
  key: keyof Pick<SiteTools, "reassure">;
  label: string;
  line: string;
}

export function monitoringToolRows(): MonitoringToolRow[] {
  return [
    {
      key: "reassure",
      label: t("Reassure after a server error"),
      line: t(
        "When a request to your site fails with a server error (5xx) or one of its scripts crashes, the chat tells the visitor, who can add a note, and we email your team once this site is linked to an Overblast workspace. Needs Monitoring on.",
      ),
    },
  ];
}

/** Why the row above is greyed out, said under it while Monitoring is off. */
export const monitoringOffReason = (): string => t("Off while Monitoring is off. Turn Monitoring on to use it.");

/** The review's one line for the row: what happens after a server error, in words. */
export function afterErrorLine(answers: Pick<WizardAnswers, "capabilities" | "tools">): string {
  if (!answers.capabilities.telemetry) return t("nothing — Monitoring is off");
  return answers.tools.reassure ? t("the chat reassures the visitor") : t("nothing");
}

export const PERSONA_SUGGESTION = "/.well-known/infinite-agent/persona.md";
/** What the site file is saved as. The path it goes to is `WELL_KNOWN_PATH`. */
export const SITE_FILE_NAME = "infinite-agent.json";

export function defaultWizardAnswers(origin: string): WizardAnswers {
  return {
    ...defaultAnswers(origin),
    brain: "local",
    looks: "pixel",
    // The mark, which is `defaultAvatarChoice()` and the entry the row opens centred on.
    looksFace: "00",
    looksShape: AVATAR_BLOUB_SHAPES[0],
    looksColor: LOOKS_COLOR_IDS[0],
    personaPath: "",
    triggers: [],
  };
}

/**
 * The face these Looks answers describe. THE ONE PLACE the levers become one value, so nothing
 * downstream has to keep `avatar` and the row's position in step by hand.
 *
 * The `picture` branch is the only one that reads `avatar` back: a custom pixel face — a picture the
 * owner reduced on this screen, or one a hand-written `site.json` carried, or one copied out of an
 * agent that came off a Mac — cannot be described by a lever, so it is carried as itself. Every other
 * branch is built from the levers, which is what makes arrowing through the row lossless.
 */
export function looksAvatar(
  answers: Pick<WizardAnswers, "looks" | "looksFace" | "looksShape" | "looksColor" | "avatar">,
): AvatarChoice {
  if (answers.looks === "none") return { kind: "none" };
  if (answers.looks === "icon") return { kind: "icon" };
  // A PHOTOGRAPH CANNOT BE DESCRIBED BY A LEVER, so — like the reduced picture below it — it is
  // carried as itself and read back off the avatar in force. The owner's file never becomes a
  // `looksPhoto` field: two copies of the same bytes is one copy that goes stale.
  if (answers.looks === "image") {
    return answers.avatar.kind === "image" ? answers.avatar : { kind: "pixel", face: "00" };
  }
  if (answers.looks === "bloub") {
    // NO EXPRESSION. It is always the neutral one now, the field is optional, and
    // `serialiseAvatarChoice` leaves it out — so a site file says three things about a bloub, not four.
    return { kind: "bloub", shape: answers.looksShape, color: answers.looksColor };
  }
  if (answers.looks === "picture") {
    return answers.avatar.kind === "pixel" && answers.avatar.face === "custom"
      ? answers.avatar
      : { kind: "pixel", face: "00" };
  }
  return { kind: "pixel", face: answers.looksFace };
}

/**
 * THE ANSWERS AN OWNER ALREADY GAVE, read back out of the document in force.
 *
 * WHY THIS IS THE GEAR'S STARTING POINT AND A BLANK FORM IS NOT. The wizard's last screen hands
 * over a WHOLE `site.json`, not a patch: whatever it does not know about, it writes as the default.
 * So a gear that opened on `defaultWizardAnswers` turned "change one word of the name" into "erase
 * the excludes, the do-not-touch list, the session, the knowledge file and the capabilities" — with
 * the review screen dutifully reading the erasure back as if the owner had asked for it (found by
 * the QA pass, 2026-09-11: an owner who saves that file silently wipes every setting they had).
 *
 * It is the inverse of `buildSiteConfig`, and it is LOSSLESS by construction: every field the
 * document carries comes back, and the two the document does not carry — the final domain (a dev
 * convenience) and which brain was picked (never written down) — are re-derived rather than guessed,
 * `brain` from whether a link key is present.
 *
 * `personaPath` is only claimed back when the FIRST knowledge entry is the standard place for it:
 * one list goes out, and a persona at a path of the owner's own choosing is indistinguishable from
 * an ordinary knowledge file once it is in there. Left in `knowledge`, it rebuilds the same list —
 * which is the property that matters.
 */
export function answersFromConfig(
  config: SiteConfig,
  origin: string,
  opts: { carrier?: SetupAnswers["carrier"]; linkPub?: string } = {},
): WizardAnswers {
  const knowledge = [...config.knowledge];
  const persona = knowledge[0] === PERSONA_SUGGESTION ? knowledge.shift()! : "";
  const linkPub = opts.linkPub?.trim() || config.linkPub || "";
  const avatar = config.appearance.avatar;
  const looks: LooksChoice =
    avatar.kind === "none"
      ? "none"
      : avatar.kind === "icon"
        ? "icon"
        : avatar.kind === "image"
          ? "image"
          : avatar.kind === "bloub"
            ? "bloub"
            : // A custom pixel face is the PICTURE entry of the row — the only one that can carry one.
              avatar.face === "custom"
              ? "picture"
              : "pixel";
  return {
    ...defaultAnswers(origin),
    depth: config.depth,
    includes: [...config.includes],
    excludes: [...config.excludes],
    ttlDays: config.ttlDays,
    doNotTouch: [...config.doNotTouch],
    crawlAuthed: config.crawlAuthed,
    sessionKind: config.session.kind,
    cookies: [...config.session.cookies],
    storageKeys: [...config.session.storageKeys],
    logoutPaths: [...config.session.logoutPaths],
    introName: config.intro.name,
    introLine: config.intro.line,
    // The language the owner already chose. Left out of this list once (the merge that brought the
    // languages and this reader together) and the gear then offered "auto" for a site set to
    // Portuguese — which, since the last screen hands over a WHOLE document, is the silent erasure
    // this whole function exists to prevent.
    language: config.language,
    knowledge,
    capabilities: { ...config.capabilities },
    // Every tool, the ones this wizard does not draw included (`SetupAnswers.tools`).
    tools: { ...DEFAULT_TOOLS, ...(config.tools ?? {}) },
    avatar,
    launcherLabel: config.appearance.launcherLabel ?? "",
    // DEEP-COPIED, like the triggers below and every list above: the "Where it sits" screen writes
    // into these objects, and a Discard that handed back the offsets the owner had just edited would
    // discard nothing. The two optional halves are only claimed back when the document carries them.
    look: {
      position: config.appearance.position,
      offset: { ...config.appearance.offset },
      launcher: config.appearance.launcher,
      size: config.appearance.size,
      theme: config.appearance.theme,
      ...(config.appearance.accent ? { accent: config.appearance.accent } : {}),
      radius: config.appearance.radius,
      panel: config.appearance.panel,
      hideOn: [...config.appearance.hideOn],
      ...(config.appearance.nudge ? { nudge: { ...config.appearance.nudge } } : {}),
      replyDot: config.appearance.replyDot,
    },
    carrier: opts.carrier === "snippet" ? "snippet" : "site-file",
    linkPub,
    brain: linkPub ? "router" : "local",
    looks,
    // A named pixel drawing, and a bloub's own body and colour, come back so the row re-opens centred
    // on the face in force; anything else keeps the defaults, which is what the levers show if the
    // owner arrows onto that family while they are there.
    looksFace: avatar.kind === "pixel" && avatar.face !== "custom" ? avatar.face : "00",
    looksShape: avatar.kind === "bloub" ? avatar.shape : AVATAR_BLOUB_SHAPES[0],
    looksColor: avatar.kind === "bloub" ? avatar.color : LOOKS_COLOR_IDS[0],
    personaPath: persona,
    // Deep-copied, like every other list here: the editor writes into these objects, and a Discard that
    // handed back the same `when` the owner had just edited would discard nothing.
    triggers: config.triggers.map((rule) => ({ ...rule, when: { ...rule.when }, then: { ...rule.then } })),
  };
}

// ── "Where it sits" — the six segments, their words, and the little page they are drawn on ───────

/**
 * ONE ROW OF A SEGMENTED CONTROL: an id that is stored and a word a person reads.
 *
 * FUNCTIONS RATHER THAN CONSTS, like `wizardSteps` and `looksColors` and for the same reason — a
 * const is built when this module loads, which is before `renderSetup` has put the panel's
 * translation table into this bundle. Six English words on a Portuguese screen is the bug this shape
 * removes.
 *
 * The ORDER is `site-config.ts`'s own list in every case, so the screen cannot offer a value the
 * validator would refuse and cannot leave one out: `test/embed/setup-wizard.test.ts` pins each row
 * against its `MINI_*` list.
 */
export interface SegmentRow<T extends string> {
  id: T;
  label: string;
  /** A 20 × 14 mock page with the launcher drawn where this position puts it. Positions only. */
  glyph?: string;
}

export function positionRows(): SegmentRow<MiniPosition>[] {
  return [
    { id: "bottom-right", label: t("Bottom right"), glyph: positionGlyph("bottom-right") },
    { id: "bottom-left", label: t("Bottom left"), glyph: positionGlyph("bottom-left") },
    { id: "bottom-center", label: t("Bottom centre"), glyph: positionGlyph("bottom-center") },
    { id: "right-edge", label: t("Right edge"), glyph: positionGlyph("right-edge") },
    { id: "left-edge", label: t("Left edge"), glyph: positionGlyph("left-edge") },
  ];
}

/**
 * THE ICON IS THE ANSWER, DRAWN: a page outline with a filled block where the widget would be.
 *
 * Five little SVGs rather than five arrow glyphs, because "bottom centre" and "left edge" are shapes
 * and not directions — and because a row of five arrows is a row nobody reads. Built here so the same
 * markup serves the segment and anything later that wants it, and kept to two elements each.
 */
export function positionGlyph(position: MiniPosition): string {
  const box = '<rect x="0.5" y="0.5" width="19" height="13" rx="2" fill="none" stroke="currentColor" opacity=".4"/>';
  const spot =
    position === "bottom-right"
      ? '<rect x="12" y="9" width="6" height="3" rx="1.5" fill="currentColor"/>'
      : position === "bottom-left"
        ? '<rect x="2" y="9" width="6" height="3" rx="1.5" fill="currentColor"/>'
        : position === "bottom-center"
          ? '<rect x="7" y="9" width="6" height="3" rx="1.5" fill="currentColor"/>'
          : position === "right-edge"
            ? '<rect x="17" y="4" width="3" height="6" rx="1.5" fill="currentColor"/>'
            : '<rect x="0" y="4" width="3" height="6" rx="1.5" fill="currentColor"/>';
  return '<svg viewBox="0 0 20 14" width="20" height="14" aria-hidden="true">' + box + spot + '</svg>';
}

export function launcherRows(): SegmentRow<MiniLauncher>[] {
  return [
    { id: "face-label", label: t("Face and word") },
    { id: "face", label: t("Face only") },
    { id: "label", label: t("Word only") },
  ];
}

export function sizeRows(): SegmentRow<MiniSize>[] {
  return [
    { id: "s", label: t("Small") },
    { id: "m", label: t("Medium") },
    { id: "l", label: t("Large") },
  ];
}

export function themeRows(): SegmentRow<MiniTheme>[] {
  return [
    { id: "auto", label: t("Follow the visitor") },
    { id: "light", label: t("Light") },
    { id: "dark", label: t("Dark") },
  ];
}

export function radiusRows(): SegmentRow<MiniRadius>[] {
  return [
    { id: "round", label: t("Round") },
    { id: "soft", label: t("Soft") },
    { id: "square", label: t("Square") },
  ];
}

export function panelRows(): SegmentRow<MiniPanelStyle>[] {
  return [
    { id: "floating", label: t("Floating") },
    { id: "drawer", label: t("Full height") },
  ];
}

/**
 * WHERE THE BLOCK GOES ON THE LITTLE PAGE — the preview's whole geometry, as numbers.
 *
 * A pure function and not a stylesheet because the miniature is a MINIATURE: a 132 px rectangle
 * cannot be the widget at 1:16 and still show anything, so the launcher is redrawn at a size a person
 * can see and the offsets are divided down rather than applied. It is the one place in this feature
 * where the preview is deliberately NOT the thing — everything else on the screen goes through
 * `miniChrome`, which is the real mapping.
 *
 * Keys are DOM style properties, so the caller is one `Object.assign` — and it clears `cssText`
 * first, because a spot that moved from the left to the right must not keep its old `left`.
 */
export function mockSpot(look: Pick<MiniLook, "position" | "size" | "launcher" | "radius" | "offset">): Record<string, string> {
  const edge = look.position.endsWith("-edge");
  const height = edge ? 30 : look.size === "s" ? 12 : look.size === "l" ? 17 : 14;
  const width = edge ? 11 : look.launcher === "face" ? height : look.size === "s" ? 38 : look.size === "l" ? 52 : 44;
  const style: Record<string, string> = {
    width: `${width}px`,
    height: `${height}px`,
    borderRadius: look.radius === "round" ? "999px" : look.radius === "soft" ? "4px" : "1px",
  };
  /** 200 px of offset is 12 px on a page this size, which is the most a miniature can say about it. */
  const inset = (px: number): string => `${4 + Math.round(px / 24)}px`;
  if (edge) {
    style.top = "50%";
    style.marginTop = `${-height / 2}px`;
    style[look.position === "left-edge" ? "left" : "right"] = "0px";
    return style;
  }
  style.bottom = inset(look.offset.y);
  if (look.position === "bottom-center") {
    style.left = "50%";
    style.marginLeft = `${-width / 2}px`;
    return style;
  }
  style[look.position === "bottom-left" ? "left" : "right"] = inset(look.offset.x);
  return style;
}

/** The three lines of the review, in the words the segments used. `·` joins, as it does for rules. */
export function whereLines(appearance: SiteAppearance): { where: string; launcher: string; panel: string } {
  const word = <T extends string>(rows: SegmentRow<T>[], id: T): string => rows.find((r) => r.id === id)?.label ?? id;
  return {
    where: word(positionRows(), appearance.position),
    launcher: [word(launcherRows(), appearance.launcher), word(sizeRows(), appearance.size)].join(" · "),
    panel: [
      word(panelRows(), appearance.panel),
      word(radiusRows(), appearance.radius),
      word(themeRows(), appearance.theme),
    ].join(" · "),
  };
}

// ── "Say something when…" — the rules, as the owner reads them back ───────────────────────────────

/**
 * THE CONDITIONS THE SCREEN OFFERS, and the shape of the one value each takes.
 *
 * `TriggerWhen` allows several at once and the DOCUMENT keeps every one it is given — a rule written by
 * hand can say "on /pricing, after 30 s, for a returning visitor" and the evaluator ANDs all three. The
 * SCREEN offers one, because a form with eight conditional fields on a 400 px panel is a form nobody
 * finishes, and `path` is asked separately beside it because every rule wants one.
 *
 * A FUNCTION, like every other list in this file: a const would fix the words in English at module load.
 */
export type TriggerConditionId = "afterMs" | "scrollDepth" | "clickSel" | "error" | "exitIntent" | "returning" | "noChat";

export interface TriggerConditionRow {
  id: TriggerConditionId;
  label: string;
  /** What the value field asks for, or null where the condition takes none. */
  value: "seconds" | "depth" | "selector" | null;
}

export function triggerConditions(): TriggerConditionRow[] {
  return [
    { id: "afterMs", label: t("after a while on the page"), value: "seconds" },
    { id: "scrollDepth", label: t("when they scroll down"), value: "depth" },
    { id: "clickSel", label: t("when they click something"), value: "selector" },
    { id: "error", label: t("when the page throws an error"), value: null },
    { id: "exitIntent", label: t("when the mouse leaves the top of the page"), value: null },
    { id: "returning", label: t("when they have been here before"), value: null },
    { id: "noChat", label: t("when they have not written anything"), value: null },
  ];
}

/**
 * THE MOODS THE SCREEN OFFERS — eight of the thirty, and that is deliberate (2026-09-12).
 *
 * The vocabulary is sixteen expressions by fourteen motions (`src/avatars/mood.ts`), and a hand-
 * written `site.json` may name any of them: the validator takes the whole alphabet. A SELECT of thirty
 * is not a form, though — it is a list somebody scrolls past — so the screen offers the eight that
 * answer a question an owner is actually asking, and the id stored is the engine's own either way.
 *
 * A FUNCTION, not a const, for `wizardSteps`'s reason: the labels are read by a person and a const
 * would fix them in English at module load, before this bundle has a translation table.
 */
export function triggerMoods(): { id: string; label: string; expression?: string; motion?: string }[] {
  return [
    { id: "wink", label: t("wink"), motion: "wink" },
    { id: "wide", label: t("do a double-take"), motion: "wide" },
    { id: "notify", label: t("show a notification dot"), motion: "notify" },
    { id: "alert", label: t("raise an alert"), motion: "alert" },
    { id: "play", label: t("play"), motion: "play" },
    { id: "heureux", label: t("look pleased"), expression: "heureux" },
    { id: "curieux", label: t("look curious"), expression: "curieux" },
    { id: "surpris", label: t("look surprised"), expression: "surpris" },
  ];
}

/** Which of the eight a rule is on, or null. The motion is asked first, because it is the louder half. */
export function moodOf(then: Trigger["then"]): string | null {
  const mood = then.mood;
  if (!mood) return null;
  const wanted = mood.motion ?? mood.expression;
  return wanted && triggerMoods().some((row) => row.id === wanted) ? wanted : null;
}

/** A stored id back to the word the select shows, or the id itself for one the screen does not offer. */
function moodLabel(id: string): string {
  return triggerMoods().find((row) => row.id === id)?.label ?? id;
}

/** Which of the seven a rule is using, or null for one that fires on arrival. First wins. */
export function conditionOf(when: Trigger["when"]): TriggerConditionId | null {
  if (when.afterMs !== undefined) return "afterMs";
  if (when.scrollDepth !== undefined) return "scrollDepth";
  if (when.clickSel !== undefined) return "clickSel";
  if (when.error) return "error";
  if (when.exitIntent) return "exitIntent";
  if (when.returning) return "returning";
  if (when.noChat) return "noChat";
  return null;
}

/**
 * ONE RULE, AS A SENTENCE — the live preview under each row.
 *
 * EIGHT WHOLE SENTENCES rather than one built from fragments, because word order moves between
 * languages and "on {path} {condition}: {action}" hands a translator three pieces that only make sense
 * in English order. The ACTION is the one place clauses are joined, and they are clauses ("say …",
 * "open the panel") rather than fragments, which is the line this file has drawn before.
 */
export function triggerLine(trigger: Trigger): string {
  const path = trigger.when.path || "/";
  const doing: string[] = [];
  if (trigger.then.open) doing.push(t("open the panel"));
  if (trigger.then.say) doing.push(t('say "{text}"', { text: trigger.then.say }));
  if (trigger.then.highlight) doing.push(t("point at {selector}", { selector: trigger.then.highlight }));
  // The mood is a clause like the others, and it names the thing a person picked from the select
  // rather than the engine's own id — `wink` is a word in English and `curieux` is not.
  const wanted = trigger.then.mood ? (trigger.then.mood.motion ?? trigger.then.mood.expression) : null;
  if (wanted) doing.push(t("look {mood}", { mood: moodLabel(wanted) }));
  const action = doing.length ? doing.join(", ") : t("do nothing yet");

  switch (conditionOf(trigger.when)) {
    case "afterMs":
      return t("On {path}, after {seconds} s: {action}", {
        path,
        seconds: Math.round((trigger.when.afterMs ?? 0) / 1000),
        action,
      });
    case "scrollDepth":
      return t("On {path}, once they are {depth}% down the page: {action}", {
        path,
        depth: trigger.when.scrollDepth ?? 0,
        action,
      });
    case "clickSel":
      return t("On {path}, when they click {selector}: {action}", { path, selector: trigger.when.clickSel ?? "", action });
    case "error":
      return t("On {path}, when the page throws an error: {action}", { path, action });
    case "exitIntent":
      return t("On {path}, when the mouse leaves the top of the page: {action}", { path, action });
    case "returning":
      return t("On {path}, for someone who has been here before: {action}", { path, action });
    case "noChat":
      return t("On {path}, if they have not written anything: {action}", { path, action });
    default:
      return t("On {path}: {action}", { path, action });
  }
}

/** The persona file in front, the listed files after it, nothing twice. */
export function wizardKnowledge(answers: WizardAnswers): string[] {
  const persona = normalisePath(answers.personaPath);
  if (!persona) return answers.knowledge;
  return [persona, ...answers.knowledge.filter((p) => normalisePath(p) !== persona)];
}

/** The `site.json` these answers describe, for one carrier. The clamps are setup-model's. */
export function wizardSiteConfig(
  answers: WizardAnswers,
  ref: string,
  carrier: SetupAnswers["carrier"],
): SiteConfig {
  // `avatar` is DERIVED here and never read straight off the answers: the Looks screen edits three
  // separate levers, and a document built from a stale fourth field is the bug that has to be
  // impossible rather than merely avoided.
  return buildSiteConfig(
    { ...answers, knowledge: wizardKnowledge(answers), avatar: looksAvatar(answers), carrier },
    ref,
  );
}

export interface CarrierOutputs {
  /** Where the file goes, and what to call it when it is downloaded. */
  path: string;
  filename: string;
  /** The file itself, pretty-printed. */
  fileText: string;
  fileConfig: SiteConfig;
  /** The tag, with the same settings encoded in `data-site`. */
  snippet: string;
  snippetConfig: SiteConfig;
  /** The tag for an owner who saved the file: bare, and it never changes again. */
  bareSnippet: string;
}

/**
 * Step 5's two documents, built from one set of answers.
 *
 */
export function carrierOutputs(answers: WizardAnswers, ref: string, productHost: string): CarrierOutputs {
  const fileConfig = wizardSiteConfig(answers, ref, "site-file");
  const snippetConfig = wizardSiteConfig(answers, ref, "snippet");
  return {
    path: WELL_KNOWN_PATH,
    filename: SITE_FILE_NAME,
    fileText: siteFileText(fileConfig),
    fileConfig,
    snippet: snippetFor(productHost, ref, snippetConfig, "snippet"),
    snippetConfig,
    bareSnippet: snippetFor(productHost, ref, fileConfig, "site-file"),
  };
}

/**
 * Only what would produce a document that does not say what they meant. A blank name is fine (the
 * panel falls back to the product's own), a blank everything is fine — the defaults are a working
 * agent. What is not fine is an answer the document would silently drop.
 */
export function validateStep(id: WizardStepId, answers: WizardAnswers): string | null {
  if (id === "intro") {
    // The NAME is checked on the Looks screen, which is where it is typed since 2026-09-11.
    if (answers.introLine.trim().length > LIMITS.introLine) {
      return t("The line is longer than {max} characters.", { max: LIMITS.introLine });
    }
    if (answers.finalDomain.trim() && !/^https?:\/\/[^\s/]+/i.test(answers.finalDomain.trim())) {
      return t("The final domain needs its https:// — for example, https://example.com");
    }
    return null;
  }
  if (id === "read") {
    if (answers.depth !== 1 && answers.depth !== 2) return t("Depth is 1 or 2.");
    const ttl = Math.trunc(answers.ttlDays);
    if (!Number.isFinite(ttl) || ttl < 1 || ttl > 365) return t("Keep a page for 1 to 365 days.");
    if (answers.crawlAuthed && answers.sessionKind === "cookie" && !answers.cookies.length) {
      return t("Name the cookie, or pick another kind of session.");
    }
    if (answers.crawlAuthed && answers.sessionKind === "localStorage" && !answers.storageKeys.length) {
      return t("Name at least one key, or pick another kind of session.");
    }
    return null;
  }
  if (id === "looks") {
    if (answers.introName.trim().length > LIMITS.introName) {
      return t("The name is longer than {max} characters.", { max: LIMITS.introName });
    }
    if (answers.launcherLabel.trim().length > LIMITS.launcherLabel) {
      return t("The launcher's label is longer than {max} characters.", { max: LIMITS.launcherLabel });
    }
    return null;
  }
  if (id === "capabilities") {
    // The one answer the document cannot keep: remembering writes a file, so it needs the toggle
    // above it. Said here rather than dropped quietly when the file is built.
    if (answers.capabilities.memory && !answers.capabilities.documents) {
      return t("Remembering needs its working files on as well — or turn remembering off.");
    }
    return null;
  }
  if (id === "triggers") {
    if (answers.triggers.length > MAX_TRIGGERS) {
      return t("A site may carry {max} rules; remove some.", { max: MAX_TRIGGERS });
    }
    // A rule with nothing to DO is the one shape `validateTriggers` drops on the way out, so it is the
    // one the screen has to refuse on the way in — a rule that vanished between Done and the file is a
    // rule the review screen read back and the owner never saw fire.
    const empty = answers.triggers.find((rule) => !rule.then.say && !rule.then.open && !rule.then.highlight);
    if (empty) return t("A rule needs something to do: a line to say, the panel to open, or something to point at.");
    const long = answers.triggers.find((rule) => (rule.then.say ?? "").length > SAY_MAX);
    if (long) return t("A line is longer than {max} characters.", { max: SAY_MAX });
    return null;
  }
  // knowledge is optional (the brain lives on Looks now and always has a choice), and review has
  // nothing left to get wrong.
  return null;
}

/** The first step whose answers are wrong, or -1. What Next uses to refuse, and the review to warn. */
export function firstInvalidStep(answers: WizardAnswers): number {
  return wizardSteps().findIndex((s) => validateStep(s.id, answers) !== null);
}

export interface SummaryLine {
  label: string;
  value: string;
  /** Which step to go back to when the owner disagrees with a line. */
  step: WizardStepId;
}

const listOr = (values: string[], fallback: string): string => (values.length ? values.join(", ") : fallback);

/**
 * Every answer, read back in the words the screens used. Built from the DOCUMENT rather than the
 * raw answers wherever the document clamps something, so the review shows what will actually ship.
 */
export function summarise(answers: WizardAnswers, ref: string): SummaryLine[] {
  const config = wizardSiteConfig(answers, ref, "site-file");
  const where = whereLines(config.appearance);
  const session = config.session;
  const sessionNames = session.kind === "cookie" ? session.cookies : session.kind === "localStorage" ? session.storageKeys : [];
  const brain =
    answers.brain === "local"
      ? t("On the visitor's device, when they ask for it")
      : answers.brain === "router"
        ? t("Through the 00 router, once this site is registered and claimed")
        : t("Decided later");
  const language =
    answers.language === "auto"
      ? t("Automatic (the page and the visitor's browser)")
      : (PICKABLE_LANGUAGES.find((l) => l.code === answers.language)?.native ?? answers.language);

  return [
    // The name and the language are typed on Looks now, so that is where "Change" goes.
    { label: t("Name"), value: config.intro.name || t("Chat"), step: "looks" },
    { label: t("One line"), value: config.intro.line || "—", step: "intro" },
    { label: t("Language"), value: language, step: "looks" },
    { label: t("Reads"), value: answers.origin, step: "intro" },
    ...(answers.finalDomain.trim() ? [{ label: t("Final domain"), value: answers.finalDomain.trim(), step: "intro" as const }] : []),
    { label: t("Depth on load"), value: config.depth === 1 ? t("1 — this page and its links") : t("2 — and their links"), step: "read" },
    { label: t("Keep a page for"), value: t("{n} day(s)", { n: config.ttlDays }), step: "read" },
    { label: t("Only these paths"), value: listOr(config.includes, t("all of them")), step: "read" },
    { label: t("Never these paths"), value: listOr(config.excludes, t("none beyond the built-in guard")), step: "read" },
    { label: t("Do not touch"), value: listOr(config.doNotTouch, t("none beyond the built-in guard")), step: "read" },
    {
      label: t("Signed-in pages"),
      value: config.crawlAuthed ? t("Indexed on that visitor's own device") : t("Never read"),
      step: "read",
    },
    {
      label: t("Session"),
      value: config.crawlAuthed ? `${sessionLabel(session.kind)}${sessionNames.length ? ` (${sessionNames.join(", ")})` : ""}` : "—",
      step: "read",
    },
    { label: t("Sign-out paths"), value: listOr(session.logoutPaths, t("guessed from the page")), step: "read" },
    {
      label: t("May do"),
      value: listOr(
        capabilityRows().filter((row) => config.capabilities[row.key]).map((row) => row.label),
        t("nothing — it can only say hello"),
      ),
      step: "capabilities",
    },
    {
      label: t("Turned off"),
      value: listOr(
        capabilityRows().filter((row) => !config.capabilities[row.key]).map((row) => row.label),
        t("nothing"),
      ),
      step: "capabilities",
    },
    { label: t("After a server error"), value: afterErrorLine(answers), step: "capabilities" },
    {
      label: t("Face"),
      value: faceLine(config.appearance.avatar),
      step: "looks",
    },
    {
      label: t("Launcher label"),
      value: config.appearance.launcherLabel || config.intro.name || t("Chat"),
      step: "looks",
    },
    // WHERE IT SITS, in three lines rather than ten: an owner checking their settings wants the
    // corner, then the button, then the panel — and each value is the same word the segment they
    // pressed was labelled with, joined the way the rules line joins its sentences.
    { label: t("Where it sits"), value: where.where, step: "looks" },
    { label: t("The launcher"), value: where.launcher, step: "looks" },
    { label: t("The panel"), value: where.panel, step: "looks" },
    {
      label: t("Hidden on"),
      value: listOr(config.appearance.hideOn, t("nowhere — it is on every page")),
      step: "looks",
    },
    {
      label: t("A word before they ask"),
      value: config.appearance.nudge?.text ?? t("none"),
      step: "looks",
    },
    {
      // Every rule, as its own sentence, on one line. An owner reading their settings back has to be
      // able to see what the thing will SAY on somebody's pricing page, not that there are three of them.
      label: t("Says something when"),
      value: config.triggers.length ? config.triggers.map((rule) => triggerLine(rule)).join(" · ") : t("never — it waits to be asked"),
      step: "triggers",
    },
    { label: t("Persona file"), value: normalisePath(answers.personaPath) ?? t("none"), step: "knowledge" },
    { label: t("Knowledge files"), value: listOr(config.knowledge, t("none")), step: "knowledge" },
    // The brain is a block of the Looks screen since 2026-09-11, so that is where "Change" goes.
    { label: t("Brain"), value: brain, step: "looks" },
  ];
}

/**
 * One face, in words. The six kinds of the row, each a WHOLE sentence with holes in it rather than
 * fragments glued together: word order moves between languages and the body and the colour have to be
 * placeable where a translator's own language puts them.
 */
function faceLine(avatar: AvatarChoice): string {
  if (avatar.kind === "none") return t("None — the launcher is its label alone");
  if (avatar.kind === "icon") return t("The standard chat icon");
  if (avatar.kind === "image") return t("A picture of your own, shown round");
  if (avatar.kind === "bloub") {
    return t("A bloub — {shape}, {color}", { shape: avatar.shape, color: colorLabel(avatar.color) });
  }
  if (avatar.face === "custom") return t("A face reduced from a picture");
  return avatar.face === "00" ? t("The 00 pixel face") : t("The {face} pixel face", { face: avatar.face });
}

/** A stored colour back to a word, where it is one of the eighteen the screen offers. */
function colorLabel(color: string): string {
  return looksColors().find((c) => c.id === color)?.name.toLowerCase() ?? color;
}

function sessionLabel(kind: SiteConfig["session"]["kind"]): string {
  switch (kind) {
    case "cookie":
      return t("A cookie");
    case "localStorage":
      return "localStorage";
    case "temporary":
      return t("A temporary session");
    case "none":
      return t("Guessed from the page");
  }
}
