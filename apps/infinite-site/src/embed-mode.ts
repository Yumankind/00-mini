/**
 * A workspace app (`/e/iaa_<id>.js`) whose settings say CHAT OFF downloads the small monitoring loader
 * instead of the whole chat. The settings are the registry's public, CORS-open, edge-cached door
 * (`GET <registry>/apps/<id>/site-config`, the same one the loader reads as carrier 1), asked here with a
 * one-minute edge cache and a short timeout. The rule is `apps/infinite/embed/src/monitor/mode.ts`'s,
 * COPIED because this Worker has no node_modules and imports nothing from the app; a drift test
 * (`apps/infinite/test/embed/monitor-mode.test.ts`) holds the two equal on every case.
 *
 * EVERY DOUBT IS `e.js`: a name that is a ref (a 00 Mini's snippet), `?chat=1` (the monitoring loader
 * handing a page back because the chat came on since), no registry configured, a slow or failed read, a
 * document that cannot be read. `e.js` honours the chat switch itself, so a wrong guess here costs bytes,
 * never a launcher on a site that switched its chat off. This is the one request this Worker makes to the
 * registry, and it is a public read with nothing of the visitor's in it.
 */

export type EmbedMode = "chat" | "monitor" | "off";

const record = (v: unknown): Record<string, unknown> =>
  v && typeof v === "object" && !Array.isArray(v) ? (v as Record<string, unknown>) : {};

/** The same three answers `monitor/mode.ts::embedMode` gives. */
export function embedModeOf(raw: unknown): EmbedMode {
  const doc = record(raw);
  if (doc.chat !== false && doc.workspaceSwitch !== "off") return "chat";
  const monitoring = typeof doc.monitoring === "boolean" ? doc.monitoring : record(doc.capabilities).telemetry === true;
  return monitoring ? "monitor" : "off";
}

/** A workspace app's id, as the short snippet names its file. The embed's `loaderAppId`, verbatim. */
const APP_ID = /^iaa_[a-z0-9]{1,48}$/;

export const MODE_LOOKUP_TIMEOUT_MS = 1_500;
export const MODE_EDGE_TTL_SECONDS = 60;

export interface ModeEnv {
  /** The registry's base (`https://…/infinite`). Unset: every snippet gets `e.js`, as before. */
  INFINITE_API_BASE?: string;
}

/** `/e.js` or `/w.js` for one loader request, and the mode that decided it. */
export async function loaderFor(
  url: URL,
  env: ModeEnv,
  fetchImpl: typeof fetch = fetch,
): Promise<{ file: "/e.js" | "/w.js"; mode: EmbedMode | "unknown" }> {
  const chat = { file: "/e.js" as const, mode: "unknown" as const };
  const name = /^\/e\/([A-Za-z0-9_-]{4,80})\.js$/.exec(url.pathname)?.[1];
  if (!name || !APP_ID.test(name) || url.searchParams.get("chat") === "1") return chat;
  const base = (env.INFINITE_API_BASE ?? "").trim().replace(/\/+$/, "");
  if (!/^https:\/\//.test(base) || base.includes(".invalid")) return chat;
  try {
    const res = await fetchImpl(`${base}/apps/${encodeURIComponent(name)}/site-config`, {
      headers: { accept: "application/json" },
      signal: AbortSignal.timeout(MODE_LOOKUP_TIMEOUT_MS),
      // One minute at the edge, the life the registry itself gives the document.
      cf: { cacheTtl: MODE_EDGE_TTL_SECONDS, cacheEverything: true },
    } as RequestInit);
    if (!res.ok) return chat;
    const body = record(await res.json());
    const mode = embedModeOf(body.config !== undefined ? body.config : body);
    return { file: mode === "chat" ? "/e.js" : "/w.js", mode };
  } catch {
    return chat;
  }
}
