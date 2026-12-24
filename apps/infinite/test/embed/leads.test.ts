/**
 * LEADS FROM THE EMBED — the four rules, each where it actually lives.
 *
 *   · WHEN a form is offered: `leadPrompt`, a pure state machine, because the alternative is a test
 *     that sits in front of a panel for three minutes;
 *   · WHAT travels with an owner message: the transcript, rendered and clipped from the TOP;
 *   · WHAT may leave the device: the contact rules, and the outbox rule that a lead is posted only
 *     after the form's own Send;
 *   · HOW OFTEN the panel asks for a reply: held while the owner is there, slow while they are not.
 *
 * All of it runs in node with no DOM, which is the point of the split: the panel is the view, and
 * every decision it makes is a function somewhere in here.
 */

import { describe, expect, it, vi } from "vitest";
import {
  LEAD_WAIT_MS,
  asksForPerson,
  clipPage,
  leadPrompt,
  presenceLine,
  renderTranscript,
  toContact,
  type LeadState,
  type TranscriptRow,
} from "../../embed/src/registry/leads.js";
import {
  leadNote,
  retentionPhrase,
  sentLine,
  validateContact,
} from "../../embed/src/registry/lead-form.js";
import { DEFAULT_INBOX_CAPS, toInboxCaps } from "../../embed/src/registry/caps.js";
import {
  AWAY_POLL_INTERVAL_MS,
  HOLD_GAP_MS,
  MAX_HOLD_SECONDS,
  createReplyPoller,
  pollCadence,
  type PollRequest,
} from "../../embed/src/registry/poll.js";
import { createOwnerOutbox } from "../../embed/src/registry/send.js";
import type { InboxInput, InboxResult, MessagesResult } from "../../embed/src/registry/client.js";
import { DEFAULT_CAPABILITIES, validateSiteConfig } from "../../embed/src/site-config.js";
import { buildSiteTools, capabilityPromptLines } from "../../embed/src/tools/index.js";
import { answersFromConfig, capabilityRows, wizardSiteConfig } from "../../embed/src/panel/wizard-model.js";

// ── the three triggers, as one state machine ────────────────────────────────────────────────────

const state = (over: Partial<LeadState> = {}): LeadState => ({
  allowed: true,
  asked: false,
  captured: false,
  ownerOnline: null,
  waitedMs: null,
  agentStuck: false,
  ...over,
});

describe("when a visitor is asked how to reach them", () => {
  it("asks after a message when the owner is AWAY — trigger (a), at once", () => {
    expect(leadPrompt(state({ ownerOnline: false, waitedMs: 0 }))).toBe("away");
    // And not before a message: an away owner is not a reason to interrupt somebody reading.
    expect(leadPrompt(state({ ownerOnline: false }))).toBeNull();
  });

  it("asks after three minutes of an ONLINE owner's silence — trigger (b), and not a second before", () => {
    expect(LEAD_WAIT_MS).toBe(180_000);
    expect(leadPrompt(state({ ownerOnline: true, waitedMs: LEAD_WAIT_MS - 1 }))).toBeNull();
    expect(leadPrompt(state({ ownerOnline: true, waitedMs: LEAD_WAIT_MS }))).toBe("no-reply");
  });

  it("asks when the agent could not answer — trigger (c), whoever is online", () => {
    for (const online of [true, false, null]) {
      expect(leadPrompt(state({ agentStuck: true, ownerOnline: online })), String(online)).toBe("stuck");
    }
  });

  it("says nothing at all while this browser has not been told who is there", () => {
    // A panel that guesses "the owner is away" is a panel that changes a visitor's plans on a guess.
    expect(leadPrompt(state({ ownerOnline: null, waitedMs: LEAD_WAIT_MS * 10 }))).toBeNull();
  });

  it("prefers the waiting reason to the stuck one, because that is the newer thing that happened", () => {
    expect(leadPrompt(state({ ownerOnline: false, waitedMs: 0, agentStuck: true }))).toBe("away");
    expect(leadPrompt(state({ ownerOnline: true, waitedMs: LEAD_WAIT_MS, agentStuck: true }))).toBe("no-reply");
  });

  it("asks once a visit, and never again once a contact has been sent", () => {
    expect(leadPrompt(state({ agentStuck: true, asked: true }))).toBeNull();
    expect(leadPrompt(state({ agentStuck: true, captured: true }))).toBeNull();
  });

  it("asks NOTHING when the owner turned it off, whichever trigger fires", () => {
    for (const over of [
      { agentStuck: true },
      { ownerOnline: false as const, waitedMs: 0 },
      { ownerOnline: true as const, waitedMs: LEAD_WAIT_MS },
    ]) {
      expect(leadPrompt(state({ ...over, allowed: false }))).toBeNull();
    }
  });

  it("carries one heading and one extra line per reason, and none for away", () => {
    expect(leadNote("away")).toBeNull();
    expect(leadNote("no-reply")).toContain("No reply yet");
    expect(leadNote("stuck")).toContain("could not answer");
  });
});

describe("the presence line", () => {
  it("says only that the owner is away, and nothing when online or unknown", () => {
    expect(presenceLine(true)).toBeNull();
    expect(presenceLine(false)).toContain("The owner is away");
    expect(presenceLine(null)).toBeNull();
  });
});

describe('the visitor asking for a person, in their own words', () => {
  it("reads a multi-word phrase and not a single loaded word", () => {
    expect(asksForPerson("Can I talk to a human please?")).toBe(true);
    expect(asksForPerson("I want to SPEAK TO SOMEONE")).toBe(true);
    expect(asksForPerson("give me customer service")).toBe(true);
    expect(asksForPerson("can I contact the owner")).toBe(true);
    // The reason the list is phrases: a bare "human" fires on a question about the writing.
    expect(asksForPerson("is this page human written?")).toBe(false);
    expect(asksForPerson("what does the pricing page say")).toBe(false);
  });
});

// ── the transcript that travels ─────────────────────────────────────────────────────────────────

const rows = (...lines: [TranscriptRow["who"], string][]): TranscriptRow[] =>
  lines.map(([who, text]) => ({ who, text }));

describe("the conversation, as the owner's inbox reads it", () => {
  it("renders visitor and agent lines and leaves the panel's own furniture out", () => {
    const rendered = renderTranscript(
      rows(["me", "do you ship to Spain?"], ["status", "looking (site_search)…"], ["them", "Yes, in 3 days."]),
      4000,
    );
    expect(rendered.text).toBe("visitor: do you ship to Spain?\nagent: Yes, in 3 days.");
    expect(rendered.clipped).toBe(false);
  });

  it("drops empty rows rather than writing a label with nothing after it", () => {
    expect(renderTranscript(rows(["me", "  "], ["them", "hello"]), 4000).text).toBe("agent: hello");
  });

  it("CLIPS FROM THE TOP, whole lines first, and says so in the text itself", () => {
    const many = rows(
      ["me", "first question that is quite long"],
      ["them", "first answer that is quite long"],
      ["me", "the one that matters"],
    );
    const clipped = renderTranscript(many, 60);
    expect(clipped.clipped).toBe(true);
    expect(clipped.text.startsWith("[earlier messages omitted]\n")).toBe(true);
    // The END of a conversation is the half that says what the person wants.
    expect(clipped.text).toContain("visitor: the one that matters");
    expect(clipped.text).not.toContain("first question");
    expect(clipped.text.length).toBeLessThanOrEqual(60);
  });

  it("keeps the tail of one line that is longer than the cap on its own", () => {
    const one = renderTranscript(rows(["me", "x".repeat(500) + "END"]), 50);
    expect(one.clipped).toBe(true);
    expect(one.text.endsWith("END")).toBe(true);
    expect(one.text.length).toBeLessThanOrEqual(50);
  });

  it("answers an empty conversation with an empty string and no clip", () => {
    expect(renderTranscript([], 4000)).toEqual({ text: "", clipped: false });
    expect(renderTranscript(rows(["me", "hi"]), 0)).toEqual({ text: "", clipped: true });
  });

  it("reports the clip for the body that WENT, not for the one a later cap would make", () => {
    // The caps arrive with the device registration, which the FIRST message performs — so the flag a
    // visitor is shown has to be the one the rendering that was posted produced. Both directions of
    // getting this wrong were seen live on 2026-09-11: the panel claimed a clip that had not
    // happened, and then missed one that had.
    let cap = 12000;
    const chat = rows(["me", "a".repeat(200)], ["them", "b".repeat(200)]);
    const built: { clipped: boolean }[] = [];
    const context = (): { transcript?: string } => {
      const rendered = renderTranscript(chat, cap);
      built.push({ clipped: rendered.clipped });
      return { transcript: rendered.text };
    };
    expect(context().transcript?.startsWith("[earlier")).toBe(false);
    expect(built[0]!.clipped).toBe(false);
    // The registration lands and the real cap is 150.
    cap = 150;
    expect(context().transcript?.startsWith("[earlier")).toBe(true);
    expect(built[1]!.clipped).toBe(true);
  });

  it("clips the page to the cap, and never carries the origin", () => {
    expect(clipPage("/help/returns?id=4", 512)).toBe("/help/returns?id=4");
    expect(clipPage("/very/long/path", 6)).toBe("/very/");
  });
});

describe("how long the owner keeps it", () => {
  it("says the two the wire actually sends as whole periods", () => {
    expect(retentionPhrase(48)).toBe("48 hours");
    expect(retentionPhrase(720)).toBe("30 days");
  });

  it("counts anything else in hours rather than being clever with the arithmetic", () => {
    expect(retentionPhrase(1)).toBe("1 hour");
    expect(retentionPhrase(12)).toBe("12 hours");
  });

  it("says nothing about retention it was not told, rather than a zero", () => {
    expect(retentionPhrase(null)).toBeNull();
    expect(retentionPhrase(0)).toBeNull();
    expect(retentionPhrase(undefined)).toBeNull();
    expect(sentLine(null)).toBe("Sent. The owner will see it.");
    expect(sentLine(720)).toBe("Sent. The owner keeps this for 30 days.");
  });
});

// ── the contact ────────────────────────────────────────────────────────────────────────────────

describe("what may be sent as a way to reach somebody", () => {
  const fields = (over: Partial<{ name: string; email: string; phone: string }> = {}) => ({
    name: "",
    email: "",
    phone: "",
    ...over,
  });

  it("takes an email, a phone, or both, and keeps the name with them", () => {
    expect(validateContact(fields({ email: " a@b.co " }), 120)).toEqual({ ok: true, contact: { email: "a@b.co" } });
    expect(validateContact(fields({ phone: "+351 912 345 678" }), 120)).toEqual({
      ok: true,
      contact: { phone: "+351 912 345 678" },
    });
    expect(validateContact(fields({ name: "Ada", email: "ada@lovelace.io", phone: "0123456" }), 120)).toEqual({
      ok: true,
      contact: { name: "Ada", email: "ada@lovelace.io", phone: "0123456" },
    });
  });

  it("refuses a name on its own, because a name is not a way to reach anybody", () => {
    const answer = validateContact(fields({ name: "Ada" }), 120);
    expect(answer.ok).toBe(false);
    expect(!answer.ok && answer.error).toContain("email or a phone");
  });

  it("refuses an address or a number that cannot possibly work, and says which", () => {
    expect(validateContact(fields({ email: "ada@lovelace" }), 120)).toEqual({
      ok: false,
      error: "That email does not look right.",
    });
    expect(validateContact(fields({ email: "ada lovelace@x.io" }), 120).ok).toBe(false);
    expect(validateContact(fields({ phone: "12345" }), 120)).toEqual({
      ok: false,
      error: "That phone number does not look right.",
    });
    expect(validateContact(fields({ phone: "call me maybe" }), 120).ok).toBe(false);
  });

  it("takes the addresses real people have — a tag, a long suffix, a subdomain", () => {
    for (const email of ["a+tag@b.co.uk", "x@mail.example.museum", "first.last@sub.domain.io"]) {
      expect(validateContact(fields({ email }), 120).ok, email).toBe(true);
    }
  });

  it("refuses a field longer than the cap the WORKER named, rather than truncating it", () => {
    const answer = validateContact(fields({ email: `${"a".repeat(200)}@b.co` }), 120);
    expect(answer.ok).toBe(false);
    expect(!answer.ok && answer.error).toContain("120");
  });

  it("reads a model's object, and sorts a bare string by what it looks like", () => {
    expect(toContact({ email: "a@b.co", nonsense: 1 }, 120)).toEqual({ email: "a@b.co" });
    expect(toContact("a@b.co", 120)).toEqual({ email: "a@b.co" });
    expect(toContact("+44 7700 900123", 120)).toEqual({ phone: "+44 7700 900123" });
    expect(toContact("Ada", 120)).toEqual({ name: "Ada" });
    expect(toContact({}, 120)).toBeUndefined();
    expect(toContact("   ", 120)).toBeUndefined();
    expect(toContact(null, 120)).toBeUndefined();
    expect(toContact({ name: "x".repeat(300) }, 10)).toEqual({ name: "xxxxxxxxxx" });
  });
});

// ── the caps, read and never hardcoded ─────────────────────────────────────────────────────────

describe("the inbox caps", () => {
  it("reads the four new ones out of the worker's block", () => {
    const caps = toInboxCaps({
      maxTextLength: 1000,
      maxTranscriptLength: 500,
      maxContactFieldLength: 40,
      maxPageLength: 64,
      maxWaitSeconds: 10,
    });
    expect(caps.maxTranscriptLength).toBe(500);
    expect(caps.maxContactFieldLength).toBe(40);
    expect(caps.maxPageLength).toBe(64);
    expect(caps.maxWaitSeconds).toBe(10);
  });

  it("falls back to the documented numbers rather than to NaN, for a block that says nothing", () => {
    expect(toInboxCaps(undefined)).toEqual(DEFAULT_INBOX_CAPS);
    expect(toInboxCaps({ maxTranscriptLength: "lots", maxPageLength: -3 })).toEqual(DEFAULT_INBOX_CAPS);
    expect(DEFAULT_INBOX_CAPS.maxTranscriptLength).toBe(12000);
    expect(DEFAULT_INBOX_CAPS.maxContactFieldLength).toBe(120);
    expect(DEFAULT_INBOX_CAPS.maxPageLength).toBe(512);
  });
});

// ── the outbox rule ────────────────────────────────────────────────────────────────────────────

describe("a lead leaves the device only on the form's own Send", () => {
  const sink = () => {
    const calls: InboxInput[] = [];
    return {
      calls,
      post: async (input: InboxInput): Promise<InboxResult> => {
        calls.push(input);
        return { ok: true, mid: "iam_1", createdAt: "t0" };
      },
    };
  };

  it("posts nothing at all until sendLead is called, and asks no dialog when it is", async () => {
    const out = sink();
    let asks = 0;
    const outbox = createOwnerOutbox({
      post: out.post,
      confirm: async () => {
        asks += 1;
        return true;
      },
    });
    // Building the outbox, and holding it, is not sending.
    expect(out.calls).toEqual([]);
    const sent = await outbox.sendLead({ text: "do you ship to Spain?", contact: { email: "a@b.co" } });
    expect(sent.ok).toBe(true);
    expect(out.calls).toEqual([{ kind: "lead", text: "do you ship to Spain?", contact: { email: "a@b.co" } }]);
    // The form IS the yes: a second dialog over a box the person just filled in is furniture.
    expect(asks).toBe(0);
  });

  it("sends a lead with NO contact, because the wire accepts one and a decline is still a lead", async () => {
    const out = sink();
    const outbox = createOwnerOutbox({ post: out.post, confirm: async () => true });
    await outbox.sendLead({ text: "Contact request" });
    expect(out.calls[0]).toEqual({ kind: "lead", text: "Contact request" });
  });

  it("refuses an empty lead rather than posting a blank row", async () => {
    const out = sink();
    const outbox = createOwnerOutbox({ post: out.post, confirm: async () => true });
    expect(await outbox.sendLead({ text: "   " })).toEqual({ ok: false, message: "There was nothing to send." });
    expect(out.calls).toEqual([]);
  });

  it("attaches the chat and the page to EVERY kind, the confirmed one included", async () => {
    const out = sink();
    const outbox = createOwnerOutbox({
      post: out.post,
      confirm: async () => true,
      context: () => ({ transcript: "visitor: hi\nagent: hello", page: "/help?q=1" }),
    });
    await outbox.send("message", "the bell is broken");
    await outbox.sendLead({ text: "call me", contact: { phone: "0123456" } });
    for (const call of out.calls) {
      expect(call.transcript).toBe("visitor: hi\nagent: hello");
      expect(call.page).toBe("/help?q=1");
    }
  });

  it("sends neither when there is nothing to say, rather than two empty fields", async () => {
    const out = sink();
    const outbox = createOwnerOutbox({
      post: out.post,
      confirm: async () => true,
      context: () => ({ transcript: "", page: "" }),
    });
    await outbox.sendLead({ text: "call me" });
    expect("transcript" in out.calls[0]!).toBe(false);
    expect("page" in out.calls[0]!).toBe(false);
  });

  it("runs `prepare` BEFORE it reads the context, so the caps are known when the body is built", async () => {
    // Found live on 2026-09-11: the caps arrive with the device registration, which `postInbox` did
    // lazily — so a browser's FIRST message was clipped against the fallbacks and only then learned
    // the real numbers. The order is the fix, and this is the order.
    const order: string[] = [];
    const outbox = createOwnerOutbox({
      post: async () => {
        order.push("post");
        return { ok: true, mid: "iam_1", createdAt: "t0" };
      },
      confirm: async () => true,
      prepare: async () => {
        order.push("prepare");
      },
      context: () => {
        order.push("context");
        return { transcript: "visitor: hi" };
      },
    });
    await outbox.sendLead({ text: "call me", contact: { email: "a@b.co" } });
    expect(order).toEqual(["prepare", "context", "post"]);
  });

  it("starts the reply poll for a lead too, because a lead is a thing the owner answers", async () => {
    const started: string[] = [];
    const outbox = createOwnerOutbox({
      post: async () => ({ ok: true, mid: "iam_7", createdAt: "t0" }),
      confirm: async () => true,
      onSent: (mid) => started.push(mid),
    });
    await outbox.sendLead({ text: "call me", contact: { email: "a@b.co" } });
    expect(started).toEqual(["iam_7"]);
  });

  it("hands a refusal back untouched, and starts nothing", async () => {
    const outbox = createOwnerOutbox({
      post: async () => ({ ok: false, code: "contact_required", message: "A lead needs an email or a phone." }),
      confirm: async () => true,
      onSent: () => expect.unreachable("nothing was accepted"),
    });
    expect(await outbox.sendLead({ text: "call me", contact: { name: "Ada" } })).toEqual({
      ok: false,
      message: "A lead needs an email or a phone.",
    });
  });
});

// ── the cadence ────────────────────────────────────────────────────────────────────────────────

describe("held while the owner is there, slow while they are not", () => {
  it("chooses a hold only for an owner known to be online", () => {
    expect(pollCadence(true)).toEqual({ hold: true, waitSeconds: MAX_HOLD_SECONDS });
    expect(pollCadence(false)).toEqual({ hold: false, intervalMs: AWAY_POLL_INTERVAL_MS });
    // `null` is not "assume online": the cheap shape is the one to be wrong in.
    expect(pollCadence(null)).toEqual({ hold: false, intervalMs: AWAY_POLL_INTERVAL_MS });
    expect(AWAY_POLL_INTERVAL_MS).toBe(60_000);
  });

  it("never asks for a longer hold than the worker would honour", () => {
    expect(pollCadence(true, 10)).toEqual({ hold: true, waitSeconds: 10 });
    expect(pollCadence(true, 600)).toEqual({ hold: true, waitSeconds: MAX_HOLD_SECONDS });
    expect(pollCadence(true, 0).hold && pollCadence(true, 0)).toEqual({ hold: true, waitSeconds: MAX_HOLD_SECONDS });
  });

  it("holds ONE request at a time, and leaves a second between two of them", async () => {
    vi.useFakeTimers();
    try {
      const asked: PollRequest[] = [];
      let online = true;
      const poller = createReplyPoller({
        poll: async (request) => {
          asked.push(request);
          return { ok: true, messages: [], ownerOnline: online } satisfies MessagesResult;
        },
        onReply: () => {},
        cadence: () => pollCadence(online),
      });
      poller.start();
      await vi.advanceTimersByTimeAsync(HOLD_GAP_MS + 10);
      expect(asked).toHaveLength(1);
      expect(asked[0]).toEqual({ since: null, wait: MAX_HOLD_SECONDS });
      await vi.advanceTimersByTimeAsync(HOLD_GAP_MS + 10);
      expect(asked).toHaveLength(2);

      // The owner goes; the next gap is the away minute, and the hold is gone with them.
      online = false;
      await vi.advanceTimersByTimeAsync(HOLD_GAP_MS + 10);
      expect(asked).toHaveLength(3);
      await vi.advanceTimersByTimeAsync(30_000);
      expect(asked, "half a minute is not a minute").toHaveLength(3);
      await vi.advanceTimersByTimeAsync(31_000);
      expect(asked).toHaveLength(4);
      expect(asked[3]).toEqual({ since: null });
      poller.stop();
    } finally {
      vi.useRealTimers();
    }
  });

  it("carries the cursor on the held request, because a hold is defined against one", async () => {
    const asked: PollRequest[] = [];
    const poller = createReplyPoller({
      poll: async (request) => {
        asked.push(request);
        return {
          ok: true,
          messages: asked.length === 1
            ? [{ mid: "iam_1", kind: "message", text: "hi", createdAt: "t0", reply: "hello", repliedAt: "2026-09-11T10:00:00Z" }]
            : [],
        };
      },
      onReply: () => {},
      cadence: () => pollCadence(true),
    });
    await poller.tick();
    expect(poller.cursor()).toBe("2026-09-11T10:00:00Z");
    await poller.tick();
    expect(asked[1]).toEqual({ since: "2026-09-11T10:00:00Z", wait: MAX_HOLD_SECONDS });
  });

  it("peeks with no hold, which is what a post is followed by", async () => {
    const asked: PollRequest[] = [];
    const poller = createReplyPoller({
      poll: async (request) => {
        asked.push(request);
        return { ok: true, messages: [] };
      },
      onReply: () => {},
      cadence: () => pollCadence(true),
    });
    await poller.peek();
    expect(asked[0]).toEqual({ since: null });
  });

  it("re-reads presence out of every answer, and says so only when it changed", async () => {
    const seen: (boolean | null)[] = [];
    let online = true;
    const poller = createReplyPoller({
      poll: async () => ({ ok: true, messages: [], ownerOnline: online }),
      onReply: () => {},
      onPresence: (value) => seen.push(value),
    });
    await poller.tick();
    online = false;
    await poller.tick();
    expect(seen).toEqual([true, false]);
  });

  it("says nothing about presence for a worker that does not answer it", async () => {
    const seen: unknown[] = [];
    const poller = createReplyPoller({
      poll: async () => ({ ok: true, messages: [] }),
      onReply: () => {},
      onPresence: (value) => seen.push(value),
    });
    await poller.tick();
    expect(seen).toEqual([]);
  });
});

// ── the owner's answer ─────────────────────────────────────────────────────────────────────────

describe("the owner's own switch", () => {
  it("round-trips through the wizard, the document and back", () => {
    const off = validateSiteConfig({ version: 1, capabilities: { ...DEFAULT_CAPABILITIES, leads: false } });
    expect(off.config.capabilities.leads).toBe(false);
    expect(off.notes).toEqual([]);
    // The gear opens on the settings in force, and Done rebuilds the identical document.
    const answers = answersFromConfig(off.config, "https://shop.example");
    expect(answers.capabilities.leads).toBe(false);
    expect(wizardSiteConfig(answers, "ia_shop_abcd", "site-file").capabilities.leads).toBe(false);
  });

  it("is a row in the capabilities step, with its own honest line", () => {
    const row = capabilityRows().find((r) => r.key === "leads");
    expect(row?.label).toBe("Ask for contact details");
    expect(row?.line).toContain("name, email or phone");
    // One row per key of the document, and none of them is the Looks step's business.
    expect(capabilityRows()).toHaveLength(13);
  });

  it("leaves send_to_owner alone: leads is about the FORM, not about the door", () => {
    const deps = {
      origin: "https://shop.example",
      index: {} as never,
      page: {} as never,
      knowledge: {} as never,
      crawl: async () => ({ added: [], skipped: 0 }),
      sendToOwner: async () => ({ ok: true, message: "sent" }),
    };
    const withLeads = buildSiteTools(deps, { ...DEFAULT_CAPABILITIES, leads: true });
    const without = buildSiteTools(deps, { ...DEFAULT_CAPABILITIES, leads: false });
    for (const table of [withLeads, without]) {
      expect(table.map((t) => t.schema.name)).toContain("send_to_owner");
    }
  });

  it("tells the model the asking is off, because no tool table can enforce prose", () => {
    // There is no tool for "ask them for their email" — a model does that in words — so the PROMPT is
    // the only place the owner's answer can bind at all.
    const off = capabilityPromptLines({ ...DEFAULT_CAPABILITIES, leads: false }).join(" ");
    expect(off).toContain("asking a visitor for their name, email or phone number");
    expect(capabilityPromptLines(DEFAULT_CAPABILITIES).join(" ")).not.toContain("asking a visitor");
    // With the whole door shut, the narrower line would be noise beside the wider one.
    const noMessages = capabilityPromptLines({ ...DEFAULT_CAPABILITIES, messages: false, leads: false }).join(" ");
    expect(noMessages).toContain("sending anything to the site's owner");
    expect(noMessages).not.toContain("asking a visitor");
  });

  it("says in the owner's notes that leads needs messages, and keeps their answer either way", () => {
    const { config, notes } = validateSiteConfig({ capabilities: { messages: false, leads: true } });
    expect(config.capabilities.leads).toBe(true);
    expect(notes.join(" ")).toContain("capabilities.leads does nothing");
  });
});
