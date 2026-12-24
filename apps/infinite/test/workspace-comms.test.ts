/**
 * Two pure questions and no network at all: what does `GET /v1/addons/allowance` actually say, and
 * where does each chip drawn from it go. The call itself, and the rule that a refusal never costs
 * anybody a sign-in, are pinned in `activate-brain.test.ts` beside the rest of the sequence.
 *
 */
import { describe, expect, it } from "vitest";
import {
  COMMS_FEATURES,
  commsChips,
  commsLabel,
  hasAnyComms,
  readComms,
} from "../src/lib/workspace-comms.js";
import {
  CONSOLE_PLANS_PATH,
  CONSOLE_SOCIAL_PATH,
  plansPageUrl,
  socialPageUrl,
} from "../src/registry/overblast-link.js";

const CONSOLE = "https://console.overblast.app";

/** One allowance body, in the shape the worker's `getFeatureStates` builds it. */
function allowance(social: boolean, phone: boolean): unknown {
  return {
    computerId: "ws-a",
    features: [
      { feature: "social", active: social, status: social ? "active" : "none", planExpiresAt: null },
      { feature: "phone", active: phone, status: phone ? "active" : "none", planExpiresAt: null },
    ],
    aiCredits: { balanceCents: 1250, currency: "usd", currencyLocked: true },
  };
}

describe("the allowance, read into two facts", () => {
  it("reads both channels as the worker reported them", () => {
    expect(readComms(allowance(true, true))).toEqual({ social: true, phone: true });
    expect(readComms(allowance(true, false))).toEqual({ social: true, phone: false });
    expect(readComms(allowance(false, false))).toEqual({ social: false, phone: false });
  });

  it("is nothing active for a body with no features in it at all", () => {
    expect(readComms({})).toEqual({ social: false, phone: false });
    expect(readComms(null)).toEqual({ social: false, phone: false });
    expect(readComms({ features: "all of them" })).toEqual({ social: false, phone: false });
  });

  it("only `active: true` is active, because an uncertain entitlement is never advertised", () => {
    const body = {
      features: [
        { feature: "social", active: "yes", status: "active" },
        { feature: "phone", active: 1, status: "active" },
      ],
    };
    expect(readComms(body)).toEqual({ social: false, phone: false });
  });

  it("skips a row that is not an object and a feature this build does not know", () => {
    const body = {
      features: [
        null,
        "phone",
        { feature: "telepathy", active: true },
        { feature: "social", active: true },
      ],
    };
    expect(readComms(body)).toEqual({ social: true, phone: false });
  });

  it("says whether there is anything on, and never confuses that with nothing read", () => {
    expect(hasAnyComms(null)).toBe(false);
    expect(hasAnyComms({ social: false, phone: false })).toBe(false);
    expect(hasAnyComms({ social: false, phone: true })).toBe(true);
  });
});

describe("the chips the card draws", () => {
  it("draws nothing at all while no allowance has been read", () => {
    expect(commsChips(null, null, CONSOLE)).toEqual([]);
  });

  it("draws both channels in one order, on or off", () => {
    const chips = commsChips(readComms(allowance(true, false)), null, CONSOLE);
    expect(chips.map((c) => c.id)).toEqual([...COMMS_FEATURES]);
    expect(chips.map((c) => c.active)).toEqual([true, false]);
  });

  it("sends an active social chip where the channel is used, and every other one to the plans page", () => {
    const on = commsChips(readComms(allowance(true, true)), null, CONSOLE);
    expect(on[0]?.href).toBe(`${CONSOLE}${CONSOLE_SOCIAL_PATH}`);
    // Phone has no page of its own on the console yet, so it points at the page that says what it needs.
    expect(on[1]?.href).toBe(`${CONSOLE}${CONSOLE_PLANS_PATH}`);
    const off = commsChips(readComms(allowance(false, false)), null, CONSOLE);
    expect(off.map((c) => c.href)).toEqual([`${CONSOLE}/features`, `${CONSOLE}/features`]);
  });

  it("has no link at all on a build with no console, so the chip is plain text", () => {
    const chips = commsChips({ social: true, phone: true }, null, "");
    expect(chips.map((c) => c.href)).toEqual([null, null]);
    expect(chips.map((c) => c.active)).toEqual([true, true]);
  });

  it("names a channel in the person's words and never on the wire's", () => {
    expect(commsLabel("social")).toBe("Messaging and posting");
    expect(commsLabel("phone")).toBe("Phone calls");
  });
});

describe("where Upgrade goes", () => {
  it("is the console's features page, which is what Sam asked for on 2026-09-18", () => {
    expect(CONSOLE_PLANS_PATH).toBe("/features");
    expect(plansPageUrl(null, CONSOLE)).toBe("https://console.overblast.app/features");
  });

  it("has a social page beside it, and both are null on a build with no console", () => {
    expect(socialPageUrl(null, CONSOLE)).toBe("https://console.overblast.app/social");
    expect(plansPageUrl(null, "")).toBeNull();
    expect(socialPageUrl(null, "")).toBeNull();
  });
});
