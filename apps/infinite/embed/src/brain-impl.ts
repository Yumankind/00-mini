/**
 * The optional brain, for real — the `@00/agent-runtime` loop, in the module that is fetched only
 * when somebody asks for a brain.
 *
 * THIS FILE IS NOT IN `e.js` AND MUST NEVER BE. It is reachable only through `brain.ts`'s seam,
 * which loads `m/brain.js` over a URL; the split is what keeps the runtime, agent-fs and the two
 * WebGPU providers out of the script every page load fetches. `embed/src/entries/brain.ts` is the
 * module's entry and bundles this together with `model-entry.ts`.
 *
 */

// `/light`, never the package index: the index re-exports the owned agent's whole tool set, and this
// module is the embed's brain (`@00/agent-runtime/src/light.ts`; test/embed/runtime-import-graph.test.ts).
import { createAgentRuntime, lightTools } from "@00/agent-runtime/light";
import type { ChatMessage, RunResult, Tool } from "@00/agent-runtime/light";
import { MemoryFs } from "@00/agent-fs";
import type { Brain, BrainOptions } from "./brain.js";
import { DEFAULT_CAPABILITIES, type SiteCapabilities, type SiteConfig } from "./site-config.js";
import { allowRuntimeTool, threadFolderOpen } from "./tools/index.js";
import { allowEmbedTools } from "./tools/allowlist.js";
import { withPageFill } from "./tools/page-fill.js";
import type { PageBridge } from "./page/bridge.js";
import { continuation } from "./panel/resume.js";
import { HISTORY_CHARS, HISTORY_CHARS_LOCAL, historyOf } from "./history.js";
import { REPORT_TOOL, reportLine, reportTools } from "./report/meet.js";
import { askWorkspaceCall, isWorkspaceConfirmTool } from "./overblast/confirm.js";
import type { WorkspaceTool } from "./overblast/tools.js";
import { currentLanguage } from "../../src/i18n/i18n.js";
import { brainPreamble, dataBlock, fallbackAnswer, frameDataTools, guardEvents, answerLeaks, newBrainSecurity } from "./brain-guard.js";

/**
 * THE RUNTIME'S OWN TOOLS, under the owner's answer.
 *
 * `lightTools()` is the read-only allowlist of @00/agent-runtime — today `read`, `ls`, `grep`,
 * `find`, `read_public` over the light agent's thread folder, and whatever that list grows into.
 * On an embed the whole thread folder is a capability the site's owner has to grant: with
 * `documents` off — the default — the brain gets the site tools and NOTHING else, so there is no
 * `write`, no `edit`, no `remember`, and no prompt paragraph naming one.
 *
 * Filtered by NAME through `allowRuntimeTool`, so a tool added to `lightTools()` later is gated by
 * the answer the owner already gave rather than arriving ungated. A name the site table already
 * uses (`read_public` is in both) stays the SITE's: two tools of one name is a table a model cannot
 * address.
 */
export function runtimeToolsFor(capabilities: SiteCapabilities, siteTools: Tool[]): Tool[] {
  if (!threadFolderOpen(capabilities)) return [];
  const taken = new Set(siteTools.map((t) => t.schema.name));
  return lightTools().filter((t) => !taken.has(t.schema.name) && allowRuntimeTool(t.schema.name, capabilities));
}

/**
 * Everything the embed's model may be handed, through the one allow-list. Exported for its test.
 *
 * `page_fill` joins the site tools here, and only here, when the owner turned `tools.fill` on
 * (`tools/page-fill.ts::withPageFill`): every model turn runs in this module, so the tool never has to
 * be in `e.js` at all.
 */
export function embedToolTable(
  capabilities: SiteCapabilities,
  tools: Tool[],
  page?: PageBridge,
  config?: Pick<SiteConfig, "tools">,
): Tool[] {
  const site = withPageFill(tools, page, capabilities, config);
  return allowEmbedTools([...site, ...runtimeToolsFor(capabilities, site)]);
}

export function createBrain(opts: BrainOptions): Brain {
  // THE PROMPT, HARDENED (`brain-guard.ts`, 2026-09-28): one boundary and one canary for this brain's
  // life, the confidentiality rules in front of the loader's context, page-text tools answering inside
  // DATA blocks, and every answer checked for the canary before the visitor is left looking at it.
  const sec = newBrainSecurity();
  // The page's text in the context (the site map, the title, the journey, the pointed element) is wrapped
  // here, in the lazy module, so `e.js` carries neither the boundary nor the cleaning.
  // …and, when a problem report can be made on this page, the one line that says so (`report/meet.ts`), after
  // the loader's context: it is not page text, and `e.js` has no bytes for it.
  const withRules = (): string => {
    const report = reportLine();
    return `${brainPreamble(sec)}\n\n${opts.systemContext((label, text) => dataBlock(sec, label, text))}${report ? `\n${report}` : ""}`;
  };

  // Mutable, and read on every run: the runtime spreads `opts.context` per run, so the site map the
  // agent sees is the one the crawl has reached by then, not the one it had when the panel opened.
  const context: { extra: string; light: { channel: string; from: string } } = {
    extra: withRules(),
    light: { channel: "this website", from: "a visitor to this website" },
  };

  const capabilities = opts.capabilities ?? DEFAULT_CAPABILITIES;

  // Held rather than inlined: "clear memory" empties it (`embed/src/clear.ts`), and the runtime
  // binds `opts.fs` once at construction, so the same object has to be reachable from here.
  const fs = new MemoryFs();

  const runtime = createAgentRuntime({
    // In memory: nothing the light agent writes on somebody else's website survives the tab.
    fs,
    providers: [opts.provider],
    // THE ALLOW-LIST, LAST (tools/allowlist.ts): the site table, the light table and the worker's
    // workspace tools meet here, and a name that is not on the list never reaches the model.
    tools: frameDataTools(embedToolTable(capabilities, opts.tools, opts.page, opts.config), sec),
    // `report_problem` asks with its own card and files nothing without the visitor's Send (`report/tool.ts`),
    // so the runtime's question for it is answered here. The workspace tools that file something (`create_todo`,
    // `edit_task`) are asked HERE, on the panel's confirm with what is about to be filed (`overblast/confirm.ts`):
    // the loader's `askPermission` is `registry/send.ts`'s, which answers for `send_to_owner` alone, and denied
    // them on every call until 2026-10-15. Every other name goes to the loader as before.
    askPermission: (req) =>
      req.name === REPORT_TOOL
        ? Promise.resolve({ allowed: true })
        : isWorkspaceConfirmTool(req.name)
          ? askWorkspaceCall(req, opts.confirm, currentLanguage() ?? undefined, (opts.tools.find((tool) => tool.schema.name === req.name) as WorkspaceTool | undefined)?.about)
          : opts.askPermission(req),
    trust: "light",
    origin: opts.origin,
    /** The light agent's sandbox is its own thread folder, never a workspace. */
    workspace: "threads/embed",
    context,
  });
  runtime.on(guardEvents((event) => opts.onEvent(event), sec));

  /**
   * THE PAGE'S OWN TOOLS, READ BEFORE EVERY RUN (2026-10-15): `report_problem` exists only while a report can
   * be made here (`report/meet.ts`), and that can change after this brain was built (the feedback library
   * announcing itself, a "forget me"). Through the same allow-list as everything else; `setExtraTools`
   * replaces the previous extras, and a run in flight keeps the table it started with.
   */
  const syncPageTools = (): void => {
    runtime.setExtraTools(frameDataTools(allowEmbedTools(reportTools()), sec));
  };

  /** The conversation so far, as the panel shows it (`history.ts`): the runtime starts a new session every run. */
  const remembered = async (): Promise<ChatMessage[]> => {
    const rows = opts.history?.();
    if (!rows?.length) return [];
    const local = await Promise.resolve(opts.provider.models()).then((m) => m.some((row) => row.local), () => true);
    return historyOf(rows, local ? HISTORY_CHARS_LOCAL : HISTORY_CHARS);
  };

  const run = async (prompt: string, history: ChatMessage[], signal?: AbortSignal): Promise<RunResult> => {
    syncPageTools();
    context.extra = withRules();
    const result = await runtime.run({ prompt, history, ...(signal ? { signal } : {}) });
    // The receipt says what the visitor was shown: the fallback, when the answer leaked.
    return answerLeaks(result.text, sec) ? { ...result, text: fallbackAnswer() } : result;
  };
  const ask: Brain["ask"] = async (prompt, signal) => run(prompt, await remembered(), signal);

  return {
    async readiness() {
      try {
        const r = await opts.provider.readiness();
        return r.ready ? { ready: true } : { ready: false, reason: r.reason, ...(r.detail ? { detail: r.detail } : {}) };
      } catch (err) {
        return { ready: false, reason: "unsupported", detail: String(err) };
      }
    },
    ask,
    // The continuation carries the conversation in its own words (`recap`), so it is given no history as well.
    resume: (question, path, recap, moved) => run(continuation(question, path, recap, moved), []),
    abort: () => runtime.abort(),
    /**
     * Empty the thread folder — the sessions this brain wrote, and anything `documents`/`memory`
     * put there. Every top-level entry rather than one named folder, because which folders the
     * runtime writes (sessions, permissions, the sandbox) is its business and not this file's.
     */
    async forget() {
      runtime.abort();
      try {
        for (const entry of await fs.readdir("")) await fs.remove(entry.name);
      } catch {
        /* nothing to empty is the same outcome as an emptied folder */
      }
    },
  };
}

/**
 * A thread-scoped, in-memory filesystem — the real one, for the runtime's own turns.
 *
 * The PANEL does not use this: it runs tools outside a model turn and has `tools/scratch-fs.ts`,
 * forty lines of Map, because importing agent-fs for it would put the whole package back in `e.js`.
 */
export function threadFs(): MemoryFs {
  return new MemoryFs();
}
