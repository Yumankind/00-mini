/**
 * CHAT, MONITORING, BOTH OR NEITHER.
 *
 * Two switches in `site.json`, and one more the registry stamps:
 *
 *   · `chat` — the launcher, the panel, the brain. Default ON: every site in service predates the key.
 *   · `monitoring` — the journey and the faults, sent to the owner's Visitors tab. When the key is
 *     absent it is `capabilities.telemetry`, which is what it was called until today, so an existing
 *     site keeps exactly the monitoring it had.
 *   · `workspaceSwitch: "off"` — stamped by the registry's `site-config` door when the workspace's
 *     website switch is off. That switch now means CHAT OFF; monitoring goes on.
 *
 * THIS FILE IS THE RULE, AND IT IS WRITTEN ONCE. `site-config.ts` reads it for the loader,
 * `monitor-entry.ts` for the monitoring loader, and `apps/infinite-site/src/embed-mode.ts` carries a
 * copy the site Worker uses to pick which file to serve (it cannot import from here; a drift test holds
 * the two equal). Tiny on purpose: the monitoring loader must not carry the whole settings validator.
 */

export type EmbedMode = "chat" | "monitor" | "off";

const record = (v: unknown): Record<string, unknown> =>
  v && typeof v === "object" && !Array.isArray(v) ? (v as Record<string, unknown>) : {};

/** Is the chat on? Only an explicit `chat: false` or the workspace's switch turns it off. */
export function chatOn(raw: unknown): boolean {
  const doc = record(raw);
  return doc.chat !== false && doc.workspaceSwitch !== "off";
}

/** Is monitoring on? The explicit switch, else the old name for it (`capabilities.telemetry`). */
export function monitoringOn(raw: unknown): boolean {
  const doc = record(raw);
  if (typeof doc.monitoring === "boolean") return doc.monitoring;
  return record(doc.capabilities).telemetry === true;
}

/** What a page loads: the chat (which monitors too, when asked), the monitoring alone, or nothing. */
export function embedMode(raw: unknown): EmbedMode {
  if (chatOn(raw)) return "chat";
  return monitoringOn(raw) ? "monitor" : "off";
}
