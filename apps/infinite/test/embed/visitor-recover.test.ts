/**
 * A VISITOR'S EMAIL, TO GET A REQUEST BACK, ON THE EMBED.
 *
 *   · The emailed link's `#00recover=<token>`: only a worker-shaped token is read, and the fragment is taken
 *     off the address (replaced, never pushed; a hash router's own part kept) before anything is sent.
 *   · The door client: `recover` and `redeem`, signed, at the worker's paths, the token in the body.
 *   · The decisions: the address rule, what a form sends, the one answer for every address, the lines.
 *   · Source pins for the DOM-bound halves: the forms, the simple request and the basket carry the optional
 *     field (the page they were sent from rides with an address), "Find my requests" is on the card and the
 *     forms, the token is spent on the first open, the field and the sheet are the lazy `m/recover.js`, and
 *     `e.js` knows one regular expression.
 */
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { applyTranslations } from "../../src/i18n/i18n.js";
import {
  cleanEmail,
  emailedLine,
  emailToSend,
  RECOVER_MODULE,
  recoverLine,
  recoverTokenOf,
  redeemLine,
  takeRecoverToken,
  withoutRecoverFragment,
} from "../../embed/src/visitor/recover-model.js";
import { visitorDoor } from "../../embed/src/visitor/door.js";
import type { WorkspaceDoor } from "../../embed/src/overblast/wire.js";

const read = (p: string) => readFileSync(new URL(`../../embed/src/${p}`, import.meta.url), "utf8");
const TOKEN = `${"a".repeat(47)}0.${"b".repeat(39)}9`;

describe("the emailed link's fragment", () => {
  it("reads only a worker-shaped token", () => {
    expect(recoverTokenOf(`#00recover=${TOKEN}`)).toBe(TOKEN);
    expect(recoverTokenOf(`#/menu&00recover=${TOKEN}`)).toBe(TOKEN);
    for (const bad of ["", "#00recover=", `#00recover=${TOKEN.toUpperCase()}`, `#recover=${TOKEN}`, `#x00recover=${TOKEN}`, `#00recover=${TOKEN}x`, "#00recover=<b>"]) {
      expect(recoverTokenOf(bad)).toBeNull();
    }
  });

  it("takes only its own part off, keeping a hash router's", () => {
    expect(withoutRecoverFragment(`#00recover=${TOKEN}`)).toBe("");
    expect(withoutRecoverFragment(`#/menu&00recover=${TOKEN}`)).toBe("#/menu");
    expect(withoutRecoverFragment(`#00recover=${TOKEN}&tab=2`)).toBe("#tab=2");
  });

  it("replaces the history entry (never pushes one) with the page's own state, and answers the token", () => {
    const calls: Array<[unknown, string, string | undefined]> = [];
    const hist = { state: { route: 7 }, replaceState: (data: unknown, unused: string, url?: string) => void calls.push([data, unused, url]) };
    expect(takeRecoverToken({ hash: `#/menu&00recover=${TOKEN}`, pathname: "/shop", search: "?a=1" }, hist)).toBe(TOKEN);
    expect(calls).toEqual([[{ route: 7 }, "", "/shop?a=1#/menu"]]);
    // A malformed one is still taken off (it is not the page's), and answers nothing.
    expect(takeRecoverToken({ hash: "#00recover=nope", pathname: "/", search: "" }, hist)).toBeNull();
    expect(calls.at(-1)).toEqual([{ route: 7 }, "", "/"]);
    // A page without one is not touched.
    expect(takeRecoverToken({ hash: "#/menu", pathname: "/", search: "" }, hist)).toBeNull();
    expect(calls).toHaveLength(2);
    // A page that forbids it keeps working.
    expect(takeRecoverToken({ hash: `#00recover=${TOKEN}`, pathname: "/", search: "" }, { state: null, replaceState: () => { throw new Error("no"); } })).toBe(TOKEN);
  });
});

describe("the door client", () => {
  it("signs recover and redeem at the worker's paths, with the page and the token in the body", async () => {
    const calls: Array<{ method: string; url: string; body: string }> = [];
    const door: WorkspaceDoor = {
      base: "https://registry.test/infinite",
      appId: "iaa_shop_1234",
      fetchImpl: (async (input: RequestInfo | URL, init?: RequestInit) => {
        calls.push({ method: String(init?.method), url: String(input), body: String(init?.body ?? "") });
        return new Response(JSON.stringify({ ok: true }), { status: 200, headers: { "content-type": "application/json" } });
      }) as typeof fetch,
      sign: async () => ({ "X-Infinite-Signature": "sig" }),
    };
    const client = visitorDoor(door);
    await client.recover("ana@example.com", "/menu");
    await client.redeem(TOKEN);
    const root = "https://registry.test/infinite/apps/iaa_shop_1234/overblast/visitor";
    expect(calls.map((c) => [c.method, c.url.slice(root.length), JSON.parse(c.body)])).toEqual([
      ["POST", "/recover", { email: "ana@example.com", page: "/menu" }],
      ["POST", "/recover/redeem", { token: TOKEN }],
    ]);
  });
});

describe("the decisions", () => {
  it("keeps the worker's address rule", () => {
    expect(cleanEmail("  Ana@Example.COM ")).toBe("ana@example.com");
    expect(cleanEmail("ana at example")).toBeNull();
    expect(cleanEmail(`${"a".repeat(200)}@x.io`)).toBeNull();
    expect(cleanEmail(42)).toBeNull();
  });

  it("sends a typed address, nothing for none or the one on file, and refuses a malformed one before any call", () => {
    applyTranslations({}, null);
    expect(emailToSend("ana@example.com", false)).toEqual({});
    expect(emailToSend("   ", true)).toEqual({});
    expect(emailToSend(" Ana@Example.com ", true)).toEqual({ email: "ana@example.com" });
    expect(emailToSend("ana@", true)).toEqual({ error: "That email address doesn't look right. Check it, or leave it empty." });
  });

  it("says where the link went only when the worker says it emailed one", () => {
    applyTranslations({}, null);
    expect(emailedLine({ emailedTo: "ana@example.com" })).toBe("We've emailed ana@example.com a link to open it any time.");
    expect(emailedLine({ ok: true })).toBeNull();
  });

  it("draws the ONE answer for every 2xx, whatever the worker's body says", () => {
    applyTranslations({}, null);
    const one = "If we have requests for this address, we've sent a link.";
    expect(recoverLine({ status: 200, body: { ok: true, message: "anything" } })).toEqual({ ok: true, text: one });
    expect(recoverLine({ status: 200, body: {} })).toEqual({ ok: true, text: one });
    expect(recoverLine({ status: 400, body: { code: "bad_email" } }).ok).toBe(false);
    expect(recoverLine({ status: 429, body: { code: "rate_limited" } }).text).toBe("Too many tries from this browser. Try again later.");
    expect(recoverLine({ status: 0, body: {} }).text).toBe("That did not go through. Try again.");
  });

  it("says what the link did, and a spent one in one sentence", () => {
    applyTranslations({}, null);
    expect(redeemLine({ status: 200, body: { restored: 2 } })).toBe("Your requests are back in this browser.");
    expect(redeemLine({ status: 200, body: { restored: 0 } })).toBe("Your requests are already in this browser.");
    expect(redeemLine({ status: 410, body: { code: "link_spent" } })).toBe("This link has expired or was already used. Ask for a new one with Find my requests.");
    expect(redeemLine({ status: 0, body: {} })).toBe("This link could not be opened. Check your connection and open it again.");
  });
});

describe("the drawing, pinned", () => {
  const ui = read("visitor/ui.ts");
  const recover = read("visitor/recover.ts");

  it("puts the optional field on the simple request, a form and the basket, and sends the page with an address", () => {
    expect(ui.match(/attachEmailRow\(sheet\.body, "request"\)/g)).toHaveLength(2);
    expect(ui).toContain('const email = attachEmailRow(emailHolder, "order");');
    expect(ui).toContain("sheet.body.append(emailHolder);");
    expect(ui).toMatch(/door\.createTask\(withEmail\(orderBody\(menu\.items, cart\), given\)\)/);
    expect(ui).toMatch(/door\.createTask\(withEmail\(\{ title: title\.value\.trim\(\), description: details\.value\.trim\(\) \}, given\)\)/);
    expect(ui).toMatch(/door\.createTask\(withEmail\(\{ templateId, templateData \}, given\)\)/);
    expect(ui).toContain("given.email ? { ...body, email: given.email, page: location.pathname } : body;");
    // A refused address is the form's sentence; nothing is sent.
    expect(ui.match(/if \("error" in given\) \{\s*error\.textContent = given\.error;\s*return;/g)).toHaveLength(3);
  });

  it("the field: why, what for, optional, 16px on touch (the panel's field rule), and the address on file with Change", () => {
    expect(recover).toContain('t("Your email, to get this back later")');
    expect(recover).toContain('t("Without it, only this browser can open this request.")');
    expect(recover).toContain('t("We use your email only to send you a link and updates about this request.")');
    expect(recover).toContain('autocomplete: "email"');
    expect(recover).not.toMatch(/required/);
    expect(recover).toContain('className: "mv-field mv-email"');
    expect(ui).toMatch(/@media \(pointer: coarse\) \{ \.mv-field input, \.mv-field select, \.mv-field textarea \{ font-size: 16px; \} \}/);
    expect(recover).toContain('t("Change")');
  });

  it("the stylesheet: the panel's tokens only, no raw colour, no one-sided border", () => {
    const css = /export const RECOVER_CSS = `([\s\S]*?)`;/.exec(recover)![1]!;
    expect(css).not.toMatch(/#[0-9a-f]{3,8}\b|rgb\(/i);
    expect(css).not.toMatch(/border-(left|right|top|bottom)\s*:/);
  });

  it("Find my requests is on the About sheet and the forms, the email door one level under it, and draws the one answer", () => {
    // 2026-10-01: Find my requests is this browser's list; "Get a link by email" is a screen under it.
    expect(ui).toContain('row("list-details", t("Find my requests"), { onClick: () => openRequests(openCard), count: myRequests().length })');
    expect(ui).toContain('find.addEventListener("click", () => openRequests(openForms));');
    expect(ui).toContain('row("mail", t("Get a link by email"), { onClick: () => openFind(() => openRequests(parent)) })');
    expect(ui).toContain('send: (email) => door.recover(email, location.pathname)');
    expect(recover).toContain("const line = recoverLine(await opts.send(email));");
    expect(recover).toContain("answer.textContent = line.text;");
  });

  it("spends the token on the first open, as this device, and refreshes the strip", () => {
    expect(ui).toContain("const recoverToken = tasksAllowed ? takeRecoverToken(location, history) : null;");
    expect(ui).toMatch(/void refreshStrip\(\);\s*void redeemOnce\(\);/);
    expect(ui).toMatch(/const answer = await door\.redeem\(recoverToken\);\s*surface\.note\(redeemLine\(answer\)\);/);
  });

  it("the field and the sheet are a lazy module of their own, with their stylesheet", () => {
    expect(RECOVER_MODULE).toBe("/m/recover.js");
    expect(ui).toContain("loadModule<RecoverModule>(o.productHost, RECOVER_MODULE)");
    expect(ui).toContain("m.injectRecoverCss(surface.shadow)");
    expect(ui).not.toMatch(/^import \{[^}]*\b(emailRow|drawFind)\b[^}]*\} from "\.\/recover\.js";/m);
    expect(read("../vite.modules.config.ts")).toContain('recover: "embed/src/entries/recover.ts"');
  });

  it("e.js knows one regular expression: the link opens the panel", () => {
    const loader = read("loader.ts");
    expect(loader).toContain("if (/00recover=/.test(location.hash)) handle.open();");
    expect(loader).not.toMatch(/recover-model|RECOVER_MODULE|takeRecoverToken/);
  });
});
