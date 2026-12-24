/**
 * The owner's setup flow, rendered as a CENTRED MODAL WIZARD. The decisions and the
 * documents it produces are in setup-model.ts and wizard-model.ts; this file is one screen at a
 * time, a progress row, and two copy buttons at the end.
 *
 * WHY it lives inside the panel and not in a console of ours: there is no account at level 0 and no
 * server of ours to log in to. The person who pasted the snippet is the first to open the panel on
 * their own site, and that is the entire authentication story for this flow — which is also why it
 * ends by handing them a file to save or a tag to paste, and never by storing anything anywhere.
 *
 * WHY A MODAL AND NOT THE PANEL BODY. Setting up an agent is a different job from talking to one:
 * it asks a dozen questions and it is done once. Rendered into the 400 px transcript it was a long
 * scroll of every question at once, with the chat it replaced sitting underneath it. As a modal it
 * is one question a screen, the transcript is still there behind the dim, and the widget's own
 * furniture (the launcher, the composer) does not have to pretend to be a form. It is still inside
 * the SAME closed shadow root — the flow never puts a node on the host page.
 */

import type { ClaimNonceResult, RegisterResult } from "../registry/client.js";
import { normalisePath, type Carrier, type SiteConfig } from "../site-config.js";
import { prefixRuleLine } from "../crawl/guards.js";
import { MINI_NAME, pixelFaceSvg } from "../../../src/mini/brand.js";
import { applyTranslations, t } from "../../../src/i18n/i18n.js";
import { PICKABLE_LANGUAGES } from "../../../src/i18n/languages.js";
import { LOOKS_CSS, WIZARD_CSS } from "../../../src/mini/mini-css.js";
import {
  WELL_KNOWN_PATH,
  checkSiteFile,
  describeClaimNonce,
  describeRegistration,
  isDevOrigin,
  sessionKindHelp,
  type RegistrationView,
  type SetupAnswers,
} from "./setup-model.js";
import {
  PERSONA_SUGGESTION,
  SITE_FILE_NAME,
  answersFromConfig,
  capabilityRows,
  monitoringOffReason,
  monitoringToolRows,
  carrierOutputs,
  conditionOf,
  defaultWizardAnswers,
  launcherRows,
  looksAvatar,
  looksColors,
  moodOf,
  mockSpot,
  panelRows,
  positionRows,
  radiusRows,
  sizeRows,
  summarise,
  themeRows,
  triggerConditions,
  triggerLine,
  triggerMoods,
  wizardSteps,
  type SegmentRow,
  type TriggerConditionId,
  type WizardStepId,
  validateStep,
  wizardSiteConfig,
  type LooksChoice,
  type WizardAnswers,
} from "./wizard-model.js";
import { DEFAULT_NUDGE_MS, LIMITS, type MiniNudge } from "../site-config.js";
import { MAX_TRIGGERS, SAY_MAX, type Trigger } from "../journey/triggers.js";
import { mountFace, type FaceHandle } from "./avatar-seam.js";
import { customFaceFromCells, imageDataUrlProblem, isHexColor, type AvatarChoice } from "../../../src/avatars/choice.js";
import {
  imageProblemLine,
  looksCarousel,
  looksChoiceFor,
  looksGlyph,
  looksIndexOf,
  looksItems,
  type LooksItem,
} from "../../../src/avatars/looks.js";
import { imageToCells } from "../../../src/avatars/pixel.js";
import { decodePicture, squarePictureDataUrl } from "../../../src/avatars/picture.js";

/**
 * What step 4's Register card is given.
 *
 * Actions, not a client: the flow asks to register and asks for the claim link, and everything about
 * how those are fetched — and whether a registry exists at all — belongs to `registry/client.ts`.
 * `openTab` is injectable because a test has no window and because opening one is the single
 * side-effect on this card.
 */
export interface AdminFlow {
  register(): Promise<RegisterResult>;
  claimUrl(): string | null;
  /**
   * Ask the registry for a fresh claim code. Absent ⇒ the button is not shown at all, which
   * is what a build pointed at a worker without the route should do: the card says where the one
   * claim link went and stops there, rather than offering a door that answers 404.
   */
  reissueClaim?(): Promise<ClaimNonceResult>;
  openTab?(url: string): void;
}

/** What step 4's first card names, so the licence is read BEFORE any download. */
export interface LocalAiCard {
  sizeMb: number;
  model: { name: string; licenseName: string; licenseUrl: string; useRestrictionsUrl?: string };
  note?: string;
  /** What loading it leaves on the owner's own page (`LocalAiOffer.footprint`). */
  footprint?: string;
}

export interface SetupOptions {
  origin: string;
  ref: string;
  /** The product host the snippet points at, e.g. https://infinite.0-0.chat */
  productHost: string;
  fetchImpl: typeof fetch;
  /**
   * THE SETTINGS IN FORCE, as the resolved carrier's document. The wizard opens ON THEM.
   *
   * Absent only where there are none — a site with no `site.json` and no `data-site`, which is the
   * one case the blank form is the truth. See `answersFromConfig` for why a blank form otherwise is
   * a silent erasure rather than a fresh start.
   */
  config?: SiteConfig;
  /**
   * Which carrier that document came from, so the review pre-selects the one already in use.
   *
   * It is the resolver's own union (`site-config.ts::Carrier`) rather than a copy of it, which is
   * the lesson `"workspace"` taught when it was added in 2026-09-18's round: a second spelling of
   * one list is a compile error at best and a silently unhandled case at worst. Only `"snippet"` is
   * acted on below; every other carrier means the settings live in a document, which is what the
   * wizard assumes.
   */
  carrier?: Carrier;
  /**
   * Called ONLY on Done. Never while the owner is walking the screens: opening the gear
   * relabelled the live launcher and the live panel to whatever the current screen said, and Discard
   * had nothing to put back — the panel read "00 Mini" until a reload (QA pass, 2026-09-11).
   */
  onApply(config: SiteConfig): void;
  /** The owner's agent key already in force, so re-opening the gear does not lose it. */
  linkPub?: string;
  /** Absent ⇒ step 4 offers the device and "later" only, and says nothing about registering. */
  admin?: AdminFlow;
  /** Owner-facing notes about the settings in force: a rejected site file, a clamped field. */
  notes?: string[];
  /** The model the panel would offer, named on step 4's first card. */
  localAi?: LocalAiCard;
  /** Told when the modal closes, so the panel can put focus back where it was. */
  onClose?(): void;
  /**
   * The language the panel is already speaking, and its table (src/i18n/i18n.ts).
   *
   * THIS MODULE IS A SEPARATE BUNDLE, so it holds its own copy of the i18n module with its own
   * empty table. The panel hands over the one it fetched instead of this module fetching the same
   * file again — one request for the language, however many bundles read it.
   */
  language?: string | null;
  translations?: Record<string, string>;
}

export interface SetupHandle {
  open(): void;
  close(): void;
  isOpen(): boolean;
}

const el = <K extends keyof HTMLElementTagNameMap>(
  tag: K,
  props: Partial<HTMLElementTagNameMap[K]> = {},
  children: (Node | string)[] = [],
): HTMLElementTagNameMap[K] => {
  const node = document.createElement(tag);
  Object.assign(node, props);
  for (const c of children) node.append(c);
  return node;
};

const FOCUSABLE = "button:not([disabled]), input:not([disabled]), select, textarea, a[href]";

export function renderSetup(container: HTMLElement, opts: SetupOptions): SetupHandle {
  // A WORKSPACE DOCUMENT IS IN FORCE: the loader draws no gear then (`ownerSetupOffered`), so
  // this is never reached from a visitor's panel; if anything ever calls it anyway it draws nothing at
  // all, rather than a wizard whose output nothing reads or a summary a visitor should never see.
  if (opts.carrier === "workspace") return { open() {}, close() {}, isOpen: () => false };
  // First, before a single string is read: this bundle's table is empty until the panel fills it.
  if (opts.translations) applyTranslations(opts.translations, opts.language ?? null);
  // THE LOOKS ROW'S AND THE WIZARD'S PIXELS come with the wizard, not with `e.js` (`styles.ts`): once per
  // shadow root.
  const root = container.getRootNode() as ShadowRoot | Document;
  if (!root.querySelector("style[data-mini-looks]")) {
    const style = document.createElement("style");
    style.setAttribute("data-mini-looks", "");
    style.textContent = LOOKS_CSS + WIZARD_CSS;
    (root instanceof Document ? root.head : root).append(style);
  }
  // The settings in force are the starting answers; the defaults only where there are none.
  const answers: WizardAnswers = opts.config
    ? answersFromConfig(opts.config, opts.origin, {
        ...(opts.carrier === "snippet" ? { carrier: "snippet" as const } : {}),
        ...(opts.linkPub ? { linkPub: opts.linkPub } : {}),
      })
    : { ...defaultWizardAnswers(opts.origin), linkPub: opts.linkPub ?? "" };
  /** The answers as they were opened on, so DISCARD can actually discard (see `requestClose`). */
  const opened: WizardAnswers = structuredAnswers(answers);
  const dev = isDevOrigin(opts.origin);
  const host = hostOf(opts.origin);

  let at = 0;
  /** True once anything has been typed: the only reason a close asks a question. */
  let dirty = false;
  let open = false;

  // ── the modal ──────────────────────────────────────────────────────────────────────────────
  const modal = el("div", { className: "mini-modal" });
  modal.dataset.open = "0";
  const backdrop = el("div", { className: "mini-modal-backdrop" });
  const card = el("div", { className: "mini-wizard" });
  card.setAttribute("role", "dialog");
  card.setAttribute("aria-modal", "true");
  card.setAttribute("aria-labelledby", "mini-wizard-title");

  const face = el("div", { className: "mini-face", innerHTML: pixelFaceSvg({ size: 26 }) });
  const heading = el("h2", { id: "mini-wizard-title", textContent: t("Set up {product} for {host}", { product: MINI_NAME, host }) });
  const closeBtn = el("button", { className: "mini-icon", type: "button", textContent: "✕", title: t("Close") });
  const head = el("div", { className: "mini-wizard-head" }, [face, heading, closeBtn]);

  const stepsRow = el("div", { className: "mini-steps" });
  stepsRow.setAttribute("aria-label", t("Setup steps"));
  const stepButtons = wizardSteps().map((step, i) => {
    const button = el("button", { className: "mini-step", type: "button" }, [
      el("i", { textContent: String(i + 1) }),
      el("span", { textContent: step.label }),
    ]);
    button.addEventListener("click", () => {
      if (i < at) go(i);
    });
    stepsRow.append(button);
    return button;
  });

  const body = el("div", { className: "mini-wizard-body" });
  body.addEventListener("input", () => (dirty = true));
  body.addEventListener("change", () => (dirty = true));

  const foot = el("div", { className: "mini-wizard-foot" });
  const backBtn = el("button", { type: "button", textContent: t("Back") });
  const skipBtn = el("button", { className: "mini-grow", type: "button", textContent: t("Skip") });
  const nextBtn = el("button", { className: "primary", type: "button", textContent: t("Next") });
  const footError = el("p", { className: "mini-error" });
  backBtn.addEventListener("click", () => go(at - 1));
  skipBtn.addEventListener("click", () => go(at + 1));
  nextBtn.addEventListener("click", () => {
    if (wizardSteps()[at]!.id === "review") {
      finish();
      return;
    }
    const wrong = validateStep(wizardSteps()[at]!.id, answers);
    if (wrong) {
      footError.textContent = wrong;
      return;
    }
    go(at + 1);
  });

  card.append(head, stepsRow, body, foot);
  modal.append(backdrop, card);
  container.append(modal);

  // ── the doors out ──────────────────────────────────────────────────────────────────────────
  backdrop.addEventListener("click", () => requestClose());
  closeBtn.addEventListener("click", () => requestClose());
  card.addEventListener("keydown", (event) => {
    const e = event as KeyboardEvent;
    if (e.key === "Escape") {
      // The panel closes on Escape too (panel.ts listens on the shadow root). While the wizard is
      // up, Escape is the wizard's: one key, one meaning, the nearest thing first.
      e.stopPropagation();
      e.preventDefault();
      requestClose();
      return;
    }
    if (e.key !== "Tab") return;
    // The trap. A modal that lets Tab walk out onto the host page behind it is not a modal, and on
    // somebody else's website "behind it" is a page we do not control.
    const stops = [...card.querySelectorAll<HTMLElement>(FOCUSABLE)].filter((n) => !n.hidden && n.offsetParent !== null);
    if (!stops.length) return;
    const first = stops[0]!;
    const last = stops[stops.length - 1]!;
    const active = card.getRootNode() instanceof ShadowRoot ? (card.getRootNode() as ShadowRoot).activeElement : document.activeElement;
    if (e.shiftKey && active === first) {
      e.preventDefault();
      last.focus();
    } else if (!e.shiftKey && active === last) {
      e.preventDefault();
      first.focus();
    }
  });

  function requestClose(): void {
    if (!dirty) {
      close();
      return;
    }
    // NEVER `window.confirm`: a native dialog on somebody else's website blocks their whole tab and
    // is the host page's furniture, not ours (the same rule the visitor's confirm follows).
    foot.replaceChildren(
      el("p", { className: "mini-note", textContent: t("Discard changes?") }),
      el("span", { className: "mini-grow" }),
      keep(),
      discard(),
    );
    function keep(): HTMLButtonElement {
      const b = el("button", { type: "button", textContent: t("Keep editing") });
      b.addEventListener("click", () => paintFoot());
      return b;
    }
    function discard(): HTMLButtonElement {
      const b = el("button", { className: "primary", type: "button", textContent: t("Discard") });
      b.addEventListener("click", () => {
        Object.assign(answers, structuredAnswers(opened));
        dirty = false;
        at = 0;
        close();
      });
      return b;
    }
  }

  function close(): void {
    open = false;
    modal.dataset.open = "0";
    opts.onClose?.();
  }

  function finish(): void {
    opts.onApply(wizardSiteConfig(answers, opts.ref, "site-file"));
    // What was applied is what a later Discard goes back TO — it is the live document now.
    Object.assign(opened, structuredAnswers(answers));
    dirty = false;
    close();
  }

  // ── the walk ───────────────────────────────────────────────────────────────────────────────
  function go(next: number): void {
    at = Math.max(0, Math.min(wizardSteps().length - 1, next));
    paint();
  }

  function paint(): void {
    const step = wizardSteps()[at]!;
    for (const [i, button] of stepButtons.entries()) {
      button.dataset.state = i < at ? "done" : i === at ? "current" : "next";
      button.disabled = i > at;
      if (i === at) button.setAttribute("aria-current", "step");
      else button.removeAttribute("aria-current");
    }
    footError.textContent = "";
    // The switches of step 3 are rebuilt with the screen; their repainters must not outlive it.
    repaints = [];
    const built = screenFor(step.id);
    body.replaceChildren(
      el("h3", { textContent: step.title }),
      el("p", { className: "mini-note", textContent: step.help }),
      ...built.nodes,
    );
    body.scrollTop = 0;
    paintFoot();
    // preventScroll: focusing a control far down a screen (the review's first Copy) would otherwise
    // scroll the body to it, and every step must start at its own first line.
    built.focus?.focus({ preventScroll: true });
  }

  function paintFoot(): void {
    const step = wizardSteps()[at]!;
    backBtn.disabled = at === 0;
    nextBtn.textContent = step.id === "review" ? t("Done") : t("Next");
    skipBtn.hidden = !step.optional;
    foot.replaceChildren(backBtn, footError, step.optional ? skipBtn : el("span", { className: "mini-grow" }), nextBtn);
  }

  // ── the seven screens ──────────────────────────────────────────────────────────────────────
  function screenFor(id: WizardStepId): { nodes: Node[]; focus?: HTMLElement } {
    if (id === "intro") return introScreen();
    if (id === "read") return readScreen();
    if (id === "capabilities") return capabilitiesScreen();
    if (id === "looks") return looksScreen();
    if (id === "triggers") return triggersScreen();
    if (id === "knowledge") return knowledgeScreen();
    return reviewScreen();
  }

  /**
   * Screen 1: the line a visitor reads, and the rule about what is read back.
   *
   * THE NAME LEFT THIS SCREEN on 2026-09-11. So does the
   * language. What is left is the one sentence under the name and, on a dev origin, the domain the
   * site will finally live on — which is a fact about this deployment rather than about the agent.
   */
  function introScreen(): { nodes: Node[]; focus?: HTMLElement } {
    const nodes: Node[] = [
      el("div", {
        className: "mini-rule",
        textContent: t("It reads {origin} and nothing else. Ever. Not a setting — a rule.", { origin: opts.origin }),
      }),
    ];

    const line = el("input", {
      type: "text",
      maxLength: 200,
      placeholder: t("I know this site. Ask me where anything is."),
      value: answers.introLine,
    });
    line.addEventListener("input", () => (answers.introLine = line.value));

    nodes.push(field(t("One line"), line, t("Shown under the name, at the top of the panel.")));

    if (dev) {
      const domain = el("input", { type: "text", placeholder: "https://example.com", value: answers.finalDomain });
      domain.addEventListener("input", () => (answers.finalDomain = domain.value.trim()));
      nodes.push(
        el("p", { className: "mini-note", textContent: t("Dev mode: this is a local origin.") }),
        field(t("The domain it will finally live on (optional)"), domain),
      );
    }
    return { nodes, focus: line };
  }

  function readScreen(): { nodes: Node[]; focus?: HTMLElement } {
    const depth = el("select");
    depth.append(el("option", { value: "1", textContent: t("1 — this page and its links") }));
    depth.append(el("option", { value: "2", textContent: t("2 — and their links (default)") }));
    depth.value = String(answers.depth);
    depth.addEventListener("change", () => (answers.depth = Number(depth.value)));

    const ttl = el("input", { type: "number", min: "1", max: "365", value: String(answers.ttlDays) });
    ttl.addEventListener("input", () => (answers.ttlDays = Number(ttl.value)));

    const nodes: Node[] = [
      field(t("How deep to look on load"), depth),
      field(t("Keep a page for (days)"), ttl, t("After that it is read again. 1 to 365.")),
      // The rule about what a prefix covers is one translated sentence of its own (crawl/guards.ts),
      // appended to each hint rather than folded into three keys that would carry it three times.
      pathChips(t("Only these paths"), "/help", `${t("Blank means all of them.")} ${prefixRuleLine()}`, () => answers.includes, (v) => (answers.includes = v)),
      pathChips(t("Pages it must never touch"), "/drafts", `${t("Added to the built-in guard, never instead of it.")} ${prefixRuleLine()}`, () => answers.excludes, (v) => (answers.excludes = v)),
      pathChips(t("Do not touch"), "/cart", `${t("Anything that acts when it is opened.")} ${prefixRuleLine()}`, () => answers.doNotTouch, (v) => (answers.doNotTouch = v)),
    ];

    const auto = el("input", { type: "checkbox", checked: answers.crawlAuthed });
    const autoId = "mini-crawl-authed";
    auto.id = autoId;
    const autoRow = el("div", { className: "mini-field row" }, [
      auto,
      el("label", { htmlFor: autoId, textContent: t("Read signed-in pages") }),
    ]);
    nodes.push(
      autoRow,
      el("p", {
        className: "mini-note",
        textContent: t("Indexes a visitor's signed-in pages on that visitor's own device. It never leaves the device."),
      }),
    );

    const sessionBox = el("div", { className: "mini-wizard-group" });
    const kind = el("select");
    for (const [value, label] of [
      ["cookie", t("A cookie")],
      ["localStorage", "localStorage"],
      ["temporary", t("A temporary session")],
      ["none", t("I don't know")],
    ] as const) {
      kind.append(el("option", { value, textContent: label }));
    }
    kind.value = answers.sessionKind;
    const kindHelp = el("p", { className: "mini-note", textContent: sessionKindHelp(answers.sessionKind) });
    const names = el("input", { type: "text", placeholder: "session_id, auth.token" });
    names.value = (answers.sessionKind === "cookie" ? answers.cookies : answers.storageKeys).join(", ");
    const namesField = field(t("Names (never values)"), names);

    const syncKind = (): void => {
      answers.sessionKind = kind.value as SetupAnswers["sessionKind"];
      kindHelp.textContent = sessionKindHelp(answers.sessionKind);
      const wantsNames = answers.sessionKind === "cookie" || answers.sessionKind === "localStorage";
      namesField.hidden = !wantsNames;
    };
    kind.addEventListener("change", syncKind);
    names.addEventListener("input", () => {
      const parsed = names.value.split(/[\n,]/).map((s) => s.trim()).filter(Boolean);
      answers.cookies = answers.sessionKind === "cookie" ? parsed : [];
      answers.storageKeys = answers.sessionKind === "localStorage" ? parsed : [];
    });

    sessionBox.append(
      field(t("How is a visitor's session kept on this site?"), kind),
      kindHelp,
      namesField,
      pathChips(
        t("The paths that mean signed out"),
        "/logout",
        t("So a sign-out is caught even when the signal is invisible."),
        () => answers.logoutPaths,
        (v) => (answers.logoutPaths = v),
      ),
      el("p", {
        className: "mini-note",
        textContent: t("On one of those paths every signed-in page is deleted from that visitor's device, index and all."),
      }),
    );
    syncKind();
    sessionBox.hidden = !auto.checked;
    auto.addEventListener("change", () => {
      answers.crawlAuthed = auto.checked;
      sessionBox.hidden = !auto.checked;
    });
    nodes.push(sessionBox);
    return { nodes, focus: depth };
  }

  /**
   * Step 3: what it may do.
   *
   * Eight switches, each one a whole row with its own line under it, because a bare label beside a
   * checkbox is how an owner grants something they did not read. The two that start off look no
   * different from the four that start on — the state is the switch, not the wording.
   */
  function capabilitiesScreen(): { nodes: Node[]; focus?: HTMLElement } {
    const list = el("div", { className: "mini-caps" });
    let firstSwitch: HTMLButtonElement | null = null;

    for (const row of capabilityRows()) {
      const button = el("button", { className: "mini-cap", type: "button" }, [
        el("span", { className: "mini-cap-dot" }),
        el("span", {}, [el("b", { textContent: row.label }), el("p", { textContent: row.line })]),
      ]);
      button.setAttribute("role", "switch");
      const paintRow = (): void => {
        const on = answers.capabilities[row.key];
        button.setAttribute("aria-checked", on ? "true" : "false");
        // Present means on — the same shape as `.mini-crawl[data-done]`, and what mini-css styles.
        if (on) button.dataset.on = "1";
        else delete button.dataset.on;
      };
      button.addEventListener("click", () => {
        answers.capabilities = { ...answers.capabilities, [row.key]: !answers.capabilities[row.key] };
        dirty = true;
        paintRow();
        // Memory rides on documents; turning documents off takes it with it rather than leaving a
        // switch that says yes to something the document will not carry.
        if (row.key === "documents" && !answers.capabilities.documents && answers.capabilities.memory) {
          answers.capabilities = { ...answers.capabilities, memory: false };
        }
        for (const repaint of repaints) repaint();
        footError.textContent = validateStep("capabilities", answers) ?? "";
      });
      paintRow();
      repaints.push(paintRow);
      list.append(button);
      firstSwitch ??= button;
      if (row.key === "telemetry") list.append(...monitoringToolSwitches());
    }

    const nodes: Node[] = [
      list,
      el("p", {
        className: "mini-note",
        textContent: t(
          "It never clicks or submits anything on your site: it shows the visitor where a control is and they press it. It fills in a form only if you allow it, and never passwords or payment details.",
        ),
      }),
    ];
    return firstSwitch ? { nodes, focus: firstSwitch } : { nodes };
  }
  /** Re-painted together, so turning one switch off can take another with it. Cleared per paint. */
  let repaints: (() => void)[] = [];

  /**
   * THE SWITCH UNDER MONITORING (2026-09-28, `wizard-model.ts::monitoringToolRows`): the reassurance, which is
   * also the team's email. Disabled, with the reason said under it, while Monitoring is off, because it only
   * ever acts on what monitoring delivered. Its own value is kept while disabled, so turning Monitoring
   * back on brings back what the owner had chosen.
   */
  function monitoringToolSwitches(): Node[] {
    const nodes: Node[] = [];
    for (const row of monitoringToolRows()) {
      const button = el("button", { className: "mini-cap mini-cap-sub", type: "button" }, [
        el("span", { className: "mini-cap-dot" }),
        el("span", {}, [el("b", { textContent: row.label }), el("p", { textContent: row.line })]),
      ]);
      button.setAttribute("role", "switch");
      button.dataset.tool = row.key;
      const paint = (): void => {
        const on = answers.tools[row.key];
        button.disabled = !answers.capabilities.telemetry;
        button.setAttribute("aria-checked", on ? "true" : "false");
        if (on && !button.disabled) button.dataset.on = "1";
        else delete button.dataset.on;
      };
      button.addEventListener("click", () => {
        if (!answers.capabilities.telemetry) return;
        answers.tools = { ...answers.tools, [row.key]: !answers.tools[row.key] };
        dirty = true;
        paint();
      });
      paint();
      repaints.push(paint);
      nodes.push(button);
    }
    const why = el("p", { className: "mini-cap-why", textContent: monitoringOffReason() });
    const paintWhy = (): void => {
      why.hidden = answers.capabilities.telemetry;
    };
    paintWhy();
    repaints.push(paintWhy);
    nodes.push(why);
    return nodes;
  }

  /**
   * THE FACE IS A ROW YOU ARROW THROUGH, not three cards. Its order, its wrap and its five slots are
   * `src/avatars/looks.ts` and its pixels are `mini-css.ts`'s `LOOKS_CSS` — both shared with the app's
   * Settings → Looks, so the two screens are one design with two implementations rather than two
   * screens that look alike today.
   *
   * EVERY FACE IN THE ROW IS THE REAL THING, through the same `mountFace` the live widget uses: a
   * bloub here is the lazy module actually loading at the size it will actually be, and the launcher
   * preview below wears the same classes the live pill does. An owner finds out how it looks on this
   * screen rather than after they have pasted a tag.
   */
  function looksScreen(): { nodes: Node[]; focus?: HTMLElement } {
    /** The centre, its neighbours, and the hint beyond them — DESIGN.md's three sizes. */
    const BIG = 96;
    const NEAR = 56;
    const FAR = 34;

    // The embed's row is the only one with a "no face" entry: a website's furniture is the owner's
    // decision, while an agent with no face in the app's own sidebar is a row of text.
    const items = looksItems({ includeNone: true });
    let at = looksIndexOf(items, looksAvatar(answers));

    const track = el("div", { className: "mini-looks-track" });
    const prevBtn = el("button", { className: "mini-looks-arrow", type: "button", textContent: "‹" });
    const nextBtn = el("button", { className: "mini-looks-arrow", type: "button", textContent: "›" });
    prevBtn.setAttribute("aria-label", t("The face before"));
    nextBtn.setAttribute("aria-label", t("The face after"));
    const row = el("div", { className: "mini-looks-row" }, [prevBtn, track, nextBtn]);
    row.setAttribute("role", "group");
    row.setAttribute("aria-label", t("Its face"));
    const caption = el("p", { className: "mini-looks-name" });
    const looksBox = el("div", { className: "mini-looks" }, [row, caption]);

    // The launcher, as the visitor will see it.
    const pill = el("span", { className: "mini-launcher" }, []);
    const pillFaceHost = el("span", { className: "mini-face" });
    const pillLabel = el("span", {});
    pill.append(pillFaceHost, pillLabel);
    pill.setAttribute("aria-hidden", "true");
    const preview = el("div", { className: "mini-preview" }, [pill]);

    const swatches = el("div", { className: "mini-looks-swatches" });
    const colourBox = el("div", { className: "mini-field" }, [el("label", { textContent: t("Colour") }), swatches]);
    const pictureBox = el("div", { className: "mini-wizard-group" });
    /** The photo entry's own door, and the sentence about what a face without expressions can show. */
    const photoBox = el("div", { className: "mini-wizard-group" });
    const flatBox = el("div", { className: "mini-wizard-group" });

    /** Every live face on this screen, so a repaint takes the old ones down rather than leaking them. */
    const faces: FaceHandle[] = [];
    let currentButton: HTMLButtonElement | null = null;

    /** The picture the owner reduced, if there is one. The one entry the levers cannot describe. */
    const customFace = (): AvatarChoice | null =>
      answers.avatar.kind === "pixel" && answers.avatar.face === "custom" ? answers.avatar : null;

    /** …and the photograph, for the same reason: bytes are not a lever. */
    const photoFace = (): AvatarChoice | null => (answers.avatar.kind === "image" ? answers.avatar : null);

    const paintRow = (): void => {
      for (const f of faces) f.stop();
      faces.length = 0;
      track.replaceChildren();
      const view = looksCarousel(items, at);
      const slots: [LooksItem | null, "far" | "near" | "current", number, number][] = [
        [view.beforePrev, "far", FAR, view.prevIndex - 1],
        [view.prev, "near", NEAR, view.prevIndex],
        [view.current, "current", BIG, view.index],
        [view.next, "near", NEAR, view.nextIndex],
        [view.afterNext, "far", FAR, view.nextIndex + 1],
      ];
      for (const [item, pos, size, index] of slots) {
        if (!item) continue;
        const host = el("span", { className: "mini-looks-face" });
        host.style.width = `${size}px`;
        host.style.height = `${size}px`;
        const button = el("button", { className: "mini-looks-item", type: "button" }, [host]);
        button.dataset.pos = pos;
        button.setAttribute("aria-label", item.label);
        if (pos === "current") {
          button.setAttribute("aria-current", "true");
          currentButton = button;
        }
        button.addEventListener("click", () => {
          at = index;
          pick();
        });
        track.append(button);
        const choice = looksChoiceFor(item, answers.looksColor, customFace(), photoFace());
        // The three entries that cannot draw themselves yet: a glyph, in the same markup the app
        // draws (`avatars/looks.ts`). `animate: false` on the rest — sixteen tiles each holding a
        // frame timer is sixteen timers for a screen about choosing a shape.
        if (!choice) host.innerHTML = looksGlyph(item.kind === "image" ? "photo" : "picture", size);
        else if (choice.kind === "none") host.innerHTML = looksGlyph("none", size);
        else {
          faces.push(
            mountFace(host, choice, { size, paper: "var(--mini-panel)", productHost: opts.productHost, animate: false }),
          );
        }
      }
      caption.replaceChildren(
        el("span", { textContent: view.current?.label ?? "" }),
        el("span", {
          className: "mini-looks-of",
          textContent: t("{n} of {total}", { n: view.index + 1, total: view.count }),
        }),
      );
    };

    /** The one word on the pill. Its own function because a keystroke must not rebuild six faces. */
    const paintPillLabel = (): void => {
      pillLabel.textContent = answers.launcherLabel.trim() || answers.introName.trim() || MINI_NAME;
    };

    const paint = (): void => {
      paintRow();
      const face = mountFace(pillFaceHost, looksAvatar(answers), {
        size: 22,
        paper: "var(--mini-void)",
        productHost: opts.productHost,
      });
      faces.push(face);
      paintPillLabel();
      colourBox.hidden = answers.looks !== "bloub";
      pictureBox.hidden = answers.looks !== "picture";
      photoBox.hidden = answers.looks !== "image";
      // The honest sentence, on the two families that have no expressions.
      flatBox.hidden = answers.looks !== "image" && answers.looks !== "icon";
      for (const s of swatchButtons) s.dataset.on = s.dataset.value === answers.looksColor ? "1" : "0";
      customSwatch.style.background = customHex();
      customInput.value = customHex();
      hexLabel.textContent = swatchHex();
      customSwatch.dataset.on = swatchButtons.some((s) => s.dataset.value === answers.looksColor) ? "0" : "1";
    };

    /** The entry the row is on becomes the answers. Nothing else on the screen is touched. */
    const pick = (): void => {
      const item = looksCarousel(items, at).current;
      if (!item) return;
      answers.looks = item.kind;
      if (item.kind === "pixel" && item.face) answers.looksFace = item.face;
      if (item.kind === "bloub" && item.shape) answers.looksShape = item.shape;
      dirty = true;
      paint();
    };

    const step = (to: number): void => {
      at = looksCarousel(items, to).index;
      pick();
    };
    prevBtn.addEventListener("click", () => step(looksCarousel(items, at).prevIndex));
    nextBtn.addEventListener("click", () => step(looksCarousel(items, at).nextIndex));
    row.addEventListener("keydown", (event) => {
      const e = event as KeyboardEvent;
      if (e.key !== "ArrowLeft" && e.key !== "ArrowRight") return;
      e.preventDefault();
      const view = looksCarousel(items, at);
      step(e.key === "ArrowLeft" ? view.prevIndex : view.nextIndex);
    });
    // A swipe is the same two answers as the arrows. Horizontal only, and 32 px before it counts.
    let from: number | null = null;
    track.addEventListener("touchstart", (event) => (from = (event as TouchEvent).touches[0]?.clientX ?? null), { passive: true });
    track.addEventListener("touchend", (event) => {
      const to = (event as TouchEvent).changedTouches[0]?.clientX;
      const start = from;
      from = null;
      if (start === null || to === undefined || Math.abs(to - start) < 32) return;
      const view = looksCarousel(items, at);
      step(to < start ? view.nextIndex : view.prevIndex);
    });

    // ── the colour, for a bloub ───────────────────────────────────────────────────────────────
    const swatchButtons: HTMLButtonElement[] = [];
    for (const c of looksColors()) {
      const button = el("button", { className: "mini-looks-swatch", type: "button" });
      button.dataset.value = c.id;
      button.style.background = c.hex;
      button.title = c.name;
      button.setAttribute("aria-label", c.name);
      button.addEventListener("click", () => {
        answers.looksColor = c.id;
        dirty = true;
        paint();
      });
      swatchButtons.push(button);
      swatches.append(button);
    }
    /** The hex the browser's own picker shows, and what the custom swatch is painted in. */
    const customHex = (): string => (isHexColor(answers.looksColor) ? answers.looksColor.slice(0, 7) : "#4ade9b");
    const swatchHex = (): string =>
      isHexColor(answers.looksColor)
        ? answers.looksColor
        : (looksColors().find((c) => c.id === answers.looksColor)?.hex ?? answers.looksColor);
    const customInput = el("input", { type: "color" });
    customInput.setAttribute("aria-label", t("A colour of your own"));
    const customSwatch = el("label", { className: "mini-looks-swatch mini-looks-pick", title: t("A colour of your own") }, [customInput]);
    customInput.addEventListener("input", () => {
      answers.looksColor = customInput.value;
      dirty = true;
      paint();
    });
    const hexLabel = el("span", { className: "mini-looks-hex" });
    swatches.append(customSwatch, hexLabel);

    // ── the picture, for the picture entry ────────────────────────────────────────────────────
    const file = el("input", { type: "file", accept: "image/*" });
    file.setAttribute("aria-label", t("Choose a picture"));
    const invert = el("input", { type: "checkbox" });
    const invertId = "mini-looks-invert";
    invert.id = invertId;
    const pictureNote = el("p", { className: "mini-note", textContent: t("Drop an image here, or choose one.") });
    const readPicture = (chosen: File): void => {
      void decodePicture(chosen)
        .then(({ image }) => {
          const made = customFaceFromCells(imageToCells(image, 8, { invert: invert.checked }));
          if (!made) throw new Error(t("that picture reduced to nothing a face can hold"));
          answers.avatar = made;
          dirty = true;
          paint();
        })
        .catch((err: unknown) => {
          pictureNote.textContent = t("Could not read that picture — {reason}", {
            reason: err instanceof Error ? err.message : t("unknown"),
          });
        });
    };
    file.addEventListener("change", () => {
      const chosen = file.files?.[0];
      if (chosen) readPicture(chosen);
    });
    pictureBox.append(
      el("div", { className: "mini-field row" }, [invert, el("label", { htmlFor: invertId, textContent: t("invert") })]),
      file,
      pictureNote,
      el("p", {
        className: "mini-note",
        textContent: t("Any image, box-averaged down to eight squares and lit where it is brighter than the picture's own threshold. It is stored as the picture's cells, not as the picture."),
      }),
    );

    // ── the photograph, for the image entry ───────────────────────────────────────────────────
    /**
     * A PICTURE KEPT AS A PICTURE, unlike the entry above it — and therefore the one control on this
     * screen that writes BYTES into `site.json`.
     *
     * `squarePictureDataUrl` downsizes to 128 × 128 and re-encodes before anything is stored, which
     * is what keeps a settings file a settings file; a photograph that still will not fit under the
     * cap after that is refused with the sentence the reducer's own words produce, never trimmed.
     */
    const photoFile = el("input", { type: "file", accept: "image/png,image/jpeg,image/webp" });
    photoFile.setAttribute("aria-label", t("Choose a picture"));
    const photoNote = el("p", { className: "mini-note", textContent: t("A square picture reads best. It is stored in the settings, so it is shrunk to 128 pixels first.") });
    photoFile.addEventListener("change", () => {
      const chosen = photoFile.files?.[0];
      if (!chosen) return;
      void squarePictureDataUrl(chosen)
        .then((dataUrl) => {
          const problem = imageDataUrlProblem(dataUrl);
          if (problem) throw new Error(imageProblemLine(problem));
          answers.avatar = { kind: "image", dataUrl };
          dirty = true;
          paint();
        })
        .catch((err: unknown) => {
          photoNote.textContent = t("Could not read that picture — {reason}", {
            reason: err instanceof Error ? err.message : t("unknown"),
          });
        });
    });
    photoBox.append(photoFile, photoNote);
    flatBox.append(
      el("p", {
        className: "mini-note",
        textContent: t("This face has no expressions; it shows a dot when the agent is busy or needs you."),
      }),
    );

    // ── the name, the label, the language ─────────────────────────────────────────────────────
    const name = el("input", { type: "text", maxLength: 64, placeholder: t("The Acme guide"), value: answers.introName });
    name.addEventListener("input", () => {
      answers.introName = name.value;
      paintPillLabel();
    });

    const label = el("input", { type: "text", maxLength: 32, placeholder: MINI_NAME, value: answers.launcherLabel });
    label.addEventListener("input", () => {
      answers.launcherLabel = label.value;
      paintPillLabel();
    });

    // Answered "Automatic" by default, which reads the page's own `<html lang>` before it reads the
    // visitor's browser (src/i18n/i18n.ts).
    const language = el("select");
    language.append(el("option", { value: "auto", textContent: t("Automatic (the page and the visitor's browser)") }));
    for (const lang of PICKABLE_LANGUAGES) language.append(el("option", { value: lang.code, textContent: lang.native }));
    language.value = answers.language;
    language.addEventListener("change", () => (answers.language = language.value));

    paint();
    return {
      nodes: [
        looksBox,
        colourBox,
        pictureBox,
        photoBox,
        flatBox,
        ...whereBlock(),
        field(t("Name"), name, t("Blank is fine — it is called 00 Mini then.")),
        field(t("The word on the launcher"), label, t("Blank uses the name above.")),
        field(t("Language"), language, t("The panel's own words. The strings are fetched when they are needed, never carried by the snippet.")),
        preview,
        ...brainBlock(),
      ],
      focus: currentButton ?? name,
    };
  }

  /**
   * WHERE IT SITS — the second half of the Looks screen, under the colour row.
   *
   * *"can we choose a side for the 00 mini house? bottom left, right, bottom center; only avatar/icon,
   * only text, size of it; any other proposals?"* — and the answer to the last four words is here too:
   * a theme, an accent, the corners, a full-height panel, the pages it stays off, a word before they
   * ask, and a dot when the owner has replied.
   *
   * THE LITTLE PAGE AT THE TOP IS THE POINT OF THE SCREEN, the same way the preview line is the point
   * of the rules screen. Six segments and two number fields do not read as a corner; a grey rectangle
   * with the block in it does, and it moves while the owner presses things. It is a MINIATURE and says
   * so (`mockSpot`): every other control here goes through `miniChrome`, which is the mapping the real
   * widget uses.
   *
   * NONE OF THIS IS ON THE APP'S OWN WIDGET. `MiniWidget.vue` writes no `data-*` attributes and reads
   * the base of the stylesheet, which is these settings at their defaults — so the landing page's
   * widget is untouched by every choice made here.
   */
  function whereBlock(): Node[] {
    const look = answers.look;

    // The mock page: a header bar, two lines of text, and the launcher where it would be.
    const spot = el("i", { className: "mini-mock-it" });
    const mock = el("div", { className: "mini-mock" }, [
      el("i", { className: "mini-mock-head" }),
      el("i", { className: "mini-mock-line" }),
      el("i", { className: "mini-mock-line two" }),
      spot,
    ]);
    mock.setAttribute("aria-hidden", "true");

    /** Every segment repaints together: one press changes the page above and the row it was in. */
    const repaint: (() => void)[] = [
      () => {
        spot.style.cssText = "";
        Object.assign(spot.style, mockSpot(look));
      },
    ];

    /**
     * A SEGMENTED ROW. Buttons and not a `<select>`, because these are four or five short words each
     * and a person choosing a corner is comparing them rather than looking one up — the same argument
     * the capability rows and the Looks carousel already make on this screen.
     */
    function segment<T extends string>(label: string, rows: SegmentRow<T>[], get: () => T, set: (value: T) => void, help?: string): HTMLElement {
      const box = el("div", { className: "mini-seg" });
      const buttons: HTMLButtonElement[] = [];
      for (const row of rows) {
        const button = el("button", { className: "mini-seg-item", type: "button" });
        if (row.glyph) button.innerHTML = row.glyph;
        button.append(el("span", { textContent: row.label }));
        button.title = row.label;
        button.dataset.value = row.id;
        button.addEventListener("click", () => {
          set(row.id);
          dirty = true;
          for (const fn of repaint) fn();
        });
        buttons.push(button);
        box.append(button);
      }
      repaint.push(() => {
        for (const button of buttons) button.dataset.on = button.dataset.value === get() ? "1" : "0";
      });
      box.setAttribute("role", "group");
      box.setAttribute("aria-label", label);
      const nodes: Node[] = [el("label", { textContent: label }), box];
      if (help) nodes.push(el("p", { className: "mini-note", textContent: help }));
      return el("div", { className: "mini-field" }, nodes);
    }

    /** One of the two offsets. `number`, clamped by the same two ends the validator clamps to. */
    const offsetField = (axis: "x" | "y", label: string): HTMLElement => {
      const input = el("input", { type: "number", min: "0", max: String(LIMITS.offsetPx), value: String(look.offset[axis]) });
      input.addEventListener("input", () => {
        look.offset[axis] = Math.max(0, Math.min(LIMITS.offsetPx, Math.trunc(Number(input.value)) || 0));
        dirty = true;
        for (const fn of repaint) fn();
      });
      return el("div", { className: "mini-num" }, [el("label", { textContent: label }), input]);
    };

    /**
     * THE ACCENT, as the Looks row's own swatches — the same class, the same custom picker, the same
     * ring. The FIRST swatch is "the one it comes with", and it is the only way back to the token:
     * the mint is two hexes (light and dark) and a hex in the document could only ever be one of them.
     */
    const accentBox = el("div", { className: "mini-looks-swatches" });
    const accentButtons: HTMLButtonElement[] = [];
    const ACCENTS = ["", "#16a37a", "#3b93f0", "#8b5cf6", "#f0555f", "#f0b429", "#111113"];
    for (const hex of ACCENTS) {
      const button = el("button", { className: "mini-looks-swatch", type: "button" });
      button.dataset.value = hex;
      button.style.background = hex || "var(--mini-accent)";
      button.title = hex || t("The one it comes with");
      button.setAttribute("aria-label", button.title);
      button.addEventListener("click", () => {
        if (hex) look.accent = hex;
        else delete look.accent;
        dirty = true;
        for (const fn of repaint) fn();
      });
      accentButtons.push(button);
      accentBox.append(button);
    }
    const accentInput = el("input", { type: "color" });
    accentInput.setAttribute("aria-label", t("A colour of your own"));
    accentInput.addEventListener("input", () => {
      look.accent = accentInput.value;
      dirty = true;
      for (const fn of repaint) fn();
    });
    accentBox.append(el("label", { className: "mini-looks-swatch mini-looks-pick", title: t("A colour of your own") }, [accentInput]));
    repaint.push(() => {
      accentInput.value = look.accent ?? "#16a37a";
      for (const button of accentButtons) button.dataset.on = (button.dataset.value || "") === (look.accent ?? "") ? "1" : "0";
    });

    /**
     * THE NUDGE, as three controls and no fourth for "on". The TEXT is the switch: a bubble with
     * nothing to say is not a bubble, which is what `normaliseAppearance` decides on the way out, so a
     * blank box here and no `nudge` in the document are the same answer said once.
     */
    const nudge = (): MiniNudge => (look.nudge ??= { text: "", afterMs: DEFAULT_NUDGE_MS, once: "session" });
    const nudgeText = el("input", {
      type: "text",
      maxLength: LIMITS.nudgeChars,
      placeholder: t("Can I help you find something?"),
      value: look.nudge?.text ?? "",
    });
    nudgeText.addEventListener("input", () => {
      nudge().text = nudgeText.value;
      dirty = true;
    });
    const nudgeAfter = el("input", {
      type: "number",
      min: "0",
      max: String(LIMITS.nudgeAfterMs / 1000),
      value: String(Math.round((look.nudge?.afterMs ?? DEFAULT_NUDGE_MS) / 1000)),
    });
    nudgeAfter.addEventListener("input", () => {
      const seconds = Math.max(0, Math.min(LIMITS.nudgeAfterMs / 1000, Math.trunc(Number(nudgeAfter.value)) || 0));
      nudge().afterMs = seconds * 1000;
      dirty = true;
    });
    const nudgeOnce = segment(
      t("How often"),
      [
        { id: "session" as const, label: t("Once a visit") },
        { id: "always" as const, label: t("Every page") },
      ],
      () => look.nudge?.once ?? "session",
      (value) => {
        nudge().once = value;
      },
    );

    const dot = el("input", { type: "checkbox", checked: look.replyDot });
    const dotId = "mini-where-dot";
    dot.id = dotId;
    dot.addEventListener("change", () => {
      look.replyDot = dot.checked;
      dirty = true;
    });

    /**
     * THE NODES FIRST, THE PAINT AFTER — and in that order, or the segments never show which one is
     * on. Every `segment(…)` REGISTERS its own repaint as it is built, so a paint that ran before the
     * list below was constructed painted the mock page and nothing else (found in the live pass).
     */
    const nodes: Node[] = [
      el("div", { className: "mini-where" }, [
        el("label", { textContent: t("Where it sits") }),
        mock,
        el("p", { className: "mini-note", textContent: t("The corner it sits in, how big it is, and what it is made of. The page above is live.") }),
      ]),
      segment(t("Position"), positionRows(), () => look.position, (value) => (look.position = value)),
      el("div", { className: "mini-field" }, [
        el("label", { textContent: t("Distance from the corner") }),
        el("div", { className: "mini-nums" }, [offsetField("x", t("Across")), offsetField("y", t("Down"))]),
        el("p", { className: "mini-note", textContent: t("Pixels. A centred or an edge position ignores the one it has no use for.") }),
      ]),
      segment(
        t("The launcher"),
        launcherRows(),
        () => look.launcher,
        (value) => (look.launcher = value),
        t("With no face, the round button shows the word instead."),
      ),
      segment(t("Size"), sizeRows(), () => look.size, (value) => (look.size = value)),
      segment(t("The panel"), panelRows(), () => look.panel, (value) => (look.panel = value)),
      segment(t("Corners"), radiusRows(), () => look.radius, (value) => (look.radius = value)),
      segment(t("Theme"), themeRows(), () => look.theme, (value) => (look.theme = value)),
      el("div", { className: "mini-field" }, [
        el("label", { textContent: t("Accent") }),
        accentBox,
        el("p", { className: "mini-note", textContent: t("The status dot, the links and the bar. Never the send button, which stays ink on white.") }),
      ]),
      pathChips(
        t("Hide it on these pages"),
        "/checkout*",
        t("One path at a time. The agent still reads the page and still remembers the visit; only the button goes."),
        () => look.hideOn,
        (next) => (look.hideOn = next.slice(0, LIMITS.hideOn)),
      ),
      field(
        t("A word before they ask"),
        nudgeText,
        t("A small bubble beside the launcher while the panel is shut. Leave it blank for none."),
      ),
      field(t("Seconds before it appears"), nudgeAfter),
      nudgeOnce,
      el("div", { className: "mini-field row" }, [
        dot,
        el("label", { htmlFor: dotId, textContent: t("A dot on the launcher when the owner has replied") }),
      ]),
    ];
    for (const fn of repaint) fn();
    return nodes;
  }

  /**
   * Screen 5: SAY SOMETHING WHEN… — a small list editor, one rule a row.
   *
   * WHY A ROW AND NOT A SCREEN PER RULE. A rule is four short answers (where, when, what to say, how
   * often) and an owner writing three of them is comparing them: two rows that both fire on `/pricing`
   * is a thing you see at a glance and would never notice one wizard screen at a time.
   *
   * THE PREVIEW LINE UNDER EACH ROW IS THE POINT OF THE SCREEN. Four controls do not read as a
   * sentence, and the sentence is what the owner is actually writing — *"On /pricing, after 30 s: open
   * the panel, say 'Questions about a plan? Ask me.'"*. It is `wizard-model.ts`'s `triggerLine`, it is
   * keyed whole (eight sentences, not one built of fragments), and it repaints on every keystroke.
   *
   * A rule is given its id when it is ADDED and never again: the id is what `once` remembers a firing
   * by, and an id that moved when a row was reordered would re-fire every rule under it.
   */
  function triggersScreen(): { nodes: Node[]; focus?: HTMLElement } {
    const list = el("div", { className: "mini-rules" });
    const add = el("button", { className: "mini-copy", type: "button", textContent: t("Add a rule") });
    let firstField: HTMLElement | null = null;

    const paintAll = (): void => {
      list.replaceChildren();
      firstField = null;
      for (const [index, rule] of answers.triggers.entries()) list.append(ruleRow(rule, index));
      footError.textContent = validateStep("triggers", answers) ?? "";
      add.disabled = answers.triggers.length >= MAX_TRIGGERS;
    };

    const touched = (): void => {
      dirty = true;
      footError.textContent = validateStep("triggers", answers) ?? "";
    };

    function ruleRow(rule: Trigger, index: number): HTMLElement {
      const preview = el("p", { className: "mini-note mini-rule-preview" });
      const repaint = (): void => {
        preview.textContent = triggerLine(rule);
      };

      const path = el("input", { type: "text", placeholder: t("any page"), value: rule.when.path ?? "" });
      path.addEventListener("input", () => {
        const value = path.value.trim();
        if (value) rule.when.path = value.startsWith("/") ? value : `/${value}`;
        else delete rule.when.path;
        repaint();
        touched();
      });

      const condition = el("select");
      condition.append(el("option", { value: "", textContent: t("as soon as they arrive") }));
      for (const row of triggerConditions()) condition.append(el("option", { value: row.id, textContent: row.label }));
      condition.value = conditionOf(rule.when) ?? "";

      const value = el("input", { type: "text" });
      // The label is rewritten by `syncCondition` for whichever condition is chosen and the field is
      // hidden for the four that take no value, so this word is never actually on screen — it is here
      // because a key no reader can see is a key no translator is given (`test/i18n-files.test.ts`).
      const valueField = field(t("Value"), value);
      /**
       * ONE CONDITION AT A TIME ON THIS SCREEN, so changing the select CLEARS the others. The document
       * would happily keep two (`TriggerWhen` ANDs everything it is given, and a hand-written file may),
       * but a form that silently left the old one on would produce a rule that fires on neither of the
       * two things the owner believes they asked for.
       */
      const syncCondition = (): void => {
        const id = condition.value as TriggerConditionId | "";
        for (const key of ["afterMs", "scrollDepth", "clickSel", "error", "exitIntent", "returning", "noChat"] as const) {
          delete rule.when[key];
        }
        const row = triggerConditions().find((r) => r.id === id);
        valueField.hidden = !row?.value;
        if (row?.value === "seconds") {
          value.type = "number";
          value.min = "1";
          value.placeholder = "30";
          valueField.querySelector("label")!.textContent = t("Seconds");
        } else if (row?.value === "depth") {
          value.type = "number";
          value.min = "25";
          value.max = "100";
          value.step = "25";
          value.placeholder = "50";
          valueField.querySelector("label")!.textContent = t("Per cent down the page (25, 50, 75 or 100)");
        } else if (row?.value === "selector") {
          value.type = "text";
          value.placeholder = "#buy-now";
          valueField.querySelector("label")!.textContent = t("What they clicked (a CSS selector)");
        }
        if (id === "error") rule.when.error = true;
        if (id === "exitIntent") rule.when.exitIntent = true;
        if (id === "returning") rule.when.returning = true;
        if (id === "noChat") rule.when.noChat = true;
        readValue();
      };
      const readValue = (): void => {
        const id = condition.value as TriggerConditionId | "";
        const n = Number(value.value);
        if (id === "afterMs" && Number.isFinite(n) && n > 0) rule.when.afterMs = Math.trunc(n * 1000);
        if (id === "scrollDepth") {
          const depth = [25, 50, 75, 100].includes(n) ? (n as 25 | 50 | 75 | 100) : undefined;
          if (depth) rule.when.scrollDepth = depth;
          else delete rule.when.scrollDepth;
        }
        if (id === "clickSel") {
          const sel = value.value.trim();
          if (sel) rule.when.clickSel = sel;
          else delete rule.when.clickSel;
        }
        repaint();
        touched();
      };
      // The value the rule already carries, back into the box — the gear opens on the settings in
      // force, and a rule whose "30" was blank would be a rule the Done button quietly widened.
      const existing = conditionOf(rule.when);
      condition.value = existing ?? "";
      if (existing === "afterMs") value.value = String(Math.round((rule.when.afterMs ?? 0) / 1000));
      if (existing === "scrollDepth") value.value = String(rule.when.scrollDepth ?? "");
      if (existing === "clickSel") value.value = rule.when.clickSel ?? "";
      condition.addEventListener("change", syncCondition);
      value.addEventListener("input", readValue);

      const say = el("input", {
        type: "text",
        maxLength: SAY_MAX,
        placeholder: t("Questions about a plan? Ask me."),
        value: rule.then.say ?? "",
      });
      say.addEventListener("input", () => {
        const words = say.value.trim();
        if (words) {
          rule.then.say = words;
          // A line to say is a line to be READ, so the panel opens with it. Written here rather than in
          // the evaluator because it is a default the owner can then turn off, not a rule.
          rule.then.open = true;
        } else delete rule.then.say;
        repaint();
        touched();
      });

      /**
       * THE FACE THE RULE ASKS FOR (2026-09-12) — eight of the thirty, and "nothing" first.
       *
       * `triggerMoods()` argues why eight rather than thirty. "Nothing" is the first option and the
       * default, because the rules that existed before this select did not ask for a face and opening
       * the gear on one must not quietly give it one.
       */
      const mood = el("select");
      mood.append(el("option", { value: "", textContent: t("keep its usual face") }));
      for (const row of triggerMoods()) mood.append(el("option", { value: row.id, textContent: row.label }));
      mood.value = moodOf(rule.then) ?? "";
      mood.addEventListener("change", () => {
        const row = triggerMoods().find((r) => r.id === mood.value);
        if (!row) delete rule.then.mood;
        else {
          rule.then.mood = {
            ...(row.expression ? { expression: row.expression } : {}),
            ...(row.motion ? { motion: row.motion } : {}),
          };
        }
        repaint();
        touched();
      });

      const once = el("select");
      for (const [id, label] of [
        ["session", t("Once per visit")],
        ["page", t("Once per page")],
        ["", t("Every time it is true")],
      ] as const) {
        once.append(el("option", { value: id, textContent: label }));
      }
      once.value = rule.once ?? "";
      once.addEventListener("change", () => {
        if (once.value === "session" || once.value === "page") rule.once = once.value;
        else delete rule.once;
        touched();
      });

      const remove = el("button", { className: "mini-rule-x", type: "button", textContent: "×" });
      remove.setAttribute("aria-label", t("Remove this rule"));
      remove.addEventListener("click", () => {
        answers.triggers.splice(index, 1);
        dirty = true;
        paintAll();
      });

      const head = el("div", { className: "mini-rule-head" }, [
        el("b", { textContent: t("Rule {n}", { n: index + 1 }) }),
        remove,
      ]);
      const box = el("div", { className: "mini-rule" }, [
        head,
        field(t("On which pages"), path, t("A path, or one ending in * for everything under it. Blank means every page.")),
        field(t("When"), condition),
        valueField,
        field(t("Say"), say, t("Your own words, in the agent's voice. No model is called and nothing is invented.")),
        field(t("And look"), mood, t("The face reacts for a moment. On a closed panel it is the launcher that reacts.")),
        field(t("How often"), once),
        preview,
      ]);
      syncCondition();
      repaint();
      firstField ??= path;
      return box;
    }

    add.addEventListener("click", () => {
      if (answers.triggers.length >= MAX_TRIGGERS) return;
      // The id is minted from the clock, once, and never touched again: `once` remembers a firing BY it,
      // and an index would move the moment a row above was removed.
      answers.triggers.push({ id: `r${Date.now().toString(36)}`, when: {}, then: { open: true }, once: "session" });
      dirty = true;
      paintAll();
      list.querySelector("input")?.focus();
    });

    paintAll();
    return {
      nodes: [
        list,
        add,
        el("p", {
          className: "mini-note",
          textContent: t(
            "At most one of these speaks up every 30 seconds, whatever the rules say. A visitor who is reading is not a visitor to interrupt twice.",
          ),
        }),
      ],
      ...(firstField ? { focus: firstField } : {}),
    };
  }

  function knowledgeScreen(): { nodes: Node[]; focus?: HTMLElement } {
    const persona = el("input", { type: "text", placeholder: PERSONA_SUGGESTION, value: answers.personaPath });
    persona.addEventListener("input", () => (answers.personaPath = persona.value.trim()));
    const suggest = el("button", { className: "mini-copy", type: "button", textContent: t("Use {path}", { path: PERSONA_SUGGESTION }) });
    suggest.addEventListener("click", () => {
      persona.value = PERSONA_SUGGESTION;
      answers.personaPath = PERSONA_SUGGESTION;
      dirty = true;
    });
    return {
      nodes: [
        field(
          t("The persona line"),
          persona,
          t("One file of your own words — who this agent is, and how it should answer. Same origin, text."),
        ),
        suggest,
        pathChips(
          t("Knowledge files on this site"),
          "/faq.md",
          t("Same origin, 256 KB in total, text only."),
          () => answers.knowledge,
          (v) => (answers.knowledge = v),
        ),
      ],
      focus: persona,
    };
  }

  /**
   * Nothing inside it changed: the local-AI card still names the model and its licence BEFORE any
   * download, the router road is still offered only where this build can reach a registry,
   * "Later" is still a real answer, and registration is still never required. The register
   * card is still built once, so what the registry told it survives a step change.
   */
  function brainBlock(): Node[] {
    const cards = el("div", { className: "mini-cards" });
    const made: HTMLButtonElement[] = [];

    const pick = (value: WizardAnswers["brain"]): void => {
      answers.brain = value;
      dirty = true;
      for (const b of made) b.dataset.picked = b.dataset.value === value ? "1" : "0";
      registerBox.hidden = value !== "router";
    };

    const add = (value: WizardAnswers["brain"], title: string, lines: (string | Node)[]): HTMLButtonElement => {
      const button = el("button", { className: "mini-card", type: "button" }, [el("b", { textContent: title })]);
      button.dataset.value = value;
      for (const l of lines) button.append(typeof l === "string" ? el("p", { textContent: l }) : l);
      button.addEventListener("click", () => pick(value));
      cards.append(button);
      made.push(button);
      return button;
    };

    const local = opts.localAi;
    const licence = el("p", { className: "mini-licence" });
    if (local) {
      licence.append(
        el("span", { textContent: `${local.model.name} · ` }),
        el("a", { href: local.model.licenseUrl, target: "_blank", rel: "noopener", textContent: local.model.licenseName }),
      );
      if (local.model.useRestrictionsUrl) {
        licence.append(
          el("span", { textContent: " · " }),
          el("a", { href: local.model.useRestrictionsUrl, target: "_blank", rel: "noopener", textContent: t("use restrictions") }),
        );
      }
    }
    add("local", t("On the visitor's device"), [
      local
        ? t("A small model, {mb} MB, downloaded only when that visitor asks for it. No account, and nothing leaves their device.", { mb: local.sizeMb })
        : t("A small model, downloaded only when that visitor asks for it. No account, and nothing leaves their device."),
      ...(local ? [licence] : []),
      ...(local?.note ? [el("p", { className: "mini-licence", textContent: local.note })] : []),
      ...(local?.footprint ? [el("p", { className: "mini-licence", textContent: local.footprint })] : []),
    ]);

    if (opts.admin) {
      add("router", t("Extra power through the 00 router"), [
        t("Register this site as an app and a bigger brain answers instead. Optional; needs an account at that moment."),
      ]);
    }
    add("later", t("Later"), [t("Nothing now. The site search answers on its own, and the gear reopens this.")]);

    const registerBox = registerCard();
    registerBox.hidden = answers.brain !== "router";

    const nodes: Node[] = [
      // A bare <label> is what `.mini-wizard label` styles: the heading of a block, in the same
      // weight as every other question on the screen.
      el("label", { textContent: t("Which brain answers") }),
      cards,
      el("p", {
        className: "mini-note",
        textContent: t(
          "Registration is never required. A site set up on the first card is finished: it searches its own pages with no brain at all, and talks them through with the one on the visitor's device.",
        ),
      }),
    ];
    if (opts.admin) nodes.push(registerBox);
    for (const b of made) b.dataset.picked = b.dataset.value === answers.brain ? "1" : "0";
    return nodes;
  }

  function reviewScreen(): { nodes: Node[]; focus?: HTMLElement } {
    const out = carrierOutputs(answers, opts.ref, opts.productHost);
    // NOTHING IS APPLIED HERE. Reading your answers back is not the same as agreeing to them, and
    // the panel behind the dim is still wearing the settings that are live. `finish()` is the door.

    const summary = el("div", { className: "mini-summary" });
    for (const row of summarise(answers, opts.ref)) {
      const jump = el("button", { className: "mini-jump", type: "button", textContent: t("Change") });
      jump.addEventListener("click", () => go(wizardSteps().findIndex((s) => s.id === row.step)));
      summary.append(el("div", {}, [el("b", { textContent: row.label }), el("span", { textContent: row.value }), jump]));
    }

    const nodes: Node[] = [summary];
    for (const note of opts.notes ?? []) nodes.push(el("p", { className: "mini-note", textContent: note }));

    // ── carrier (a): the file on the site ────────────────────────────────────────────────────
    const fileOut = el("pre", { className: "mini-pre", textContent: out.fileText });
    const copyFile = el("button", { className: "mini-copy", type: "button", textContent: t("Copy") });
    copyFile.addEventListener("click", () => copy(out.fileText, copyFile));
    const download = el("button", { className: "mini-copy", type: "button", textContent: t("Download {file}", { file: SITE_FILE_NAME }) });
    download.addEventListener("click", () => save(out.fileText, SITE_FILE_NAME, card));
    const checkBtn = el("button", { className: "mini-copy", type: "button", textContent: t("Check the file is live") });
    const checkOut = el("p", { className: "mini-note" });
    checkBtn.addEventListener("click", () => {
      checkOut.textContent = t("Checking…");
      void checkSiteFile(opts.origin, opts.ref, opts.fetchImpl).then((r) => (checkOut.textContent = r.message));
    });
    const fileCard = el("div", { className: "mini-card" }, [
      el("b", { textContent: t("A file on your site") }),
      el("p", { textContent: t("Save it at {path}. The snippet then never changes again — settings are edited in the file.", { path: WELL_KNOWN_PATH }) }),
      fileOut,
      el("div", { className: "mini-card-foot" }, [copyFile, download, checkBtn]),
      checkOut,
      el("p", { className: "mini-note", textContent: t("The tag for your pages:") }),
      el("pre", { className: "mini-pre", textContent: out.bareSnippet }),
    ]);

    // ── carrier (b): the tag itself ──────────────────────────────────────────────────────────
    const snippetOut = el("pre", { className: "mini-pre", textContent: out.snippet });
    const copySnippet = el("button", { className: "mini-copy", type: "button", textContent: t("Copy") });
    copySnippet.addEventListener("click", () => copy(out.snippet, copySnippet));
    const tagCard = el("div", { className: "mini-card" }, [
      el("b", { textContent: t("In the script tag") }),
      el("p", { textContent: t("For a host where you can paste a script but cannot add a file. Changing a setting means pasting again.") }),
      snippetOut,
      el("div", { className: "mini-card-foot" }, [copySnippet]),
    ]);

    nodes.push(
      el("p", { className: "mini-note", textContent: t("Two ways to carry these settings. Either one works — with both, the file wins.") }),
      el("div", { className: "mini-cards" }, [fileCard, tagCard]),
    );
    return { nodes, focus: copyFile };
  }

  // ── the register card, built once so its state survives a step change ─────────
  let registerNode: HTMLElement | null = null;
  function registerCard(): HTMLElement {
    if (registerNode) return registerNode;
    const box = el("div", { className: "mini-wizard-group" });
    registerNode = box;
    const admin = opts.admin;
    if (!admin) return box;

    // The key belongs with Register, and it is A FIELD OF THE SETTINGS DOCUMENT, so the review's
    // two carriers are rebuilt from it when the owner goes forward.
    const linkPubInput = el("input", { type: "text", placeholder: t("43 characters, base64url"), value: answers.linkPub });
    linkPubInput.addEventListener("input", () => (answers.linkPub = linkPubInput.value.trim()));

    const registerOut = el("div", { className: "mini-rule" });
    const registerDetail = el("p", { className: "mini-note" });
    const registerBtn = el("button", { className: "mini-copy", type: "button", textContent: t("Register this site") });
    const claimBtn = el("button", { className: "mini-copy", type: "button", textContent: t("Claim it in your agent") });
    const reissueBtn = el("button", { className: "mini-copy", type: "button", textContent: t("Get a new claim link") });
    claimBtn.hidden = true;
    reissueBtn.hidden = true;
    registerOut.hidden = true;

    registerBtn.addEventListener("click", () => {
      registerBtn.disabled = true;
      registerBtn.textContent = t("Registering…");
      void admin
        .register()
        .then((result) => render(describeRegistration(result, admin.claimUrl())))
        .catch((err: unknown) => {
          registerOut.hidden = false;
          registerOut.textContent = t("That did not work ({error}).", { error: String(err) });
        })
        .finally(() => {
          registerBtn.disabled = false;
          registerBtn.textContent = t("Register this site");
        });
    });

    // The claim link is asked for AFTER the answer, never before: `requestClaimNonce` is what puts
    // the new code in this browser, so `claimUrl()` only has one to build once that has resolved.
    const render = (view: RegistrationView): void => {
      registerOut.hidden = false;
      registerOut.textContent = view.headline;
      registerDetail.textContent = view.detail;
      claimBtn.hidden = !view.action;
      reissueBtn.hidden = !view.reissue || !admin.reissueClaim;
      if (view.action) {
        claimBtn.textContent = view.action.label;
        claimBtn.onclick = () => {
          const url = view.action!.url;
          // A new tab, never this one: the owner is in the middle of setting up their site, and
          // navigating away from it would lose the answers they have been giving.
          if (admin.openTab) admin.openTab(url);
          else window.open(url, "_blank", "noopener");
        };
      }
    };

    reissueBtn.addEventListener("click", () => {
      const ask = admin.reissueClaim;
      if (!ask) return;
      reissueBtn.disabled = true;
      reissueBtn.textContent = t("Asking the registry…");
      void ask()
        .then((result) => render(describeClaimNonce(result, admin.claimUrl())))
        .catch((err: unknown) => {
          registerOut.hidden = false;
          registerOut.textContent = t("That did not work ({error}).", { error: String(err) });
        })
        .finally(() => {
          reissueBtn.disabled = false;
          reissueBtn.textContent = t("Get a new claim link");
        });
    });

    box.append(
      field(t("Your agent's public key (from the 00 Mini app)"), linkPubInput),
      el("p", {
        className: "mini-note",
        textContent: t(
          "Public by design, like the snippet. It is stored when the site registers, and it is what proves the claim is yours.",
        ),
      }),
      el("div", { className: "mini-card-foot" }, [registerBtn, claimBtn, reissueBtn]),
      registerOut,
      registerDetail,
    );
    return box;
  }

  // ── small furniture ────────────────────────────────────────────────────────────────────────
  function field(label: string, control: HTMLElement, help?: string, under: Node[] = []): HTMLElement {
    const id = `mini-f${++fieldSeq}`;
    control.id = id;
    const nodes: Node[] = [el("label", { htmlFor: id, textContent: label }), control, ...under];
    if (help) nodes.push(el("p", { className: "mini-note", textContent: help }));
    return el("div", { className: "mini-field" }, nodes);
  }
  let fieldSeq = 0;

  /**
   * A path list as chips. Typed one at a time, shown as what they are, removable one at a time —
   * a textarea of newline-separated paths made a typo invisible until the document was built.
   * Anything that could leave the origin is refused HERE as well as in the validator, so the owner
   * is told why rather than watching a line disappear.
   */
  function pathChips(
    label: string,
    placeholder: string,
    help: string,
    get: () => string[],
    set: (next: string[]) => void,
  ): HTMLElement {
    const chips = el("div", { className: "mini-chips" });
    const input = el("input", { type: "text", placeholder });
    const error = el("p", { className: "mini-error" });

    const paint = (): void => {
      chips.replaceChildren();
      for (const path of get()) {
        const remove = el("button", { type: "button", textContent: "×" });
        remove.setAttribute("aria-label", t("Remove {path}", { path }));
        remove.addEventListener("click", () => {
          set(get().filter((p) => p !== path));
          dirty = true;
          paint();
        });
        chips.append(el("span", { className: "mini-chip" }, [el("span", { textContent: path }), remove]));
      }
    };

    const commit = (): void => {
      const raw = input.value.trim();
      if (!raw) return;
      const added: string[] = [];
      for (const piece of raw.split(/[\n,]/).map((s) => s.trim()).filter(Boolean)) {
        const path = normalisePath(piece);
        if (!path) {
          error.textContent = t('"{path}" is not a path on this site — it must start with / and stay here.', { path: piece });
          return;
        }
        if (!get().includes(path) && !added.includes(path)) added.push(path);
      }
      error.textContent = "";
      set([...get(), ...added]);
      input.value = "";
      dirty = true;
      paint();
    };

    input.addEventListener("keydown", (event) => {
      const e = event as KeyboardEvent;
      if (e.key !== "Enter" && e.key !== ",") return;
      e.preventDefault();
      commit();
    });
    input.addEventListener("blur", commit);
    paint();

    // The chips sit UNDER the box that adds them, where what you just typed appears; above it they
    // read as the tail of the question before.
    return field(label, input, help, [chips, error]);
  }

  paint();

  return {
    open: () => {
      open = true;
      modal.dataset.open = "1";
      paint();
    },
    close,
    isOpen: () => open,
  };
}

/** A copy nothing later can reach into: the lists and the capability block are their own. */
function structuredAnswers(from: WizardAnswers): WizardAnswers {
  return {
    ...from,
    includes: [...from.includes],
    excludes: [...from.excludes],
    doNotTouch: [...from.doNotTouch],
    cookies: [...from.cookies],
    storageKeys: [...from.storageKeys],
    logoutPaths: [...from.logoutPaths],
    knowledge: [...from.knowledge],
    capabilities: { ...from.capabilities },
    // Three levels, for the same reason the triggers are two: the "Where it sits" screen writes into
    // `offset` and `nudge` in place, and a Discard holding those very objects would discard nothing.
    look: {
      ...from.look,
      offset: { ...from.look.offset },
      hideOn: [...from.look.hideOn],
      ...(from.look.nudge ? { nudge: { ...from.look.nudge } } : {}),
    },
    // Two levels deep, because the editor writes into `when` and `then` in place: a shallow copy would
    // hand Discard the very objects the owner had just been typing into.
    triggers: from.triggers.map((rule) => ({ ...rule, when: { ...rule.when }, then: { ...rule.then } })),
  };
}

function hostOf(origin: string): string {
  try {
    return new URL(origin).host || origin;
  } catch {
    return origin;
  }
}

function copy(text: string, button: HTMLElement): void {
  const label = button.textContent ?? t("Copy");
  void navigator.clipboard
    ?.writeText(text)
    .then(() => {
      button.textContent = t("Copied");
      setTimeout(() => (button.textContent = label), 1400);
    })
    .catch(() => (button.textContent = t("Copy failed — select it by hand")));
}

/** The site file, saved. A blob and an anchor: nothing of ours is touched to produce it. */
function save(text: string, filename: string, within: HTMLElement): void {
  const url = URL.createObjectURL(new Blob([text], { type: "application/json" }));
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  a.hidden = true;
  within.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 2000);
}
