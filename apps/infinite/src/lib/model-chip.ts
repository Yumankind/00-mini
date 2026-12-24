/**
 * WHAT THE COMPOSER'S CHIP SAYS — the one sentence naming the brain that answers the NEXT message.
 *
 * WHY A MODULE AND NOT A COMPUTED IN THE COMPONENT. Three screens now name a brain: the chip in the
 * composer, the line under an assistant message that says which brain wrote it, and the status row that reports a download the run is waiting on. They must agree
 * word for word — "Gemma 4 E2B" in the chip and "gemma-4-E2B-it-web" under the answer would read as
 * two different models — so the naming rule lives here, pure, beside the formatting of the bytes.
 *
 * `lib/readiness.ts` stays the owner of "can this brain answer": this module never re-derives a
 * tone or a percentage, it asks that one and dresses the answer.
 */
import type { ModelClass } from "@00/agent-models";
import { t } from "../i18n/i18n.js";
import type { BrainId } from "./brains.js";
import { fallbackNote, type BrainNeed } from "./brain-need.js";
import { isSponsoredAutoId, stripSponsoredPrefix } from "./sponsored-models.js";
import { bytesOnDevice, downloadPercent, formatBytes, loadIsMoving, statusTone, type Readiness, type ReadyTone } from "./readiness.js";

// `loadIsMoving` is a READINESS question and lives with the other one (`lib/readiness.ts` owns "can
// this brain answer"). It is re-exported here because the composer, the chip and their tests reach
// for it beside `downloadLine`, and two import paths for one judgement is how they drift apart.
export { loadIsMoving };

/** What `model_started` tells us about the call that is answering (contract revision 2026-09-10). */
export interface BrainStamp {
  providerId: string;
  model?: string;
  brainClass?: ModelClass;
}

/** The shape of a `ProviderHandle` this module needs — id, peer and readiness, nothing live. */
export interface ChipBrain {
  id: string;
  peer: BrainId;
  readiness: Readiness;
  /**
   * Whether the handle carries a provider at all (2026-09-24). A CHOSEN brain with none is not a
   * brain the router can hand anything to: `runtime/bootstrap.ts::refreshBrains` then gives the
   * runtime the local chain instead, and that is who answers. Absent is read as "has one", which is
   * what every caller written before this field meant.
   */
  hasProvider?: boolean;
  /** What it needs next when that is the vault or a sign-in (`lib/brain-need.ts`). */
  need?: BrainNeed | null;
}

export interface ChipNames {
  /** The local row's own label, from the connection settings the two pickers share. */
  localModel?: string | null;
  /** The BYOK vendor, so the chip can say "Claude" rather than "byok:anthropic". */
  byokVendor?: string | null;
  /** The far agent's own name on the Mac, so the chip says what is actually thinking. */
  macAgent?: string | null;
  /**
   * The pool's own names for the models it serves, by BARE id (2026-09-19).
   *
   * The same job `localModel` does, done per row rather than once: a thread can hold answers from
   * several of the pool's models, so the name cannot be "the one currently chosen". The map is the
   * catalogue the tile already read (`state/sponsored.ts::sponsoredModels`), and an id that is not
   * in it is printed as it came, because the pool's own id beats a name invented here.
   */
  sponsoredModels?: Record<string, string> | null;
}

export interface ChipInput extends ChipNames {
  /** The settings' `selected`: a provider id (`byok:openai`), a peer id (`local`), or `auto`. */
  selected: string;
  brains: ChipBrain[];
}

/**
 * A vendor's product name, not its company name: a person who pasted an Anthropic key thinks of the
 * thing at the other end as Claude. `custom` has no name to know, so it is described instead.
 */
export const VENDOR_NAME: Record<string, string> = {
  openai: "OpenAI",
  anthropic: "Claude",
  openrouter: "OpenRouter",
  custom: "Your endpoint",
};

/** The identity half: what the brain IS, with no note about where it runs. */
export function brainShortName(brain: ChipBrain, names: ChipNames = {}): string {
  if (brain.peer === "local") return names.localModel?.trim() || "Local AI";
  if (brain.peer === "byok") {
    const vendor = names.byokVendor?.trim() || brain.id.replace(/^byok:/, "");
    return VENDOR_NAME[vendor] ?? (vendor || "Your key");
  }
  if (brain.peer === "overblast") return "Overblast";
  // The Mac names its own agent; until this browser has been admitted there, it has no name to use.
  if (brain.peer === "remote") return names.macAgent?.trim() || "Your Mac's agent";
  return "Sponsored";
}

/** The identity, then where it runs or whose it is: `Gemma 4 E2B · local`, `Claude · your key`. */
export function brainName(brain: ChipBrain, names: ChipNames = {}): string {
  const short = brainShortName(brain, names);
  switch (brain.peer) {
    case "local":
      return `${short} · local`;
    case "byok":
      return `${short} · your key`;
    case "overblast":
      return `${short} · credits`;
    case "remote":
      // Where the thinking happens is the whole point of this one, so it is the half that is named.
      return `${short} · via my Mac`;
    default:
      // "Sponsored · sponsored" says nothing twice.
      return short;
  }
}

/**
 * A run can start on a brain that is READY or one that is merely DOWNLOADING — the download is the
 * run's first minute, not a refusal (§A6). A brain that needs a key, a sign-in, WebGPU or the
 * network cannot start anything, and saying so before the message is sent is the whole of B's fix.
 */
export function canAnswer(readiness: Readiness): boolean {
  return readiness.ready || readiness.reason === "download";
}

/** What `auto` would reach for: the first ready peer, else the first that is merely downloading. */
export function autoPick(brains: ChipBrain[]): ChipBrain | null {
  return brains.find((b) => b.readiness.ready) ?? brains.find((b) => canAnswer(b.readiness)) ?? null;
}

export interface ChipLabel {
  text: string;
  tone: ReadyTone;
  /** True while the choice is `auto` — the chip draws it, and the picker keeps the row ticked. */
  auto: boolean;
  /** The brain the label is about, or null when nothing can answer. */
  brain: ChipBrain | null;
  /**
   * THE CHOSEN BRAIN THAT IS NOT THE ONE ANSWERING, when the choice cannot be honoured (2026-09-24).
   * Set only then; the chip opens the picker on this brain's card, where its button is.
   */
  fallback?: ChipBrain;
}

/** The one line on the chip. `auto` names its pick, because that is the brain answering next. */
export function chipLabel(input: ChipInput): ChipLabel {
  if (input.selected === "auto") {
    const pick = autoPick(input.brains);
    if (!pick) return { text: "Automatic · nothing ready", tone: "warn", auto: true, brain: null };
    return {
      text: `Automatic · ${brainShortName(pick, input)}`,
      tone: statusTone(pick.readiness),
      auto: true,
      brain: pick,
    };
  }
  const chosen = input.brains.find((b) => b.id === input.selected || b.peer === input.selected) ?? null;
  if (!chosen) return { text: "Choose a brain", tone: "warn", auto: false, brain: null };
  if (chosen.hasProvider === false && !chosen.readiness.ready && chosen.peer !== "local") {
    const why = fallbackNote(chosen.need, brainShortName(chosen, input));
    const local = input.brains.find((b) => b.peer === "local") ?? null;
    if (local && canAnswer(local.readiness)) {
      return {
        text: `${shortModelName(brainShortName(local, input))} · ${why}`,
        tone: "warn",
        auto: false,
        brain: local,
        fallback: chosen,
      };
    }
    // Nothing answers in its place either: the reason alone, never the name of a brain as if it would.
    return { text: why, tone: "warn", auto: false, brain: chosen, fallback: chosen };
  }
  return { text: brainName(chosen, input), tone: statusTone(chosen.readiness), auto: false, brain: chosen };
}

/** The sentence under `Automatic` in the picker: what it would actually pick, in its own words. */
export function autoSentence(brains: ChipBrain[], names: ChipNames = {}): string {
  const pick = autoPick(brains);
  if (!pick) return "Nothing is ready yet — set up a brain below.";
  if (pick.readiness.ready) return `Would use ${brainShortName(pick, names)}.`;
  return `Would use ${brainShortName(pick, names)}, once it has downloaded.`;
}

/**
 * `103 of 250 MB` — the same unit written once.
 *
 * `formatBytes` is the unit rule and stays where it is; this only drops the repeated word, because
 * "103 MB of 250 MB" in a 10px chip on a 375px screen is three characters of noise in a line that
 * has no room for them. Different units keep both ("980 MB of 2.0 GB").
 */
export function compactBytes(progress?: { loadedBytes: number; totalBytes?: number }): string | null {
  if (!progress) return null;
  const loaded = formatBytes(progress.loadedBytes);
  if (!loaded) return null;
  const total = formatBytes(progress.totalBytes);
  if (!total) return loaded;
  const unit = total.slice(total.lastIndexOf(" ") + 1);
  return loaded.endsWith(` ${unit}`) ? `${loaded.slice(0, -unit.length - 1)} of ${total}` : `${loaded} of ${total}`;
}

/**
 * `Downloading Gemma 3 270m · 41% · 103 of 250 MB` — the row A6 asks for, and the chip's own line.
 *
 * ONLY WHILE BYTES ARE ACTUALLY MOVING. A provider that merely has nothing cached also answers
 * `download`, and a chip reading "Downloading" beside a bar at nothing, for a download that has not
 * been asked for, is the app talking about itself: that state is a NOTE (`pendingDownloadNote`), not
 * a progress line. Everything after the name is optional and appears only when it is known — a host
 * with no `Content-Length` gives bytes and no percent — so the line shortens rather than lying.
 */
export function downloadLine(name: string, readiness: Readiness): string | null {
  // The first half is the type narrowing; `loadIsMoving` is the judgement. Both, because a call that
  // merely asked the judgement would leave `progress` unnarrowed for the lines below it.
  if (readiness.ready || readiness.reason !== "download" || !readiness.progress) return null;
  if (!loadIsMoving(readiness)) return null;
  if (readiness.progress.phase === "load") return `Loading ${name} into the GPU…`;
  const parts = [`Downloading ${name}`];
  const percent = downloadPercent(readiness);
  if (percent !== null) parts.push(`${percent}%`);
  const bytes = compactBytes(readiness.progress);
  if (bytes) parts.push(bytes);
  return parts.join(" · ");
}

/**
 * The chip's quiet second thought: the weights are not here, and NOTHING IS FETCHING THEM.
 *
 * Both of the still states say so here rather than in `downloadLine`, which is the line with the bar
 * under it: a model that has never been fetched, and one whose download was stopped with the bytes
 * kept. The second used to be a download line, and that is what left the composer on Stop for ever.
 */
export function pendingDownloadNote(name: string, readiness: Readiness): string | null {
  if (readiness.ready || readiness.reason !== "download" || loadIsMoving(readiness)) return null;
  const progress = readiness.progress;
  if (!progress) return `${name} downloads with your next message`;
  const percent = downloadPercent(readiness);
  const far = percent !== null ? `${percent}% downloaded` : `${compactBytes(progress) ?? "part"} downloaded`;
  return `${name} · ${far} · resumes with your next message`;
}

/**
 * A6's status row while a RUN is waiting: the same line, plus the moment before the first byte —
 * inside a run, a local brain that is not cached is not a promise about the next message, it is a
 * download about to start, and the row says so rather than going blank until the bytes move.
 */
export function runStatusLine(name: string, readiness: Readiness): string | null {
  if (readiness.ready || readiness.reason !== "download") return null;
  return downloadLine(name, readiness) ?? `Downloading ${name}…`;
}

/**
 * THE BRAIN A `model_started` NAMES, IN THE PICKER'S OWN WORDS — never its provider id.
 *
 * `brainLabel` (readiness.ts) answers for the four CARDS, whose ids are exactly `local`,
 * `sponsored`, `overblast`, `byok:*`, and returns the id itself for anything else. The runtime
 * stamps an answer with the id of the provider that actually ran, which is `local-litert`,
 * `local-transformers` or `local-webllm` — so the line under every answer read `local-litert`
 * (QA 2026-09-11, G9). Every local runtime is one brain to the person: the Local AI they chose.
 */
export function stampedBrainName(providerId: string, names: ChipNames = {}): string {
  const id = providerId.trim();
  if (id.startsWith("byok:") || id === "byok") {
    const vendor = (id === "byok" ? names.byokVendor : (names.byokVendor ?? id.slice(5)))?.trim();
    return vendor ? (VENDOR_NAME[vendor] ?? vendor) : "Your key";
  }
  if (id === "local" || id.startsWith("local-")) return "Local AI";
  if (id === "overblast") return "Overblast";
  if (id === "sponsored") return "Sponsored";
  if (id === "remote" || id === "remote-mac") return names.macAgent?.trim() || "Your Mac's agent";
  // A provider this app has never heard of still gets a person's words: an id in prose is the bug.
  return "Your brain";
}

/**
 * `small` / `strong` — the ROUTING word, under an answer that has already happened.
 *
 * It used to be the picker's own label, read back out of `brainClasses()`, and that stopped being
 * the same thing on 2026-09-17: the tier switch says Speed, Balanced and Quality now, which are
 * words about a CHOICE for the next turns. Under an answer the question is a different one — which
 * class actually ran — and "Quality" there would be describing a decision rather than reporting a
 * fact. So the two words are kept apart, and this is the fact half.
 */
export function brainClassWord(brainClass: ModelClass): string {
  return brainClass === "small" ? t("small") : t("strong");
}

/**
 * `Local AI · Gemma 4 E2B · strong` — B20's line under an assistant message.
 *
 * THREE FACTS AND NO IDENTIFIERS (QA 2026-09-11, G9). It used to read `local-litert · strong`: the
 * module id of the runtime that happened to run, and an internal routing class. What a person wants
 * to know is which brain answered, which model it was, and whether it was the fast one or the
 * capable one — so it is the brain's display name, the MODEL'S LABEL (the same string the picker's
 * row shows, which only the caller holds), and the class in the picker's word.
 *
 * A local model with no label to hand names no model at all rather than falling back to its asset id
 * — `gemma-4-E2B-it-web` under an answer is the same mistake in a different field. A cloud model
 * keeps its id, because `gpt-4o-mini` is what that model is called everywhere including its invoice.
 *
 * THE SPONSORED ROAD IS THE ONE EXCEPTION TO THAT LAST SENTENCE (2026-09-19), because its id is not
 * the model's name: it always carries the pool's routing prefix, and under an app's model policy it
 * may be `sponsored/auto`, the name of a RULE. See `sponsoredModelName` for the three lines that
 * come out of it, and `lib/conversation.ts::nameSponsoredModel` for how a bare id gets onto the
 * stamp in the first place.
 */
export function answeredByLine(stamp: BrainStamp, names: ChipNames = {}): string {
  const local = stamp.providerId === "local" || stamp.providerId.startsWith("local-");
  const parts = [stampedBrainName(stamp.providerId, names)];
  const sponsored = stamp.providerId === "sponsored";
  const model = local ? names.localModel?.trim() : sponsored ? sponsoredModelName(stamp, names) : stamp.model;
  if (model && model !== stamp.providerId && model !== parts[0]) parts.push(model);
  if (stamp.brainClass) parts.push(brainClassWord(stamp.brainClass));
  return parts.join(" · ");
}

/**
 * WHAT A SPONSORED ANSWER SAYS IT WAS WRITTEN BY, in three lines and no routing words.
 *
 *   · The pool named a model on the answer → that model, under the catalogue's own name for it
 *     (`Sponsored · Claude Opus 5`). This is the only way an app's auto rule can ever be reported.
 *   · It named none and this browser asked for a model → the id it asked for, with the purse taken
 *     off (`Sponsored · openai/gpt-6`), which is true whatever the pool did or did not say.
 *   · It named none and what was asked for was the app's rule → NOTHING. `Sponsored · auto` would
 *     be this app reporting its own request back as though it were an answer, and the honest line
 *     for "somebody else chose and did not say who" is the brain's name alone.
 *
 * The last case is also every sponsored answer WHILE IT STREAMS: the header is read when the
 * response arrives and the row is stamped at the first token, so an auto line fills itself in when
 * the answer finishes, rather than showing a word nobody can act on in the meantime.
 */
function sponsoredModelName(stamp: BrainStamp, names: ChipNames): string | undefined {
  const bare = stripSponsoredPrefix(stamp.model ?? "");
  if (!bare || isSponsoredAutoId(bare)) return undefined;
  return names.sponsoredModels?.[bare] ?? bare;
}

/**
 * Why this message cannot be sent, named per brain — never "something went wrong".
 *
 * Null when ANY brain could start (§A6's rule: a download counts). Otherwise every peer's own
 * refusal, in the provider's words where it gave any, because "no brain is ready" without the four
 * reasons is a dead end and the four reasons are four things a person can go and fix.
 */
export function noBrainReason(brains: ChipBrain[], names: ChipNames = {}): string | null {
  if (!brains.length) return "No brain is set up yet. Choose one to answer with.";
  if (brains.some((b) => canAnswer(b.readiness))) return null;
  const reasons = brains.map((b) => `${brainShortName(b, names)} ${refusal(b.readiness)}`);
  return `No brain can answer yet — ${reasons.join(", ")}.`;
}

function refusal(readiness: Readiness): string {
  if (readiness.ready) return "is ready";
  switch (readiness.reason) {
    case "unsupported":
      return readiness.detail?.trim() || "cannot run in this browser";
    case "offline":
      return "is offline";
    case "credential":
      return readiness.detail?.trim() || "needs a sign-in";
    default:
      return "is unavailable";
  }
}

/**
 * ONE LOCAL ROW, as much of it as the tier lines need. Never the catalogue row itself: this module
 * is pure and the row's shape belongs to `@00/agent-models`, so the store flattens it here.
 */
export interface TierModel {
  id: string;
  /** The row's own label, exactly as the picker's list below prints it. */
  label: string;
  /** `small` or `strong` — the row's own class, which is what the router routes on. */
  cls: ModelClass;
  /** `tools === "native"`: the rule `agentRow` chooses a first brain by. */
  native: boolean;
  /** The catalogue's own preference for the work, `agentDefault`. */
  preferred: boolean;
  /** Peak megabytes, the "smallest that can do it" tie-break `agentRow` uses. */
  weight: number;
  /** The row this device is set to. The router reaches for it first in its own class. */
  selected: boolean;
  /** Bytes on this device. `null` until the picker's lazy readiness pass reaches the row. */
  downloaded: boolean | null;
}

/**
 * WHICH ROW A TIER MEANS ON THIS DEVICE — the same walk the boot takes, asked per class.
 *
 * The router picks a PROVIDER by class and the local provider is built for one row, so "what does
 * Speed mean here" is a question about the rows this device is offered, not about the runtime. The
 * order is the one `agentRow`/`defaultRow` already use, narrowed to the class: the row this device
 * is set to, then the catalogue's own `agentDefault`, then the smallest row that can actually call a
 * tool, then the smallest row of any kind.
 *
 * A CLASS WITH NO ROW FALLS THROUGH TO THE OTHER ONE, because that is what the router does with it
 * (`classActuallyUsed`, agent-models): a device offered one small model answers a `strong` turn on
 * that small model, and a tier line claiming otherwise would be the screen inventing a brain.
 */
export function tierModel(rows: TierModel[], cls: ModelClass): TierModel | null {
  const ofClass = rows.filter((row) => row.cls === cls);
  const pool = ofClass.length ? ofClass : rows;
  if (!pool.length) return null;
  const smallest = (list: TierModel[]): TierModel | null =>
    list.length ? list.reduce((best, row) => (row.weight < best.weight ? row : best)) : null;
  return pool.find((row) => row.selected) ?? pool.find((row) => row.preferred) ?? smallest(pool.filter((row) => row.native)) ?? smallest(pool);
}

/**
 * `Granite 4.0 1B · tools (ONNX)` → `Granite 4.0 1B`. The name, without the row's own footnotes.
 *
 * The picker's list has room for the whole label and three tier lines do not, so the tail after the
 * first `·` — the runtime, the quantisation, what it is good for — is dropped. It is a cut and not a
 * rewrite: nothing is composed here that the catalogue did not already write.
 */
export function shortModelName(label: string): string {
  const head = label.split("·")[0]?.trim();
  return head || label.trim();
}

/** `Granite 4.0 350M · not downloaded`, or the bare name when the weights are here. */
function modelLine(row: TierModel | null, loading: boolean): string | null {
  if (!row) return null;
  const model = shortModelName(row.label);
  if (loading && row.selected) return t("{model} · downloading", { model });
  if (row.downloaded === false) return t("{model} · not downloaded", { model });
  return model;
}

/**
 * The three settings of `RunOptions.brain`. A preference and never a cap:
 * the runtime still answers on what is ready, and says which class it used.
 */
export type BrainPreference = "auto" | "small" | "strong";

export interface BrainTier {
  id: BrainPreference;
  /** Speed, Balanced, Quality. */
  label: string;
  /** The model this tier means on THIS device, with its download state where there is one. */
  detail: string;
  /** What the preference does, kept as the row's title and as the line where no model is known. */
  hint: string;
}

/**
 * THE TIER SWITCH, IN THE WORDS OF THE MODELS IT ACTUALLY PICKS.
 *
 * *"relabel it Speed / Balanced / Quality with the model names"*. `auto`, `small` and `strong` were
 * the ROUTER'S words on a control that asks a person to choose, and they left the person guessing
 * what small and strong were on their machine — two gigabytes of Granite, or nothing downloaded at
 * all. The ids do not move (`RunOptions.brain` is the contract); the words do, and under each one is
 * the row this device would answer on, derived from the catalogue every time rather than written
 * down anywhere.
 *
 * A FUNCTION AND NOT A CONST, since the language round of 2026-09-11: a const is built when this
 * module is imported, which is before any translation has landed.
 */
export function brainTiers(rows: TierModel[] = [], loading = false): BrainTier[] {
  const small = tierModel(rows, "small");
  const strong = tierModel(rows, "strong");
  const hints = {
    auto: t("Small for a quick question, strong after a tool result."),
    small: t("Always the fast brain, even for planning."),
    strong: t("Always the capable brain, even for one-liners."),
  };
  return [
    { id: "small", label: t("Speed"), detail: modelLine(small, loading) ?? hints.small, hint: hints.small },
    { id: "auto", label: t("Balanced"), detail: balancedLine(small, strong, loading) ?? hints.auto, hint: hints.auto },
    { id: "strong", label: t("Quality"), detail: modelLine(strong, loading) ?? hints.strong, hint: hints.strong },
  ];
}

/** Both models in one line, or the one model when this device has only one to name. */
function balancedLine(small: TierModel | null, strong: TierModel | null, loading: boolean): string | null {
  if (small && strong && small.id !== strong.id) {
    return t("{small} for quick questions, {strong} after a tool result", {
      small: shortModelName(small.label),
      strong: shortModelName(strong.label),
    });
  }
  return modelLine(small ?? strong, loading);
}

/**
 * WHAT A PRESS ON A BRAIN ROW DOES — the rule that ended the silent no-op.
 *
 * *"I'm clicking on the other brain providers, but nothing happens."* Every row wrote `selected` and
 * nothing else, ready or not: a peer with no provider behind it was chosen, the panel shut, the chip
 * turned amber, and the browser went on answering on the local chain because `refreshBrains` had no
 * provider to hand the runtime. Nothing on the way said what the peer was missing or where to go and
 * give it.
 *
 * Three answers, and never a fourth that does nothing. `select` is today's behaviour, for a brain
 * that can take the next message — ready, or with its weights already on the device and only a load
 * left. `setup` is the row that needs something a person can go and give it, and the caller takes
 * them to that peer's card. `blocked` is the row that cannot be used HERE at all — no WebGPU, ONNX
 * on WebKit, a remote peer with the network down — and it carries the provider's own reason, which
 * the row prints and the button wears as its title.
 */
export type BrainRowPlan = { action: "select" } | { action: "setup" } | { action: "blocked"; reason: string };

export function brainRowPlan(state: { readiness: Readiness; hasProvider: boolean; unreachable?: string | null }): BrainRowPlan {
  const blocked = state.unreachable?.trim();
  if (blocked) return { action: "blocked", reason: blocked };
  const readiness = state.readiness;
  if (readiness.ready) return state.hasProvider ? { action: "select" } : { action: "setup" };
  if (readiness.reason === "unsupported") {
    return { action: "blocked", reason: readiness.detail?.trim() || "This brain cannot run in this browser." };
  }
  if (readiness.reason === "offline") return { action: "blocked", reason: readiness.detail?.trim() || "This brain is offline." };
  // The weights are here and only the load is left: that is a brain that answers the next message.
  if (readiness.reason === "download" && bytesOnDevice(readiness) && state.hasProvider) return { action: "select" };
  return { action: "setup" };
}

/**
 * HOW FAR LEFT THE CHIP'S PANEL HAS TO SLIDE, IN PIXELS (2026-09-13). Never positive.
 *
 * A pure function, so the arithmetic is tested rather than eyeballed at 375 px; the component
 * measures the rect and re-measures while the panel is open.
 */
export function panelOffset(rectLeft: number, panelWidth: number, viewportWidth: number, margin = 16): number {
  if (![rectLeft, panelWidth, viewportWidth].every((n) => Number.isFinite(n))) return 0;
  const overflow = rectLeft + panelWidth - (viewportWidth - margin);
  if (overflow <= 0) return 0;
  // `Math.max(0, …)` covers the screen too narrow to hold the panel between both margins at all:
  // there is no offset that helps, so the left edge stays put and the width cap does the rest.
  // `|| 0` is only there to turn the `-0` that negating zero produces back into `0`.
  return -Math.min(overflow, Math.max(0, rectLeft - margin)) || 0;
}
