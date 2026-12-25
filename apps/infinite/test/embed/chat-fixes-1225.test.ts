import { afterEach, describe, expect, it, vi } from "vitest";
import { readFileSync } from "node:fs";
import type { Store } from "../../embed/src/index/store.js";
import { createRegistryClient } from "../../embed/src/registry/client.js";
import { createRegistryState } from "../../embed/src/registry/state.js";
import { createOwnerOutbox, notSentSentence } from "../../embed/src/registry/send.js";
import { asksForPerson, leadPrompt, presenceLine, type LeadState } from "../../embed/src/registry/leads.js";
import { LEAD_CSS, leadNote, renderLeadForm } from "../../embed/src/registry/lead-form.js";
import { drawTeamFiles, teamFiles } from "../../embed/src/registry/team-files.js";
import { slowLookDue, SLOW_LOOK_MS } from "../../embed/src/registry/poll.js";
import { filedWell, notSentLine } from "../../embed/src/panel/send-state.js";
import { fileFromCard, reportProblemTool, type CardAnswer, type CardRequest } from "../../embed/src/report/tool.js";
import { reportDraftKey, type FeedbackCapabilities } from "../../embed/src/report/caps.js";
import { showReportCard, type CardDeps } from "../../embed/src/report/card.js";
import { clearSiteMemory } from "../../embed/src/clear.js";
import { contrastRatio } from "../../embed/src/visitor/brand-contrast.js";
import { MD_CSS } from "../../src/mini/md-css.js";
import { FEEDBACK_CSS, MINI_CORE_CSS } from "../../src/mini/mini-css.js";
import { NUDGE_CSS } from "../../embed/src/report/nudge.js";
import { FakeEl, fakeCorner } from "./fake-dom.js";

const read = (p: string) => readFileSync(new URL(`../../embed/src/${p}`, import.meta.url), "utf8");
const panel = read("panel/panel.ts");
const loader = read("loader.ts");

/** `sessionStorage`, for a node run. */
function tab(): Map<string, string> {
  const map = new Map<string, string>();
  (globalThis as { sessionStorage?: unknown }).sessionStorage = {
    getItem: (k: string) => map.get(k) ?? null,
    setItem: (k: string, v: string) => void map.set(k, v),
    removeItem: (k: string) => void map.delete(k),
  };
  return map;
}
afterEach(() => {
  delete (globalThis as { sessionStorage?: unknown }).sessionStorage;
});

/** The card in a root that counts as connected, with its controls by name. */
function drawn(draftKey: string | null = null) {
  const { root, panel: body } = fakeCorner();
  const cards: { node: FakeEl; text: string }[] = [];
  const surface = { shadow: root, open: vi.fn(), closePanel: vi.fn(), note: vi.fn(), card: (node: FakeEl, text: string) => { cards.push({ node, text }); body.append(node); } };
  const deps = { surface, page: {}, language: () => null, translations: () => ({}), draftKey } as unknown as CardDeps;
  const show = (r: Partial<CardRequest> = {}) => showReportCard(deps, { summary: "", picker: false, handOff: false, pickFirst: false, ...r });
  const live = () => cards.map((c) => c.node).filter((n) => n.isConnected && n.querySelector("textarea"));
  const box = () => live().at(-1)!;
  const button = (words: string): FakeEl => {
    const all: FakeEl[] = [];
    const walk = (n: FakeEl): void => n.children.forEach((c) => (c.tag === "button" && all.push(c), walk(c)));
    walk(box());
    return all.find((b) => b.textContent === words)!;
  };
  const words = () => box().querySelector("textarea") as unknown as { value: string };
  return { show, live, box, button, words, cards, surface };
}

describe("1 and 12: the report card says how it ended, is one card, and keeps its words", () => {
  it("comes back with the words, an error and Retry when the filing failed, and goes when it worked", async () => {
    const d = drawn();
    const tries: string[] = [];
    const filed = fileFromCard((r) => d.show(r), { summary: "The total is wrong", picker: false, handOff: false, pickFirst: false }, async (a) => {
      tries.push(a.message);
      return tries.length < 2 ? { filed: false, reason: "http_500" } : { filed: true, reference: "R-1" };
    });
    d.button("Send").fire("click");
    expect(d.button("Sending…")).toBeTruthy();
    await vi.waitFor(() => expect(d.button("Retry")).toBeTruthy());
    expect(d.words().value).toBe("The total is wrong");
    const said: (string | null)[] = [];
    const walk = (n: FakeEl): void => n.children.forEach((c) => (c.attrs.role === "alert" && said.push(c.textContent), walk(c)));
    walk(d.box());
    expect(said).toEqual(["That did not go through. Try again."]);
    d.button("Retry").fire("click");
    expect(await filed).toEqual({ filed: true, reference: "R-1" });
    expect(tries).toEqual(["The total is wrong", "The total is wrong"]);
    expect(d.live()).toEqual([]);
  });

  it("is one card however often it is asked for: the newer has the older one's words, and the older is a no", async () => {
    const d = drawn();
    const first = d.show();
    d.words().value = "Half a sentence";
    const second = d.show({ summary: "The agent's own line" });
    expect(await first).toEqual({ send: false });
    expect(d.live().length).toBe(1);
    expect(d.words().value).toBe("Half a sentence");
    d.button("Send").fire("click");
    const sent = await second;
    expect(sent).toMatchObject({ send: true, message: "Half a sentence" });
    // While that one is on its way a third is not drawn at all.
    expect(await d.show()).toEqual({ send: false });
    expect(d.live().length).toBe(1);
    expect((sent as CardAnswer & { send: true }).done!({ filed: true })).toBeNull();
    expect(d.live().length).toBe(0);
  });

  it("keeps the draft across a page, and lets go of it on Cancel, on Stop and on Clear memory", async () => {
    const store = tab();
    const key = reportDraftKey("iaa_1");
    const d = drawn(key);
    const answer = d.show();
    d.words().value = "It breaks on";
    d.box().querySelector<FakeEl>("textarea")!.fire("input");
    expect(store.get(key)).toBe("It breaks on");
    d.button("Cancel").fire("click");
    expect(await answer).toEqual({ send: false });
    expect(store.has(key)).toBe(false);

    const stop = new AbortController();
    const waiting = d.show({ summary: "x", signal: stop.signal });
    expect(store.get(key)).toBe("x");
    stop.abort();
    expect(await waiting).toEqual({ send: false });
    expect(store.has(key)).toBe(false);

    store.set(key, "again");
    await clearSiteMemory({ index: { size: () => 0, clearAll: async () => {} }, ref: "r", session: sessionStorage, visitor: { appId: "iaa_1", local: null } } as never);
    expect(store.has(key)).toBe(false);
    // Nothing half said is a line of the next page's conversation, and a draft put back opens no closed chat.
    expect(d.cards.every((c) => c.text === "")).toBe(true);
    d.surface.open.mockClear();
    void d.show({ summary: "again", quiet: true });
    expect(d.surface.open).not.toHaveBeenCalled();
  });

  it("hands the agent's Stop to the card", async () => {
    const caps: FeedbackCapabilities = { available: true, source: "embed", picker: false, screenshot: false, shake: false, pointer: "fine" };
    const card = vi.fn(async (): Promise<CardAnswer> => ({ send: false }));
    const signal = new AbortController().signal;
    await reportProblemTool({ capabilities: () => caps, library: () => null, card, fileOwn: vi.fn(), onFiled: vi.fn() }).run({ summary: "x" }, { signal } as never);
    expect(card).toHaveBeenCalledWith(expect.objectContaining({ signal }));
  });
});

describe("2 and 9: the confirm card is what happened, and Stop is a no", () => {
  it("tells the card how the post ended, and says nothing technical", async () => {
    const heard: boolean[] = [];
    let ok = true;
    const outbox = createOwnerOutbox({ post: async () => (ok ? { ok: true, mid: "m" } : { ok: false, code: "network", message: "The registry could not be reached (TypeError)." }) as never, confirm: async () => true, onAnswered: (v) => heard.push(v) });
    expect((await outbox.send("message", "a")).ok).toBe(true);
    ok = false;
    expect(await outbox.send("message", "b")).toEqual({ ok: false, message: "That did not go through. Try again." });
    expect(heard).toEqual([true, false]);
  });

  it("knows a refused filing from a filed one, though the runtime completes both", () => {
    const done = { type: "tool_completed", name: "create_todo" };
    expect(filedWell({ ...done, output: '{"id":"t1"}' })).toBe(true);
    expect(filedWell({ ...done, output: "That time was just taken." })).toBe(false);
    expect(filedWell({ ...done, name: "read_business_info", output: "{}" })).toBe(false);
    expect(filedWell({ type: "tool_failed", name: "create_todo" })).toBe(false);
    expect(loader).toContain("if (filedWell(event)) visitor?.refreshRequests?.();");
  });

  it("says Sending… on the press, above the answer, and Stop or a clear answers no", () => {
    const card = panel.slice(panel.indexOf("const confirmAsk"), panel.indexOf("const leadsOn"));
    expect(card).toContain('note(box, value ? t("Sending…") : t("Nothing was sent."));');
    expect(card).toContain("box.after(bubble);");
    expect(card).toContain("refuse = () => answer(false);");
    expect(panel).toMatch(/active\.abort\(\);\n\s+refuse\?\.\(\);/);
    expect(MD_CSS).toMatch(/\.mini-detail \{ white-space: pre-line; max-height: 40vh; overflow: auto;/);
  });
});

describe("4 and 7: the details form", () => {
  const state = (over: Partial<LeadState> = {}): LeadState => ({ allowed: true, ownerOnline: true, waitedMs: null, agentStuck: false, asked: false, captured: false, ...over });

  it("comes whenever a person is asked for, and says so rather than that it could not answer", () => {
    expect(leadPrompt(state({ person: true }))).toBe("person");
    expect(leadPrompt(state({ person: true, asked: true }))).toBe("person");
    expect(leadPrompt(state({ person: true, ownerOnline: false }))).toBe("away");
    expect(leadPrompt(state({ person: true, captured: true }))).toBeNull();
    expect(leadPrompt(state({ person: true, allowed: false }))).toBeNull();
    expect(leadNote("person")).toBe("Leave your details and a person will get back to you.");
  });

  it("hears the ways people ask", () => {
    for (const q of ["Can I speak with a person?", "Can I talk to someone?", "I want a human agent", "can I talk to your team"]) expect(asksForPerson(q), q).toBe(true);
    for (const q of ["what are your opening hours", "do you sell to someone abroad"]) expect(asksForPerson(q), q).toBe(false);
  });

  it("offers the form only where there is one: the row is a button, or a plain fact", () => {
    expect(presenceLine(false)).toBe("The owner is away. Leave your details and they will get back to you");
    expect(presenceLine(false, false)).toBe("The owner is away");
    expect(panel).toContain('presenceText.addEventListener("click", () => showLead("away", true));');
  });

  it("takes no cursor when it is drawn", () => {
    const { root } = fakeCorner();
    const host = new FakeEl("div");
    root.append(host);
    const seen = vi.spyOn(FakeEl.prototype, "focus");
    renderLeadForm(host as never, { reason: "person", question: "", retentionHours: () => null, maxContactFieldLength: 200, submit: async () => ({ ok: true, message: "" }), onCaptured: () => {}, language: null, translations: {} });
    expect(host.children.length).toBe(1);
    expect(seen).not.toHaveBeenCalled();
    seen.mockRestore();
  });
});

describe("3 and 5: after Forget me, and while the chat is shut", () => {
  it("looks once a minute only for somebody who wrote, with the chat shut and the page in front", () => {
    expect(SLOW_LOOK_MS).toBe(60_000);
    expect(slowLookDue({ open: false, hidden: false, wrote: true })).toBe(true);
    for (const s of [{ open: true, hidden: false, wrote: true }, { open: false, hidden: true, wrote: true }, { open: false, hidden: false, wrote: false }]) expect(slowLookDue(s)).toBe(false);
    expect(loader).toContain("slowTimer ??= setInterval(slowLook, SLOW_LOOK_MS);");
  });

  it("empties the strip and tells the visitor module", () => {
    expect(loader).toMatch(/const ok = await registry\.forgetMe\(\);\n\s+visitor\?\.forgotten\?\.\(\);/);
    expect(panel).toMatch(/await clearAll\(said\);\n\s+strip\.hidden = true;\n\s+strip\.replaceChildren\(\);/);
  });
});

describe("10 and 11: plain words, and the half answer stays", () => {
  it("has one sentence for every failure and one for too many", () => {
    for (const code of ["network", "http_500", "inbox_full", "bad_request"]) expect(notSentSentence(code), code).toBe("That did not go through. Try again.");
    for (const code of ["rate_limited", "ip_limited"]) expect(notSentSentence(code), code).toBe("Not sent: too many messages at once");
    expect(notSentLine("failed")).toBe("That did not go through. Try again.");
    expect(panel).not.toContain("That did not work ({error})");
  });

  it("keeps what was said with one Retry, which takes both back before asking again", () => {
    expect(panel).toContain('t("The answer stopped early.")');
    expect(panel).toMatch(/if \(at >= 0\) transcript\.splice\(at, 2\);\n\s+entry\.half\.remove\(\);/);
    expect(panel).not.toContain('if (event.type === "error") rewrite(');
  });
});

describe("8, 13, 14, 15 and 16: seen, heard and reached", () => {
  it("shows the pointer's hint on the round launcher, in the words of the hand that is there", () => {
    expect(FEEDBACK_CSS).toMatch(/\.mini\[data-launcher\] \.mini-launcher\[data-picking\] > span:last-child \{ display: inline;/);
    expect(read("feedback/pick.ts")).toContain('t("Tap anything on the page · Tap here to stop") : t("Click anything on the page · Esc to stop")');
  });

  it("keeps the end in view when the room changes", () => {
    expect(panel).toContain("new ResizeObserver(() => down()).observe(body);");
  });

  it("says finished lines aloud, and gives the focus back to the launcher", () => {
    expect(panel).toContain('voice.setAttribute("aria-live", "polite");');
    expect(panel).toContain("if (inside) launcher.focus({ preventScroll: true });");
  });

  it("gives a finger 40 px on every control of the panel", () => {
    const at = MINI_CORE_CSS.indexOf("/* A FINGER needs 40 px");
    const block = MINI_CORE_CSS.slice(at, MINI_CORE_CSS.indexOf("/* ── a phone", at));
    for (const c of [".mini-starter", ".mini-ask button", ".mini-offer button", ".mini-unsent button", ".mini-send", ".mini-stop", ".mini-pick-point", ".mini-icon", ".mini-footer > button"]) expect(block, c).toContain(c);
    expect(NUDGE_CSS).toContain("@media (pointer: coarse) { .mini-report-entry { min-height: 40px;");
    expect(LEAD_CSS).toContain("@media (pointer: coarse) { .mini-lead button, .mini-lead-field { min-height: 40px;");
  });

  it("reads the faint text at 4.5:1 in both themes", () => {
    for (const [theme, grounds] of [["light", ["void", "card", "panel"]], ["dark", ["void", "card", "panel"]]] as const) {
      const from = MINI_CORE_CSS.indexOf(`[data-theme="${theme}"] .mini, .mini[data-theme="${theme}"] {`);
      const block = MINI_CORE_CSS.slice(from, MINI_CORE_CSS.indexOf("}", from));
      const token = (n: string): string => new RegExp(`--mini-${n}: (#[0-9a-f]{6})`).exec(block)![1]!;
      for (const g of grounds) expect(contrastRatio(token("faint"), token(g)), `${theme} ${g}`).toBeGreaterThanOrEqual(4.5);
    }
  });
});

describe("the files a person on the team sent", () => {
  const row = (cls = "mini-row owner"): FakeEl => {
    fakeCorner();
    const node = Object.assign(new FakeEl("div"), { className: cls, classList: { contains: (c: string) => cls.split(" ").includes(c) } });
    node.append(Object.assign(new FakeEl("div"), { className: "mini-md" }));
    return node;
  };
  const links = (n: FakeEl) => n.children.filter((c) => c.tag === "a") as unknown as { href: string; rel: string; target: string; textContent: string; children: FakeEl[] }[];

  it("takes https only, at most four, with one plain line for a name", () => {
    const u = "https://files.example/a";
    expect(teamFiles(undefined)).toEqual([]);
    expect(teamFiles([{ name: "x", type: "file", url: "http://a" }, { name: "x", type: "file", url: "javascript:alert(1)" }, null, 7])).toEqual([]);
    expect(teamFiles(Array.from({ length: 9 }, () => ({ name: "a", type: "file", url: u }))).length).toBe(4);
    const [f] = teamFiles([{ name: "  bill\n\u202efdp.exe " + "x".repeat(400), type: "weird", url: u }]);
    expect(f!.type).toBe("file");
    expect(f!.name.startsWith("bill fdp.exe x")).toBe(true);
    expect(f!.name.length).toBeLessThanOrEqual(120);
    expect(teamFiles([{ url: u }])[0]!.name).toBe("File");
  });

  it("draws a link in a new tab and a picture that opens, and does not say the names twice", () => {
    const files = teamFiles([{ name: "offer.pdf", type: "file", url: "https://f.example/1" }, { name: "shirt.png", type: "image", url: "https://f.example/2" }]);
    const node = row();
    drawTeamFiles(node as never, files, true);
    drawTeamFiles(node as never, files, true);
    expect(links(node).map((a) => [a.href, a.target, a.rel])).toEqual([["https://f.example/1", "_blank", "noopener noreferrer"], ["https://f.example/2", "_blank", "noopener noreferrer"]]);
    expect(links(node)[0]!.textContent).toBe("offer.pdf");
    expect(links(node)[1]!.children[0]!.tag).toBe("img");
    expect(node.children[0]!.hidden).toBe(true);
    const words = row();
    drawTeamFiles(words as never, files, false);
    expect(words.children[0]!.hidden).toBe(false);
  });

  it("gives a row the history drew only what is missing from it", () => {
    const files = teamFiles([{ name: "offer.pdf", type: "file", url: "https://f.example/1" }, { name: "shirt.png", type: "image", url: "https://f.example/2" }]);
    const node = row();
    drawTeamFiles(node as never, files, true, true);
    expect(links(node).map((a) => a.textContent)).toEqual(["offer.pdf"]);
    expect(node.children[0]!.hidden).toBe(false);
    expect(loader).toContain("if (!drawn || reply.draw) panel?.ownerMessage(reply.text, reply.draw, drawn ? key : undefined);");
  });

  it("reads them off the poll: a line with files and no words is a line, one with neither is not, and an older server is as it was", async () => {
    const map = new Map<string, unknown>();
    const store = { get: async (k: string) => map.get(k) ?? null, set: async (k: string, v: unknown) => void map.set(k, v), del: async (k: string) => void map.delete(k), keys: async () => [...map.keys()] } as unknown as Store;
    const team = [
      { id: "1", text: "Hello", createdAt: null, by: "Ana" },
      { id: "2", text: "", createdAt: null, by: "Ana", files: [{ name: "a.pdf", type: "file", url: "https://f.example/a" }, { name: "b.png", type: "image", url: "https://f.example/b" }] },
      { id: "3", text: " ", createdAt: null, by: "Ana" },
    ];
    const state = createRegistryState({ store, origin: "https://shop.example", ref: "iaa_shop" });
    await state.write({ appId: "iaa_shop", deviceId: "iad_1" });
    const client = createRegistryClient({
      origin: "https://shop.example", ref: "iaa_shop", store, state, linkPub: () => null, base: "https://registry.example/infinite",
      fetchImpl: (async () => new Response(JSON.stringify({ messages: [], workspace: { team } }), { status: 200, headers: { "content-type": "application/json" } })) as typeof fetch,
    });
    const answer = await client.pollMessages(null);
    if (!answer.ok) throw new Error(answer.code);
    expect(answer.workspace!.team.map((r) => [r.id, r.text, typeof r.draw])).toEqual([["1", "Hello", "undefined"], ["2", "a.pdf, b.png", "function"]]);
  });

  it("registers a new device for what a forgotten visitor does next, never for a read or the team's copy", async () => {
    const map = new Map<string, unknown>();
    const store = { get: async (k: string) => map.get(k) ?? null, set: async (k: string, v: unknown) => void map.set(k, v), del: async (k: string) => void map.delete(k), keys: async () => [...map.keys()] } as unknown as Store;
    const state = createRegistryState({ store, origin: "https://shop.example", ref: "iaa_shop" });
    await state.write({ appId: "iaa_shop", deviceId: null, forgotten: true });
    const client = createRegistryClient({
      origin: "https://shop.example", ref: "iaa_shop", store, state, linkPub: () => null, base: "https://registry.example/infinite",
      fetchImpl: (async (url: string) => new Response(JSON.stringify(/challenge$/.test(url) ? { required: false } : { deviceId: "iad_new", caps: {} }), { status: /challenge$/.test(url) ? 200 : 201, headers: { "content-type": "application/json" } })) as unknown as typeof fetch,
    });
    const at = "https://registry.example/infinite/apps/iaa_shop/overblast";
    expect(await client.signFor({ method: "GET", url: `${at}/visitor/tasks`, body: "" })).toBeNull();
    expect(await client.signFor({ method: "POST", url: `${at}/transcript`, body: "{}" })).toBeNull();
    expect(await client.signFor({ method: "POST", url: `${at}/visitor/identity`, body: "{}" })).toBeNull();
    expect(await client.signFor({ method: "POST", url: `${at}/v1/chat/completions`, body: "{}" })).toMatchObject({ "X-Infinite-Device": "iad_new" });
  });
});
