/**
 * `publish_site`, the agent's half of `publish`, over the SAME door the shell builtin uses.
 *
 * The agent can already `serve ./dir` through `bash`, and every person it has ever shown a page that
 * way has asked the same next question: can I send this to somebody? This is that: one folder, one
 * signed PUT, and a URL under the operator's own site link that is still there tomorrow
 * (`src/registry/publish.ts` argues the whole of it).
 *
 * IT DOES NOT REMOVE ANYTHING. `publish --remove` exists in the shell, where a person is typing; a
 * tool that could take a site down is a tool that can take a site down because of a sentence in a
 * page it read. Taking the URL back is the operator's own hands.
 */
import type { Tool } from "@00/agent-runtime";
import { resolveInSandbox } from "@00/agent-runtime";
import type { PublishDoor } from "../power/shell.js";
import { displayPath } from "../registry/publish.js";

export const PUBLISH_TOOL_NAME = "publish_site";

export function publishSiteTool(door: PublishDoor): Tool {
  return {
    // See the box above: the question a person can actually answer is asked inside `run`.
    tier: "safe",
    schema: {
      name: PUBLISH_TOOL_NAME,
      description:
        "Publish a folder from your workspace at a lasting public URL under your operator's site link. " +
        "`serve` in bash answers only inside this browser tab and only while it is open; this outlives " +
        "both. Your operator is asked to confirm, once per site name, before anything leaves the " +
        "machine, and is told how many files and at which URL. Static files only (markup, styles, " +
        "scripts, pictures, fonts, data); anything named with a leading dot is never published. " +
        "Answers with the URL, which you may give to the person.",
      parameters: {
        type: "object",
        properties: {
          dir: { type: "string", description: "The folder to publish, relative to your workspace (e.g. projects/site)." },
          name: {
            type: "string",
            description:
              "The site's name in the URL: lower case letters, digits and dashes. Defaults to the folder's own name. " +
              "Publishing the same name again replaces what is there.",
          },
        },
        required: ["dir"],
      },
    },
    async run(args, ctx) {
      const raw = typeof args.dir === "string" ? args.dir.trim() : "";
      if (!raw) return { output: "publish_site needs the folder to publish, e.g. { dir: 'projects/site' }.", isError: true };
      let dir: string;
      try {
        // The sandbox guard the file tools use, so a path this tool takes is a path `read` would take.
        dir = resolveInSandbox(ctx.sandbox, raw);
      } catch (err) {
        return { output: err instanceof Error ? err.message : `${raw}: outside your workspace.`, isError: true };
      }
      const slug = typeof args.name === "string" && args.name.trim() ? args.name.trim() : undefined;
      const result = await door.publish({ fs: ctx.fs, dir, ...(slug ? { slug } : {}) });
      if (!result.ok) return { output: result.message, isError: true };
      return {
        output: result.url
          ? `${displayPath(dir)} is published at ${result.url}\n${result.message}`
          : result.message,
      };
    },
  };
}
