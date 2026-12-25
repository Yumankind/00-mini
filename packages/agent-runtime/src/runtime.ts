/**
 * THE LOOP: understand → inspect → plan → tool → observe → continue.
 *
 * It is a small re-implementation on purpose. Pi is Node and
 * does not run in a browser; the interesting behaviour lives in the TOOLS and in what the context
 * withholds, not in the loop, so the loop is kept boring and readable:
 *
 *   context → model → tool calls → permission → execute → observe → repeat, until a turn with no
 *   tool calls (a final answer), `maxSteps`, an abort, or an error.
 *
 * FOUR RULES THAT ARE DECISIONS, not incidents:
 *
 * TWO MORE, ADDED 2026-09-10 (gaps B11 and B16), and both are about the same instant — the first
 * token:
 *
 * 5. THE LOOP STREAMS. It calls `provider.stream()` and emits `agent_delta` per chunk, then ONE
 *    whole `agent_message` when the turn closes. `chat()` is used only by a provider that has no
 *    `stream` at all. A 10 tok/s local model used to show a blank pane for a minute and then a
 *    paragraph; the answer is now legible as it is written, which is the difference between "is
 *    this broken?" and "it is thinking".
 * 6. A DEAD CREDENTIAL FALLS THROUGH TO THE NEXT BRAIN — BEFORE THE FIRST TOKEN, NEVER AFTER. If a
 *    provider refuses with `credential` or `insufficient_credits` (`isSwitchable` in
 *    @00/agent-models) and nothing has been emitted, the loop walks to the next ready provider of
 *    the same class and emits `model_started` AGAIN, so the UI's chip is never lying about who is
 *    answering. Once a delta is out, an error is an error: half an answer from one model followed by
 *    a whole answer from another is not a fallback, it is a corrupted turn. (Same rule, same
 *    sentence, as the models router's own `stream`.)
 */
import { estimateTokens } from "./context.js";
import { isContextOverflow, isSwitchable, providerErrorFromThrow, type ChatMessage, type ChatResponse, type ImagePart, type ModelInfo, type ModelProvider, type ToolCall, type Usage } from "@00/agent-models";
import type { AgentFs } from "@00/agent-fs";
import type {
  AgentEvent,
  AgentRuntime,
  AgentRuntimeOptions,
  PermissionTier,
  RunOptions,
  RunResult,
  Tool,
  ToolContext,
} from "./api.js";
import { classifyCall } from "./brain-class.js";
import { ContextManager, type ContextManagerOptions } from "./context.js";
import { EventBus } from "./events.js";
import { ModelRouter } from "./model-router.js";
import { PermissionManager } from "./permissions.js";
import { SessionManager } from "./sessions.js";
import { ToolRegistry } from "./tool-registry.js";
import { redact, resolveSecretArgs } from "./secrets.js";
import { SeenFiles } from "./tools-fs.js";
import { onboardingState } from "./tools-onboarding.js";
import { SETUP_TOOL_NAMES, onDeviceBrain, setupTableOf } from "./setup-table.js";
import { MAX_OUTPUT_CHARS, capToolOutput } from "./truncate.js";

export const DEFAULT_MAX_STEPS = 40;
/**
 * THE ONLY TOOLS AN ON-DEVICE BRAIN GETS WHILE FIRST-RUN SETUP IS STILL PENDING — a cloud brain gets
 * its whole table from the first turn (2026-09-24). Who gets which, and why, is `setup-table.ts`.
 */
export const ONBOARDING_TOOL_NAMES: readonly string[] = SETUP_TOOL_NAMES;
/** Identical rounds of tool calls in a row that end a run as a loop (see the loop's fingerprint). */
export const LOOP_ROUNDS = 3;
/** The full agent's sandbox. The light agent's is its own thread folder, passed per run. */
export const DEFAULT_WORKSPACE = "workspace";

/**
 * ── THE CONTEXT BUDGET (2026-09-11) ────────────────────────────────────────────────────────────
 *
 * A model row may declare how wide its context is (`ModelInfo.contextTokens`). Nothing used to read
 * it, which was free while every brain was a cloud one and cost the product a day the moment the
 * default brain was a LiteRT row that asks for its KV cache AT LOAD: the system prompt alone was
 * wider than the whole cache, so every turn failed before the conversation started.
 *
 * The loop is the only place that knows both halves — the prompt it is about to build and the brain
 * that is about to read it — so the budget is derived here and handed to the ContextManager, which
 * knows what is safe to drop (context.ts, `TRIM_ORDER`).
 *
 * 45% TO THE SYSTEM PROMPT. The other 55% is the conversation, the tool results and the answer, and
 * those are the parts that GROW: a system prompt is the same size on turn 12 as on turn 1, while
 * the transcript behind it is not. A prompt allowed half the window leaves a ten-step run nowhere
 * to put its observations.
 */
export const DEFAULT_CONTEXT_TOKENS = 8192;
export const SYSTEM_PROMPT_SHARE = 0.45;

/**
 * How wide is this brain's context? The row that will answer, when it can be identified.
 *
 * A provider fixed to ONE model (both local brains) carries the id on `modelId`, and the router
 * names one in `<providerId>/<modelId>` spelling; either identifies the row exactly. When neither
 * does, the SMALLEST declared context in the catalogue is taken — if we cannot tell which row will
 * answer, the prompt has to fit the narrowest one that could. A catalogue that declares none at all
 * (every cloud peer in this package) gets the default, which is deliberately generous: those models
 * have the room, and an over-trimmed prompt on a 200k-token brain is a self-inflicted wound.
 */
export async function contextTokensOf(provider: ModelProvider, model?: string): Promise<number> {
  try {
    const rows = await provider.models();
    const loaded = (provider as { modelId?: unknown }).modelId;
    const named =
      (model ? rows.find((row) => row.id === model) : undefined) ??
      (typeof loaded === "string" ? rows.find((row) => row.id === loaded) : undefined);
    if (named) return named.contextTokens ?? DEFAULT_CONTEXT_TOKENS;
    const declared = rows.map((row) => row.contextTokens).filter((n): n is number => typeof n === "number" && n > 0);
    return declared.length ? Math.min(...declared) : DEFAULT_CONTEXT_TOKENS;
  } catch {
    // A catalogue that throws is a provider that cannot describe itself, not a reason to refuse to
    // build a prompt — the same "I do not know means yes" rule `providerOffersTools` states below.
    return DEFAULT_CONTEXT_TOKENS;
  }
}

/**
 * MAY THIS BRAIN BE ASKED FOR A ```00-ask FORM? (2026-09-24)
 *
 * The first-run interview is a form the Mini draws — when the brain can be trusted to write the
 * JSON. The line is `ModelInfo.local`: a cloud row (Overblast, a BYOK key, the sponsored pool, a Mac
 * brain) writes a strict JSON block reliably, and an on-device row (Granite, Gemma, SmolLM, Qwen,
 * Llama) is the one that gets a brace wrong, which leaves the person looking at a code block they
 * cannot answer. So those keep the conversational interview (prompt-text.ts, `buildOnboardingRule`).
 *
 * The row is identified the way `contextTokensOf` identifies it. When it cannot be, the answer is
 * `true` only if EVERY row the provider offers is a cloud one; a mixed or empty catalogue, or one
 * that throws, is `false` — the conversation works on every brain, the form does not.
 */
export async function askFormFor(provider: ModelProvider, model?: string): Promise<boolean> {
  try {
    const rows = await provider.models();
    const loaded = (provider as { modelId?: unknown }).modelId;
    const named =
      (model ? rows.find((row) => row.id === model) : undefined) ??
      (typeof loaded === "string" ? rows.find((row) => row.id === loaded) : undefined);
    if (named) return !named.local;
    return rows.length > 0 && rows.every((row) => !row.local);
  } catch {
    return false;
  }
}

/**
 * Everything the loop needs beyond the frozen `AgentRuntimeOptions`.
 *
 * It EXTENDS rather than edits `api.ts`: that file is the contract the PWA and the embed are written
 * against, and every field here has a default, so `createAgentRuntime(frozenOptions)` still compiles
 * and still runs.
 */
export interface RuntimeExtensions {
  /** Permission scope: the product origin, or the site an embed sits on. */
  origin?: string;
  /** Default sandbox when a run does not name one. */
  workspace?: string;
  /** Shared with the tool set so a NEW session resets the read-before-overwrite guard. */
  seenFiles?: SeenFiles;
  permissions?: PermissionManager;
  sessions?: SessionManager;
  /** Context knobs: shell label, secret names, the light agent's channel/from. */
  context?: Partial<Omit<ContextManagerOptions, "trust" | "sandbox" | "toolNames">>;
  maxToolOutputChars?: number;
  temperature?: number;
  maxTokens?: number;
  now?: () => Date;
}

export type AgentRuntimeOptionsExt = AgentRuntimeOptions & RuntimeExtensions;

/** The invariant a runtime is built on, checked wherever the list is set rather than where it is used. */
function nonEmpty(providers: ModelProvider[]): ModelProvider[] {
  if (!providers.length) throw new Error("a runtime needs at least one ModelProvider");
  return providers.slice();
}

/**
 * WHAT A BRAIN THAT BRINGS ITS OWN TOOLS IS TOLD — the sentence, and the line under the answer.
 *
 * `ModelInfo.supportsTools` has always been in the contract and the loop has always ignored it,
 * which cost nothing while every peer was a bare model: a model that cannot call a function simply
 * ignores the schemas, and the marked-prompt fallback of `@00/agent-models` picks up the local ones.
 * It stops being free the moment a peer is a WHOLE AGENT — the browser talking to the agent on the
 * person's own Mac (`RemoteBrainProvider`). That one has a shell, a filesystem and a git of its own,
 * on a machine this browser cannot see; handing it forty JSON schemas for tools that only exist here
 * invites it to call one, and the best case is that it wastes the turn describing a call nobody can
 * run. So a provider whose catalogue says `supportsTools: false` is asked WITHOUT them, and the
 * transcript says whose tools ran instead, because "it did not use my tools" is a thing a person
 * should be told rather than left to infer from a shell that never opened.
 */
export const OWN_TOOLS_FOOTER = "This brain ran its own tools; the tools in this browser were not offered to it.";

/**
 * Does this provider want our tool schemas? Yes unless its catalogue says otherwise, ALWAYS.
 *
 * The three "I do not know" answers — an empty catalogue, a `models()` that throws, a row with the
 * field absent — all mean YES, because that is what the loop did before this existed and a silent
 * loss of every tool is the worst way to be wrong. Only an explicit `supportsTools: false` on every
 * row it lists drops them.
 */
export async function providerOffersTools(provider: ModelProvider): Promise<boolean> {
  try {
    const rows = await provider.models();
    return rows.length === 0 || rows.some((row) => row.supportsTools !== false);
  } catch {
    return true;
  }
}

/** Tier order, so `tierFor` can raise a tool's tier for one call and never lower it. */
const TIER_ORDER: Record<PermissionTier, number> = { safe: 0, confirm: 1, "high-risk": 2 };
function strictest(a: PermissionTier, b: PermissionTier): PermissionTier {
  return TIER_ORDER[b] > TIER_ORDER[a] ? b : a;
}

function usageZero(): Usage {
  return { inputTokens: 0, outputTokens: 0 };
}

function addUsage(total: Usage, add?: Usage): Usage {
  if (!add) return total;
  const cost =
    add.costCents === undefined && total.costCents === undefined
      ? undefined
      : (total.costCents ?? 0) + (add.costCents ?? 0);
  return {
    inputTokens: total.inputTokens + add.inputTokens,
    outputTokens: total.outputTokens + add.outputTokens,
    ...(cost === undefined ? {} : { costCents: cost }),
  };
}

/** Two signals, one abort: the caller's per-run one and the runtime's `abort()`. */
function linkSignals(...signals: (AbortSignal | undefined)[]): { signal: AbortSignal; dispose(): void } {
  const controller = new AbortController();
  const live = signals.filter((s): s is AbortSignal => !!s);
  const onAbort = () => controller.abort();
  for (const s of live) {
    if (s.aborted) controller.abort();
    else s.addEventListener("abort", onAbort, { once: true });
  }
  return {
    signal: controller.signal,
    dispose() {
      for (const s of live) s.removeEventListener("abort", onAbort);
    },
  };
}

/**
 * Removes every turn between the system turn and the latest user turn, in place, and answers how
 * many went. The latest user turn and whatever followed it (tool results of this step) stay, so the
 * question being answered is never the thing dropped.
 */
export function dropOlderTurns(messages: ChatMessage[]): number {
  const start = messages[0]?.role === "system" ? 1 : 0;
  let lastUser = -1;
  for (let i = messages.length - 1; i >= start; i--) {
    if (messages[i]?.role === "user") {
      lastUser = i;
      break;
    }
  }
  if (lastUser <= start) return 0;
  const removed = lastUser - start;
  messages.splice(start, removed);
  return removed;
}

/** JSON with sorted keys, so two spellings of the same arguments fingerprint the same. */
function stableJson(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(stableJson).join(",")}]`;
  if (value && typeof value === "object") {
    const rec = value as Record<string, unknown>;
    return `{${Object.keys(rec).sort().map((k) => `${JSON.stringify(k)}:${stableJson(rec[k])}`).join(",")}}`;
  }
  return JSON.stringify(value) ?? "null";
}

export function createAgentRuntime(opts: AgentRuntimeOptionsExt): AgentRuntime {
  const fs: AgentFs = opts.fs;
  const bus = new EventBus();
  /**
   * The tools, swappable the same way the brains are (`setExtraTools`, contract revision
   * 2026-09-11): the host's base table from construction plus whatever the surface in front of the
   * person adds — the landing page's `page_*` tools, a preview's inspector. A run captures the
   * registry it started with, so a swap bites at the NEXT run and never mid-turn.
   */
  let registry = new ToolRegistry(opts.tools);
  /**
   * The brains, swappable (`setProviders`, contract revision 2026-09-10).
   *
   * A router is a wrapper around an ordered list and costs nothing to make, so one is built PER RUN
   * and a swap between runs is simply the next run seeing a different list. That is the whole
   * mechanism behind "a run in flight keeps the list it started with": there is no shared mutable
   * router for a live loop to notice changing underneath it.
   */
  let providers = nonEmpty(opts.providers);
  const origin = opts.origin ?? "local";
  const defaultWorkspace = opts.workspace ?? DEFAULT_WORKSPACE;
  const now = opts.now ?? (() => new Date());
  const permissions = opts.permissions ?? new PermissionManager(fs, { now: () => now().getTime() });
  const sessions =
    opts.sessions ?? new SessionManager(fs, { cwd: defaultWorkspace, now });
  const seenFiles = opts.seenFiles;
  const maxToolOutput = opts.maxToolOutputChars ?? MAX_OUTPUT_CHARS;

  /** The live run's abort handle; `abort()` between runs is a no-op rather than an error. */
  let running: AbortController | null = null;

  const emit = (event: AgentEvent) => bus.emit(event);

  async function runOne(run: RunOptions): Promise<RunResult> {
    const workspace = run.workspace ?? defaultWorkspace;
    const controller = new AbortController();
    running = controller;
    const linked = linkSignals(controller.signal, run.signal);
    const signal = linked.signal;

    const router = new ModelRouter(providers);
    /** This run's table, pinned: `setExtraTools` during the run changes the next one, not this one. */
    const tools = registry;
    /** One catalogue read per provider per run — the same budget the class question already has. */
    const toolsCache = new Map<string, Promise<boolean>>();
    const offersTools = (provider: ModelProvider): Promise<boolean> => {
      let pending = toolsCache.get(provider.id);
      if (!pending) {
        pending = providerOffersTools(provider);
        toolsCache.set(provider.id, pending);
      }
      return pending;
    };
    /**
     * One catalogue read per provider per run, shared by the questions asked of it — how wide the
     * context is (`contextTokensOf`), whether the interview may be a form (`askFormFor`), and whether
     * this brain gets the setup table (`onDeviceBrain`, below) — so the prompt costs the same single
     * read it cost before the second existed.
     * A read that throws is cached as thrown, and each question has its own answer for that.
     */
    const catalogueCache = new Map<string, Promise<ModelInfo[]>>();
    const catalogueView = (provider: ModelProvider): ModelProvider => {
      let pending = catalogueCache.get(provider.id);
      if (!pending) {
        pending = Promise.resolve().then(() => provider.models());
        // Handled by whoever awaits it; this only stops an unawaited rejection from being reported.
        pending.catch(() => undefined);
        catalogueCache.set(provider.id, pending);
      }
      const rows = pending;
      return { modelId: (provider as { modelId?: unknown }).modelId, models: () => rows } as unknown as ModelProvider;
    };
    const contextBudget = (provider: ModelProvider, model?: string): Promise<number> =>
      contextTokensOf(catalogueView(provider), model);
    const formFor = (provider: ModelProvider, model?: string): Promise<boolean> =>
      askFormFor(catalogueView(provider), model);
    const usage = { value: usageZero() };
    let steps = 0;
    let finalText = "";
    let stopped: RunResult["stopped"] = "final";
    /** Who answered last — the run's receipt (`RunResult.providerId`), never the model's context. */
    let answeredBy: { providerId: string; model?: string } | undefined;

    try {
      const resuming = !!run.sessionId;
      const sessionId = await sessions.open(run.sessionId);
      // A NEW session means a new "have you read it this session" book. Resuming keeps the old one,
      // which is what resuming means.
      if (!resuming) seenFiles?.clear();

      /**
       * THIS RUN'S TABLE, AND IT SHRINKS (2026-09-17). A tool marked `retiresOnSuccess` (api.ts)
       * leaves both lists the moment it succeeds, so the next step of the same run is not offered
       * the thing it has just finished doing.
       *
       * AND A RUN THAT HAS NOTHING LEFT FOR IT NEVER SEES IT AT ALL. "Not available in the next
       * turn" is the ruling, and a new run is a next turn: a conversation whose setup finished
       * yesterday would otherwise be handed `finish_onboarding` on every single turn forever, with
       * only the tool's own refusal between a weak brain and the circle again. So the same question
       * the system prompt asks (`onboardingState`, read off the workspace, forced either way by
       * `context.onboarding` exactly as the prompt is) decides the table too: no interview in front
       * of this run, no one-shot tool in it. The two answers are read from one place so they cannot
       * disagree, which is the state the report caught us in.
       *
       * The REGISTRY is untouched by either half. Retirement is this run's, and the next run asks
       * again from the disk.
       */
      const setupPending =
        opts.context?.onboarding ??
        (await onboardingState(fs, workspace, opts.context?.profilePath).catch(() => ({ pending: false }))).pending;
      const retired = new Set<string>(
        setupPending ? [] : tools.list().filter((t) => t.retiresOnSuccess).map((t) => t.schema.name),
      );
      let toolNames = (run.tools ? run.tools.filter((n) => tools.has(n)) : tools.names()).filter(
        (n) => !retired.has(n),
      );
      /**
       * AND WHILE SETUP IS PENDING, AN ON-DEVICE BRAIN IS OFFERED THE SETUP TABLE (2026-09-17,
       * narrowed to on-device brains 2026-09-24 — `setup-table.ts` has both measurements).
       *
       * Measured on mini.0-0.chat with Gemma 4 E2B: the first onboarding turn was handed about
       * thirty tool signatures in front of a 2B brain whose whole job that turn is to ask someone
       * their name, and a small model reads a long menu as an instruction to pick from it rather
       * than to talk. So that brain gets the file tools and the one call that ends setup.
       *
       * A CLOUD brain gets `toolNames` whole: it was the Opus run that refused real work because
       * its table had been cut to five tools. Which brain answers is only known per ATTEMPT (the
       * router walks candidates), so the table is chosen there (`offerFor` below), and `toolNames`
       * stays the run's full table. Everything comes back on the next run either way, because
       * `onboardingState` is read from the disk again and the answer is then "done".
       */
      let schemas = tools.schemas(toolNames);
      /** The table the LAST attempt was offered, so the prompt is rebuilt only when it changes. */
      let offeredKey: string | null = null;
      let offeredSchemas = schemas;
      const deviceCache = new Map<string, Promise<boolean>>();
      const offerFor = async (provider: ModelProvider, model?: string): Promise<void> => {
        let narrow = false;
        if (setupPending) {
          const key = `${provider.id}\u0000${model ?? ""}`;
          let pending = deviceCache.get(key);
          if (!pending) {
            // The same single catalogue read the prompt's two questions share (`catalogueView`).
            pending = onDeviceBrain(catalogueView(provider), model);
            deviceCache.set(key, pending);
          }
          narrow = await pending;
        }
        const names = setupTableOf(toolNames, narrow);
        const key = names.join("\u0000");
        if (key === offeredKey) return;
        offeredKey = key;
        offeredSchemas = names.length === toolNames.length ? schemas : tools.schemas(names);
        // The prompt's "Tools this session" line and every paragraph that reads `toolNames` must name
        // what THIS brain is offered; dropping the remembered budget makes `fitSystem` rebuild.
        context.setToolNames(names);
        systemBudget = null;
      };
      const context = new ContextManager(fs, {
        ...opts.context,
        trust: opts.trust,
        sandbox: workspace,
        toolNames,
        now,
      });

      const history = resuming ? await sessions.load(sessionId) : (run.history ?? []);
      await sessions.appendUser(run.prompt);
      const messages: ChatMessage[] = [
        { role: "system", content: "" },
        ...history,
        { role: "user", content: run.prompt },
      ];
      let systemBudget: string | null = null;
      const fitSystem = async (provider: ModelProvider, model?: string): Promise<void> => {
        const tokens = Math.floor((await contextBudget(provider, model)) * SYSTEM_PROMPT_SHARE);
        // The interview's SHAPE is the brain's answer too (`askFormFor`): a fallthrough from a cloud
        // brain to a local one rebuilds the prompt even when the two budgets happen to match.
        const askForm = await formFor(provider, model);
        const key = `${tokens}:${askForm}`;
        if (key === systemBudget) return;
        systemBudget = key;
        messages[0] = {
          role: "system",
          content: await context.system({
            tokens,
            askForm,
            onTrim: (info) => emit({ type: "context_trimmed", ...info }),
          }),
        };
      };

      const finish = (reason: RunResult["stopped"]): RunResult => {
        stopped = reason;
        return {
          sessionId,
          text: finalText,
          steps,
          usage: usage.value,
          stopped,
          ...(answeredBy ? { providerId: answeredBy.providerId, model: answeredBy.model } : {}),
        };
      };

      const maxSteps = run.maxSteps ?? DEFAULT_MAX_STEPS;
      /**
       * Loop detection (2026-09-11): the fingerprint of each step's tool calls, and how many steps in
       * a row it has held. A model that writes `remember` with the same note step after step is not
       * working, it is stuck, and `maxSteps` (40) is far too late to notice — the person watched it
       * fill its memory with the same line. Three identical rounds end the run by name.
       */
      let lastRound = "";
      let sameRounds = 0;
      while (steps < maxSteps) {
        if (signal.aborted) return finish("aborted");
        steps++;

        /**
         * The class is derived PER CALL, not per run. The two
         * facts the rule needs that only the loop holds are here: `step` counts the calls of THIS
         * run, and "did this follow a tool result" is read off the transcript rather than inferred
         * from the step number, so a resumed session cannot fool it. `run.brain` forces.
         */
        const wanted =
          run.brain && run.brain !== "auto"
            ? run.brain
            : classifyCall({
                step: steps,
                afterToolResult: messages[messages.length - 1]?.role === "tool",
                toolNames,
                promptChars: run.prompt.length,
                trust: opts.trust,
              });
        /**
         * Rule 6: walk the candidates, not one pick. `walk()` yields lazily, so a run where the
         * first brain answers costs exactly what `pick()` cost before this existed.
         */
        const walker = router.walk(run.model, wanted);
        let attempt = await walker.next();
        let response: ChatResponse | undefined;
        let provider: ModelProvider | undefined;
        let model: string | undefined;
        /** True when this attempt's brain brings its own tools and ours were withheld. */
        let ownTools = false;
        /** One history trim per step: a second overflow after it is the answer, not a loop. */
        let historyTrimmed = false;
        /**
         * Did ANY `agent_delta` go out this step — the question `emitted` answers for one attempt,
         * asked across all of them, because the consumer that accumulated those deltas is owed a
         * closing `agent_message` even when the parsed text turns out to be empty. See below.
         */
        let streamed = false;
        while (!attempt.done) {
          ({ provider, model } = attempt.value);
          answeredBy = { providerId: provider.id, model };
          emit({ type: "model_started", providerId: provider.id, model, brainClass: attempt.value.brainClass });
          // Which table this brain is offered (the setup table for an on-device brain while setup is
          // pending), before the prompt is fitted, because the prompt names the table.
          await offerFor(provider, model);
          // After `model_started`, so a `context_trimmed` is attributable to the brain that caused
          // it — a fallthrough to a narrower brain trims again, and the transcript shows which.
          await fitSystem(provider, model);
          /** Set the instant a token is emitted: after this, this turn belongs to this provider. */
          let emitted = false;
          ownTools = offeredSchemas.length > 0 && !(await offersTools(provider));
          try {
            response = await callModel(provider, {
              messages,
              tools: offeredSchemas.length && !ownTools ? offeredSchemas : undefined,
              model,
              signal,
              onDelta: (delta) => {
                emitted = true;
                streamed = true;
                emit({ type: "agent_delta", text: delta });
              },
            });
            break;
          } catch (err) {
            if (signal.aborted) return finish("aborted");
            if (!emitted && isSwitchable(err)) {
              const next = await walker.next();
              if (!next.done) {
                attempt = next;
                continue;
              }
            }
            /**
             * The window, not the brain, is the problem: drop the older turns of THIS conversation
             * (everything between the system turn and the latest user turn) and ask the same brain
             * once more. The event says so, the way the system-prompt trim does. A second overflow,
             * or nothing left to drop, surfaces the mapped sentence — never an engine trace.
             */
            if (!emitted && !historyTrimmed && isContextOverflow(err)) {
              const before = estimateTokens(JSON.stringify(messages));
              const removed = dropOlderTurns(messages);
              if (removed > 0) {
                historyTrimmed = true;
                emit({
                  type: "context_trimmed",
                  dropped: [`history (${removed} earlier turns)`],
                  budgetTokens: before,
                  usedTokens: estimateTokens(JSON.stringify(messages)),
                });
                continue;
              }
            }
            // A provider that forgot to map the engine's words gets them mapped here, so the
            // person reads the sentence and never the trace.
            const overflow = isContextOverflow(err);
            const said = overflow ? providerErrorFromThrow(provider.id, err).message : ((err as Error).message ?? String(err));
            emit({ type: "error", message: overflow ? said : `model failed: ${said}` });
            return finish("error");
          }
        }
        if (!response || !provider) {
          // `walk()` always yields at least one candidate, so this is unreachable; it is here so the
          // types below need no `!` and a future change to the router cannot silently skip a turn.
          emit({ type: "error", message: "model failed: no provider answered" });
          return finish("error");
        }
        usage.value = addUsage(usage.value, response.usage);
        // The provider's own footer wins — a far agent names itself better than this loop can — and
        // the generic sentence stands in when a tool-less brain gave none.
        const footer = response.footer ?? (ownTools ? OWN_TOOLS_FOOTER : undefined);
        emit({ type: "model_completed", providerId: provider.id, usage: response.usage, footer });

        const text = response.message.content ?? "";
        const calls = response.message.toolCalls ?? [];
        /**
         * ── THE BRAIN THAT SAID NOTHING (2026-09-17) ───────────────────────────────────────────
         *
         * No tool calls, and no text once the turn markers are cut off it: the model produced an
         * end-of-turn token and nothing else. Measured on mini.0-0.chat with Gemma 4 E2B on LiteRT
         * (the causes are fixed in templates.ts and prompt-text.ts this same round), and it is the
         * shape of a class of failures rather than one model's bug, so the loop answers it.
         *
         * NOTHING IS WRITTEN TO THE SESSION. An empty assistant turn in the history is not a record
         * of a bad answer, it is a POISON: the next prompt shows the model its own blank model turn,
         * and what a model does with an example is imitate it. Every turn after the first one failed
         * for that reason alone, and the conversation could not be rescued by rephrasing.
         *
         * The USER TURN STAYS, because it was said and because a retry is then one press away: the
         * person's message is already in the session, so asking again costs a keystroke.
         *
         * And the run ENDS AS AN ERROR rather than as an answer. An empty `agent_message` with
         * `final: true` means "replace your bubble with nothing", which is a silent chat and a
         * person with no idea whether anything happened. The sentence below says what happened and
         * what to do about it. The tool-call case below is untouched: there the empty text is not an
         * empty answer, it is a call the provider parsed out of it.
         */
        if (!calls.length && !text.trim()) {
          emit({
            type: "error",
            message: "The local brain answered nothing. Try again, rephrase, or pick a stronger brain.",
          });
          return finish("error");
        }
        await sessions.appendAssistant(text, calls, {
          providerId: provider.id,
          model,
          usage: response.usage,
          stopReason: calls.length ? "toolUse" : response.finishReason === "length" ? "length" : "stop",
        });
        messages.push({ role: "assistant", content: text, ...(calls.length ? { toolCalls: calls } : {}) });
        if (text) {
          finalText = text;
          // ONE whole message per assistant turn, AFTER its deltas and repeating them (contract
          // revision 2026-09-10): a consumer that accumulated deltas REPLACES its accumulation with
          // this text rather than appending it. That is what makes a re-render after a reconnect,
          // or a session replay, land on the same paragraph as the live one.
          emit({ type: "agent_message", text, final: true });
        } else if (streamed) {
          /**
           * THE EMPTY FINAL, and why it is emitted rather than skipped (QA 2026-09-11, B3).
           *
           * A local brain with no native function calling writes its call as JSON in the answer, and
           * the provider strips those objects out of the message it returns — so a turn whose WHOLE
           * text was the call parses to `""`. The deltas went out character by character while it
           * was typed, and a consumer that never hears the closing message keeps every one of them:
           * the person reads `{"tool_call": …}` in the bubble beside the activity card for the call
           * that actually ran.
           *
           * `""` is the same contract as any other final message — "replace your accumulation with
           * this" — and replacing it with nothing is exactly right. A consumer drops the bubble
           * (apps/infinite's `reduceEvent`); one that cannot leaves an empty one, which is still
           * better than the JSON. It is emitted ONLY when deltas were streamed, so a silent
           * tool-calling turn on a cloud brain adds no event that was not there before.
           */
          emit({ type: "agent_message", text: "", final: true });
        }
        if (!calls.length) return finish("final");

        const round = calls.map((c) => `${c.name}\u0000${stableJson(c.arguments)}`).sort().join("\n");
        sameRounds = round === lastRound ? sameRounds + 1 : 1;
        lastRound = round;
        if (sameRounds >= LOOP_ROUNDS) {
          const what = calls.length === 1 ? `\`${calls[0]!.name}\`` : `the same ${calls.length} tool calls`;
          emit({
            type: "error",
            message: `stopped: the model asked for ${what} with the same arguments ${LOOP_ROUNDS} times in a row — it is going in circles, not working. Try rephrasing, or pick a stronger brain.`,
          });
          return finish("loop");
        }

        // Rule 1: sequential, in emitted order.
        for (const call of calls) {
          if (signal.aborted) return finish("aborted");
          const result = await runToolCall(call, { workspace, sessionId, signal, tools, retired });
          if (!result.isError && tools.get(call.name)?.retiresOnSuccess) retired.add(call.name);
          // The SESSION FILE gets the text only: pi's transcript format has no place for bytes, and
          // a resumed session that re-sent a four-megabyte picture on every turn would be worse than
          // one that carries the caption and the path the picture came from (gap B10).
          await sessions.appendToolResult(call, result.output, result.isError);
          messages.push({
            role: "tool",
            content: result.output,
            toolCallId: call.id,
            name: call.name,
            ...(result.images ? { images: result.images } : {}),
          });
        }
        /**
         * A RETIRED TOOL LEAVES THE TABLE HERE, after its own result is in the transcript and before
         * the next model call is built. Two halves, and both are needed: the SCHEMAS, or the model is
         * still offered the call; and the PROMPT, because the paragraph that asked for it ("call
         * `finish_onboarding` exactly once") is what a small brain is obeying when it calls twice.
         *
         * The prompt is rebuilt by dropping the remembered budget: `fitSystem` skips the rebuild only
         * while the budget is unchanged, so clearing it makes the next step assemble the system turn
         * again, and `ContextManager.system()` re-reads the disk on every build, so the interview
         * that BOOTSTRAP.md was carrying is gone from that build without anyone telling it so.
         */
        if (toolNames.some((n) => retired.has(n))) {
          toolNames = toolNames.filter((n) => !retired.has(n));
          schemas = tools.schemas(toolNames);
          context.setToolNames(toolNames);
          systemBudget = null;
          offeredKey = null;
        }
      }
      return finish("max_steps");
    } finally {
      linked.dispose();
      if (running === controller) running = null;
    }
  }

  /**
   * ONE MODEL CALL, streamed when the provider can stream (rule 5).
   *
   * The assembly rule, stated because a stream can say the same thing twice: the TEXT is what the
   * deltas built when any arrived, and the closing `done` response's content only when none did (a
   * provider whose `stream` is a wrapper around `chat` yields no text chunk before its `done`). Tool
   * calls are taken from the stream for the same reason and fall back the same way. Everything else
   * — usage, footer, finishReason — comes from `done`, which is the only chunk that carries them.
   *
   * ONE EXCEPTION, AND IT IS THE PROMPT-TOOL FALLBACK (QA 2026-09-11, B3). When the closing response
   * carries TOOL CALLS, its content is not a repeat of the stream — it is the stream with the call
   * objects taken OUT of it. A local brain with no native function calling is told to answer with
   * `{"tool_call": …}`, streams that JSON character by character, and hands back the text without it
   * (`litert.ts`/`webllm.ts` both do); preferring the accumulated deltas there puts the JSON straight
   * back into the answer the person reads and the transcript the next turn is built from. So a
   * closing response WITH calls wins on content, and one without changes nothing.
   *
   * `stream` is REQUIRED by `ModelProvider`, and this still checks: a fake, a façade or a provider
   * written against an older copy of the interface is a real thing to meet, and falling back to
   * `chat()` costs one `typeof`.
   */
  async function callModel(
    provider: ModelProvider,
    req: {
      messages: ChatMessage[];
      tools?: ReturnType<ToolRegistry["schemas"]>;
      model?: string;
      signal: AbortSignal;
      onDelta(delta: string): void;
    },
  ): Promise<ChatResponse> {
    const request = {
      messages: req.messages,
      tools: req.tools,
      model: req.model,
      temperature: opts.temperature,
      maxTokens: opts.maxTokens,
      signal: req.signal,
    };
    if (typeof provider.stream !== "function") return provider.chat(request);

    let text = "";
    let sawText = false;
    const calls: ToolCall[] = [];
    let done: ChatResponse | undefined;
    for await (const chunk of provider.stream(request)) {
      if (chunk.type === "text") {
        if (!chunk.delta) continue;
        sawText = true;
        text += chunk.delta;
        req.onDelta(chunk.delta);
      } else if (chunk.type === "tool_call") {
        calls.push(chunk.call);
      } else {
        done = chunk.response;
      }
    }
    const toolCalls = calls.length ? calls : (done?.message.toolCalls ?? []);
    // See the exception in the header: a closing response that parsed calls out of its own text is
    // the one that knows which characters were the call.
    const parsed = done?.message.toolCalls?.length ? (done.message.content ?? "") : undefined;
    return {
      message: {
        role: "assistant",
        content: parsed ?? (sawText ? text : (done?.message.content ?? "")),
        ...(toolCalls.length ? { toolCalls } : {}),
      },
      usage: done?.usage,
      footer: done?.footer,
      finishReason: done?.finishReason ?? (toolCalls.length ? "tool_calls" : "stop"),
    };
  }

  async function runToolCall(
    call: ToolCall,
    ctx: { workspace: string; sessionId: string; signal: AbortSignal; tools: ToolRegistry; retired: ReadonlySet<string> },
  ): Promise<{ output: string; isError: boolean; images?: ImagePart[] }> {
    /**
     * ALREADY DONE, THIS RUN (api.ts, `retiresOnSuccess`). The name is off the schemas, so a model
     * that asks for it anyway is ignoring the table it was given, and the answer it needs is not a
     * lookup failure ("No tool named…", which reads as a spelling problem worth another go) but the
     * plain fact. Nothing runs and nobody is asked: a second confirmation dialog for a call that
     * would do nothing is the worst of both.
     */
    if (ctx.retired.has(call.name)) {
      const message = `\`${call.name}\` was already completed and is no longer available. Do not call it again. Answer the person now.`;
      emit({ type: "tool_failed", callId: call.id, name: call.name, error: message });
      return { output: message, isError: true };
    }
    const tool: Tool | undefined = ctx.tools.get(call.name);
    if (!tool) {
      const available = ctx.tools.names().filter((n) => !ctx.retired.has(n));
      const message = `No tool named "${call.name}". Available: ${available.join(", ")}`;
      emit({ type: "tool_failed", callId: call.id, name: call.name, error: message });
      return { output: message, isError: true };
    }
    const toolCtx: ToolContext = {
      fs,
      sandbox: ctx.workspace,
      signal: ctx.signal,
      emit,
      ...(opts.secrets ? { secrets: opts.secrets } : {}),
    };
    /**
     * The tier for THESE arguments, never lower than the tool's own (api.ts, `tierFor`). A
     * `tierFor` that throws is treated as "the declared tier", because a tool that cannot decide is
     * not thereby allowed to skip the question.
     */
    let tier: PermissionTier = tool.tier;
    if (tool.tierFor) {
      try {
        tier = strictest(tier, await tool.tierFor(call.arguments ?? {}, toolCtx));
      } catch {
        /* the declared tier stands */
      }
    }
    const scope = { tool: call.name, origin, workspace: ctx.workspace, sessionId: ctx.sessionId };
    const outcome = await permissions.decide(scope, tier, async () => {
      emit({ type: "permission_requested", callId: call.id, name: call.name, tier, args: call.arguments });
      return opts.askPermission({ name: call.name, tier, args: call.arguments });
    });
    if (tier !== "safe") {
      emit({ type: "permission_answered", callId: call.id, allowed: outcome.allowed, remember: outcome.remember });
    }
    if (!outcome.allowed) {
      // Rule 3: worded so the model reports the refusal rather than retrying it.
      const message = `Denied: the person did not allow ${call.name}. Do not retry it — tell them what you wanted to do and why.`;
      return { output: message, isError: true };
    }

    /**
     * `${secret:NAME}` is resolved HERE, between the permission and the run (secrets.ts).
     *
     * The event above and the session file carry the PLACEHOLDER — the person confirming the call
     * sees `${secret:STRIPE_KEY}`, not the key — and only `tool.run` sees the value. On the way back
     * `redact` puts every resolved value back to its placeholder, so a tool that echoes its own
     * arguments cannot smuggle the secret into the transcript.
     */
    emit({ type: "tool_started", callId: call.id, name: call.name, args: call.arguments });
    const started = now().getTime();
    const resolved = await resolveSecretArgs(call.arguments ?? {}, opts.secrets);
    if (resolved.error) {
      emit({ type: "tool_failed", callId: call.id, name: call.name, error: resolved.error });
      return { output: resolved.error, isError: true };
    }
    try {
      const result = await tool.run(resolved.args, toolCtx);
      const output = capToolOutput(redact(result.output ?? "", resolved.used), maxToolOutput);
      emit({ type: "tool_completed", callId: call.id, name: call.name, output, ms: now().getTime() - started });
      return { output, isError: result.isError === true, ...(result.images?.length ? { images: result.images } : {}) };
    } catch (err) {
      // Rule 2: the model sees what went wrong and gets another turn — with any secret value taken
      // back out of the message, since a thrown error loves to quote the argument that caused it.
      const message = redact((err as Error).message ?? String(err), resolved.used);
      emit({ type: "tool_failed", callId: call.id, name: call.name, error: message });
      return { output: `${call.name} failed: ${message}`, isError: true };
    }
  }

  return {
    run: runOne,
    setProviders(next) {
      // The invariant fails HERE rather than at the next run, so the caller who emptied the list is
      // the one who hears about it.
      providers = nonEmpty(next);
    },
    setExtraTools(extra) {
      // A duplicate name fails HERE, in the caller's stack, the same way an empty provider list does:
      // the base table is the host's and an extra tool may not shadow it.
      registry = new ToolRegistry([...opts.tools, ...extra]);
    },
    on: (listener) => bus.on(listener),
    async listSessions() {
      return sessions.list();
    },
    async loadSession(id) {
      return sessions.load(id);
    },
    abort() {
      running?.abort();
    },
  };
}
