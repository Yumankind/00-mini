/**
 * Three bands of the Websites story — `#owner`, `#journey`, `#leads` — travel through the registry
 * worker, and phase D gave them `REGISTRY_FOOTNOTE`: *"Not switched on yet. Registration is dark on
 * this deployment…"*. That sentence was true of every build this repo has made and it was written
 * into the DATA, which means the day the worker is switched on the page keeps apologising for it
 * until somebody remembers to edit a file. A deployment fact belongs to the deployment, not to a
 * constant — so the page ASKS, and the footnote is what it says while the answer is no.
 *
 * ── WHICH ROUTE, AND WHAT COUNTS AS AN ANSWER ──────────────────────────────────────────────────
 *
 * `GET <base>/config` — the worker's own one-line answer, unsigned, cheap, and a 200. Until 2026-09-17 the probe asked
 * `/apps/<a ref nobody holds>`, which was the same proof by way of a JSON 404, and every load of the
 * landing wrote one red line in the console for it.
 * The config route did not exist then; it does now, and a probe that reads a public fact acquires
 * nothing: the landing boots no agent and must not gain a registry identity just by being looked at.
 *
 * The module is ON when the worker answers in its own words — a JSON body, whether that is a 200
 * card or the `{ code, error }` refusal `refusalFrom` parses. It is OFF when the fetch throws (no
 * host, CORS, offline), when the base is still the `.invalid` placeholder, and when the body is not
 * JSON at all — which is what a static site's own 404 page is, and the exact case that would
 * otherwise read as "the registry answered 404, so it is there".
 *
 * ── WHY A FETCH AND NOT `createRegistryClient` ─────────────────────────────────────────────────
 *
 * The client needs an `appId` and a `sign` function to be built at all, and both of those come from
 * `state/registry.ts`'s IndexedDB-backed identity — which is a key this page has no reason to touch.
 * What is borrowed instead is the client's own knowledge: the base (`infiniteApiBase`), the
 * placeholder rule (`roomsConfigured`) and the path, spelt once here beside the reason.
 */
import { ref } from "vue";
import { infiniteApiBase, roomsConfigured } from "../transfer/config.js";
import type { LandingSection } from "./sections.js";

/**
 * Did the registry ANSWER — as opposed to something else answering for it? Pure, because this is the
 * whole of the decision and the fetch around it is four lines.
 */
export function registryAnswered(input: { ok: boolean; body: unknown }): boolean {
  if (input.body === null || typeof input.body !== "object") return false;
  if (input.ok) return true;
  const body = input.body as { code?: unknown; error?: unknown };
  return typeof body.code === "string" || typeof body.error === "string";
}

/**
 * TRUE ONCE THE PROBE HAS HEARD THE WORKER. It starts false and the footnote starts visible, which
 * is the right way round for an admission: a page that waited for proof before apologising would
 * show the three bands as shipped for as long as the request takes.
 */
export const registryLive = ref(false);

/**
 * THE FOOTNOTE A BAND SHOWS, given the answer. `undefined` is "nothing to admit".
 *
 * A band with no footnote in `sections.ts` never gains one; a band that has one loses it the moment
 * the registry is real. This is the function the page calls, so the rule is in one place and tested
 * rather than repeated as a `v-if` with an `&&` in it.
 */
export function footnoteFor(band: Pick<LandingSection, "footnote">, live: boolean): string | undefined {
  return live ? undefined : band.footnote;
}

/** Once per load, whatever mounts. Two bands asking would be two requests for one fact. */
let asked = false;

/**
 * Ask, once. Never throws and never rejects: every failure is the answer "no", which is also the
 * answer this repo's own builds give.
 *
 * `fetchImpl` is there for the test and for nothing else — the page calls it with no arguments.
 */
export async function probeRegistry(fetchImpl: typeof fetch | undefined = globalThis.fetch): Promise<boolean> {
  if (asked) return registryLive.value;
  asked = true;
  if (!roomsConfigured() || typeof fetchImpl !== "function") return false;
  try {
    const res = await fetchImpl(`${infiniteApiBase()}/config`, { method: "GET" });
    let body: unknown = null;
    try {
      body = await res.json();
    } catch {
      /* a static 404 page is HTML, and HTML is not the registry answering */
    }
    registryLive.value = registryAnswered({ ok: res.ok, body });
  } catch {
    // No host, no network, a CORS refusal — all of them are "the registry is not there".
    registryLive.value = false;
  }
  return registryLive.value;
}

/** Puts the once-a-load guard back, for a test. Nothing in the app calls it. */
export function resetRegistryProbe(): void {
  asked = false;
  registryLive.value = false;
}
