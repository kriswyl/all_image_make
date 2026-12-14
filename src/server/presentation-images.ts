import { imageSize } from "image-size";
import { Jimp, JimpMime } from "jimp";
type Slide = ReturnType<InstanceType<typeof import("pptxgenjs").default>["addSlide"]>;

type Frame = { x: number; y: number; w: number; h: number };

export function presentationImageRatio(data: string): number {
  if (!/^(?:data:)?image\/[\w.+-]+;base64,/.test(data)) throw new Error("图片必须是 base64 data URL");
  try {
    const { width, height } = imageSize(Buffer.from(data.split(",", 2)[1]!, "base64"));
    if (width && height) return width / height;
  } catch { /* Report a user-facing error instead of an image header parser error. */ }
  throw new Error("无法读取 PPT 配图的尺寸");
}

export function containPresentationImage(frame: Frame, ratio: number): Frame {
  const w = Math.min(frame.w, frame.h * ratio), h = w / ratio;
  return { x: frame.x + (frame.w - w) / 2, y: frame.y + (frame.h - h) / 2, w, h };
}

export function addPresentationImage(slide: Slide, data: string, frame: Frame, fit = "contain", objectName?: string) {
  const ratio = presentationImageRatio(data);
  if (fit === "cover") {
    // PptxGenJS derives the source ratio from w/h and the final frame from sizing.w/h.
    slide.addImage({ ...frame, data, objectName, w: ratio, h: 1, sizing: { type: "cover", w: frame.w, h: frame.h } });
  } else {
    slide.addImage({ ...containPresentationImage(frame, ratio), data, objectName });
  }
}

/** Keep editable export media small without altering source assets or PNG transparency. */
export async function preparePresentationImages<T extends { data: string }>(images: T[]): Promise<T[]> {
  const prepared: T[] = [];
  // Decode one image at a time to bound memory use on decks with many attachments.
  for (const image of images) {
    let output = image;
    if (/^(?:data:)?image\/png;base64,/.test(image.data) && image.data.length > 512 * 1024) {
      try {
        const bytes = Buffer.from(image.data.split(",", 2)[1]!, "base64");
        const { width, height } = imageSize(bytes);
        if (width && height && width * height <= 16_000_000) {
          const raster = await Jimp.read(bytes);
          if (!raster.hasAlpha()) {
            const jpeg = await raster.getBuffer(JimpMime.jpeg, { quality: 88 });
            if (jpeg.length < bytes.length) output = { ...image, data: `image/jpeg;base64,${jpeg.toString("base64")}` };
          }
        }
      } catch { /* Keep the original if this encoder cannot read it. */ }
    }
    prepared.push(output);
  }
  return prepared;
}
