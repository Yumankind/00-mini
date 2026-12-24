/**
 * MEDIA ON THE WORKSPACE'S AI CREDITS, the app's half: `media_models`,
 * `image_generate` and `video_generate` from `@00/agent-runtime` (`tools-media.ts`), wired to the
 * Overblast brain's own base URL and `sk-obd` device token, and to the published media catalogue
 * (`lib/media-catalog.ts`).
 *
 * THE GATE IS "AN OVERBLAST BRAIN IS CONFIGURED" — `settings.overblast.baseUrl` — and nothing more.
 * A registered tool is a claim of ability, so a Mini that never connected a workspace never sees the
 * three names; but a connected one whose vault happens to be shut still does, because the vault is a
 * minute away and the tool's answer then ("unlock your vault") is the thing the agent should say.
 * The door is read AT CALL TIME for the same reason: the token lives sealed in the vault, and a run
 * that began with it shut may end with it open.
 *
 * EVERY GENERATION IS ASKED ABOUT (2026-09-24): `askMediaApproval` puts the tool's own question in
 * the approvals queue with `credits: true` and `once`, so the modal leads with "This uses your
 * workspace's AI credits", shows the model, its published price, the prompt and the file, and has no
 * "Always allow". And a picture asked for as PNG is re-encoded in this page (`convertImageInBrowser`)
 * when the model answered in another format, rather than saved as WebP under a `.png` name.
 */
import { watch } from "vue";
import { CLOUD_CREDIT_IMAGE_DEFAULT_MODEL } from "@00/shared";
import {
  MEDIA_IMAGE_MIME,
  mediaTools,
  type MediaApprovalRequest,
  type MediaDoor,
  type MediaImageFormat,
  type MediaModelRow,
  type Tool,
} from "@00/agent-runtime";
import { readMediaCatalog } from "../lib/media-catalog.js";
import { agent } from "../state/agent.js";
import { askOnce } from "../state/approvals.js";
import { brains, settings } from "../state/connections.js";
import { setExtraToolSource } from "./extra-tools.js";

/** The vault name the connect flow seals the device token under (`state/connections.ts`). */
export const OVERBLAST_TOKEN_SECRET = "overblast.deviceToken";

/** What the agent is told when there is no door — its own sentences, read by the model. */
export const NO_WORKSPACE = "No Overblast workspace is connected in this browser, so there are no AI credits to generate with. Ask the person to connect one.";
export const VAULT_SHUT = "The vault is locked, and the key to your workspace's AI credits is sealed in it. Ask the person to unlock the vault, then try again.";

interface DoorHost {
  settings(): { overblast?: { baseUrl?: string } };
  vault: { unlocked: boolean; get(name: string): Promise<string | null | undefined> };
}

/** The Overblast brain's base and token, right now — or the sentence that says what is missing. */
export async function overblastMediaDoor(owned: DoorHost | null): Promise<MediaDoor> {
  const base = owned?.settings().overblast?.baseUrl?.trim();
  if (!owned || !base) throw new Error(NO_WORKSPACE);
  if (!owned.vault.unlocked) throw new Error(VAULT_SHUT);
  const token = (await owned.vault.get(OVERBLAST_TOKEN_SECRET).catch(() => ""))?.trim();
  if (!token) throw new Error(NO_WORKSPACE);
  return { base, token };
}

/**
 * The person's question about one generation, in the approvals queue. What they READ is written for
 * them: the model by name, the catalogue's published price line as it arrived, the prompt, the file.
 */
export function askMediaApproval(request: MediaApprovalRequest): Promise<boolean> {
  return askOnce({
    name: request.tool,
    credits: true,
    args: {
      kind: request.kind,
      model: request.modelLabel ? `${request.modelLabel} (${request.model})` : request.model,
      ...(request.price ? { price: request.price } : {}),
      prompt: request.prompt,
      saveTo: request.saveTo,
    },
  });
}

/** The browser APIs a re-encode needs, as a seam: a node test has none of them. */
export interface CanvasEnv {
  createImageBitmap?: (blob: Blob) => Promise<{ width: number; height: number; close?: () => void }>;
  OffscreenCanvas?: new (width: number, height: number) => {
    getContext(kind: "2d"): {
      fillStyle: string;
      fillRect(x: number, y: number, w: number, h: number): void;
      drawImage(image: unknown, x: number, y: number): void;
    } | null;
    convertToBlob(options: { type: string; quality?: number }): Promise<Blob>;
  };
}

/**
 * Re-encode a picture in this page: decode it, draw it on an `OffscreenCanvas`, and ask for the new
 * type. `null` when this browser cannot — no canvas, a picture it cannot decode, or an encoder that
 * answers in a different type than asked (Safari, asked for WebP, hands back PNG): the tool then saves
 * the true format and says so.
 *
 * A JPEG has no transparency, so it is drawn over white rather than the black a transparent pixel
 * would otherwise become.
 */
export async function convertImageInBrowser(
  bytes: Uint8Array,
  to: MediaImageFormat,
  env: CanvasEnv = globalThis as unknown as CanvasEnv,
): Promise<Uint8Array | null> {
  const { createImageBitmap: decode, OffscreenCanvas: Canvas } = env;
  if (typeof decode !== "function" || typeof Canvas !== "function") return null;
  try {
    const bitmap = await decode(new Blob([bytes as BlobPart]));
    const canvas = new Canvas(bitmap.width, bitmap.height);
    const ctx = canvas.getContext("2d");
    if (!ctx) return null;
    if (to === "jpeg") {
      ctx.fillStyle = "#ffffff";
      ctx.fillRect(0, 0, bitmap.width, bitmap.height);
    }
    ctx.drawImage(bitmap, 0, 0);
    bitmap.close?.();
    const type = MEDIA_IMAGE_MIME[to];
    const blob = await canvas.convertToBlob(to === "png" ? { type } : { type, quality: 0.92 });
    if (blob.type !== type) return null;
    return new Uint8Array(await blob.arrayBuffer());
  } catch {
    return null;
  }
}

/** The three tools, over this app's door and catalogue. */
export function buildMediaTools(deps: {
  door?: () => Promise<MediaDoor>;
  models?: () => Promise<MediaModelRow[]>;
  approve?: (request: MediaApprovalRequest) => Promise<boolean>;
  convertImage?: (bytes: Uint8Array, to: MediaImageFormat) => Promise<Uint8Array | null>;
} = {}): Tool[] {
  return mediaTools({
    door: deps.door ?? (() => overblastMediaDoor(agent.value as unknown as DoorHost | null)),
    models: deps.models ?? (() => readMediaCatalog()),
    approve: deps.approve ?? askMediaApproval,
    convertImage: deps.convertImage ?? ((bytes, to) => convertImageInBrowser(bytes, to)),
    defaultImageModel: CLOUD_CREDIT_IMAGE_DEFAULT_MODEL,
  });
}

/** Is an Overblast brain configured on this agent? Read live, never off a copied ref. */
export function mediaGateOpen(owned: DoorHost | null): boolean {
  return !!owned?.settings().overblast?.baseUrl?.trim();
}

/**
 * Keep the table in step with the gate, through `setExtraToolSource` (runtime/extra-tools.ts).
 *
 * The watch is on the settings REF and the brain rows because those are what change when a workspace
 * is connected or disconnected; the callback reads the agent's LIVE settings, because the ref is only
 * a copy synced by the connections store (see the note over `settingsRef` there).
 */
export function installMediaTools(runtime: unknown): () => void {
  const host = runtime as { setExtraTools?: (tools: Tool[]) => unknown } | null;
  if (!host || typeof host.setExtraTools !== "function") return () => {};
  let open: boolean | null = null;
  return watch(
    [agent, settings, brains],
    () => {
      const next = mediaGateOpen(agent.value as unknown as DoorHost | null);
      if (next === open) return;
      open = next;
      setExtraToolSource(runtime, "media", next ? buildMediaTools() : []);
    },
    { immediate: true },
  );
}
