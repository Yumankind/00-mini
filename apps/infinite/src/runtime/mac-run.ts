/**
 * `mac_run`'s APP HALF: the wire, the person, and the one switch that decides the tool exists.
 *
 * `packages/agent-runtime/src/tools-mac.ts` declares the tool over a `MacRunBridge` and knows nothing
 * else: not the companion store, not the signing, not how a person is asked anything. This file is
 * that bridge, and it is three small functions over doors that already exist: `state/companion.ts`
 * for "is there a computer and may we ask it", `companionRun` for the signed POST, and
 * `state/approvals.ts` for the question.
 *
 * ── THE TOOL EXISTS ONLY WHILE BOTH SWITCHES ARE ON ────────────────────────────────────────────
 *
 * A Mac is paired AND that grant carries `terminal`: one fact, `companionCanRun`, computed from the
 * scope list the engine puts in its `/me` answer, which the companion store already polls. So a grant
 * revoked on the Mac takes the tool away on the next poll, and a grant given while the tab is open
 * brings it on the next turn, with nothing to keep in step.
 *
 * AND ABSENT MEANS ABSENT (the A5 finding, `packages/agent-runtime/src/tools.ts`): a registered tool
 * is a claim of ability, and no description talks a model out of using a tool it can see. An agent
 * holding `mac_run` with no computer behind it would tell its owner it had run their build.
 * `buildFullRules` says which of the two switches is off, so the agent can say what to turn on.
 *
 * ── ONE ROAD, ONE DIALOG ───────────────────────────────────────────────────────────────────────
 *
 * The tool and the shell's `mac` builtin are two ways of composing the same command, and they share
 * everything below the composing: the same approval through the same queue, the same signed call.
 * There is deliberately no function here that runs something without asking.
 */
import { watch } from "vue";
import {
  MAC_RUN_TOOL,
  macRunTool,
  type MacRunBridge,
  type MacRunResult,
  type Tool,
} from "@00/agent-runtime";
import { askOnce } from "../state/approvals.js";
import {
  companionAgents,
  companionCanRun,
  companionName,
  companionRun,
} from "../state/companion.js";
import { setExtraToolSource } from "./extra-tools.js";
import type { ExecResult, MacRunner } from "../power/shell.js";

/** The computer's name when a command may go to it, and null when one may not. */
function macNow(): string | null {
  return companionCanRun.value ? companionName.value : null;
}

/**
 * THE QUESTION, and the only thing that runs anything.
 *
 * `askOnce` (state/approvals.ts) is the same queue the loop's own permissions use, so a command
 * proposed while a `write` is already waiting lines up behind it rather than replacing the dialog
 * under the person's finger, and a closing tab answers it (`refuseAll`). It draws NO "always"
 * button, which is the point: there is no such thing as always running commands on somebody's
 * computer, and the Mac-side `terminal` grant is where "yes, in general" is already said.
 *
 * What they READ is what makes the question answerable: which computer, whose workspace, which
 * folder, and the command word for word.
 */
function askToRun(request: { mac: string; agent?: string; cwd: string; command: string }): Promise<boolean> {
  const agent = request.agent || companionAgents.value[0]?.name || "";
  return askOnce({
    name: MAC_RUN_TOOL,
    args: {
      computer: request.mac,
      ...(agent ? { workspace: agent } : {}),
      folder: request.cwd,
      command: request.command,
    },
  });
}

/** The bridge the tool is built over. Every call is the companion store's own. */
export function createMacRunBridge(): MacRunBridge {
  return {
    mac: macNow,
    askApproval: (request) => askToRun(request),
    async run(input): Promise<MacRunResult> {
      const answer = await companionRun(input);
      return {
        exitCode: answer.exitCode,
        stdout: answer.stdout,
        stderr: answer.stderr,
        durationMs: answer.durationMs,
        timedOut: answer.timedOut,
        cwd: answer.cwd,
        truncated: answer.truncated,
      };
    },
  };
}

/** The tool, built over a bridge. Exported for the test that checks what the switch hands over. */
export function buildMacRunTool(bridge: MacRunBridge = createMacRunBridge()): Tool {
  return macRunTool(bridge);
}

/**
 * Keep the agent's table in step with the grant, for the life of the app.
 *
 * Returns the watcher's stop function, which only a test calls: a paired computer is a standing
 * capability, not a pane's.
 */
export function installMacRunTool(runtime: unknown, bridge: MacRunBridge = createMacRunBridge()): () => void {
  const host = runtime as { setExtraTools?: (tools: Tool[]) => unknown } | null;
  if (!host || typeof host.setExtraTools !== "function") return () => {};
  const tool = macRunTool(bridge);
  return watch(companionCanRun, (can) => setExtraToolSource(runtime, "mac", can ? [tool] : []), { immediate: true });
}

/**
 * THE SHELL'S HALF of the same road: `mac <command…>` in the terminal and in the agent's own `bash`.
 *
 * It exists because the agent writes shell lines by habit, and because a person watching the terminal
 * should be able to do what the agent can do. The approval is the SAME one the tool raises (the same
 * function, the same queue), and the streams come back as a shell's three fields so a `mac` line
 * pipes and redirects locally like any other command.
 */
export function macShellRunner(bridge: MacRunBridge = createMacRunBridge()): MacRunner {
  return {
    mac: () => bridge.mac(),
    async run(command, opts): Promise<ExecResult> {
      const mac = bridge.mac();
      if (!mac) return { stdout: "", stderr: `mac: nothing is connected, nothing ran\n`, exitCode: 127 };
      const cwd = opts.cwd?.trim() || ".";
      const timeoutMs = (opts.timeoutSec ?? 120) * 1000;
      const allowed = await bridge.askApproval({ mac, cwd, command, timeoutMs });
      if (!allowed) return { stdout: "", stderr: `mac: declined, nothing ran on ${mac}\n`, exitCode: 1 };
      try {
        const result = await bridge.run({ command, ...(opts.cwd ? { cwd: opts.cwd } : {}), timeoutMs });
        // The Mac's own cut, said in the stream it happened to: the person is reading a terminal, and
        // output that simply stops is output they will trust as complete.
        const stdout = result.truncated?.stdout ? `${result.stdout}\nmac: …output cut by the Mac\n` : result.stdout;
        const stderr = result.truncated?.stderr ? `${result.stderr}\nmac: …output cut by the Mac\n` : result.stderr;
        const timedOut = result.timedOut ? `mac: stopped at the timeout on ${mac}\n` : "";
        return { stdout, stderr: `${stderr}${timedOut}`, exitCode: result.exitCode };
      } catch (err) {
        // The engine's sentence, verbatim: it names the grant, the folder or the machine.
        return { stdout: "", stderr: `mac: ${err instanceof Error ? err.message : String(err)}\n`, exitCode: 1 };
      }
    },
  };
}
