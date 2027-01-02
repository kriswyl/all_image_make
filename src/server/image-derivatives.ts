import { imageSize } from "image-size";

const MAX_RASTER_PIXELS = 100_000_000;
const MAX_LEGACY_PIXELS = 24_000_000;
let sharpPromise: Promise<typeof import("sharp")["default"]> | null = null;
let inFlight = Promise.resolve();
let queued = 0;

export function rasterDimensions(bytes: Buffer) {
  try {
    const { width, height } = imageSize(bytes);
    if (!width || !height || !Number.isSafeInteger(width * height)) return null;
    return { width, height, pixels: width * height };
  } catch {
    return null;
  }
}

export async function loadSharp() {
  if (!sharpPromise) {
    sharpPromise = import("sharp").then(({ default: sharp }) => {
      sharp.concurrency(1);
      sharp.cache({ memory: 48, files: 0, items: 64 });
      return sharp;
    });
  }
  try { return await sharpPromise; }
  catch { sharpPromise = null; return null; }
}

/** Decode a large source through libvips while bounding native concurrency and input pixels. */
export async function withImageWork<T>(work: () => Promise<T>): Promise<T | null> {
  if (queued >= 8) return null;
  queued++;
  let release!: () => void;
  const previous = inFlight;
  inFlight = new Promise<void>(resolve => { release = resolve; });
  await previous;
  try { return await work(); }
  finally { queued--; release(); }
}

export async function sharpJpegPreview(bytes: Buffer | string, edge: number, quality: number, preserveAlpha = false): Promise<Buffer | null> {
  if (typeof bytes !== "string") {
    const dimensions = rasterDimensions(bytes);
    if (!dimensions || dimensions.pixels > MAX_RASTER_PIXELS) return null;
  }
  const sharp = await loadSharp();
  if (!sharp) return null;
  try {
    const source = sharp(bytes, { limitInputPixels: MAX_RASTER_PIXELS, failOn: "warning", animated: false });
    if (typeof bytes === "string" && !["jpeg", "webp", "png"].includes((await source.metadata()).format ?? "")) return null;
    const pipeline = source.rotate()
      .resize({ width: edge, height: edge, fit: "inside" })
      .timeout({ seconds: 12 });
    return await (preserveAlpha ? pipeline.webp({ quality }) : pipeline.flatten({ background: "white" }).jpeg({ quality, progressive: true })).toBuffer();
  } catch {
    return null;
  }
}

export function legacyPreviewPixelLimit() {
  return MAX_LEGACY_PIXELS;
}
