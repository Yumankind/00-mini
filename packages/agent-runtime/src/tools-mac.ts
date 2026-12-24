/**
 * `mac_run`: THE COMMAND THAT ACTUALLY RUNS, on the computer the person paired with this browser.
 *
 * ── WHERE EACH HALF OF THE CONSENT LIVES ───────────────────────────────────────────────────────
 *
 * TWO gates, in two places, and neither substitutes for the other:
 *
 *   1. On the MAC: the `terminal` device grant, given once by the person sitting at the machine
 *      (the 00 app's device list, or `00d companion terminal <fp> on`) and revocable there. It says
 *      this browser may ASK. Without it the engine answers 403 and this tool is not even built.
 *   2. In the BROWSER: `bridge.askApproval`, before every single call, showing the Mac's name, the
 *      folder and the exact command. RUN ONCE ONLY: there is no "always" for this tool, because
 *      "always allow running commands on my computer" is not a thing a person can mean.
 *
 * ── WHY THE TOOL HOLDS ITS OWN APPROVAL, `tier: "safe"` NOTWITHSTANDING ────────────────────────
 *
 * ── ABSENT MEANS ABSENT ────────────────────────────────────────────────────────────────────────
 *
 * The host registers this tool only while a Mac is paired AND holds the grant (see the A5 finding in
 * `tools.ts`: a registered tool is a claim of ability that no description talks a model out of). The
 * prompt paragraph in `prompt-text.ts` says which of the two is missing and how to fix it, so the
 * agent can tell its person what to do rather than inventing a capability it does not have.
 */
import type { Tool } from "./api.js";

/** What one run answered with. The shapes the engine's `POST /api/companion/run` sends back. */
export interface MacRunResult {
  exitCode: number;
  stdout: string;
  stderr: string;
  /** Wall clock on the Mac, in milliseconds. */
  durationMs: number;
  /** True when the Mac killed it at the timeout rather than it ending by itself. */
  timedOut?: boolean;
  /** Which folder it actually started in, relative to that agent's workspace (`.` is the root). */
  cwd?: string;
  /** Either stream, when the Mac cut it. */
  truncated?: { stdout?: boolean; stderr?: boolean };
}

/** What the person is shown before anything runs. Every field is a fact they need to answer. */
export interface MacRunRequest {
  /** The computer, as it calls itself: the hostname the companion probe answered with. */
  mac: string;
  /** The agent whose workspace the command lands in, by name, when the Mac named one. */
  agent?: string;
  /** Workspace-relative, `.` for the workspace root. */
  cwd: string;
  command: string;
  timeoutMs: number;
}

/**
 * THE APP'S HALF. No Vue, no fetch, no companion store in these types: a test hands a fake and the
 * tool is exercised whole, and the package stays buildable with no app: the same wall
 * `tools-comms.ts` keeps against a worker and `tools-git.ts` against a companion.
 */
export interface MacRunBridge {
  /** The paired Mac's name, or null when there is no longer one (the grant went while a run waited). */
  mac(): string | null;
  /** Ask the person. True is a yes and NOTHING else is. */
  askApproval(request: MacRunRequest): Promise<boolean>;
  /** The signed call to the engine's run door. Only ever after a yes. */
  run(input: { command: string; cwd?: string; timeoutMs?: number }): Promise<MacRunResult>;
}

/** The name, once: the app, the prompt and the shell builtin all have to agree on it. */
export const MAC_RUN_TOOL = "mac_run";

/** The answer a no gets. One word, so the agent does not read it as something to route around. */
export const MAC_RUN_DECLINED = "declined";

/** The sentence when the Mac went away between the model asking and the person answering. */
export const MAC_RUN_NO_MAC = "No Mac is connected to this browser right now, so nothing ran.";

/** Per stream, in characters, in the tool's ANSWER. The Mac caps far harder; this is the model's
 *  share of one result, and a build log that filled the window would cost the rest of the turn. */
export const MAC_RUN_MAX_STREAM = 6_000;

/** Seconds in, milliseconds on the wire: the schema speaks the unit every other shell tool speaks. */
export const MAC_RUN_DEFAULT_TIMEOUT_SEC = 120;
export const MAC_RUN_MAX_TIMEOUT_SEC = 600;

function str(value: unknown): string {
  return typeof value === "string" ? value.trim() : "";
}

/** The timeout in ms for the wire, from a `timeout` in seconds, clamped the way the engine clamps. */
export function macRunTimeoutMs(asked: unknown): number {
  const wanted = typeof asked === "number" && Number.isFinite(asked) ? Math.trunc(asked) : NaN;
  if (!Number.isFinite(wanted)) return MAC_RUN_DEFAULT_TIMEOUT_SEC * 1000;
  return Math.min(Math.max(wanted, 1), MAC_RUN_MAX_TIMEOUT_SEC) * 1000;
}

/** One stream as the model reads it: cut, and told when it was cut and by whom. */
function stream(name: "stdout" | "stderr", text: string, cutByMac: boolean | undefined): string {
  const raw = String(text ?? "");
  const cut = raw.length > MAC_RUN_MAX_STREAM;
  const shown = cut ? raw.slice(0, MAC_RUN_MAX_STREAM) : raw;
  if (!shown && !cutByMac) return `${name}: (empty)`;
  const note = cut || cutByMac ? ` (cut: ask for less, or write it to a file on the Mac and read that)` : "";
  return `${name}${note}:\n${shown}`;
}

/**
 * The result as ONE piece of text, in the order a person reads a terminal: what it was, where it
 * ran, what it said, how it ended. `isError` follows the exit code, so a failing build is reported
 * as a failing build rather than as a successful tool call with bad news inside it.
 */
export function formatMacRun(request: MacRunRequest, result: MacRunResult): string {
  const seconds = (result.durationMs / 1000).toFixed(1);
  const head =
    `$ ${request.command}` +
    `\n(on ${request.mac}${request.agent ? ` · ${request.agent}` : ""} · ${result.cwd ?? request.cwd} · ${seconds}s)`;
  const tail = result.timedOut
    ? `\nexit ${result.exitCode}: the Mac stopped it at ${Math.round(request.timeoutMs / 1000)}s. It may still have left things half done.`
    : `\nexit ${result.exitCode}`;
  return [
    head,
    stream("stdout", result.stdout, result.truncated?.stdout),
    stream("stderr", result.stderr, result.truncated?.stderr),
    tail.trim(),
  ].join("\n\n");
}

/**
 * `mac_run`: one command, one approval, one result.
 *
 * `tier: "safe"` is not a slip: see the header. The question that gates this tool is the one below,
 * asked by the tool itself with the facts that make it answerable.
 */
export function macRunTool(bridge: MacRunBridge): Tool {
  return {
    tier: "safe",
    schema: {
      name: MAC_RUN_TOOL,
      description:
        "Run one shell command on the Mac this browser is connected to, and bring back its output. " +
        "THE PERSON CONFIRMS EVERY CALL: they are shown the computer, the folder and your exact " +
        "command, and only their yes runs it: say a command is waiting on them, never that you ran " +
        "one. It runs in that Mac's agent workspace (cwd is relative to it, a folder under it is " +
        "fine, outside it is refused), with that machine's real tools: node, python, git, brew, " +
        "whatever is installed there. Use it for what this tab cannot do - native builds, a real " +
        "test suite, anything that needs their filesystem - and use your own browser shell for work " +
        "in this workspace. Answers the exit code and both streams; a non-zero exit is the command's " +
        "answer, not a reason to retry it another way.",
      parameters: {
        type: "object",
        properties: {
          command: { type: "string", description: "The shell command, exactly as it would be typed." },
          cwd: {
            type: "string",
            description: "Folder on the Mac, relative to that agent's workspace (e.g. projects/site). Absent = the workspace root.",
          },
          timeout: {
            type: "number",
            description: `Seconds to allow, 1..${MAC_RUN_MAX_TIMEOUT_SEC}. ${MAC_RUN_DEFAULT_TIMEOUT_SEC} by default.`,
          },
        },
        required: ["command"],
      },
    },
    async run(args, ctx) {
      const command = str(args.command);
      if (!command) return { output: "mac_run needs a command.", isError: true };
      const mac = bridge.mac();
      if (!mac) return { output: MAC_RUN_NO_MAC, isError: true };
      const cwd = str(args.cwd);
      const timeoutMs = macRunTimeoutMs(args.timeout);
      const request: MacRunRequest = { mac, cwd: cwd || ".", command, timeoutMs };
      const allowed = await bridge.askApproval(request);
      if (!allowed) {
        return { output: `${MAC_RUN_DECLINED}: they said no, and nothing ran on ${mac}.`, isError: true };
      }
      // The event the transcript and the terminal both draw a running command from. Emitted AFTER the
      // yes, because a line saying a command started is a lie until somebody has agreed to start it.
      ctx.emit({ type: "command_started", command });
      try {
        const result = await bridge.run({ command, ...(cwd ? { cwd } : {}), timeoutMs });
        ctx.emit({ type: "command_completed", command, exitCode: result.exitCode });
        return { output: formatMacRun(request, result), isError: result.exitCode !== 0 };
      } catch (err) {
        ctx.emit({ type: "command_completed", command, exitCode: -1 });
        // The engine's own sentence, verbatim: it names the grant, the folder or the machine, and
        // rewriting it into a house phrase would throw away the only actionable thing in it.
        return { output: `${mac} refused that: ${err instanceof Error ? err.message : String(err)}`, isError: true };
      }
    },
  };
}
