/**
 * THE SETUP JOURNEY BEHIND THE SNIPPET, as data and as one pure builder.
 *
 * `#install` used to be one line and a copy button. It is now three steps, and this module is the
 * half of them that has no screen: what the five questions are, what they mean when nobody answers
 * them, and the document they turn into.
 *
 * ── THE DEFAULTS ARE THE PRODUCT, NOT A PLACEHOLDER ────────────────────────────────────────────
 *
 * Every field below has an answer that ships, so the journey can be walked past without a keystroke:
 * the snippet in step 3 is copyable from the first frame, and a person who never looks at step 1
 * gets exactly what `#install` handed out before this module existed. That is the *free version is
 * the most simple version* half of the ruling, said in code: the settings are an offer, never a gate.
 *
 * ── AND THEY ARE THE SAME FIVE FIELDS THE CUSTOMISE PANE WRITES ────────────────────────────────
 *
 * ── WHAT THE WEBSITE URL IS FOR, AND THE TWO THINGS IT IS NOT ──────────────────────────────────
 *
 * It prefills the intro line, and it becomes `includes`. It is NOT stored, and it is NOT in the
 * snippet: the tag is the same string for everybody (see `InstallSetup.vue`), and a URL typed here
 * reaches nothing but the file the person downloads and puts on their own server.
 */

import {
  buildSiteConfig,
  defaultAnswers,
  siteFileText,
  WELL_KNOWN_PATH,
  type SetupAnswers,
} from "../../embed/src/panel/setup-model.js";
import { LIMITS, normalisePath, toolOn, validateSiteConfig, type SiteConfig } from "../../embed/src/site-config.js";
import { shallowRef } from "vue";
import { activateModels, floorModels } from "../lib/activate-brain.js";

export { WELL_KNOWN_PATH };

/**
 * THE FIVE ANSWERS STEP 1 ASKS FOR.
 *
 * Flat strings and not a `SiteConfig`, because a text box binds to a string and a half-typed
 * document is not a document: everything here is turned into one in `installSiteFile`, through the
 * validator, at the moment somebody asks for the file.
 */
export interface InstallSettings {
  /** `intro.name`: what the panel is called. */
  name: string;
  /** `intro.line`: one sentence under it. */
  line: string;
  /** `appearance.launcherLabel`: what the pill at the bottom of the page says. */
  launcherLabel: string;
  /** `"auto"` (the page's own language, then the visitor's), or a code from `src/i18n/languages.ts`. */
  language: string;
  /** Optional, and never written into the document: it prefills `line` and becomes `includes`. */
  siteUrl: string;
}

/**
 * WHAT A BLANK BOX MEANS, written down once.
 *
 * These are put into the document when the person typed nothing, rather than left empty, because a
 * site file is read by a stranger's browser and a panel with no name in it falls back to the
 * product's name on somebody else's website. Naming the fallback here means the file says what the
 * screen showed.
 */
export const INSTALL_FALLBACK = {
  name: "00 Mini",
  line: "Ask me anything about this site.",
  launcherLabel: "Ask",
} as const;

/** The free version, as five values. Nothing typed, and everything answered. */
export function defaultInstallSettings(): InstallSettings {
  return { name: "", line: "", launcherLabel: "", language: "auto", siteUrl: "" };
}

/**
 * Did anybody actually answer anything?
 *
 * The Download button in step 3 hangs off this, and that is the whole reason it exists: a file
 * carrying nothing but the defaults is a file that changes nothing, and offering it would be asking
 * somebody to deploy an empty decision.
 */
export function filledInstallSettings(settings: InstallSettings): boolean {
  return Boolean(
    settings.name.trim() ||
      settings.line.trim() ||
      settings.launcherLabel.trim() ||
      settings.siteUrl.trim() ||
      (settings.language && settings.language !== "auto"),
  );
}

/**
 * The website address as a URL, or null.
 *
 * A scheme is added when there is none, because people type `example.com`. Anything that is not http
 * or https is refused rather than repaired, and so is a host with no dot in it (`localhost` being the
 * one real exception): the value's only jobs are to name a host in a sentence and to become a path,
 * and both of those are better left undone than done from a typo.
 */
export function siteUrlOf(raw: string): URL | null {
  const text = raw.trim();
  if (!text) return null;
  try {
    const url = new URL(/^[a-z][a-z0-9+.-]*:\/\//i.test(text) ? text : `https://${text}`);
    if (url.protocol !== "http:" && url.protocol !== "https:") return null;
    if (url.hostname !== "localhost" && !url.hostname.includes(".")) return null;
    return url;
  } catch {
    return null;
  }
}

/** `www.` is furniture, not a name: the sentence reads better without it, and so does the host. */
export function siteHostOf(raw: string): string {
  const url = siteUrlOf(raw);
  return url ? url.hostname.replace(/^www\./i, "") : "";
}

/**
 * WHERE THE CRAWL STARTS, derived from the address and from nothing else.
 *
 * `includes` is a list of same-origin paths, so a URL becomes its own path: the site root
 * for `https://example.com`, and `/shop` for `https://example.com/shop/`. One entry, because the
 * person was asked for one address. An unreadable address yields an empty list, which is the
 * document's own default and means "the page the tag is on".
 */
export function includesFor(siteUrl: string): string[] {
  const url = siteUrlOf(siteUrl);
  if (!url) return [];
  const trimmed = url.pathname.replace(/\/+$/, "");
  const path = normalisePath(trimmed || "/");
  return path ? [path] : [];
}

/** The line a website address suggests, for a box nobody has typed in yet. */
export function introLineFor(siteUrl: string): string {
  const host = siteHostOf(siteUrl);
  return host ? `Ask me anything about ${host}.` : "";
}

/** The ref and the link key this browser minted, as the document's two public identity fields. */
export interface InstallIdentity {
  /** `ia_…`, minted offline in this origin's IndexedDB. Absent means the mint has not run. */
  ref?: string | null;
  /** The ed25519 public half, 43 base64url characters. Public by design (`SiteConfig.linkPub`). */
  linkPub?: string | null;
}

/** The answers the wizard would have collected, had somebody walked all five of its screens. */
function answersFrom(settings: InstallSettings, identity: InstallIdentity): SetupAnswers {
  const url = siteUrlOf(settings.siteUrl);
  const answers = defaultAnswers(url ? url.origin : "");
  answers.includes = includesFor(settings.siteUrl);
  answers.introName = (settings.name.trim() || INSTALL_FALLBACK.name).slice(0, LIMITS.introName);
  answers.introLine = (
    settings.line.trim() ||
    introLineFor(settings.siteUrl) ||
    INSTALL_FALLBACK.line
  ).slice(0, LIMITS.introLine);
  answers.launcherLabel = (settings.launcherLabel.trim() || INSTALL_FALLBACK.launcherLabel).slice(
    0,
    LIMITS.launcherLabel,
  );
  answers.language = settings.language || "auto";
  answers.linkPub = identity.linkPub ?? "";
  return answers;
}

/**
 * THE FILE, built by the owner wizard's own builder.
 *
 * `carrier` stays `"site-file"` (the default `defaultAnswers` ships), which is what lets the `ref`
 * into the document: the ref binds the file to the snippet, and that binding is what stops somebody
 * else's pasted tag inheriting these settings (`resolveSiteConfig` ignores a file naming another
 * app). With no mint yet there is simply no `ref` field, and the file is still a valid one.
 */
export function installSiteFile(settings: InstallSettings, identity: InstallIdentity = {}): SiteConfig {
  return buildSiteConfig(answersFrom(settings, identity), identity.ref ?? undefined);
}

/** The bytes that go in the file: pretty-printed, by the wizard's own writer. */
export function installSiteFileText(settings: InstallSettings, identity: InstallIdentity = {}): string {
  return siteFileText(installSiteFile(settings, identity));
}

/** What the browser calls the download. The path it belongs at is `WELL_KNOWN_PATH`. */
export const SITE_FILE_DOWNLOAD_NAME = "infinite-agent.json";

/**
 * THE ANSWERS BACK OUT OF A SAVED DOCUMENT.
 *
 * THROUGH THE LOADER'S OWN VALIDATOR, which is the rule `buildSiteConfig` keeps in the other
 * direction: these bytes were published by a browser and are being read by a form, so a field the
 * loader would drop must not be a field this screen shows as being in force. Anything that is not a
 * settings document at all reads as `null` and the form stays as it was.
 *
 * THE WEBSITE ADDRESS IS NOT AMONG THEM, and cannot be: it is never written into the document (see
 * the block at the top of this file), so it is left exactly as the person typed it. What comes back
 * is the four fields the document does carry.
 */
export function settingsFromSiteConfig(raw: unknown): Partial<InstallSettings> | null {
  if (raw === null || typeof raw !== "object" || Array.isArray(raw)) return null;
  const { config } = validateSiteConfig(raw);
  const name = config.intro.name.trim();
  const line = config.intro.line.trim();
  const launcherLabel = (config.appearance.launcherLabel ?? "").trim();
  const language = config.language || "auto";
  // A DOCUMENT WITH NOTHING IN IT IS NOT AN ANSWER, and there is one real way to get one: a host
  // that serves an empty object at the settings route. A document that happens to hold this app's
  // own fallbacks IS shown, because a published fallback is what that website is serving today and
  // the form's job is to say what is live.
  if (!name && !line && !launcherLabel && language === "auto") return null;
  return {
    ...(name ? { name } : {}),
    ...(line ? { line } : {}),
    ...(launcherLabel ? { launcherLabel } : {}),
    language,
  };
}

/**
 * THE BRAIN STEP 2 RECOMMENDS, and it is read rather than written down.
 *
 * `recommendedModelId` over the shipped floor (`CLOUD_CREDIT_MODELS` in `@00/shared`), which is the
 * same precedence the activation modal uses before any catalogue has been read. The FLOOR and not a
 * fetch, deliberately: this is a marketing band on a page that boots no agent, and a promotion panel
 * is not a reason to call a worker. The modal reads the live catalogue when it opens, and if the
 * mark ever moves there it moves here on the next release without a name changing in this file.
 *
 * `""` when the floor somehow marks nothing, and the panel then says "a stronger cloud brain" and
 * names none, which is true rather than empty.
 */
export function recommendedBrainName(): string {
  return activateModels(floorModels()).find((model) => model.recommended)?.name ?? "";
}

/**
 * ── THE WORDS ──────────────────────────────────────────────────────────────────────────────────
 *
 * As data, for the reason `sections.ts` holds the band copy as data: the landing is English on
 * purpose and its sentences belong beside each other where they can
 * be read as a whole, rather than scattered through a template. A surface that speaks the PRODUCT's
 * language instead (the demo's Install slide-over) passes its own keyed copy in, which is exactly
 * what `ProvidersStrip.vue` already does for the `#anywhere` band.
 */
export interface InstallCopy {
  stepOneTitle: string;
  stepOneLead: string;
  stepTwoTitle: string;
  stepTwoLead: string;
  stepThreeTitle: string;
  stepThreeLead: string;
  nameLabel: string;
  lineLabel: string;
  launcherLabel: string;
  languageLabel: string;
  siteUrlLabel: string;
  siteUrlHint: string;
  autoLanguage: string;
  freeTitle: string;
  connectedTitle: string;
  connect: string;
  notNow: string;
  connectedTo: string;
  brainInUse: string;
  recommendedLabel: string;
  terms: string;
  termsLink: string;
  noConsole: string;
  /**
   * The button, the line that says it worked, the line that says where the settings are being read
   * from now, and the one sentence a person gets INSTEAD of the button when this browser has nothing
   * to save through. The last one is the important one: an offer that vanishes with no explanation
   * reads as a bug, and the honest answer ("the tag on your site is not claimed in this browser") is
   * also the instruction.
   */
  save: string;
  saving: string;
  saved: string;
  savedWhere: string;
  saveWhyNot: string;
  download: string;
  downloadWhere: string;
  copy: string;
  copied: string;
  minting: string;
  ready: string;
  /**
   * MANAGED IN THE WORKSPACE: what step 1 says instead of its boxes when a workspace document
   * is in force, the link to where they are edited, and the line step 3 says instead of Save and the
   * site file (neither would be read: the workspace's document is carrier 1).
   */
  managedTitle: string;
  managedLead: string;
  managedLink: string;
  managedFile: string;
}

/** The free version, said plainly. Three lines, and not one of them needs an account. */
export const INSTALL_FREE: string[] = [
  "A brain that costs nothing: the one running in the visitor's own browser. On a device that cannot hold one, it answers straight from your pages.",
  "The whole widget. It reads your pages, answers from the page it found the answer on, opens that page and points at the thing.",
  "The conversation is archived in this browser. No account, nothing to host, and nothing leaves the device.",
];

/** What connecting a workspace adds. Three lines, and no prices: the console owns those. */
export const INSTALL_CONNECTED: string[] = [
  "A stronger cloud brain answers your visitors, paid out of that workspace's own credits.",
  "The visitor's journey and your site's stats, beside the conversation rather than in another tool.",
  "What happens on your website reaches the Inbox in this app and the 00 app on your Mac, where you can answer it.",
];

/** The landing's own English. Overridable field by field, so one component serves both surfaces. */
export const INSTALL_COPY: InstallCopy = {
  stepOneTitle: "Your website's agent",
  stepOneLead:
    "Every one of these has an answer already, so you can skip straight to the tag. They live in a settings file on your own site, never in the tag itself.",
  stepTwoTitle: "Make it smarter",
  stepTwoLead:
    "Optional, and it changes nothing about the line you paste. Connecting an Overblast workspace gives the agent on your site a stronger brain, and gives you somewhere to watch it work.",
  stepThreeTitle: "Put it on your site",
  stepThreeLead: "One line, before </body>, on any page you want the companion on.",
  nameLabel: "Its name",
  lineLabel: "One line of introduction",
  launcherLabel: "What the pill says",
  languageLabel: "Language",
  siteUrlLabel: "Your website (optional)",
  siteUrlHint: "Used to suggest the line above and to say where the agent may read. It is not in the tag.",
  autoLanguage: "Match the page",
  freeTitle: "Free, and this is the whole of it",
  connectedTitle: "Connected to a workspace, it also",
  connect: "Connect a workspace",
  notNow: "Not now, keep it simple",
  connectedTo: "Connected to",
  brainInUse: "Brain in use",
  recommendedLabel: "Recommended",
  terms: "What a workspace costs, and what a plan includes, is on the console's own page.",
  termsLink: "See the terms",
  noConsole: "This build has no Overblast console to connect to.",
  save: "Save to your workspace",
  saving: "Saving…",
  saved: "Saved to your workspace",
  savedWhere:
    "Your website's agent reads these settings every time it starts, so there is nothing to upload and nothing to paste again.",
  saveWhyNot:
    "Saving needs a connected workspace, or a tag already claimed in this browser. Until then the file below is how these settings reach your site.",
  download: "Download the site file",
  downloadWhere: `Put it at ${WELL_KNOWN_PATH} on your own server. The agent reads it when it starts, so changing it later never means pasting the tag again.`,
  copy: "copy",
  copied: "copied",
  minting: "minting your tag…",
  ready: "your tag, paste it as is",
  managedTitle: "Managed in your workspace settings",
  managedLead:
    "This website chat is controlled by its Overblast workspace. Its face, launcher, position, special tools and the rest are changed there. What is in force now:",
  managedLink: "Open workspace settings",
  managedFile: "Your workspace's settings are what the agent reads first, so there is no file to save or upload here.",
};

/**
 * THE READ-ONLY SUMMARY, as rows: what a managed step 1 shows instead of its boxes. Read off
 * the validated document, so it says what the widget does and nothing else.
 */
const POSITION_WORDS: Record<string, string> = {
  "bottom-right": "Bottom right",
  "bottom-left": "Bottom left",
  "bottom-center": "Bottom centre",
  "right-edge": "Right edge",
  "left-edge": "Left edge",
};

export function managedSummary(raw: unknown): { label: string; value: string }[] {
  const { config } = validateSiteConfig(raw ?? {});
  const look = config.appearance;
  const launcher = look.launcher === "face" ? "Face only" : look.launcher === "label" ? "Label only" : "Face and label";
  const face =
    look.avatar.kind === "bloub"
      ? `Bloub, ${look.avatar.shape}, ${look.avatar.color}`
      : look.avatar.kind === "pixel"
        ? look.avatar.face === "custom" ? "A pixel drawing" : `Pixel face, ${look.avatar.face}`
        : look.avatar.kind === "image" ? "A picture" : look.avatar.kind === "icon" ? "Chat icon" : "No face";
  const tools = [
    toolOn(config, "crawl") ? "Local page reader" : "",
    toolOn(config, "localAi") ? "Local AI offer" : "",
    toolOn(config, "fill") ? "Form filling" : "",
    toolOn(config, "reassure") ? "Reassure after a server error" : "",
  ].filter(Boolean);
  return [
    { label: "Name", value: config.intro.name || INSTALL_FALLBACK.name },
    { label: "Face", value: face },
    { label: "Launcher", value: look.launcher === "face" ? launcher : `${launcher}: “${look.launcherLabel || config.intro.name || INSTALL_FALLBACK.launcherLabel}”` },
    { label: "Position", value: POSITION_WORDS[look.position] ?? look.position },
    { label: "Language", value: config.language === "auto" ? "Match the page" : config.language },
    { label: "Special tools", value: tools.length ? tools.join(", ") : "None" },
  ];
}

// ── The heavy half, fetched when the band is reached ─────────────────────────────────────────────

/**
 * THE THREE STATE MODULES THE JOURNEY STANDS ON, AND WHY THEY ARE NOT IMPORTED (2026-09-25).
 *
 * `state/registry.ts` mints the tag, `state/activate-brain.ts` knows whether a workspace is connected
 * and `state/site-settings.ts` saves the file. All three stand on `state/agent.ts`, and `state/agent.ts`
 * is the agent runtime: imported statically by `EmbedSection.vue` and `InstallSetup.vue`, they put a
 * 952 KB chunk (320 KB at gzip -9) in the static graph of the landing, so every visitor to `/`
 * downloaded and executed the whole agent before the first word of a marketing page — to mint a tag
 * in a band most of them never scroll to.
 *
 * So they arrive together, by one dynamic import, when `#install` comes near the viewport
 * (`EmbedSection.vue`) or when a panel that wants them at once asks (`InstallSetup`'s `autoMint`).
 * Until then the band draws what it always drew before the mint landed: the placeholder tag, the copy
 * button held back, the "minting" line. `test/landing-entry-split.test.ts` pins that no landing
 * module imports any of them statically again.
 *
 * ONE PROMISE FOR THE PAGE, not one per caller: the band and the panel inside it both ask, and two
 * loads would be two identities racing for one IndexedDB.
 */
export interface InstallState {
  registry: typeof import("../state/registry.js");
  activate: typeof import("../state/activate-brain.js");
  siteSettings: typeof import("../state/site-settings.js");
}

/** `null` until the modules have landed; the components read through it and fall back until then. */
export const installState = shallowRef<InstallState | null>(null);

let loading: Promise<InstallState> | null = null;

/** Fetch and evaluate the three, once a page. A failed load is retried by the next caller. */
export function loadInstallState(): Promise<InstallState> {
  loading ??= Promise.all([
    import("../state/registry.js"),
    import("../state/activate-brain.js"),
    import("../state/site-settings.js"),
  ]).then(
    ([registry, activate, siteSettings]) => (installState.value = { registry, activate, siteSettings }),
    (err: unknown) => {
      loading = null;
      throw err;
    },
  );
  return loading;
}

/** Puts the once-a-page load back, for a test. Nothing in the app calls it. */
export function resetInstallState(): void {
  loading = null;
  installState.value = null;
}
