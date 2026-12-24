/**
 * THE DEMO'S REGISTRY — in this tab, in memory, and nowhere else.
 *
 * ── WHAT IT IS FOR ─────────────────────────────────────────────────────────────────────────────
 *
 * The result is that the demo is not a mock-up of a feature. The embed's own telemetry batcher posts
 * the visitor's journey here; the embed's own outbox posts their messages and leads here; the owner
 * components read them back through the same client that would read a real one. What is fake is the
 * TRANSPORT, and the transport is the one thing a demo may fake.
 *
 * ── NOTHING LEAVES THE BROWSER, AND THE OWNER VIEW SAYS SO ─────────────────────────────────────
 *
 * There is no network call. `install()` wraps `globalThis.fetch` and answers matching URLs itself;
 * everything else falls through to the real one untouched. The slide-over carries one keyed line at
 * the top saying exactly this, because a screen that showed a stranger's journey without saying where
 * it came from would be teaching the wrong lesson about a product whose whole pitch is where data
 * goes.
 *
 * ── IT VERIFIES NO SIGNATURES, ON PURPOSE ──────────────────────────────────────────────────────
 *
 * The real worker refuses a request whose five headers do not check out, and both clients build them
 * (`src/registry/signed.ts`, `embed/src/registry/device.ts`). This one reads the app header and
 * ignores the signature. Verifying it would mean holding the owner's ed25519 private key and the
 * visitor's P-256 key in the same page and checking one against the other — a ceremony between two
 * halves of one tab, proving nothing, costing the demo a whole crypto path that can fail on a browser
 * with no Ed25519. What the signature protects is a request crossing a network, and no request here
 * crosses anything.
 *
 * ── THE ONE RULE THE SHAPES FOLLOW ─────────────────────────────────────────────────────────────
 *
 * Every response is the shape the READERS in `src/registry/client.ts` parse, and `test/demo-fake-registry.test.ts`
 * proves it by running those readers over this module's own answers rather than over a fixture typed
 * out beside them. A fake that is only checked against a hand-written expectation is a fake that
 * agrees with its author.
 */
import type {
  ErrorRow,
  InboxItem,
  SessionDetail,
  SessionEvent,
  SiteRow,
  VisitorSession,
} from "../registry/client.js";

/**
 * The base the demo's clients are pointed at: `<origin>/infinite-demo`.
 *
 * `-demo` AND NOT `/infinite`, which is where it sat until phase D. The prefix is the one the site
 * Worker's `/m/<name>.demo.js` route writes into the registry client it serves
 * (`apps/infinite-site/src/demo-module.ts`, `DEMO_API_PREFIX`), and the two have to be the same
 * string or the widget calls a path this fake is not listening on. It is also the honest name: a
 * fake on `/infinite` would be squatting the path a real registry on this origin would answer, and
 * the two would be indistinguishable in a network panel, a log and a bug report. A request on this
 * one that ever escaped the tab is a plain 404 rather than a call that half worked.
 */
export function demoApiBase(origin: string): string {
  return `${origin.replace(/\/+$/, "")}/infinite-demo`;
}

/**
 * THE APP ID, DERIVED FROM THE REF, so both halves of the tab agree without talking.
 *
 * The embed registers with its ref and is told an app id; the owner side has to ask about the SAME
 * app, and it has no way to be told — it is a different module in a different closure that never sees
 * the embed's answer. A real owner learns the id from the claim link. Here the id is a pure
 * function of the ref, which is the one fact both halves already hold.
 */
export function demoAppIdFor(ref: string): string {
  return `iaa_demo_${ref.replace(/^ia_/, "")}`;
}

/**
 * EACH DEMO BUSINESS IS ITS OWN WIDGET (2026-09-25). Studio Vela runs under this browser's own ref;
 * Café Mira under a sibling derived from it — the same time part, the random tail rotated through the
 * base32 alphabet — so the two keep separate conversations, separate crawled indexes and separate
 * owner views, and neither needs a second mint. Pure, and still a valid ref (`registry/ref.ts`).
 */
export function businessRef(ref: string, business: "vela" | "cafe"): string {
  if (business === "vela") return ref;
  const match = /^(ia_[a-z2-7]{6,9}_)([a-z2-7]{12})$/.exec(ref);
  if (!match) return ref;
  const alphabet = "abcdefghijklmnopqrstuvwxyz234567";
  const tail = [...match[2]!].map((ch) => alphabet[(alphabet.indexOf(ch) + 11) % 32]).join("");
  return `${match[1]}${tail}`;
}

/** The visitor's device id, in the embed's own spelling. One per tab: the person trying the demo. */
export function demoDeviceIdFor(ref: string): string {
  return `iad_demo_${ref.replace(/^ia_/, "")}`;
}

/** What the worker's `/sites` and `/inbox` say about how long any of this is kept. Free tier. */
const RETENTION_HOURS = 48;

/** The caps the device registration answers with — `embed/src/registry/caps.ts`'s own numbers. */
const DEVICE_CAPS = {
  maxTextChars: 2000,
  maxTranscriptChars: 8000,
  maxPerHour: 20,
  maxEventsPerBatch: 200,
  maxBatchBytes: 32768,
  batchesPerHour: 60,
};

/** One batch of journey, exactly as `POST /apps/:id/telemetry` takes it (the embed's `TelemetryPost`). */
interface TelemetryBody {
  sessionId?: unknown;
  startedAt?: unknown;
  viewport?: unknown;
  lang?: unknown;
  referrerHost?: unknown;
  events?: unknown;
}

/** One event as the EMBED sends it: `t` is milliseconds since the session started, not a stamp. */
interface WireEvent {
  t?: unknown;
  k?: unknown;
  path?: unknown;
  sel?: unknown;
  role?: unknown;
  text?: unknown;
  depth?: unknown;
  w?: unknown;
  h?: unknown;
  msg?: unknown;
  src?: unknown;
  line?: unknown;
  hash?: unknown;
  who?: unknown;
  count?: unknown;
}

const str = (v: unknown): string | undefined => (typeof v === "string" && v ? v : undefined);
const num = (v: unknown): number | undefined => (typeof v === "number" && Number.isFinite(v) ? v : undefined);

/**
 * A STABLE HASH FOR AN ERROR MESSAGE — the worker groups signatures by one, and so must this.
 *
 * The embed sends its own `hash` where it has one; a message that arrives without one still has to
 * group, or one crash seen twice would be two rows. FNV-1a, like `lib/visitor.ts`'s, and for the same
 * reason: it must be synchronous and it is not a security boundary.
 */
function signatureOf(message: string): string {
  let h = 0x811c9dc5;
  for (let i = 0; i < message.length; i += 1) {
    h ^= message.charCodeAt(i);
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return h.toString(16).padStart(8, "0");
}

/** What one visit holds while the tab is open. */
interface Visit {
  session: VisitorSession;
  events: SessionEvent[];
}

export interface DemoRegistry {
  /** Answer one request, or `null` when it is not ours — which is what makes the wrapper honest. */
  handle(url: string, init?: RequestInit): Promise<Response> | null;
  /**
   * FILE SOMETHING THE SITE ITSELF SENT, not the widget (2026-09-25): the demo café's basket "Send"
   * posts its order request here, so the owner view shows it the way the website chat's basket will
   * (the website-chat plan P3: an order request becomes a task in the owner's inbox).
   */
  fileFromSite(input: { kind: "task" | "message"; text: string; page: string }): InboxItem;
  /** Stop intercepting and put the original `fetch` back. Idempotent. */
  uninstall(): void;
  /** For a test, and for the owner view's own "nothing has happened yet" line. */
  counts(): { sessions: number; events: number; items: number; errors: number; requests: number };
}

export interface DemoRegistryOptions {
  origin: string;
  ref: string;
  /** The website the demo pretends to be. The owner's site row is keyed on it. */
  siteOrigin: string;
  /**
   * THE CLOUD BRAIN, when this build has one (`brain-relay.ts`). With it the card says the shop is
   * linked to a workspace with a brain, and the widget's brain calls are relayed to the real door;
   * without it the card says "not linked" and the widget answers from the shop's pages, with the
   * local model on offer — which is every dev build and the test suite.
   */
  brain?: { answer(body: string, signal?: AbortSignal | null): Promise<Response> } | null;
  /** What the card calls the workspace. The shop's own name. */
  workspaceName?: string;
  /** Overridden by a test. */
  now?: () => number;
  /** The object whose `fetch` is wrapped. `globalThis` in a browser; a stub in a test. */
  host?: { fetch: typeof fetch };
}

/**
 * Build the registry and wrap `fetch`.
 *
 * INSTALLED BEFORE THE EMBED IS INJECTED, always: the loader binds `fetch` once at startup
 * (`embed/src/loader.ts`: `const fetchImpl = fetch.bind(globalThis)`), so a wrapper installed after
 * the script has run is a wrapper the embed will never call.
 */
export function createDemoRegistry(opts: DemoRegistryOptions): DemoRegistry {
  const base = new URL(demoApiBase(opts.origin)).pathname;
  const appId = demoAppIdFor(opts.ref);
  const deviceId = demoDeviceIdFor(opts.ref);
  const now = opts.now ?? (() => Date.now());
  const host = opts.host ?? (globalThis as unknown as { fetch: typeof fetch });

  const visits = new Map<string, Visit>();
  /** Newest last, the order the drain hands them over in. */
  const items: InboxItem[] = [];
  const errors = new Map<string, ErrorRow>();
  let mids = 0;
  /** Every request this fake has been asked for, route matched or not. See `handle`. */
  let requests = 0;

  const stamp = (at: number): string => new Date(at).toISOString();

  const json = (status: number, body: unknown): Response =>
    new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });

  // ── the journey ───────────────────────────────────────────────────────────────────────────────

  /**
   * One batch, folded into the visit it belongs to.
   *
   * APPENDED, NEVER REPLACED: a visit is one tab from its first page to its last act, and the batcher
   * ships it ten seconds at a time (`embed/src/journey/telemetry.ts`). The counters are recomputed
   * from the whole event list each time rather than incremented, so a batch that arrives twice — which
   * the wire allows, because a 429 puts one back at the front of the queue — cannot double a number.
   */
  function takeTelemetry(body: TelemetryBody): void {
    const sessionId = str(body.sessionId);
    if (!sessionId) return;
    const startedMs = Date.parse(str(body.startedAt) ?? "") || now();
    const viewport = body.viewport as { w?: unknown; h?: unknown } | undefined;
    const raw = Array.isArray(body.events) ? (body.events as WireEvent[]) : [];

    const visit =
      visits.get(sessionId) ??
      ({
        session: {
          sessionId,
          deviceId,
          origin: opts.siteOrigin,
          startedAt: stamp(startedMs),
          lastAt: stamp(startedMs),
          ...(num(viewport?.w) && num(viewport?.h) ? { viewport: { w: num(viewport?.w)!, h: num(viewport?.h)! } } : {}),
          ...(str(body.lang) ? { lang: str(body.lang)! } : {}),
          ...(str(body.referrerHost) ? { referrerHost: str(body.referrerHost)! } : {}),
        },
        events: [],
      } satisfies Visit);

    for (const event of raw) {
      const kind = str(event.k);
      if (!kind) continue;
      const atMs = startedMs + (num(event.t) ?? 0);
      const row: SessionEvent = {
        t: stamp(atMs),
        k: kind as SessionEvent["k"],
        ...(str(event.path) ? { path: str(event.path)! } : {}),
        ...(str(event.sel) ? { sel: str(event.sel)! } : {}),
        ...(str(event.role) ? { role: str(event.role)! } : {}),
        ...(str(event.text) ? { text: str(event.text)! } : {}),
        ...(num(event.depth) ? { depth: num(event.depth)! } : {}),
        ...(num(event.w) ? { w: num(event.w)! } : {}),
        ...(num(event.h) ? { h: num(event.h)! } : {}),
        ...(str(event.msg) ? { msg: str(event.msg)! } : {}),
        ...(str(event.src) ? { src: str(event.src)! } : {}),
        ...(num(event.line) ? { line: num(event.line)! } : {}),
        ...(str(event.who) ? { who: str(event.who) as "visitor" | "agent" } : {}),
      };
      const hash = str(event.hash) ?? (row.msg ? signatureOf(row.msg) : undefined);
      if (hash) row.hash = hash;
      visit.events.push(row);
      if (kind === "error" && row.msg && hash) takeError(hash, row, sessionId, atMs);
    }

    visit.events.sort((a, b) => (a.t < b.t ? -1 : a.t > b.t ? 1 : 0));
    const last = visit.events[visit.events.length - 1];
    const pages = visit.events.filter((e) => e.k === "page");
    visit.session = {
      ...visit.session,
      lastAt: last?.t ?? visit.session.lastAt,
      pages: pages.length,
      clicks: visit.events.filter((e) => e.k === "click").length,
      errors: visit.events.filter((e) => e.k === "error").length,
      hasChat: visit.events.some((e) => e.k === "chat"),
      ...(pages[pages.length - 1]?.path ? { lastPath: pages[pages.length - 1]!.path! } : {}),
    };
    visits.set(sessionId, visit);
  }

  /** One error signature, counted. `count` is occurrences, not rows — the pane draws the group. */
  function takeError(hash: string, row: SessionEvent, sessionId: string, atMs: number): void {
    const known = errors.get(hash);
    errors.set(hash, {
      hash,
      message: row.msg ?? "",
      source: row.src ?? null,
      line: row.line ?? null,
      count: (known?.count ?? 0) + 1,
      firstAt: known?.firstAt ?? stamp(atMs),
      lastAt: stamp(atMs),
      lastPath: row.path ?? known?.lastPath ?? null,
      sampleSessionId: known?.sampleSessionId ?? sessionId,
    });
  }

  // ── the inbox ─────────────────────────────────────────────────────────────────────────────────

  /** One message, lead or task from the visitor, filed the way the worker files it. */
  function takeInbox(body: Record<string, unknown>, page: string | null): InboxItem {
    mids += 1;
    const item: InboxItem = {
      mid: `iam_demo_${mids}`,
      deviceId,
      kind: (str(body.kind) as InboxItem["kind"]) ?? "message",
      text: str(body.text) ?? "",
      contact: (body.contact as InboxItem["contact"]) ?? null,
      transcript: str(body.transcript) ?? null,
      origin: opts.siteOrigin,
      page: str(body.page) ?? page,
      ...(body.element === undefined ? {} : { element: body.element }),
      createdAt: stamp(now()),
      drainedAt: null,
      repliedAt: null,
      reply: null,
    };
    items.push(item);
    return item;
  }

  // ── the site row ──────────────────────────────────────────────────────────────────────────────

  /**
   * Today's numbers for the one website there is.
   *
   * `activeNow` is a visit whose last event is inside two minutes, which is the rule the sidebar's own
   * `visitorActive` uses on the row it draws — so the dot on the site and the dot on the visitor agree
   * rather than being two different definitions of "now".
   */
  function siteRow(): SiteRow {
    const all = [...visits.values()];
    const fresh = all.filter((v) => now() - Date.parse(v.session.lastAt) < 120_000);
    const lastAt = all.map((v) => v.session.lastAt).sort().pop() ?? null;
    return {
      origin: opts.siteOrigin,
      sessionsToday: all.length,
      activeNow: fresh.length ? 1 : 0,
      errorsToday: all.reduce((n, v) => n + (v.session.errors ?? 0), 0),
      waiting: items.filter((i) => !i.repliedAt).length,
      lastAt,
    };
  }

  // ── the routes ────────────────────────────────────────────────────────────────────────────────

  function bodyOf(init?: RequestInit): Record<string, unknown> {
    if (typeof init?.body !== "string") return {};
    try {
      return JSON.parse(init.body) as Record<string, unknown>;
    } catch {
      return {};
    }
  }

  function handle(rawUrl: string, init?: RequestInit): Promise<Response> | null {
    let url: URL;
    try {
      url = new URL(rawUrl, opts.origin);
    } catch {
      return null;
    }
    if (new URL(opts.origin).origin !== url.origin) return null;
    if (!url.pathname.startsWith(`${base}/`)) return null;

    const route = url.pathname.slice(base.length);
    const method = (init?.method ?? "GET").toUpperCase();
    const body = bodyOf(init);
    // Counted BEFORE the route is matched, because what the demo page wants to know is whether the
    // WIDGET is talking to it at all — a request to a route this fake refuses still proves that.
    requests += 1;

    // ── the embed's side ────────────────────────────────────────────────────────────────────────
    if (route === "/apps/register" && method === "POST") {
      return Promise.resolve(
        json(201, { appId, status: "claimed", claimNonce: null, origin: opts.siteOrigin }),
      );
    }
    if (route === `/apps/${appId}` && method === "GET") {
      return Promise.resolve(
        json(200, {
          appId,
          ref: opts.ref,
          status: "claimed",
          hasPublicBundle: false,
          origin: { origin: opts.siteOrigin, status: "allowed" },
          originStanding: "allowed",
          ownerOnline: true,
          retention: "free",
          retentionHours: RETENTION_HOURS,
          push: { vapidPublicKey: null },
          claimedAt: stamp(now()),
          originVerified: true,
          // The worker's own `overblast` block (§OB1): linked, with a brain, ONLY when this build has a
          // real one to relay to. Knowledge and tasks stay false: the shop's knowledge is its own file.
          overblast: {
            linked: !!opts.brain,
            workspaceName: opts.brain ? (opts.workspaceName ?? null) : null,
            brain: !!opts.brain,
            knowledge: false,
            tasks: false,
          },
        }),
      );
    }
    // ── the workspace doors (§OB2–§OB4), answered only while there is a brain ──────────────────
    if (opts.brain && route === `/apps/${appId}/overblast/v1/models` && method === "GET") {
      return Promise.resolve(json(200, { object: "list", data: [{ id: "workspace", object: "model" }] }));
    }
    if (opts.brain && route === `/apps/${appId}/overblast/v1/chat/completions` && method === "POST") {
      // The widget's body, untouched: the relay signs these exact bytes for the real door.
      return opts.brain.answer(typeof init?.body === "string" ? init.body : "", init?.signal ?? null);
    }
    if (opts.brain && route === `/apps/${appId}/overblast/transcript` && method === "POST") {
      // The team's record of the conversation. In the demo the owner view reads the journey's chat
      // rows instead, so there is nothing to keep — and nothing leaves the tab.
      return Promise.resolve(json(200, { ok: true }));
    }
    if (opts.brain && route === `/apps/${appId}/overblast/tools` && method === "GET") {
      return Promise.resolve(json(200, { tools: [] }));
    }
    // The device challenge (2026-09-27): a demo in a tab has nobody to price a registration for.
    if (route === `/apps/${appId}/challenge` && method === "GET") {
      return Promise.resolve(json(200, { required: false }));
    }
    if (route === `/apps/${appId}/devices` && method === "POST") {
      return Promise.resolve(json(201, { deviceId, caps: DEVICE_CAPS }));
    }
    if (route === `/apps/${appId}/telemetry` && method === "POST") {
      takeTelemetry(body as TelemetryBody);
      return Promise.resolve(json(200, { ok: true, sampled: false, retentionHours: RETENTION_HOURS }));
    }
    if (route === `/apps/${appId}/inbox` && method === "POST") {
      const item = takeInbox(body, null);
      return Promise.resolve(json(201, { mid: item.mid, createdAt: item.createdAt }));
    }
    if (route === `/apps/${appId}/devices/me/messages` && method === "GET") {
      return Promise.resolve(
        json(200, {
          ownerOnline: true,
          messages: items.map((i) => ({
            mid: i.mid,
            kind: i.kind,
            text: i.text,
            createdAt: i.createdAt,
            reply: i.reply,
            repliedAt: i.repliedAt,
          })),
        }),
      );
    }

    // ── the owner's side ────────────────────────────────────────────────────────────────────────
    if (route === `/apps/${appId}/sites` && method === "GET") {
      const row = siteRow();
      return Promise.resolve(
        json(200, {
          // Nothing has happened yet is an EMPTY LIST, not a row of zeros: the sidebar says "nothing
          // from your websites yet", which is the truth, rather than drawing a site with no visits.
          sites: row.sessionsToday || row.waiting ? [row] : [],
          retention: "free",
          retentionHours: RETENTION_HOURS,
        }),
      );
    }
    if (route === `/apps/${appId}/sessions` && method === "GET") {
      const wanted = url.searchParams.get("origin");
      const sessions = [...visits.values()]
        .map((v) => v.session)
        .filter((s) => !wanted || s.origin === wanted)
        .sort((a, b) => (a.lastAt < b.lastAt ? 1 : -1));
      return Promise.resolve(json(200, { sessions, cursor: sessions[0]?.lastAt ?? null }));
    }
    const one = /^\/apps\/([^/]+)\/sessions\/([^/]+)$/.exec(route);
    if (one && one[1] === appId && method === "GET") {
      const visit = visits.get(decodeURIComponent(one[2]!));
      if (!visit) return Promise.resolve(json(404, { code: "not_found", error: "No such session." }));
      const detail: SessionDetail = { ...visit.session, events: visit.events };
      return Promise.resolve(json(200, { session: detail }));
    }
    if (route === `/apps/${appId}/errors` && method === "GET") {
      const rows = [...errors.values()].sort((a, b) => (a.lastAt < b.lastAt ? 1 : -1));
      return Promise.resolve(json(200, { errors: rows }));
    }
    if (route === `/apps/${appId}/inbox` && method === "GET") {
      const since = url.searchParams.get("since");
      const page = items.filter((i) => !since || i.createdAt > since);
      // The drain MARKS WHAT IT HANDS OVER, and this one does too — the owner view reloads its list
      // from the same store the app does, and a fake that never marked would replay every message on
      // every poll.
      for (const item of page) item.drainedAt ??= stamp(now());
      return Promise.resolve(
        json(200, {
          items: page,
          cursor: page[page.length - 1]?.createdAt ?? since,
          retention: "free",
          retentionHours: RETENTION_HOURS,
        }),
      );
    }
    const reply = /^\/apps\/([^/]+)\/inbox\/([^/]+)\/reply$/.exec(route);
    if (reply && reply[1] === appId && method === "POST") {
      const item = items.find((i) => i.mid === reply[2]);
      if (!item) return Promise.resolve(json(404, { code: "not_found", error: "No such message." }));
      item.reply = str(body.reply) ?? "";
      item.repliedAt = stamp(now());
      return Promise.resolve(json(200, { mid: item.mid, repliedAt: item.repliedAt }));
    }
    if (route === `/apps/${appId}/presence` && method === "POST") {
      return Promise.resolve(new Response(null, { status: 204 }));
    }

    // A route this fake does not answer is a 404 WITH THE WORKER'S OWN SHAPE, not a fall-through to
    // the network: everything under `/infinite-demo/` on this origin is ours, and letting one slip
    // past would be a request to a path the real site has no handler for.
    return Promise.resolve(json(404, { code: "not_found", error: `The demo registry has no ${route}.` }));
  }

  /**
   * KEPT AS THE FUNCTION IT IS, not as a bound copy: teardown puts BACK what was there, and a bound
   * copy is a different object — a later `uninstall` comparing identities would not recognise it, and
   * the tab would be left with one more layer of wrapper on every visit to `/demo`. It is CALLED with
   * the host as `this`, which is what a browser's `fetch` requires and what binding was for.
   */
  const original = host.fetch;
  const wrapped: typeof fetch = (input, init) => {
    const url =
      typeof input === "string" ? input : input instanceof URL ? input.toString() : (input as Request).url;
    const answered = handle(url, init ?? (input instanceof Request ? { method: input.method } : undefined));
    return answered ?? original.call(host, input as RequestInfo, init);
  };
  host.fetch = wrapped;

  return {
    handle,
    fileFromSite(input) {
      return takeInbox({ kind: input.kind, text: input.text, page: input.page }, input.page);
    },
    uninstall() {
      // Only if nobody else wrapped it after us: putting the original back over a later wrapper would
      // silently uninstall somebody else's.
      if (host.fetch === wrapped) host.fetch = original;
    },
    counts: () => ({
      sessions: visits.size,
      events: [...visits.values()].reduce((n, v) => n + v.events.length, 0),
      items: items.length,
      errors: errors.size,
      requests,
    }),
  };
}
