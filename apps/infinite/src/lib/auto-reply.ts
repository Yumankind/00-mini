/**
 * WHO ANSWERS A CONVERSATION: the workspace's public agent, or a person. Pure readers, no fetch.
 *
 * Auto-replies are always the worker's public light agent (the 2026-09-22 topology ruling); 00 Mini
 * never answers inbound messages by itself. What the Mini can do is SAY whether the public agent is
 * answering a given conversation, from the two switches the worker keeps:
 *
 *   the channel's switch    `GET /v1/auto-reply/computers/:cid/public-agent` → `channels[]`, each
 *                           `{channel, platform, enabled, …}`, `enabled` meaning "the inbound path
 *                           answers today" (the worker's own resolution, master switch included);
 *   the conversation's      `GET …/conversations/:id/auto-reply-off` → `{off}`.
 */
import type { CommsRow } from "./comms-inbox.js";

/** One channel's switch, as the public-agent read reports it. */
export interface PublicAgentChannel {
  channel: string;
  platform: string;
  enabled: boolean;
}

/** The read's `channels[]`, re-typed. A row that is not one is skipped. */
export function readPublicAgentChannels(body: unknown): PublicAgentChannel[] {
  const list = (body as { channels?: unknown } | null)?.channels;
  if (!Array.isArray(list)) return [];
  const out: PublicAgentChannel[] = [];
  for (const raw of list) {
    if (!raw || typeof raw !== "object") continue;
    const row = raw as Record<string, unknown>;
    if (typeof row.channel !== "string" || typeof row.enabled !== "boolean") continue;
    out.push({ channel: row.channel, platform: typeof row.platform === "string" ? row.platform : "", enabled: row.enabled });
  }
  return out;
}

/**
 * The switch that governs this row, or null when the read does not name one.
 *
 * A social row is matched by platform too, because each connected account has its own switch; the
 * other three buckets have one each.
 */
export function channelSwitchFor(channels: PublicAgentChannel[], row: Pick<CommsRow, "channel" | "platform">): boolean | null {
  const match = channels.find(
    (c) => c.channel === row.channel && (row.channel !== "social" || (row.platform ?? "") === c.platform),
  );
  return match ? match.enabled : null;
}

/** `{off}` from the per-conversation read, or null when the body is not that. */
export function readAutoReplyOffBody(body: unknown): boolean | null {
  const off = (body as { off?: unknown } | null)?.off;
  return typeof off === "boolean" ? off : null;
}
