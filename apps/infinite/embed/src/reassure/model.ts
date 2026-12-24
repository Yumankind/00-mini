/**
 * THE REASSURANCE, AS RULES.
 *
 * *"reassure the user if an error is found … with a bubble message from the chat button/face, saying that an
 * error might have happened in the website … The user may click to open to see more info and optionally add
 * a feedback message with the error."* `view.ts` draws it; everything here is pure, so the where, the how
 * often, the words and the note's rules are tests rather than a website somebody has to break.
 *
 * WHAT IT MAY SAY IS WHAT IS TRUE. The loader fetches this module only with a fault the telemetry door has
 * ACCEPTED (`journey/reassure-rule.ts`), so "it has been reported to the site's team" is a fact: the fault
 * is in the visit's timeline and the site's error list, where the team reads them (the Overblast console's
 * Visitors tab, the owner's app, the workspace digest).
 *
 * "WE'VE LET THE SITE'S TEAM KNOW" only where it is also true (2026-09-28): the registry stamps
 * `errorAlerts: true` on the served settings when a fault it accepts is EMAILED to the site's team (the
 * worker's `fault-alerts.ts`: this same switch, `tools.reassure`, is on and there is somebody to write to). The
 * loader passes that as `alerted`; without it the sentence stays "it has been reported".
 */

import type { JourneyEvent } from "../journey/journey.js";
import type { RegistryGate } from "../registry/gate.js";
import type { VisitorSurface } from "../panel/panel.js";

/** What the loader lends the module: the fault, the visit it belongs to, and the panel's places. */
export interface ReassureHost {
  /** The fault as the telemetry door accepted it: `t` and `hash` are what a note is attached by. */
  fault: JourneyEvent;
  sessionId: string;
  /** The session's start, ms since the epoch: `fault.t` is counted from it. */
  startedAt: number;
  ref: string;
  surface: VisitorSurface;
  isOpen(): boolean;
  registry: Pick<RegistryGate, "apiBase" | "signFor" | "state">;
  fetchImpl: typeof fetch;
  language(): string | null;
  translations(): Record<string, string>;
  /** The served settings carry `errorAlerts: true`: the team is emailed about this fault, so the bubble may say so. */
  alerted: boolean;
}

export interface ReassureModule {
  reassure(host: ReassureHost): void;
}

/**
 * AT MOST THREE A TAB. Once per page view is the brief; a visit whose every page fails is a visit where the
 * third bubble has said all that a fourth could, and the rest are still in the site's team's timeline.
 */
export const SESSION_CAP = 3;

/** The wire's own cap on a note (`TELEMETRY_NOTE_MAX` in the worker). */
export const NOTE_MAX = 1000;

export type Placement = "bubble" | "row" | null;

/**
 * WHERE IT SPEAKS, IF AT ALL.
 *
 *   · never on the owner's own setup screens (the wizard is up), never twice on one page, never past the cap;
 *   · with the panel OPEN, a status row in the conversation — a bubble pointing at a launcher that is not on
 *     screen would be pointing at nothing;
 *   · with it closed, the bubble by the launcher's face, and only where there IS a launcher (an owner who hid
 *     the widget on this page hid every way into it, this one included).
 */
export function placement(s: { open: boolean; setup: boolean; launcher: boolean; shownHere: boolean; shownInSession: number }): Placement {
  if (s.setup || s.shownHere || s.shownInSession >= SESSION_CAP) return null;
  if (s.open) return "row";
  return s.launcher ? "bubble" : null;
}

/** How many times this tab has been told, from `sessionStorage`. A browser that refuses storage: none. */
export function shownCount(store: Pick<Storage, "getItem"> | null, ref: string): number {
  try {
    const n = Number(store?.getItem(countKey(ref)) ?? 0);
    return Number.isFinite(n) && n > 0 ? Math.floor(n) : 0;
  } catch {
    return 0;
  }
}

export function markShown(store: Pick<Storage, "getItem" | "setItem"> | null, ref: string): void {
  try {
    store?.setItem(countKey(ref), String(shownCount(store, ref) + 1));
  } catch {
    /* no storage: the per-page rule still holds */
  }
}

const countKey = (ref: string): string => `infinite-agent:reassured:${ref}`;

/**
 * The facts the card states, from the fault itself: nothing the visitor typed, nothing the page held. `script`
 * is a script of the site's own that broke (`reassure-rule.ts::scriptFault`); its `url` is the script's file.
 */
export function faultFacts(fault: JourneyEvent, startedAt: number, lang: string | null): { script: boolean; status: number; url: string; time: string } {
  const at = new Date(startedAt + fault.t);
  let time = "";
  try {
    time = at.toLocaleTimeString(lang ?? undefined, { hour: "2-digit", minute: "2-digit" });
  } catch {
    time = `${String(at.getHours()).padStart(2, "0")}:${String(at.getMinutes()).padStart(2, "0")}`;
  }
  const script = fault.k === "error";
  return { script, status: fault.status ?? 0, url: (script ? fault.src : fault.url) ?? "", time };
}

/** The worker's markup test (`telemetry.ts::MARKUP`), so the visitor is told here and not by a 400. */
const MARKUP = /<[/!]?[a-z][^<>]*>|<!--/i;

export type NoteCheck = { ok: true; text: string } | { ok: false; reason: "empty" | "long" | "markup" };

/** The note as the worker will read it: trimmed, line breaks kept, 1 to 1000 characters, no markup. */
export function checkNote(raw: string): NoteCheck {
  const text = raw.replace(/\r\n?/g, "\n").trim();
  if (!text) return { ok: false, reason: "empty" };
  if (text.length > NOTE_MAX) return { ok: false, reason: "long" };
  if (MARKUP.test(text)) return { ok: false, reason: "markup" };
  return { ok: true, text };
}

/**
 * POST THE NOTE ONTO THAT FAULT — `POST {registry}/apps/:id/telemetry/note`, signed with the same device key
 * that sent the fault (`signFor`), so the worker can check the visit is this browser's. True only on the
 * door's own `ok`; anything else (no device, a refusal, no network) is false and the card says so.
 */
export async function sendNote(host: Pick<ReassureHost, "registry" | "fetchImpl" | "fault" | "sessionId">, note: string): Promise<boolean> {
  const appId = host.registry.state().appId;
  if (!appId || !host.fault.hash) return false;
  const url = `${host.registry.apiBase()}/apps/${encodeURIComponent(appId)}/telemetry/note`;
  const body = JSON.stringify({ sessionId: host.sessionId, t: host.fault.t, hash: host.fault.hash, note });
  try {
    const headers = await host.registry.signFor({ method: "POST", url, body });
    if (!headers) return false;
    const res = await host.fetchImpl(url, {
      method: "POST",
      mode: "cors",
      credentials: "omit",
      headers: { ...headers, "content-type": "application/json" },
      body,
    });
    return res.ok;
  } catch {
    return false;
  }
}
