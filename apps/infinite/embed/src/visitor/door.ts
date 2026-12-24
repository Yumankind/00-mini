/**
 * THE VISITOR DOOR, CALLED: `/infinite/apps/:id/overblast/visitor/*`,
 * signed by this device exactly as every workspace door is (`overblast/wire.ts::callDoor`: the body is
 * stringified once and both signed and sent, the URL — query included — is what is signed).
 *
 * Every answer is `{ status, body }`; a refusal is the worker's sentence (`refusalSentence`), and the
 * caller decides whether the visitor reads it.
 */

import { callDoor, doorUrl, refusalSentence, type DoorAnswer, type WorkspaceDoor } from "../overblast/wire.js";
import type { IdentityClaim } from "./prefill.js";

const enc = encodeURIComponent;

export interface VisitorDoorClient {
  info(): Promise<DoorAnswer>;
  messages(since?: string | null): Promise<DoorAnswer>;
  identity(claim: IdentityClaim): Promise<DoorAnswer>;
  pricingItems(): Promise<DoorAnswer>;
  /** What a basket costs, by the worker's pricing engine: `{ pricing, exact }`, tax included. Read-only;
   *  the body is the basket's `{ pricingItems }`, exactly as the create door takes it. A worker without
   *  the door answers 404, and the basket falls back to its own sum. */
  pricingEstimate(body: { pricingItems: Array<Record<string, unknown>> }): Promise<DoorAnswer>;
  templates(): Promise<DoorAnswer>;
  template(id: string): Promise<DoorAnswer>;
  tasks(status?: "open" | "closed" | "all"): Promise<DoorAnswer>;
  createTask(body: Record<string, unknown>): Promise<DoorAnswer>;
  paymentLink(taskId: string): Promise<DoorAnswer>;
  /** A view-only `overblast.app/share/<token>` of one of the visitor's own requests. */
  viewLink(taskId: string): Promise<DoorAnswer>;
  /** A picture, or a voice note with its `durationMs`, answered with its transcript. */
  upload(file: { name: string; type: string; data: string; durationMs?: number }): Promise<DoorAnswer>;
  slots(query: Record<string, string>): Promise<DoorAnswer>;
  /** "Find my requests": the one answer for every address; `page` is where the link lands. */
  recover(email: string, page: string): Promise<DoorAnswer>;
  /** The emailed link's token, spent as this device. */
  redeem(token: string): Promise<DoorAnswer>;
  /** The documents this visitor's conversation is asked to sign. */
  signingList(): Promise<DoorAnswer>;
  /** One of them: the summary, its HTML (for a sandboxed frame), the signer's name, consent and guidance. */
  signingRead(documentId: string): Promise<DoorAnswer>;
  signingConsent(documentId: string): Promise<DoorAnswer>;
  /** A drawn (`imageDataUrl`) or typed (`typedName` + `adopt`) signature, over the `docHash` shown. */
  signingSign(documentId: string, body: Record<string, unknown>): Promise<DoorAnswer>;
  /** The signed PDF back from the signer's own tool, naming the hash of the copy they downloaded. */
  signingExternal(documentId: string, body: { downloadedHash: string; pdfBase64: string }): Promise<DoorAnswer>;
  /** The current PDF, as bytes with its `x-artifact-hash`, or a refusal. */
  signingArtifact(documentId: string): Promise<{ ok: true; blob: Blob; hash: string } | { ok: false; answer: DoorAnswer }>;
}

export function visitorDoor(door: WorkspaceDoor): VisitorDoorClient {
  const get = (suffix: string) => callDoor(door, "GET", `/visitor${suffix}`);
  const post = (suffix: string, body?: unknown) => callDoor(door, "POST", `/visitor${suffix}`, body);
  return {
    info: () => get("/info"),
    messages: (since) => get(`/messages${since ? `?since=${enc(since)}` : ""}`),
    identity: (claim) => post("/identity", claim),
    pricingItems: () => get("/pricing-items"),
    pricingEstimate: (body) => post("/pricing/estimate", body),
    templates: () => get("/task-templates"),
    template: (id) => get(`/task-templates/${enc(id)}`),
    tasks: (status = "open") => get(`/tasks?status=${status}`),
    createTask: (body) => post("/tasks", body),
    paymentLink: (taskId) => post(`/tasks/${enc(taskId)}/payment-link`),
    viewLink: (taskId) => post(`/tasks/${enc(taskId)}/view-link`),
    upload: (file) => post("/upload", file),
    slots: (query) => get(`/slots?${new URLSearchParams(query).toString()}`),
    recover: (email, page) => post("/recover", { email, page }),
    redeem: (token) => post("/recover/redeem", { token }),
    signingList: () => get("/signing"),
    signingRead: (id) => get(`/signing/${enc(id)}`),
    signingConsent: (id) => post(`/signing/${enc(id)}/consent`, {}),
    signingSign: (id, body) => post(`/signing/${enc(id)}`, body),
    signingExternal: (id, body) => post(`/signing/${enc(id)}/external`, body),
    signingArtifact: async (id) => {
      // THE ONE ANSWER THAT IS NOT JSON: the PDF's bytes, and the hash the upload must name back. Signed
      // like every other call (an empty body, the URL as sent); a refusal is JSON and read as one.
      const url = doorUrl(door, `/visitor/signing/${enc(id)}/artifact`);
      const headers = await door.sign({ method: "GET", url, body: "" });
      if (!headers) return { ok: false, answer: { status: 0, body: { code: "not_registered" } } };
      try {
        const res = await door.fetchImpl(url, { method: "GET", mode: "cors", credentials: "omit", headers });
        const hash = res.headers.get("x-artifact-hash") ?? "";
        if (res.ok && hash) return { ok: true, blob: await res.blob(), hash };
        const body = (await res.json().catch(() => ({}))) as Record<string, unknown>;
        return { ok: false, answer: { status: res.status, body: body && typeof body === "object" ? body : {} } };
      } catch (err) {
        return { ok: false, answer: { status: 0, body: { code: "network", error: String(err) } } };
      }
    },
  };
}

/** A 2xx answer. */
export function ok(answer: DoorAnswer): boolean {
  return answer.status >= 200 && answer.status < 300;
}

/** The sentence a visitor reads for a refused answer. */
export function sentenceOf(answer: DoorAnswer): string {
  return refusalSentence(answer);
}

/** A picture as the upload door takes it: base64 of its bytes, its name and its type. */
export async function fileToUpload(file: { name: string; type: string; arrayBuffer(): Promise<ArrayBuffer> }): Promise<{ name: string; type: string; data: string }> {
  const bytes = new Uint8Array(await file.arrayBuffer());
  let bin = "";
  const CHUNK = 0x8000;
  for (let i = 0; i < bytes.length; i += CHUNK) bin += String.fromCharCode(...bytes.subarray(i, i + CHUNK));
  return { name: file.name, type: file.type, data: btoa(bin) };
}
