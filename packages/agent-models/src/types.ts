/**
 * ModelProvider — FROZEN CONTRACT for Phase 0.
 *
 * One neutral chat shape with tool calls; every provider (WebLLM, OpenAI-compatible over any base
 * URL, the sponsoredtokens device-signed transport) maps to and from it. The runtime never sees a
 * provider's own wire format and never knows which provider answered. Change this file only with
 * the other packages' owners in the loop.
 */

import { isHiddenModel, type Host } from "@00/shared";

/**
 * WHICH HARNESSES A ROW MAY BE OFFERED ON — one definition, shared with the Mac side.
 *
 * `Host` lives in `@00/shared` (packages/shared/src/models.ts) rather than here, because the Mac
 * engine's model catalogue carries the same field and two definitions of the same four words is how
 * two pickers start disagreeing about what a phone is. Re-exported so a browser package that already
 * imports from here does not need a second import for one word.
 */
export type { Host } from "@00/shared";
export { HOSTS, isHiddenModel, isHost } from "@00/shared";

/**
 * A row nobody has classified is desktop-only.
 *
 * THE CONSERVATIVE READING, and it is deliberate: a mirror may serve a row this package has never
 * heard of (`mergeMirrorCatalog` offers it anyway, with its numbers derived), and the one thing that
 * must never happen is a three-gigabyte model appearing on a phone because a field was missing. So
 * absence means `browser-desktop` and nothing else, everywhere a browser reads it.
 */
export const DEFAULT_HOSTS: readonly Host[] = ["browser-desktop"];

/**
 * The harnesses this row may be offered on, with the default above when it names none.
 *
 * It takes a ROW — `hidden` included, and deliberately ignored. "Where does this row belong" stays a
 * true question about a withdrawn row, and answering it `[]` would make `hostsOf` a second, quieter
 * copy of `offeredOn`. The gate is `offeredOn`; this is the vocabulary underneath it.
 */
export function hostsOf(row: { hosts?: readonly Host[]; hidden?: true }): readonly Host[] {
  return row.hosts?.length ? row.hosts : DEFAULT_HOSTS;
}

/**
 * Can this row be offered on that harness? The ONE gate a picker asks.
 *
 * `hidden` is read BEFORE `hosts` (additive, 2026-09-12): a withdrawn row is offered on no harness,
 * whatever its `hosts` array still says, and the array is left on the row untouched so the day it
 * comes back is a one-word edit. `hostsOf` is deliberately NOT taught about `hidden` — it answers
 * "where does this row belong", which is still true of a row nobody is being offered.
 */
export function offeredOn(row: { hosts?: readonly Host[]; hidden?: true }, host: Host): boolean {
  if (isHiddenModel(row)) return false;
  return hostsOf(row).includes(host);
}

/**
 * `supportsTools` was never that fact. It answers "may this row be OFFERED tools at all", and it is
 * `true` on every local row here because every local row can be HANDED the prompt fallback
 * (tool-fallback.ts). What it cannot say is whether the model then produces a call that runs: Gemma 4
 * E2B on LiteRT emits a no-argument call and never a `write`, measured on 2026-09-17, so a person who
 * chose it as their brain could chat and could not finish setup. Three words, read off the row:
 *
 *   · `native`: the model's OWN function-calling path. Its template is handed the tool declarations
 *     and its answer carries a call in the format that template taught it (Granite 4.0's
 *     `<tool_call>{…}</tool_call>`). This is the only word that means "it can do the work".
 *   · `prompt`: the fallback. The tools are described in the system text and the answer is scanned
 *     for JSON. It works on a big model and is a coin toss on a small one.
 *   · `none`: no tools at all, by the row's own admission.
 *
 * ABSENT MEANS `prompt` WHERE `supportsTools` IS TRUE, which is exactly what every row written
 * before this field meant, so the field is additive and no catalogue had to be rewritten to gain it.
 */
export type ToolMode = "native" | "prompt" | "none";

/**
 * WHAT A ROW IS GOOD FOR, in one word, DERIVED and never stored.
 *
 * The picker shows it beside the size, because "small" and "strong" are a size tier and a person
 * choosing a local brain is choosing a JOB: something that can write files, something that can be
 * shown a screenshot, or something to talk to. Deriving it rather than writing it on the row keeps
 * two fields from disagreeing: a row that gains native tools becomes an `agent` row by doing so.
 *
 * `agent` beats `vision` when a row is both, because a row that can act is reached for to act, and
 * the picker prints the `vision` tag beside this word anyway.
 */
export type ModelRole = "agent" | "vision" | "chat";

/** How this row calls a tool, with the reading above for a row that says nothing. */
export function toolMode(row: { tools?: ToolMode; supportsTools?: boolean }): ToolMode {
  return row.tools ?? (row.supportsTools ? "prompt" : "none");
}

/** Can this row be trusted with the agent loop: the one question the first-visit default asks. */
export function callsToolsNatively(row: { tools?: ToolMode; supportsTools?: boolean }): boolean {
  return toolMode(row) === "native";
}

/** What the row is good for, in the picker's own word. See `ModelRole`. */
export function modelRole(row: { tools?: ToolMode; supportsTools?: boolean; vision?: boolean }): ModelRole {
  if (callsToolsNatively(row)) return "agent";
  return row.vision ? "vision" : "chat";
}

export type Role = "system" | "user" | "assistant" | "tool";

export interface ToolCall {
  id: string;
  name: string;
  /** Parsed JSON arguments; a provider that streams text arguments parses before emitting. */
  arguments: Record<string, unknown>;
}

/** An image travelling with a message: bytes or a base64 string, and its MIME type. Added 2026-09-10
 *  so a vision-capable brain can be shown a picture; providers that cannot take one ignore it and
 *  say so in their readiness/detail rather than failing. */
export interface ImagePart {
  mime: string;
  data: Uint8Array | string;
  /** Where it came from, for the transcript (a workspace path, "screenshot", "camera"). */
  source?: string;
}

export interface ChatMessage {
  role: Role;
  content: string;
  /** Optional pictures beside the text (user and tool messages). */
  images?: ImagePart[];
  /** assistant only */
  toolCalls?: ToolCall[];
  /** tool only: which call this answers */
  toolCallId?: string;
  name?: string;
}

export interface ToolSchema {
  name: string;
  description: string;
  /** JSON Schema object for the arguments. */
  parameters: Record<string, unknown>;
}

export interface ChatRequest {
  messages: ChatMessage[];
  tools?: ToolSchema[];
  /** Provider-specific model id; the router fills it when absent. */
  model?: string;
  temperature?: number;
  maxTokens?: number;
  signal?: AbortSignal;
}

export interface Usage {
  inputTokens: number;
  outputTokens: number;
  /** Money, in cents, when the provider reports it (credits, sponsored); undefined otherwise. */
  costCents?: number;
}

/**
 * WHO PAID FOR AN ANSWER, as the fields a screen can draw.
 *
 * The footer is the wire: one line of text the sponsored pipeline appends, meant to be read. This is
 * that same line AFTER it has been read (`parseSponsorFooter`, beside the extractor that lifts it),
 * so a client can render the name as a link rather than print a URL in the middle of a sentence.
 * Both travel, because they answer different questions: the footer is what was actually written, and
 * a surface that cannot draw a link still has it.
 *
 */
export interface Sponsor {
  name: string;
  /**
   * THE SPONSOR ROW'S OWN ID (`sp_123`), when the pool said it (additive, 2026-09-19).
   *
   * A name is what a reader sees and an id is what a count is kept against, and the two are not one
   * fact twice: two sponsors may be called the same thing, and one sponsor may be renamed between
   * two answers. It arrives on `x-sponsored-sponsor-id`, beside the name, and it is never read out
   * of the footer, because a footer is a sentence and an id taken out of a sentence is a guess.
   *
   * Absent is ORDINARY (an older pool, a footer parsed with no headers beside it), and a client
   * that counts impressions leaves out what it cannot name rather than inventing a key for it.
   */
  id?: string;
  /** Absent when the footer named nobody to link to; the name is then plain text. */
  url?: string;
  /** The social line beside the name, exactly as the footer prints it: `X @youfoundbruno`. */
  handle?: string;
  /** Where that handle lives, when the pool said so: `https://x.com/youfoundbruno`. */
  profileUrl?: string;
  /** What the answer cost, as the footer printed it (`$0.02`). Text, never a number to do sums with. */
  cost?: string;
}

/**
 * WHICH PURSE AN ANSWER CAME OUT OF (additive, 2026-09-18).
 *
 * `pool` is the sponsored pool's own weekly allowance for this person, `app` is the app paying for
 * its people, and `person` is the person's own paid balance being spent. They are three different
 * sentences on screen, which is why they are three words here and not a boolean.
 */
export type SponsoredPayer = "pool" | "app" | "person";

/**
 * WHAT IS LEFT, AS THE ANSWER ITSELF REPORTED IT (additive, 2026-09-18).
 *
 * EVERY FIELD IS NULLABLE AND NOTHING IS DEFAULTED TO A NUMBER. A missing figure is a line the
 * screen leaves out; an invented one would be this package promising something about somebody else's
 * pool (the no-hardcoded-business-models rule).
 */
export interface SponsoredBalance {
  /** What is left of this person's allowance, in the pool's own cents. */
  remainingCents: number | null;
  /** What the whole allowance is, for the "of $y" half of the line. */
  budgetCents: number | null;
  /** ISO, when the pool says the allowance comes back. */
  resetsAt: string | null;
  /** The person's OWN paid balance. Null when the app does not let people spend their own tokens. */
  paidCents: number | null;
  /** Which purse this answer came out of. Null when the pool did not say. */
  paidBy: SponsoredPayer | null;
  /** Who paid, as the headers named them. The footer is the fallback for the same fact. */
  sponsor?: Sponsor;
  /**
   * WHICH MODEL ACTUALLY WROTE THIS ANSWER, bare, as `x-sponsored-model` named it (2026-09-19).
   *
   * An app on the pool may hold a MODEL POLICY: a list of approved ids and an auto rule, so a client
   * that sent `sponsored/auto` asked the pool to choose. The choice is made up there and there is no
   * other way for a browser to learn what it was, which is why the pool puts it on the answer beside
   * the money rather than making a client ask.
   *
   * It is the UPSTREAM id with no purse in front of it, because it names a model and not a road: the
   * same answer's `paidBy` is what names the purse. Absent for a pool that does not send it, which
   * is every pool until that round ships, and an absence is never read as a model.
   */
  model?: string;
}

/**
 * WHY THE POOL SAID NO, IN THE POOL'S OWN WORDS (additive, 2026-09-19).
 *
 * The twin of `SponsoredBalance`, and it exists for the same reason: the fact lives on one HTTP
 * answer, deep inside a provider, and the thing that has to act on it is a SCREEN several layers
 * above. The runtime's `error` event carries a sentence and nothing else, so a client reading that
 * sentence would be matching on prose written by somebody else's worker.
 *
 * `code` is the pool's own word for the shortage (`weekly_budget`, `daily_cap`, `global_cap`,
 * `pool_empty`, `person_token_pool_only`), and it is null when the refusal carried none, which is
 * an ordinary state and never a code invented here. `message` is kept as it came, because a client
 * that recognises nothing still has something true to show.
 */
export interface SponsoredRefusal {
  status: number;
  code: string | null;
  message: string;
}

export interface ChatResponse {
  message: ChatMessage;
  usage?: Usage;
  finishReason: "stop" | "tool_calls" | "length" | "error";
  /** Free-form text the provider attaches under an answer (the sponsor footer). Shown, never fed back. */
  footer?: string;
  /** That footer, read: who paid and where they point. Absent when the footer named no sponsor. */
  sponsor?: Sponsor;
  /** What the sponsored pool said is left, read off the answer's own headers. See `SponsoredBalance`. */
  sponsoredBalance?: SponsoredBalance;
}

export type ChatChunk =
  | { type: "text"; delta: string }
  | { type: "tool_call"; call: ToolCall }
  | { type: "done"; response: ChatResponse };

export interface ModelInfo {
  id: string;
  /** Accepts `images` on a message. Absent means text-only. */
  vision?: boolean;
  /** Human name for pickers. */
  label: string;
  /** Rough capability class the router uses: `small` answers fast, `strong` plans and codes. */
  class: "small" | "strong";
  local: boolean;
  supportsTools: boolean;
  /**
   * HOW it calls a tool (additive, 2026-09-17), beside `supportsTools`, which says WHETHER it may be
   * offered any. Absent is read as `prompt` where `supportsTools` is true; see `ToolMode` for why the
   * two questions are not one, and for the measurement that separated them.
   */
  tools?: ToolMode;
  contextTokens?: number;
  /**
   * The harnesses this row may be OFFERED on (additive, 2026-09-11). Readiness stays the runtime
   * truth: a row listed for `browser-desktop` may still need a download, and a row listed for a
   * harness whose browser has no WebGPU is still refused by `readiness()`. Absent means
   * `DEFAULT_HOSTS` — desktop only — wherever a browser reads it; see the constant.
   */
  hosts?: Host[];
  /**
   * WITHDRAWN (additive, 2026-09-12). Kept in the catalogue so an id already chosen or already
   * downloaded still resolves, never offered by any picker on any host. Read before `hosts` by
   * `offeredOn`; the word itself is defined once, with its reasoning, in `@00/shared`
   * (`isHiddenModel` in packages/shared/src/models.ts).
   */
  hidden?: true;
  /**
   * Offered on a phone as a TRIAL — it may not fit; the crash latch protects the visit (additive,
   * 2026-09-12).
   *
   * `hosts` is a judgement with one answer per harness, and a phone is the one harness where the
   * honest answer is sometimes "probably, on a good one". An iPhone Safari tab is killed somewhere
   * between 1.1 and 1.6 GB and nothing in a page can ask how much is left, so a row near that line is
   * neither safely offered nor fairly withheld. This flag is the third answer: the row IS offered on
   * `browser-phone`, and the offer says out loud that it is a try. It changes nothing about
   * `offeredOn` — a trial row must still name `browser-phone` in `hosts` — it only tells a picker to
   * mark it, and tells the device gate that this is the row a crash latch is for.
   *
   * `true` and never `false`, for the same reason as `hidden`: absence is the ordinary case.
   */
  phoneTrial?: true;
  /**
   * THE ROW A PHONE THAT HAS NEVER CHOSEN STARTS ON, when it fits (additive, 2026-09-13).
   *
   * The rule it replaces was an inequality: a phone got the SMALLEST row offered to it. That was
   * never really a judgement about quality — it meant "the one we are sure of", and it was right for
   * as long as exactly one row fitted. Once four do, the smallest is simply the weakest, and picking
   * it would hand a modern iPhone a 360M model because a 360M model is small.
   *
   * So the decision is written on the row instead. It is a PREFERENCE and not a gate: the marked row
   * still has to be offered on `browser-phone` and still has to fit the device's memory budget, and a
   * device it does not fit falls back to the old smallest-that-fits rule with nothing lost. At most
   * one row in a catalogue carries it, which a test pins.
   *
   * `true` and never `false`, as `hidden` and `phoneTrial` are.
   */
  phoneDefault?: true;
  /**
   * THE ROW A DEVICE THAT HAS NEVER CHOSEN STARTS ON WHEN THE BRAIN HAS WORK TO DO (additive,
   * 2026-09-17).
   *
   * `phoneDefault` answers "which of the rows a phone can hold"; this answers a different question,
   * and it is the one the onboarding interview asks: the first thing a new agent's brain is asked to
   * do is WRITE ITS OWN IDENTITY FILE, and a brain that cannot call a tool cannot do it. So the
   * first download on a computer is the row marked here rather than the smallest row that fits.
   *
   * It is a PREFERENCE, exactly as `phoneDefault` is: the marked row still has to call tools
   * natively, still has to be offered on the harness, still has to fit the device's memory and still
   * has to be runnable by its browser's engine. Where it is not, the caller falls back to the
   * smallest native row that is, and where there is none at all the app says so rather than handing
   * somebody a brain that will fail at the first step. At most one row in a catalogue carries it,
   * which a test pins.
   */
  agentDefault?: true;
}

/**
 * How far a download has got — TYPED, beside the free-form `detail` (contract revision 2026-09-10).
 *
 * WHY IT IS NOT JUST A NUMBER IN `detail`. The PWA was parsing a percentage out of an English
 * sentence with a regular expression, which means every provider's wording became load-bearing and
 * a rephrasing became a broken progress bar. Bytes are the honest unit for a two-gigabyte model, and
 * `percent` is derived rather than the only field, because a host that sends no `Content-Length`
 * knows how much has arrived and cannot know how much is left. `detail` stays as it was: it is the
 * sentence a person reads, and this is the number a bar draws.
 */
export interface ReadinessProgress {
  loadedBytes: number;
  /** What the host said it would be, when it said. */
  totalBytes?: number;
  /** 0…100, present only when it can be computed honestly. */
  percent?: number;
  /**
   * Which wait this is (additive, 2026-09-11). `download` is bytes arriving; `load` is the bytes in
   * hand and the runtime compiling them for the GPU — a wait with no byte count, which used to show
   * as a download stuck at 100 %. `paused` is a download that was stopped or cut off, with the bytes
   * so far kept on disk; it resumes with the next load. Absent means `download`, as every older
   * provider meant.
   */
  phase?: "download" | "load" | "paused";
}

export type Readiness =
  | { ready: true }
  | {
      ready: false;
      reason: "download" | "credential" | "offline" | "unsupported";
      detail?: string;
      /** Set while `reason` is `download` and the provider is actually fetching. */
      progress?: ReadinessProgress;
    };

export interface ModelProvider {
  /** Stable id for settings and the router: `local`, `sponsored`, `overblast`, `byok:<name>`. */
  readonly id: string;
  /** Cheap, no network beyond a cached catalog. */
  models(): Promise<ModelInfo[]>;
  chat(req: ChatRequest): Promise<ChatResponse>;
  stream(req: ChatRequest): AsyncIterable<ChatChunk>;
  /** What is missing to use it: nothing, a model download, a key, a sign-in, or offline. */
  readiness(): Promise<Readiness>;
  /**
   * Give the machine back what this provider is holding — a compiled WebGPU model, mostly (contract
   * revision 2026-09-10). OPTIONAL, because a provider that holds nothing has nothing to release, and
   * a caller must therefore always call it as `provider.unload?.()`. It is not "close": the provider
   * stays usable and the next request loads again.
   */
  unload?(): Promise<void>;
  abortLoad?(): void;
}
