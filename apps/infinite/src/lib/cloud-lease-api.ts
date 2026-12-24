/**
 * THE CLOUD SESSION'S CALLS: the worker's app-surface lease twins, against the relay origin, with the INTERNAL JWT every `/api/*` call carries.
 *
 * Nothing here decides anything. The order is `state/cloud-sessions.ts`'s; the bundle is
 * `@00/agent-fs`'s; the gates (plan, hours, `cloud.burst`, the kill switch) are the worker's, and a
 * refusal comes back as an `OverblastApiError` with the worker's own sentence and code.
 *
 * Two calls are not JSON, which is why this module has its own `raw` beside `lib/overblast-api.ts`'s
 * `call`: the bundle goes UP as the encrypted bytes themselves, and the result comes DOWN the same
 * way. Both read a refusal exactly as `call` does.
 */
import { OverblastApiError, call, refusalOf } from "./overblast-api.js";

/** The lease, as the worker answers it. Only the fields this side reads. */
export interface LeaseWire {
  id: string;
  status: string;
  statusDetail?: string;
  mode?: string;
  createdAt?: string;
}

export function readLease(body: unknown): LeaseWire {
  const lease = ((body ?? {}) as { lease?: unknown }).lease as Record<string, unknown> | undefined;
  const id = typeof lease?.id === "string" ? lease.id : "";
  if (!id) throw new OverblastApiError("The worker did not answer with a lease.", 200, "no_lease");
  return {
    id,
    status: typeof lease?.status === "string" ? lease.status : "unknown",
    ...(typeof lease?.statusDetail === "string" ? { statusDetail: lease.statusDetail } : {}),
    ...(typeof lease?.mode === "string" ? { mode: lease.mode } : {}),
    ...(typeof lease?.createdAt === "string" ? { createdAt: lease.createdAt } : {}),
  };
}

const base = (cid: string) => `/api/computers/${encodeURIComponent(cid)}/leases`;

/** `POST …/leases` — a SESSION lease. The token comes back exactly once; the bundle key derives from it. */
export async function openSessionLease(
  origin: string,
  jwt: string,
  cid: string,
  body: { agentId: string; prompt: string; paths?: string[] },
): Promise<{ lease: LeaseWire; leaseToken: string }> {
  const answer = (await call(origin, base(cid), { method: "POST", bearer: jwt, body: { ...body, mode: "session" } })) as {
    leaseToken?: unknown;
  };
  const leaseToken = typeof answer?.leaseToken === "string" ? answer.leaseToken : "";
  if (!leaseToken) throw new OverblastApiError("The worker did not answer with a lease token.", 200, "no_lease_token");
  return { lease: readLease(answer), leaseToken };
}

async function raw(origin: string, path: string, init: { method: string; bearer: string; bytes?: Uint8Array }): Promise<Response> {
  const headers: Record<string, string> = { authorization: `Bearer ${init.bearer}` };
  if (init.bytes) headers["content-type"] = "application/octet-stream";
  const res = await fetch(`${origin}${path}`, {
    method: init.method,
    headers,
    // A plain ArrayBuffer copy: `BodyInit` takes an ArrayBuffer, not a view over a shared one.
    ...(init.bytes ? { body: init.bytes.slice().buffer as ArrayBuffer } : {}),
  });
  if (!res.ok) {
    let parsed: Record<string, unknown> = {};
    try {
      parsed = JSON.parse(await res.text()) as Record<string, unknown>;
    } catch {
      /* a body that is not JSON has no sentence of its own */
    }
    throw refusalOf(parsed, res.status);
  }
  return res;
}

/** `PUT …/:leaseId/bundle` — the encrypted session bundle, as bytes. */
export async function uploadLeaseBundle(origin: string, jwt: string, cid: string, leaseId: string, bytes: Uint8Array): Promise<void> {
  await raw(origin, `${base(cid)}/${encodeURIComponent(leaseId)}/bundle`, { method: "PUT", bearer: jwt, bytes });
}

export async function startSessionLease(origin: string, jwt: string, cid: string, leaseId: string): Promise<LeaseWire> {
  return readLease(await call(origin, `${base(cid)}/${encodeURIComponent(leaseId)}/start`, { method: "POST", bearer: jwt }));
}

export async function getSessionLease(origin: string, jwt: string, cid: string, leaseId: string): Promise<LeaseWire> {
  return readLease(await call(origin, `${base(cid)}/${encodeURIComponent(leaseId)}`, { bearer: jwt }));
}

/** `GET …/:leaseId/download` — the result bundle's bytes. */
export async function downloadLeaseResult(origin: string, jwt: string, cid: string, leaseId: string): Promise<Uint8Array> {
  const res = await raw(origin, `${base(cid)}/${encodeURIComponent(leaseId)}/download?which=result`, { method: "GET", bearer: jwt });
  return new Uint8Array(await res.arrayBuffer());
}

export async function abortSessionLease(origin: string, jwt: string, cid: string, leaseId: string): Promise<void> {
  await call(origin, `${base(cid)}/${encodeURIComponent(leaseId)}/abort`, { method: "POST", bearer: jwt });
}

/** A lease still in flight: the `leaseLive` rule, the only states a tile may call "running". */
export function leaseLive(status: string): boolean {
  return status === "pending" || status === "running";
}
