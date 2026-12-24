/**
 * `bundle <entry> -o <out.js>` — esbuild, in the tab, over the agent's own filesystem.
 *
 * WHY THE SHELL HAS THIS AT ALL. `node` runs a script and `npm install` fetches packages, so an
 * agent in the Mini can write a TypeScript project — and then had no way to turn it into something a
 * browser loads. The honest end of that road was `tsc: this browser has no Node`, which is true and
 * useless: esbuild's wasm has been in this app since the day `node` learned to run a `.ts` file, and
 * an agent that went looking would have found it and wired up its own. A builtin is the same
 * capability with a name, a refusal that stays inside the workspace, and a line in `help`.
 *
 * WHICH ESBUILD, AND WHY NOT THE ONE IN THE WORKSPACE. The app's own copy, pinned by
 * `@00/agent-node`'s dependency and served same-origin from `/esbuild/<version>/esbuild.wasm` (the
 * `esbuildWasm` plugin in vite.config.ts). Three reasons, in order:
 *
 *   1. esbuild's JS half REFUSES a wasm binary whose version differs from its own. The JS half here
 *      is the one already in this bundle, so the wasm has to be its twin — a copy an `npm install`
 *      happened to put in `workspace/node_modules` is whatever version that project asked for, and
 *      pairing the two would fail at instantiation rather than at the fetch.
 *   2. This page is cross-origin isolated (COOP+COEP), under which a CDN copy cannot load at all.
 *      Same-origin is not a preference here; it is the only road.
 *   3. The bytes are already shipped and already cached by the service worker, so `bundle` costs no
 *      download that `node app.ts` has not already paid for.
 *
 * So there is no CDN fallback and no new dependency in this app's package.json: one esbuild, one
 * version, fetched at most once per tab (`@00/agent-node`'s own `initialize` singleton, reached
 * through `startEsbuild`).
 *
 * THE FILESYSTEM IS A PLUGIN, and it has to be: esbuild in a browser has no filesystem of its own,
 * so every resolve and every load comes back to this module — which means the sandbox is enforced in
 * exactly one place (`resolveInSandbox`, the same guard the tools and the shell share). A `bundle`
 * of a file above the workspace does not read it; nor does an `import "../../../vault.json"` three
 * files deep, because every hop goes through the same function.
 *
 * RESOLUTION IS NODE'S, WRITTEN OUT AGAIN — the small half. `@00/agent-node`'s `loader/resolve.ts`
 * is the full algorithm and it is SYNCHRONOUS (it is fed by a snapshot or a shared-memory channel),
 * while an esbuild plugin is async over `AgentFs`. Rather than snapshot a `node_modules` to reuse it,
 * this reads the real folder: relative and absolute requests, the extension ladder, `index.*`,
 * `package.json`'s `browser`/`module`/`main`, and the `node_modules` walk up to the workspace root.
 * NOT: `exports` maps with conditions, `imports` (`#internal`), or `browser` as a map. A package
 * that needs one of those says so in esbuild's own error, which is better than this module guessing.
 */
import type { AgentFs } from "@00/agent-fs";
import { PathEscapeError, resolveInSandbox } from "@00/agent-runtime";
import { startEsbuild, type EsbuildApi, type EsbuildMessage } from "@00/agent-node";

/** Where the workspace is rooted for everything here, as in `js-runner.ts`. */
const ROOT = "workspace";

/** The order Node tries, minus the ones esbuild cannot load without a plugin of their own. */
const EXTENSIONS = [".ts", ".tsx", ".js", ".jsx", ".mjs", ".cjs", ".json"];

/** TypeScript's ESM rewrite: `./x.js` may be `./x.ts`. Node does it, esbuild does it, so does this. */
const REWRITES: Record<string, string[]> = {
  ".js": [".ts", ".tsx"],
  ".mjs": [".mts"],
  ".cjs": [".cts"],
  ".jsx": [".tsx"],
};

/** Extension → esbuild loader. Anything else is text, which is what an asset import means here. */
const LOADERS: Record<string, string> = {
  ".ts": "ts",
  ".mts": "ts",
  ".cts": "ts",
  ".tsx": "tsx",
  ".jsx": "jsx",
  ".js": "js",
  ".mjs": "js",
  ".cjs": "js",
  ".json": "json",
  ".css": "css",
};

/** The namespace every file of the workspace is loaded under, so esbuild never touches a real disk. */
const NAMESPACE = "00ws";

export interface BundleOptions {
  /** Workspace path of the entry, as typed (`app.ts`, `./src/app.ts`, `/projects/site/app.ts`). */
  entry: string;
  /** Where the one output file goes, same spelling rules as `entry`. */
  outfile: string;
  /** The shell's cwd, workspace-absolute (`/` at the top). */
  cwd?: string;
  minify?: boolean;
  format?: "esm" | "iife" | "cjs";
  /** `--define K=V`, already split. The value is used verbatim, as esbuild's `define` means it. */
  define?: Record<string, string>;
  /** The seam: a test may hand over its own esbuild rather than start the real one. */
  load?: () => Promise<EsbuildApi>;
}

export interface BundleResult {
  /** The output path actually written, workspace-absolute, or null when nothing was written. */
  written: string | null;
  bytes: number;
  /** esbuild's own lines, as esbuild wrote them. */
  errors: string[];
  warnings: string[];
}

/** `/projects/site/app.ts` → the `AgentFs` path, refusing anything above the workspace. */
function agentPath(workspaceAbsolute: string): string {
  return resolveInSandbox(ROOT, workspaceAbsolute.replace(/^\/+/, "") || ".");
}

function dirOf(path: string): string {
  const at = path.lastIndexOf("/");
  return at <= 0 ? "/" : path.slice(0, at);
}

/** POSIX join for the virtual paths, with `.` and `..` collapsed here so the guard sees a clean path. */
function join(dir: string, request: string): string {
  const parts = `${dir}/${request}`.split("/");
  const out: string[] = [];
  for (const part of parts) {
    if (!part || part === ".") continue;
    if (part === "..") {
      // Kept, not dropped: `resolveInSandbox` is what refuses a climb out, and swallowing the `..`
      // here would silently turn an escape into a read of the wrong file.
      if (out.length === 0) {
        out.push("..");
        continue;
      }
      out.pop();
      continue;
    }
    out.push(part);
  }
  return `/${out.join("/")}`;
}

function extensionOf(path: string): string {
  const name = path.slice(path.lastIndexOf("/") + 1);
  const dot = name.lastIndexOf(".");
  return dot <= 0 ? "" : name.slice(dot);
}

/** The reader every road here goes through: one guard, one filesystem. */
class Workspace {
  constructor(private readonly fs: AgentFs) {}

  async isFile(path: string): Promise<boolean> {
    try {
      return (await this.fs.stat(agentPath(path)))?.kind === "file";
    } catch {
      return false;
    }
  }

  async isDir(path: string): Promise<boolean> {
    try {
      return (await this.fs.stat(agentPath(path)))?.kind === "dir";
    } catch {
      return false;
    }
  }

  async read(path: string): Promise<string> {
    return await this.fs.readText(agentPath(path));
  }

  async readJson(path: string): Promise<Record<string, unknown> | null> {
    try {
      const parsed: unknown = JSON.parse(await this.read(path));
      return parsed && typeof parsed === "object" ? (parsed as Record<string, unknown>) : null;
    } catch {
      return null;
    }
  }

  /**
   * `LOAD_AS_FILE`: the path itself, then the ladder — and then TypeScript's own rewrite.
   *
   * `import { greet } from "./greet.js"` beside a `greet.ts` is not a mistake: it is what TypeScript
   * tells people to write for ESM (the import names the file that WILL exist), and it is what an
   * agent writing a project here will type. esbuild does this rewrite itself when it owns the
   * resolution; a plugin that owns it has to do it too, or every `.ts` project fails on its first
   * import.
   */
  async asFile(path: string): Promise<string | null> {
    if (extensionOf(path) && (await this.isFile(path))) return path;
    const rewritten = REWRITES[extensionOf(path)];
    if (rewritten) {
      const base = path.slice(0, path.length - extensionOf(path).length);
      for (const ext of rewritten) {
        if (await this.isFile(`${base}${ext}`)) return `${base}${ext}`;
      }
    }
    for (const ext of EXTENSIONS) {
      if (await this.isFile(`${path}${ext}`)) return `${path}${ext}`;
    }
    return (await this.isFile(path)) ? path : null;
  }

  /** `LOAD_AS_DIRECTORY`: package.json's browser/module/main, then index.*. */
  async asDirectory(path: string): Promise<string | null> {
    const manifest = await this.readJson(`${path}/package.json`);
    for (const field of ["browser", "module", "main"]) {
      const value = manifest?.[field];
      if (typeof value !== "string") continue;
      const hit = (await this.asFile(join(path, value))) ?? (await this.asDirectory(join(path, value)));
      if (hit) return hit;
    }
    return await this.asFile(`${path}/index`);
  }

  /** A bare specifier: every `node_modules` from here up to the workspace root, and no further. */
  async fromNodeModules(fromDir: string, request: string): Promise<string | null> {
    let dir = fromDir;
    for (;;) {
      if (!dir.endsWith("/node_modules")) {
        const candidate = join(dir === "/" ? "/node_modules" : `${dir}/node_modules`, request);
        const hit = (await this.asFile(candidate)) ?? (await this.asDirectory(candidate));
        if (hit) return hit;
      }
      if (dir === "/") return null;
      dir = dirOf(dir);
    }
  }
}

/** One esbuild message as a line somebody reads, in esbuild's own shape. */
function line(kind: "ERROR" | "WARNING", message: EsbuildMessage): string {
  // esbuild prefixes a plugin namespace onto the file it names (`00ws:/projects/site/app.ts`). The
  // namespace is this module's private business and means nothing to the person reading the error.
  const file = message.location?.file?.replace(new RegExp(`^${NAMESPACE}:`), "") ?? "";
  const where = file ? `${file}:${message.location?.line ?? 0}:${message.location?.column ?? 0}: ` : "";
  const source = message.location?.lineText ? `\n    ${message.location.lineText.trim()}` : "";
  return `${where}${kind}: ${message.text}${source}`;
}

/** The one esbuild of this tab, started at most once and kept for the session. */
let pending: Promise<EsbuildApi> | null = null;

export function esbuildWasmUrl(): string | null {
  const path = typeof __ESBUILD_WASM_URL__ === "string" ? __ESBUILD_WASM_URL__ : null;
  if (!path || typeof location === "undefined") return null;
  return new URL(path, location.origin).href;
}

export async function loadBundler(load?: () => Promise<EsbuildApi>): Promise<EsbuildApi> {
  if (load) return await load();
  const wasmURL = esbuildWasmUrl();
  pending ??= startEsbuild(wasmURL ? { wasmURL } : {});
  try {
    return await pending;
  } catch (err) {
    pending = null;
    throw err;
  }
}

/** For the tests, and for a tab that is being torn down: let go of esbuild's worker. */
export async function stopBundler(): Promise<void> {
  const api = pending ? await pending.catch(() => null) : null;
  pending = null;
  await api?.stop?.();
}

/**
 * Build one entry into one file. Never throws for a build that failed: a failed build is `errors`
 * and `written: null`, which is what a shell command needs. It throws only for what is not a build
 * at all — a path outside the workspace, a missing entry, an esbuild that will not start.
 */
export async function bundleProject(fs: AgentFs, opts: BundleOptions): Promise<BundleResult> {
  const cwd = opts.cwd && opts.cwd.startsWith("/") ? opts.cwd.replace(/\/$/, "") || "/" : "/";
  const at = (path: string): string => (path.startsWith("/") ? join("/", path) : join(cwd, path));
  const workspace = new Workspace(fs);

  const entry = at(opts.entry);
  const outfile = at(opts.outfile);
  // Both ends are checked before esbuild starts: a 12 MB wasm should not be woken to tell somebody
  // they typed a path that is not there, and `agentPath` is what refuses one that leaves.
  agentPath(entry);
  agentPath(outfile);
  const resolvedEntry = await workspace.asFile(entry);
  if (!resolvedEntry) throw new Error(`cannot find ${opts.entry}`);

  const api = await loadBundler(opts.load);
  if (typeof api.build !== "function") throw new Error("this esbuild cannot bundle (no build())");

  const plugin = {
    name: "00-workspace",
    setup(build: {
      onResolve(filter: { filter: RegExp; namespace?: string }, cb: (args: { path: string; importer: string; namespace: string }) => Promise<unknown>): void;
      onLoad(filter: { filter: RegExp; namespace?: string }, cb: (args: { path: string }) => Promise<unknown>): void;
    }): void {
      build.onResolve({ filter: /.*/ }, async (args) => {
        const request = args.path;
        const fromDir = args.importer ? dirOf(args.importer) : cwd;
        let target: string | null = null;
        try {
          if (request.startsWith("/") || request.startsWith("./") || request.startsWith("../")) {
            const candidate = request.startsWith("/") ? join("/", request) : join(fromDir, request);
            // The guard, on every hop and not only on the entry.
            agentPath(candidate);
            target = (await workspace.asFile(candidate)) ?? (await workspace.asDirectory(candidate));
          } else {
            target = await workspace.fromNodeModules(fromDir, request);
          }
        } catch (err) {
          if (err instanceof PathEscapeError) {
            return { errors: [{ text: `${request} is outside your workspace` }] };
          }
          throw err;
        }
        if (!target) {
          return {
            errors: [
              {
                text: request.startsWith(".")
                  ? `could not resolve ${request} from ${args.importer || cwd}`
                  : `could not resolve "${request}" — is it installed? (npm install ${request})`,
              },
            ],
          };
        }
        return { path: target, namespace: NAMESPACE };
      });

      build.onLoad({ filter: /.*/, namespace: NAMESPACE }, async (args) => {
        const contents = await workspace.read(args.path);
        return { contents, loader: LOADERS[extensionOf(args.path)] ?? "text", resolveDir: dirOf(args.path) };
      });
    },
  };

  let result: Awaited<ReturnType<NonNullable<EsbuildApi["build"]>>>;
  try {
    result = await api.build({
      entryPoints: [resolvedEntry],
      bundle: true,
      write: false,
      format: opts.format ?? "esm",
      minify: opts.minify ?? false,
      platform: "browser",
      target: "es2022",
      // The output is named by the caller, not by esbuild: there is no directory to write into and
      // one entry means one file.
      outfile,
      ...(opts.define && Object.keys(opts.define).length ? { define: opts.define } : {}),
      plugins: [plugin],
      logLevel: "silent",
    });
  } catch (err) {
    // esbuild THROWS for a failed build and carries the diagnostics on the error. A syntax error in
    // somebody's file is not an exception in this shell: it is output and a non-zero exit.
    const failure = err as { errors?: EsbuildMessage[]; warnings?: EsbuildMessage[]; message?: string };
    const errors = failure.errors?.length
      ? failure.errors.map((m) => line("ERROR", m))
      : [`ERROR: ${failure.message ?? String(err)}`];
    return { written: null, bytes: 0, errors, warnings: (failure.warnings ?? []).map((m) => line("WARNING", m)) };
  }

  const warnings = (result.warnings ?? []).map((m) => line("WARNING", m));
  const errors = (result.errors ?? []).map((m) => line("ERROR", m));
  const file = result.outputFiles?.[0];
  if (errors.length || !file) return { written: null, bytes: 0, errors, warnings };

  await fs.writeFile(agentPath(outfile), file.text);
  return { written: outfile, bytes: file.text.length, errors, warnings };
}
