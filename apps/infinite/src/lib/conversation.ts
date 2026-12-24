/**
 * AgentEvents → the rows the conversation pane draws.
 *
 * WHY A PURE REDUCER OVER THE EVENT BUS. The contract's `AgentEvent` union (packages/agent-runtime/
 * src/api.ts) is the ONLY thing the UI is allowed to know about a turn, and it arrives as a stream of
 * small facts, not as a transcript. Turning that stream into rows is the whole of the view's logic —
 * which deltas belong to which bubble, which tool calls collapse into one line, where a provider's
 * footer goes — so it lives here, testable without a browser, and the component only paints.
 *
 * TOOL ROWS COLLAPSE the way the 00 web UI's do (packages/web-vue/src/components/SessionThread.vue):
 * consecutive calls of the SAME tool become one mono line with a count, because "read ×7" is what the
 * person needs and seven identical lines is what they get otherwise.
 */
import type { AgentEvent, PermissionTier } from "@00/agent-runtime";
import { parseSponsorFooter, type Sponsor } from "@00/agent-models";
import { fileRefOf } from "./file-preview.js";
import type { BrainStamp } from "./model-chip.js";

/** What became of one document in a tool row — see `touched` on the row. */
export interface FileTouch {
  /** Calls on it still in flight. */
  running: number;
  /** How many calls on it succeeded. Zero means there is nothing to show yet. */
  done: number;
  /** The most recent call on it failed. */
  failed: boolean;
  /** The output of the most recent SUCCESSFUL call on it — its own, never another call's. */
  detail?: string;
}

/** A picture attached to a sent message, as the row draws it: a thumbnail and the path it was written to. */
export interface RowImage {
  url: string;
  path: string;
}

export type Row =
  | { kind: "user"; id: string; text: string; images?: RowImage[] }
  /**
   * `by` is B20's line under the answer: which brain wrote it, from `model_started`. `sponsor` is
   * WHO PAID for it, read out of the provider's footer (`parseSponsorFooter`) — it sits on the
   * answer rather than in a row of its own so that the two receipts, which brain and whose money,
   * are drawn together under the sentence they are about.
   */
  | { kind: "agent"; id: string; text: string; streaming: boolean; by?: BrainStamp; sponsor?: Sponsor }
  /**
   * A6: what the run is waiting on while nothing else is happening — a model download, mostly.
   *
   * It is NOT an event: readiness is polled, not pushed, so this row is written by `setStatus` from
   * outside the reducer. The reducer's only job is to take it away the moment anything real arrives,
   * which is what makes it "turn into the answer" rather than sit above one.
   */
  | { kind: "status"; id: string; text: string; percent: number | null }
  | {
      kind: "tool";
      id: string;
      name: string;
      calls: number;
      running: number;
      failed: number;
      /** Total wall time of the completed calls in this row. */
      ms: number;
      /** The last output or error, shown when the row is expanded. */
      detail?: string;
      /**
       * THE DOCUMENTS THIS ROW TOUCHED (additive, 2026-09-11 — the inline file cards).
       *
       * The path comes off `tool_started.args`, which the reducer used to throw away: a row knew a
       * tool had been called `write` three times and not which three files, so the thread could say
       * "Edited 3 files" and could not show one of them. Only the path is kept, and only for the
       * three tools that name a readable document (`lib/file-preview.ts` says which and why) — not
       * the arguments, because a `write`'s arguments are the whole file and a session's rows are not
       * where a second copy of every file the agent wrote belongs.
       */
      paths?: string[];
      /**
       * EACH DOCUMENT'S OWN OUTCOME, paired by CALL ID (2026-09-24).
       *
       * `detail` above is the row's LAST output, which is the right thing for the open activity card
       * and the wrong thing for a file card: a row of seven `write` calls handed every one of its
       * seven cards the output of whichever call finished last, so `notes.md` showed "Wrote 1488
       * characters to files/kinds/page.html". And a card mounted the instant the call STARTED read a
       * file the call had not written yet, and said the file was "no longer in the workspace".
       *
       * So each path remembers the call that is touching it (`callPaths`), and `touched[path]` is
       * written when THAT call ends: `done` counts its successes (the card is drawn after the first,
       * and redrawn after each later one), `detail` is its own output, `failed` says the last call
       * on it failed. `lib/activity.ts` (`filesOf`) reads this and nothing else when it is present.
       */
      touched?: Record<string, FileTouch>;
      /** callId → the document that call is about, for the calls in this row that name one. */
      callPaths?: Record<string, string>;
    }
  | { kind: "footer"; id: string; text: string }
  /**
   * `openChip` marks the one error a person can act on right here: nothing is ready to answer.
   *
   * `topUp` is the second such mark (2026-09-19): the sponsored pool could not pay and this person
   * MAY pay for themself, so the way on is a press rather than a page to go and find. It is a flag
   * and not a url because the trip is a store's to start (`startSponsoredTopUp` remembers the
   * balance before it sends the browser out), and a reducer holds no addresses.
   */
  | { kind: "error"; id: string; text: string; openChip?: boolean; topUp?: boolean };

export interface ConversationState {
  rows: Row[];
  /** callId → the id of the tool row it was folded into. */
  rowByCall: Record<string, string>;
  /** Monotonic counter behind the row ids: reproducible, and no randomness in a reducer. */
  seq: number;
  /** The last `model_started`, stamped onto the next bubble opened — B20's answered-by line. */
  brain: BrainStamp | null;
}

export function emptyConversation(): ConversationState {
  return { rows: [], rowByCall: {}, seq: 0, brain: null };
}

/**
 * `Omit<Row, "id">` collapses a union into its common keys, which is not what a row builder wants —
 * it has to stay a union of the five shapes minus their id. Distributing over the union is the fix.
 */
type RowInit = Row extends infer R ? (R extends Row ? Omit<R, "id"> : never) : never;

function withRow(state: ConversationState, row: RowInit): ConversationState {
  const seq = state.seq + 1;
  return { ...state, seq, rows: [...state.rows, { ...row, id: `r${seq}` } as Row] };
}

function replaceRow(state: ConversationState, id: string, next: Row): ConversationState {
  return { ...state, rows: state.rows.map((r) => (r.id === id ? next : r)) };
}

export function pushUser(state: ConversationState, text: string, images: RowImage[] = []): ConversationState {
  return withRow(state, images.length ? { kind: "user", text, images } : { kind: "user", text });
}

export function pushError(state: ConversationState, text: string, openChip = false, topUp = false): ConversationState {
  return withRow(state, { kind: "error", text, openChip, topUp });
}

/**
 * A6's live row, written from OUTSIDE the event stream (readiness is polled, not emitted).
 *
 * One at a time, always last: a second download line under the first would read as two downloads.
 * `null` takes it away, which is what a run's end does when no answer ever arrived.
 */
export function setStatus(
  state: ConversationState,
  status: { text: string; percent: number | null } | null,
): ConversationState {
  const existing = state.rows.find((r) => r.kind === "status");
  if (!status) {
    return existing ? { ...state, rows: state.rows.filter((r) => r.kind !== "status") } : state;
  }
  if (existing) {
    if (existing.kind === "status" && existing.text === status.text && existing.percent === status.percent) return state;
    return replaceRow(state, existing.id, { ...existing, ...status } as Row);
  }
  return withRow(state, { kind: "status", ...status });
}

/** Anything real arriving retires the status row: the download became an answer. */
function clearStatus(state: ConversationState): ConversationState {
  return state.rows.some((r) => r.kind === "status") ? setStatus(state, null) : state;
}

/** The row a delta belongs to: the last agent bubble, but only while it is still streaming. */
function openAgentRow(state: ConversationState): (Row & { kind: "agent" }) | null {
  const last = state.rows[state.rows.length - 1];
  return last && last.kind === "agent" && last.streaming ? last : null;
}

function stamp(state: ConversationState): BrainStamp | undefined {
  return state.brain ?? undefined;
}

/** One path per row, in the order they were touched: the same file written twice is one card. */
function addPath(existing: string[] | undefined, path: string): string[] {
  const list = existing ?? [];
  return list.includes(path) ? list : [...list, path];
}

type ToolRowOf = Row & { kind: "tool" };

/** The row with `callId` now touching `path`: its touch marked running, the call remembered. */
function startTouch(row: ToolRowOf, callId: string, path: string): Pick<ToolRowOf, "touched" | "callPaths"> {
  const before = row.touched?.[path] ?? { running: 0, done: 0, failed: false };
  return {
    touched: { ...row.touched, [path]: { ...before, running: before.running + 1 } },
    callPaths: { ...row.callPaths, [callId]: path },
  };
}

/** The row with the call `callId` ended — its own path's touch updated, nobody else's. */
function endTouch(row: ToolRowOf, callId: string, ok: boolean, output: string): Pick<ToolRowOf, "touched"> | null {
  const path = row.callPaths?.[callId];
  const before = path ? row.touched?.[path] : undefined;
  if (!path || !before) return null;
  const running = Math.max(0, before.running - 1);
  const after: FileTouch = ok
    ? { running, done: before.done + 1, failed: false, detail: output }
    : { ...before, running, failed: true };
  return { touched: { ...row.touched, [path]: after } };
}

function openToolRow(state: ConversationState, name: string): (Row & { kind: "tool" }) | null {
  const last = state.rows[state.rows.length - 1];
  return last && last.kind === "tool" && last.name === name ? last : null;
}

/**
 * THE OTHER HALF OF WHO PAID, which does not travel on the event bus (2026-09-19).
 *
 * The footer is PROSE and the headers are STRUCTURE, and each knows something the other does not: the
 * footer is the only place the handle is worded ("X @youfoundbruno" and not a bare account id), and
 * the headers are the only place the two addresses exist at all. The frozen `model_completed` carries
 * the footer and nothing else, so the headers reach this reducer the way `lib/sponsored-balance.ts`
 * says they reach everything else, beside the contract rather than through it, and are handed in
 * here as an argument so that the reducer itself stays pure.
 *
 * `sole` is "this was the only sponsor the headers named for this answer", which is what makes a
 * sponsor whose header name and footer name are spelled differently still linkable without this
 * module guessing that two different names are one person.
 */
export interface SponsorLinks {
  sponsor: Sponsor | null;
  sole: boolean;
  /**
   * The bare model that actually wrote this answer, where the headers named one (2026-09-19).
   *
   * It is the SECOND thing only the headers know, and it is here rather than in a seam of its own
   * because it is the same fact from the same place about the same answer: the pool's response to
   * the spend. Null for a pool that did not say, which is every pool until the model policy round
   * ships, and for every provider that is not the sponsored one. Optional, like every other
   * additive field on this contract: a caller written before the round still type-checks.
   */
  model?: string | null;
}

/**
 * The footer's sponsor, given the addresses and the id the headers knew, and NOTHING ELSE.
 *
 * The footer stays canonical for the WORDS, because the words are what was actually printed under
 * the answer. The headers are read for the two urls, for a handle the footer did not carry and for
 * the sponsor row's own id, and only when the two are talking about the same sponsor: same name, or
 * the one sponsor this answer's headers named. A part with no address is left as text, which is the
 * honest drawing of "nobody said where this points".
 *
 * THE ID IS ON THE HEADERS AND NOWHERE ELSE (2026-09-19). A footer is a sentence, and an id read out
 * of a sentence is a guess; `x-sponsored-sponsor-id` is the fact, and it is what the impressions of
 * `lib/sponsored-impressions.ts` are counted against. Without this line every count would fall back
 * to the `/s/<id>` inside a url, which only a sponsor credited on the pool itself has.
 */
export function linkSponsor(footer: Sponsor | null, links?: SponsorLinks | null): Sponsor | null {
  const head = links?.sponsor;
  if (!footer || !head) return footer;
  const same = head.name.trim().toLowerCase() === footer.name.trim().toLowerCase();
  if (!same && !links?.sole) return footer;
  const merged: Sponsor = { ...footer };
  if (!merged.id && head.id) merged.id = head.id;
  if (!merged.url && head.url) merged.url = head.url;
  if (!merged.handle && head.handle) merged.handle = head.handle;
  if (merged.handle && head.profileUrl) merged.profileUrl = head.profileUrl;
  return merged;
}

/**
 * THE MODEL ON A SPONSORED ANSWER'S RECEIPT, CORRECTED TO THE ONE THAT WROTE IT (2026-09-19).
 *
 * The stamp is taken from `model_started`, which carries the id this app ASKED FOR, and on the
 * sponsored road that id is a routing instruction: it always carries the pool's `sponsored/` prefix,
 * and under an app's model policy it may be `sponsored/auto`, which is the name of a rule and not of
 * a model. Neither is something to print under somebody's answer.
 *
 * So the header wins where there is one, and the requested id is the fallback. `answeredByLine` is
 * what strips and hides, because the line is also drawn while the answer is still streaming, which
 * is before this runs at all. Every other provider is untouched: their ids are what those models are
 * called everywhere, including on their invoices.
 */
function nameSponsoredModel(state: ConversationState, model: string | null): ConversationState {
  if (!model) return state;
  const last = state.rows[state.rows.length - 1];
  if (!last || last.kind !== "agent" || last.by?.providerId !== "sponsored") return state;
  return replaceRow(state, last.id, { ...last, by: { ...last.by, model } });
}

export function reduceEvent(input: ConversationState, event: AgentEvent, links?: SponsorLinks | null): ConversationState {
  // Every event below is proof that the run got past whatever the status row was waiting on.
  const state = event.type === "model_started" ? input : clearStatus(input);
  switch (event.type) {
    case "agent_delta": {
      const open = openAgentRow(state);
      if (!open) return withRow(state, { kind: "agent", text: event.text, streaming: true, by: stamp(state) });
      return replaceRow(state, open.id, { ...open, text: open.text + event.text });
    }
    case "agent_message": {
      const open = openAgentRow(state);
      /**
       * AN EMPTY FINAL MESSAGE TAKES THE BUBBLE AWAY (QA 2026-09-11, B3).
       *
       * The runtime emits `{ text: "", final: true }` for a turn whose whole answer was a tool call
       * — the deltas streamed the raw JSON into this bubble while it was typed, and the parsed text
       * is nothing. "Replace your accumulation with this" means replace it with nothing, and a row
       * holding nothing draws as an empty bubble above the activity card for the call that ran. So
       * the row goes, and what the person is left with is the card, which is what happened.
       */
      if (!event.text) return open ? { ...state, rows: state.rows.filter((r) => r.id !== open.id) } : state;
      // The whole message, once: it repeats every delta of the same message, so the accumulation is
      // replaced rather than added to, and the bubble stops streaming.
      if (!open) return withRow(state, { kind: "agent", text: event.text, streaming: false, by: stamp(state) });
      return replaceRow(state, open.id, { ...open, text: event.text, streaming: false });
    }
    /**
     * B20: which brain answered. Remembered rather than drawn, because it arrives BEFORE the bubble
     * it belongs to — and because a run that falls through to a second provider mid-way stamps each
     * bubble with the brain that actually wrote it rather than with the run's last one.
     */
    case "model_started":
      return { ...state, brain: { providerId: event.providerId, model: event.model, brainClass: event.brainClass } };
    case "tool_started": {
      // The document this call is about, when it is about one — see `paths` on the tool row.
      const ref = fileRefOf(event.name, event.args ?? {});
      const open = openToolRow(state, event.name);
      if (open) {
        const next = {
          ...open,
          calls: open.calls + 1,
          running: open.running + 1,
          ...(ref ? { paths: addPath(open.paths, ref.path), ...startTouch(open, event.callId, ref.path) } : {}),
        };
        return {
          ...replaceRow(state, open.id, next),
          rowByCall: { ...state.rowByCall, [event.callId]: open.id },
        };
      }
      const seq = state.seq + 1;
      const id = `r${seq}`;
      return {
        ...state,
        seq,
        rows: [
          ...state.rows,
          {
            kind: "tool",
            id,
            name: event.name,
            calls: 1,
            running: 1,
            failed: 0,
            ms: 0,
            ...(ref
              ? {
                  paths: [ref.path],
                  touched: { [ref.path]: { running: 1, done: 0, failed: false } },
                  callPaths: { [event.callId]: ref.path },
                }
              : {}),
          },
        ],
        rowByCall: { ...state.rowByCall, [event.callId]: id },
      };
    }
    case "tool_completed": {
      const id = state.rowByCall[event.callId];
      const row = state.rows.find((r) => r.id === id);
      if (!row || row.kind !== "tool") return state;
      return replaceRow(state, id, {
        ...row,
        ...endTouch(row, event.callId, true, event.output),
        running: Math.max(0, row.running - 1),
        ms: row.ms + event.ms,
        detail: event.output,
      });
    }
    case "tool_failed": {
      const id = state.rowByCall[event.callId];
      const row = state.rows.find((r) => r.id === id);
      if (!row || row.kind !== "tool") return state;
      return replaceRow(state, id, {
        ...row,
        ...endTouch(row, event.callId, false, event.error),
        running: Math.max(0, row.running - 1),
        failed: row.failed + 1,
        detail: event.error,
      });
    }
    case "model_completed": {
      // WHAT ACTUALLY ANSWERED, written onto the receipt before anything else is decided.
      //
      // It is done HERE and not at `model_started` because the fact does not exist yet up there: the
      // id this app sends may be the app's own auto rule, and which model that became is on the
      // RESPONSE. This is the first moment the answer's headers and the answer's row both exist, so
      // it is where the two are joined, exactly as the sponsor's addresses are joined below.
      const named = nameSponsoredModel(state, links?.model ?? null);
            // A footer that NAMES A SPONSOR is stamped onto the answer it belongs to, so the thread can
      // draw the name as a link beside the brain that wrote it; every other footer keeps the row it
      // has always had (the runtime's own `OWN_TOOLS_FOOTER` is one, and it names nobody). And a
      // sponsored footer arriving when the last row is not an answer — a turn that was all tool
      // calls — falls back to that row too, because there is no sentence for it to sit under.
      //
      // `links` is where the name and the handle get their addresses (`linkSponsor` above): the line
      // is worded by the footer and pointed by the headers of the same answer.
      if (!event.footer) return named;
      const sponsor = linkSponsor(parseSponsorFooter(event.footer), links);
      const last = named.rows[named.rows.length - 1];
      if (sponsor && last && last.kind === "agent") return replaceRow(named, last.id, { ...last, sponsor });
      return withRow(named, { kind: "footer", text: event.footer });
    }
    case "error":
      return withRow(state, { kind: "error", text: event.message });
    default:
      // permission_*, file_changed and command_* are consumed by other panes.
      return state;
  }
}

/**
 * Closes any bubble left streaming when a run ends (final, aborted or failed alike), and takes the
 * status row with it: a download the run was waiting on is not still being waited on once the run
 * is over, whatever became of it.
 */
export function settle(state: ConversationState): ConversationState {
  const cleared = clearStatus(state);
  const open = openAgentRow(cleared);
  if (!open) return cleared;
  return replaceRow(cleared, open.id, { ...open, streaming: false });
}

export function toolRowLabel(row: Row & { kind: "tool" }): string {
  const times = row.calls > 1 ? ` ×${row.calls}` : "";
  if (row.running > 0) return `${row.name}${times}`;
  if (row.failed > 0) return `${row.name}${times} · failed`;
  return `${row.name}${times}`;
}

export function toolRowState(row: Row & { kind: "tool" }): "running" | "failed" | "done" {
  if (row.running > 0) return "running";
  return row.failed > 0 ? "failed" : "done";
}

/**
 * THE ANSWER A THREAD ENDED ON, or null while it has not ended on one.
 *
 * Its one reader is the website task card: an agent that was asked
 * to do a visitor's task offers its final message back to the owner as the reply to send, and "final"
 * has to mean final — a bubble still streaming is half a sentence, and half a sentence offered as an
 * answer to a stranger is worse than no offer at all. So a streaming row answers null, and so does a
 * run that ended in an error or in tool calls with nothing said.
 */
export function finalAgentText(rows: Row[]): string | null {
  for (let i = rows.length - 1; i >= 0; i -= 1) {
    const row = rows[i];
    if (row.kind !== "agent") continue;
    if (row.streaming) return null;
    return row.text.trim() ? row.text : null;
  }
  return null;
}

/** The three tiers in the platform's own vocabulary, for the approvals modal's headline. */
export const TIER_HEADLINE: Record<PermissionTier, string> = {
  safe: "A safe step",
  confirm: "Your agent wants to make a change",
  "high-risk": "Your agent wants to do something with consequences",
};
