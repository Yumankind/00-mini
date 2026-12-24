/**
 * ── WHERE THE MODEL LIST COMES FROM, AND WHY IT IS NOT THE BUNDLED CATALOGUE ────────────────────
 *
 * The FLOOR under it is `CLOUD_CREDIT_MODELS` from `@00/shared` — the menu the credits brain always
 * serves, mirroring the worker's `PROXY_MODELS`, which is what the device mint pins. A build with no
 * worker origin, and a browser whose fetch failed, still gets a list it can choose from; it simply
 * carries no price, because a price this side invented would be a promise the ledger never made.
 *
 * ── NOTHING HERE NAMES A PRICE, A PLAN OR A MODEL AS POLICY ────────────────────────────────────
 *
 * The house rule (`docs/…/no-hardcoded-business-models`). Every number on a row arrives in the row.
 * The one id written down is `CLOUD_CREDIT_DEFAULT_MODEL`'s, and it is written down in `@00/shared`
 * rather than here, as the LAST fallback of `resolveRecommendedModel` — and even that is only
 * honoured when the menu actually serves it (see `recommendedModelId`).
 */
import { CLOUD_CREDIT_DEFAULT_MODEL, CLOUD_CREDIT_MODELS, resolveRecommendedModel } from "@00/shared";

/**
 * One row as it arrives — the proxy's published catalogue, or the shared floor.
 *
 * `cost` is USD per MILLION tokens, which is the unit the worker's rows already carry
 * (`promptUsdPerM` / `completionUsdPerM`, markup applied). `recommended` is the editorial mark the
 * published model catalogue stamps; the proxy's list does not carry it today, and the field is here
 * because the rule below must read it from the DATA the day it does rather than from an id in code.
 */
export interface CloudModelRow {
  id: string;
  name?: string;
  /** What the model emits. A row that cannot emit text is not a brain, whatever else it can do. */
  output?: string[];
  cost?: { input?: number; output?: number };
  /**
   * HOW MUCH IT CAN BE TOLD AT ONCE, in tokens, exactly as the row arrived (2026-09-18).
   *
   * OpenRouter's rows spell it `context_length` and the platform's `contextTokens`; both are read in
   * `state/activate-brain.ts::normalizeRows`, and neither is guessed from an id here. Absent on a row
   * that stated none — the floor states none — and the tile then draws the price alone.
   */
  context?: number;
  recommended?: boolean;
  regions?: string[];
}

/** One row as the modal draws it. `price` is null whenever the catalogue priced only half of it. */
export interface ActivateModel {
  id: string;
  name: string;
  provider: string;
  /** USD per million, formatted, both halves or neither. */
  price: { input: string; output: string } | null;
  /** The window in tokens, as the row stated it. `lib/brain-tile.ts::contextLine` words it. */
  context?: number;
  recommended: boolean;
  /** As the row arrived (see `CloudModelRow.regions`); absent is unknown. */
  regions?: string[];
}

/** The floor: the menu the credits brain always serves, as rows. No price, on purpose. */
export function floorModels(): CloudModelRow[] {
  return CLOUD_CREDIT_MODELS.map((m) => ({ id: m.id, name: m.label }));
}

/** `anthropic/claude-opus-5` → `anthropic`. A bare id has no supplier, and says so with `""`. */
export function providerOf(id: string): string {
  const slash = id.indexOf("/");
  if (slash <= 0) return "";
  // `~anthropic` is the catalogue's own plumbing prefix for a supplied provider; the company is the
  // same company, and a row that showed the tilde would be showing a spelling nobody outside the
  // registry has ever seen.
  return id.slice(0, slash).replace(/^~/, "");
}

/**
 * USD per million, as a short string. Null for anything that is not a real number.
 *
 * An explicit `0` is a PRICE and reads as `$0` — the proxy's free rows are real, and collapsing them
 * into "unknown" is the bug `perMillion` in `apps/00d/src/cloud-brain.ts` carries a note about.
 */
export function usdPerMillion(value: number | undefined): string | null {
  if (typeof value !== "number" || !Number.isFinite(value) || value < 0) return null;
  const decimals = value >= 10 ? 0 : value >= 1 ? 2 : 3;
  const text = value.toFixed(decimals);
  const trimmed = text.includes(".") ? text.replace(/0+$/, "").replace(/\.$/, "") : text;
  return `$${trimmed}`;
}

/**
 * WHICH ROW WEARS THE MARK — and it is read from the rows, never decided here.
 *
 */
export function recommendedModelId(rows: readonly CloudModelRow[]): string | null {
  const served = rows.map((row) => row.id);
  const marked = rows.filter((row) => row.recommended === true).map((row) => row.id);
  const answer = resolveRecommendedModel({ served, marked });
  if (!answer) return null;
  return marked.includes(answer) || answer === CLOUD_CREDIT_DEFAULT_MODEL ? answer : null;
}

/** The menu's own order, so the three the mint pins stay at the top of a thousand-row catalogue. */
const MENU_ORDER = new Map(CLOUD_CREDIT_MODELS.map((m, i) => [m.id, i]));

/**
 * The rows the modal draws, in the order it draws them.
 *
 * Recommended first, then the credits menu in its own strongest-first order, then everything else by
 * name. A row that cannot emit text is dropped: the Overblast peer is a chat provider, and an image
 * model chosen there is a brain that answers nothing.
 */
export function activateModels(rows: readonly CloudModelRow[]): ActivateModel[] {
  const seen = new Set<string>();
  const kept: CloudModelRow[] = [];
  for (const row of rows) {
    const id = typeof row?.id === "string" ? row.id.trim() : "";
    if (!id || seen.has(id)) continue;
    if (Array.isArray(row.output) && row.output.length && !row.output.includes("text")) continue;
    seen.add(id);
    kept.push({ ...row, id });
  }
  const mark = recommendedModelId(kept);
  const out = kept.map<ActivateModel>((row) => {
    const input = usdPerMillion(row.cost?.input);
    const output = usdPerMillion(row.cost?.output);
    return {
      id: row.id,
      name: typeof row.name === "string" && row.name.trim() ? row.name.trim() : row.id,
      provider: providerOf(row.id),
      price: input !== null && output !== null ? { input, output } : null,
      ...(typeof row.context === "number" && Number.isFinite(row.context) && row.context > 0 ? { context: row.context } : {}),
      recommended: row.id === mark,
      ...(Array.isArray(row.regions) ? { regions: row.regions } : {}),
    };
  });
  const rank = (m: ActivateModel): number =>
    m.recommended ? -1 : (MENU_ORDER.get(m.id) ?? Number.MAX_SAFE_INTEGER);
  return out.sort((a, b) => rank(a) - rank(b) || a.name.localeCompare(b.name));
}

/** Past this many rows the modal grows a filter box. Below it, a filter is one more thing to read. */
export const FILTER_THRESHOLD = 12;

/** Name, id or supplier, case-insensitively. An empty query is not a filter. */
export function filterModels(models: readonly ActivateModel[], query: string): ActivateModel[] {
  const needle = (query ?? "").trim().toLowerCase();
  if (!needle) return [...models];
  return models.filter(
    (m) =>
      m.name.toLowerCase().includes(needle) ||
      m.id.toLowerCase().includes(needle) ||
      m.provider.toLowerCase().includes(needle),
  );
}

// ── The steps ─────────────────────────────────────────────────────────────────────────────────────

/**
 * WHERE SOMEBODY IS IN THE ACTIVATION, as five states and a finish.
 *
 * ALL FOUR FACTS ARE NOW READ, and that is the change of 2026-09-17. Until this morning the Mini had
 * no Overblast sign-in of its own: `signin`, `workspace` and `credits` were console pages opened in
 * a new tab, and the step machine ran on what THIS BROWSER had noted on the way back ("the tab was
 * looked at again, so the person probably did it") with a "Not yet" beside each one to un-note it.
 * The worker registered the `00-mini` client, so
 * every one of them is an answer now: a session is held or it is not, `GET /api/account/workspaces`
 * lists workspaces or it lists none, `GET /api/computers/:cid/ai-credits` says what the wallet holds.
 * A self-attested fact and a read one are not the same kind of thing, and nothing in here is the
 * first kind any more.
 *
 * `connect` is the last mile and is no longer a paste: `POST /api/computers/:cid/cloud-brain/devices`
 * mints this browser its own revocable `sk-obd` token behind the account JWT. The paste stays as a
 * fallback, behind a link, for somebody who already holds a token from somewhere else.
 */
export type ActivateStep = "model" | "signin" | "workspace" | "credits" | "connect" | "done";

/** The order on the rail. `done` is not on it: it is the rail being finished. */
export const ACTIVATE_STEPS: readonly ActivateStep[] = ["model", "signin", "workspace", "credits", "connect"];

/**
 * WHAT IS TRUE SO FAR, and every field is READ rather than claimed.
 *
 * `model` is the one exception and the one thing remembered between visits: it is a choice, not a
 * fact about an account, and the console cannot be asked what somebody meant to pick.
 */
export interface ActivateFacts {
  /** The model id chosen in step 1, or null while none is. */
  model: string | null;
  /** An `obs_` session is held by this browser. */
  signedIn: boolean;
  /** The workspace the rest of the sequence is about, or null while there is none to be about. */
  workspaceId: string | null;
  /** The wallet can pay for an answer: bought credits, included credits, or both. */
  hasCredits: boolean;
  /** The device token is sealed and the brain is chosen. */
  connected: boolean;
}

/** The empty facts: a browser that has just opened the modal and been asked nothing yet. */
export function noFacts(): ActivateFacts {
  return { model: null, signedIn: false, workspaceId: null, hasCredits: false, connected: false };
}

/**
 * The step to show, and the only rule that decides it.
 *
 * Strictly in order, and never skipping: credits in a workspace that does not exist is not a state
 * anybody can be in, so facts that somehow claimed it would still be asked for the workspace first.
 */
export function nextStep(f: ActivateFacts): ActivateStep {
  if (!f.model) return "model";
  if (!f.signedIn) return "signin";
  if (!f.workspaceId) return "workspace";
  if (!f.hasCredits) return "credits";
  if (!f.connected) return "connect";
  return "done";
}

/**
 * `role` is the chosen workspace's row in `GET /api/account/workspaces` (`'owner' | 'member'`), or
 * null when that workspace is not in the list this browser holds. `canBuyCredits` is the wallet
 * read's own answer, null from a worker that predates it.
 *
 * The worker's NO always wins. Otherwise the role decides, because it is read for every workspace;
 * only a workspace missing from the list (a list one refresh old) falls to the worker's explicit
 * YES. Anything unknown is a no: a Buy button the worker refuses is worse than a sentence.
 */
export function mayBuyCredits(role: string | null, canBuyCredits: boolean | null): boolean {
  if (canBuyCredits === false) return false;
  if (role !== null) return role === "owner";
  return canBuyCredits === true;
}

/** Where a step sits on the rail, for the "2 of 5" dots. `done` is past the end. */
export function stepIndex(step: ActivateStep): number {
  const at = ACTIVATE_STEPS.indexOf(step);
  return at === -1 ? ACTIVATE_STEPS.length : at;
}

/**
 * THE ONE THING REMEMBERED BETWEEN VISITS: the model that was chosen.
 *
 * It comes out of `localStorage`, which is a place anything can write, so it is checked rather than
 * trusted, and a malformed note is simply no note. Nothing else is stored: the four facts around it
 * are read from the worker every time the modal opens, which is what makes them facts.
 */
export function readChosenModel(raw: string | null | undefined): string | null {
  if (!raw) return null;
  try {
    const o = JSON.parse(raw) as Record<string, unknown>;
    return typeof o.model === "string" && o.model.trim() ? o.model.trim() : null;
  } catch {
    return null;
  }
}

/**
 * IS THERE MONEY TO SPEND — the two pools and the plan's own allowance, as one answer.
 *
 * `total` is what the wallet can spend (the account pool spills over into the workspace's, which is
 * why the contract reports both and totals them). Included credits are the plan's, are spent BEFORE
 * bought ones, and are reported on the entitlement rather than on the balance, so a workspace on a
 * plan with an untouched allowance is a workspace that can answer even with an empty wallet.
 */
export function hasCreditsFrom(totalCents: number, includedRemainingCents: number | null): boolean {
  return totalCents > 0 || (includedRemainingCents ?? 0) > 0;
}
