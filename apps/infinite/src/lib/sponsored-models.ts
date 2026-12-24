/**
 * WHICH MODELS THE SPONSORED POOL WILL ACTUALLY ANSWER ON, for the caller holding this token.
 *
 * The person road spends the POOL and nothing else: a model id that is not one of the pool's is
 * refused `403 person_token_pool_only`, and an empty `model` field is not a request the door can
 * honour either. WHAT MAKES AN ID ONE OF THE POOL'S IS THE `sponsored/` PREFIX, see
 * `withSponsoredPrefix` below for the rule and the night it was learned. Until this file the Mini sent neither, `buildProviders` handed the sponsored peer
 * an empty catalogue, so `req.model ?? defaultModel` went out as `""` — which is a brain that is
 * signed in, ready on screen, and refused by the door on the first sentence somebody types.
 *
 * ── TWO DOORS, IN ORDER, AND WHY THE SECOND ONE IS WORTH HAVING ────────────────────────────────
 *
 *   1. `GET /api/v1/models` with the person's own bearer. This is the honest answer: the pool
 *      resolves the CALLER and lists exactly what that caller may spend on, in OpenAI's shape
 *      (`{ data: [{ id, … }] }`). It refuses only a MISSING bearer, so a person token is enough.
 *   2. `GET /api/models/regions`, no auth and cached at the edge, answering
 *      `{ regions: { eu: [ids…], … } }`. The `eu` list is the fallback for a first door that could
 *      not be reached — a list of ids that are certainly the pool's beats no list at all, which is
 *      the state that sends `""`.
 *
 * A failure of both is an empty catalogue, which is where this started: the brain is drawn, and the
 * door says what is wrong in its own words. Nothing here invents a model id.
 *
 * ── THE ANSWER IS CACHED PER TOKEN, NOT PER CALL ───────────────────────────────────────────────
 *
 * `buildProviders` runs at boot, on every write to the connection settings and on every vault
 * unlock, and a catalogue fetched on each of those would be a request a minute for a list that
 * changes about as often as the pool does. So the rows are memoised against the origin and the
 * token, and an EMPTY answer is deliberately not cached: a read that failed must be retried by the
 * next rebuild rather than remembered as "this pool serves nothing".
 */
import type { ModelInfo } from "@00/agent-models";
import { t } from "../i18n/i18n.js";

export const SPONSORED_MODELS_PATH = "/api/v1/models";
export const SPONSORED_REGIONS_PATH = "/api/models/regions";

/**
 * The row the Mini asks for when the pool serves it, and the one the tile preselects.
 *
 * It is a PREFERENCE among ids the pool published, never an id this app sends on its own: when it
 * is absent from the answer the first row wins. No price and no plan is named here or anywhere near
 * here — which model is worth the pool's money is the pool's decision, and this is only the Mini
 * saying which of the offered rows it would rather write with.
 */
export const SPONSORED_PREFERRED_MODEL = "anthropic/claude-opus-5";

/** The region list the fallback reads. The Mini ships from the EU, and so does its pool. */
export const SPONSORED_REGION = "eu";

/**
 * ── THE APP'S OWN MODEL POLICY, AND THE ROW THAT MEANS "YOU CHOOSE" (2026-09-19) ───────────────
 *
 *     { "id": "sponsored/auto", "object": "model", "auto": true, "name": "Auto (the app chooses)" }
 *
 * Sending that id is asking the pool to pick per message; the pool then names what it picked on the
 * answer (`x-sponsored-model`, `SponsoredBalance.model`). An app with no policy answers today's list
 * and never this row, which is every app until that round ships, so nothing here may assume it.
 *
 * TWO SPELLINGS IN, ONE SPELLING OUT. The row is recognised by its `auto: true` flag OR by its id,
 * because they are two ways of saying the same thing and a pool that sends only one of them is not
 * sending a different row. What comes back out of `readSponsoredModels` always carries THIS id: it
 * is the id the door documents for asking auto, it is what goes on the wire, and one spelling inside
 * the app is one thing for the store, the picker and the tile to compare against.
 *
 * AND THE LABEL IS OURS, NOT THE POOL'S. The `name` on that row is English written by a worker; the
 * other rows' names are MODEL names, which are the same word in every language, and this one is a
 * sentence. So it is the one row whose label goes through `t()`.
 */
export const SPONSORED_AUTO_ID = "sponsored/auto";

/** True for the id that asks the pool to choose. `auto` and `sponsored/auto` are the same request. */
export function isSponsoredAutoId(id: string | null | undefined): boolean {
  return stripSponsoredPrefix(id ?? "") === "auto";
}

/**
 * The same question about a row the catalogue already read.
 *
 * It asks for an ID and not for a `ModelInfo`, because the picker holds its rows as the pair it
 * draws (`{ id, label }`) and a cast at that call site would be a component asserting a shape to
 * satisfy a helper.
 */
export function isSponsoredAutoRow(row: { id: string } | null | undefined): boolean {
  return Boolean(row) && isSponsoredAutoId(row!.id);
}

/** "Auto (the app chooses)", in the person's own language. Never the id, which is a routing word. */
export function sponsoredAutoLabel(): string {
  return t("Auto (the app chooses)");
}

/**
 * THE POOL'S OWN NAMES FOR ITS MODELS, by BARE id, for the line under an answer.
 *
 * `answeredByLine` names the model of each row it draws and a thread can hold answers from several
 * of them, so what it needs is a map and not the one model currently chosen. Bare, because what is
 * on a receipt is a model and never a purse, and the auto row is left out of it: its label is a
 * sentence about a rule, and no answer was ever written by a rule.
 */
export function sponsoredModelNames(rows: ModelInfo[]): Record<string, string> {
  const out: Record<string, string> = {};
  for (const row of rows) {
    if (isSponsoredAutoRow(row)) continue;
    const bare = stripSponsoredPrefix(row.id);
    const label = row.label.trim();
    if (bare && label && label !== bare) out[bare] = label;
  }
  return out;
}

/** The row that asks the pool to choose, when the app published one. Null for an app with no policy. */
export function sponsoredAutoRow(rows: ModelInfo[]): ModelInfo | null {
  return rows.find((r) => isSponsoredAutoRow(r)) ?? null;
}

/**
 * ── THE PREFIX, AND THE ONE PLACE IT IS PUT ON AND TAKEN OFF (2026-09-19) ──────────────────────
 *
 * `SPONSORED_PREFERRED_MODEL` stays bare above, because it names a MODEL and not a purse: the
 * comparison strips, and the day the pool serves that model on a second road the preference is
 * still the right one.
 */
export const SPONSORED_PREFIX = "sponsored/";

/** The id as the pool's door wants it: prefixed once, whatever it arrived as. `""` stays `""`. */
export function withSponsoredPrefix(id: string): string {
  const value = id.trim();
  if (!value) return "";
  return value.startsWith(SPONSORED_PREFIX) ? value : `${SPONSORED_PREFIX}${value}`;
}

/** The id as a person reads it. One prefix is taken off; an id that never had one is untouched. */
export function stripSponsoredPrefix(id: string): string {
  const value = id.trim();
  return value.startsWith(SPONSORED_PREFIX) ? value.slice(SPONSORED_PREFIX.length) : value;
}

/** True for a row the pool itself will answer a person token on. The paid rows of a key holder are not. */
export function isSponsoredPoolId(id: string): boolean {
  return id.trim().startsWith(SPONSORED_PREFIX);
}

/**
 * A remote row with no class of its own is `strong`, which is `catalogFor`'s rule in
 * `runtime/bootstrap.ts` for a model somebody pasted. The pool publishes no size class, and guessing
 * one from an id would be this app deciding that somebody's model is the small one.
 *
 * THE ID IS WHAT IS SENT AND THE LABEL IS WHAT IS READ, which is why the fallback label is the
 * STRIPPED id: `sponsored/anthropic/claude-opus-5` is a routing instruction, and nobody should meet
 * it in a picker. The pool's own `name` wins over both when it sent one.
 */
function row(id: string, label?: string, contextTokens?: number): ModelInfo {
  return {
    id,
    label: label && label.trim() ? label.trim() : stripSponsoredPrefix(id),
    class: "strong",
    local: false,
    supportsTools: true,
    ...(contextTokens ? { contextTokens } : {}),
  };
}

function list(body: unknown): unknown[] {
  if (Array.isArray(body)) return body;
  const o = (body ?? {}) as { data?: unknown; models?: unknown };
  if (Array.isArray(o.data)) return o.data;
  if (Array.isArray(o.models)) return o.models;
  return [];
}

/**
 * `{ data: [...] }` read into rows, dropping anything with no id.
 *
 */
export function readSponsoredModels(body: unknown): ModelInfo[] {
  const out: ModelInfo[] = [];
  for (const raw of list(body)) {
    if (!raw || typeof raw !== "object") continue;
    const o = raw as Record<string, unknown>;
    const id = typeof o.id === "string" ? o.id.trim() : "";
    if (!id) continue;
    // The policy row, by either of its two spellings, read into the one this app compares against
    // and worded by us. See `SPONSORED_AUTO_ID` for both halves of that.
    if (o.auto === true || isSponsoredAutoId(id)) {
      // Once, however many ways the pool said it: two rows with one id is a picker with a row that
      // cannot be told from the row above it.
      if (!out.some((r) => isSponsoredAutoRow(r))) out.push(row(SPONSORED_AUTO_ID, sponsoredAutoLabel()));
      continue;
    }
    const name = typeof o.name === "string" ? o.name : "";
    const context = [o.contextTokens, o.context_length, o.context].find(
      (v): v is number => typeof v === "number" && Number.isFinite(v) && v > 0,
    );
    out.push(row(id, name, context));
  }
  // FIRST, WHEREVER IT ARRIVED. The door sends it first today and the picker draws the list in the
  // order it is given, so the one row that is not a model is the one row whose place is pinned here
  // rather than trusted: a pool that reorders its answer must not move "let the app choose" into the
  // middle of the models it chooses between.
  const auto = out.findIndex((r) => isSponsoredAutoRow(r));
  if (auto > 0) out.unshift(...out.splice(auto, 1));
  return out;
}

/**
 * `{ regions: { eu: [ids…] } }` read into rows. An unknown region is no rows, never another one.
 *
 * THE IDS IN THIS LIST ARE BARE, and this is the door the prefix bug came through: the region list
 * is the PUBLIC catalogue, written for every caller, and it names models rather than purses. A
 * person token sending one of them back is refused, so the prefix goes on here, once, at the edge.
 */
export function readRegionModels(body: unknown, region: string = SPONSORED_REGION): ModelInfo[] {
  const regions = ((body ?? {}) as { regions?: unknown }).regions;
  if (!regions || typeof regions !== "object") return [];
  const ids = (regions as Record<string, unknown>)[region];
  if (!Array.isArray(ids)) return [];
  return ids
    .filter((id): id is string => typeof id === "string" && id.trim().length > 0)
    .map((id) => row(withSponsoredPrefix(id.trim())));
}

/**
 * ONLY THE ROWS A PERSON TOKEN MAY SPEND ON.
 *
 * The fixed door answers a person nothing but `sponsored/…` rows; a KEY HOLDER's list carries bare
 * paid rows beside them, and one of those offered on this road is a `403` with a paragraph about
 * connected apps. So the filter is here rather than at the fetch: it is a rule about the CALLER, and
 * the same body read for a key holder is read whole.
 *
 * THE AUTO ROW SURVIVES IT, and by the rule rather than by an exception: `sponsored/auto` carries
 * the purse in front of it exactly like every other row, because asking the app's policy to choose
 * is still asking the POOL to pay for what it chose.
 */
export function poolRowsOnly(rows: ModelInfo[]): ModelInfo[] {
  return rows.filter((r) => isSponsoredPoolId(r.id));
}

/**
 * The row to write with: the app's own auto rule, else the preferred model, else the first named.
 *
 * THE AUTO ROW WINS WHEREVER THERE IS ONE, and that is a deference rather than a preference. An app
 * that published a policy has already decided which of its approved models should answer what, with
 * facts this browser does not have (whether the turn carries tools, what it is rotating between). A
 * default that reached past that rule to our own favourite would be the Mini overruling the app that
 * is paying, on the one screen where nobody has expressed a choice yet.
 *
 * Below it, nothing changed: the comparison STRIPS, because `SPONSORED_PREFERRED_MODEL` names a
 * model and the rows name a model and a purse, and what comes back is the ROW's own id, prefix and
 * all, because it is going on the wire.
 */
export function sponsoredDefaultModel(rows: ModelInfo[]): string {
  const auto = sponsoredAutoRow(rows);
  if (auto) return auto.id;
  const preferred = rows.find((r) => stripSponsoredPrefix(r.id) === SPONSORED_PREFERRED_MODEL);
  return preferred?.id ?? rows[0]?.id ?? "";
}

/**
 * WHICH OF THE POOL'S ROWS THE SPONSORED BRAIN WRITES WITH, one rule, two callers.
 *
 * `runtime/bootstrap.ts` builds the provider with it and `state/sponsored.ts` marks the tile's row
 * with it, and they have to be the same decision or the tile ticks a model the brain is not using.
 *
 * A remembered choice wins, but only while the pool still serves it: a row that has left the
 * catalogue is a refusal on the next sentence, and falling back to what the pool DOES serve is the
 * one behaviour that keeps a brain answering through a catalogue change nobody here was told about.
 *
 * THAT IS ALSO WHAT HAPPENS WHEN AN APP TIGHTENS ITS POLICY. A model that was approved yesterday and
 * is not today has simply left the catalogue, which is the case this already answers, and what it
 * falls back to is `sponsoredDefaultModel`: the auto row, where the app published one. The refusal
 * road in `state/sponsored.ts` is the same decision made a beat later, for the browser that had
 * already sent the sentence.
 *
 * IT MATCHES ON THE STRIPPED ID, WHICH IS THE MIGRATION. Every choice saved before 2026-09-19 is
 * bare (the region fallback's spelling), and a stranded choice would silently demote somebody to the
 * default. Matching stripped finds the row and answers with the row's own prefixed id, so the stored
 * value is corrected the next time the person picks anything and is harmless until then.
 */
export function pickSponsoredModel(chosen: string | undefined | null, rows: ModelInfo[]): string {
  const bare = stripSponsoredPrefix(chosen ?? "");
  if (bare) {
    const hit = rows.find((r) => stripSponsoredPrefix(r.id) === bare);
    if (hit) return hit.id;
  }
  return sponsoredDefaultModel(rows);
}

/**
 * The pool's own catalogue for this caller, or the public region list, or nothing.
 *
 * BOTH DOORS ANSWER PREFIXED ROWS BY THE TIME THEY LEAVE HERE, and the second one only because this
 * function puts the prefix on. It is the person road's catalogue and only that road's: the app road
 * signs with a device key and is handed an empty catalogue by `buildProviders`, so nothing bare ever
 * reaches it through here.
 */
export async function fetchSponsoredModels(origin: string, token: string): Promise<ModelInfo[]> {
  if (!origin) return [];
  if (token) {
    try {
      const res = await fetch(`${origin}${SPONSORED_MODELS_PATH}`, {
        headers: { accept: "application/json", authorization: `Bearer ${token}` },
      });
      if (res.ok) {
        // The pool's rows, and ONLY the pool's: a list with no `sponsored/` row in it at all is not
        // this person's list, and the public region list below is a better answer than a 403.
        const rows = poolRowsOnly(readSponsoredModels(await res.json()));
        if (rows.length) return rows;
      }
    } catch {
      /* the public list below is a real answer, and one read that failed is not a signed-out person */
    }
  }
  try {
    const res = await fetch(`${origin}${SPONSORED_REGIONS_PATH}`, { headers: { accept: "application/json" } });
    if (!res.ok) return [];
    return readRegionModels(await res.json());
  } catch {
    return [];
  }
}

// ── The cache ─────────────────────────────────────────────────────────────────────────────────────

let cached: { key: string; rows: ModelInfo[] } | null = null;
let inFlight: { key: string; work: Promise<ModelInfo[]> } | null = null;

/**
 * The catalogue for this origin and token, read once.
 *
 * A SECOND CALLER WAITS rather than starting a second read: the tile asks for the rows at about the
 * same moment the bootstrap does, and two fetches for one list is the sort of thing that only shows
 * up as a duplicated line in somebody's worker log.
 */
export async function sponsoredCatalog(origin: string, token: string): Promise<ModelInfo[]> {
  const key = `${origin}|${token}`;
  if (cached?.key === key) return cached.rows;
  if (inFlight?.key === key) return inFlight.work;
  const work = fetchSponsoredModels(origin, token).then((rows) => {
    // An empty answer is NOT remembered: see the header. A read that failed is retried by the next
    // rebuild, which is what an unlock, a connect and a disconnect each are.
    if (rows.length) cached = { key, rows };
    inFlight = null;
    return rows;
  });
  inFlight = { key, work };
  return work;
}

/** The rows already in hand for this token, without asking for any. `[]` when none were read. */
export function sponsoredCatalogNow(origin: string, token: string): ModelInfo[] {
  return cached?.key === `${origin}|${token}` ? cached.rows : [];
}

/** Test seam, and what Disconnect calls: the next person reads their own catalogue. */
export function resetSponsoredCatalog(): void {
  cached = null;
  inFlight = null;
}
