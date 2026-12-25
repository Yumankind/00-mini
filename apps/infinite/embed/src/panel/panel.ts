/**
 * The panel: a chat when there is a brain, a site search when there is not.
 *
 * WHY the no-brain path is the DEFAULT path and not a degraded one: level 0 ships with no model,
 * and a visitor who opens the panel must get an answer in the same second. So the search path is
 * written first and fully — hits are clickable, "where is X" points at the thing — and a brain,
 * when one exists, simply takes over the same transcript and the same tools.
 *
 * Everything is built inside the CLOSED shadow root the loader made. The panel never writes to the
 * host page; the only marks it leaves outside itself are the highlight overlay (which it owns and
 * clears) and a navigation the visitor asked for.
 */

import type { AgentEvent, Tool } from "@00/agent-runtime";
import type { Brain } from "../brain.js";
import { toolOn, type Carrier, type SiteConfig } from "../site-config.js";
import type { SiteIndex } from "../index/site-index.js";
import { pathOf } from "../index/site-index.js";
import type { PageBridge } from "../page/bridge.js";
import { SEARCH_OFF_LINE, matchLandmark, planNoBrainReply } from "./no-brain.js";
import type { AdminFlow, SetupHandle } from "./setup.js";
import { loadSetupModule, setupLoading } from "./setup-seam.js";
import { scratchFs } from "../tools/scratch-fs.js";
import { PANEL_CSS } from "./styles.js";
import { CRAWL_BAR_LINGER_MS, crawlBarState, panelSubline } from "./crawl-progress.js";
import { composerButton, stoppedText } from "./composer.js";
import { footerCredit } from "./credit.js";
import { clearedLine } from "../clear.js";
import {
  asksForPerson,
  leadPrompt,
  LEAD_WAIT_MS,
  presenceLine,
  renderTranscript,
  type LeadContact,
  type LeadReason,
} from "../registry/leads.js";
import { footerNote } from "../journey/consent.js";
import { loadLeadForm } from "./lead-seam.js";
import { loadFeedbackModule } from "./feedback-seam.js";
import type { PickHandle } from "../feedback/pick.js";
import type { ElementDescriptor } from "../feedback/element.js";
import { POINTER_SVG } from "./pointer-icon.js";
import type { CrawlProgress } from "../crawl/crawler.js";
import { subscribe, t, tn, translations, currentLanguage } from "../../../src/i18n/i18n.js";
import { languageDirection } from "../../../src/i18n/languages.js";
import { mountFace, type FaceHandle } from "./avatar-seam.js";
import {
  SLEEP_AFTER_MS,
  initialMoodState,
  isExpression,
  isMotion,
  moodReducer,
  type MoodEvent,
  type MoodEventType,
} from "../../../src/avatars/mood.js";
import { applyChrome, miniChrome, nudgeKey, nudgeShows, replyDotShows } from "./chrome.js";
import { registerMiniFont } from "./font.js";
import {
  heldForConnection,
  notSentLine,
  sayFailureWithoutRow,
  turnFailure,
  waitLine,
  type HeardRefusal,
  type SendFailure,
  filedWell,
} from "./send-state.js";
import { atBottom } from "./stick.js";
import { loadChatModule, type ChatHandle } from "./chat-seam.js";
import type { Connection } from "../registry/connection.js";
import { carryOn, leaveResume, takeResume } from "./resume.js";
import type { ResolvedHeader } from "../header-identity.js";

/**
 * How often the mood's decays are checked (2026-09-12).
 *
 * A second is the coarsest interval that still lands the two-second content beat and the four-second
 * refusal where they were asked for, and it matches the journey buffer's own tick — one rhythm on a
 * stranger's page rather than two.
 */
const MOOD_TICK_MS = 1_000;

export interface PanelDeps {
  shadow: ShadowRoot;
  origin: string;
  ref: string;
  productHost: string;
  config: SiteConfig;
  carrier: Carrier;
  /** Owner-facing notes: a rejected site file, a clamped field. */
  notes: string[];
  index: SiteIndex;
  page: PageBridge;
  tools: Tool[];
  brain: Brain | null;
  /** The download the visitor is OFFERED, never given automatically. */
  localAi: {
    sizeMb: number;
    /**
     * THIS DEVICE CANNOT HOLD IT (2026-09-12) — `"ios"` or `"phone"`, from `localAiOffer`.
     *
     * When it is set the panel draws the reason and NO BUTTON: an iPhone tab is killed by an
     * 879 MB local model, and a button that starts that is the bug rather than the offer.
     */
    blocked?: "ios" | "phone";
    /** The model's name and its publisher's licence — shown beside the button, before any download. */
    model: { name: string; licenseName: string; licenseUrl: string; useRestrictionsUrl?: string };
    /** Something to know before pressing — today, "this browser has no WebGPU". */
    note?: string;
    /** What loading it leaves on the HOST page (`LocalAiOffer.footprint`). Said before the button. */
    footprint?: string;
    /**
     * Returns the brain AND the model that actually loaded: the pair of local providers falls
     * through (LiteRT, then web-llm), so the row named on the button is a prediction and this is
     * the fact. The panel relabels itself from it.
     */
    load: (onProgress: (line: string, part?: number) => void) => Promise<{ brain: Brain; model: { name: string } } | null>;
  };
  /**
   * "Clear memory", and it ANSWERS WHAT IT CLEARED (`embed/src/clear.ts`). A button that prints a
   * promise it did not keep is worse than no button; the panel prints this list instead.
   */
  clearMemory: () => Promise<string[]>;
  /** "Forget me on this device" on the worker and in the registry state (`gate.ts::forgetMe`). */
  forgetMe?: () => Promise<boolean>;
  applyConfig: (config: SiteConfig) => void;
  fetchImpl: typeof fetch;
  /** True when this site has no site.json yet: the gear opens the owner's setup flow. */
  needsSetup: boolean;
  /**
   * FALSE ⇒ NO GEAR (website chat P0): a workspace-owned app is set up in the workspace, never from a
   * visitor's panel (`ownerSetupOffered`). Absent means offered, as it always was.
   */
  ownerSetup?: boolean;
  /**
   * `appearance.hideOn` MATCHED THIS PAGE, so there is no launcher and no way in.
   *
   * The panel is still BUILT — the crawl, the journey buffer and the transcript are the loader's and
   * go on being the loader's — but nothing of it is on screen and nothing can put it there, a parked
   * open state and a trigger's `then.open` included. An owner who said "not on /checkout" said it
   * about every route into the widget, not about the pill alone.
   */
  hiddenHere?: boolean;
  /**
   * Resolves once the workspace brain has had its chance to arrive (or it is clear none will): what a
   * turn cut by a page load waits on before it carries on (`panel/resume.ts`). Absent resolves at once.
   */
  settled?: () => Promise<unknown>;
  /**
   * Phase 3: the panel tells the loader when it is open, and the reply poller runs then and
   * only then. A closed panel has nowhere to put a reply, and a site with a thousand readers and no
   * open panels must make no calls at all.
   */
  onOpenChange?: (open: boolean) => void;
  /** Phase 3: what the admin flow's Register card needs. Absent ⇒ the card is not shown. */
  admin?: AdminFlow;
  /**
   * Phase 3: the lead form's one door out, and the length it clips a transcript to.
   *
   * ABSENT ⇒ NO FORM, EVER — which is what a build with no registry gets, and the same shape as
   * `admin`. The owner's own answer (`capabilities.leads`) is read off the live config beside it, so
   * a site that keeps `messages` and turns `leads` off shows nothing at any of the three triggers.
   */
  leads?: {
    /** Answers with `clipped` for the body that actually went — see `registry/lead-form.ts`. */
    submit: (input: { text: string; contact: LeadContact }) => Promise<{ ok: boolean; message: string; clipped?: boolean }>;
    /** `registry/caps.ts`: read from the worker's device registration, never hardcoded here. */
    maxContactFieldLength: () => number;
  };
  /**
   * WEBSITE FEEDBACK: the pointer's one door out, and the same door as everything
   * else — `createOwnerOutbox`, so the rule about what may leave this device stays in
   * `registry/send.ts` and nowhere near a bubble.
   *
   * ABSENT ⇒ NO POINTER, EVER, which is what a build with no registry gets: the bubble's whole point is
   * that the note reaches the owner, and a pointer that quietly reached nobody would be the dishonest
   * half of this feature. The owner's own answer (`capabilities.feedback`, and `messages` with it) is
   * read off the live config beside it, so all three have to be true before the button is drawn.
   */
  feedback?: {
    submit: (input: { text: string; element: ElementDescriptor | null }) => Promise<{ ok: boolean; message: string }>;
  };
  /**
   * WHAT THE VISITOR LAST POINTED AT, for the RUN's context (the contract note of 2026-09-11: a
   * surface's context is run context, never the person's words).
   *
   * The loader holds it and `systemContext()` reads it per turn, so the model is told which element the
   * question is about without the descriptor ever appearing in the visitor's own bubble. `null` on every
   * ordinary message, because the ring is cleared then too — a pointed element is about ONE question.
   */
  onPointed?: (element: ElementDescriptor | null) => void;
  /**
   * THE CHAT, AS ONE MORE THING THAT HAPPENED.
   *
   * *"one consolidated timeline per visitor, mixing the journey with the chat"* — so the panel tells the
   * journey buffer what was said, and the buffer holds one list rather than the owner's side holding two
   * and having to interleave them by timestamp. It is the LAST thing the panel reports rather than the
   * first: a question is reported when it is asked, an answer when it has finished arriving, so the
   * order in the buffer is the order a person would read.
   *
   * Absent ⇒ nothing is recorded, which is what a build with the capability off gets.
   */
  onChat?: (who: "visitor" | "agent", text: string, attachments?: VisitorPicture[]) => void;
  /**
   * IS THIS CONVERSATION SHARED WITH THE OWNER — read at every paint, never held.
   *
   * It answers `journey/consent.ts::telemetryAllowed`, and it is a FUNCTION because the answer changes
   * under the panel: a cookie banner calling `window.__00mini.consent(false)` mid-visit has to turn the
   * footer's sentence back, and a flag copied at construction could not. The footer says the true thing
   * either way (`footerNote`) — that is the whole point of it being a sentence and not a badge.
   */
  sharing?: () => boolean;
  /**
   * SOMETHING IS ANSWERING INSTEAD OF THE AGENT (§OB4), or nothing should answer at all.
   *
   * A sentence means: do not run a turn, say this instead. Today the one caller is a linked site
   * whose team has taken the conversation over (the console's per-conversation switch), and the
   * sentence tells the visitor a person has it, because a panel that simply went quiet reads as
   * broken. Their words are still recorded and still travel to that person: `ask` says them first
   * and `onChat` reports them, exactly as on any other turn.
   *
   * Read at the TOP OF EVERY TURN rather than held, because the answer changes under the panel: a
   * poll answer thirty seconds ago is not a fact about the question being asked now.
   */
  answerBlocked?: () => string | null;
  /**
   * THE BRAIN DOOR'S LAST 429 OR NETWORK FAILURE, heard by the loader (`panel/send-state.ts`). Read after a
   * turn to tell a line that did not go (kept, marked "not sent", with Retry) from an answer that failed.
   */
  lastRefusal?: () => HeardRefusal | null;
  ready?: () => Promise<unknown>;
  /** The visitor is reaching for the launcher (hover, focus, a press): the loader's prefetch, at the latest. */
  onWarm?: () => void;
  /** The snippet's `data-pointer="off"`: this page has nothing to point at, so the composer draws no pointer. */
  noPointer?: boolean;
}

/** The longest the loading state is held: past it the panel draws what it has, and the rest arrives in place. */
export const READY_MS = 3000;
/** The longest a sent line waits for a chat that is connecting: past it, whatever can answer does. */
export const HOLD_MS = 20000;

export interface PanelHandle {
  open(): void;
  close(): void;
  toggle(): void;
  isOpen(): boolean;
  onAgentEvent(event: AgentEvent): void;
  /**
   * The `confirm` tier, rendered. Resolves true only when the visitor presses the button
   * with the question's own words above it — never on a timeout, never by default.
   */
  confirm(question: string, detail?: string): Promise<boolean>;
  /** How the message to the owner the visitor said yes to ended: the card's "Sending…" becomes that. */
  settled?(ok: boolean): void;
  /** A reply the owner sent, shown as what it is: a person, not the agent. */
  ownerMessage(text: string, draw?: (row: HTMLElement, drawn?: boolean) => void, drawnId?: string): void;
  crawlProgress(progress: CrawlProgress): void;
  /**
   * Something about this site's READING the visitor has to be told — today, an include list that
   * matched no page at all, which is otherwise completely silent. It
   * takes the subline, because the subline is the only line on screen that is always visible, and
   * it joins the owner's notes, because the owner is who can fix it. `null` clears it.
   */
  siteWarning(text: string | null): void;
  /**
   * IS THE OWNER THERE? From the app card on open and from every poll answer after it.
   * `null` hides the row — a panel that guesses at somebody's availability is worse than one that
   * says nothing. `retentionHours` rides along because it is the card's field and the sentence the
   * lead form ends on is built from it.
   */
  ownerPresence(info: { online: boolean | null; retentionHours?: number | null }): void;
  /**
   * A message to the owner has just been accepted. Arms trigger (a) — the owner is away — at once,
   * and trigger (b)'s `LEAD_WAIT_MS` timer, which `ownerMessage` clears.
   */
  ownerMessageSent(): void;
  /** The conversation so far, rendered and clipped for the inbox (`registry/leads.ts`). */
  transcriptFor(cap: number): { text: string; clipped: boolean };
  /** The same conversation, line by line: what the brain remembers of it (`history.ts`). */
  transcript: readonly { who: "me" | "them" | "status"; text: string }[];
  /**
   * A TRIGGER'S OPENING LINE (`journey/triggers.ts`, `then.say`) — the owner's own words, in an agent
   * row, with NO MODEL CALL.
   *
   * It is `ownerMessage`'s sibling and deliberately not `ownerMessage` itself: that one is headed *From
   * the site owner* because a person wrote it and sent it just now, and a rule that fires on the pricing
   * page is the AGENT saying hello. Both go into the transcript, so both travel with the next message
   * and both are in the timeline.
   */
  agentSay(text: string): void;
  /**
   * A JOURNEY RULE'S `then.mood` (2026-09-12) — the owner asking for a face outright.
   *
   */
  setTriggerMood(mood: { expression?: string; motion?: string; forMs?: number }): void;
  /**
   * Repaint the furniture — what `applyTranslations` already fires on its own.
   *
   * The one caller outside i18n is the consent hook: `window.__00mini.consent(false)` has to turn the
   * footer's sentence back on the visitor's screen while they are looking at it.
   */
  repaint(): void;
  /** Has the visitor written anything this session? The trigger evaluator's `noChat`, asked here. */
  hasChatted(): boolean;
  /**
   * PUT A BRAIN BEHIND THE PANEL, or take one away (§OB2).
   *
   * The local-AI button already does this for the brain a visitor downloads; this is the same swap
   * for a brain nobody pressed a button for: a linked site's workspace brain, which arrives a moment
   * after the panel opens and answers on the workspace's credits. `null` puts the panel back to
   * level 0, which is what a revoked link or a spent cap means and is a working product either way.
   *
   * `note` is said in the transcript when there is something a visitor should know about the change.
   */
  useBrain(next: Brain | null, note?: string): void;
  /**
   * WHERE THE WEBSITE CHAT'S VISITOR MODULE DRAWS (website chat phase 3; `m/visitor.js`).
   *
   * The card, the history, the menu, the forms and the pinned task strip are all a module that only a
   * linked site fetches; what `e.js` carries is four empty, hidden places for it and one way to draw a
   * remembered line. The places exist on every panel because `paintStrings` and the layout never have
   * to know whether a module came.
   */
  visitorSurface(): VisitorSurface;
  /**
   * A SINGLE-PAGE APP MOVED ON (2026-09-25, `page/navigation.ts`): `appearance.hideOn` is about a PAGE,
   * so it is decided again for the route now showing. Hidden takes the launcher away and closes the
   * panel; shown puts the launcher back.
   */
  setHiddenHere(hidden: boolean): void;
  /**
   * THE SUGGESTED QUESTIONS FOR THE PAGE NOW SHOWING (2026-09-25): the owner's per-path override, a
   * generated set, or the general `intro.starters`, chosen by the loader. Replaces the chips only while
   * nothing has been said; an empty list takes them away.
   */
  setStarters(questions: string[]): void;
  /** The chat's connection state, drawn (`registry/connection.ts` states the panel's half). */
  connection?(c: Connection): void;
  /**
   * THE PAGE'S QUESTIONS ARE BEING MADE (2026-10-15): until `pending` settles the chips' places are kept in the
   * transcript, so a generated set lands where the panel already showed it would, rather than popping in late.
   */
  awaitStarters?(pending: Promise<unknown>): void;
  /**
   * A REAL NAVIGATION IS ABOUT TO HAPPEN (`page_open` on a site that reloads, or a search hit pressed):
   * the transcript is parked as it stands, the half-said answer included, and mid-turn the resume note
   * is left for the next page (`panel/resume.ts`).
   */
  leaving(url: string): void;
}

/** A line of an earlier visit, as the visitor door answered it (`who` is the worker's word). */
export interface HistoryLine {
  id: string;
  who: "visitor" | "agent" | "team";
  text: string;
  at?: string | null;
  /** `https:` only; a `type: "image"` one is drawn as a picture (website chat phase 5). */
  attachments?: { url: string; type: string }[];
}

/** A picture the visitor uploaded, riding their next line (website chat phase 5; `m/visitor.js`). */
export interface VisitorPicture {
  url: string;
  /** What the MODEL is told, since it cannot see it (`visitor/model.ts::pictureNote`). */
  note: string;
  /** The line took it: the module clears its chip. */
  sent?: () => void;
  /** Drawn in the line instead of a picture: a voice note's player. */
  node?: HTMLElement;
}

export interface VisitorSurface {
  shadow: ShadowRoot;
  /** Under the header, above the transcript: PINNED — it never scrolls with the conversation. */
  strip: HTMLElement;
  /** Buttons in the header, before the close button (the business card). */
  headerExtra: HTMLElement;
  /** A row just above the composer (the menu, a new request). */
  tools: HTMLElement;
  /** A layer over the panel's body, for a sheet (menu, basket, a form, the card). */
  sheet: HTMLElement;
  /** The composer form: the paperclip goes in it. */
  composer: HTMLElement;
  /** An empty, hidden place before the title: the business's logo (website chat phase 5). */
  logo: HTMLElement;
  /**
   * ONE PICTURE BEFORE THE NAME: the face, the logo or the brand's name,
   * resolved. `font` is the brand's family for the wordmark, ALREADY CHECKED by `wordmarkFont` (the
   * caller's), a first choice the embed never loads.
   */
  identity(header: ResolvedHeader, font?: string | null): void;
  /** The business's own name: the chat's title where the owner gave it none. */
  business(name: string): void;
  /** × on any screen over the chat: the whole chat closes, as the header's own ✕ does. */
  closePanel(): void;
  /** The footer's "Clear memory", from the About sheet: the same clear, and the chat starts over. */
  clearMemory(): Promise<void>;
  /**
   * "Forget me on this device": the worker told, this browser's key and device dropped, then the clear,
   * which says `said` (the visitor module's sentence: it lives with the sheet, not in `e.js`).
   */
  forgetMe(said: string): Promise<void>;
  /** The picture the next line carries, or null (website chat phase 5). */
  attach(picture: VisitorPicture | null): void;
  /** Nothing has been said in this tab yet (no parked transcript, no question). */
  empty(): boolean;
  /** Draw an earlier visit's lines ABOVE everything else, as history: not the journey, not the park. */
  history(lines: HistoryLine[]): void;
  /**
   * The business's own starter questions (its profile's ice-breakers), drawn only where the site's
   * settings carry none of their own, nothing has been said, and no history came back.
   */
  starters(questions: string[]): void;
  /** A status line in the transcript (a sent order). Remembered like any other. */
  note(text: string): void;
  /**
   * A line with a LINK the visitor presses (a payment link): the sentence, then the link, opened in a
   * new tab. Only an https address is drawn as a link; nothing ever opens it but the visitor's click.
   */
  link(text: string, href: string, label: string): void;
  /**
   * A CARD IN THE TRANSCRIPT (a sent order's receipt): the module's own element, drawn as a status row,
   * and `text` is what the transcript remembers of it (a parked panel redraws that line, not the card).
   */
  card(node: HTMLElement, text: string): void;
  /** Ask a question exactly as if it had been typed (a deep link, a starter). */
  ask(text: string): void;
  open(): void;
}

/** Survives a `page_open` navigation: the panel reopens where it was. */
interface ParkedState {
  open: boolean;
  transcript: { who: "me" | "them" | "status"; text: string }[];
  /** What was typed and not sent, and whether the cursor was in the box, when the page went (2026-12-25). */
  draft?: string;
  typing?: boolean;
  /** The team answered while it was closed and nobody has looked yet: the dot goes along. */
  reply?: boolean;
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

/** A control's name, for the pointer (`title`) and for a screen reader, which would otherwise say "multiplication x". */
const name = (node: HTMLElement, words: string): void => {
  node.title = words;
  node.setAttribute("aria-label", words);
};

export function stateKey(ref: string): string {
  return `infinite-agent:${ref}`;
}

export function readParked(ref: string): ParkedState | null {
  try {
    const raw = sessionStorage.getItem(stateKey(ref));
    return raw ? (JSON.parse(raw) as ParkedState) : null;
  } catch {
    return null;
  }
}

export function park(ref: string, state: ParkedState): void {
  try {
    // sessionStorage, not localStorage: the panel's transcript is this tab's business and dies
    // with it. Nothing about a conversation outlives the visit.
    sessionStorage.setItem(stateKey(ref), JSON.stringify(state));
  } catch {
    /* storage refused; the panel simply starts fresh after a navigation */
  }
}

export function createPanel(deps: PanelDeps): PanelHandle {
  /** `appearance.hideOn` for the page now showing: decided at load, and again on every SPA route. */
  let hiddenHere = !!deps.hiddenHere;
  const transcript: ParkedState["transcript"] = [];
  let brain = deps.brain;
  let open = false;
  let busy = false;
  /** A finger: nothing here raises a phone's keyboard that the visitor did not ask for. */
  const touch = (): boolean => !!window.matchMedia?.("(pointer: coarse)").matches;
  /** The state being put back, while it is: the window is simply there again, and takes no cursor it did not have. */
  let restoring: ParkedState | null = null;
  /** A real page load is under way (`leaving`): the park it wrote is the one the next page reads. */
  let left = false;
  /** The turn in flight reported an error event (a failed send, read by `turnFailure`). */
  let errored = false;
  /** The bubble the runtime's `agent_message` events stream into, while a turn is in flight. */
  let live: HTMLElement | null = null;
  /**
   * How to end the turn in flight, or null when there is none — the whole of Stop.
   *
   * It is set only on the BRAIN path: the no-brain path is a search that finishes in the same
   * second, and a Stop that flickers past is furniture rather than a control.
   */
  let stopRun: (() => void) | null = null;

  deps.shadow.append(el("style", { textContent: PANEL_CSS }));
  // INTER, from our own origin, registered in the host document once (`font.ts` says why there).
  registerMiniFont(document, deps.productHost);
  const wrap = el("div", { className: "mini" });
  const wearChrome = (config: SiteConfig): void => applyChrome(wrap, miniChrome(config.appearance));
  wearChrome(deps.config);
  const panel = el("div", { className: "mini-panel" });
  panel.setAttribute("role", "dialog");
  const nameKey = `infinite-agent:name:${deps.config.appId ?? deps.config.ref ?? ""}`;
  let businessName = "";
  try {
    businessName = sessionStorage.getItem(nameKey) ?? "";
  } catch {
    // No storage: the visitor module says it again.
  }
  const chatName = (config: SiteConfig): string => {
    const own = config.intro.name.trim();
    if (own && !/^00( mini)?$/i.test(own)) return own;
    const site = document.querySelector<HTMLMetaElement>('meta[property="og:site_name"], meta[name="application-name"]')?.content?.trim();
    return businessName || site?.slice(0, 64) || t("Chat");
  };
  panel.setAttribute("aria-label", chatName(deps.config));

  const body = el("div", { className: "mini-body" });
  // A TEXTAREA THAT GROWS: one line tall, level with the send button; taller with every
  // line written, up to the stylesheet's max-height, then it scrolls. Enter sends, Shift+Enter is a new line.
  const input = el("textarea", { className: "mini-input", rows: 1 });
  /**
   * ONE BUTTON, TWO JOBS (`panel/composer.ts`): Ask while the box is the visitor's, Stop while a
   * brain is answering. It stays a `submit` either way so Enter still sends; the click handler
   * reads which job it is doing now rather than the form swapping buttons underneath the focus.
   */
  const sendBtn = el("button", { className: "mini-send", type: "submit", textContent: "↑" });
  const pointBtn = el("button", { className: "mini-pick-point", type: "button" });
  pointBtn.innerHTML = POINTER_SVG;
  const form = el("form", { className: "mini-composer" }, [input, pointBtn, sendBtn]);
  /**
   * IS A BRAIN ANSWERING, OR ABOUT TO (2026-10-15)? While the workspace is connecting a question is held for it
   * (`heldForConnection`), so the composer already says "Ask" rather than "Search this site" and then changing.
   * After a failure too (2026-12-25): the next question tries the connection again before it goes anywhere (`ask`).
   */
  const asking = (): boolean => !!brain || /^(connecting|failed)$/.test(conn?.state() ?? "");
  /** The first open's loading state is over (or there never was one): see `ready`. */
  let loaded = !deps.ready;
  const paintAsk = (): void => {
    input.placeholder = !loaded ? t("Connecting securely…") : asking() ? t("Ask about this site") : t("Search this site");
    paintSend();
  };
  const paintSend = (): void => {
    const shape = composerButton(stopRun !== null, loaded && !asking());
    // The magnifier is markup; the arrow and the square are characters.
    if (shape.kind === "search") sendBtn.innerHTML = shape.label;
    else sendBtn.textContent = shape.label;
    name(sendBtn, shape.title);
    sendBtn.className = shape.kind === "stop" ? "mini-stop" : "mini-send";
  };

  /**
   * `mini-card` is the header's own background, and it is what a bloub's eyes show through: they are
   * holes, and behind the panel is somebody else's website.
   */
  const faceHost = el("div", { className: "mini-face" });
  const face: FaceHandle = mountFace(faceHost, deps.config.appearance.avatar, {
    size: 26,
    paper: "var(--mini-card)",
    productHost: deps.productHost,
    label: chatName(deps.config),
  });
  /**
   * THE MOOD, AND THE TWO FACES THAT WEAR IT (2026-09-12).
   *
   * One reducer for the widget (`src/avatars/mood.ts`), because there is one agent and two pictures
   * of it: the header's face and the launcher's pill. A mood per face would mean the pill still
   * winking at somebody reading an apology in the panel.
   *
   * The clock is the reducer's own argument and this is where it comes from. `MOOD_TICK_MS` is the
   * one interval it needs — the decays are two, four and six seconds, and the ninety-second sleep —
   * and it is started by the first event rather than at mount, so a widget nobody has spoken to
   * holds no timer on somebody else's page.
   */
  let moodState = initialMoodState(Date.now());
  let moodTimer: ReturnType<typeof setInterval> | undefined;

  const paintMood = (): void => {
    face.setMood(moodState.mood);
    launcherFace.setMood(moodState.mood);
  };

  const moodPending = (now: number): boolean =>
    moodState.until !== null || (moodState.mood.motion !== "sleep" && now - moodState.lastActivityMs < SLEEP_AFTER_MS);

  const noteMood = (type: MoodEventType, extra: Omit<MoodEvent, "type" | "atMs"> = {}): void => {
    const now = Date.now();
    moodState = moodReducer(moodState, { type, atMs: now, ...extra });
    paintMood();
    if (moodTimer === undefined && moodPending(now)) {
      moodTimer = setInterval(() => {
        const at = Date.now();
        moodState = moodReducer(moodState, { type: "tick", atMs: at });
        paintMood();
        if (!moodPending(at) && moodTimer !== undefined) {
          clearInterval(moodTimer);
          moodTimer = undefined;
        }
      }, MOOD_TICK_MS);
    }
  };

  /** The old two-word door, kept so the answer paths read the same as they did. */
  const drawFace = (thinking: boolean): void => {
    noteMood(thinking ? "run-started" : "run-finished");
  };

  /** The settings the panel is WEARING. The wizard only changes them on Done. */
  let liveConfig: SiteConfig = deps.config;
  /** A reading that failed in a way nothing else on screen would show. See `siteWarning`. */
  let warning: string | null = null;
  const subText = (): string =>
    panelSubline({ line: liveConfig.intro.line, pages: deps.index.size(), warning });

  const title = el("div", { className: "mini-heading" }, [
    el("div", { className: "mini-title", textContent: chatName(deps.config) }),
    el("div", { className: "mini-sub", textContent: subText() }),
  ]);
  const paintSub = (): void => {
    title.querySelector(".mini-sub")!.textContent = subText();
  };
  const gear = el("button", { className: "mini-icon", type: "button", textContent: "⚙" });
  const close = el("button", { className: "mini-icon", type: "button", textContent: "✕" });
  // The expand button belongs to the app's own widget; on somebody else's site there is nothing to
  // expand into, so it is absent rather than disabled (DESIGN.md: "the embed hides it").
  // The logo IS the picture (no wrapper): an <img> hidden until there is one, `hidden` doing the hiding.
  const logo = el("img", { className: "mini-head-logo", alt: "" });
  logo.hidden = true;
  logo.onerror = () => paintIdentity({ identity: "face", logoUrl: null, name: null });
  // `.mini-title`'s nowrap, ellipsis and own direction; `.mini-wordmark` its size, the brand's colour and font.
  const wordmark = el("span", { className: "mini-title mini-wordmark" });
  wordmark.hidden = true;
  wordmark.dir = "auto";
  /**
   * THE HEADER'S ONE PICTURE: the face, or the brand's logo, or its name in the brand's
   * colour, never two side by side. `resolveHeader` has already decided; a logo that will not load falls
   * back to the face rather than leaving nothing before the name.
   */
  const paintIdentity = (h: ResolvedHeader, font?: string | null): void => {
    const wantLogo = h.identity === "logo" && !!h.logoUrl;
    const wantName = h.identity === "name" && !!h.name;
    logo.hidden = !wantLogo;
    if (wantLogo) {
      logo.alt = h.name ?? "";
      logo.src = h.logoUrl!;
    }
    wordmark.hidden = !wantName;
    wordmark.textContent = wantName ? h.name! : "";
    // `font` is already a checked family name (`wordmarkFont`, in the visitor module): set or cleared.
    wordmark.style.setProperty("--mini-wordmark-font", font ? `"${font}",var(--mini-font)` : "");
    faceHost.hidden = wantLogo || wantName;
  };
  const header = el("div", { className: "mini-header" }, [
    faceHost,
    logo,
    wordmark,
    title,
    el("div", { className: "mini-actions" }, deps.ownerSetup === false ? [close] : [gear, close]),
  ]);

  /**
   * "Powered by 00 Mini", FIRST IN THE FOOTER AND ALWAYS THERE (`panel/credit.ts` says why it is not
   * an owner option). It links to the product origin `e.js` came from, in a new tab, and it is a
   * plain `_blank` link with `rel="noopener"` rather than a script-driven open: the visitor is on
   * somebody else's website and a credit that stole their tab would be the rudest two words on it.
   *
   * The dot lives on a WRAPPER rather than inside the link, so " · " is not underlined on hover and
   * cannot end a line on its own — the separator belongs to the credit and travels with it.
   */
  const creditLink = el("a", { className: "mini-credit", target: "_blank", rel: "noopener" });
  const credit = el("span", { className: "mini-credit-sep" }, [creditLink, " ·"]);
  const clear = el("button", { type: "button" });
  const onlyHere = el("span");
  const sponsor = el("div", { className: "mini-sponsor" });
  /** The owner's privacy page (`privacyUrl`: `https:` only, read by `site-config.ts`). Unset, no link. */
  const privacy = el("a", { className: "mini-credit", target: "_blank", rel: "noopener noreferrer" });
  const footer = el("div", { className: "mini-footer" }, [credit, clear, onlyHere, privacy, sponsor]);

  /** The reading, made visible: a line and a bar, hidden when nothing is being read. */
  const crawlLine = el("span", { className: "mini-crawl-line" });
  const crawlFill = el("span", { className: "mini-crawl-fill" });
  const crawl = el("div", { className: "mini-crawl" }, [crawlLine, el("span", { className: "mini-crawl-bar" }, [crawlFill])]);
  crawl.hidden = true;
  crawl.setAttribute("role", "status");
  let crawlHide: ReturnType<typeof setTimeout> | undefined;
  const crawlProgress = (progress: CrawlProgress): void => {
    const state = crawlBarState(progress);
    if (crawlHide) clearTimeout(crawlHide);
    // A workspace answers: how many pages this browser has read is furniture to its visitor (2026-12-25).
    crawl.hidden = !state.visible || asking();
    crawlLine.textContent = state.line;
    crawlFill.style.width = `${state.percent}%`;
    crawl.toggleAttribute("data-done", state.finished);
    if (state.finished) {
      crawlHide = setTimeout(() => {
        crawl.hidden = true;
        // The subline counts pages when the owner gave it no line of their own; once a round has
        // landed it says the new number rather than the one from before the reading.
        paintSub();
      }, CRAWL_BAR_LINGER_MS);
    }
  };

  /**
   * IS THE OWNER THERE — one row under the header, beside the crawl bar.
   *
   * WHY A ROW AND NOT THE SUBLINE. The subline is already three things deep: the owner's own intro
   * line, the page count, and a reading warning that outranks both. Presence is a FOURTH fact, it
   * changes while the panel is open, and it is the reason a visitor decides to leave their email —
   * putting it in a queue behind the owner's marketing line would hide it exactly when it matters.
   * DESIGN.md allows the row: the crawl bar established that the strip under the header is where a
   * transient fact about this session goes, and this one wears the same 11 px card.
   *
   * Hidden until there is something to say. `presenceLine(null)` is null, and `null` is what a site
   * with no registry, no card yet, or a worker that does not answer the field has.
   */
  const presence = el("div", { className: "mini-presence" });
  presence.hidden = true;
  presence.setAttribute("role", "status");
  const presenceDot = el("span", { className: "mini-presence-dot" });
  // THE ROW IS THE WAY IN (2026-12-25): it said "Leave your details" on a first open with nowhere to leave them.
  const presenceText = el("button", { type: "button" });
  presenceText.addEventListener("click", () => showLead("away", true));
  presence.append(presenceDot, presenceText);

  /**
   * THE FOUR PLACES THE VISITOR MODULE DRAWS IN (website chat phase 3). Empty and hidden until
   * `m/visitor.js` fills them, which only a site linked to a workspace ever does.
   */
  const strip = el("div", { className: "mini-strip" });
  strip.hidden = true;
  const tools = el("div", { className: "mini-tools" });
  tools.hidden = true;
  const sheet = el("div", { className: "mini-sheet" });
  sheet.hidden = true;
  const headerExtra = el("span", { className: "mini-head-extra" });
  header.lastElementChild!.prepend(headerExtra);

  /**
   * THE TWO WAITS (chat links' P1-10): offline is a bar under the header, and a 429 is a line above the
   * composer counting down, with Send off until it ends. Both hidden until there is something to say.
   */
  const offlineBar = el("div", { className: "mini-presence mini-offline" });
  offlineBar.setAttribute("role", "status");
  offlineBar.hidden = true;
  const waitHint = el("div", { className: "mini-wait" });
  waitHint.setAttribute("role", "status");
  waitHint.hidden = true;

  /**
   * THE LOADING STATE'S PLACEHOLDERS (2026-10-15): a block where the banner or the first lines go and three chips,
   * drawn by the stylesheet only while the panel carries `data-loading` (`mini-css.ts`), which also keeps the
   * presence row's place and hides the body, the tools and the connection row until everything is in.
   */
  const skel = el("div", { className: "mini-skel" }, [el("i"), el("p", {}, [el("span"), el("span"), el("span")])]);
  skel.setAttribute("aria-hidden", "true");
  /**
   * WHAT A SCREEN READER HEARS (2026-12-25): each finished line once. The transcript itself is not a live region,
   * because an answer is rewritten with every word that arrives.
   */
  const voice = el("div", { className: "mini-sr" });
  voice.setAttribute("aria-live", "polite");
  const announce = (text: string | null): void => void (restoring || (voice.textContent = text));
  panel.append(header, presence, offlineBar, strip, crawl, skel, body, tools, waitHint, form, footer, sheet, voice);
  /**
   * The launcher: the same face, smaller, and the label the owner chose for the PILL — which is
   * `appearance.launcherLabel` where they gave one and the agent's own name where they did not.
   */
  const launcherFaceHost = el("span", { className: "mini-face" });
  const launcherFace: FaceHandle = mountFace(launcherFaceHost, deps.config.appearance.avatar, {
    size: 22,
    paper: "var(--mini-void)",
    productHost: deps.productHost,
  });
  const launcherText = (config: SiteConfig): string =>
    config.appearance.launcherLabel || chatName(config);
  /** The round launcher shows no words at all, and a dot says nothing to somebody who cannot see it. */
  const nameLauncher = (): void =>
    launcher.setAttribute("aria-label", launcherText(liveConfig) + (launcher.dataset.reply ? `: ${t("New reply")}` : ""));
  const launcher = el("button", { className: "mini-launcher", type: "button" }, [
    launcherFaceHost,
    el("span", { textContent: launcherText(deps.config) }),
  ]);
  // Reaching for it is the latest moment the open can be got ready (the loader's prefetch, `onWarm`).
  for (const e of ["pointerenter", "focus", "pointerdown"]) launcher.addEventListener(e, () => deps.onWarm?.(), { once: true });
  /**
   * THE NUDGE (`appearance.nudge`): the owner's own line, beside the launcher, after their own delay.
   *
   * Built once and hidden, like the pointer and its link, because everything that paints furniture in
   * this file runs on every language change and a control that is sometimes absent from the DOM is a
   * control that is sometimes absent from that function too. `nudgeShows` is the whole rule
   * (`panel/chrome.ts`); this is the timer and the two ways it goes away.
   */
  const nudgeText = el("span", {});
  const nudgeShut = el("button", { className: "mini-nudge-x", type: "button", textContent: "✕" });
  const nudge = el("div", { className: "mini-nudge" }, [nudgeText, nudgeShut]);
  nudge.hidden = true;
  let nudgeDismissed = false;
  let nudgeTimer: ReturnType<typeof setTimeout> | undefined;
  /**
   * A `once: "session"` bubble, remembered for the VISIT — `sessionStorage`, the tab, exactly where
   * the parked transcript lives. Read and write in one function because both are the same two lines
   * inside the same try: a browser that refuses storage shows the bubble again, which is the right
   * failure for a bubble.
   */
  const nudgeMemo = (write?: boolean): boolean => {
    try {
      const key = nudgeKey(deps.ref);
      if (write) sessionStorage.setItem(key, "1");
      return sessionStorage.getItem(key) === "1";
    } catch {
      return false;
    }
  };
  const dismissNudge = (): void => {
    nudgeDismissed = true;
    nudge.hidden = true;
    if (liveConfig.appearance.nudge?.once === "session") nudgeMemo(true);
  };
  nudgeShut.addEventListener("click", dismissNudge);
  /** Re-armed on Done as well as at build: an owner who adds a nudge in the wizard sees it. */
  const armNudge = (): void => {
    clearTimeout(nudgeTimer);
    nudge.hidden = true;
    const rule = liveConfig.appearance.nudge;
    if (!rule || hiddenHere) return;
    nudgeText.textContent = rule.text;
    nudgeTimer = setTimeout(() => {
      const shows = { nudge: rule, elapsedMs: rule.afterMs, open, dismissed: nudgeDismissed, seen: nudgeMemo() };
      nudge.hidden = !nudgeShows(shows);
    }, rule.afterMs);
  };
  wrap.append(panel, nudge);
  // The launcher is the one thing `hideOn` takes away: everything else here is bookkeeping the
  // loader still wants on a page the owner does not want a pill on.
  if (!hiddenHere) wrap.append(launcher);
  deps.shadow.append(wrap);
  armNudge();

  // ── transcript ─────────────────────────────────────────────────────────────────────────────
  /**
   * AN AGENT'S ANSWER IS MARKDOWN, and it is rendered — the same renderer the full app uses
   * (`src/lib/markdown-lite.ts`), which escapes every character of the input BEFORE any markup is
   * added and allowlists a link's scheme. That is what makes it safe to put a model's words into a
   * panel that is sitting on somebody else's website: nothing the model writes can become markup it
   * did not build itself, and raw HTML in the source stays visible as text.
   *
   * The person's own line and a status line are plain text, and stay plain text.
   *
   * THE RENDERER RIDES IN `m/chat.js` SINCE 2026-10-15 (`ChatHost.markdown`): it was a tenth of `e.js`, and the
   * chat's extras are fetched on the first open, behind the loading state. Until it lands an answer row holds its
   * words as TEXT, which is the same safety by a shorter road; the module then renders every row already drawn.
   */
  let render: ((markdown: string) => string) | null = null;
  const setText = (node: HTMLElement, text: string): void => {
    const md = node.querySelector(".mini-md");
    if (!md) node.textContent = text;
    else if (render) md.innerHTML = render(text);
    else md.textContent = text;
  };
  /** What is in a row, without asking the DOM to un-render it (the markdown is one-way). */
  const textOf = new WeakMap<HTMLElement, string>();
  /** The picture the next line carries (`VisitorSurface.attach`). */
  let picture: VisitorPicture | null = null;
  /** A line's pictures, under its words: `https:` images only, and one that will not load goes. */
  const pics = (node: HTMLElement, list: { url: string; type: string }[] = []): void => {
    for (const a of list) {
      if (a.type !== "image" || !/^https:\/\//.test(a.url)) continue;
      const img = el("img", { className: "mini-pic", src: a.url, alt: "", loading: "lazy" });
      img.onerror = () => img.remove();
      node.append(img);
    }
  };

  /**
   * TO THE BOTTOM — while the visitor is there (`panel/stick.ts`). `force` is for the moments the bottom
   * is the only right place: the panel opening, and the visitor's own line going in.
   */
  let pinned = true;
  body.addEventListener("scroll", () => (pinned = atBottom(body)), { passive: true });
  const down = (force?: unknown): void => {
    // Forced is pinned again, at once: the scroll event that would say so lands after the next line does.
    if (force) pinned = true;
    if (pinned) body.scrollTop = body.scrollHeight;
  };
  // …and when the ROOM changes (2026-12-25): the footer coming back after typing, or a phone's keyboard, cut the
  // buttons off the card at the bottom.
  if (typeof ResizeObserver === "function") new ResizeObserver(() => down()).observe(body);
  /** The chat's extras (`m/chat.js`), once the first open has fetched them. Null before, and on a failure. */
  let chat: ChatHandle | null = null;
  let chatAsked = false;
  /** The module did not load: the connection's failure is then said as a transcript line instead. */
  let chatDead = false;
  /** The chat's connection (`registry/connection.ts`), handed over by the loader through `connection()`. */
  let conn: Connection | null = null;

  const say = (who: "me" | "them" | "status", text: string, remember = true): HTMLElement => {
    const kind = who === "me" ? "me" : who === "status" ? "status" : "them";
    const node = el("div", { className: `mini-row ${kind}` });
    // A line is whatever script it was written in (a Hebrew question on an English panel), per bubble.
    if (kind !== "status") node.dir = "auto";
    if (kind === "them") node.append(el("div", { className: "mini-md" }));
    setText(node, text);
    textOf.set(node, text);
    body.append(node);
    down(who === "me");
    if (remember) transcript.push({ who, text });
    if (remember && who !== "me") announce(node.textContent);
    // An agent row that is REMEMBERED is a thing the agent said, so it is one more entry in the
    // timeline (`journey/journey.ts`). A row written with `remember: false` is furniture — the waiting
    // bubble, a "looking…" line — and the brain path reports its own finished answer instead.
    if (remember && who === "them") deps.onChat?.("agent", text);
    return node;
  };

  /** Replace a row's words — the one path that keeps the rendered markup and the remembered text in step. */
  const rewrite = (node: HTMLElement, text: string): void => {
    setText(node, text);
    textOf.set(node, text);
    down();
  };

  /**
   * The one door out of the device, asked for in the visitor's own transcript.
   *
   * NO `window.confirm`: a native dialog on somebody else's website is the host page's furniture,
   * it blocks their whole tab, and it cannot show the text that is about to be sent. This is a
   * bubble with the message in it and two buttons, and nothing leaves until one is pressed.
   *
   * "SENT" IS SAID WHEN IT WAS (2026-12-25). A yes is one quiet row, "Sending…", above the answer; how the post ended
   * turns it into what happened (`settleAsk`). A filing the chat module draws a card for just loses the row.
   */
  /** The yes being carried out, and the question still waiting for one: Stop, or a clear, is a no to it. */
  let sending: HTMLElement | null = null;
  let refuse: (() => void) | null = null;
  const note = (box: HTMLElement, text: string): void => {
    box.replaceChildren(el("p", { className: "mini-note", textContent: text }));
    announce(text);
  };
  const settleAsk = (ok: boolean, drawn = false): void => {
    if (ok && drawn) sending?.remove();
    else if (sending) note(sending, ok ? t("Sent to the site owner.") : t("Not sent"));
    sending = null;
  };
  const confirmAsk = (question: string, detail?: string): Promise<boolean> =>
    new Promise<boolean>((resolve) => {
      const box = el("div", { className: "mini-ask" }, [el("p", { textContent: question })]);
      if (detail) box.append(el("p", { className: "mini-note mini-detail", dir: "auto", tabIndex: 0, textContent: detail }));
      const bubble = live;
      const yes = el("button", { className: "yes", type: "button", textContent: t("Send") });
      const no = el("button", { type: "button", textContent: t("Not now") });
      const answer = (value: boolean): void => {
        refuse = null;
        const mine = deps.shadow.activeElement === yes || deps.shadow.activeElement === no;
        note(box, value ? t("Sending…") : t("Nothing was sent."));
        if (value) sending = box;
        // The answer is written under what it answers, and "Thinking…" was not said while it was the visitor's turn.
        if (bubble?.isConnected) {
          bubble.hidden = false;
          box.after(bubble);
        }
        if (mine && !touch()) input.focus();
        resolve(value);
      };
      refuse = () => answer(false);
      yes.addEventListener("click", () => answer(true));
      no.addEventListener("click", () => answer(false));
      box.append(yes, no);
      if (bubble && !textOf.get(bubble)) bubble.hidden = true;
      body.append(box);
      announce(question);
      down(1);
      // Never under somebody's fingers: the next space of a sentence being typed would press Send.
      if (!input.value) yes.focus();
    });

  // ── the lead form: how to reach this visitor, when nothing else can ──────────────
  /** The card's `ownerOnline`, and `null` until something has told this browser. */
  let ownerOnline: boolean | null = null;
  let retentionHours: number | null = null;
  /** Asked once a visit, answered or not: a form that comes back is a form nobody fills in. */
  let leadAsked = false;
  let leadCaptured = false;
  /** When the visitor's last message to the owner went out, or null when none is waiting on a reply. */
  let waitingSince: number | null = null;
  let leadTimer: ReturnType<typeof setTimeout> | undefined;
  /** The visitor's last question — the `text` a lead carries, so the owner reads what it is about. */
  let lastQuestion = "";
  /** Has the visitor written anything at all? The `noChat` trigger condition, answered here. */
  let chatted = false;

  const leadsOn = (): boolean => !!deps.leads && liveConfig.capabilities.messages && liveConfig.capabilities.leads;

  const paintPresence = (): void => {
    const canLeave = leadsOn() && !leadCaptured;
    const line = presenceLine(ownerOnline, canLeave);
    presenceText.disabled = !canLeave;
    presence.hidden = line === null;
    presenceText.textContent = presence.title = line ?? "";
    presence.toggleAttribute("data-online", ownerOnline === true);
  };

  const transcriptFor = (cap: number): { text: string; clipped: boolean } => renderTranscript(transcript, cap);

  /**
   * Ask `leadPrompt`, and show the form if it says so. The panel holds the facts; the rule is pure
   * (`registry/leads.ts`), which is the only reason a three-minute trigger is a test.
   */
  const maybeLead = (agentStuck = false, person = false): void => {
    const reason = leadPrompt({
      allowed: leadsOn(),
      asked: leadAsked,
      captured: leadCaptured,
      ownerOnline,
      waitedMs: waitingSince === null ? null : Date.now() - waitingSince,
      agentStuck,
      person,
    });
    if (reason) showLead(reason);
  };

  /**
   * Put one up. The FORM is `m/registry.js` (`panel/lead-seam.ts` says why); `leadAsked` is set
   * before the fetch so two triggers a second apart cannot draw two forms, and un-set if the module
   * never comes — nobody pressed anything, so an offer that cannot be drawn was not made.
   *
   * ONE FORM AT A TIME: asked for again (`leadPrompt` decides who may), the one still open comes into view. `pressed`
   * is the visitor reaching for it, the only time the cursor goes into it.
   */
  let leadBox: HTMLElement | null = null;
  let leadLoading = false;
  function showLead(reason: LeadReason, pressed = false): void {
    const wire = deps.leads;
    if (!wire || leadLoading) return;
    const field = (): HTMLElement | null | undefined => leadBox?.isConnected ? leadBox.querySelector("input") : null;
    if (field()) {
      leadBox!.scrollIntoView({ block: "nearest" });
      if (pressed) field()!.focus();
      return;
    }
    leadLoading = leadAsked = true;
    void loadLeadForm(deps.productHost).then((mod) => {
      leadLoading = false;
      if (!mod) {
        leadAsked = false;
        return;
      }
      const host = (leadBox = el("div"));
      body.append(host);
      mod.renderLeadForm(host, {
        reason,
        question: lastQuestion,
        retentionHours: () => retentionHours,
        maxContactFieldLength: wire.maxContactFieldLength(),
        submit: (input) => wire.submit(input),
        onCaptured: () => {
          leadCaptured = true;
          paintPresence();
        },
        // Its own bundle, its own empty table: hand over the one this panel already speaks rather
        // than making it fetch the same file a second time (the same rule as `m/setup.js`).
        language: currentLanguage(),
        translations: translations(),
      });
      announce(host.querySelector("p")!.textContent);
      down(pressed);
      if (pressed) field()?.focus();
    });
  }

  /** The team's lines the last page drew, each good for one: a new page's FIRST look at the replies answers them all again. */
  const redrawn: [string, HTMLElement][] = [];
  let redrawnAt = 0;
  const ownerMessage = (text: string, draw?: (row: HTMLElement, drawn?: boolean) => void, drawnId?: string): void => {
    // The history drew it: its row gets the files, and nothing is said twice.
    if (drawnId) {
      for (const n of body.querySelectorAll<HTMLElement>("[data-history]")) if (n.dataset.history === drawnId) draw?.(n, true);
      return;
    }
    const line = t("From the site owner: {text}", { text });
    const seen = Date.now() - redrawnAt < 60_000 ? redrawn.findIndex((r) => r[0] === line) : -1;
    // The page before drew it, in words alone: the files go back into that row.
    if (seen >= 0) return void draw?.(redrawn.splice(seen, 1)[0]![1]);
    // A PERSON ANSWERED. The corner dot goes on and stays on until the panel is opened, which is the
    // one mood with no clock — a reply that arrived while the widget was shut is news until it has
    // been read, and `setOpen` is what reads it.
    if (!open) noteMood("notify");
    // A reply is what trigger (b) was waiting for: the timer goes, and so does the wait.
    if (leadTimer) clearTimeout(leadTimer);
    leadTimer = undefined;
    waitingSince = null;
    const node = el("div", { className: "mini-row owner" }, [
      el("b", { textContent: t("From the site owner") }),
      el("div", { className: "mini-md" }),
    ]);
    setText(node, text);
    textOf.set(node, text);
    draw?.(node);
    body.append(node);
    down();
    transcript.push({ who: "them", text: line });
    announce(line);
    park(deps.ref, { open, transcript });
    /**
     * THE REPLY DOT (`appearance.replyDot`): an answer that was in flight when the visitor shut the panel, or one the
     * slow look found while it was shut (`loader.ts`, 2026-12-25: only for somebody who has written to a workspace).
     */
    if (replyDotShows({ enabled: liveConfig.appearance.replyDot, open })) launcher.dataset.reply = "1";
    nameLauncher();
  };

  const suggest = (hits: { url: string; title: string; heading: string; passage: string }[]): void => {
    for (const hit of hits) {
      const button = el("button", { className: "mini-hit", type: "button" }, [
        el("b", { textContent: hit.title || pathOf(hit.url) }),
        el("span", { textContent: `${pathOf(hit.url)} · ${hit.heading}` }),
        el("div", { textContent: hit.passage }),
      ]);
      // Parked by `leaving` when it is a real load; an in-place move keeps this panel as it is.
      button.addEventListener("click", () => void deps.page.open(hit.url));
      body.append(button);
    }
    down();
  };

  // The panel runs tools itself on the no-brain path. Same `ToolContext` the runtime would give
  // them, with the same in-memory thread sandbox — nothing about it survives the tab.
  // Not agent-fs' `MemoryFs`: see `tools/scratch-fs.ts` — importing the package for a Map is how
  // 50 KB of git, OPFS and transfer code used to end up in a script every page load fetches.
  const fs = scratchFs();
  const runTool = async (name: string, args: Record<string, unknown>): Promise<string> => {
    const tool = deps.tools.find((t) => t.schema.name === name);
    if (!tool) return `no such tool: ${name}`;
    const res = await tool.run(args, { fs, sandbox: "threads/embed", signal: new AbortController().signal, emit: () => {} });
    return res.output;
  };

  // ── the two answer paths ───────────────────────────────────────────────────────────────────
  /** The turn's own refusal has been said in a sentence (`useBrain`'s note), so it needs no second one. */
  let told = false;
  /**
   * AN ANSWER THAT BROKE (2026-12-25): what had been said stays, and the visitor has one Retry. It used to be painted over
   * with "Try again", which lost the half answer and offered nothing to press.
   */
  const failedTurn = (known: SendFailure | null, failed: boolean, bubble: HTMLElement): SendFailure | null => {
    const f: SendFailure | null = known ?? (failed && !told ? { kind: "failed", wait: 0 } : null);
    return f && textOf.get(bubble) ? { ...f, half: bubble } : f;
  };
  /** `run` is the turn itself: the question asked, unless it is a hidden continuation (`Brain.resume`). */
  const answerWithBrain = async (question: string, active: Brain, run = () => active.ask(question)): Promise<SendFailure | null> => {
    const startedAt = Date.now();
    const heard = (failed: boolean): SendFailure | null =>
      turnFailure({ online: navigator.onLine, failed, refusal: deps.lastRefusal?.() ?? null, startedAt });
    // A brain on the network, and no network: the line is kept as not sent, and nothing is asked.
    const ready = await active.readiness().catch(() => ({ ready: true }) as const);
    if (!ready.ready && ready.reason === "offline") return { kind: "offline", wait: 0 };
    const bubble = say("them", "", false);
    bubble.dataset.wait = t("Thinking…");
    errored = told = false;
    live = bubble;
    drawFace(true);
    /** Pressed Stop. The half-answer stays and the bubble ends on the word (`panel/composer.ts`). */
    let stopped = false;
    stopRun = () => {
      stopped = true;
      active.abort();
      refuse?.();
    };
    paintSend();
    const soFar = (): string => textOf.get(bubble) ?? "";
    try {
      const result = await run();
      // THE BRAIN WAS TAKEN AWAY MID-QUESTION (a daily cap, the workspace off): this bubble says nothing;
      // the note has said why, and `ask` puts the same question to whatever answers now (the site search).
      if (brain !== active) {
        bubble.remove();
        return null;
      }
      /** The run produced nothing of its own — trigger (c): the agent could not answer. */
      const empty = !result.text && !soFar();
      const failure = stopped ? null : failedTurn(heard(errored || empty), errored && !result.text, bubble);
      if (failure || (errored && !stopped && !result.text)) return failure;
      const said = stopped
        ? stoppedText(result.text || soFar())
        : result.text || (empty ? t("I could not find that on this site.") : soFar());
      rewrite(bubble, said);
      transcript.push({ who: "them", text: said });
      announce(bubble.textContent);
      deps.onChat?.("agent", said);
      if (!stopped && empty) maybeLead(true);
    } catch {
      if (brain !== active) {
        bubble.remove();
        return null;
      }
      if (!stopped) return failedTurn(heard(true), true, bubble);
      // An abort surfaces as a rejection on some providers and as a short answer on others; both
      // mean the same thing to the person who pressed the button.
      const said = stoppedText(soFar());
      rewrite(bubble, said);
      transcript.push({ who: "them", text: said });
    } finally {
      delete bubble.dataset.wait;
      // Nothing was said in it: a turn that failed before its first word leaves its question and Retry, not a gap.
      if (!soFar()) bubble.remove();
      // A yes whose errand never came back is not left "Sending…" over a turn that is done.
      if (sending) settleAsk(false);
      stopRun = null;
      paintSend();
      live = null;
      drawFace(false);
    }
    return null;
  };

  const answerWithoutBrain = async (question: string): Promise<void> => {
    // The owner's answer on "What it may do". With `search` off there is no `site_search`
    // in the table at all, so the no-brain path has nothing to run: it says so, once, plainly.
    if (!deps.config.capabilities.search) {
      say("them", SEARCH_OFF_LINE);
      // Nothing here can answer anything at all, which is trigger (c) for every question there is.
      maybeLead(true);
      return;
    }
    const plan = planNoBrainReply(question);
    const status = say("status", plan.status, false);

    const hits = deps.index.search(plan.subject, plan.intent === "where" ? 3 : 5);
    if (!hits.length && plan.steps.some((s) => s.tool === "site_crawl")) {
      await runTool("site_crawl", { hint: plan.subject });
    }
    const found = hits.length ? hits : deps.index.search(plan.subject, 5);
    status.remove();

    if (!found.length) {
      say("them", t('I could not find "{subject}" on this site.', { subject: plan.subject }));
      maybeLead(true);
      return;
    }

    if (plan.intent === "where") {
      // "where is X" → search, then point at the control that means X on the page in front of them.
      const here = deps.page.current();
      const target = matchLandmark(plan.subject, here.tree.map((n) => ({ name: n.name, ref: n.ref })));
      if (target) {
        deps.page.highlight(target.target, target.name);
        say("them", t('It is on this page: "{name}". I have outlined it.', { name: target.name }));
      } else {
        say("them", t("Here is where {subject} lives on this site:", { subject: plan.subject }));
      }
    } else {
      say("them", found.length === 1 ? t("Here it is:") : t("Here is what I found:"));
    }
    suggest(found);
    transcript.push({
      who: "status",
      text: tn(found.length, "{n} result for {subject}", "{n} results for {subject}", { subject: plan.subject }),
    });
  };

  // ── a line that did not go (`send-state.ts`) ──────────────────────────────────────────────
  /** The visitor's lines kept as not sent, oldest first: the words, the picture, and their two rows. */
  const unsent: { q: string; pic: VisitorPicture | null; row: HTMLElement; line: HTMLElement; kind: SendFailure["kind"]; half?: HTMLElement }[] = [];
  /** A 429's end, as `Date.now()`; Send and Retry are off until then. */
  let waitUntil = 0;
  let waitTimer: ReturnType<typeof setInterval> | undefined;
  const showOffline = (off: boolean): void => {
    offlineBar.hidden = !off;
    offlineBar.textContent = t("You’re offline. We’ll send when you’re back.");
  };
  const tickWait = (): void => {
    const left = Math.ceil((waitUntil - Date.now()) / 1000);
    waitHint.hidden = left <= 0;
    sendBtn.disabled = left > 0;
    for (const u of unsent) u.line.querySelector("button")!.disabled = left > 0;
    if (left > 0) waitHint.textContent = waitLine(left);
    else clearInterval(waitTimer);
  };
  const keepUnsent = (row: HTMLElement, q: string, pic: VisitorPicture | null, f: SendFailure): void => {
    // Out of the remembered transcript: it was not said to anybody, and a parked panel must not redraw it as if it were.
    // A half answer was: the question and what was said of it stay remembered until Retry takes them back.
    const at = transcript.map((l) => l.who + l.text).lastIndexOf(`me${q}`);
    const { half } = f;
    if (half) transcript.push({ who: "them", text: textOf.get(half)! });
    else if (at >= 0) transcript.splice(at, 1);
    const retry = el("button", { type: "button", textContent: t("Retry") });
    const line = el("div", { className: "mini-row status mini-unsent" }, [half ? t("The answer stopped early.") : notSentLine(f.kind), retry]);
    if (half) line.style.justifyContent = "start";
    else row.dataset.unsent = f.kind;
    (half ?? row).after(line);
    down();
    announce(line.firstChild!.textContent);
    const entry = { q, pic, row, line, kind: f.kind, ...(half ? { half } : {}) };
    unsent.push(entry);
    retry.addEventListener("click", () => void resend(entry));
    if (f.kind === "offline") showOffline(true);
    if (f.kind === "rate") {
      waitUntil = Date.now() + f.wait * 1000;
      clearInterval(waitTimer);
      waitTimer = setInterval(tickWait, 1000);
      tickWait();
    }
  };
  /** The same words again, in place of the unsent line: nothing is typed twice and nothing is lost. */
  const resend = async (entry: (typeof unsent)[number]): Promise<void> => {
    if (busy || Date.now() < waitUntil || !unsent.includes(entry)) return;
    unsent.splice(unsent.indexOf(entry), 1);
    if (entry.half) {
      const at = transcript.map((l) => l.who + l.text).lastIndexOf(`me${entry.q}`);
      if (at >= 0) transcript.splice(at, 2);
      entry.half.remove();
    }
    entry.row.remove();
    entry.line.remove();
    picture = entry.pic;
    await ask(entry.q, null, true);
  };
  window.addEventListener("offline", () => showOffline(true));
  window.addEventListener("online", async () => {
    showOffline(false);
    // What could not go while offline goes now, oldest first, one turn at a time.
    for (const entry of unsent.filter((u) => /^(off|net)/.test(u.kind))) await resend(entry);
  });

  const ask = async (question: string, pointed?: ElementDescriptor | null, retry = false): Promise<void> => {
    const pic = picture;
    if (busy || Date.now() < waitUntil || (!question.trim() && !pic)) return;
    picture = null;
    busy = true;
    // The suggestions were for an empty panel; the first question, chip or typed, ends that.
    starterBox?.remove();
    starterBox = null;
    deps.page.clearHighlights();
    // WHAT THIS QUESTION IS ABOUT, for the run and not for the bubble (§ the contract note of
    // 2026-09-11). A pointed element belongs to ONE question, so every ordinary message clears it —
    // the same rule the highlight ring above obeys, for the same reason.
    deps.onPointed?.(pointed ?? null);
    const mine = say("me", question);
    if (pic) {
      pic.node ? mine.append(pic.node) : pics(mine, [{ url: pic.url, type: "image" }]);
      pic.sent?.();
    }
    // A RETRY OF THE LAST THING ASKED is not asked again: the team's record is still waiting on that
    // turn (`overblast/transcript.ts` holds a question until its answer), and the timeline has it.
    const repeat = retry && lastQuestion === question;
    lastQuestion = question;
    chatted = true;
    // Kept from the moment it is asked: a page that goes before the answer does not take the question along.
    if (!left) park(deps.ref, { open, transcript });
    // Reported when it is ASKED, not when it is answered, so the timeline reads in the order it
    // happened — and so a `noChat` trigger stops being true the moment somebody writes.
    if (!repeat) deps.onChat?.("visitor", question, pic ? [pic] : undefined);
    input.value = "";
    fit();
    try {
      // SENT BEFORE THE FIRST OPEN WAS READY (2026-12-25): the line is on screen, and goes when the chat is.
      if (!loaded) {
        reveal();
        await firstOpen;
      }
      if (conn?.state() === "failed") conn.retry();
      // STILL CONNECTING (2026-09-27): the line waits for the workspace rather than going to level 0 in the
      // meantime, and goes either way — `false` is answered by whatever brain the panel has then.
      await Promise.race([heldForConnection(conn), new Promise((r) => setTimeout(r, HOLD_MS))]);
      // A person has this conversation (§OB4): their words have already been said and reported, so
      // nothing is lost by not running a turn, and running one would be answering over somebody.
      const blocked = deps.answerBlocked?.() ?? null;
      if (blocked) say("them", blocked);
      // The model is TOLD about a picture (it takes text); a picture alone has nothing to search for.
      else if (brain) {
        const used = brain;
        const failed = await answerWithBrain(pic ? `${question}\n\n${pic.note}`.trim() : question, used);
        // A turn the page load cut is not a failed send: the request died with the page, and the next page
        // carries the turn on (`leaving`). Marking it unsent took the question OUT of the transcript.
        if (failed && !left) {
          keepUnsent(mine, question, pic, failed);
          // Tried twice and failed twice is trigger (c): the agent has nothing left to offer.
          if (retry && failed.kind === "failed") maybeLead(true);
        }
        // Swapped mid-question: the SAME question goes to what answers now, so falling back to the search
        // is something the visitor sees happen, not a dead end they have to retype into.
        else if (brain !== used) {
          if (brain) await answerWithBrain(question, brain);
          else if (question.trim()) await answerWithoutBrain(question);
        }
      }
      else if (question.trim()) await answerWithoutBrain(question);
    } finally {
      busy = false;
      paintSend();
      // Not over what `leaving` parked: that is the transcript the next page draws (2026-10-01, the
      // visitor's question vanished when the agent opened /pricing).
      // As open as it is NOW (2026-12-25): said "open" to a chat closed while it answered, the next page opened it.
      if (!left) park(deps.ref, { open, transcript });
      // The third face of trigger (c): the visitor did not ask the agent anything, they asked for a
      // PERSON. Read off their own words (`asksForPerson`, one keyed phrase list), after the answer
      // rather than instead of it — whatever the agent had to say, they still want the human.
      if (asksForPerson(question)) maybeLead(false, true);
    }
  };

  // ── the pointer: point at a thing on the page, and say something about it (2026-09-12) ────────
  /**
   * ALL THREE CONDITIONS, IN ONE PLACE.
   *
   * A wire (so the note reaches the owner), `messages` (the door it goes through) and `feedback` (the
   * owner said yes). `messages` is read off the LIVE config rather than `deps.config`, so an owner who
   * turns it on in the wizard and presses Done gets the pointer without a reload, exactly as `leadPrompt`
   * reads both of its answers live.
   */
  const feedbackOn = (): boolean =>
    !!deps.feedback && liveConfig.capabilities.messages && liveConfig.capabilities.feedback;

  /** The round in flight, or null. One at a time: the pointer is hidden behind the minimised panel. */
  let pick: PickHandle | null = null;
  /** True from the press until the module answers, so a second press is not a second fetch. */
  let picking = false;

  const pickHint = (text: string | null): void => {
    launcher.toggleAttribute("data-picking", text !== null);
    launcher.lastElementChild!.textContent = text ?? launcherText(liveConfig);
  };

  /**
   * THE BUBBLE'S SEND, and the two things it does.
   *
   * (a) The visitor's own row QUOTES THE ELEMENT, so the conversation reads as a conversation — "About
   *     Button · Buy now: it does not work on my phone" is a sentence the agent can answer and the owner
   *     can read, and it goes through `ask` like anything anybody types. The descriptor itself travels as
   *     RUN CONTEXT (`onPointed`) and never as words in the bubble, which is the contract note of
   *     2026-09-11 read one more time.
   * (b) The post, through the one door. The bubble's Send was the yes (`registry/send.ts`), so there is
   *     no second dialog — and the answer is printed, because a visitor who pressed Send is owed either
   *     "sent" or the registry's own sentence about why not.
   */
  const deliverFeedback = (input: { words: string; element: ElementDescriptor | null; label: string }): void => {
    void ask(t("About {label}: {text}", { label: input.label, text: input.words }), input.element);
    const wire = deps.feedback;
    if (!wire) return;
    void wire.submit({ text: input.words, element: input.element }).then((sent) => {
      say("status", sent.ok ? t("Sent to the site owner.") : sent.message);
    });
  };

  /**
   * Press the pointer, or the link beside it. The MODULE is `m/feedback.js` (`panel/feedback-seam.ts`
   * says why); the panel minimises for the pointer and stays open for the link, because there is nothing
   * to see behind a bubble about the page itself.
   *
   * A module that will not load prints its own sentence — unlike the lead form, this is a button a person
   * pressed, and the panel comes straight back up.
   */
  const startFeedback = (kind: "point" | "page"): void => {
    if (!feedbackOn() || pick || picking) return;
    picking = true;
    const wasOpen = open;
    if (kind === "point") setOpen(false);
    // No "loading…" row: this module is one small request and the panel is either minimised (the
    // pointer) or about to grow a bubble (the link). A row that appears and vanishes inside 100 ms is
    // furniture. A FAILURE is said out loud, because then the press produced nothing.
    void loadFeedbackModule(deps.productHost, (message) => say("status", message)).then((mod) => {
      picking = false;
      if (!mod) {
        // The pointer minimised the panel before the fetch; bring it back, because a press that ended in
        // nothing must not also leave the visitor looking at a pill.
        if (wasOpen) setOpen(true);
        return;
      }
      const wire = {
        page: deps.page,
        host: wrap,
        hint: pickHint,
        onSend: deliverFeedback,
        onEnd: () => {
          pick = null;
          setOpen(true);
        },
        language: currentLanguage(),
        translations: translations(),
      };
      pick = kind === "point" ? mod.startPick(wire) : mod.openPageBubble(wire);
    });
  };
  pointBtn.addEventListener("click", () => startFeedback("point"));

  form.addEventListener("submit", (e) => {
    e.preventDefault();
    // The same button, and which job it is doing is the run in flight, not a second control.
    if (stopRun) {
      stopRun();
      return;
    }
    void ask(input.value);
  });
  /**
   * The box's height follows what is in it, and the transcript follows the box: a composer that grows
   * shortens the body above it, so the last line is kept in view (`down`, which leaves a reader who
   * scrolled up where they were).
   */
  const fit = (): void => {
    input.style.height = "auto";
    input.style.height = `${input.scrollHeight + 2}px`;
    down();
  };
  input.addEventListener("input", fit);
  // WHILE TYPING, THE FOOTER GIVES ITS LINE BACK: on a phone the keyboard leaves little
  // room, and the credit is not what anyone is reading then. The stylesheet hides it on the phone sheet only
  // (the input is focused whenever the panel opens, so on a computer it would simply never be seen). The
  // blur waits a beat, so a tap on Send does not move the button out from under the finger.
  input.addEventListener("focus", () => wrap.setAttribute("data-typing", ""));
  input.addEventListener("blur", () =>
    setTimeout(() => deps.shadow.activeElement === input || wrap.removeAttribute("data-typing"), 200),
  );
  // Enter, explicitly. A form's implicit submission is not reliable inside a shadow root across
  // engines, and "I typed my question and nothing happened" is the worst first impression there is.
  input.addEventListener("keydown", (e) => {
    const key = e as KeyboardEvent;
    if (key.key !== "Enter" || key.shiftKey || key.isComposing) return;
    key.preventDefault();
    // Enter sends and never stops: stopping is a thing a person reaches for deliberately.
    if (!stopRun) void ask(input.value);
  });

  // ── the suggested questions (2026-09-25) ───────────────────────────────────────────────────
  /**
   * UP TO THREE QUESTIONS THE OWNER WROTE (`intro.starters`), as chips in the empty panel.
   *
   * An empty panel asks the visitor to invent the first question, and most people close it instead.
   * The chips are the owner's own words — never a model's, never ours — so they are drawn only where a
   * site's settings carry them, only while nothing has been said (a parked conversation resumes
   * without them), and they go the moment anything is asked. Pressing one is exactly typing it: the
   * same `ask`, so it takes the same brain, or the site search when there is none.
   */
  let starterBox: HTMLElement | null = null;
  /** The chips last drawn — the owner's, the business's or this page's — so a clear draws the same ones. */
  let starterList = deps.config.intro.starters ?? [];
  const drawStarters = (questions: string[]): void => {
    starterList = questions;
    starterBox = el("div", { className: "mini-starters" });
    for (const question of questions) {
      const chip = el("button", { type: "button", className: "mini-starter", textContent: question });
      chip.addEventListener("click", () => void ask(question));
      starterBox.append(chip);
    }
    body.append(starterBox);
  };

  // ── the local-AI offer: shown, never taken automatically ───────────────────────────
  /** The two nodes `paintStrings` has to reach back into when a language lands mid-offer. */
  let offerLine: HTMLElement | null = null;
  let offerButton: HTMLButtonElement | null = null;
  /** The only words in the licence line that are ours; the model's name and its licence's are not. */
  let restrictionsLink: HTMLAnchorElement | null = null;
  /** True from the press until the answer: a repaint must not overwrite "Loading…" with the offer. */
  let offerBusy = false;
  /** The offer card itself, so `useBrain` can remove it. Null on a device nothing fits. */
  let offerBox: HTMLElement | null = null;
  /**
   * The card the intro shows about the local model — the offer, or the sentence that none fits this
   * device — built once and drawn by `drawIntro`, until a downloaded brain makes it moot.
   */
  let offerCard: HTMLElement | null = null;
  const offerLabel = (): string => t("Load local AI · {mb} MB", { mb: deps.localAi.sizeMb });
  // The owner's special-tools switch: off draws no offer at all.
  const offerLocal = toolOn(deps.config, "localAi");
  if (!brain && offerLocal && deps.localAi.blocked) {
    // A device nothing fits gets the sentence and nothing to press (2026-09-12). The licence, the
    // footprint and the WebGPU warning are all about a download that is not going to happen here.
    offerCard = el("div", { className: "mini-offer" }, [
      el("p", {
        className: "mini-licence",
        textContent:
          deps.localAi.blocked === "ios"
            ? t("No local brain fits an iPhone's memory yet. Use a stronger brain, your own keys, or 00 on your Mac.")
            : t("No local brain fits this phone's memory yet. Use a stronger brain, your own keys, or 00 on your Mac."),
      }),
    ]);
  } else if (!brain && offerLocal) {
    offerLine = el("p");
    const offer = el("div", { className: "mini-offer" }, [offerLine]);
    offerCard = offer;
    // Held so a brain that arrives on its own (the workspace's, §OB2) can take the offer away: a
    // panel that is already answering must not also be offering a 879 MB download.
    offerBox = offer;
    // The licence is named where the download is offered, not after it: a model's terms bind the
    // person who runs it, and Gemma's carry use restrictions they must be able to read first.
    // The model's name and its licence's name are the PUBLISHER's words and stay in them; only the
    // separator and the words around them are ours to translate.
    const m = deps.localAi.model;
    const licence = el("p", { className: "mini-licence" }, [
      el("span", { textContent: `${m.name} · ` }),
      el("a", { href: m.licenseUrl, target: "_blank", rel: "noopener", textContent: m.licenseName }),
    ]);
    if (m.useRestrictionsUrl) {
      restrictionsLink = el("a", { href: m.useRestrictionsUrl, target: "_blank", rel: "noopener" });
      licence.append(el("span", { textContent: " · " }), restrictionsLink);
    }
    offer.append(licence);
    // Said BEFORE the button, not after a failed download: a browser with no WebGPU may manage
    // neither of the two, and a quarter of a gigabyte is not a thing to find that out with.
    if (deps.localAi.note) offer.append(el("p", { className: "mini-licence", textContent: deps.localAi.note }));
    // What pressing it leaves on the page it is sitting on, before it is pressed.
    if (deps.localAi.footprint) {
      offer.append(el("p", { className: "mini-licence", textContent: deps.localAi.footprint }));
    }
    const button = el("button", { type: "button" });
    offerButton = button;
    button.addEventListener("click", () => {
      offerBusy = true;
      button.hidden = true;
      const bar = el("i");
      const track = el("div", { className: "mini-bar" }, [bar]);
      const line = el("p", { textContent: t("Loading…") });
      offer.append(
        el("div", { className: "mini-dl" }, [
          el("p", { textContent: t("Downloading {model} · {mb} MB. Keep this page open.", { model: m.name, mb: deps.localAi.sizeMb }) }),
          track,
          line,
        ]),
      );
      const fail = (why: string): void => {
        track.remove();
        line.textContent = why;
      };
      void deps.localAi
        .load((text, part) => {
          if (part === undefined) return void (line.textContent = text.slice(0, 80));
          bar.style.width = `${Math.round(part * 100)}%`;
          line.textContent = t("{pct}% · {done} of {total} MB", {
            pct: Math.round(part * 100),
            done: Math.round(part * deps.localAi.sizeMb),
            total: deps.localAi.sizeMb,
          });
        })
        .then((loaded) => {
          if (!loaded) return fail(t("Not available in this browser"));
          brain = loaded.brain;
          offerBusy = false;
          offerLine = null;
          offerButton = null;
          paintAsk();
          offer.remove();
          offerCard = null;
          say("status", t("{model} is ready. It runs on this device, and the download stays here.", { model: loaded.model.name }));
        })
        .catch(() => fail(t("Could not load")));
    });
    offer.append(button);
  }

  // ── the intro: the empty panel, on a first open and after "Clear memory" ──────────────────────
  /** The owner's "No settings found" row belongs in the intro until the wizard's Done gives the site some. */
  let unset = deps.needsSetup && deps.ownerSetup !== false;
  /**
   *   · the starter chips — the last set drawn, not on a panel resuming a parked conversation;
   *   · the local-AI card, while there is one to show;
   *   · the owner's "No settings found" row, on a site with none (not when resuming);
   *   · on our own sites, the promo banner, which is `m/chat.js`'s (`chat.intro`). On a first open the
   *     module has not arrived yet and draws it itself as it mounts.
   */
  const drawIntro = (resuming?: ParkedState | null): void => {
    if (starterList.length && !resuming?.transcript.length) drawStarters(starterList);
    if (offerCard) body.append(offerCard);
    if (unset && !resuming) setupRow = say("status", t("No settings found for this site. The gear sets it up."));
    chat?.intro?.();
  };

  // ── the language, arriving after the panel was drawn ─────────────────────────────────────────
  /**
   * EVERY STRING THIS PANEL SHOWS THAT IS NOT A TRANSCRIPT ROW, in one function.
   *
   * The panel builds DOM by hand and is built on the first click — usually before
   * `/i18n/<code>.json` has landed (the loader starts that fetch and does not wait, see loader.ts).
   * So the furniture is painted here rather than at construction, and painted again on the one
   * callback `applyTranslations` fires. What is NOT repainted is the transcript: a sentence already
   * said in English was said, and re-translating a person's history under them is a different
   * product from a panel that speaks their language from here on.
   */
  /** Set when the "no settings" row was written; see where it is said. */
  let setupRow: HTMLElement | null = null;
  /** The title, the panel's and the launcher's words: said again when the name or the language changes. */
  function paintName(config = liveConfig): void {
    const name = chatName(config);
    title.querySelector(".mini-title")!.textContent = name;
    panel.setAttribute("aria-label", name);
    if (!launcher.hasAttribute("data-picking")) launcher.lastElementChild!.textContent = launcherText(config);
    nameLauncher();
  }
  const paintStrings = (): void => {
    /**
     * RIGHT-TO-LEFT, AND ONLY INSIDE THE SHADOW ROOT. `wrap` is `.mini`, the one element the panel
     * and the launcher both hang off, and `mini-css.ts` pins `direction: ltr` on it so a host page
     * cannot hand its own down — which means the attribute here is the only thing that can turn it
     * round. The HOST page's `<html dir>` is never touched: an Arabic panel on an English shop is
     * the panel's business and nobody else's.
     *
     * It is set in `paintStrings` rather than at construction for the same reason every other
     * string is: the panel is built on the first click, usually before the language file has landed.
     */
    wrap.setAttribute("dir", languageDirection(currentLanguage()));
    if (setupRow) rewrite(setupRow, t("No settings found for this site. The gear sets it up."));
    paintAsk();
    input.setAttribute("aria-label", t("Ask about this site"));
    // The pointer: hidden until the owner has said yes, and repainted here rather than at construction
    // because the panel is built before `/i18n/<code>.json` has landed (see above).
    pointBtn.hidden = !!deps.noPointer || !feedbackOn();
    name(pointBtn, t("Point at something on the page"));
    // The pill's own label, unless a round is in flight and it is saying what to do instead.
    paintName();
    name(gear, t("Owner setup"));
    name(close, t("Close"));
    name(nudgeShut, close.title);
    nameLauncher();
    // The credit, repainted like every other piece of furniture: the panel is built before
    // `/i18n/<code>.json` lands, so this line is English for a moment and the owner's language after.
    // A workspace's website chat (no owner gear: its settings live in the workspace) credits Overblast (D8).
    const attribution = footerCredit(deps.productHost, deps.ownerSetup === false ? "workspace" : "mini");
    creditLink.textContent = attribution.text;
    creditLink.href = attribution.href;
    clear.textContent = t("Clear memory");
    privacy.hidden = !liveConfig.privacyUrl;
    privacy.href = liveConfig.privacyUrl ?? "";
    privacy.textContent = t("Privacy");
    // THE FOOTER TELLS THE TRUTH ABOUT WHERE THIS CONVERSATION GOES (`journey/consent.ts`). With
    // telemetry on and consent allowing it, "on your device only" would be false, and a false
    // reassurance in a footer is worse than no footer — so the sentence changes instead.
    onlyHere.textContent = `· ${footerNote(deps.sharing?.() ?? false)}`;
    paintSub();
    // The presence row IS furniture and is repainted: it is one sentence the panel keeps saying, and
    // a language that lands while somebody is reading it must land on it too. A lead form that is
    // already open is not repainted, for the same reason a transcript row is not — it was said.
    paintPresence();
    if (offerLine) {
      offerLine.textContent = t(
        "Answers here come from this site's own pages. A small AI can talk you through them. It downloads to this device only.",
      );
    }
    if (restrictionsLink) restrictionsLink.textContent = t("use restrictions");
    if (offerButton && !offerBusy) offerButton.textContent = offerLabel();
  };
  paintStrings();
  subscribe(paintStrings);

  // ── footer, gear, launcher ─────────────────────────────────────────────────────────────────
  /**
   * "Clear memory", and it means it (`embed/src/clear.ts`).
   *
   * The transcript goes from the screen AND from the park, so a reload does not bring the visitor's
   * own questions back; the loader clears the index, the knowledge cache and the local brain's
   * folder and answers what it cleared; and the subline drops to the count it now has, which is
   * zero until the idle crawl starts again.
   */
  const clearAll = (after?: string): Promise<void> => {
    clear.disabled = true;
    // A round in flight is part of the conversation being cleared: the overlay comes down, the bubble
    // goes, and nothing half-written is posted.
    pick?.stop();
    pick = null;
    stopRun?.();
    return deps
      .clearMemory()
      .then(async (cleared) => {
        // The turn just stopped writes its last line first, or it would be the first line of the new conversation.
        for (let i = 0; busy && i < 40; i++) await new Promise((r) => setTimeout(r, 50));
        transcript.length = 0;
        // A line waiting on Retry was part of the conversation too: going back online must not send it.
        unsent.length = 0;
        chatted = false;
        lastQuestion = "";
        body.replaceChildren();
        // The panel's own scratch files go with everything else; nothing here outlives the press.
        fs.reset();
        warning = null;
        paintSub();
        // THE CHAT RESTARTS (2026-09-27): one line saying what went, then the intro exactly as a first
        // open draws it. The line is NOT remembered, so the transcript is empty again — which is what
        // lets the chips, the history and the banner treat this as the empty panel it now is.
        say("status", after ?? clearedLine(cleared), false);
        drawIntro();
      })
      .finally(() => {
        clear.disabled = false;
      });
  };
  clear.addEventListener("click", () => void clearAll());
  /**
   * "FORGET ME ON THIS DEVICE": the worker is told first, while this browser
   * can still sign for itself, then the browser drops its key and device, and everything "Clear memory"
   * clears goes too. The next visit is a new visitor; the requests come back by email.
   */
  const forgetAll = async (said: string): Promise<void> => {
    await deps.forgetMe?.().catch(() => false);
    await clearAll(said);
    strip.hidden = true;
    strip.replaceChildren();
  };

  /**
   * The owner's setup is a MODAL over the panel, not a screen inside it.
   *
   */
  let setup: SetupHandle | null = null;
  /** One press at a time: the module is one request, and a second press must not start a second. */
  let opening = false;
  const setupHost = el("div");
  wrap.append(setupHost);
  /**
   * THE WIZARD IS A MODULE, fetched here (`panel/setup-seam.ts`). Everything above this line is in
   * `e.js` and costs a visitor nothing; the owner's flow costs one request, the first time the gear
   * is pressed, on the press itself. While it comes there is a line in the transcript, and if it
   * never comes that line becomes a sentence saying so — never a gear that does nothing.
   */
  const openSetup = async (): Promise<void> => {
    if (setup) {
      setup.open();
      return;
    }
    if (opening) return;
    opening = true;
    const loading = say("status", setupLoading(), false);
    const mod = await loadSetupModule(deps.productHost, (message) => rewrite(loading, message));
    opening = false;
    // The failure sentence is already the loading row's text; leave it where the owner can read it.
    if (!mod) return;
    loading.remove();
    setup = mod.renderSetup(setupHost, {
      origin: deps.origin,
      ref: deps.ref,
      productHost: deps.productHost,
      fetchImpl: deps.fetchImpl,
      // THE SETTINGS IN FORCE ARE THE STARTING ANSWERS. Without this the wizard opened blank and
      // "Done" wrote a document that erased everything the owner had (QA pass, 2026-09-11).
      config: liveConfig,
      carrier: deps.carrier,
      // Only on Done. While the owner walks the screens the live panel keeps wearing what it wore.
      onApply: (next) => {
        liveConfig = next;
        deps.applyConfig(next);
        relabel(next);
        unset = false;
      },
      ...(deps.admin ? { admin: deps.admin } : {}),
      // The notes the carriers produced (a rejected site file, a clamped field) are the owner's
      // business, and the review step is where an owner is reading about their settings.
      ...(deps.notes.length ? { notes: deps.notes } : {}),
      localAi: {
        sizeMb: deps.localAi.sizeMb,
        model: deps.localAi.model,
        ...(deps.localAi.blocked ? { blocked: deps.localAi.blocked } : {}),
        ...(deps.localAi.note ? { note: deps.localAi.note } : {}),
        ...(deps.localAi.footprint ? { footprint: deps.localAi.footprint } : {}),
      },
      linkPub: liveConfig.linkPub ?? "",
      onClose: () => {
        // Keep editing / Discard put the panel back exactly as it was, because it never left:
        // `relabel` is called here so a half-applied state from any future path cannot survive.
        relabel(liveConfig);
        input.focus();
      },
      // THE WIZARD IS ANOTHER BUNDLE (`m/setup.js`) and therefore another copy of `src/i18n/i18n.ts`
      // with an empty table of its own. Hand it the one this panel is already speaking rather than
      // making it fetch the same file a second time.
      language: currentLanguage(),
      translations: translations(),
    });
    setup.open();
  };
  gear.addEventListener("click", () => void openSetup());

  /**
   * The setup, applied: the name and the line a visitor reads, and the face they see.
   *
   * The face is redrawn from the NEW settings rather than left alone, because "Looks" is a wizard
   * screen like any other and an owner who changes the family and presses Done has to see it — the
   * gear opens on the settings in force, so a panel still wearing the old face would then be the
   * thing the next wizard reads back.
   */
  const relabel = (next: SiteConfig): void => {
    paintSub();
    // Not while the pill is saying "Click anything on the page": the wizard can only be reached from an
    // open panel, but `relabel` is also called on Discard and on close, and a hint overwritten by a
    // label would leave a visitor in pick mode with nothing telling them how to get out.
    paintName(next);
    face.set(next.appearance.avatar);
    launcherFace.set(next.appearance.avatar);
    wearChrome(next);
    armNudge();
    drawFace(busy);
  };

  /**
   * THE FIRST OPEN, HELD UNTIL IT IS READY (2026-10-15). The skeleton and a composer that says it is connecting,
   * then everything that arrived meanwhile (the banner, the presence row, the history, the chips, the tools, the
   * brain) appears in ONE frame. When the gate has already settled (the loader's prefetch got there first) this
   * runs inside the same task as the open, and the skeleton is never painted at all.
   *
   * THE BOX IS OPEN FROM THE FIRST MOMENT (2026-12-25): it was disabled until the gate settled, which dropped every
   * letter typed meanwhile, gave the keys to the page behind (a disabled field loses the focus) and closed a phone's
   * keyboard as it was coming up. What is typed stays; what is sent is drawn at once and goes when the chat is ready.
   */
  let firstOpen: Promise<void> | null = null;
  const reveal = (): void => {
    panel.removeAttribute("data-loading");
    panel.removeAttribute("aria-busy");
  };
  const hold = (gate: Promise<unknown>): void => {
    panel.setAttribute("data-loading", "");
    panel.setAttribute("aria-busy", "true");
    paintAsk();
    firstOpen = Promise.race([gate.catch(() => undefined), new Promise((r) => setTimeout(r, READY_MS))]).then(() => {
      loaded = true;
      reveal();
      paintAsk();
      down(1);
    });
  };

  const setOpen = (next: boolean): void => {
    // A page the owner hid the widget on has no way IN, and that includes the parked open state of a
    // previous page and a trigger's `then.open`. See `hiddenHere`.
    if (next && hiddenHere) return;
    const changed = next !== open;
    // Whoever closed it from inside is put back on what opens it (2026-12-25), not at the top of the page.
    const inside = !next && panel.contains(deps.shadow.activeElement);
    open = next;
    panel.dataset.open = next ? "1" : "0";
    launcher.style.display = next ? "none" : "";
    if (inside) launcher.focus({ preventScroll: true });
    if (!next) delete panel.dataset.still;
    park(deps.ref, { open: next, transcript });
    if (next) {
      // Opening IS reading: the dot goes, and so does the invitation to open the thing that is open.
      delete launcher.dataset.reply;
      nameLauncher();
      dismissNudge();
      if (!restoring || restoring.typing !== false) input.focus();
      // A parked conversation was drawn while the panel was shut, where nothing can be scrolled: this is
      // where it lands on its LAST line rather than its first (`panel/stick.ts`).
      down(1);
      // The chat's extras, on the first open and never before (`panel/chat-seam.ts`). Until they land
      // the panel is the plain one: an outline for a guide, "Thinking…" for a tool's line, no cards.
      if (!chatAsked) {
        chatAsked = true;
        const mounted = loadChatModule(deps.productHost).then((mod) => {
          chatDead = !mod;
          chat =
            mod?.mountChat({
              wrap,
              panel,
              body,
              page: deps.page,
              setOpen,
              isOpen: () => open,
              down,
              face: (host) =>
                mountFace(host, liveConfig.appearance.avatar, { size: 30, paper: "var(--mini-void)", productHost: deps.productHost }),
              language: currentLanguage,
              translations,
              connection: () => conn,
              markdown: (fn) => {
                render = fn;
                for (const row of body.querySelectorAll<HTMLElement>(".mini-row")) {
                  const said = textOf.get(row);
                  if (said !== undefined && row.querySelector(".mini-md")) setText(row, said);
                }
              },
            }) ?? null;
          if (open) chat?.opened();
        });
        if (!loaded) hold(Promise.all([mounted, deps.ready?.()]));
      }
    }
    if (changed) chat?.[next ? "opened" : "closed"]();
    // Opening is what ends a `notify` and buys the beat and a half of double-take; closing is just a
    // person doing something, which wakes a sleeping face and starts the ninety seconds again.
    if (changed) noteMood(next ? "opened" : "input");
    if (changed) deps.onOpenChange?.(next);
  };
  launcher.addEventListener("click", () => setOpen(true));
  close.addEventListener("click", () => setOpen(false));
  // Escape closes the chat from the chat itself; on a screen over it the visitor module takes it first
  // (capture) and goes back one level, so it never reaches here while a screen is open.
  deps.shadow.addEventListener("keydown", (e) => {
    if ((e as KeyboardEvent).key === "Escape" && sheet.hidden) setOpen(false);
  });
  /**
   * A KEY PRESSED IN THE CHAT IS THE CHAT'S (2026-12-25). From outside a closed shadow root it looks like a key pressed
   * on a plain div, so a page with one-letter shortcuts took it for its own: "Can I speak with a person" arrived as
   * "Can I sea with a erson". ⌘ and Ctrl combinations still reach the page (nobody types with them; Ctrl with Alt is
   * AltGr, which people do). On the root, so everything inside has heard the key first.
   */
  for (const type of ["keydown", "keypress", "keyup"]) {
    deps.shadow.addEventListener(type, (e) => {
      const key = e as KeyboardEvent;
      if (!((key.metaKey || key.ctrlKey) && !key.altKey)) key.stopPropagation();
    });
  }
  window.addEventListener("click", () => deps.page.clearHighlights(), { capture: true });

  // Resume after a navigation the panel itself asked for.
  const parked = readParked(deps.ref);
  const restore = (from: ParkedState): void => {
    redrawn.length = 0;
    for (const line of from.transcript) {
      const node = say(line.who, line.text, false);
      if (line.who === "them") redrawn.push([line.text, node]);
    }
    redrawnAt = Date.now();
    if (from.reply && !from.open) {
      launcher.dataset.reply = "1";
      nameLauncher();
    }
    transcript.push(...from.transcript);
    if (from.draft && !input.value) {
      input.value = from.draft;
      fit();
    }
    restoring = from;
    if (from.open) {
      panel.dataset.still = "";
      setOpen(true);
    }
    restoring = null;
  };
  // The intro first, the same function a clear calls (`drawIntro`). On a site with no settings yet the
  // owner is the first person to open the panel, and its "No settings found" row is THE ONE ROW
  // THAT IS REPAINTED: written at build time, before `/i18n/<code>.json` has landed on a first visit, and
  // the first sentence the owner of a brand-new site ever reads. Every other row in the transcript was
  // said by a person or by a model and is left exactly as it was said.
  drawIntro(parked);
  if (parked) restore(parked);
  /**
   * THE PAGE GOES (2026-12-25), by any link, the address bar or a reload, not only by the agent's own hand
   * (`leaving`). What was typed goes along, and a question still being answered is answered on the next page.
   */
  window.addEventListener("pagehide", () => {
    if (left) return;
    park(deps.ref, { open, transcript, draft: input.value, typing: deps.shadow.activeElement === input, reply: !!launcher.dataset.reply });
    if (!busy) return;
    left = true;
    setTimeout(() => (left = false), 5000);
    leaveResume(deps.ref, { at: Date.now(), url: "", question: lastQuestion });
  });
  // AND COMES BACK AS IT WAS (the browser's back-forward cache): this page slept while the conversation went on
  // elsewhere in the tab, so what was said since is drawn, and nothing here overwrites it.
  window.addEventListener("pageshow", async (e) => {
    if (!e.persisted) return;
    const now = readParked(deps.ref);
    // A turn that slept with the page ends first, while `left` still keeps it from writing over the park.
    stopRun?.();
    while (busy) await new Promise((r) => setTimeout(r, 50));
    left = false;
    if (!now || JSON.stringify(now.transcript) === JSON.stringify(transcript)) return;
    transcript.length = 0;
    body.replaceChildren();
    drawIntro(now);
    restore(now);
    if (!now.open && open) setOpen(false);
  });

  /**
   * AND THE TURN THAT LOAD CUT (`panel/resume.ts`): taken once, whatever happens next. On a page the
   * owner hid the widget on it is dropped, like every other way in. The continuation is HIDDEN: it goes
   * to the brain through `answerWithBrain` alone, so there is no visitor bubble, no `onChat("visitor")`
   * and no visitor line in the parked transcript; only the agent's answer is drawn and remembered.
   */
  const resume = takeResume(deps.ref, location.pathname);
  if (resume && !hiddenHere) {
    // Closed by the visitor before they went on: it stays closed, and the answer waits inside.
    if (resume.url) setOpen(true);
    lastQuestion = resume.question;
    void carryOn({
      settled: deps.settled?.() ?? Promise.resolve(),
      held: () => heldForConnection(conn),
      can: () => !!brain && !busy && !hiddenHere && !deps.answerBlocked?.(),
      run: async () => {
        const active = brain!;
        busy = true;
        paintSend();
        try {
          const failed = await answerWithBrain("", active, () => active.resume(resume.question, location.pathname, transcriptFor(1500).text, !resume.url));
          const mine = [...body.querySelectorAll<HTMLElement>(".mini-row.me")].pop();
          if (failed && mine && !left) keepUnsent(mine, resume.question, null, failed);
        } finally {
          busy = false;
          paintSend();
          park(deps.ref, { open, transcript });
        }
      },
    });
  }

  return {
    open: () => setOpen(true),
    close: () => setOpen(false),
    toggle: () => setOpen(!open),
    isOpen: () => open,
    confirm: confirmAsk,
    settled: (ok) => settleAsk(ok),
    ownerMessage,
    /**
     * A rule's own line, said as the agent (`journey/triggers.ts`).
     *
     * The panel OPENS for it, because a sentence nobody can see is not a greeting — a rule that only
     * says something is still a rule that wants to be read, and `then.open` is for the rule that wants
     * the panel open and has nothing to say. `say` reports it to the journey on its own way through.
     */
    agentSay: (text) => {
      const words = text.trim();
      if (!words) return;
      setOpen(true);
      say("them", words);
      park(deps.ref, { open: true, transcript });
    },
    /**
     * The rule's mood, through the reducer.
     *
     */
    setTriggerMood: (wanted) => {
      noteMood("trigger", {
        ...(isExpression(wanted.expression) ? { expression: wanted.expression } : {}),
        ...(isMotion(wanted.motion) ? { motion: wanted.motion } : {}),
        ...(typeof wanted.forMs === "number" ? { forMs: wanted.forMs } : {}),
      });
    },
    /**
     * THE CONNECTION, DRAWN BY THE PANEL (`registry/connection.ts`): its presence is what tells the loader
     * not to write a failure into the transcript. The line and Retry are `m/chat.js` (`chat/connection-view.ts`);
     * `e.js` keeps the held send in `ask` and, for a module that never loaded, the failure as a line.
     */
    connection: (c) => {
      conn = c;
      c.subscribe(paintAsk);
      sayFailureWithoutRow(c, () => chatDead, (text) => void say("status", text));
    },
    leaving: (url) => {
      // From here this page only unloads: nothing on it rewrites the park. A load that never comes (the
      // site asked "leave this page?" and the visitor stayed) gives the page its turn back.
      left = true;
      setTimeout(() => (left = false), 5000);
      const said = live && textOf.get(live);
      park(deps.ref, { open: true, transcript: said ? [...transcript, { who: "them", text: said }] : transcript, draft: input.value });
      // Only a MODEL turn is carried on: the site search has nothing in flight to continue.
      if (busy && brain) leaveResume(deps.ref, { at: Date.now(), url, question: lastQuestion });
    },
    repaint: paintStrings,
    hasChatted: () => chatted,
    setHiddenHere: (hidden) => {
      if (hidden === hiddenHere) return;
      hiddenHere = hidden;
      if (hidden) {
        if (open) setOpen(false);
        launcher.remove();
        clearTimeout(nudgeTimer);
        nudge.hidden = true;
      } else {
        if (!launcher.isConnected) wrap.append(launcher);
        armNudge();
      }
    },
    awaitStarters: (pending) => {
      if (transcript.length || starterBox || body.querySelector("[data-history]")) return;
      const places = el("div", { className: "mini-starters mini-skel-chips" }, [el("span"), el("span"), el("span")]);
      places.setAttribute("aria-hidden", "true");
      body.append(places);
      // The chips are drawn by the same answer, in the same task, so no frame shows both or neither.
      void pending.finally(() => places.remove());
    },
    setStarters: (questions) => {
      const list = questions.filter((q) => typeof q === "string" && q.trim()).slice(0, 3);
      if (transcript.length || body.querySelector("[data-history]")) return;
      const same = starterBox && [...starterBox.children].map((c) => c.textContent).join("\n") === list.join("\n");
      if (same) return;
      starterBox?.remove();
      starterBox = null;
      // "None for this page" is also what a clear on this page should draw again.
      starterList = list;
      if (list.length) drawStarters(list);
    },
    useBrain: (next, note) => {
      const local = next !== null && next === brain;
      brain = next;
      // …and on a device nothing fits there is nothing to offer: "No local brain fits an iPhone's memory" is not
      // something to tell the visitor of a bakery whose own agent is answering (2026-12-25).
      if (next && !local && !offerBusy && (deps.localAi.blocked || !deps.config.tools?.localAi)) {
        offerCard?.remove();
        offerCard = offerBox = null;
      }
      if (next && !local && offerBox && !offerBusy) {
        offerBox.classList.add("is-alt");
        offerLine?.remove();
        offerLine = null;
      }
      paintAsk();
      if (note) {
        told = true;
        say("status", note);
      }
    },
    ownerPresence: (info) => {
      ownerOnline = info.online;
      if (info.retentionHours !== undefined) retentionHours = info.retentionHours;
      paintPresence();
      // Presence is HALF of trigger (a): a message may already be waiting when the card finally says
      // the owner is away, and that is the moment to ask rather than the moment the message went out.
      maybeLead();
    },
    ownerMessageSent: () => {
      // A lead went out: one wink, and it is over. The quietest possible "got it".
      noteMood("lead-sent");
      waitingSince = Date.now();
      if (leadTimer) clearTimeout(leadTimer);
      // ONE TIMER PER SENT MESSAGE. A second message replaces the first one's timer rather than adding
      // to it: the visitor is waiting for a reply, not for each of them separately.
      leadTimer = setTimeout(() => {
        leadTimer = undefined;
        maybeLead();
      }, LEAD_WAIT_MS);
      // Trigger (a), straight after the confirm: an owner already known to be away is not going to
      // become available inside the three minutes, so there is nothing to wait for.
      maybeLead();
    },
    transcriptFor,
    transcript,
    crawlProgress,
    siteWarning: (text) => {
      warning = text;
      paintSub();
      // The owner's notes are what the wizard's review reads back, and this is the owner's problem
      // to fix. Added once: a re-crawl that fails the same way must not grow the list.
      if (text && !deps.notes.includes(text)) deps.notes.push(text);
    },
    /**
     * The runtime's events, while a turn is in flight: text streams into the waiting bubble.
     *
     * The bubble's words are read back from `textOf` rather than from the DOM, because the DOM now
     * holds RENDERED markdown — asking an element what its text is would hand back the rendering,
     * and appending the next token to that would slowly turn the answer into its own output.
     */
    onAgentEvent: (event) => {
      // THE FACE FOLLOWS THE TURN, whether or not there is a bubble to write into: a tool is work, the
      // first token is the answer arriving, an error outranks both. Read BEFORE the `live` guard,
      // because a run whose bubble has already been settled is still a run the face is having.
      if (event.type === "tool_started") noteMood("tool-running");
      else if (event.type === "agent_delta" || event.type === "agent_message") noteMood("answering");
      else if (event.type === "error") noteMood("error");
      // The filing the visitor said yes to, ended: a refusal is a sentence where an answer is a JSON object. (The
      // message to the owner says so itself, through the outbox: `settled`.)
      if (sending && (event.type === "tool_completed" || event.type === "tool_failed") && event.name !== "send_to_owner")
        settleAsk(filedWell(event), true);
      if (!live) return;
      if (event.type === "error") errored = true;
      const soFar = textOf.get(live) ?? "";
      if (event.type === "agent_message") rewrite(live, event.text);
      const streaming = event as { type: string; delta?: unknown; text?: unknown };
      if (streaming.type === "agent_delta") {
        const piece = typeof streaming.delta === "string" ? streaming.delta : typeof streaming.text === "string" ? streaming.text : "";
        rewrite(live, soFar + piece);
      }
      chat?.event(event, live);
    },
    visitorSurface: () => ({
      shadow: deps.shadow,
      strip,
      headerExtra,
      tools,
      sheet,
      composer: form,
      logo,
      identity: (h, font) => paintIdentity(h, font),
      business: (name) => {
        const next = name.trim().slice(0, 64);
        if (!next || next === businessName) return;
        businessName = next;
        try {
          sessionStorage.setItem(nameKey, next);
        } catch {
          // No storage: the name is read again on the next page.
        }
        paintName();
      },
      closePanel: () => setOpen(false),
      clearMemory: () => clearAll(),
      forgetMe: (said) => forgetAll(said),
      attach: (next) => {
        picture = next;
      },
      empty: () => transcript.length === 0,
      history: (lines) => {
        // ABOVE everything already there (the local-AI offer, a status line), oldest first, and the
        // owner's starter chips go: this is a conversation resuming, not a panel waiting for a first word.
        if (!lines.length) return;
        starterBox?.remove();
        starterBox = null;
        // After the history already drawn (a cached copy first, then what the door added since).
        const drawn = body.querySelectorAll("[data-history]");
        const first = drawn.length ? drawn[drawn.length - 1]!.nextSibling : body.firstChild;
        for (const line of lines) {
          let node: HTMLElement;
          if (line.who === "team") {
            node = el("div", { className: "mini-row owner" }, [el("b", { textContent: t("From the site owner") }), el("div", { className: "mini-md" })]);
          } else {
            node = el("div", { className: `mini-row ${line.who === "visitor" ? "me" : "them"}` });
            if (line.who !== "visitor") node.append(el("div", { className: "mini-md" }));
          }
          node.dataset.history = line.id || "1";
          setText(node, line.text);
          textOf.set(node, line.text);
          pics(node, line.attachments);
          body.insertBefore(node, first);
        }
        down();
      },
      starters: (questions) => {
        const list = questions.filter((q) => typeof q === "string" && q.trim()).slice(0, 3);
        if (!list.length || starterBox || transcript.length || body.querySelector("[data-history]")) return;
        drawStarters(list);
      },
      note: (text) => void say("status", text),
      link: (text, href, label) => {
        const node = say("status", text);
        if (/^https:\/\//.test(href)) {
          node.append(" ", el("a", { href, target: "_blank", rel: "noopener noreferrer", className: "mini-paylink", textContent: label }));
          transcript.push({ who: "status", text: `${label}: ${href}` });
        }
        down();
      },
      card: (node, text) => {
        starterBox?.remove();
        starterBox = null;
        body.append(node);
        // A card with nothing to remember (a report being written, `report/card.ts`) leaves no bare line on the next page.
        if (text) transcript.push({ who: "status", text });
        down();
      },
      ask: (text) => void ask(text),
      open: () => setOpen(true),
    }),
  };
}

/** The sponsor-footer slot: the provider's `footer` is shown, never fed back to a model. */
export function setSponsorFooter(shadow: ShadowRoot, text: string): void {
  const slot = shadow.querySelector(".mini-sponsor");
  if (slot) slot.textContent = text.slice(0, 120);
}
