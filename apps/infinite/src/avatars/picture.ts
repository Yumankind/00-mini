/**
 * A CHOSEN FILE → PIXELS — the one piece of "from a picture" that needs a browser.
 *
 * `pixel.ts` is the arithmetic and it is pure: it takes an `ImageLike` and gives back cells, and it
 * is tested in node with a hand-built object. This module is the other half — a `File`, a decode and
 * a canvas — and it lives apart so that the reduction stays testable and so that the two screens
 * that offer the drop zone (the gallery at `/avatars` and Settings → Appearance) do the decode the
 * same way rather than each having their own copy of it.
 *
 * The image is drawn down to 96 × 96 FIRST: the reduction only ever looks at cell averages, and a
 * twelve-megapixel photo would otherwise be twelve million luminance calculations for a picture that
 * ends up sixty-four squares wide.
 */
import type { ImageLike } from "./pixel.js";

/** What a decode produced: the pixels to reduce, and a data URL to show the "before" beside it. */
export interface DecodedPicture {
  image: ImageLike;
  /** `null` where there is no document — the same rule the rest of this app follows for the DOM. */
  url: string | null;
}

/** The square everything is reduced through. Big enough for a 16 × 16 grid, small enough to be free. */
export const PICTURE_SIZE = 96;

/**
 * Decode a file to pixels. Throws with the browser's own message, which the caller shows: "could not
 * read that picture" with no reason is a dead end for somebody who dropped a PDF in.
 */
export async function decodePicture(file: Blob, size = PICTURE_SIZE): Promise<DecodedPicture> {
  const bitmap = await createImageBitmap(file);
  const canvas = document.createElement("canvas");
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext("2d", { willReadFrequently: true });
  if (!ctx) throw new Error("no 2d context");
  ctx.drawImage(bitmap, 0, 0, size, size);
  bitmap.close?.();
  const data = ctx.getImageData(0, 0, size, size);
  return { image: { width: data.width, height: data.height, data: data.data }, url: canvas.toDataURL("image/png") };
}

/**
 * The square a photograph is stored at. 128 is what a 96 px launcher pill wants on a 2× screen, and
 * the smallest size that does not look soft when the same face is drawn at 96 in the Looks row.
 */
export const AVATAR_IMAGE_SIZE = 128;

/**
 * A CHOSEN FILE → A ROUND FACE'S BYTES (2026-09-12) — the other half of `{ kind: "image" }`.
 *
 * `decodePicture` above reduces a photograph to cells and throws the picture away, which is what the
 * pixel family wants. This one KEEPS it, and the whole of its job is making that affordable: the
 * picture is drawn CENTRE-CROPPED into a 128 × 128 canvas and re-encoded, so a 12-megapixel photo and
 * a 40 × 40 favicon both come out as the same few kilobytes of the same shape.
 *
 * WHY WEBP FIRST AND JPEG AFTER. WebP is half the size at the same quality and every browser that can
 * run this app can encode it — except Safari before 14, where `toDataURL("image/webp")` silently
 * answers with a PNG. So the result is checked rather than trusted, and JPEG is what it falls back to:
 * a face is a photograph, photographs do not want PNG's lossless weight, and the 48 KB cap
 * (`choice.ts`) is what a PNG of a busy 128-square picture would spend on nothing.
 *
 * TRANSPARENCY IS LOST, deliberately: the crop is drawn over white first. A face is shown round on
 * whatever surface it lands on, and a PNG with a transparent ground would be a hole in the header on
 * one theme and invisible on the other. A logo on a light ground is what an owner is uploading.
 */
export async function squarePictureDataUrl(file: Blob, size = AVATAR_IMAGE_SIZE): Promise<string> {
  const bitmap = await createImageBitmap(file);
  const canvas = document.createElement("canvas");
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("no 2d context");
  ctx.fillStyle = "#ffffff";
  ctx.fillRect(0, 0, size, size);
  // The centre square of whatever was handed in, so a portrait crops to a face rather than squashing
  // into one. `drawImage`'s nine-argument form is the crop; nothing here scales the two axes apart.
  const side = Math.min(bitmap.width, bitmap.height);
  const sx = (bitmap.width - side) / 2;
  const sy = (bitmap.height - side) / 2;
  ctx.drawImage(bitmap, sx, sy, side, side, 0, 0, size, size);
  bitmap.close?.();
  const webp = canvas.toDataURL("image/webp", 0.82);
  // Safari before 14 answers a PNG to a WebP request without saying so. Read the answer, not the ask.
  if (webp.startsWith("data:image/webp")) return webp;
  return canvas.toDataURL("image/jpeg", 0.82);
}

/** A grey `ImageLike` back to something an `<img>` can show — the "before" next to the "after". */
export function imageLikeToDataUrl(image: ImageLike): string | null {
  if (typeof document === "undefined") return null;
  const canvas = document.createElement("canvas");
  canvas.width = image.width;
  canvas.height = image.height;
  const ctx = canvas.getContext("2d");
  if (!ctx) return null;
  const data = ctx.createImageData(image.width, image.height);
  for (let i = 0; i < data.data.length; i++) data.data[i] = image.data[i] ?? 0;
  ctx.putImageData(data, 0, 0);
  return canvas.toDataURL("image/png");
}
