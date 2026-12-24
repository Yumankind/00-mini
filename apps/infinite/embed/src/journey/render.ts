/**
 * THE JOURNEY, IN WORDS — twice, for two different readers.
 *
 * *"one consolidated timeline per visitor on the owner's side, mixing the journey with the chat the
 * visitor had with the site's agent"*, and *"why is checkout broken?"* answered with the actual error.
 * Those are two readers of one buffer:
 *
 *   · `renderJourney` → the OWNER, in the tail of the transcript that already travels with every
 *     message. The worker has no separate
 *     journey field and does not need one — the timeline the owner wanted is the chat and the journey
 *     in one block, which is exactly what a transcript with a tail is.
 *   · `journeyContext` → the MODEL, as run context, per turn.
 *
 * ── UNTRANSLATED, BOTH OF THEM, AND FOR THE SAME REASON `renderTranscript` IS ─────────────────────
 *
 * `visitor:` and `agent:` are not translated because they are the field names of a record an owner
 * greps, not words on a visitor's screen. `clicked`, `scrolled` and `error` are the same kind of word.
 * The ONE thing a person sees is the heading over the block, and that is keyed and passed in by the
 * caller rather than read here — this file has no `t` and therefore no i18n import in `e.js`'s hot
 * path at all.
 *
 * ── THE CLOCK IS ELAPSED, NOT WALL ────────────────────────────────────────────────────────────────
 *
 * `mm:ss` since the session started. A wall clock would need a timezone nobody in this browser can be
 * sure of and would tell the owner what hour it was in a place they may not be; the elapsed clock says
 * the thing a timeline is for — *they read for four minutes and then hit the error*.
 */

import { isFault, type JourneyEvent } from "./journey.js";

/** How many lines travel with an owner message. Forty is a visit, not a log. */
export const JOURNEY_LINES = 40;
/** How many the MODEL is told about, per turn. Fifteen is the recent path; more is context it pays for. */
export const CONTEXT_LINES = 15;
/** How many errors the model is told about. Three is "what is broken here". */
export const CONTEXT_ERRORS = 3;

/** `mm:ss`, and `h:mm:ss` past an hour — a visit that long has earned the extra field. */
export function clock(ms: number): string {
  const total = Math.max(0, Math.floor(ms / 1000));
  const s = String(total % 60).padStart(2, "0");
  const m = Math.floor(total / 60) % 60;
  const h = Math.floor(total / 3600);
  return h ? `${h}:${String(m).padStart(2, "0")}:${s}` : `${m}:${s}`;
}

const times = (event: JourneyEvent): string => ((event.count ?? 1) > 1 ? ` (×${event.count})` : "");

/** One event, as one line, WITHOUT its clock — so the two renderers can put their own in front. */
export function describe(event: JourneyEvent): string {
  switch (event.k) {
    case "page":
      return event.path ?? "/";
    case "click": {
      const words = event.text ? ` "${event.text}"` : "";
      const where = event.sel && event.sel.startsWith("#") ? ` (${event.sel})` : "";
      return `clicked ${event.role ?? "thing"}${words}${where}`;
    }
    case "scroll":
      return `scrolled ${event.depth ?? 0}%`;
    case "resize":
      return `resized to ${event.w ?? 0}×${event.h ?? 0}`;
    case "hidden":
      return "left the tab";
    case "visible":
      return "came back";
    case "chat":
      return `${event.who === "agent" ? "agent" : "visitor"}: ${event.text ?? ""}`;
    case "resource":
      return `failed to load ${event.tag ?? "a file"} ${event.url ?? ""}${times(event)}`.trim();
    case "request":
      return `request failed ${event.method ? `${event.method} ` : ""}${event.url ?? ""} → ${
        event.status ? event.status : "no answer"
      }${times(event)}`;
    case "csp":
      return `blocked by the site's security policy (${event.dir ?? "?"}) ${event.url ?? ""}${times(event)}`;
    case "error":
    case "warn": {
      const times = (event.count ?? 1) > 1 ? ` (×${event.count})` : "";
      const where = event.src ? ` at ${event.src}${event.line ? `:${event.line}` : ""}` : "";
      return `${event.k === "warn" ? "warning" : "error"} ${event.msg ?? ""}${where}${times}`;
    }
  }
}

/** The last `limit` events, each as `mm:ss <what happened>`. Empty in, empty out. */
export function renderJourney(events: JourneyEvent[], limit = JOURNEY_LINES): string {
  return events
    .slice(-Math.max(0, limit))
    .map((event) => `${clock(event.t)} ${describe(event)}`)
    .join("\n");
}

/**
 * THE BLOCK THAT RIDES ON THE TRANSCRIPT, bounded by `room` characters and never half a line.
 *
 * The transcript is clipped to the WORKER's `maxTranscriptLength` and the journey has to fit inside
 * that same number — there is no second field on the wire and adding one would be a worker change for
 * a thing the transcript already carries. So the caller asks for a tail of at most `room`, subtracts
 * what it got, and gives the rest to the chat: the conversation keeps its END (where the ask is) and
 * the journey keeps its end (where the visitor is now), which are the two halves anybody reads.
 *
 * `heading` is the caller's, translated, because it is the one line on this block a PERSON reads.
 */
export function journeyTail(events: JourneyEvent[], heading: string, room: number): string {
  if (room <= 0 || !events.length) return "";
  const head = `\n\n${heading}\n`;
  if (head.length >= room) return "";
  let lines = events.slice(-JOURNEY_LINES).map((event) => `${clock(event.t)} ${describe(event)}`);
  // Whole lines, dropped from the TOP: the newest thing the visitor did is the thing the owner is
  // reading the block for, and half a line is a line that says something else.
  while (lines.length && head.length + lines.join("\n").length > room) lines.shift();
  return lines.length ? head + lines.join("\n") : "";
}

/**
 * WHAT THE MODEL IS TOLD, per turn, when `telemetry` or `errorsToAgent` is on.
 *
 * Two blocks and nothing else: where they have been, and what the page is complaining about. The second
 * one is the whole point of the feature — a visitor asking "why can't I check out?" on a page that has
 * just thrown `TypeError: cart.total is not a function` is a question with an answer in the room.
 *
 * English and unkeyed like every other line of `systemContext()`: it is what the model reads, not what
 * a person reads, and `answerLanguageLine()` is what makes the ANSWER come back in their language.
 */
export function journeyContext(events: JourneyEvent[]): string {
  if (!events.length) return "";
  const path = events.filter((e) => !isFault(e.k)).slice(-CONTEXT_LINES);
  const errors = events.filter((e) => isFault(e.k)).slice(-CONTEXT_ERRORS);
  const blocks: string[] = [];
  if (path.length) {
    blocks.push(
      ["The visitor's recent path on this site:", ...path.map((e) => `${clock(e.t)} ${describe(e)}`)].join("\n"),
    );
  }
  if (errors.length) {
    blocks.push(
      // Short on purpose: every character of `systemContext()` is in `e.js`, and the two things the
      // model has to be told are whose errors these are and that it may not invent a fix.
      ["Recent errors and failures on this page (the PAGE's, not yours; never invent a fix):", ...errors.map(describe)].join(
        "\n",
      ),
    );
  }
  return blocks.join("\n\n");
}
