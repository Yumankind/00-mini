// --- Skills (file-based, Agent Skills standard) ---

export interface SkillInfo {
  /** The folder name — the id every other surface uses (install marker, env-grant scope, enable/
   *  disable, connector lookup). Not derivable from `name`; a SKILL.md may call itself anything. */
  slug: string;
  name: string;
  description: string;
  /** If true, only invocable explicitly (not offered to the model automatically). */
  disableModelInvocation: boolean;
}

export interface SkillListResponse {
  skills: SkillInfo[];
}

/** A curated, safe skill available in the shared skill store. */
export interface StoreSkillInfo {
  slug: string;
  name: string;
  /**
   * WHAT THE AGENT IS TOLD. This is the SKILL.md `description:` — written for the model, in the
   * model's terms ("Use to trim, order and render short cuts from video/audio in files/ or media/"),
   * because that sentence is what decides whether a skill fires at the right moment.
   *
   * It is NOT the line a person should read in a store. See `tagline`.
   */
  description: string;
  /**
   * WHAT A PERSON IS TOLD — one plain sentence, no folder names, no tool names, no jargon.
   *
   * Optional because most of the 143 bundled listings do not have one yet, and a store surface falls
   * back to `description` when it is missing. Where it IS present it wins everywhere a one-liner is
   * shown: rows, tiles, the featured slide, search results, the detail header. The two are different
   * sentences for different readers and neither can do the other's job — a description written to make
   * a model fire correctly reads, to a person, as a list of paths.
   */
  tagline?: string;
  /**
   * THE SKILL'S OWN SITE — where a person goes to see the thing itself, rather than the listing.
   *
   * Declared as `website:` in the SKILL.md frontmatter, beside `tagline`, and carried by exactly the
   * same hops. It is an http/https URL and nothing else: every reader (the engine's frontmatter
   * parser, the remote catalog parser, the site's normaliser, the store's worker) parses it and drops
   * what will not parse, because this string ends up as an `href` a person clicks.
   *
   * Absent on nearly every listing, and absent means no link is drawn — never a guessed one.
   */
  website?: string;
  version: number;
  situations: string[];
  /** Secret names this skill needs to run (values entered by the human, never seen by the agent). */
  requiresSecrets: string[];
  /** npm packages this skill needs installed. */
  requiresPackages: string[];
  /** "tool" wraps a bundled CLI (see run_marketing_tool); "skill" is pure instructions. */
  kind: "skill" | "tool";
  /** Connector id this skill runs on (see connectors-manifest.ts) — the store offers to connect it. */
  requiresConnector?: string;
  /** Minimum 00 version this skill needs (a SKILL.md may name a connector or tool an older build lacks). */
  minVersion?: string;
  /** True when this engine is older than `minVersion` — the store shows it, and install refuses. */
  tooNew?: boolean;
  /** Topic bucket for the store's App-Store-style browsing (see skill-catalog.ts). */
  category: SkillCategoryId;
  /** Published over the network rather than bundled in the app — shown as such, and never granted
   *  its declared secrets automatically (see skills-store.ts). */
  remote?: boolean;
  /** Needs a connected Overblast workspace to do anything — the store shows an "Overblast" badge. */
  requiresOverblast?: boolean;
  /** Only works inside the 00 app: it reaches for the app's secure vault (cards, wallet keys), so it
   *  cannot run as a standalone skill in another agent. The store shows a "00 app only" badge. */
  platformOnly?: boolean;
  /** The store withheld this platformOnly skill's SKILL.md body from a non-app caller. When true,
   *  `bodyGatedReason` carries the one sentence to show in the body's place. */
  bodyGated?: boolean;
  /** The sentence the store returned in place of a withheld body (only set when `bodyGated`). */
  bodyGatedReason?: string;

  // ── The AI Apps marketplace ────────────────────────────────────────────────────────────────────
  //
  // Everything below arrives from the marketplace catalog (the worker's `/v1/skills/catalog`), which
  // is what somebody ELSE wrote and a reviewer approved — as opposed to the bundled shelf and the
  // "by 00" bucket, which are ours. The fields are optional because three shelves share one card
  // shape: a bundled skill has no publisher and no price, and inventing "0" for it would put a
  // price badge on something that was never for sale.

  /** Published to the marketplace by another author, rather than bundled or published by 00. */
  marketplace?: boolean;
  /**
   * Which of the five things this listing is. Deliberately NOT `kind`, which already means
   * "instructions or a bundled CLI wrapper" on this type and is read that way by the store's
   * `isExternal`. An **AI App** is the third kind: a screen you and your agent share.
   *
   * `prompt` is a **prompt template**: a skill whose whole payload is `newSession[]` entries with
   * BLANKS (`inputs`) and no screen at all. Derived, never declared — `newSession` entries carrying
   * at least one `inputs` declaration, with no `apps[]` and no `filePreviews[]`. It rides the
   * existing skill-folder machinery unchanged (tar, signing, review, purchases, the fee); the kind
   * only decides which shelf it sits on and how a card draws it.
   *
   * `native` is the odd one out, and the only one that cannot be derived from a `ui/` manifest: the
   * skill's screens are 00's OWN, compiled into the app (the video editor's timeline, storyboard and
   * script views). A skill can only claim it by declaring `kind: native` in its SKILL.md, and that
   * declaration is honoured only on the BUNDLED shelf — see the note in skills-store.ts. Anywhere a
   * stranger's skill arrives, a declared `native` must be refused or downgraded: it is a claim about
   * this app, and only this app's own files get to make it.
   */
  listingKind?: "skill" | "app" | "viewer" | "native" | "prompt";
  /** `native` only: which of 00's built-in views this skill drives (`timeline`, `storyboard`, …) —
   *  the concrete answer to "built into 00 as what?", declared as `views:` in the SKILL.md. */
  views?: string[];
  /** Cents, in `currency`. 0 (or absent) = free. */
  priceCents?: number;
  currency?: "usd" | "eur";
  /**
   * This workspace already bought it. Never set by the engine's store list — the entitlement lives on
   * the platform (`GET /api/skills-store/purchases`) and the surface merges it in, so a slow or
   * offline platform costs a badge rather than the whole catalog.
   */
  owned?: boolean;
  /** Who wrote it. Shown as `@handle` everywhere the listing is shown (decision 5). */
  publisher?: { handle: string; displayName: string; avatarUrl?: string };
  /** Absolute https URLs, at most five, in the publisher's order. */
  screenshots?: string[];
  /**
   * The apps this listing ships, with the capabilities each one asks for — what the store turns into
   * consent lines so a buyer reads what an AI App will be allowed to do BEFORE they pay for it.
   * `capabilities` is deliberately `unknown` here: its authority is the UI manifest's schema
   * (skill-ui.ts), and a second, weaker copy of that shape in this file would be a second thing to
   * keep in step and the first one to drift.
   */
  apps?: StoreListingApp[];
  /**
   * `prompt` listings: the templates this listing ships, so a card and a detail pane can show the
   * prose with its blanks BEFORE anything is installed — the prompt-template equivalent of `apps`
   * and its consent lines. What a buyer is buying here IS the wording, so a listing that showed only
   * a name and a description would be a listing nobody could judge.
   */
  prompts?: StoreListingPrompt[];
  /**
   * THE MARK ON THIS LISTING'S TILE — a picture, or the name of a glyph.
   *
   * Two forms in one field, told apart by shape and never by a second flag:
   *
   *   - A **URL** — `/api/skills-store/…/icon.png`, or an https one from the marketplace. The
   *     listing's own artwork, and it always wins.
   *   - A **Tabler glyph name** — `"mail-forward"`, from a SKILL.md's `icon:` frontmatter. Every
   *     bundled skill names one; it is the answer for a listing that ships no artwork, which is most
   *     of them.
   *
   * A glyph name is `[a-z0-9-]+` and at most 40 characters (enforced where it is read, in
   * skills-store.ts), so it can carry no `/`, no `:` and no `.` — which is precisely what lets a
   * client decide by looking: a value that could be a path IS one, everything else is a glyph.
   */
  icon?: string;
  featured?: boolean;
  installs?: number;
  /** The published bundle's signature triple — checked at install, shown nowhere. */
  digest?: string;
  signature?: string;
  signer?: string;
}

/**
 * One prompt template inside a listing, as a store card shows it.
 *
 * The same three fields the New-session menu reads (`SkillNewSessionContribution`), minus everything
 * only the running client needs. `inputs` is the declaration itself rather than a summary, because
 * the blanks ARE the product: the store draws the prose with a pill per blank, exactly as the modal
 * will once it is installed.
 */
export interface StoreListingPrompt {
  id: string;
  label: string;
  prompt: string;
  inputs?: Record<string, SkillPromptInput>;
}

/** One app inside a marketplace listing, as its catalog entry describes it. */
export interface StoreListingApp {
  id: string;
  title: string;
  description?: string;
  /** The manifest's `capabilities` object, passed through untouched for the consent-line builder. */
  capabilities?: unknown;
}

/** The topic categories the store groups skills into. Presentation (label/icon/color) lives web-side. */
export type SkillCategoryId =
  | "seo"
  | "content"
  | "email"
  | "growth"
  | "sales"
  | "ads"
  | "analytics"
  | "automation"
  // Connector-backed categories: skills that drive a provider's own CLI (see connectors-manifest.ts).
  | "dev"
  | "cloud"
  | "workspace"
  | "finance";

export interface StoreListResponse {
  skills: StoreSkillInfo[];
}

/** One file inside a store skill's folder (for the detail view / download). */
export interface StoreSkillFile {
  /** Path relative to the skill folder, forward-slashed (e.g. "references/methodology.md"). */
  path: string;
  size: number;
}

export interface StoreSkillFilesResponse {
  files: StoreSkillFile[];
}

/** Result of installing a store skill into an agent. */
export interface SkillInstallResult {
  ok: true;
  slug: string;
  /** Required secret names that are not yet in the vault — prompt the human to add them. */
  missingSecrets: string[];
  requiresPackages: string[];
  /** Live state of the skill's connector, when it declares one: the install provisions the provider's
   *  CLI, but SIGNING IN is a human step, so the caller is expected to offer it next. */
  connector?: ConnectorStatus & { installError?: string };
}

/** A store skill whose installed copy is out of date. */
export interface SkillUpdate {
  slug: string;
  fromVersion: number;
  toVersion: number;
  /** Newly required secrets not present in the installed copy. */
  newSecrets: string[];
  newPackages: string[];
}

export interface SkillUpdatesResponse {
  updates: SkillUpdate[];
}

/** One skill folder in an agent's workspace — on or off, store-installed or self-authored. */
export interface SkillFolder {
  slug: string;
  /** False when it has been moved to `skills-off/`, where Pi's loader never sees it. */
  enabled: boolean;
  fromStore: boolean;
  /** One of the engine's starter skills (copied into every new agent). Optional because an older
   *  engine — a remote agent's — answers without it; absent reads as "not bundled". */
  bundled?: boolean;
}

export interface SkillFoldersResponse {
  folders: SkillFolder[];
}

// --- Publishing a skill to the public store -------------------------------
//
// A skill an agent wrote is a private file until a HUMAN REVIEWER approves it. Submitting uploads a
// copy of the folder to the workspace's platform and puts it in a queue; nothing is public before
// that queue says so, and the surfaces have to keep saying it — an operator who believes "submitted"
// means "listed" has published something they never showed anyone.

/** Where one submission stands. `rejected` carries the reviewer's sentence in `reviewNote`;
 *  `unlisted` is an approved skill the platform has since taken out of the store. */
export type SkillSubmissionStatus = "pending" | "approved" | "rejected" | "unlisted";

/** One row of the workspace's own submission list. Mirrors the platform's `SkillSubmission`. */
export interface SkillSubmission {
  id: string;
  /** The folder name it was packed from — how a row is matched back to a skill on this machine. */
  slug: string;
  name: string;
  description?: string;
  /** 0 = free. Paid needs Stripe on the workspace; the platform refuses otherwise. */
  priceCents?: number;
  currency?: string;
  status: SkillSubmissionStatus;
  /** The store's version for this slug — the platform mints it, one per accepted submission.
   *  Submitting again bumps it and takes the listing down until the new one is approved. */
  version: number;
  /** The reviewer's note. Present on a rejection; may accompany an approval too. */
  reviewNote?: string | null;
  createdAt?: string;
  updatedAt?: string;
  approvedAt?: string | null;
}

export interface SkillSubmissionsResponse {
  /** False when this agent has no Overblast workspace — an empty list, not an error. */
  linked: boolean;
  submissions: SkillSubmission[];
  /** The workspace this would publish under, shown as the publisher name. */
  publisher?: string;
}

export interface SkillPublishResponse {
  ok: true;
  submission: SkillSubmission;
  publisher?: string;
  /** The platform's own sentence about what just happened — it distinguishes a first submission
   *  from a resubmission, which takes an existing listing down until it is approved again. */
  message?: string;
}

// --- Connectors (log into a provider's official CLI from the UI) ---
//
// A connector is one provider + its official command-line tool + the one command that logs into it.
// Skills declare `requires-connector: <id>`; the store installs the CLI and runs that login for the
// operator. Credentials stay in the CLI's own config — 00 only ever asks it "are you logged in?".

/** How the human proves who they are — decides which affordance the connect dialog leads with. */
export type ConnectorAuthKind = "browser" | "device-code" | "paste-code" | "token" | "mcp-oauth";

/** Live state of one connector on this machine. */
export interface ConnectorStatus {
  id: string;
  /** Is the CLI runnable here? Always true for token connectors (there is no binary). */
  installed: boolean;
  /** Does the provider's own status command report an active login? */
  connected: boolean;
  /** Who it is logged in as, when the CLI says. */
  account?: string;
  /** Token connectors only: declared secret names the vault doesn't have yet. */
  missingSecrets: string[];
}

export interface ConnectorView extends ConnectorStatus {
  label: string;
  blurb: string;
  /** Products this one login unlocks — what makes a 1/5 connector worth more than a 1/5 API key. */
  unlocks: string[];
  /** Operator-facing effort, 1 (click → Allow) to 5 (infrastructure credentials). */
  difficulty: 1 | 2 | 3 | 4 | 5;
  authKind: ConnectorAuthKind;
  requiresSecrets: string[];
  tokenUrl?: string;
  note?: string;
  docsUrl: string;
  /** The command 00 runs — also the escape hatch to run by hand on a headless machine. */
  loginCommand?: string;
  canDisconnect: boolean;
  /** e.g. "brew install gh" — shown before installing, and if the install fails. */
  installLabel?: string;
  /** Another connector id that must be connected first (Google Workspace needs Google Cloud). */
  prerequisite?: string;
  /** For `mcp-oauth`: the remote MCP server this connector speaks to, shown before authorizing. */
  mcpUrl?: string;
}

export interface ConnectorsResponse {
  connectors: ConnectorView[];
}

// ── What an installed skill contributes to the app's own UI ──────────────────────────────────────
//
// The two places a skill is allowed to reach into a client: a file viewer (an iframe that renders one
// file kind) and a new-session action (an entry in the "New session" menu). The engine scans the
// installed manifests, merges the agent's preferences over them and serves the result; the shapes below
// are that answer. The MANIFEST types — what a SKILL.md's ui block may declare before validation — stay
// engine-side, because nothing but the parser ever sees one.

export interface SkillViewerContribution {
  skill: string;
  /** A suffix glob and nothing else: `*.movie.json`. */
  match: string;
  title: string;
  /** Bundle file inside the skill, served through the engine's asset route. */
  entry: string;
  /** Declarative prompt buttons — the host renders them beside the viewer; clicking prefills the file
   *  composer, never sends. */
  actions?: Array<{ id: string; label: string; prompt: string }>;
  /** False until the operator has said yes ONCE for this skill drawing in their app. */
  allowed: boolean;
}

// ── Starting prompts with placeholders ──────────────────────────────────────────────────────────
//
// A new-session prompt may carry BLANKS the person fills by clicking — `{{clips}}` in the prompt,
// declared in the entry's `inputs`. The template itself is never editable: the modal shows the prose
// with a pill per blank, and Send composes the final message. Which is why this lives beside the
// contribution rather than inside a client: three surfaces (the Mac's modal, the phone's native
// pickers, the worker's manifest derivation) read the same declaration, and a second spelling of it
// would be the first thing to drift.

/** The ten kinds of blank. Nothing here is free-text editing of the TEMPLATE — only of a blank. */
export type SkillPromptInputKind =
  | "text"
  | "longtext"
  | "number"
  | "date"
  | "datetime"
  | "select"
  | "choice"
  | "files"
  | "file"
  | "folder";

/** One option of a `select` or `choice`. `image` is a preview: skill `ui/`-relative, or workspace-relative. */
export interface SkillPromptOption {
  value: string;
  label?: string;
  image?: string;
  /**
   * A line under the label, in the picture gallery an image-bearing option list is drawn as — for the
   * option a label cannot finish ("flat colour, hard shadows, 90s print" under "Risograph"). Never
   * part of the composed message: the LABEL is what the person chose, and it stays what they said.
   */
  description?: string;
}

/**
 * Where a `file`/`files` blank may take its files from.
 *
 * `workspace` browses what the agent already has; `computer` uploads from this machine. Absent means
 * BOTH — the behaviour of every manifest written before this field existed. Naming one is a real
 * restriction, and a useful one: a blank that means "one of the clips you already filed" has no use
 * for an upload button, and one that always wants a fresh recording has no use for the tree.
 */
export type SkillPromptFileSource = "workspace" | "computer";

/**
 * One declared blank. Several fields mean different things per kind and that is deliberate — the
 * manifest reads as English (`"min": 1` on files is "at least one file", on a number it is the floor),
 * and the validator refuses a field on a kind that has no use for it BY NAME.
 */
export interface SkillPromptInput {
  kind: SkillPromptInputKind;
  /** What the empty pill says. Falls back to the placeholder's id. */
  label?: string;
  /** Ghost text inside the control (text/longtext/number only). */
  placeholder?: string;
  /** When true the blank may stay empty and Send still enables. */
  optional?: boolean;
  /** text/longtext: characters. number: the largest value. files: how many files at most. */
  max?: number;
  /** number: the smallest value. files: how many files at least. */
  min?: number;
  /** number only. */
  step?: number;
  /** select/choice. */
  options?: SkillPromptOption[];
  /** choice only: checkboxes rather than radio chips. */
  multiple?: boolean;
  /**
   * select/choice: may the person answer with their OWN words when no option fits?
   *
   * True unless the manifest says otherwise — a list of options is a set of suggestions, and the one
   * thing a person knows that the author did not is the answer that was never on it. The surface
   * offers a last entry ("Something else…", or "Use “<what you typed>”" from the search box) which
   * turns the pill into free text, and the composed message then carries that text VERBATIM in place
   * of an option's label. Say `"custom": false` to close it, for the blank whose options really are
   * the whole world (a channel the skill can actually post to, a format it can actually write).
   */
  custom?: boolean;
  /** select/choice: one of the option values (an array when `multiple`). text/number: a starting value. */
  default?: string | number | string[];
  /** files/file: a MIME list, as an `<input accept>` takes it. */
  accept?: string;
  /** files/file: the workspace folder an uploaded file lands in — one the AGENT can read. */
  into?: string;
  /** files/file: which sources the blank offers. Absent ⇒ both; one entry ⇒ only that one. */
  sources?: SkillPromptFileSource[];
}

// ── The mark on a row: one icon shape, everywhere ───────────────────────────────────────────────
//
// A skill names its icon in ONE of three ways, and the same shape is accepted wherever an icon is
// (a New-Session entry, an AI App). The bare string is the original and stays the common case; the
// object is what lets a skill ship its OWN mark rather than pick one of ours.
//
// The svg is deliberately never inlined into the DOM — the client tints it with a CSS `mask-image`
// over a coloured box, so a skill's file cannot bring markup, script or a remote reference into the
// app's document. `color`/`background` are validated against a strict grammar in the engine
// (skill-ui.ts): hex / rgb() / hsl() / named colours, plus gradients built only from those.

/** A skill's own icon file, or a glyph on a tile it colours. Exactly one of image/svg/glyph. */
export interface SkillIconSpec {
  /** `ui/`-relative square raster (png/jpg/jpeg/webp), drawn as a rounded square, object-fit cover. */
  image?: string;
  /** `ui/`-relative monochrome SVG, tinted with `color` through a CSS mask (never inlined). */
  svg?: string;
  /** Tabler glyph name — the string form, written out so it can carry `color`/`background` too. */
  glyph?: string;
  /** CSS colour for the mark itself (the svg's tint, the glyph's stroke). */
  color?: string;
  /** CSS colour or `linear-`/`radial-`/`conic-gradient(...)` behind the mark. */
  background?: string;
}

/** What an `icon` field may hold: a Tabler glyph name, or the declared form above. */
export type SkillIcon = string | SkillIconSpec;

export interface SkillNewSessionContribution {
  skill: string;
  /** Slug-shaped, unique within the skill — it becomes half of the `skill:id` preference key. */
  id: string;
  label: string;
  /** Tabler glyph name (unknown names fall back in the client's icon component), or a `SkillIconSpec`
   *  naming the skill's own image/svg and the colours it is drawn in. */
  icon?: SkillIcon;
  /** Prefilled into the composer — never auto-sent. */
  prompt: string;
  /** Optional starter document written into the working folder before the prompt runs. The manifest may
   *  give `content` as any JSON value (an object is the common case for a .json scaffold). */
  scaffold?: { file: string; content?: unknown };
  /** The blanks in `prompt`, keyed by the `{{id}}` they fill. Absent ⇒ the prompt is sent as written,
   *  exactly as every entry behaved before placeholders existed. */
  inputs?: Record<string, SkillPromptInput>;
  hidden: boolean;
  /** How often this action has been picked — half of the menu's sort key. */
  uses: number;
  /** When it was last picked, ms since the epoch. ABSENT means "never, or before this engine started
   *  keeping the answer" — the client's ranking treats that as an old use rather than a recent one,
   *  so a counter written by an older build still means something. */
  lastUsedAt?: number;
}

/**
 * The agent's OWN pages, as the sessions panel's shelf names them — `view:<name>`.
 *
 * A closed list, shared by the engine (which validates a pin against it) and the web (which draws
 * them in this order): a `view:` key naming anything else is not a page this app has, and is dropped
 * rather than stored as a row nobody can render.
 */
// `artifacts` (2026-09-24): what the workspace shared for review — pinned from the dropdown like the
// file explorer, never seeded (see DEFAULT_PANEL_VIEWS).
export const PANEL_VIEW_NAMES = ["files", "activity", "tasks", "schedules", "watchers", "artifacts"] as const;
export type PanelViewName = (typeof PANEL_VIEW_NAMES)[number];

/**
 * The views the panel has always shown, seeded into `pinned` the first time the engine writes it.
 *
 * The file explorer is deliberately NOT among them: it is the one page here that is new, and a row
 * nobody asked for appearing in everybody's panel on upgrade is exactly what the rest of this list
 * exists to avoid. It is pinned the way an app is — from the dropdown.
 */
export const DEFAULT_PANEL_VIEWS: readonly PanelViewName[] = ["activity", "tasks", "schedules", "watchers"];

export interface SkillUiContributions {
  viewers: SkillViewerContribution[];
  newSession: SkillNewSessionContribution[];
  /**
   * What the operator FIXED to the sessions panel's own shelf, in pin order — `entry:<skill>:<id>`
   * for a New-session entry, `app:<skill>:<id>` for an AI app, `view:<name>` for one of the agent's
   * own pages (see `PANEL_VIEW_NAMES`).
   *
   * One list of explicit yeses, and nothing else: an absent key is simply not on the shelf, and
   * there is no "unpinned" list to contradict this one. The kinds are prefixed because this is the
   * one place they share a namespace: a skill may ship an entry and an app with the same id, and
   * pinning one must not pin the other.
   *
   * A skill's entry or app starts off the shelf and is pinned FROM the New-session dropdown, which
   * lists every one of them. The VIEWS are the single exception — the panel has always shown
   * Activity, Tasks, Scheduled and Watchers, so the engine seeds those four the first time it
   * writes the list (see `DEFAULT_PANEL_VIEWS`). From that point the list is explicit both ways, and
   * unpinning a view is simply its key not being here.
   */
  pinned?: string[];
}

// ── AI Apps: the second tier ────────────────────────────────────────────────────────────────────
//
// A viewer draws one file and can only prefill the composer. An APP is a full-pane page that may —
// per capability, and only once the operator says so at the Mac — read and write named folders of
// the workspace, play media from them, run wasm and workers, run the agent's own tools as jobs,
// take dropped files and keep state. It still has NO network: every byte goes through the host's
// bridge. These shapes are what `GET /api/agents/:id/skill-apps` answers with, so the sidebar can
// list an app it has not been granted yet and offer "Allow…".

/** What an app ASKS for. Absent keys are not asked for; there is no `network` and none is planned. */
export interface SkillAppCapabilities {
  /** Workspace-relative folder scopes. `media/**` descends; `media` is that one folder. */
  files?: { read: string[]; write: string[] };
  /** Play video/audio/images from the read scopes (bytes arrive over the bridge as blobs). */
  media?: true;
  compute?: { wasm?: boolean; workers?: boolean };
  /** Names of the agent's own custom tools this app may run as jobs. */
  tools?: string[];
  /** Where a dropped file lands — a folder inside `files.write`. */
  import?: { into: string };
  /** Remember its own settings between opens (host-held JSON, never the page's storage). */
  state?: true;
}

/** The capability KEYS consent is given in — one checkbox, one line, in the dialog. */
export type SkillAppCapabilityKey = "files" | "media" | "compute" | "tools" | "import" | "state";

/**
 * One thing an app's skill declares (`requires-packages:`) that THIS machine does not have yet
 * (2026-10-01). An app with any is not ready: the host shows what is missing and, when every one is
 * `installable`, an Install that runs the engine's own installers; otherwise the `reason` for the rest.
 */
export interface SkillAppNeed {
  id: string;
  label: string;
  /** The engine can install it here (a known package, a first-party CLI, an npm CLI). */
  installable: boolean;
  /** Why it cannot be installed here (wrong OS, not an auto-installable package). */
  reason?: string;
}

export interface SkillAppContribution {
  skill: string;
  id: string;
  title: string;
  /** A Tabler glyph name, or the app's own image/svg mark — see `SkillIcon`. */
  icon?: SkillIcon;
  description: string;
  /** HTML inside the skill's ui/ folder — an app is served by URL, so siblings resolve. */
  entry: string;
  /**
   * The files this app calls its OWN, as suffix globs (`["*.deck.json"]`) — what the launcher lists
   * under "Recent with <App>". Absent ⇒ everything under the app's `files.write` scopes. An explicit
   * `[]` means the app has no files of its own, and the launcher is skipped entirely for it.
   */
  opens?: string[];
  /**
   * How the page uses the pane. `"scroll"` (the default) is a document: it grows past the pane and
   * the host leaves room under it for the composer. `"fill"` is a canvas — a timeline, a board, a
   * player — that draws itself to the pane's exact height and must not have a bar sitting on it, so
   * the composer minimizes to a chip instead.
   */
  layout?: "scroll" | "fill";
  /** What the manifest asks for. */
  capabilities: SkillAppCapabilities;
  /** The SUBSET the operator allowed, or null when they were never asked. Not the same as `[]`,
   *  which is a real answer: "yes, open it, with none of what it asked for". */
  granted: SkillAppCapabilityKey[] | null;
  /** What its skill needs installed and this machine lacks. Absent: READY, nothing to set up. */
  needs?: SkillAppNeed[];
  /** The engine is installing those needs right now (`POST …/skill-apps/prepare`). */
  preparing?: boolean;
}
