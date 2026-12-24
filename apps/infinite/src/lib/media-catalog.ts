/**
 * THE PUBLISHED MEDIA CATALOGUE, read by 00 Mini — the same document the Mac engine reads
 * (`apps/00d/src/or-media-catalog.ts`) and the models site publishes from:
 * `https://dl.0-0.chat/catalogs/or-media-models/index.json`, newest version, `catalogs/or-media-models.json`
 * in the repo.
 *
 * It is what `image_generate` and `video_generate` choose a model from and what `media_models` shows
 * the agent, prices included. PRICES ARE FINAL and are passed through as published, never recomputed:
 * the worker's ledger is the authority on what a generation cost.
 *
 * NO SIGNATURE CHECK HERE, for the reason `lib/platform-flags.ts` gives: the engine verifies the
 * signature because it acts on the document alone; this browser only offers a list, and every
 * generation is still asked of the worker, which answers for whether the model exists and bills it.
 *
 * FAIL-SOFT: a failed read answers `[]` (the tools then say the catalogue could not be read, or let the
 * door decide an id the agent named), and is retried after a minute rather than an hour.
 */
import type { MediaModelRow } from "@00/agent-runtime";

export const MEDIA_CATALOG_INDEX_URL = "https://dl.0-0.chat/catalogs/or-media-models/index.json";

/** The same id shape the engine and the install deep link hold the catalogue to. */
const ID_RE = /^[a-z0-9][a-z0-9/._:-]{0,119}$/;

const str = (v: unknown, max: number): string | undefined =>
  typeof v === "string" && v.length > 0 && v.length <= max ? v : undefined;

/** One entry, validated; `null` drops it and never the document. */
export function parseMediaRow(raw: unknown): MediaModelRow | null {
  if (!raw || typeof raw !== "object") return null;
  const o = raw as Record<string, unknown>;
  const id = str(o.orId, 120);
  const label = str(o.label, 160);
  const kind = o.kind === "image" || o.kind === "video" ? o.kind : null;
  if (!id || !ID_RE.test(id) || id.includes("..") || !label || !kind) return null;
  const modes = Array.isArray(o.modes) ? o.modes.filter((m): m is string => typeof m === "string" && m.length <= 40).slice(0, 12) : [];
  const durations = Array.isArray(o.durations)
    ? o.durations.filter((d): d is number => typeof d === "number" && Number.isFinite(d) && d > 0 && d <= 600).slice(0, 40)
    : [];
  const resolutions = Array.isArray(o.resolutions)
    ? o.resolutions.filter((r): r is string => typeof r === "string" && r.length <= 20).slice(0, 12)
    : [];
  const priceShort = str(o.priceShort, 80);
  return {
    id,
    kind,
    label,
    modes,
    ...(priceShort ? { priceShort } : {}),
    ...(durations.length ? { durations } : {}),
    ...(resolutions.length ? { resolutions } : {}),
  };
}

/** The document: its rows, deduplicated by id, first one wins. */
export function parseMediaCatalog(raw: unknown): MediaModelRow[] {
  const models = (raw as { models?: unknown } | null)?.models;
  if (!Array.isArray(models)) return [];
  const seen = new Set<string>();
  const out: MediaModelRow[] = [];
  for (const entry of models.slice(0, 1000)) {
    const row = parseMediaRow(entry);
    if (row && !seen.has(row.id)) {
      seen.add(row.id);
      out.push(row);
    }
  }
  return out;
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

const TTL_MS = 60 * 60_000;
const RETRY_MS = 60_000;
let cached: { at: number; ttl: number; rows: MediaModelRow[] } | null = null;
let pending: Promise<MediaModelRow[]> | null = null;

/** The catalogue, cached for an hour (a failure for a minute). Never throws. */
export async function readMediaCatalog(
  fetcher: typeof fetch = (...a) => globalThis.fetch(...a),
  now: number = Date.now(),
  indexUrl: string = MEDIA_CATALOG_INDEX_URL,
): Promise<MediaModelRow[]> {
  if (cached && now - cached.at < cached.ttl) return cached.rows;
  if (pending) return pending;
  pending = (async () => {
    let rows: MediaModelRow[] = [];
    try {
      const index = await fetcher(indexUrl);
      if (index.ok) {
        const rel = newestUrl(((await index.json()) as { versions?: unknown })?.versions);
        if (rel) {
          const doc = await fetcher(/^https?:\/\//i.test(rel) ? rel : new URL(rel, indexUrl).toString());
          if (doc.ok) rows = parseMediaCatalog(await doc.json());
        }
      }
    } catch {
      rows = [];
    }
    cached = { at: now, ttl: rows.length ? TTL_MS : RETRY_MS, rows };
    return rows;
  })();
  try {
    return await pending;
  } finally {
    pending = null;
  }
}

/** Test seam. */
export function resetMediaCatalog(): void {
  cached = null;
  pending = null;
}
