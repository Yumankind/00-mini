/**
 * WHAT THE PAGE IS COMPLAINING ABOUT — the console, read and never swallowed.
 *
 * *"collect console errors/warnings"*, so that "why is checkout broken?" can be answered with the
 * actual `TypeError` rather than with a shrug. Four sources, one shape:
 *
 *   · `window.onerror`                — a script that threw where nobody caught it;
 *   · `unhandledrejection`            — the same thing one `await` later, which is where it usually is;
 *   · `console.error` / `console.warn` — what a page says about itself on purpose.
 *
 * The first two are marked `uncaught: true` (2026-09-28): the reassurance and the team's email count a script
 * of the site's own that broke, never a line a developer chose to log (`reassure-rule.ts::scriptFault`).
 *
 * ── CALL-THROUGH, ALWAYS ──────────────────────────────────────────────────────────────────────────
 *
 * The wrappers call the original first and return whatever it returned, and `window.onerror` keeps the
 * handler that was there. This runs on somebody else's website: a widget that ate a customer's console
 * errors would be a widget that broke their debugging, and they would be right to tear it out. Nothing
 * here can change what the page does, which is also why every one of these is inside a `try`.
 *
 * ── THE SCRUB, AND WHY IT IS TWO RULES AND NOT TWELVE ─────────────────────────────────────────────
 *
 * A console message is written by a developer and can contain anything the page had in a variable: an
 * order id, a customer's address, the body of a failed request. Two patterns cover the shapes that are
 * a PERSON rather than a fact about the code — an email address, and a run of six or more digits (a
 * card, a phone, an account number, an order number, a timestamp). Both become a marker that says what
 * was taken out, because `[email]` is a useful word in a bug report and a blank is not. A longer list
 * of patterns would be a longer list of things to be wrong about; the honest position is that a message
 * is a MESSAGE, it is capped, and the owner is told in the wizard that it is collected at all.
 *
 * ── THE HASH ──────────────────────────────────────────────────────────────────────────────────────
 *
 * Eight hex of a djb2 over the message WITH ITS NUMBERS TAKEN OUT plus the source file, so
 * `Cannot read x of undefined at line 42` and the same thing at line 88 are one error rather than two.
 * That is what makes "this threw four hundred times" one record with a count instead of four hundred
 * records that push everything else out of a two-hundred-slot ring.
 *
 * ── OURS VERSUS THEIRS ────────────────────────────────────────────────────────────────────────────
 *
 * An error whose source is the product's own origin is tagged `src: "00mini"`. The owner opening their
 * inbox has to be able to tell a bug in their checkout from a bug in our widget, and a file name from a
 * CDN they have never heard of does not tell them.
 *
 * ── AND THE THREE FAILURES A CONSOLE NEVER SAYS ───────────────────────────────
 *
 *   · FAILED TO LOAD — a capture-phase `error` on window whose target is an element (`img`, `script`,
 *     `link`, `video`, …): the tag and the URL;
 *   · REQUEST FAILED — resource timing (`PerformanceObserver`, `responseStatus` where the browser has
 *     it) for a `fetch`/XHR that answered 4xx/5xx, or never answered; where the status is NOT exposed,
 *     `fetch` and XHR are wrapped instead, call-through, reading the status and nothing else. The method
 *     where it is known, the URL, the status, the duration. Never a body, never a header;
 *   · BLOCKED BY SECURITY POLICY — `securitypolicyviolation`: the directive, the blocked URL, the file.
 *
 * A URL is kept as ORIGIN + PATH: `cleanUrl` drops the query, the fragment and any credentials before
 * anything else sees it, and the path goes through the same scrub as a message (an order number in a
 * path is an order number). Same hash grouping, same fold per page load, same ring.
 */

import type { JourneyEvent } from "./journey.js";

/** A message is a message, not a payload. The wire's own `msg ≤ 300`. */
export const MSG_MAX = 300;
/** `src ≤ 200` on the wire. A file URL longer than that has a query on it, which is cut first anyway. */
export const SRC_MAX = 200;
/** Three frames: enough to say where, short enough that a stack is not the whole record. */
export const STACK_FRAMES = 3;
/** What an error from the embed's own code is called, so an owner can tell ours from theirs. */
export const OWN_SRC = "00mini";

/**
 * An address, then a run of digits. In that order, because an email may hold digits and taking the
 * digits out of it first would leave `[number]@example.com`, which is a worse record than `[email]`.
 */
export function scrub(message: string): string {
  return message
    .replace(/[^\s@<>()[\]{}",;:]+@[^\s@<>()[\]{}",;:]+\.[A-Za-z]{2,}/g, "[email]")
    .replace(/\d{6,}/g, "[number]");
}

/**
 * djb2 over the message with its numbers removed plus the source, as eight lower-case hex.
 *
 * djb2 rather than a real digest because this is a bucket key, not a signature: it has to be the same
 * on two page loads of the same bug and it has to be synchronous inside an `onerror` handler, and
 * `crypto.subtle.digest` is neither of those things (it is a promise, inside a handler that may be the
 * last thing that runs before the page falls over).
 */
export function errorHash(message: string, src = ""): string {
  const seed = `${message.replace(/\d+/g, "")}|${src}`;
  let h = 5381;
  for (let i = 0; i < seed.length; i++) h = (((h << 5) + h) ^ seed.charCodeAt(i)) >>> 0;
  return h.toString(16).padStart(8, "0").slice(-8);
}

/** A file URL with its query and fragment off, cut to the wire's length. */
export function cleanSrc(src: unknown): string {
  if (typeof src !== "string" || !src) return "";
  return src.split("#")[0]!.split("?")[0]!.slice(0, SRC_MAX);
}

/**
 * The first three frames of a stack, folded onto the end of the message.
 *
 * A stack is the difference between "TypeError" and a bug somebody can find, and three frames is where
 * the useful part of one stops. The message's own first line is dropped when the stack repeats it —
 * `Error.stack` starts with the message on V8 and does not on SpiderMonkey, and a record that says the
 * same sentence twice on one engine and once on another is a record that cannot be compared.
 */
export function foldStack(message: string, stack: unknown): string {
  if (typeof stack !== "string" || !stack) return message.slice(0, MSG_MAX);
  const lines = stack
    .split("\n")
    .map((l) => l.trim())
    .filter((l) => l && l !== message.trim() && !message.trim().startsWith(l))
    .slice(0, STACK_FRAMES);
  if (!lines.length) return message.slice(0, MSG_MAX);
  return `${message} ← ${lines.join(" ← ")}`.slice(0, MSG_MAX);
}

/** Whatever `console.error(…)` was handed, as one line. Objects become their type, never their fields. */
export function argsToMessage(args: unknown[]): string {
  const pieces: string[] = [];
  for (const arg of args.slice(0, 4)) {
    if (typeof arg === "string") pieces.push(arg);
    else if (arg instanceof Error) pieces.push(foldStack(`${arg.name}: ${arg.message}`, arg.stack));
    else if (arg === null) pieces.push("null");
    else if (typeof arg === "object") {
      // NEVER `JSON.stringify`: an object in a console call is a page's own state and may hold a
      // basket, a customer or a token. Its constructor's name says what kind of thing threw.
      const name = (arg as { constructor?: { name?: string } }).constructor?.name;
      pieces.push(`[${name && name !== "Object" ? name : "object"}]`);
    } else pieces.push(String(arg));
  }
  return pieces.join(" ").slice(0, MSG_MAX);
}

/** One record, built from a message and whatever the source said. Pure: the hook below only wires it. */
export function errorEvent(
  kind: "error" | "warn",
  message: string,
  detail: { src?: unknown; line?: unknown; stack?: unknown; own?: boolean; uncaught?: boolean } = {},
): Omit<JourneyEvent, "t"> {
  const src = detail.own ? OWN_SRC : cleanSrc(detail.src);
  const msg = scrub(foldStack(message, detail.stack));
  const line = typeof detail.line === "number" && Number.isFinite(detail.line) ? Math.trunc(detail.line) : undefined;
  return {
    k: kind,
    msg,
    ...(src ? { src } : {}),
    ...(line === undefined ? {} : { line }),
    hash: errorHash(msg, src),
    // UNCAUGHT (2026-09-28): only the two listeners below say so, and only for an `error`. A `console.error`
    // call is the page talking about itself on purpose, which is a different fact from the page breaking.
    ...(detail.uncaught && kind === "error" ? { uncaught: true as const } : {}),
  };
}

/** `url ≤ 200` on the wire: origin and path. */
export const URL_MAX = 200;

/**
 * ORIGIN + PATH, AND NOTHING ELSE. The query (where a site puts an order id, a coupon, a token, an
 * email), the fragment and any `user:password@` are dropped before anything else reads the URL, and the
 * path is scrubbed like a message. A `data:` or `blob:` URL is its scheme alone: its "path" is the file.
 * A keyword a CSP report uses in place of a URL (`inline`, `eval`) passes as the keyword.
 */
export function cleanUrl(raw: unknown, base?: string): string {
  if (typeof raw !== "string" || !raw) return "";
  const text = raw.trim();
  if (/^(inline|eval|self|wasm-eval|trusted-types-sink|trusted-types-policy)$/i.test(text)) return text.toLowerCase();
  if (/^(data|blob|javascript|about):/i.test(text)) return `${text.slice(0, text.indexOf(":")).toLowerCase()}:`;
  let url: URL;
  try {
    url = base ? new URL(text, base) : new URL(text);
  } catch {
    // Not a URL at all: the part before any `?` or `#`, scrubbed, which is the most it can be.
    return scrub(text.split("#")[0]!.split("?")[0]!).slice(0, URL_MAX);
  }
  if (url.protocol !== "http:" && url.protocol !== "https:") return `${url.protocol}`;
  // Segment by segment, so an address in one segment cannot swallow the slashes around it.
  return `${url.origin}${url.pathname.split("/").map(scrub).join("/")}`.slice(0, URL_MAX);
}

/** A failed resource load: `IMG https://cdn.example/a.png` grouped by tag and URL shape. */
export function resourceEvent(tag: string, url: string): Omit<JourneyEvent, "t"> {
  const t = tag.toLowerCase().slice(0, 16);
  return { k: "resource", tag: t, ...(url ? { url } : {}), hash: errorHash(`${t} ${url}`) };
}

/** The two globals this hook touches, narrowed so a test can hand over two plain objects. */
export interface ErrorHookTarget {
  addEventListener?(type: string, listener: (event: unknown) => void, options?: unknown): void;
  removeEventListener?(type: string, listener: (event: unknown) => void, options?: unknown): void;
  onerror?: unknown;
}

export interface ConsoleLike {
  error?: (...args: unknown[]) => void;
  warn?: (...args: unknown[]) => void;
}

export interface ErrorHookOptions {
  target: ErrorHookTarget;
  console: ConsoleLike;
  /** Where a record goes — the journey's `record`, and nothing else in the product calls this. */
  record: (event: Omit<JourneyEvent, "t">) => unknown;
  /** True for a file that is one of ours, so the record can say so. The loader compares origins. */
  own?: (src: string) => boolean;
  /**
   * FAILED LOADS (2026-09-25): off unless asked for, so a caller that only wants the console (a test, the
   * old wiring) gets exactly what it got. Requests and the security policy are `failures.ts`.
   */
  failures?: FailureOptions;
}

/** What the resource half of `installErrorHook` needs; `failures.ts` reads the rest of it. */
export interface FailureOptions {
  /** A URL this must not report: our own calls (the registry, the product host), so a failing telemetry
   * post never becomes a telemetry event about itself. */
  ignore?: (url: string) => boolean;
  /** The page's origin, to resolve a relative URL and to know a same-origin request. */
  origin?: string;
}

/**
 * Install the four listeners, and hand back the one function that takes them all off again.
 *
 */
export function installErrorHook(opts: ErrorHookOptions): () => void {
  const own = opts.own ?? (() => false);
  const undo: (() => void)[] = [];

  const onError = (event: unknown): void => {
    try {
      // A RESOURCE THAT DID NOT LOAD fires `error` at its ELEMENT, which reaches this capture-phase
      // listener with no message at all. It was recorded as an error called "error"; it is a failed load.
      const target = (event as { target?: unknown }).target as { tagName?: unknown; src?: unknown; href?: unknown; currentSrc?: unknown } | null;
      if (target && target !== opts.target && typeof target.tagName === "string") {
        if (!opts.failures) return;
        const raw = [target.currentSrc, target.src, target.href].find((v) => typeof v === "string" && v) as string | undefined;
        const url = cleanUrl(raw ?? "", opts.failures.origin);
        if (url && opts.failures.ignore?.(url)) return;
        opts.record(resourceEvent(target.tagName, url));
        return;
      }
      const e = event as { message?: unknown; filename?: unknown; lineno?: unknown; error?: unknown };
      const message = typeof e.message === "string" ? e.message : String(e.message ?? "error");
      const src = cleanSrc(e.filename);
      opts.record(
        errorEvent("error", message, {
          src,
          line: e.lineno,
          stack: (e.error as { stack?: unknown } | undefined)?.stack,
          own: own(src),
          uncaught: true,
        }),
      );
    } catch {
      /* a hook that throws inside an error handler would be the worst bug in the product */
    }
  };

  const onRejection = (event: unknown): void => {
    try {
      const reason = (event as { reason?: unknown }).reason;
      const message =
        reason instanceof Error ? `${reason.name}: ${reason.message}` : `Unhandled rejection: ${String(reason)}`;
      const stack = (reason as { stack?: unknown } | undefined)?.stack;
      const src = cleanSrc(firstFrameSrc(stack));
      opts.record(errorEvent("error", message, { src, stack, own: own(src), uncaught: true }));
    } catch {
      /* as above */
    }
  };

  if (opts.target.addEventListener && opts.target.removeEventListener) {
    const { addEventListener: add, removeEventListener: remove } = opts.target;
    add.call(opts.target, "error", onError, true);
    add.call(opts.target, "unhandledrejection", onRejection);
    undo.push(() => {
      remove.call(opts.target, "error", onError, true);
      remove.call(opts.target, "unhandledrejection", onRejection);
    });
  }

  for (const level of ["error", "warn"] as const) {
    const original = opts.console[level];
    if (typeof original !== "function") continue;
    const wrapped = (...args: unknown[]): void => {
      // THE PAGE'S OWN CALL FIRST, and its answer returned: a console this widget swallowed would be a
      // console the site's developer cannot use, and the first thing they would do is delete us.
      let answer: unknown;
      try {
        answer = original.apply(opts.console, args);
      } finally {
        try {
          const message = argsToMessage(args);
          if (message) opts.record(errorEvent(level === "error" ? "error" : "warn", message, {}));
        } catch {
          /* never let the record break the log */
        }
      }
      return answer as void;
    };
    opts.console[level] = wrapped;
    undo.push(() => {
      // Only if nobody else wrapped it after us: putting the original back over a third party's
      // wrapper would be this file quietly uninstalling somebody else's tooling.
      if (opts.console[level] === wrapped) opts.console[level] = original;
    });
  }

  return () => {
    for (const fn of undo) {
      try {
        fn();
      } catch {
        /* the page is going away anyway */
      }
    }
    undo.length = 0;
  };
}

/** The file named by the first frame of a stack, for a rejection that carries no `filename`. */
function firstFrameSrc(stack: unknown): string {
  if (typeof stack !== "string") return "";
  const m = /(https?:\/\/[^\s)]+)/.exec(stack);
  return m ? m[1]!.replace(/:\d+:\d+$/, "") : "";
}

/**
 * OUR OWN CALLS, which no failure watcher reports: the product host (`e.js`, `m/*.js`) and the registry's
 * origin. A failing telemetry post must never become a telemetry event about itself.
 */
export function ownCalls(productHost: string, apiBase: string): (url: string) => boolean {
  let apiOrigin = "";
  try {
    apiOrigin = new URL(apiBase).origin;
  } catch {
    /* an unroutable base has no origin to skip */
  }
  return (url) => url.startsWith(productHost) || (!!apiOrigin && url.startsWith(apiOrigin));
}
