/**
 * WHERE THE ROOM SERVICE IS. One constant, on purpose.
 *
 */
const PLACEHOLDER_BASE = "https://infinite-rooms.invalid/infinite";

function fromEnv(): string {
  const raw = (import.meta.env?.VITE_INFINITE_API_BASE as string | undefined)?.trim();
  return raw && raw.length > 0 ? raw : PLACEHOLDER_BASE;
}

/** No trailing slash, ever: every path in room-client.ts is written as `${BASE}/rooms…`. */
export function infiniteApiBase(): string {
  return fromEnv().replace(/\/+$/, "");
}

/** True while the app is pointed at the placeholder — the UI says "not connected yet" rather than
 *  showing a person a spinner that can never end. */
export function roomsConfigured(): boolean {
  return !infiniteApiBase().includes(".invalid");
}
