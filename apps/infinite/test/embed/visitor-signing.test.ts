/**
 * DOCUMENTS TO SIGN THROUGH THE VISITOR DOOR.
 *
 *   · `visitor/signing.ts`: the chat links' SIGNING PURE CORE, rule for rule — the stage (consent before
 *     every capture control), the modes (never one the round did not name), the guidance rows, the card's
 *     line and action, the external file's refusals, when re-opening is the fix;
 *   · the door client: every signing route signed at the path the worker serves, the artifact as bytes
 *     with its `x-artifact-hash`, a refusal read as JSON;
 *   · source pins for the drawing: an empty-sandbox frame from a string, consent before the pad, the
 *     server's answer drawn after every act, the strip riding the requests strip's poll.
 */
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import {
  externalRefusal,
  reopenAfter,
  roleLabel,
  signChainIsExternal,
  signGuidanceRows,
  signModeFor,
  signModesOf,
  signStage,
  signingCta,
  signingDocs,
  signingStateLine,
  turnWords,
  type SigningDoc,
} from "../../embed/src/visitor/signing.js";
import { visitorDoor } from "../../embed/src/visitor/door.js";
import type { WorkspaceDoor } from "../../embed/src/overblast/wire.js";

const read = (p: string) => readFileSync(new URL(`../../embed/src/${p}`, import.meta.url), "utf8");
const doc = (over: Partial<SigningDoc> = {}): SigningDoc => ({ documentId: "doc_1", name: "Lease", you: { role: "tenant", state: "pending" }, turn: ["tenant"], canSign: true, consentedAt: "2026-09-25T10:00:00Z", modes: ["drawn", "typed", "external"], ...over });

describe("the stage", () => {
  it("is read from the server's description, consent standing in front of the capture", () => {
    expect(signStage(null)).toBe("none");
    expect(signStage(doc({ completedAt: "x" }))).toBe("complete");
    expect(signStage(doc({ you: null }))).toBe("read_only");
    expect(signStage(doc({ you: { role: "tenant", state: "signed" } }))).toBe("signed_waiting");
    expect(signStage(doc({ canSign: false, turn: ["landlord"] }))).toBe("waiting");
    expect(signStage(doc({ consentedAt: null }))).toBe("consent");
    expect(signStage(doc())).toBe("sign");
  });

  it("offers only the modes the round named, and opens on one it offers", () => {
    expect(signModesOf(doc({ modes: ["external", "bogus"] }))).toEqual(["external"]);
    expect(signModesOf(doc({ modes: [] }))).toEqual(["drawn", "typed"]);
    expect(signModeFor(doc({ modes: ["typed"] }), "drawn")).toBe("typed");
    expect(signModeFor(doc(), "typed")).toBe("typed");
    expect(signChainIsExternal(doc({ chain: "external" }))).toBe(true);
    expect(signChainIsExternal(doc({ chain: "render" }))).toBe(false);
  });

  it("prints the server's guidance only for the modes offered", () => {
    const guidance = { modes: [{ mode: "drawn", tier: "Simple", guidance: "a" }, { mode: "external", tier: "Qualified", guidance: "b" }] };
    expect(signGuidanceRows(doc({ modes: ["drawn"], guidance })).map((r) => r.mode)).toEqual(["drawn"]);
  });

  it("says where a document stands, in the visitor's language", () => {
    expect(signingStateLine(doc({ completedAt: "x" }))).toBe("Everyone signed");
    expect(signingStateLine(doc({ you: null }))).toBe("Shared with you");
    expect(signingStateLine(doc({ you: { role: "tenant", state: "signed" } }))).toBe("You signed. Waiting for the others.");
    expect(signingStateLine(doc())).toBe("Waiting for your signature");
    expect(signingStateLine(doc({ canSign: false, turn: ["landlord", "buyer_agent"] }), "en")).toBe("Waiting for Landlord and Buyer Agent to sign first");
    expect(signingStateLine(doc({ canSign: false, turn: [] }))).toBe("Waiting");
    expect(turnWords(doc({ turn: ["a", "b", "c"] }), "en")).toBe("A, B, and C");
    expect(roleLabel("buyer_agent")).toBe("Buyer Agent");
    expect(signingCta(doc())).toBe("Sign");
    expect(signingCta(doc({ canSign: false }))).toBe("View");
    expect(signingCta(doc({ completedAt: "x" }))).toBe("View");
  });

  it("reads the list, the external file's refusals, and when re-opening is the fix", () => {
    expect(signingDocs({ documents: [doc(), { name: "no id" }, null] })).toHaveLength(1);
    expect(signingDocs({})).toEqual([]);
    expect(externalRefusal({ size: 30 * 1024 * 1024, head: "%PDF-" }, 20 * 1024 * 1024)).toBe("That file is larger than 20 MB.");
    expect(externalRefusal({ size: 10, head: "GIF89" }, undefined)).toBe("That file is not a PDF. Upload the signed PDF itself.");
    expect(externalRefusal({ size: 10, head: "%PDF-" }, undefined)).toBeNull();
    for (const code of ["hash_mismatch", "stale_artifact", "mode_not_allowed"]) expect(reopenAfter(code)).toBe(true);
    expect(reopenAfter("out_of_turn")).toBe(false);
  });
});

describe("the door client", () => {
  function harness(answer: (method: string, url: string) => Response) {
    const calls: string[] = [];
    const door: WorkspaceDoor = {
      base: "https://r.test/infinite",
      appId: "iaa_1",
      fetchImpl: (async (input: RequestInfo | URL, init?: RequestInit) => {
        const method = (init?.method ?? "GET").toUpperCase();
        calls.push(`${method} ${String(input)} ${typeof init?.body === "string" ? init.body : ""} ${((init?.headers as Record<string, string>) ?? {})["X-Sig"] ?? "unsigned"}`);
        return answer(method, String(input));
      }) as typeof fetch,
      sign: async () => ({ "X-Sig": "signed" }),
    };
    return { client: visitorDoor(door), calls };
  }
  const json = (status: number, body: unknown) => new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });

  it("signs every route at the path the worker serves", async () => {
    const { client, calls } = harness(() => json(200, { ok: true }));
    await client.signingList();
    await client.signingRead("d/1");
    await client.signingConsent("d/1");
    await client.signingSign("d/1", { docHash: "h", typedName: "Ana", adopt: true });
    await client.signingExternal("d/1", { downloadedHash: "a", pdfBase64: "b" });
    const P = "https://r.test/infinite/apps/iaa_1/overblast/visitor/signing";
    expect(calls).toEqual([
      `GET ${P}  signed`,
      `GET ${P}/d%2F1  signed`,
      `POST ${P}/d%2F1/consent {} signed`,
      `POST ${P}/d%2F1 {"docHash":"h","typedName":"Ana","adopt":true} signed`,
      `POST ${P}/d%2F1/external {"downloadedHash":"a","pdfBase64":"b"} signed`,
    ]);
  });

  it("takes the artifact as bytes with its hash, and a refusal as JSON", async () => {
    const pdf = harness(() => new Response(new Uint8Array([37, 80, 68, 70, 45]), { status: 200, headers: { "content-type": "application/pdf", "x-artifact-hash": "abc123" } }));
    const got = await pdf.client.signingArtifact("doc_1");
    expect(got.ok).toBe(true);
    if (got.ok) {
      expect(got.hash).toBe("abc123");
      expect(new Uint8Array(await got.blob.arrayBuffer())[0]).toBe(37);
    }
    expect(pdf.calls[0]).toBe("GET https://r.test/infinite/apps/iaa_1/overblast/visitor/signing/doc_1/artifact  signed");
    const refused = await harness(() => json(409, { error: "Agree first.", code: "consent_missing" })).client.signingArtifact("doc_1");
    expect(refused).toEqual({ ok: false, answer: { status: 409, body: { error: "Agree first.", code: "consent_missing" } } });
    const offline = await harness(() => {
      throw new TypeError("Failed to fetch");
    }).client.signingArtifact("doc_1");
    expect(offline.ok).toBe(false);
  });
});

describe("the drawing (source pins)", () => {
  const view = read("visitor/signing-view.ts");
  const ui = read("visitor/ui.ts");

  it("draws the document in an empty-sandbox frame, from a string", () => {
    expect(view).toContain('frame.setAttribute("sandbox", "");');
    expect(view).toContain('frame.srcdoc = d.html ?? "";');
    expect(view).not.toContain("frame.src =");
    expect(view).not.toMatch(/innerHTML = [^s]/); // only the fetched icon is markup
  });

  it("asks for consent before any capture control, and draws from the server's answer after each act", () => {
    const foot = view.slice(view.indexOf("const foot = (error?: string): void => {"), view.indexOf("const wirePad"));
    const consent = foot.indexOf('if (stage === "consent") {');
    expect(consent).toBeGreaterThan(0);
    expect(consent).toBeLessThan(foot.indexOf('if (mode === "drawn") {'));
    expect(foot.slice(consent, foot.indexOf("return;", consent))).not.toContain("canvas");
    expect(view).toContain("d = { ...d, ...(answer.body as Partial<SigningDoc>) };");
    expect(view).toContain("docHash: d.docHash, imageDataUrl: pad.toDataURL(\"image/png\")");
    expect(view).toContain("answer = await door.signingExternal(id, { downloadedHash, pdfBase64: uploadBase64 });");
  });

  it("puts the cards under the requests strip as buttons, refreshed with the strip's poll", () => {
    expect(view).toContain("surface.strip.after(strip);");
    expect(view).toContain('card.setAttribute("aria-haspopup", "dialog");');
    expect(ui).toContain("void signing?.refresh();");
    expect(ui).toContain("const signing = tasksAllowed ? mountSigning({");
  });
});
