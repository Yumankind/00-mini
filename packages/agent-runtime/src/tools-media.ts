/**
 * THE SAME NAMES AS THE MAC ENGINE'S (`apps/00d/src/media-tools.ts`: `image_generate`,
 * `video_generate`), so a skill that says "make the hero image with image_generate" reads the same on
 * both hosts. The parameters are the subset this host can honour: a prompt, a model from the
 * published catalogue, and where to save. The engine's local models, LoRAs, masks and sizes are the
 * engine's; a parameter this host would silently drop is a parameter it does not list.
 *
 * NO PRICE ARITHMETIC ON THIS SIDE. The catalogue's price lines are the published, final figures and
 * are shown as they arrive; the worker's ledger is the only authority on what was charged. A refusal
 * (insufficient credits, a rate limit, a model the door does not serve) is surfaced in the worker's
 * own sentence, because "generation failed" throws away the half an agent can act on.
 *
 * WHAT IS NOT HERE, AND WHY. Reference images and edits: the images door forwards its body to the
 * provider untouched, so an input under a field name we invented would be dropped in silence and the
 * workspace billed for a picture that ignored it — the engine refuses them on this door for the same
 * reason. Clip length and resolution, likewise. Speech and music: the proxy has no metered door for
 * them (`/v1/audio/speech` answers raw bytes with no meter and stays refused by name).
 *
 * A REGISTERED TOOL IS A CLAIM OF ABILITY, so the host registers these only while an Overblast brain
 * is configured (apps/infinite, `runtime/media-bridge.ts`); a Mini with no workspace never sees them.
 *
 * EVERY GENERATION IS ASKED ABOUT, ONCE, AND NEVER REMEMBERED (2026-09-24). The two spending tools
 * were `confirm`, the runtime's tier whose dialog offers "Always allow" — remembered per tool name in
 * `permissions.json`, which travels with the agent — and whose headline ("Your agent wants to make a
 * change") and JSON said nothing about credits. After one "Always allow", every later picture was
 * generated, and billed, with no question at all: a live run on mini.0-0.chat did exactly that. They
 * are now `safe` to the runtime and hold their own question (`MediaToolsOptions.approve`), the pattern
 * `inbox_reply` uses: asked AFTER the model is picked, so the person reads the model, its published
 * price, the prompt and where it lands, and asked again on the next call — there is no "always"
 * about spending money. A standing answer the old tier left behind is simply never consulted.
 *
 * THE FORMAT ASKED FOR IS THE FORMAT SAVED, OR THE TRUE ONE (2026-09-24). A person asked for
 * `kinds/logo.png` and got WebP. The images door forwards its body to OpenRouter untouched and
 * documents no output-format field, and the catalogue carries no per-model format capability, so
 * nothing is sent for it (an invented field would be dropped or refused and billed either way).
 * Instead the bytes are sniffed; when they are not what the path, the name or `format` asked for,
 * the host's `convertImage` (the Mini: a canvas in the page) re-encodes them, and when it cannot the
 * file is saved under its TRUE extension and the agent is told so in one plain sentence. WebP bytes
 * are never written under a `.png` name.
 */
import type { Tool, ToolContext, ToolResult } from "./api.js";
import { PathEscapeError, relativeToSandbox, resolveInSandbox } from "./sandbox.js";

/** One row of the published media catalogue (`catalogs/or-media-models.json`), as this host reads it. */
export interface MediaModelRow {
  /** The id that travels — `vendor/model`, what the doors are asked for. */
  id: string;
  kind: "image" | "video";
  label: string;
  /** "text→image", "image→video" — how the model can be driven. */
  modes: string[];
  /** The short, final price a card shows ("$0.08 / image"). */
  priceShort?: string;
  /** Video only: the clip lengths it offers, and the resolutions it renders at. */
  durations?: number[];
  resolutions?: string[];
}

/** The still-image formats a caller may ask for, by name. `jpg` is spelled `jpeg` here. */
export type MediaImageFormat = "png" | "jpeg" | "webp";

/** What the person reads before a generation spends anything. */
export interface MediaApprovalRequest {
  tool: "image_generate" | "video_generate";
  kind: "image" | "video";
  /** The catalogue id that will be asked for. */
  model: string;
  /** The catalogue's name for it, when the catalogue could be read. */
  modelLabel?: string;
  /** The catalogue's published price line, as it arrived ("$0.08 / image"). Never computed here. */
  price?: string;
  prompt: string;
  /** Workspace-relative: the file when one was named, else the folder with a trailing `/`. */
  saveTo: string;
}

/** Why nothing happened, in the words the agent should repeat — and not retry. */
export const MEDIA_DECLINED =
  "Declined: the person did not approve this generation, so nothing was generated and none of the workspace's AI credits were used. Do not retry it; ask them what they would like instead.";

/** Where to send a generation and with what — the Overblast brain's own base and device token. */
export interface MediaDoor {
  /** `https://<worker>/ai/v1`, no trailing slash needed. */
  base: string;
  token: string;
}

export interface MediaToolsOptions {
  /**
   * The door, read at CALL time: the token is sealed in the vault and may be locked now and open in
   * a minute. Throw an `Error` whose message is the sentence the agent should repeat (e.g. "unlock
   * your vault") when there is none.
   */
  door(): Promise<MediaDoor>;
  /** The published catalogue. `[]` when it cannot be read; the doors then decide alone. */
  models(): Promise<MediaModelRow[]>;
  /**
   * ASK THE PERSON, every call, and answer yes or no. Called after the model is chosen and before
   * anything is sent, so a "no" spends nothing. There is no remembered answer: see the header.
   */
  approve(request: MediaApprovalRequest): Promise<boolean>;
  /**
   * Re-encode a picture into the format that was asked for, or `null` when this host cannot. The
   * answer is sniffed before it is trusted: bytes that are still not the asked format are not saved
   * under its name.
   */
  convertImage?(bytes: Uint8Array, to: MediaImageFormat): Promise<Uint8Array | null>;
  /** The image model used when the call names none — honoured only when the catalogue carries it. */
  defaultImageModel?: string;
  fetch?: typeof globalThis.fetch;
  now?: () => Date;
  /** Test seams: how often a video job is asked about, and how long the turn waits for it. */
  pollIntervalMs?: number;
  timeoutMs?: number;
  sleep?(ms: number, signal: AbortSignal): Promise<void>;
}

export const MEDIA_TOOL_NAMES = ["media_models", "image_generate", "video_generate"] as const;

/** The same ten minutes the engine's video door waits — giving up is not cancelling. */
export const VIDEO_TIMEOUT_MS = 10 * 60 * 1000;
const VIDEO_POLL_INTERVAL_MS = 5_000;
const FAILED_STATUSES = new Set(["failed", "canceled", "cancelled", "error"]);
/** Where a generation lands when the call names no folder — the engine's default too. */
export const DEFAULT_MEDIA_DIR = "files";

/** The worker's own words out of a refusal. Its sentence, never a status code, when it gave one. */
export async function mediaRefusal(res: Response): Promise<string> {
  let message = "";
  try {
    const body = (await res.json()) as { error?: string | { message?: string } };
    if (typeof body.error === "string") message = body.error;
    else if (body.error && typeof body.error.message === "string") message = body.error.message;
  } catch {
    /* not JSON: the status is all there is */
  }
  if (!message) message = `The media door refused the request (${res.status}).`;
  if (res.status === 429) {
    const after = Number(res.headers.get("retry-after"));
    if (Number.isFinite(after) && after > 0) message += ` Try again in ${Math.ceil(after)} seconds.`;
  }
  return message;
}

/** A file name from the words a person would recognise, never longer than a path wants. */
export function mediaSlug(text: string): string {
  const slug = text
    .toLowerCase()
    .normalize("NFKD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .split("-")
    .slice(0, 6)
    .join("-")
    .slice(0, 48)
    .replace(/-+$/g, "");
  return slug || "media";
}

/** What the bytes are, from their first few — the extension is chosen from the file, not assumed. */
export function sniffMedia(bytes: Uint8Array): { mime: string; ext: string } | null {
  const b = bytes;
  if (b.length >= 8 && b[0] === 0x89 && b[1] === 0x50 && b[2] === 0x4e && b[3] === 0x47) return { mime: "image/png", ext: "png" };
  if (b.length >= 3 && b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return { mime: "image/jpeg", ext: "jpg" };
  if (b.length >= 12 && b[0] === 0x52 && b[1] === 0x49 && b[2] === 0x46 && b[3] === 0x46 && b[8] === 0x57 && b[9] === 0x45 && b[10] === 0x42 && b[11] === 0x50)
    return { mime: "image/webp", ext: "webp" };
  if (b.length >= 6 && b[0] === 0x47 && b[1] === 0x49 && b[2] === 0x46) return { mime: "image/gif", ext: "gif" };
  // AVIF is an ISO box file like MP4, so its brand is read first: an AVIF picture is not a video.
  if (b.length >= 12 && b[4] === 0x66 && b[5] === 0x74 && b[6] === 0x79 && b[7] === 0x70) {
    const brand = String.fromCharCode(b[8]!, b[9]!, b[10]!, b[11]!);
    if (brand === "avif" || brand === "avis") return { mime: "image/avif", ext: "avif" };
    return { mime: "video/mp4", ext: "mp4" };
  }
  if (b.length >= 4 && b[0] === 0x1a && b[1] === 0x45 && b[2] === 0xdf && b[3] === 0xa3) return { mime: "video/webm", ext: "webm" };
  return null;
}

/** The MIME type of each format a caller may ask for. */
export const MEDIA_IMAGE_MIME: Record<MediaImageFormat, string> = { png: "image/png", jpeg: "image/jpeg", webp: "image/webp" };

/** How a person names each format in a sentence. */
const FORMAT_NAME: Record<string, string> = {
  "image/png": "PNG",
  "image/jpeg": "JPEG",
  "image/webp": "WebP",
  "image/gif": "GIF",
  "image/avif": "AVIF",
};

/** `png`, `.JPG`, `jpeg`, `webp` → the format; anything else → null. */
export function imageFormatOf(text: string | undefined | null): MediaImageFormat | null {
  const t = (text ?? "").trim().toLowerCase().replace(/^\./, "");
  if (t === "png") return "png";
  if (t === "jpg" || t === "jpeg") return "jpeg";
  if (t === "webp") return "webp";
  return null;
}

/** The extension at the end of a file name, lower-cased and without its dot, or "". */
function extOf(name: string): string {
  const m = /\.([A-Za-z0-9]+)$/.exec(name);
  return m ? m[1]!.toLowerCase() : "";
}

function base64Bytes(b64: string): Uint8Array {
  const bin = atob(b64.replace(/\s+/g, ""));
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

/** The picture out of an images answer: inline base64, a data: URL, or (last) a URL to fetch. */
async function imageBytesOf(
  body: { data?: { b64_json?: unknown; url?: unknown }[] },
  doFetch: typeof globalThis.fetch,
  signal: AbortSignal,
): Promise<Uint8Array | null> {
  for (const item of body.data ?? []) {
    if (typeof item?.b64_json === "string" && item.b64_json.length) return base64Bytes(item.b64_json);
    if (typeof item?.url === "string") {
      const m = /^data:[^;,]+;base64,(.*)$/s.exec(item.url);
      if (m) return base64Bytes(m[1]!);
      if (/^https:\/\//i.test(item.url)) {
        const res = await doFetch(item.url, { signal }).catch(() => null);
        if (res?.ok) return new Uint8Array(await res.arrayBuffer());
      }
    }
  }
  return null;
}

function trimBase(base: string): string {
  return base.trim().replace(/\/+$/, "");
}

const fail = (output: string): ToolResult => ({ output, isError: true });

/** `YYYYMMDD-HHMMSS`, so two generations from the same prompt never overwrite each other. */
function stamp(now: Date): string {
  const p = (n: number) => String(n).padStart(2, "0");
  return `${now.getUTCFullYear()}${p(now.getUTCMonth() + 1)}${p(now.getUTCDate())}-${p(now.getUTCHours())}${p(now.getUTCMinutes())}${p(now.getUTCSeconds())}`;
}

/** The folder a generation lands in, inside the sandbox — or the sentence that says why not. */
function targetDir(ctx: ToolContext, into: unknown): { dir: string } | { error: string } {
  const raw = typeof into === "string" && into.trim() ? into.trim() : DEFAULT_MEDIA_DIR;
  try {
    return { dir: resolveInSandbox(ctx.sandbox, raw) };
  } catch (err) {
    if (err instanceof PathEscapeError) return { error: `"${raw}" is outside your workspace. Pass a folder inside it, e.g. "projects/site/assets".` };
    throw err;
  }
}

/**
 * Where a picture lands and in what format, from `path`, or `into` + `name`, and `format`.
 *
 * `path` is the natural way to say it ("kinds/logo.png"): its folder, its name, its extension. A
 * `name` may carry an extension too ("logo.png"). An extension that is not a picture format this tool
 * can save is refused rather than honoured with the wrong bytes.
 */
function imageTarget(
  ctx: ToolContext,
  args: Record<string, unknown>,
): { dir: string; stem?: string; format: MediaImageFormat | null; ext?: string } | { error: string } {
  const asked = typeof args.format === "string" && args.format.trim() ? args.format.trim() : "";
  const format = asked ? imageFormatOf(asked) : null;
  if (asked && !format) return { error: `format "${asked}" is not one this tool saves. Pass png, jpeg or webp, or leave it out.` };

  const rawPath = typeof args.path === "string" ? args.path.trim() : "";
  let dir: string;
  let base = "";
  if (rawPath) {
    let full: string;
    try {
      full = resolveInSandbox(ctx.sandbox, rawPath);
    } catch (err) {
      if (err instanceof PathEscapeError) return { error: `"${rawPath}" is outside your workspace. Pass a path inside it, e.g. "projects/site/logo.png".` };
      throw err;
    }
    const cut = full.lastIndexOf("/");
    dir = cut > 0 ? full.slice(0, cut) : normalizedRoot(ctx);
    base = full.slice(cut + 1);
    if (!base || full === normalizedRoot(ctx)) return { error: `"${rawPath}" names a folder. Pass a file path such as "${rawPath.replace(/\/+$/, "")}/logo.png", or use into.` };
  } else {
    const target = targetDir(ctx, args.into);
    if ("error" in target) return target;
    dir = target.dir;
    base = typeof args.name === "string" ? args.name.trim() : "";
  }
  if (!base) return { dir, format };

  const ext = extOf(base);
  const fromName = ext ? imageFormatOf(ext) : null;
  if (ext && !fromName && ["svg", "gif", "avif", "heic", "bmp", "tiff", "ico", "pdf"].includes(ext)) {
    return { error: `image_generate saves PNG, JPEG or WebP pictures, so it cannot save "${base}". Use .png, .jpg or .webp.` };
  }
  if (fromName && format && fromName !== format) {
    return { error: `"${base}" ends in .${ext} but format is ${asked}. Say one of them.` };
  }
  const stemRaw = fromName ? base.slice(0, -(ext.length + 1)) : base;
  const stem = rawPath ? stemRaw.replace(/[\\:*?"<>|]+/g, "-").trim() || "image" : mediaSlug(stemRaw);
  return { dir, stem, format: format ?? fromName, ...(fromName ? { ext } : {}) };
}

function normalizedRoot(ctx: ToolContext): string {
  return resolveInSandbox(ctx.sandbox, ".");
}

/** A path that does not exist yet: `<stem>.<ext>`, then `<stem>-2.<ext>`, and so on. */
async function freePath(ctx: ToolContext, dir: string, stem: string, ext: string): Promise<string> {
  for (let n = 1; n < 100; n++) {
    const path = `${dir}/${n === 1 ? stem : `${stem}-${n}`}.${ext}`;
    if (!(await ctx.fs.stat(path).catch(() => null))) return path;
  }
  return `${dir}/${stem}-${Date.now()}.${ext}`;
}

async function save(
  ctx: ToolContext,
  opts: { dir: string; stem: string; bytes: Uint8Array; ext: string; sidecar: Record<string, unknown> },
): Promise<string> {
  // Never over an existing file: a named `logo.png` that is already there becomes `logo-2.png`, and
  // the answer says which name it got.
  await ctx.fs.mkdir(opts.dir);
  const path = await freePath(ctx, opts.dir, opts.stem, opts.ext);
  await ctx.fs.writeFile(path, opts.bytes);
  ctx.emit({ type: "file_changed", path, op: "write" });
  // The engine's sidecar, so a skill that reads "what prompt made this" reads it on both hosts.
  const sidecar = path.replace(/\.[^./]+$/, ".json");
  await ctx.fs.writeFile(sidecar, `${JSON.stringify(opts.sidecar, null, 2)}\n`);
  ctx.emit({ type: "file_changed", path: sidecar, op: "write" });
  return path;
}

/** The catalogue's rows of one kind, or the reason to stop. */
function pickModel(
  rows: MediaModelRow[],
  kind: "image" | "video",
  asked: string | undefined,
  fallback: string | undefined,
): { model: string } | { error: string } {
  const ofKind = rows.filter((r) => r.kind === kind);
  if (asked) {
    const row = rows.find((r) => r.id === asked);
    if (row && row.kind !== kind) return { error: `${asked} is a ${row.kind} model. Use ${row.kind}_generate for it, or pick a ${kind} model from media_models.` };
    // An empty catalogue (unreadable right now) leaves the door to answer for the id, as the engine does.
    if (!row && ofKind.length) return { error: `${asked} is not in the published media catalogue. Call media_models with kind "${kind}" and pick one of its ids.` };
    return { model: asked };
  }
  if (fallback && (ofKind.some((r) => r.id === fallback) || !ofKind.length)) return { model: fallback };
  if (ofKind[0]) return { model: ofKind[0].id };
  return { error: `Name a ${kind} model: the media catalogue could not be read just now, so there is no default. Call media_models to try again.` };
}

function rowLine(row: MediaModelRow): string {
  const extra = [
    row.modes.length ? row.modes.join(", ") : "",
    row.durations?.length ? `${Math.min(...row.durations)}–${Math.max(...row.durations)}s` : "",
    row.resolutions?.length ? row.resolutions.join("/") : "",
  ].filter(Boolean);
  return `- ${row.id} — ${row.label}${row.priceShort ? ` · ${row.priceShort}` : ""}${extra.length ? ` (${extra.join("; ")})` : ""}`;
}

export function mediaModelsTool(opts: MediaToolsOptions): Tool {
  return {
    tier: "safe",
    schema: {
      name: "media_models",
      description:
        "List the image and video models you can generate with on your workspace's AI credits, each with its published price. Read it before image_generate or video_generate, and tell the person the price before you generate.",
      parameters: {
        type: "object",
        properties: {
          kind: { type: "string", enum: ["image", "video"], description: "Only this kind. Omit for both." },
          search: { type: "string", description: "Only models whose id or name contains this text." },
        },
      },
    },
    async run(args) {
      const rows = await opts.models().catch(() => [] as MediaModelRow[]);
      if (!rows.length) return fail("The media catalogue could not be read just now. Try again in a moment.");
      const kind = args.kind === "image" || args.kind === "video" ? args.kind : undefined;
      const search = typeof args.search === "string" ? args.search.trim().toLowerCase() : "";
      const shown = rows.filter(
        (r) => (!kind || r.kind === kind) && (!search || r.id.includes(search) || r.label.toLowerCase().includes(search)),
      );
      if (!shown.length) return { output: "No model in the catalogue matches that." };
      const lines: string[] = [];
      for (const k of ["image", "video"] as const) {
        const group = shown.filter((r) => r.kind === k);
        if (!group.length) continue;
        const def = k === "image" ? pickModel(rows, "image", undefined, opts.defaultImageModel) : null;
        lines.push(`${k === "image" ? "Image" : "Video"} models${def && "model" in def ? ` (default: ${def.model})` : ""}:`);
        lines.push(...group.map(rowLine));
      }
      return { output: lines.join("\n") };
    },
  };
}

export function imageGenerateTool(opts: MediaToolsOptions): Tool {
  const doFetch = opts.fetch ?? ((...a: Parameters<typeof globalThis.fetch>) => globalThis.fetch(...a));
  return {
    // `safe` to the runtime because the question is the tool's own, asked with the model and the
    // price in front of the person, every call, never remembered (see the header).
    tier: "safe",
    schema: {
      name: "image_generate",
      description:
        "Generate an image from a text prompt on your workspace's AI credits, and save it into your workspace (files/ unless you pass path or into). " +
        "Models come from the published media catalogue: see media_models for ids and prices. Every call is billed, so tell the person the price first; they are asked to approve every call, and a no means nothing was generated. " +
        "Name the file with its extension (path \"projects/site/logo.png\") to get that format: the picture is converted when the model returns another one, and when it cannot be, it is saved under its true extension and you are told. " +
        "Text to image only here: reference images and edits are not available on this host. " +
        "Returns the saved path and the Markdown that shows the picture in your answer. A .json beside it records the prompt.",
      parameters: {
        type: "object",
        properties: {
          prompt: { type: "string", description: "What to draw, in detail: subject, style, composition, colours, any text in the image." },
          model: { type: "string", description: "A model id from media_models. Omit for the default." },
          path: { type: "string", description: 'The file to save, inside your workspace, with its extension, e.g. "kinds/logo.png". Overrides into and name.' },
          into: { type: "string", description: 'Folder inside your workspace, e.g. "projects/site/assets". Default: files.' },
          name: { type: "string", description: 'A short file name, e.g. "logo" or "logo.png". Default: from the prompt.' },
          format: { type: "string", enum: ["png", "jpeg", "webp"], description: "The file format to save. Default: the extension you named, else whatever the model returns." },
        },
        required: ["prompt"],
      },
    },
    async run(args, ctx) {
      const prompt = typeof args.prompt === "string" ? args.prompt.trim() : "";
      if (!prompt) return fail("Say what to draw: prompt is required.");
      const target = imageTarget(ctx, args);
      if ("error" in target) return fail(target.error);
      const rows = await opts.models().catch(() => [] as MediaModelRow[]);
      const picked = pickModel(rows, "image", typeof args.model === "string" && args.model.trim() ? args.model.trim() : undefined, opts.defaultImageModel);
      if ("error" in picked) return fail(picked.error);
      let door: MediaDoor;
      try {
        door = await opts.door();
      } catch (err) {
        return fail((err as Error).message || "Your workspace's AI credits are not reachable from this browser.");
      }

      const row = rows.find((r) => r.id === picked.model);
      const wantExt = target.ext ?? (target.format ? (target.format === "jpeg" ? "jpg" : target.format) : "");
      const saveTo = relativeToSandbox(ctx.sandbox, target.stem ? `${target.dir}/${target.stem}${wantExt ? `.${wantExt}` : ""}` : target.dir);
      const approved = await opts.approve({
        tool: "image_generate",
        kind: "image",
        model: picked.model,
        ...(row?.label ? { modelLabel: row.label } : {}),
        ...(row?.priceShort ? { price: row.priceShort } : {}),
        prompt,
        saveTo: target.stem ? saveTo : `${saveTo === "." ? "" : saveTo}/`,
      });
      if (!approved) return fail(MEDIA_DECLINED);

      let res: Response;
      try {
        res = await doFetch(`${trimBase(door.base)}/images`, {
          method: "POST",
          headers: { authorization: `Bearer ${door.token}`, "content-type": "application/json" },
          // `stream` is absent rather than false: the door refuses a truthy one, and sending the
          // field at all invites a default nobody chose. No output-format field either: the door
          // documents none (see the header), so a wanted format is honoured on this side.
          body: JSON.stringify({ model: picked.model, prompt }),
          signal: ctx.signal,
        });
      } catch (err) {
        if (ctx.signal.aborted) return fail("Stopped before the picture came back.");
        return fail(`Could not reach your workspace's media door: ${(err as Error).message}`);
      }
      if (!res.ok) return fail(await mediaRefusal(res));
      const body = (await res.json().catch(() => ({}))) as { data?: { b64_json?: unknown; url?: unknown }[] };
      const bytes = await imageBytesOf(body, doFetch, ctx.signal);
      // A 200 with no picture was still billed, so the sentence says what came back.
      if (!bytes?.length) return fail(`${picked.model} answered without an image. Try another model from media_models.`);

      const kind = sniffMedia(bytes) ?? { mime: "image/png", ext: "png" };
      let saved = bytes;
      let ext = kind.ext;
      let note = "";
      let convertedFrom: string | undefined;
      if (target.format && MEDIA_IMAGE_MIME[target.format] !== kind.mime) {
        const wanted = MEDIA_IMAGE_MIME[target.format];
        const converted = opts.convertImage ? await opts.convertImage(bytes, target.format).catch(() => null) : null;
        // Trusted only once sniffed: a converter that quietly fell back to PNG is not a WebP.
        if (converted?.length && sniffMedia(converted)?.mime === wanted) {
          saved = converted;
          ext = wantExt;
          convertedFrom = kind.mime;
          note = ` ${picked.model} returns ${FORMAT_NAME[kind.mime] ?? kind.ext}; it was converted to ${FORMAT_NAME[wanted]} in this browser.`;
        } else {
          note =
            ` You asked for ${FORMAT_NAME[wanted]}, but ${picked.model} returns ${FORMAT_NAME[kind.mime] ?? kind.ext} and it could not be converted here, ` +
            `so it was saved with its true extension (.${kind.ext}). Tell the person, and do not rename it to .${wantExt}.`;
        }
      } else if (target.format) {
        // The model already answered in the asked format: keep the person's spelling (.jpeg stays .jpeg).
        ext = wantExt;
      }
      const now = (opts.now ?? (() => new Date()))();
      const stem = target.stem ?? `${mediaSlug(prompt)}-${stamp(now)}`;
      const path = await save(ctx, {
        dir: target.dir,
        stem,
        bytes: saved,
        ext,
        sidecar: {
          kind: "image",
          tool: "image_generate",
          prompt,
          model: picked.model,
          format: ext,
          ...(convertedFrom ? { convertedFrom } : {}),
          createdAt: now.toISOString(),
        },
      });
      const rel = relativeToSandbox(ctx.sandbox, path);
      return {
        output:
          `Saved ${rel} (${picked.model}).${note} It is in the person's Files. ` +
          `To show it in your answer, write ![${mediaSlug(prompt).replace(/-/g, " ")}](${path})`,
      };
    },
  };
}

export function videoGenerateTool(opts: MediaToolsOptions): Tool {
  const doFetch = opts.fetch ?? ((...a: Parameters<typeof globalThis.fetch>) => globalThis.fetch(...a));
  const sleep =
    opts.sleep ??
    ((ms: number, signal: AbortSignal) =>
      new Promise<void>((resolve) => {
        const t = setTimeout(resolve, ms);
        signal.addEventListener("abort", () => {
          clearTimeout(t);
          resolve();
        }, { once: true });
      }));
  return {
    // The question is the tool's own, like image_generate's: every call, never remembered.
    tier: "safe",
    schema: {
      name: "video_generate",
      description:
        "Generate a short video from a text prompt on your workspace's AI credits, and save it as an MP4 into your workspace (files/ unless you pass into). " +
        "Pick the model from media_models (kind video) — video is billed per second of clip, so tell the person the price first; they are asked to approve every call, and a no means nothing was rendered. " +
        "Renders take minutes and this turn waits up to 10; a clip still rendering then finishes and is billed anyway. Text to video only on this host: no start frame, and the model's own default length.",
      parameters: {
        type: "object",
        properties: {
          prompt: { type: "string", description: "The shot: subject, action, camera, style, mood." },
          model: { type: "string", description: "A video model id from media_models." },
          into: { type: "string", description: 'Folder inside your workspace, e.g. "projects/reel". Default: files.' },
          name: { type: "string", description: "A short file name (no extension). Default: from the prompt." },
        },
        required: ["prompt", "model"],
      },
    },
    async run(args, ctx) {
      const prompt = typeof args.prompt === "string" ? args.prompt.trim() : "";
      if (!prompt) return fail("Describe the shot: prompt is required.");
      const asked = typeof args.model === "string" && args.model.trim() ? args.model.trim() : undefined;
      if (!asked) return fail('Name the model: call media_models with kind "video", tell the person the price, then pass its id as model.');
      const target = targetDir(ctx, args.into);
      if ("error" in target) return fail(target.error);
      const rows = await opts.models().catch(() => [] as MediaModelRow[]);
      const picked = pickModel(rows, "video", asked, undefined);
      if ("error" in picked) return fail(picked.error);
      let door: MediaDoor;
      try {
        door = await opts.door();
      } catch (err) {
        return fail((err as Error).message || "Your workspace's AI credits are not reachable from this browser.");
      }
      const row = rows.find((r) => r.id === picked.model);
      const where = relativeToSandbox(ctx.sandbox, target.dir);
      const stemAsked = typeof args.name === "string" && args.name.trim() ? mediaSlug(args.name) : "";
      const approved = await opts.approve({
        tool: "video_generate",
        kind: "video",
        model: picked.model,
        ...(row?.label ? { modelLabel: row.label } : {}),
        ...(row?.priceShort ? { price: row.priceShort } : {}),
        prompt,
        saveTo: stemAsked ? `${where === "." ? "" : `${where}/`}${stemAsked}.mp4` : `${where === "." ? "" : where}/`,
      });
      if (!approved) return fail(MEDIA_DECLINED);

      const base = trimBase(door.base);
      const auth = { authorization: `Bearer ${door.token}` };

      let submit: Response;
      try {
        submit = await doFetch(`${base}/videos`, {
          method: "POST",
          headers: { ...auth, "content-type": "application/json" },
          body: JSON.stringify({ model: picked.model, prompt }),
          signal: ctx.signal,
        });
      } catch (err) {
        if (ctx.signal.aborted) return fail("Stopped before the render was accepted.");
        return fail(`Could not reach your workspace's media door: ${(err as Error).message}`);
      }
      if (!submit.ok) return fail(await mediaRefusal(submit));
      const job = (await submit.json().catch(() => ({}))) as { id?: unknown; status?: unknown };
      const jobId = typeof job.id === "string" ? job.id : "";
      if (!jobId) return fail("The render was accepted but no job came back to wait on.");

      const interval = opts.pollIntervalMs ?? VIDEO_POLL_INTERVAL_MS;
      const clock = () => (opts.now ?? (() => new Date()))().getTime();
      const deadline = clock() + (opts.timeoutMs ?? VIDEO_TIMEOUT_MS);
      let status = typeof job.status === "string" ? job.status : "";
      for (;;) {
        if (FAILED_STATUSES.has(status)) return fail(`${picked.model} could not render that (${status}).`);
        if (status === "completed") break;
        if (ctx.signal.aborted) return fail("Stopped waiting. The render continues and is billed; it is not saved here.");
        // The money is gone either way: the job keeps rendering and bills normally.
        if (clock() >= deadline) return fail("Still rendering after 10 minutes. It will finish and be billed, but this turn stopped waiting and nothing was saved.");
        await sleep(interval, ctx.signal);
        const poll = await doFetch(`${base}/videos/${encodeURIComponent(jobId)}`, { headers: auth, signal: ctx.signal }).catch(() => null);
        // One failed status check is not a failed render.
        if (!poll?.ok) continue;
        const next = (await poll.json().catch(() => ({}))) as { status?: unknown };
        if (typeof next.status === "string") status = next.status;
      }

      const file = await doFetch(`${base}/videos/${encodeURIComponent(jobId)}/content`, { headers: auth, signal: ctx.signal }).catch(() => null);
      if (!file) return fail("The clip is ready but could not be downloaded. Try again in a moment.");
      if (!file.ok) return fail(await mediaRefusal(file));
      const bytes = new Uint8Array(await file.arrayBuffer());
      if (!bytes.length) return fail("The clip came back empty.");
      const kind = sniffMedia(bytes) ?? { mime: "video/mp4", ext: "mp4" };
      const now = (opts.now ?? (() => new Date()))();
      const stem = typeof args.name === "string" && args.name.trim() ? mediaSlug(args.name) : `${mediaSlug(prompt)}-${stamp(now)}`;
      const path = await save(ctx, {
        dir: target.dir,
        stem,
        bytes,
        ext: kind.ext,
        sidecar: { kind: "video", tool: "video_generate", prompt, model: picked.model, jobId, createdAt: now.toISOString() },
      });
      return { output: `Saved ${relativeToSandbox(ctx.sandbox, path)} (${picked.model}). It is in the person's Files.` };
    },
  };
}

/** The three, in the order an agent uses them: look, then make. */
export function mediaTools(opts: MediaToolsOptions): Tool[] {
  return [mediaModelsTool(opts), imageGenerateTool(opts), videoGenerateTool(opts)];
}
