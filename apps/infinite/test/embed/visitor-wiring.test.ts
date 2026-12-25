/**
 * THE WEBSITE CHAT'S VISITOR SIDE, WIRED.
 *
 *   · The loader's readers: the host page's claim (`data-*`, `identify()`), the `?00ask=` deep link, the
 *     app a 00 Mini's `data-site` names, and a workspace-owned agent drawing no gear (the old snippet
 *     after a move).
 *   · The visitor door client: every route, signed, at the path the worker serves.
 *   · A device older than the challenge, in the workspace brain provider: verified once, the request signed
 *     afresh.
 *   · Source pins for what the DOM-bound halves must never stop doing: the strip is PINNED under the
 *     header, the module loads only for a linked site whose worker serves the door, Send order goes to
 *     the worker and never to the model, a payment link is only ever an https anchor the visitor
 *     presses, the frame's token is taken only from our own frame and origin, and the module stays out
 *     of `e.js`.
 */
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { cleanClaim, deepLinkQuestion, identityFromScript, mergeClaims, snippetAppIdOf, workspaceOwnedConfig } from "../../embed/src/visitor/prefill.js";
import { visitorDoor, fileToUpload } from "../../embed/src/visitor/door.js";
import { signingFetch } from "../../embed/src/overblast/provider.js";
import { workspaceRefusalLine, type WorkspaceDoor } from "../../embed/src/overblast/wire.js";
import { VISITOR_MODULE } from "../../embed/src/modules.js";

const read = (p: string) => readFileSync(new URL(`../../embed/src/${p}`, import.meta.url), "utf8");

const BASE = "https://registry.test/infinite";
const APP = "iaa_shop_1234";

function fakeDoor(answer: (method: string, url: string, body: string) => Response) {
  const calls: Array<{ method: string; url: string; body: string; signed: string }> = [];
  const signs: string[] = [];
  const door: WorkspaceDoor = {
    base: BASE,
    appId: APP,
    fetchImpl: (async (input: RequestInfo | URL, init?: RequestInit) => {
      const method = (init?.method ?? "GET").toUpperCase();
      const body = typeof init?.body === "string" ? init.body : "";
      calls.push({ method, url: String(input), body, signed: ((init?.headers as Record<string, string>) ?? {})["X-Infinite-Signature"] ?? "" });
      return answer(method, String(input), body);
    }) as typeof fetch,
    sign: async ({ method, url }) => {
      signs.push(`${method} ${url}`);
      return { "X-Infinite-Signature": `sig-${signs.length}` };
    },
  };
  return { door, calls, signs };
}

const json = (status: number, body: unknown) => new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });

describe("the loader's readers", () => {
  it("reads the host page's claim off the snippet, cleaned", () => {
    const attrs: Record<string, string> = { "data-name": " Ana\u0001  Silva ", "data-email": "ANA@Example.com", "data-meta": '{"plan":"pro","bad key":"x"}' };
    expect(identityFromScript({ getAttribute: (n) => attrs[n] ?? null })).toEqual({ name: "Ana Silva", email: "ana@example.com", meta: { plan: "pro" } });
    expect(identityFromScript({ getAttribute: (n) => (n === "data-meta" ? "tier=gold;id=42" : null) })).toEqual({ meta: { tier: "gold", id: "42" } });
    expect(cleanClaim({ email: "nope" })).toEqual({});
    expect(mergeClaims({ name: "A", meta: { a: "1" } }, { email: "b@c.de", meta: { b: "2" } })).toEqual({ name: "A", email: "b@c.de", meta: { a: "1", b: "2" } });
  });

  it("reads ?00ask= once, bounded, and nothing else", () => {
    expect(deepLinkQuestion("https://shop.example/menu?00ask=Do%20you%20deliver%3F")).toBe("Do you deliver?");
    expect(deepLinkQuestion("https://shop.example/menu?ask=x")).toBeNull();
    expect(deepLinkQuestion(`https://shop.example/?00ask=${"a".repeat(900)}`)!.length).toBe(500);
  });

  it("knows the app a Mini's own snippet names, and a workspace-owned agent", () => {
    expect(snippetAppIdOf({ version: 1, ref: "ia_x", appId: "iaa_abc123", linkPub: "k" })).toBe("iaa_abc123");
    expect(snippetAppIdOf({ appId: "../evil" })).toBeNull();
    expect(workspaceOwnedConfig({ ownerKind: "workspace" })).toBe(true);
    expect(workspaceOwnedConfig({ ownerKind: "link_key" })).toBe(false);
    expect(workspaceOwnedConfig(null)).toBe(false);
  });
});

describe("the visitor door client", () => {
  it("signs every route at the path the worker serves, query included", async () => {
    const { door, calls, signs } = fakeDoor(() => json(200, { ok: true }));
    const client = visitorDoor(door);
    await client.info();
    await client.messages("2026-09-25T10:00:00Z");
    await client.identity({ name: "Ana" });
    await client.pricingItems();
    await client.templates();
    await client.template("tpl 1");
    await client.tasks();
    await client.tasks("closed");
    await client.createTask({ title: "x" });
    await client.paymentLink("t/1");
    await client.viewLink("t/1");
    await client.upload({ name: "a.png", type: "image/png", data: "AAAA" });
    await client.slots({ templateId: "tpl-1", assetId: "a1" });
    const root = `${BASE}/apps/${APP}/overblast/visitor`;
    expect(calls.map((c) => `${c.method} ${c.url.slice(root.length)}`)).toEqual([
      "GET /info",
      "GET /messages?since=2026-09-25T10%3A00%3A00Z",
      "POST /identity",
      "GET /pricing-items",
      "GET /task-templates",
      "GET /task-templates/tpl%201",
      "GET /tasks?status=open",
      // "Show previous": the same list door, the done ones.
      "GET /tasks?status=closed",
      "POST /tasks",
      "POST /tasks/t%2F1/payment-link",
      "POST /tasks/t%2F1/view-link",
      "POST /upload",
      "GET /slots?templateId=tpl-1&assetId=a1",
    ]);
    // Signed over the URL actually sent, one signature per request.
    expect(signs).toEqual(calls.map((c) => `${c.method} ${c.url}`));
    expect(calls.every((c) => c.signed.startsWith("sig-"))).toBe(true);
  });

  it("turns a picture into the upload door's JSON", async () => {
    const out = await fileToUpload({ name: "a.png", type: "image/png", arrayBuffer: async () => new Uint8Array([1, 2, 3]).buffer });
    expect(out).toEqual({ name: "a.png", type: "image/png", data: "AQID" });
  });
});

describe("a device older than the challenge, in the workspace brain", () => {
  it("verifies once on device_unverified and sends the request again with a fresh signature", async () => {
    let completions = 0;
    const { door, calls } = fakeDoor(() => {
      completions++;
      return completions === 1 ? json(403, { code: "device_unverified" }) : json(200, { ok: true });
    });
    let verified = 0;
    const refusals: string[] = [];
    const fetcher = signingFetch({ door, brainReady: () => true, verify: async () => (verified++, true), onRefusal: (r) => refusals.push(r.code) });
    const url = `${BASE}/apps/${APP}/overblast/v1/chat/completions`;
    const res = await fetcher(url, { method: "POST", body: '{"messages":[]}' });
    expect(res.status).toBe(200);
    expect(verified).toBe(1);
    const sent = calls.filter((c) => c.url === url);
    expect(sent).toHaveLength(2);
    // A signature is single-use: the retry is signed afresh.
    expect(sent[0]!.signed).not.toBe(sent[1]!.signed);
    expect(refusals).toEqual([]);
  });

  it("passes the refusal on when the device could not verify", async () => {
    const { door } = fakeDoor(() => json(403, { code: "device_unverified" }));
    const refusals: string[] = [];
    const fetcher = signingFetch({ door, brainReady: () => true, verify: async () => false, onRefusal: (r) => refusals.push(r.code) });
    const res = await fetcher(`${BASE}/apps/${APP}/overblast/v1/chat/completions`, { method: "POST", body: "{}" });
    expect(res.status).toBe(403);
    expect(refusals).toEqual(["device_unverified"]);
  });

  it("says the quick-check sentence for it, not the generic one", () => {
    expect(workspaceRefusalLine("device_unverified")).toContain("quick check");
    expect(workspaceRefusalLine("human_check_failed")).toBe(workspaceRefusalLine("human_check"));
  });

  it("no longer runs the Turnstile frame from the loader", () => {
    expect(read("loader.ts")).not.toContain("runHumanCheck");
    expect(read("loader.ts")).toContain("verify: () => registry.verifyDevice(),");
  });
});

describe("what the DOM-bound halves must keep doing (source pins)", () => {
  const panel = read("panel/panel.ts");
  const loader = read("loader.ts");
  const ui = read("visitor/ui.ts");

  it("puts the strip under the header, above the transcript — pinned, never in the scrolling thread", () => {
    // `skel` is the first open's loading state (2026-10-15), drawn only while the panel carries `data-loading`.
    expect(panel).toContain("panel.append(header, presence, offlineBar, strip, crawl, skel, body, tools, waitHint, form, footer, sheet, voice);");
  });

  it("loads m/visitor.js only for a linked site whose worker serves the door", () => {
    expect(VISITOR_MODULE).toBe("/m/visitor.js");
    expect(loader).toContain("if (overblast.visitor && panel && !visitor) {");
    expect(read("registry/client.ts")).toContain("visitor: linked && v.visitor === true,");
  });

  it("draws a team line once, whether the poll or the history drew it first", () => {
    expect(loader).toContain("const drawn = teamShown.has(key);");
    // …and a line the history drew first is given its files, never a second row (2026-12-25).
    expect(loader).toContain("if (!drawn || reply.draw) panel?.ownerMessage(reply.text, reply.draw, drawn ? key : undefined);");
    expect(ui).toContain("const added = newHistory(merged.added, o.teamShown);");
    expect(ui).toContain("const lines = newHistory(cached.lines, o.teamShown);");
  });

  it("files Send order through the worker's door, never through the model", () => {
    expect(ui).toContain("const answer = await door.createTask(withEmail(orderBody(menu.items, cart), given));");
    expect(ui).not.toMatch(/surface\.ask\(/);
  });

  it("draws a payment link only as an https anchor the visitor presses", () => {
    expect(panel).toContain('if (/^https:\\/\\//.test(href)) {');
    expect(panel).toContain('el("a", { href, target: "_blank", rel: "noopener noreferrer", className: "mini-paylink", textContent: label })');
    expect(ui).not.toMatch(/location\.(assign|href\s*=)/);
    // The one tab the module opens is the visitor's own request page on their press of "Open"; a payment link is never opened by code.
    expect(ui.match(/window\.open\([^)]*\)/g)).toEqual(['window.open(url, "_blank", "noopener,noreferrer")']);
  });

  it("offers Open on every card (viewable unless an older worker says not), and opens only the visitor's own page, noopener, on their press", () => {
    const ui = read("visitor/ui.ts");
    expect(ui).toContain("if (r.viewable) acts.append(openRow(r.id));");
    // Strip and history draw the SAME card (the history's done requests are slides too), so they carry Open.
    expect(ui.match(/tileCard\(r\)/g)).toHaveLength(1);
    expect(ui).toContain("rows.forEach((r, i) => {");
    expect(ui).toContain('open.addEventListener("click", () => void openTaskView(taskId, open));');
    expect(ui).toContain("const url = taskViewUrl(answer.body.url);");
    expect(ui).toContain('window.open(url, "_blank", "noopener,noreferrer");');
    // Minted once per page load: the card keeps the link as an anchor from then on.
    expect(ui).toContain('row.append(el("a", { href: known, target: "_blank", rel: "noopener noreferrer", textContent: t("Open") }));');
    // The only window.open in the module is that one.
    expect(ui.match(/window\.open\(/g)).toHaveLength(1);
  });

  it("pins the not-done requests and reads the done ones only on \"Show previous\"", () => {
    const ui = read("visitor/ui.ts");
    expect(ui).toContain("const active = stripRows(tasks, locale).filter((r) => !r.done);");
    expect(ui).toContain('const answer = await door.tasks("open");');
    expect(ui).toContain('const answer = await door.tasks("closed");');
    expect(ui).toContain('toggle.setAttribute("aria-expanded", historyOpen ? "true" : "false");');
    // The history is read on the visitor's press, never by the 30-second poll.
    expect(ui.match(/await door\.tasks\("closed"\)/g)).toHaveLength(1);
    expect(ui.slice(ui.indexOf("const refreshStrip"), ui.indexOf("const renewPayment"))).not.toContain('"closed"');
  });

  it("takes the human-check token from our own frame, on our own origin, and nothing else", () => {
    expect(ui).toContain("if (event.origin !== origin || event.source !== frame.contentWindow) return;");
    expect(ui).toContain("`${origin}/human/?k=${encodeURIComponent(o.siteKey)}`");
  });

  it("asks a deep-linked question once per tab, after the workspace is ready", () => {
    expect(loader).toContain("const deepAsk = deepLinkQuestion(location.href);");
    expect(loader).toContain("asked = sessionStorage.getItem(key) === deepAsk;");
    expect(loader).toContain("void Promise.race([workspaceReady, new Promise((r) => setTimeout(r, 4000))]).then(() => handle.visitorSurface().ask(deepAsk));");
  });

  it("exposes identify() on the handle, and sends a claim once per change", () => {
    expect(loader).toContain("identify: (claim) => {");
    expect(ui).toContain("if (storageGet(whoKey) === stamp) return;");
  });

  it("offers the paperclip only where the owner and the workspace allow pictures, and refuses before uploading", () => {
    expect(ui).toContain("const uploadsAllowed = (): boolean => o.config.capabilities.attachments && info?.attachments === true;");
    expect(ui).toContain("clip.hidden = !uploadsAllowed();");
    // The client refusal comes BEFORE the upload call, in the same handler.
    const handler = ui.slice(ui.indexOf('picker.addEventListener("change"'), ui.indexOf("const paintTools"));
    expect(handler.indexOf("pictureRefusal(file)")).toBeGreaterThan(0);
    expect(handler.indexOf("pictureRefusal(file)")).toBeLessThan(handler.indexOf("door.upload("));
    expect(ui).toContain('el("input", { type: "file", accept: PICTURE_TYPES.join(",") })');
    // The paperclip's path, copied from @tabler/icons (never typed from memory).
    expect(ui).toContain('<path d="M15 7l-6.5 6.5a1.5 1.5 0 0 0 3 3l6.5 -6.5a3 3 0 0 0 -6 -6l-6.5 6.5a4.5 4.5 0 0 0 9 9l6.5 -6.5" />');
  });

  it("draws a picture in the visitor's line, tells the model in words, and hands it to the transcript door", () => {
    expect(ui).toContain("surface.attach({ url: stored.url, note: pictureNote(stored.filename), sent: () => showChip(null, false) });");
    expect(panel).toContain('if (a.type !== "image" || !/^https:\\/\\//.test(a.url)) continue;');
    expect(panel).toContain("pics(mine, [{ url: pic.url, type: \"image\" }]);");
    expect(panel).toContain("const failed = await answerWithBrain(pic ? `${question}\\n\\n${pic.note}`.trim() : question, used);");
    // A line that did not go keeps its picture for the retry (`send-state.ts`).
    expect(panel).toContain("if (failed && !left) {\n          keepUnsent(mine, question, pic, failed);"); // a load-cut turn is not unsent (page-open.test.ts)
    expect(panel).toContain('if (!repeat) deps.onChat?.("visitor", question, pic ? [pic] : undefined);');
    expect(panel).toContain("pics(node, line.attachments);");
    expect(loader).toContain("workspace.turns.visitor(text, pictures?.map((p) => p.url));");
  });

  it("draws ONE picture before the name: the face, the logo or the brand's name", () => {
    expect(panel).toContain('const logo = el("img", { className: "mini-head-logo", alt: "" });\n  logo.hidden = true;');
    expect(panel).toContain("faceHost,\n    logo,\n    wordmark,\n    title,");
    expect(panel).toContain("faceHost.hidden = wantLogo || wantName;");
    expect(panel).toContain('logo.onerror = () => paintIdentity({ identity: "face", logoUrl: null, name: null });'); // a broken logo is the face, never nothing
    // The worker's resolved answer, drawn as the visitor module mounts (read there: e.js is at its ceiling).
    expect(ui).toContain("const fromWorker = readHeaderEnvelope(o.header);\n  if (fromWorker) surface.identity(fromWorker);");
    expect(ui).toContain("surface.identity(fromWorker ?? resolveHeader(o.config.header?.identity, { logoUrl: logoOf(info), name: business.name })");
  });

  it("draws Privacy in the footer as an anchor to the owner's page, hidden when unset", () => {
    expect(panel).toContain('const privacy = el("a", { className: "mini-credit", target: "_blank", rel: "noopener noreferrer" });');
    expect(panel).toContain("[credit, clear, onlyHere, privacy, sponsor]");
    expect(panel).toContain("privacy.hidden = !liveConfig.privacyUrl;");
    expect(panel).toContain('privacy.textContent = t("Privacy");');
  });

  it("draws the workspace's own four button words where it has them, else the localised defaults", () => {
    expect(ui).toContain('const catalogWord = o.config.labels?.catalog ?? t("Menu");');
    expect(ui).toContain('const basketWord = o.config.labels?.basket ?? t("Basket");');
    expect(ui).toContain('const newRequestWord = o.config.labels?.newRequest ?? t("New request");');
    expect(ui).toContain("const submitWord = (fallback: string): string => o.config.labels?.submit ?? fallback;");
    // No default word is drawn directly any more, only through its label.
    expect(ui.match(/t\("Menu"\)/g)).toHaveLength(1);
    expect(ui.match(/t\("Basket"\)/g)).toHaveLength(1);
    expect(ui.match(/t\("New request"\)/g)).toHaveLength(1);
    expect(ui).toContain('submitWord(t("Send order"))');
    expect(ui.match(/submitWord\(t\("Send"\)\)/g)).toHaveLength(2);
    expect(ui).not.toMatch(/textContent: t\("Send"\)/);
  });

  it("draws the cached history at once, then asks the door only since its cursor, and keeps the union", () => {
    const load = ui.slice(ui.indexOf("const drawCached = ()"), ui.indexOf("// ── who they are"));
    expect(load.indexOf("await loadCachedHistory(historyStore, appKey)")).toBeGreaterThan(0);
    expect(load.indexOf("await loadCachedHistory(historyStore, appKey)")).toBeLessThan(load.indexOf("await door.messages(cached?.cursor ?? null)"));
    // The door is asked after this device's copy is drawn, and only on an open: `warm` draws the copy alone,
    // because `GET visitor/messages` is the read receipt the team's digest reads (2026-10-15).
    expect(load.indexOf("const cached = await drawCached();")).toBeLessThan(load.indexOf("await door.messages(cached?.cursor ?? null)"));
    expect(ui).toContain("warm: () => {\n      void loadBasics();\n      void drawCached();\n    },");
    expect(load).toContain("mergeHistory(cached?.lines ?? [], newHistory(answer.body.lines, new Set()))");
    expect(load).toContain("void saveCachedHistory(historyStore, appKey, { lines: merged.lines, cursor });");
    // The card's round trip does not hold the cached history back.
    expect(ui).toContain("void loadBasics();\n      void loadHistory();");
    // A second batch of history lands after the first, not above it.
    expect(panel).toContain('const first = drawn.length ? drawn[drawn.length - 1]!.nextSibling : body.firstChild;');
  });

  it("keeps the name prompt off unless the owner asked (intro.askName)", () => {
    expect(ui).toContain("if (!o.config.intro.askName || o.identity().name");
  });
});
