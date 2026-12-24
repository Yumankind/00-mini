/**
 * CLOUD SESSIONS FROM 00 MINI: hand one long task to the workspace's cloud, keep working here, merge
 * the result home.
 *
 * The Mac's session burst (`apps/00d/src/burst.ts::burstAgent`), in the same order and against the
 * same gates, from a tab:
 *
 *   1. OPEN   `POST /api/computers/:cid/leases {mode: "session"}`. The worker checks the
 *             plan and the hours, and `cloud.burst` for a member, and answers the lease token ONCE.
 *   2. SEAL   the token in the vault (`cloud.lease.<id>`), as the Mac keeps `burst-lease:<id>`: it
 *             is the key the result is encrypted with, so a run whose token was lost can never land.
 *   3. PACK   the engine's v2 session bundle (`@00/agent-fs` `exportSessionBundle`), the profile's
 *             brain re-pointed at the workspace's credits: the tab's own brains stay in the tab.
 *   4. UPLOAD, START. Any failure after step 1 aborts the lease and forgets the token, so a half-open
 *             run is never left on the workspace's hours.
 *   5. POLL   every 30 s WHILE THIS TAB IS OPEN AND VISIBLE, and only while a run is live. Push for a
 *             finished lease is not live (the tile says so), and nothing here runs with the tab shut.
 *   6. LAND   `done` → download → `mergeSessionResult` (the engine's merge rules) → forget the token.
 *
 * ── THE GATES ──────────────────────────────────────────────────────────────────────────────────
 *
 *   the build   `VITE_MINI_CLOUD_SESSIONS=on`. Absent is OFF, as the Mac's `cloudAgents` is dark:
 *               the tools are not registered and the card is not drawn.
 *   the fleet   `platform-flags` `cloudContainers` (read here, and refused by the worker regardless).
 *   the person  a connected workspace; the plan, the hours and `cloud.burst` are the WORKER's answers,
 *               shown verbatim when it refuses.
 *   the vault   open, because the token lives there.
 *
 * ── WHERE THE RUNS ARE KEPT ────────────────────────────────────────────────────────────────────
 *
 * In this browser's key-value store, per agent (`00.cloudRuns.<agentId>`), NOT in `profile.json`.
 * The Mac's `profile.cloudRuns` travels with the agent, and a Mac that received a browser's run would
 * look for a `burst-lease:` record its vault never had. A run started here lands here.
 */
import { computed, ref } from "vue";
import { checkSessionPaths, exportSessionBundle, mergeSessionResult } from "@00/agent-fs";
import {
  abortSessionLease,
  downloadLeaseResult,
  getSessionLease,
  leaseLive,
  openSessionLease,
  startSessionLease,
  uploadLeaseBundle,
} from "../lib/cloud-lease-api.js";
import { OverblastApiError } from "../lib/overblast-api.js";
import { kvGet, kvSet } from "../lib/kv.js";
import { readMiniPlatformFlags } from "../lib/platform-flags.js";
import { relayOrigin } from "../mac/config.js";
import { CLOUD_CREDIT_DEFAULT_MODEL } from "@00/shared";
import { activateChosen, activateWorkspaceId } from "./activate-brain.js";
import { agent } from "./agent.js";
import { overblastJwt } from "./overblast-account.js";
import { refreshSessions } from "./sessions.js";

/** The build switch. `on` and nothing else is on. */
export function cloudSessionsBuildFlag(raw: string | undefined = (import.meta as { env?: Record<string, string | undefined> }).env?.VITE_MINI_CLOUD_SESSIONS): boolean {
  return raw?.trim() === "on";
}

/** How often a live run is asked about. The Mac's safety-net poll is slower; a tab is open for less. */
export const CLOUD_POLL_MS = 30_000;

/** One run, as this browser keeps it. */
export interface CloudRun {
  leaseId: string;
  computerId: string;
  prompt: string;
  paths: string[];
  since: string;
  /** The worker's status, or `landed` once the result merged here. */
  status: string;
  detail?: string;
}

const runs = ref<CloudRun[]>([]);
const busy = ref(false);
const failure = ref<string | null>(null);
let timer: ReturnType<typeof setInterval> | null = null;
let polling = false;
const buildFlag = ref<boolean>(cloudSessionsBuildFlag());

export const cloudRuns = computed(() => runs.value);
export const cloudRunsBusy = computed(() => busy.value);
export const cloudRunsError = computed(() => failure.value);
export const cloudRunsLive = computed(() => runs.value.filter((r) => leaseLive(r.status)));

export type CloudSessionsGate = "off" | "no-workspace" | "ready";

/** Off (the build), no workspace, or ready. The plan and the grant are the worker's answers. */
export const cloudSessionsGate = computed<CloudSessionsGate>(() => {
  if (!buildFlag.value) return "off";
  if (!activateWorkspaceId.value) return "no-workspace";
  return "ready";
});

const kvKey = (agentId: string) => `00.cloudRuns.${agentId}`;
const tokenName = (leaseId: string) => `cloud.lease.${leaseId}`;

function sentence(err: unknown): string {
  if (err instanceof OverblastApiError) return err.message;
  return err instanceof Error ? err.message : String(err);
}

async function persist(): Promise<void> {
  const owned = agent.value;
  // A plain copy: IndexedDB refuses a Vue proxy (structured clone), and kvSet would swallow it.
  if (owned) await kvSet(kvKey(owned.profile.id), JSON.parse(JSON.stringify(runs.value)));
}

function update(leaseId: string, patch: Partial<CloudRun>): void {
  runs.value = runs.value.map((r) => (r.leaseId === leaseId ? { ...r, ...patch } : r));
}

/** Read this agent's runs, and resume polling if any is still live. */
export async function loadCloudRuns(): Promise<void> {
  const owned = agent.value;
  if (!owned) return;
  const stored = await kvGet<CloudRun[]>(kvKey(owned.profile.id));
  runs.value = Array.isArray(stored) ? stored : [];
  if (cloudRunsLive.value.length || runs.value.some((r) => r.status === "done")) startCloudPoll();
}

/**
 * The brain the COPY thinks with: the container's own `cloud-credits` provider, on the Overblast model
 * chosen here, else the platform's documented default for that provider (`CLOUD_CREDIT_DEFAULT_MODEL`
 * in @00/shared, the one the engine defaults to). Never the tab's own brain: it does not exist there.
 */
function cloudBrain(): { provider: string; model: string } {
  return { provider: "cloud-credits", model: activateChosen.value?.id || CLOUD_CREDIT_DEFAULT_MODEL };
}

/**
 * Start one run. Throws the sentence to show (the worker's own, for a plan, hours or grant refusal).
 * Called only after the person said yes (`cloud_session_start`, `runtime/cloud-sessions-bridge.ts`).
 */
export async function startCloudRun(input: { prompt: string; paths: string[] }): Promise<CloudRun> {
  if (cloudSessionsGate.value === "off") throw new Error("Cloud sessions are not switched on in this build.");
  const cid = activateWorkspaceId.value;
  if (!cid) throw new Error("Connect an Overblast workspace first: cloud sessions run on its hours.");
  const owned = agent.value;
  if (!owned) throw new Error("The agent is not ready yet.");
  if (!owned.vault.unlocked) throw new Error("Unlock the vault first: a cloud session's result is sealed with a key kept there.");
  const flags = await readMiniPlatformFlags();
  if (!flags.cloudContainers) throw new Error(flags.notice ?? "Cloud sessions are paused for the moment.");
  // The folders first: a git repository or a missing folder is refused before a lease is opened.
  const paths = await checkSessionPaths(owned.fs, input.paths);

  busy.value = true;
  failure.value = null;
  const origin = relayOrigin();
  try {
    const jwt = await overblastJwt();
    const { lease, leaseToken } = await openSessionLease(origin, jwt, cid, {
      agentId: owned.profile.id,
      prompt: input.prompt,
      ...(paths.length ? { paths } : {}),
    });
    try {
      await owned.vault.set(tokenName(lease.id), leaseToken);
      const { bytes } = await exportSessionBundle(owned.fs, { secret: leaseToken, paths, brain: cloudBrain() });
      await uploadLeaseBundle(origin, jwt, cid, lease.id, bytes);
      const started = await startSessionLease(origin, jwt, cid, lease.id);
      const run: CloudRun = {
        leaseId: lease.id,
        computerId: cid,
        prompt: input.prompt.slice(0, 500),
        paths,
        since: new Date().toISOString(),
        status: started.status,
      };
      runs.value = [run, ...runs.value];
      await persist();
      startCloudPoll();
      return run;
    } catch (err) {
      // Nothing half-open is left on the workspace's hours, and no key for a run that never ran.
      await abortSessionLease(origin, jwt, cid, lease.id).catch(() => {});
      await owned.vault.remove(tokenName(lease.id)).catch(() => {});
      throw err;
    }
  } catch (err) {
    failure.value = sentence(err);
    throw new Error(failure.value);
  } finally {
    busy.value = false;
  }
}

/** Download a finished run and merge it here. A locked vault leaves it `done`, to land later. */
async function landRun(run: CloudRun): Promise<void> {
  const owned = agent.value;
  if (!owned || !owned.vault.unlocked) {
    update(run.leaseId, { detail: "Finished. It merges here once the vault is unlocked." });
    return;
  }
  const token = await owned.vault.get(tokenName(run.leaseId)).catch(() => "");
  if (!token) {
    update(run.leaseId, { status: "failed", detail: "This browser no longer holds the key this run's result is sealed with." });
    return;
  }
  const jwt = await overblastJwt();
  const bytes = await downloadLeaseResult(relayOrigin(), jwt, run.computerId, run.leaseId);
  const report = await mergeSessionResult(owned.fs, bytes, { secret: token });
  const parts = [...report.applied];
  if (report.conflicts.length) parts.push(`${report.conflicts.length} kept side by side: ${report.conflicts.map((c) => c.path).join(", ")}`);
  update(run.leaseId, { status: "landed", detail: parts.join("; ") || "Nothing changed." });
  await owned.vault.remove(tokenName(run.leaseId)).catch(() => {});
  await refreshSessions().catch(() => {});
}

/** One pass over the live runs. Never throws; a run that could not be read keeps its last status. */
export async function pollCloudRuns(): Promise<void> {
  if (polling) return;
  polling = true;
  try {
    const pending = runs.value.filter((r) => leaseLive(r.status) || r.status === "done");
    if (!pending.length) {
      stopCloudPoll();
      return;
    }
    const jwt = await overblastJwt();
    for (const run of pending) {
      try {
        const lease = leaseLive(run.status) ? await getSessionLease(relayOrigin(), jwt, run.computerId, run.leaseId) : { status: run.status };
        if (lease.status !== run.status) update(run.leaseId, { status: lease.status, ...("statusDetail" in lease && lease.statusDetail ? { detail: lease.statusDetail } : {}) });
        if (lease.status === "done") await landRun({ ...run, status: "done" });
        else if (!leaseLive(lease.status)) await agent.value?.vault.remove(tokenName(run.leaseId)).catch(() => {});
      } catch (err) {
        update(run.leaseId, { detail: sentence(err) });
      }
    }
    await persist();
  } catch {
    /* signed out, or the worker unreachable: the next tick asks again */
  } finally {
    polling = false;
  }
}

/** Stop a live run. The worker's replica stands down; nothing comes home. */
export async function abortCloudRun(leaseId: string): Promise<boolean> {
  const run = runs.value.find((r) => r.leaseId === leaseId);
  if (!run || !leaseLive(run.status)) return false;
  try {
    await abortSessionLease(relayOrigin(), await overblastJwt(), run.computerId, leaseId);
    update(leaseId, { status: "aborted", detail: undefined });
    await agent.value?.vault.remove(tokenName(leaseId)).catch(() => {});
    await persist();
    return true;
  } catch (err) {
    failure.value = sentence(err);
    return false;
  }
}

/** Poll while a run is live and the tab is visible. */
export function startCloudPoll(): void {
  if (timer || typeof setInterval === "undefined") return;
  timer = setInterval(() => {
    if (typeof document !== "undefined" && document.visibilityState === "hidden") return;
    void pollCloudRuns();
  }, CLOUD_POLL_MS);
}

export function stopCloudPoll(): void {
  if (!timer) return;
  clearInterval(timer);
  timer = null;
}

/** Test seam: the module as a fresh tab, optionally with the build switch set. */
export function resetCloudSessions(opts: { buildFlag?: boolean } = {}): void {
  stopCloudPoll();
  runs.value = [];
  busy.value = false;
  failure.value = null;
  polling = false;
  buildFlag.value = opts.buildFlag ?? cloudSessionsBuildFlag();
}
