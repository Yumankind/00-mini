/**
 * WHAT THE SPONSORS WERE SHOWN FOR, COUNTED, and the wheel that shows more than one of them.
 *
 * ── THE RULE THE LINE FOLLOWS, WORDED ONCE ─────────────────────────────────────────────────────
 *
 *   1. The PAID sponsor is shown FIRST and is counted once, as `line`, against that answer's row.
 *      It is the sponsor who paid for the tokens that wrote the sentence above it, and nothing may
 *      take its first showing away: not a feed that answered quickly, not a re-render.
 *   2. After it has been on screen for five seconds the line may turn, and each other sponsor it
 *      shows is counted once, as `rotation`. The wheel is `[the payer, …the feed]`, so a full turn
 *      comes back to the payer rather than leaving them off the screen for good.
 *   3. A tab nobody is looking at counts nothing and turns nothing: `document.hidden` stops the
 *      wheel where it stands, and what comes back gets its own five seconds.
 *
 * ── NOTHING HERE IMPORTS A STORE ───────────────────────────────────────────────────────────────
 *
 * The bearer is the person's own token, which lives sealed in the vault and is read by
 * `state/sponsored.ts`. That store imports this module; this module must therefore import nothing of
 * it, so the token arrives as a READER wired in at boot (`wireSponsoredImpressions`). Until somebody
 * wires one there is no credential, and with no credential nothing is sent, which is exactly what
 * an app-device caller and a signed-out browser both are.
 *
 * ── AND THE WORKER MAY NOT HAVE THE DOOR YET ───────────────────────────────────────────────────
 *
 * Both routes are being built in the other repo as this ships. So a `404` is not an error here: the
 * beacon REMEMBERS that the door is missing and stops sending for the rest of the session, and the
 * rotation feed answers no sponsors, which is a line that never turns. Nothing retries in a loop,
 * nothing is queued up against a door that is not there, and no failure of either is ever allowed
 * anywhere near the sentence a person is reading.
 */
import type { Sponsor } from "@00/agent-models";
import { sponsoredOrigin } from "./sponsored-connect.js";

/** The pool's counter. `POST { events: [{ kind, sponsorId, at, placement?, taskId? }] }`, 1..50. */
export const IMPRESSIONS_PATH = "/api/v1/impressions";
/** The public wheel: `{ sponsors: [{ id, name, url, handle, profileUrl, logoUrl, anonymous }] }`. */
export const ROTATION_PATH = "/api/v1/sponsors/rotation";

/** How many sponsors the wheel asks for. The door's own default, spelled so it is visible here. */
export const ROTATION_LIMIT = 8;
/** The wheel is cached at the edge for a minute, so asking again inside one is asking for nothing. */
export const ROTATION_CACHE_MS = 60_000;
/** A batch leaves at most this long after the first event in it was noted. */
export const IMPRESSION_FLUSH_MS = 2_000;
/** …or as soon as this many are waiting, whichever comes first. */
export const IMPRESSION_BATCH = 20;
/** What the door accepts in one body. A longer queue leaves in more than one call. */
export const IMPRESSION_MAX_BATCH = 50;
export const SPONSOR_HOLD_MS = 5_000;
/**
 * How often the wheel is asked whether five seconds have passed.
 *
 * It is a SECOND and not five, because the hold is measured from when the sponsor went up and not
 * from when the timer started: a tab that came back from being hidden re-stamps the hold, and a
 * five-second timer would then answer somewhere between one and nine seconds later.
 */
export const SPONSOR_TICK_MS = 1_000;

/**
 * The three places a sponsor is shown, as the pool's own words for them.
 *
 * `line` is the credit under an answer that sponsor paid for, `rotation` is a turn of the wheel
 * under somebody else's answer, and `card` is a sponsor drawn somewhere that is not a thread at all.
 * The Mini sends the first two today; `card` is on the wire because the door defines it, and a
 * surface that starts drawing one has a word for it rather than a reason to invent a fourth.
 */
export type ImpressionKind = "line" | "rotation" | "card";

/** One counted showing, exactly as it goes on the wire. */
export interface ImpressionEvent {
  kind: ImpressionKind;
  sponsorId: string;
  /** When it was shown, ISO. The pool decides what to do with a stamp from a slow browser. */
  at: string;
  placement?: string;
  taskId?: string;
}

/**
 * What a surface offers, which is a sponsor and not an id.
 *
 * `rowId` is the ANSWER the line is drawn under, and it is the third part of the dedupe key rather
 * than a field on the wire: two answers paid for by one sponsor are two impressions, and one answer
 * re-rendered eleven times is still one.
 */
export interface ImpressionAsk {
  kind: ImpressionKind;
  sponsor: Sponsor | null | undefined;
  rowId?: string;
  placement?: string;
  taskId?: string;
}

/**
 * THE ID AN IMPRESSION IS FILED UNDER, and the one guess that is allowed.
 *
 * `sponsor.id` is the header the pool sends (`x-sponsored-sponsor-id`). Where an older pool sends
 * none, the sponsor's OWN url is `…/s/<id>` on that pool, a public address the row is published at
 * and not a string taken out of prose, so the last segment of an `/s/` path is read as the id. Anything
 * else answers `""`, and an impression with no id is not sent at all: the pool would have to file it
 * against a name, and a count under the wrong sponsor is worse than a count that is missing.
 */
export function sponsorImpressionId(sponsor: Sponsor | null | undefined): string {
  const named = sponsor?.id?.trim();
  if (named) return named;
  const url = sponsor?.url?.trim();
  if (!url) return "";
  try {
    const parts = new URL(url).pathname.split("/").filter(Boolean);
    if (parts.length === 2 && parts[0] === "s") return decodeURIComponent(parts[1]!);
  } catch {
    /* not an address at all: there is no id in it */
  }
  return "";
}

/** Two sponsors that are the same sponsor: by id where both have one, by name where they do not. */
export function sameSponsor(a: Sponsor | null | undefined, b: Sponsor | null | undefined): boolean {
  if (!a || !b) return false;
  const left = sponsorImpressionId(a);
  const right = sponsorImpressionId(b);
  if (left && right) return left === right;
  return a.name.trim() === b.name.trim();
}

// ── The beacon queue ──────────────────────────────────────────────────────────────────────────────

/** What the queue needs from the world, so a test can hand it a different one. */
export interface ImpressionQueueOptions {
  /** The pool's origin. `""` is a build with no pool, which counts nothing. */
  origin?: () => string;
  /** The person's bearer, or null. Wired by `state/sponsored.ts`; null until it is. */
  token?: () => Promise<string | null>;
  /** The call itself. Defaults to the page's `fetch`. */
  send?: typeof fetch;
  /** The clock, for the `at` stamp. */
  now?: () => number;
}

export interface ImpressionQueue {
  /** Count this showing, once. False when it has no id, is already counted, or the door is missing. */
  note(ask: ImpressionAsk): boolean;
  /** Send what is waiting. `keepalive` is the pagehide call, which must outlive the page. */
  flush(opts?: { keepalive?: boolean }): Promise<void>;
  /** How many are waiting to leave. */
  pending(): number;
  /** Test seam, and what a sign-out calls: nothing waiting, nothing remembered as counted. */
  reset(): void;
}

/**
 * HOW MANY SHOWINGS ARE REMEMBERED AS ALREADY COUNTED.
 *
 * The dedupe set grows by one per sponsor per answer, so a very long thread would otherwise keep a
 * key per line forever. At the cap it is emptied rather than trimmed: what that costs is that a row
 * scrolled back to after a thousand of them may be counted a second time, and what it buys is a
 * bound that is one number rather than a second data structure keeping order.
 */
const COUNTED_CAP = 500;

export function createImpressionQueue(opts: ImpressionQueueOptions = {}): ImpressionQueue {
  const readOrigin = opts.origin ?? (() => sponsoredOrigin());
  const readToken = opts.token ?? (async () => null);
  const now = opts.now ?? (() => Date.now());
  const waiting: ImpressionEvent[] = [];
  const counted = new Set<string>();
  let timer: ReturnType<typeof setTimeout> | null = null;
  /** The door answered 404: it is not built yet, and nothing more is sent this session. */
  let missing = false;
  /** Flushes run one after another, so two of them cannot send the same batch twice. */
  let work: Promise<void> = Promise.resolve();

  function disarm(): void {
    if (timer !== null) {
      clearTimeout(timer);
      timer = null;
    }
  }

  function arm(): void {
    if (timer !== null) return;
    timer = setTimeout(() => {
      timer = null;
      void flush();
    }, IMPRESSION_FLUSH_MS);
    // A node timer that would hold a process open is not worth a session's impressions. In a browser
    // this is a number and there is nothing to call, which is what the optional call says.
    (timer as unknown as { unref?: () => void }).unref?.();
  }

  function note(ask: ImpressionAsk): boolean {
    if (missing) return false;
    const sponsorId = sponsorImpressionId(ask.sponsor);
    if (!sponsorId) return false;
    const key = `${ask.kind}|${sponsorId}|${ask.rowId ?? ""}`;
    if (counted.has(key)) return false;
    if (counted.size >= COUNTED_CAP) counted.clear();
    counted.add(key);
    const event: ImpressionEvent = { kind: ask.kind, sponsorId, at: new Date(now()).toISOString() };
    if (ask.placement) event.placement = ask.placement;
    if (ask.taskId) event.taskId = ask.taskId;
    waiting.push(event);
    if (waiting.length >= IMPRESSION_BATCH) void flush();
    else arm();
    return true;
  }

  async function send(keepalive: boolean): Promise<void> {
    if (missing || !waiting.length) return;
    const origin = readOrigin();
    const batch = waiting.splice(0, IMPRESSION_MAX_BATCH);
    if (!origin) return;
    // A SIGNED-OUT BROWSER COUNTS NOTHING. The door takes the same credential a chat call takes, and
    // there is no second, weaker one: the batch is dropped rather than held, because a queue kept for
    // a sign-in that may never come is a queue that reports a morning's impressions at teatime.
    let token: string | null = null;
    try {
      token = await readToken();
    } catch {
      /* a vault that would not open is a browser with no bearer, which is the line below */
    }
    if (!token) return;
    try {
      const res = await (opts.send ?? fetch)(`${origin}${IMPRESSIONS_PATH}`, {
        method: "POST",
        headers: { "content-type": "application/json", authorization: `Bearer ${token}` },
        body: JSON.stringify({ events: batch }),
        keepalive,
      });
      // NOT BUILT YET (the worker round this ships against), or built and then withdrawn. Either
      // way this browser stops asking: a missing door answered once is a missing door.
      if (res.status === 404 || res.status === 405 || res.status === 501) {
        missing = true;
        waiting.length = 0;
      }
    } catch {
      /* offline, or a pool that refused: the batch is gone, and the sentence on screen is fine */
    }
  }

  function flush(how: { keepalive?: boolean } = {}): Promise<void> {
    disarm();
    work = work.then(() => send(Boolean(how.keepalive))).then(() => {
      // More than one batch's worth was waiting: the rest leaves on the ordinary timer rather than
      // in a second call now, which is what keeps a burst from becoming a burst of requests.
      if (waiting.length) arm();
    });
    return work;
  }

  return {
    note,
    flush,
    pending: () => waiting.length,
    reset: () => {
      disarm();
      waiting.length = 0;
      counted.clear();
      missing = false;
    },
  };
}

/**
 * THE ONE QUEUE THIS TAB COUNTS THROUGH.
 *
 * One tab draws one thread and one widget, and two queues over one door would be two batches, two
 * dedupe sets and a sponsor counted twice for one line. The token reader is empty until
 * `wireSponsoredImpressions` fills it, which `state/sponsored.ts` does at boot.
 */
let readPersonToken: (() => Promise<string | null>) | null = null;

export const sponsoredImpressions: ImpressionQueue = createImpressionQueue({
  token: async () => (readPersonToken ? readPersonToken() : null),
});

/** The store hands the queue its bearer. Pass null to take it back (a sign-out does). */
export function wireSponsoredImpressions(reader: (() => Promise<string | null>) | null): void {
  readPersonToken = reader;
}

/** Count one showing on this tab's queue. See `ImpressionQueue.note`. */
export function noteSponsorImpression(ask: ImpressionAsk): boolean {
  return sponsoredImpressions.note(ask);
}

/**
 * THE LAST CALL A PAGE MAKES, and the only one that may outlive it.
 *
 * `pagehide` and not `unload`: a page put into the back/forward cache never fires `unload`, and a
 * browser that killed the tab fires neither, which is why the ordinary two-second flush exists at
 * all. `keepalive` is what lets the request finish after the document is gone.
 */
export function watchPageHideForImpressions(target: EventTarget | undefined = globalThis as EventTarget): () => void {
  if (!target || typeof target.addEventListener !== "function") return () => {};
  const onHide = (): void => {
    void sponsoredImpressions.flush({ keepalive: true });
  };
  target.addEventListener("pagehide", onHide);
  return () => target.removeEventListener("pagehide", onHide);
}

// ── The wheel's sponsors ──────────────────────────────────────────────────────────────────────────

/**
 * `{ sponsors: [...] }` read into the shape the line already draws.
 *
 * A row with no name is no row: the line is a sentence with a name in it. An `anonymous` row is
 * dropped for the same reason (a sponsor who asked not to be credited is not a credit line), and
 * a url that is not one a browser would open is left off rather than drawn as a dead link, which is
 * the rule `readSponsoredBalance` keeps for the same fields on the headers.
 */
export function readRotationSponsors(body: unknown): Sponsor[] {
  const rows = ((body ?? {}) as { sponsors?: unknown }).sponsors;
  if (!Array.isArray(rows)) return [];
  const out: Sponsor[] = [];
  for (const raw of rows) {
    if (!raw || typeof raw !== "object") continue;
    const o = raw as Record<string, unknown>;
    if (o.anonymous === true) continue;
    const name = typeof o.name === "string" ? o.name.trim() : "";
    if (!name) continue;
    const sponsor: Sponsor = { name };
    const id = typeof o.id === "string" ? o.id.trim() : "";
    if (id) sponsor.id = id;
    const url = webUrl(o.url);
    if (url) sponsor.url = url;
    const handle = typeof o.handle === "string" ? o.handle.trim() : "";
    if (handle) sponsor.handle = handle;
    const profile = webUrl(o.profileUrl);
    if (profile) sponsor.profileUrl = profile;
    out.push(sponsor);
  }
  return out;
}

/** An address a browser will actually open, or `""`. `javascript:` is not one. */
function webUrl(raw: unknown): string {
  const value = typeof raw === "string" ? raw.trim() : "";
  return /^https?:\/\//i.test(value) ? value : "";
}

let wheel: { origin: string; at: number; rows: Sponsor[] } | null = null;
let wheelInFlight: { origin: string; work: Promise<Sponsor[]> } | null = null;

/**
 * THE SPONSORS THE LINE MAY TURN TO, read at most once a minute.
 *
 * A FAILED READ IS CACHED TOO, which is the opposite of what `sponsoredCatalog` does with its
 * models, and deliberately: a catalogue that could not be read is a brain that cannot answer, and
 * this is a decoration. The door may simply not exist yet, and an empty answer remembered for a
 * minute is what stops a thread of twenty answers from making twenty 404s.
 */
export async function sponsorRotation(origin: string = sponsoredOrigin(), at: number = Date.now()): Promise<Sponsor[]> {
  if (!origin) return [];
  if (wheel && wheel.origin === origin && at - wheel.at < ROTATION_CACHE_MS) return wheel.rows;
  if (wheelInFlight?.origin === origin) return wheelInFlight.work;
  const work = fetchRotation(origin).then((rows) => {
    wheel = { origin, at, rows };
    wheelInFlight = null;
    return rows;
  });
  wheelInFlight = { origin, work };
  return work;
}

async function fetchRotation(origin: string): Promise<Sponsor[]> {
  try {
    const res = await fetch(`${origin}${ROTATION_PATH}?limit=${ROTATION_LIMIT}`, {
      headers: { accept: "application/json" },
    });
    if (!res.ok) return [];
    return readRotationSponsors(await res.json());
  } catch {
    return [];
  }
}

/** Test seam, and what a change of pool calls: the next read asks the door again. */
export function resetSponsorRotation(): void {
  wheel = null;
  wheelInFlight = null;
}

// ── The wheel ─────────────────────────────────────────────────────────────────────────────────────

/** Who is on the line right now, and whether that is the sponsor who actually paid for the answer. */
export interface SponsorShown {
  sponsor: Sponsor;
  /** True for every sponsor that is not the payer: the line then reads "also sponsored by …". */
  rotated: boolean;
}

export interface SponsorRotator {
  /**
   * The payer of the answer the line is under, shown from this moment. Answers a RUN number: every
   * later call names the run it belongs to, so a line that is being taken down cannot stop the line
   * that has just taken over, which is exactly what happens when a new answer arrives.
   */
  start(paid: Sponsor | null): number;
  /** The feed answered. The payer is dropped out of it: nobody appears twice on one wheel. */
  offer(rows: Sponsor[], run?: number): void;
  /** A moment passed. Turns the wheel when the hold is up, and answers who is on the line now. */
  tick(run?: number): SponsorShown | null;
  /** Who is on the line now, without turning anything. */
  current(): SponsorShown | null;
  /** The same, but only when the wheel is about THIS answer's payer. Null when it is about another. */
  shownFor(paid: Sponsor | null | undefined): SponsorShown | null;
  /** The tab came back: whoever is on the line gets their five seconds from now. */
  resume(run?: number): void;
  /** Nobody is on the line. A stale run stops nothing. */
  stop(run?: number): void;
}

/**
 * THE WHEEL, with the clock handed in.
 *
 * It owns no timer of its own, which is what makes it testable and what makes the pausing simple:
 * the component ticks it while the document is visible and stops ticking when it is not, and a wheel
 * that is not ticked does not turn. `[the payer, …the feed]` is the order, and index 0 is the payer.
 */
export function createSponsorRotator(opts: { now?: () => number; holdMs?: number } = {}): SponsorRotator {
  const now = opts.now ?? (() => Date.now());
  const holdMs = opts.holdMs ?? SPONSOR_HOLD_MS;
  let paid: Sponsor | null = null;
  let others: Sponsor[] = [];
  let index = 0;
  let shownAt = 0;
  let run = 0;

  const wheelOf = (): Sponsor[] => (paid ? [paid, ...others] : []);
  const shown = (): SponsorShown | null => {
    const rows = wheelOf();
    const sponsor = rows[index] ?? rows[0];
    return sponsor ? { sponsor, rotated: index > 0 } : null;
  };
  const mine = (asked: number | undefined): boolean => asked === undefined || asked === run;

  return {
    start(next: Sponsor | null): number {
      paid = next;
      others = [];
      index = 0;
      shownAt = now();
      run += 1;
      return run;
    },
    offer(rows: Sponsor[], asked?: number): void {
      if (!mine(asked) || !paid) return;
      others = rows.filter((row) => !sameSponsor(row, paid));
    },
    tick(asked?: number): SponsorShown | null {
      if (!mine(asked)) return null;
      const rows = wheelOf();
      if (rows.length > 1 && now() - shownAt >= holdMs) {
        index = (index + 1) % rows.length;
        shownAt = now();
      }
      return shown();
    },
    current: shown,
    shownFor(asked: Sponsor | null | undefined): SponsorShown | null {
      return paid && sameSponsor(paid, asked) ? shown() : null;
    },
    resume(asked?: number): void {
      if (mine(asked)) shownAt = now();
    },
    stop(asked?: number): void {
      if (!mine(asked)) return;
      paid = null;
      others = [];
      index = 0;
    },
  };
}

/**
 * THE ONE WHEEL A TAB TURNS.
 *
 * Only the LAST answer's line rotates, and there is exactly one last answer, so one shared wheel is not a shortcut: it is the
 * shape of the thing. The thread and the widget drawing that same answer therefore show the same
 * sponsor at the same moment rather than two names in two places.
 */
export const sponsorRotator: SponsorRotator = createSponsorRotator();
