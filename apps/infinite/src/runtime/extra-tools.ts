/**
 * ONE `setExtraTools`, SEVERAL THINGS THAT WANT IT.
 *
 * `AgentRuntime.setExtraTools` (contract revision 2026-09-11 (e)) replaces the whole extra table
 * with what it is handed: which is right for the runtime and wrong for its callers the moment there
 * is more than one. The inbox tools appear when a workspace is connected; `mac_run` appears when a
 * Mac is paired and holds the `terminal` grant; the two switches are unrelated and each watcher was
 * about to call that method with its own list, so whichever fired last would have quietly taken the
 * other's tools away. The failure would be invisible: no error, just an agent that stopped being able
 * to answer its inbox because somebody connected a computer.
 *
 * So the method has ONE caller in this app, here. Each feature owns a NAMED source, the union is
 * recomputed whenever any of them changes, and the order is the order the sources were first
 * registered: stable, so the tool table does not reshuffle under a model between turns.
 *
 * The map is keyed on the runtime OBJECT (a WeakMap), because a test builds several and the app
 * rebuilds one when the agent is replaced; a module-level list would leak one agent's tools into the
 * next one's table.
 */
import type { Tool } from "@00/agent-runtime";

interface ExtraToolsHost {
  setExtraTools?: (tools: Tool[]) => unknown;
}

const sources = new WeakMap<object, Map<string, Tool[]>>();

/**
 * Set (or clear, with `[]`) one feature's extra tools, and hand the runtime the union.
 *
 * Silent about a runtime that has no `setExtraTools`: a host that cannot take extras is a host whose
 * agent simply has none, and the caller is a watcher that must not throw into a Vue effect.
 */
export function setExtraToolSource(runtime: unknown, key: string, tools: Tool[]): void {
  const host = runtime as ExtraToolsHost | null;
  if (!host || typeof host.setExtraTools !== "function") return;
  let table = sources.get(host as object);
  if (!table) {
    table = new Map();
    sources.set(host as object, table);
  }
  table.set(key, tools);
  try {
    host.setExtraTools([...table.values()].flat());
  } catch {
    /* a runtime that refused the table is a runtime whose agent has the tools it had */
  }
}

/** Test seam: a suite that builds two runtimes with the same fake object needs a clean table. */
export function resetExtraToolSources(runtime: unknown): void {
  if (runtime && typeof runtime === "object") sources.delete(runtime as object);
}
