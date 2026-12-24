/**
 * THE JOURNEY — what a visitor did on this website, as a ring of at most two hundred small records.
 *
 * IT RUNS AT LEVEL 0 AND MAKES NO CALL. That is the first thing to know about this file and the reason
 * it is in `e.js` rather than in a module: the buffer is what the TRIGGER EVALUATOR reads on every
 * event, and triggers are a feature of a site with no registry, no account and no telemetry. Sending
 * any of it anywhere is `capabilities.telemetry`, a second decision, a lazy module
 * (`m/telemetry.js`) and a consent gate — none of which is here.
 *
 * ── WHAT IS RECORDED, AND THE THREE THINGS THAT NEVER ARE ─────────────────────────────────────────
 *
 * `page` (the PATHNAME, always — `strip` takes the query and the hash off at CAPTURE, not on the way
 * out, so a session id in a query string is not in this browser's memory for even one tick), `click`
 * (a role and a short label, and only from things a person presses), `scroll` (four milestones, once
 * each per page), `resize`, `hidden`/`visible`, `error`/`warn` (`journey/errors.ts`) and `chat` (the
 * panel's own conversation, which is the half of the timeline the owner already had).
 *
 * NEVER: anything a person typed into the page (`clickTarget` refuses an input, a textarea, a select
 * and anything `contenteditable`, and refuses ANY element inside a form that has a password field in
 * it — a login form's "Sign in" button is a button, and a record of pressing it beside a record of the
 * page it was on is a record of somebody signing in); never a query string or a fragment; never a
 * cookie, a storage key or a header. `capabilities.documents` is not involved and neither is the disk:
 * the ring is in memory and dies with the page, and the twenty page entries that survive a navigation
 * are in `sessionStorage`, which dies with the TAB.
 *
 * ── THE SESSION ───────────────────────────────────────────────────────────────────────────────────
 *
 * One id per TAB, minted once into `sessionStorage` under a key namespaced by the app ref, so two
 * sites' widgets on one origin do not share a session and a new tab is a new visit. `startedAt` is
 * minted with it, and every event's `t` is milliseconds since THAT — which is what makes a `t` still
 * mean something after three navigations, and what lets the owner read the whole visit as one clock.
 *
 * ── AND ONE FLAG IN `localStorage`, WHICH IS EVERYTHING THIS FILE EVER WRITES OUTSIDE THE TAB ──────
 *
 * `returning` (a trigger condition) needs one bit: has this browser ever had a DIFFERENT session on
 * this origin? So the FIRST session's id is written once and compared afterwards. No timestamps, no
 * counts, no pages, no visits — one opaque id that is already in `sessionStorage` beside it, and the
 * panel's "Clear memory" takes it with everything else.
 */

import { labelOf, roleOf, type ElementLike } from "../feedback/read.js";

/** The nine kinds of the wire (§ telemetry), and the whole vocabulary of a journey. */
export type JourneyKind =
  | "page"
  | "click"
  | "scroll"
  | "resize"
  | "error"
  | "warn"
  | "chat"
  | "hidden"
  | "visible"
  // THE THREE FAILURES A CONSOLE HOOK CANNOT SEE (2026-09-25, `errors.ts`): a resource that did not load,
  // a request that answered 4xx/5xx or never answered, and something the site's own security policy
  // blocked. Faults like `error`, folded by hash the same way, never carrying a query, a body or a header.
  | "resource"
  | "request"
  | "csp";

/** The kinds a fault is: folded by hash per page load, counted, and read by the agent and the owner. */
export const FAULT_KINDS: readonly JourneyKind[] = ["error", "warn", "resource", "request", "csp"];
/** The three the wire learned on 2026-09-25; a worker that predates them refuses a batch carrying one. */
export const EXTENDED_FAULT_KINDS: readonly JourneyKind[] = ["resource", "request", "csp"];
export const isFault = (k: JourneyKind): boolean => FAULT_KINDS.includes(k);
/**
 * Distinct NEW-KIND faults kept per page load. A page with four hundred broken thumbnails is one line
 * per URL shape until here, and then nothing more: the ring is two hundred slots and the visitor's clicks
 * must still fit in it.
 */
export const EXTENDED_FAULTS_PER_PAGE = 40;

/** The four milestones, once each per page. A fifth would be noise and a third would miss the fold. */
export type ScrollDepth = 25 | 50 | 75 | 100;

/**
 * One record. Every field is optional but `t` and `k`, because the wire is one array of one shape and
 * a second shape would be a second validator on the worker.
 */
export interface JourneyEvent {
  /** Milliseconds since the SESSION started, not since this page load. */
  t: number;
  k: JourneyKind;
  /** `page`: the pathname. Never a query, never a fragment. */
  path?: string;
  /** `click`: a cheap handle — `#id` where there is one, else the tag. See `cheapSelector`. */
  sel?: string;
  /** `click`: one of `feedback/read.ts`'s six, as the machine word. */
  role?: string;
  /** `click`: the words a person would name it by, ≤ `CLICK_TEXT_MAX`. `chat`: what was said. */
  text?: string;
  depth?: ScrollDepth;
  w?: number;
  h?: number;
  /** `error`/`warn`: the scrubbed message with up to three stack frames folded into its tail. */
  msg?: string;
  src?: string;
  line?: number;
  hash?: string;
  who?: "visitor" | "agent";
  /** `resource`: the element that failed to load, lower-case (`img`, `script`, `link`, …). */
  tag?: string;
  /** `resource`, `request`, `csp`: origin + path, never a query, a fragment or credentials. */
  url?: string;
  /** `request`: the method, where it is known (a wrapped `fetch`/XHR knows it; resource timing does not). */
  method?: string;
  /** `request`: the HTTP status, or 0 for a request that never got an answer. */
  status?: number;
  /** `request`: how long it took, whole milliseconds. */
  dur?: number;
  /** `csp`: the directive that blocked it (`script-src-elem`, `img-src`, …). */
  dir?: string;
  /**
   * `error`: true when the PAGE DID NOT CATCH IT — `window.onerror` or `unhandledrejection` — and absent on a
   * `console.error` line. The one thing that lets the reassurance and the team's email
   * tell a script that broke from a developer's log line. Never on a `warn`.
   */
  uncaught?: true;
  /**
   * `error`/`warn`: how many times this hash happened on this page load.
   *
   * NOT IN THE WIRE'S OWN LIST, and sent anyway for the same reason `element` was on 2026-09-12: the
   * route ignores fields it does not know, and an owner reading "this threw 40 times" is reading a
   * different fact from "this threw". Only the FIRST occurrence is ever recorded, so the count on the
   * copy the server holds is the count as it stood when it shipped; the copy the AGENT reads is the
   * live one, and that is the copy that matters for "why is checkout broken?".
   */
  count?: number;
}

/** The ring. Two hundred is what a long visit to a busy page produces in a few minutes. */
export const JOURNEY_MAX = 200;
/** How many `page` entries cross a navigation. Twenty pages is a visit anyone would call a journey. */
export const JOURNEY_CARRY = 20;
/** A click label is a handle, not a copy of the page. The wire's own `text ≤ 40` for a non-chat event. */
export const CLICK_TEXT_MAX = 40;
/** `chat` is the exception the wire makes, because a question is not a label. */
export const CHAT_TEXT_MAX = 500;

/** What the buffer keeps in `sessionStorage`, and the whole of it. */
interface CarriedSession {
  sid: string;
  startedAt: number;
  pages: JourneyEvent[];
}

/** `[A-Za-z0-9_-]{1,40}` is the wire's rule; sixteen random bytes of base64url is twenty-two of them. */
export function newSessionId(random: (n: number) => Uint8Array): string {
  const bytes = random(16);
  let bin = "";
  for (const b of bytes) bin += String.fromCharCode(b);
  const b64 = typeof btoa === "function" ? btoa(bin) : Buffer.from(bin, "binary").toString("base64");
  return b64.replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

/** A session id somebody else wrote, re-typed. Anything that is not the wire's shape is not one. */
export const isSessionId = (v: unknown): v is string =>
  typeof v === "string" && v.length > 0 && v.length <= 40 && /^[A-Za-z0-9_-]+$/.test(v);

/**
 * THE PATHNAME, AND NOTHING ELSE — the single most important line in this file.
 *
 * A query string is where a site puts a search somebody typed, a session token, an email in an unsubscribe
 * link and the whole of an OAuth exchange; a fragment is where a single-page app puts its route and
 * where a password-reset flow occasionally puts its code. None of that is "which page were they on",
 * and the only way to be sure none of it is ever recorded is to take it off where the value is READ
 * rather than where it is sent. A record with no query cannot leak one from anywhere later.
 *
 * It takes a whole URL or a bare path, and answers a path that always starts with `/`.
 */
export function strip(hrefOrPath: string): string {
  const cut = hrefOrPath.split("#")[0]!.split("?")[0]!;
  const scheme = /^[a-z][a-z0-9+.-]*:\/\//i.exec(cut);
  if (!scheme) return cut.startsWith("/") ? cut : `/${cut}`;
  const afterHost = cut.slice(scheme[0].length);
  const slash = afterHost.indexOf("/");
  return slash === -1 ? "/" : afterHost.slice(slash);
}

/**
 * A HANDLE FOR A CLICK — `#buy-now` where the page gave the thing an id, and its tag where it did not.
 *
 * DELIBERATELY NOT `cssPathFor`. That builder tests a selector for uniqueness at every one of six
 * ancestor lengths, which is a `querySelectorAll` per level, and it lives in `m/feedback.js` because a
 * site with the pointer turned off must not download it. A journey is a hundred clicks a visit at level
 * 0; `#id` is what an owner writing a `clickSel` trigger would type anyway, and a bare tag is an honest
 * "this page gave me nothing to call it by". The full path is what the POINTER produces, on the one
 * element a person deliberately chose.
 */
export function cheapSelector(el: ElementLike): string {
  const id = (el.getAttribute("id") ?? "").trim();
  if (id && /^[A-Za-z_][\w-]*$/.test(id)) return `#${id}`;
  return el.tagName.toLowerCase();
}

/** The DOM view `clickTarget` needs on top of `ElementLike` — what a real `Element` already has. */
export interface ClickableLike extends ElementLike {
  closest?(selector: string): ClickableLike | null;
  querySelector?(selector: string): unknown;
  isContentEditable?: boolean;
}

/** Tags whose words are, or may become, something a person typed. Never a source of a label. */
const TYPED_TAGS = new Set(["input", "textarea", "select", "option"]);

/**
 * WHAT WAS CLICKED, IF IT IS A THING A PERSON PRESSES — and `null` for everything else.
 *
 * Only four kinds count: a `<button>`, a link with an `href`, a `<summary>`, and anything a page gave a
 * pressable ARIA role (`button`, `link`, `menuitem`, `tab`, `option`). Clicking a paragraph is not an
 * act, and a record of every click on a page is a heatmap nobody asked for.
 *
 * THE PASSWORD RULE. An element inside a `<form>` that contains a password field is refused outright,
 * whatever it is — "Sign in" is a button and a record of pressing it, at a time, on a path, is a record
 * of somebody signing in. It is cheap (`closest("form")` then one `querySelector`) and it is the one
 * rule in the buffer that is about a page's MEANING rather than its shape.
 *
 * `<input type="submit">` is a button by `roleOf`, and its label is its `value`, which the page's own
 * author wrote. It is allowed, and the typed-tag rule above still stops a label ever coming off a text
 * field.
 */
export function clickTarget(
  start: ClickableLike | null,
  depth = 4,
): { role: string; text: string; sel: string; el: ClickableLike } | null {
  let el: ClickableLike | null = start;
  for (let i = 0; el && i <= depth; i++) {
    if (el.isContentEditable) return null;
    const tag = el.tagName.toLowerCase();
    const role = roleOf(el);
    const explicit = (el.getAttribute("role") ?? "").trim().toLowerCase();
    const pressable =
      tag === "button" ||
      tag === "summary" ||
      (tag === "a" && el.getAttribute("href") !== null) ||
      explicit === "button" ||
      explicit === "link" ||
      explicit === "menuitem" ||
      explicit === "tab" ||
      explicit === "option" ||
      (tag === "input" && role === "button");
    if (pressable && !TYPED_TAGS.has(tag) && !insidePasswordForm(el)) {
      return { role, text: labelOf(el).slice(0, CLICK_TEXT_MAX), sel: cheapSelector(el), el };
    }
    if (pressable) return null;
    el = el.parentElement as ClickableLike | null;
  }
  return null;
}

/** `closest("form")`, then one look for a password field in it. Absent APIs mean "cannot tell" ⇒ no. */
function insidePasswordForm(el: ClickableLike): boolean {
  const form = el.closest?.("form") ?? null;
  if (!form) return false;
  return !!form.querySelector?.('input[type="password"]');
}

/** The tiny slice of `Storage` this file uses, so a test hands over a `Map` and not a browser. */
export interface JourneyStorage {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
}

export interface JourneyOptions {
  /** The app ref: the key namespace, so two widgets on one origin are two sessions. */
  ref: string;
  /** `sessionStorage`, or null where a browser refuses it — then nothing crosses a navigation. */
  session?: JourneyStorage | null;
  /** `localStorage`, or null. One key, one opaque id: see the header. */
  local?: JourneyStorage | null;
  now?: () => number;
  random?: (n: number) => Uint8Array;
  max?: number;
  carry?: number;
  /** Called after every record — the trigger runner and the telemetry batcher both listen. */
  onEvent?: (event: JourneyEvent) => void;
}

export interface Journey {
  sessionId(): string;
  /** Unix ms. The wire wants it as an ISO string; `new Date(startedAt()).toISOString()` is that. */
  startedAt(): number;
  /** True when this browser has had a DIFFERENT session on this origin before (`returning`). */
  returning(): boolean;
  /** Milliseconds since the session started — what an event's `t` is. */
  at(): number;
  /** Record one. Returns what was stored, or null when it was folded into an earlier one. */
  record(event: Omit<JourneyEvent, "t"> & { t?: number }): JourneyEvent | null;
  /** The carried page entries and this load's ring, oldest first. */
  events(): JourneyEvent[];
  /** This page load's ring alone — what the trigger evaluator reads. */
  page(): JourneyEvent[];
  /** An error already seen on this page load, by hash — `errors.ts` asks before it records. */
  seenError(hash: string): JourneyEvent | null;
  /** Forget everything, in memory and in both storages. The panel's "Clear memory" calls it. */
  forget(): void;
}

const SESSION_KEY = (ref: string): string => `00j:${ref}`;
const RETURN_KEY = (ref: string): string => `00j:${ref}:first`;

const readCarried = (storage: JourneyStorage | null, key: string): CarriedSession | null => {
  try {
    const raw = storage?.getItem(key);
    if (!raw) return null;
    const parsed: unknown = JSON.parse(raw);
    const v = parsed as Partial<CarriedSession> | null;
    if (!v || !isSessionId(v.sid) || typeof v.startedAt !== "number" || !Array.isArray(v.pages)) return null;
    return { sid: v.sid, startedAt: v.startedAt, pages: v.pages as JourneyEvent[] };
  } catch {
    return null;
  }
};

/**
 * The buffer. Everything about it that a browser knows — the clock, the randomness, the two storages —
 * arrives as an option, so the ring, the carry-over, the strip rules and the dedupe are a test rather
 * than a browser somebody has to drive.
 */
export function createJourney(opts: JourneyOptions): Journey {
  const now = opts.now ?? Date.now;
  const random =
    opts.random ??
    ((n: number) => {
      const bytes = new Uint8Array(n);
      crypto.getRandomValues(bytes);
      return bytes;
    });
  const max = opts.max ?? JOURNEY_MAX;
  const carryMax = opts.carry ?? JOURNEY_CARRY;
  const session = opts.session ?? null;
  const local = opts.local ?? null;
  const key = SESSION_KEY(opts.ref);

  const held = readCarried(session, key);
  const sid = held?.sid ?? newSessionId(random);
  const startedAt = held?.startedAt ?? now();
  /** The `page` entries from EARLIER loads of this tab. This load's own go in the ring. */
  let carried: JourneyEvent[] = held ? held.pages.slice(-carryMax) : [];

  // The one bit outside the tab, written the first time this origin sees a session at all.
  let isReturning = false;
  try {
    const first = local?.getItem(RETURN_KEY(opts.ref));
    if (isSessionId(first)) isReturning = first !== sid;
    else local?.setItem(RETURN_KEY(opts.ref), sid);
  } catch {
    /* a browser that refuses localStorage is a browser with no `returning` trigger, and that is all */
  }

  const ring: JourneyEvent[] = [];
  /** One entry per error hash per PAGE LOAD, so a loop that throws 400 times is one record and a count. */
  const errors = new Map<string, JourneyEvent>();
  /** Distinct resource/request/csp records this page load (`EXTENDED_FAULTS_PER_PAGE`). */
  let extended = 0;

  const persist = (): void => {
    if (!session) return;
    try {
      const pages = [...carried, ...ring.filter((e) => e.k === "page")].slice(-carryMax);
      session.setItem(key, JSON.stringify({ sid, startedAt, pages } satisfies CarriedSession));
    } catch {
      /* storage full or refused: the journey simply does not cross the next navigation */
    }
  };
  // Written at once, so the session id and its clock survive a navigation that happens before any
  // event at all — a visitor who lands and immediately clicks a link is still one session.
  persist();

  return {
    sessionId: () => sid,
    startedAt: () => startedAt,
    returning: () => isReturning,
    at: () => Math.max(0, now() - startedAt),
    seenError: (hash) => errors.get(hash) ?? null,
    record(input) {
      const event: JourneyEvent = { ...input, t: input.t ?? Math.max(0, now() - startedAt) };
      if (isFault(event.k)) {
        const seen = event.hash ? errors.get(event.hash) : undefined;
        if (seen) {
          // FOLDED, not pushed: the count on the live record grows and its `t` stays the moment it
          // first happened, which is the one an owner wants to see beside the click before it.
          seen.count = (seen.count ?? 1) + 1;
          // A line first logged and later thrown is, from then on, a throw (the agent's live copy says so).
          if (event.uncaught) seen.uncaught = true;
          return null;
        }
        if (EXTENDED_FAULT_KINDS.includes(event.k)) {
          if (extended >= EXTENDED_FAULTS_PER_PAGE) return null;
          // ONE FAILURE, ONE RECORD: an image the site's own policy blocked fires the policy's event and then,
          // sometimes seconds later, the element's `error`. The first says why; the second would say the same
          // thing again as "failed to load", so a load of a URL the policy blocked on this page load is dropped.
          if (event.k === "resource" && event.url && ring.some((e) => e.k === "csp" && e.url === event.url)) return null;
          extended++;
        }
        event.count = 1;
        if (event.hash) errors.set(event.hash, event);
      }
      ring.push(event);
      if (ring.length > max) ring.splice(0, ring.length - max);
      if (event.k === "page") persist();
      opts.onEvent?.(event);
      return event;
    },
    events: () => [...carried, ...ring],
    page: () => [...ring],
    forget() {
      ring.length = 0;
      errors.clear();
      extended = 0;
      carried = [];
      try {
        session?.removeItem(key);
        local?.removeItem(RETURN_KEY(opts.ref));
      } catch {
        /* nothing to do: the memory half is already gone */
      }
    },
  };
}
