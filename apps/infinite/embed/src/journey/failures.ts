/**
 * THE REQUEST AND POLICY HALF OF "MORE LOGS" — `m/failures.js` for the chat
 * loader, fetched in idle time on a site that asked for the console hook, and a static part of `w.js`.
 *
 * `errors.ts` keeps the console, the uncaught errors and the failed LOADS (a capture-phase `error` on an
 * element, which has to be listening from the first moment). This file watches REQUESTS and the site's
 * SECURITY POLICY, and it can arrive late: resource timing is read with `buffered: true`, so the requests
 * that failed before it loaded are still seen. The fallback wrap of `fetch`/XHR (a browser whose resource
 * timing carries no `responseStatus`) sees only the requests made after it.
 */

import type { JourneyEvent } from "./journey.js";
import { OWN_SRC, cleanSrc, cleanUrl, errorHash, ownCalls, type ErrorHookTarget, type FailureOptions } from "./errors.js";

export interface PerformanceObserverLike {
  new (callback: (list: { getEntries(): unknown[] }) => void): { observe(options: Record<string, unknown>): void; disconnect(): void };
}

/** Everything the request and policy watchers need. */
export interface FailureWatchOptions extends FailureOptions {
  /** `window.PerformanceObserver`, where there is one. */
  PerformanceObserver?: PerformanceObserverLike | undefined;
  /** True when resource timing carries `responseStatus` (then nothing is wrapped for statuses). */
  statusExposed?: boolean;
  /** Where `fetch` and `XMLHttpRequest` live, for the fallback wrap. */
  scope?: { fetch?: unknown; XMLHttpRequest?: unknown } | undefined;
}

export interface FailureWatchInput {
  target: ErrorHookTarget;
  record: (event: Omit<JourneyEvent, "t">) => unknown;
  own?: (src: string) => boolean;
  failures: FailureWatchOptions;
}

/** A failed request. Grouped by method, URL shape and status (a 404 and a 500 are two faults). */
export function requestEvent(input: { method?: string | undefined; url: string; status: number; dur?: number | undefined }): Omit<JourneyEvent, "t"> {
  const method = input.method ? input.method.toUpperCase().replace(/[^A-Z]/g, "").slice(0, 10) : "";
  const status = Number.isInteger(input.status) && input.status >= 0 && input.status < 1000 ? input.status : 0;
  const dur = typeof input.dur === "number" && Number.isFinite(input.dur) && input.dur >= 0 ? Math.round(Math.min(input.dur, 600_000)) : undefined;
  return {
    k: "request",
    ...(method ? { method } : {}),
    url: input.url,
    status,
    ...(dur === undefined ? {} : { dur }),
    hash: errorHash(`${method} ${input.url}`, String(status)),
  };
}

/** A security-policy violation: the directive, what it blocked, and the file that asked for it. */
export function cspEvent(input: { directive: unknown; blocked: unknown; source?: unknown; line?: unknown; own?: boolean }): Omit<JourneyEvent, "t"> {
  const dir = typeof input.directive === "string" ? input.directive.replace(/[^a-z-]/gi, "").slice(0, 60) : "";
  const url = cleanUrl(input.blocked);
  const src = input.own ? OWN_SRC : cleanSrc(input.source);
  const line = typeof input.line === "number" && Number.isFinite(input.line) && input.line > 0 ? Math.trunc(input.line) : undefined;
  return {
    k: "csp",
    ...(dir ? { dir } : {}),
    ...(url ? { url } : {}),
    ...(src ? { src } : {}),
    ...(line === undefined ? {} : { line }),
    hash: errorHash(`${dir} ${url}`, src),
  };
}

/**
 * Install the request and policy watchers; the answer takes them off again (safe to call twice).
 */
export function installFailureWatch(input: FailureWatchInput): () => void {
  const undo = watchFailures(input, input.own ?? (() => false));
  return () => {
    for (const fn of undo) {
      try {
        fn();
      } catch {
        /* the page is going away */
      }
    }
    undo.length = 0;
  };
}

/** The initiator types resource timing gives a script's own request. Images and scripts are loads. */
const REQUEST_INITIATORS = new Set(["fetch", "xmlhttprequest"]);

/**
 * THE REQUEST AND POLICY HALF. Returns its undo functions; every one of them is safe to call twice.
 *
 * STATUSES FROM RESOURCE TIMING WHERE THE BROWSER EXPOSES THEM (`responseStatus`): nothing of the page's
 * is wrapped, and a status of 0 is read as "never answered" only for a SAME-ORIGIN request whose response
 * never started, because a cross-origin response without `Timing-Allow-Origin` reads 0 too. WHERE IT IS
 * NOT EXPOSED, `fetch` and XHR are wrapped instead: the page's call first, its promise (never a chained
 * one) returned, and the one number read off the response is `status`. No body is read, no header, no
 * clone; a request the page aborted is not a failure.
 */
function watchFailures(opts: FailureWatchInput, own: (src: string) => boolean): (() => void)[] {
  const f = opts.failures;
  const undo: (() => void)[] = [];
  const skip = (url: string): boolean => !url || !!f.ignore?.(url);
  const sameOrigin = (url: string): boolean => !!f.origin && url.startsWith(f.origin);
  const report = (input: { method?: string | undefined; url: string; status: number; dur?: number | undefined }): void => {
    try {
      if (skip(input.url)) return;
      opts.record(requestEvent(input));
    } catch {
      /* never let the record break the page's request */
    }
  };

  // ── requests, from resource timing ────────────────────────────────────────────────────────────
  if (f.PerformanceObserver && f.statusExposed) {
    try {
      const observer = new f.PerformanceObserver((list) => {
        try {
          for (const raw of list.getEntries()) {
            const e = raw as { initiatorType?: string; name?: string; responseStatus?: number; responseStart?: number; duration?: number };
            if (!e.initiatorType || !REQUEST_INITIATORS.has(e.initiatorType)) continue;
            const status = typeof e.responseStatus === "number" ? e.responseStatus : -1;
            const url = cleanUrl(e.name ?? "", f.origin);
            if (status >= 400) report({ url, status, dur: e.duration });
            else if (status === 0 && sameOrigin(url) && !e.responseStart) report({ url, status: 0, dur: e.duration });
          }
        } catch {
          /* an entry we cannot read is an entry we do not report */
        }
      });
      // BUFFERED: this may be installed a few seconds after the page opened (`m/failures.js`, and `w.js`
      // after its settings read), and the requests that failed before that are the same visit's.
      observer.observe({ type: "resource", buffered: true });
      undo.push(() => observer.disconnect());
    } catch {
      /* no resource timing here: nothing to watch with, and nothing wrapped either */
    }
  } else if (f.scope) {
    undo.push(...wrapRequests(f.scope, report, f.origin));
  }

  // ── the site's own security policy ────────────────────────────────────────────────────────────
  if (opts.target.addEventListener && opts.target.removeEventListener) {
    const onViolation = (event: unknown): void => {
      try {
        const e = event as { effectiveDirective?: unknown; violatedDirective?: unknown; blockedURI?: unknown; sourceFile?: unknown; lineNumber?: unknown; disposition?: unknown };
        // A report-only policy is the site trying a rule out: nothing was blocked, so nothing failed.
        if (e.disposition === "report") return;
        const src = cleanSrc(e.sourceFile);
        const record = cspEvent({
          directive: e.effectiveDirective || e.violatedDirective,
          blocked: e.blockedURI,
          source: e.sourceFile,
          line: e.lineNumber,
          own: !!src && own(src),
        });
        if (record.url && /^https?:/.test(record.url) && f.ignore?.(record.url)) return;
        opts.record(record);
      } catch {
        /* as above */
      }
    };
    opts.target.addEventListener.call(opts.target, "securitypolicyviolation", onViolation);
    undo.push(() => opts.target.removeEventListener!.call(opts.target, "securitypolicyviolation", onViolation));
  }
  return undo;
}

/** The fallback: `fetch` and XHR wrapped, call-through, status only. */
function wrapRequests(
  scope: { fetch?: unknown; XMLHttpRequest?: unknown },
  report: (input: { method?: string | undefined; url: string; status: number; dur?: number | undefined }) => void,
  origin: string | undefined,
): (() => void)[] {
  const undo: (() => void)[] = [];
  const clock = (): number => (typeof performance !== "undefined" ? performance.now() : Date.now());

  const originalFetch = scope.fetch;
  if (typeof originalFetch === "function") {
    const wrapped = function (this: unknown, ...args: unknown[]): unknown {
      const answer = (originalFetch as (...a: unknown[]) => unknown).apply(this, args);
      try {
        const input = args[0] as { url?: unknown; method?: unknown } | string | undefined;
        const init = args[1] as { method?: unknown; signal?: { aborted?: boolean } } | undefined;
        const rawUrl = typeof input === "string" ? input : input && typeof input === "object" ? String((input as { url?: unknown }).url ?? input) : "";
        const method = String(init?.method ?? (typeof input === "object" && input ? (input as { method?: unknown }).method ?? "GET" : "GET"));
        const url = cleanUrl(rawUrl, origin);
        const started = clock();
        // A SIDE BRANCH on the page's promise: the page still holds the original, and a rejection is
        // caught here only so ours never becomes an unhandled one of theirs.
        (answer as Promise<{ status?: number }>)?.then?.(
          (res) => {
            const status = typeof res?.status === "number" ? res.status : 0;
            if (status >= 400) report({ method, url, status, dur: clock() - started });
          },
          (err: unknown) => {
            if ((err as { name?: string } | null)?.name === "AbortError" || init?.signal?.aborted) return;
            report({ method, url, status: 0, dur: clock() - started });
          },
        );
      } catch {
        /* the page's request is already on its way; ours is only a note about it */
      }
      return answer;
    };
    try {
      scope.fetch = wrapped;
      undo.push(() => {
        if (scope.fetch === wrapped) scope.fetch = originalFetch;
      });
    } catch {
      /* a frozen fetch is one we leave alone */
    }
  }

  const Xhr = scope.XMLHttpRequest as { prototype?: { open?: unknown; send?: unknown } } | undefined;
  const proto = Xhr?.prototype;
  if (proto && typeof proto.open === "function" && typeof proto.send === "function") {
    const seen = new WeakMap<object, { method: string; url: string }>();
    const open = proto.open as (...a: unknown[]) => unknown;
    const send = proto.send as (...a: unknown[]) => unknown;
    const wrappedOpen = function (this: object, ...args: unknown[]): unknown {
      try {
        seen.set(this, { method: String(args[0] ?? "GET"), url: cleanUrl(String(args[1] ?? ""), origin) });
      } catch {
        /* nothing */
      }
      return open.apply(this, args);
    };
    const wrappedSend = function (this: object & { status?: number; addEventListener?: (t: string, f: () => void) => void }, ...args: unknown[]): unknown {
      try {
        const meta = seen.get(this);
        if (meta && typeof this.addEventListener === "function") {
          const started = clock();
          let aborted = false;
          this.addEventListener("abort", () => (aborted = true));
          this.addEventListener("loadend", () => {
            const status = typeof this.status === "number" ? this.status : 0;
            if (aborted) return;
            if (status >= 400 || status === 0) report({ method: meta.method, url: meta.url, status, dur: clock() - started });
          });
        }
      } catch {
        /* nothing */
      }
      return send.apply(this, args);
    };
    try {
      proto.open = wrappedOpen;
      proto.send = wrappedSend;
      undo.push(() => {
        if (proto.open === wrappedOpen) proto.open = open;
        if (proto.send === wrappedSend) proto.send = send;
      });
    } catch {
      /* a frozen prototype is one we leave alone */
    }
  }
  return undo;
}

/** Does this browser's resource timing carry `responseStatus`? (Chromium 109+, Firefox 125+.) */
export function responseStatusExposed(scope: { PerformanceResourceTiming?: { prototype?: object } } | null | undefined): boolean {
  const proto = scope?.PerformanceResourceTiming?.prototype;
  return !!proto && "responseStatus" in proto;
}

/**
 * The failure watchers as a page wires them: never our own calls (the product host, the registry), the
 * browser's own resource timing where it carries a status, the page's `fetch`/XHR otherwise.
 */
export function failureOptions(productHost: string, apiBase: string, origin: string): FailureWatchOptions {
  const g = globalThis as unknown as {
    PerformanceObserver?: PerformanceObserverLike;
    PerformanceResourceTiming?: { prototype?: object };
    fetch?: unknown;
    XMLHttpRequest?: unknown;
  };
  return {
    ignore: ownCalls(productHost, apiBase),
    PerformanceObserver: g.PerformanceObserver,
    statusExposed: responseStatusExposed(g),
    origin,
    scope: g,
  };
}
