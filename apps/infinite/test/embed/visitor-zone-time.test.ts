/**
 * THE STRIP'S TIMES, IN THE ZONE THEY ARE KEPT IN (2026-09-28, `embed/src/visitor/zone-time.ts`).
 *
 * The worker's card carries `timeZone` (the business's `hours.timezone`) beside `dueAt`. The strip says
 * the time that zone's way with the place named, adds the visitor's own clock on a quieter line only when
 * it reads differently at that instant, and, with no zone on the card, keeps the visitor's clock and says
 * it is theirs. The visitor's zone is a parameter here, so every case runs the same on any machine.
 */
import { readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { afterEach, describe, expect, it } from "vitest";
import { applyTranslations } from "../../src/i18n/i18n.js";
import { dueText, knownZone, zonePlace } from "../../embed/src/visitor/zone-time.js";
import { stripRows } from "../../embed/src/visitor/model.js";

const HERE = dirname(fileURLToPath(import.meta.url));
const L = "en-GB";

afterEach(() => applyTranslations({}, null));

describe("a card with the zone it is kept in", () => {
  // 15:00 in Lisbon on Thursday 1 October 2026 (summer time, UTC+1).
  const AT = "2026-10-01T14:00:00Z";

  it("says the time in that zone with the place, and nothing more for a visitor in the same zone", () => {
    expect(dueText(AT, "Europe/Lisbon", L, "Europe/Lisbon")).toEqual({
      due: "Thu, 1 Oct 2026, 15:00 Lisbon time",
      dueShort: "Thu 1 Oct, 15:00 Lisbon time",
      local: null,
    });
  });

  it("says nothing twice when another zone id reads the same clock at that instant", () => {
    // London and Lisbon share an offset all year; an id that differs is not a clock that differs.
    expect(dueText(AT, "Europe/Lisbon", L, "Europe/London")!.local).toBeNull();
  });

  it("adds the visitor's own clock when theirs differs", () => {
    const d = dueText(AT, "Europe/Lisbon", L, "America/Sao_Paulo")!;
    expect(d.dueShort).toBe("Thu 1 Oct, 15:00 Lisbon time");
    expect(d.local).toBe("(11:00 your time)");
  });

  it("follows the zone's own clock across a DST change, and the visitor's reading moves with it", () => {
    // Lisbon leaves summer time on Sunday 25 October 2026; São Paulo has none. 15:00 Lisbon both sides.
    const before = dueText("2026-10-24T14:00:00Z", "Europe/Lisbon", L, "America/Sao_Paulo")!;
    const after = dueText("2026-10-26T15:00:00Z", "Europe/Lisbon", L, "America/Sao_Paulo")!;
    expect(before.dueShort).toBe("Sat 24 Oct, 15:00 Lisbon time");
    expect(before.local).toBe("(11:00 your time)");
    expect(after.dueShort).toBe("Mon 26 Oct, 15:00 Lisbon time");
    expect(after.local).toBe("(12:00 your time)");
    // Europe and the United States change on different Sundays: New York is four hours behind Lisbon in
    // the week between the two changes, five after.
    expect(dueText("2026-10-26T15:00:00Z", "Europe/Lisbon", L, "America/New_York")!.local).toBe("(11:00 your time)");
    expect(dueText("2026-11-02T15:00:00Z", "Europe/Lisbon", L, "America/New_York")!.local).toBe("(10:00 your time)");
  });

  it("keeps a half-hour zone's minutes, both as the business's zone and as the visitor's", () => {
    // 15:00 in Kolkata (UTC+5:30) is 10:30 in Lisbon.
    const biz = dueText("2026-10-01T09:30:00Z", "Asia/Kolkata", L, "Europe/Lisbon")!;
    expect(biz.dueShort).toBe("Thu 1 Oct, 15:00 Kolkata time");
    expect(biz.local).toBe("(10:30 your time)");
    // 15:00 in Lisbon is 19:30 for a visitor in Kolkata.
    expect(dueText(AT, "Europe/Lisbon", L, "Asia/Kolkata")!.local).toBe("(19:30 your time)");
    // And when it is already tomorrow for them, the day is said too.
    expect(dueText("2026-10-01T21:00:00Z", "Europe/Lisbon", L, "Asia/Kolkata")!.local).toBe("(Fri 2 Oct, 02:30 your time)");
  });

  it("draws no local line when the browser will not name its zone", () => {
    expect(dueText(AT, "Europe/Lisbon", L, null)!.local).toBeNull();
    expect(dueText(AT, "Europe/Lisbon", L, "Not/AZone")!.local).toBeNull();
  });
});

describe("a card with no zone", () => {
  it("keeps the visitor's own clock, as before, and labels it as theirs", () => {
    const at = new Date("2026-10-01T14:00:00Z");
    const own = new Intl.DateTimeFormat(L, { weekday: "short", day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" }).format(at);
    for (const zone of [undefined, null, "", "Mars/Olympus", 42]) {
      const d = dueText("2026-10-01T14:00:00Z", zone, L, "Asia/Kolkata")!;
      expect(d.dueShort, String(zone)).toBe(`${own} your time`);
      expect(d.due).toContain("2026");
      expect(d.local).toBeNull();
    }
  });

  it("answers null for a missing or unreadable instant", () => {
    expect(dueText(null, "Europe/Lisbon", L, "Europe/Lisbon")).toBeNull();
    expect(dueText("not a date", "Europe/Lisbon", L, "Europe/Lisbon")).toBeNull();
  });
});

describe("the place a zone is named by", () => {
  const at = new Date("2026-10-01T14:00:00Z");
  it("is the city in the IANA id", () => {
    expect(zonePlace("Europe/Lisbon", at, L)).toBe("Lisbon");
    expect(zonePlace("America/New_York", at, L)).toBe("New York");
    expect(zonePlace("America/Argentina/Buenos_Aires", at, L)).toBe("Buenos Aires");
    // A runtime may answer the old link name of a renamed zone; the visitor reads the current city.
    expect(zonePlace("Asia/Calcutta", at, L)).toBe("Kolkata");
  });
  it("falls back to the short zone name where the id has no city", () => {
    expect(zonePlace("UTC", at, L)).toBe("UTC");
    expect(zonePlace("Etc/GMT-3", at, L)).toBe("GMT+3");
  });
  it("knows a zone from a word that is not one", () => {
    expect(knownZone("Europe/Lisbon")).toBe(true);
    expect(knownZone("Mars/Olympus")).toBe(false);
    expect(knownZone("")).toBe(false);
  });
});

describe("the strip rows", () => {
  it("carry the zone's reading and the visitor's own line, and an older card keeps its own clock", () => {
    const rows = stripRows(
      [
        { id: "z", title: "Haircut", status: "open", dueAt: "2026-10-01T14:00:00Z", timeZone: "Europe/Lisbon" },
        { id: "n", title: "Old worker", status: "open", dueAt: "2026-10-01T14:00:00Z" },
        { id: "u", title: "Undated", status: "open", timeZone: "Europe/Lisbon" },
      ],
      L,
      "America/Sao_Paulo",
    );
    expect(rows[0]).toMatchObject({ dueShort: "Thu 1 Oct, 15:00 Lisbon time", due: "Thu, 1 Oct 2026, 15:00 Lisbon time", dueLocal: "(11:00 your time)" });
    expect(rows[1]!.dueShort).toMatch(/ your time$/);
    expect(rows[1]!.dueLocal).toBeNull();
    expect(rows[2]).toMatchObject({ due: null, dueShort: null, dueLocal: null });
  });

  it("say it in the visitor's language", () => {
    const pt = JSON.parse(readFileSync(resolve(HERE, "../../public/i18n/pt.json"), "utf8")) as Record<string, string>;
    applyTranslations(pt, "pt");
    const d = dueText("2026-10-01T14:00:00Z", "Europe/Lisbon", "pt", "America/Sao_Paulo")!;
    expect(d.dueShort).toBe("qui., 1 de out., 15:00, hora de Lisbon");
    expect(d.local).toBe("(11:00 na sua hora)");
  });
});
