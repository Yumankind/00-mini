/**
 * A CARD'S TIME, SAID IN THE ZONE IT IS KEPT IN (2026-09-28).
 *
 * A visitor in Brazil booking with a business in Lisbon read "15:00" on the pinned strip and could not
 * tell whose 15:00 it was. The worker stores ONE instant (`dueAt`, UTC) and, since 2026-09-28, puts the
 * zone that instant is kept in on the card (`timeZone`: the business's `hours.timezone`). So the strip
 * says it the business's way with the place named — "Tue 1 Oct, 15:00 Lisbon time" — and, when the
 * visitor's own clock reads differently AT THAT INSTANT, adds theirs on a quieter line: "(11:00 your
 * time)". Two zone ids with the same offset at the instant (Lisbon and London in summer) say nothing
 * twice. A card with no zone (an older worker, a business with none set) keeps the visitor's own clock,
 * and now says so: "… your time".
 *
 * Everything is `Intl`, in the visitor's language; the place is the city in the IANA id
 * (`America/Argentina/Buenos_Aires` → "Buenos Aires"), and a zone with no city in it (`UTC`,
 * `Etc/GMT+3`) falls back to the locale's short zone name ("UTC", "GMT-3"). Lives in the lazy visitor
 * module, never in `e.js`.
 */

import { t } from "../../../src/i18n/i18n.js";

/** The strip's two readings of a due time and, when the visitor's clock differs, theirs. */
export interface DueText {
  /** The expanded card's reading, with the year: "Thu 1 Oct 2026, 15:00 Lisbon time". */
  due: string;
  /** The compact card's: "Thu 1 Oct, 15:00 Lisbon time". */
  dueShort: string;
  /** The visitor's own clock when it reads differently at that instant: "(11:00 your time)". */
  local: string | null;
}

const FULL: Intl.DateTimeFormatOptions = { weekday: "short", day: "numeric", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit" };
const SHORT: Intl.DateTimeFormatOptions = { weekday: "short", day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" };
const CLOCK: Intl.DateTimeFormatOptions = { hour: "2-digit", minute: "2-digit" };

/**
 * Renamed zones whose OLD link name a runtime may still answer (ICU resolves `Asia/Kolkata` to
 * `Asia/Calcutta`): the city a person reads is the current one.
 */
const RENAMED: Record<string, string> = { Calcutta: "Kolkata", Kiev: "Kyiv", Saigon: "Ho Chi Minh", Rangoon: "Yangon", Katmandu: "Kathmandu" };

/** Is `tz` a zone this browser knows? */
export function knownZone(tz: unknown): tz is string {
  if (typeof tz !== "string" || !tz.trim()) return false;
  try {
    new Intl.DateTimeFormat("en-US", { timeZone: tz.trim() });
    return true;
  } catch {
    return false;
  }
}

/** The visitor's own zone, as the browser reports it, or null when it will not say. */
export function viewerZone(): string | null {
  try {
    const tz = Intl.DateTimeFormat().resolvedOptions().timeZone;
    return knownZone(tz) ? tz : null;
  } catch {
    return null;
  }
}

/**
 * A zone's everyday name: the city in its IANA id (`Europe/Lisbon` → "Lisbon", `America/New_York` →
 * "New York"), else the locale's short name for it at that instant ("UTC", "GMT+5:30").
 */
export function zonePlace(tz: string, at: Date, locale?: string): string {
  const parts = tz.split("/");
  const area = parts[0] ?? "";
  const city = parts.length > 1 && area !== "Etc" ? (parts[parts.length - 1] ?? "") : "";
  if (city && /^[A-Za-z]/.test(city)) {
    const name = city.replace(/_/g, " ");
    return RENAMED[name] ?? name;
  }
  try {
    const part = new Intl.DateTimeFormat(locale, { timeZone: tz, timeZoneName: "short" }).formatToParts(at).find((p) => p.type === "timeZoneName");
    if (part?.value) return part.value;
  } catch {
    /* the id is the answer */
  }
  return tz;
}

/** The wall clock in `tz` at `at`, as one comparable string (an unknown zone throws, and the caller catches). */
function wallClock(at: Date, tz: string): string {
  return new Intl.DateTimeFormat("en-US", { timeZone: tz, hourCycle: "h23", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit" }).format(at);
}

/** The calendar day in `tz` at `at`. */
function dayIn(at: Date, tz: string): string {
  return new Intl.DateTimeFormat("en-US", { timeZone: tz, year: "numeric", month: "2-digit", day: "2-digit" }).format(at);
}

/**
 * `dueAt` as the strip says it. `zone` is the card's `timeZone`; `viewer` the visitor's own (the
 * browser's, by default — a parameter so a test can be anywhere). Null for a missing or unreadable
 * instant.
 */
export function dueText(dueAt: unknown, zone: unknown, locale?: string, viewer: string | null = viewerZone()): DueText | null {
  if (typeof dueAt !== "string") return null;
  const at = new Date(dueAt);
  if (Number.isNaN(at.getTime())) return null;
  const fmt = (opts: Intl.DateTimeFormatOptions, tz?: string): string => {
    try {
      return new Intl.DateTimeFormat(locale, tz ? { ...opts, timeZone: tz } : opts).format(at);
    } catch {
      return at.toISOString();
    }
  };
  if (!knownZone(zone)) {
    // No zone on the card: the visitor's own clock, as before, now named as theirs.
    return { due: t("{when} your time", { when: fmt(FULL) }), dueShort: t("{when} your time", { when: fmt(SHORT) }), local: null };
  }
  const tz = zone.trim();
  const place = zonePlace(tz, at, locale);
  const due = t("{when} {place} time", { when: fmt(FULL, tz), place });
  const dueShort = t("{when} {place} time", { when: fmt(SHORT, tz), place });
  let local: string | null = null;
  if (viewer && knownZone(viewer) && viewer !== tz) {
    try {
      if (wallClock(at, viewer) !== wallClock(at, tz)) {
        // The clock alone when it is the same day for both; the day too when it is not (Lisbon's 22:00 is
        // tomorrow's 02:30 in Kolkata).
        const time = dayIn(at, viewer) === dayIn(at, tz) ? fmt(CLOCK, viewer) : fmt(SHORT, viewer);
        local = t("({time} your time)", { time });
      }
    } catch {
      local = null;
    }
  }
  return { due, dueShort, local };
}
