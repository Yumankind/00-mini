/**
 * THE PLATFORM'S KILL SWITCHES, read by 00 Mini (the same document the engine and the worker read,
 * `https://dl.0-0.chat/catalogs/platform-flags/index.json`).
 *
 * Only `cloudContainers` is read here, for cloud sessions: a braked fleet should not be offered a
 * button that the worker will refuse (`routes/leases-app.ts` answers `503 cloud_paused` whatever
 * this says, so this is the courtesy and the worker is the brake).
 *
 */
export const PLATFORM_FLAGS_INDEX_URL = "https://dl.0-0.chat/catalogs/platform-flags/index.json";

export interface MiniPlatformFlags {
  cloudContainers: boolean;
  notice: string | null;
}

export const FLAGS_ALL_ON: MiniPlatformFlags = { cloudContainers: true, notice: null };

/** The payload, read the worker's way. Anything that is not an object is all-on. */
export function parseFlags(raw: unknown): MiniPlatformFlags {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return FLAGS_ALL_ON;
  const flags = ((raw as { flags?: unknown }).flags ?? {}) as Record<string, unknown>;
  const notice = (raw as { notice?: unknown }).notice;
  return {
    cloudContainers: flags.cloudContainers !== false,
    notice: typeof notice === "string" && notice.trim() && notice.length <= 300 ? notice.trim() : null,
  };
}

function newestUrl(versions: unknown): string | null {
  if (!Array.isArray(versions)) return null;
  let best: { v: number; url: string } | null = null;
  for (const entry of versions) {
    const { version, url } = (entry ?? {}) as { version?: unknown; url?: unknown };
    if (typeof version !== "number" || typeof url !== "string" || !url.trim()) continue;
    if (!best || version > best.v) best = { v: version, url: url.trim() };
  }
  return best?.url ?? null;
}

let cached: { at: number; flags: MiniPlatformFlags } | null = null;
const TTL_MS = 5 * 60_000;

/** Read (and cache five minutes) the flags. Never throws: every failure is all-on. */
export async function readMiniPlatformFlags(
  fetcher: typeof fetch = globalThis.fetch,
  now: number = Date.now(),
  indexUrl: string = PLATFORM_FLAGS_INDEX_URL,
): Promise<MiniPlatformFlags> {
  if (cached && now - cached.at < TTL_MS) return cached.flags;
  let flags = FLAGS_ALL_ON;
  try {
    const index = await fetcher(indexUrl);
    if (index.ok) {
      const rel = newestUrl(((await index.json()) as { versions?: unknown })?.versions);
      if (rel) {
        const payload = await fetcher(/^https?:\/\//i.test(rel) ? rel : new URL(rel, indexUrl).toString());
        if (payload.ok) flags = parseFlags(await payload.json());
      }
    }
  } catch {
    flags = FLAGS_ALL_ON;
  }
  cached = { at: now, flags };
  return flags;
}

/** Test seam. */
export function resetMiniPlatformFlags(): void {
  cached = null;
}
