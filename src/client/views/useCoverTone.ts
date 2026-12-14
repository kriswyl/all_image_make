import { useEffect, useMemo, useState, type CSSProperties } from "react";
import { useTheme } from "../theme";

type Rgb = [number, number, number];

interface CoverTone {
  start: string;
  end: string;
  ink: string;
  muted: string;
}

function averageTone(data: Uint8ClampedArray): Rgb | null {
  let r = 0, g = 0, b = 0, count = 0;
  for (let index = 0; index < data.length; index += 4) {
    if (data[index + 3]! < 128) continue;
    const pr = data[index]!, pg = data[index + 1]!, pb = data[index + 2]!;
    const luma = pr * 0.299 + pg * 0.587 + pb * 0.114;
    if (luma < 24 || luma > 236) continue;
    r += pr; g += pg; b += pb; count += 1;
  }
  return count >= 8 ? [r / count, g / count, b / count] : null;
}

function mix(color: Rgb, surface: Rgb, surfaceShare: number): Rgb {
  const channel = (index: 0 | 1 | 2) =>
    Math.round(color[index] * (1 - surfaceShare) + surface[index] * surfaceShare);
  return [channel(0), channel(1), channel(2)];
}

function luminance([r, g, b]: Rgb) {
  const linear = (value: number) => {
    const srgb = value / 255;
    return srgb <= 0.04045 ? srgb / 12.92 : ((srgb + 0.055) / 1.055) ** 2.4;
  };
  return 0.2126 * linear(r) + 0.7152 * linear(g) + 0.0722 * linear(b);
}

export function toneFrom(rgb: Rgb, dark: boolean): CoverTone {
  const surface: Rgb = dark ? [25, 26, 31] : [255, 255, 255];
  const start = mix(rgb, surface, 0.82);
  const end = mix(rgb, surface, 0.9);
  const darkInk: Rgb = [25, 27, 34];
  const lightInk: Rgb = [244, 245, 249];
  const contrast = (foreground: Rgb, background: Rgb) => {
    const a = luminance(foreground), b = luminance(background);
    return (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);
  };
  const worst = (ink: Rgb) => Math.min(contrast(ink, start), contrast(ink, end));
  const lightText = worst(lightInk) > worst(darkInk);
  const color = (value: Rgb) => `rgb(${value.join(", ")})`;
  return {
    start: color(start),
    end: color(end),
    ink: color(lightText ? lightInk : darkInk),
    muted: color(lightText ? [190, 193, 205] : [72, 76, 88]),
  };
}

/** Read a small color sample once per cover. Changing the theme remixes the saved sample. */
export function useCoverTone(src: string | null | undefined): CSSProperties | undefined {
  const { resolved } = useTheme();
  const [sample, setSample] = useState<{ src: string; rgb: Rgb } | null>(null);

  useEffect(() => {
    if (!src) return;
    const image = new Image();
    image.crossOrigin = "anonymous";
    image.onload = () => {
      const canvas = document.createElement("canvas");
      canvas.width = canvas.height = 24;
      const ctx = canvas.getContext("2d");
      if (!ctx) return;
      try {
        ctx.drawImage(image, 0, 0, 24, 24);
        const rgb = averageTone(ctx.getImageData(0, 0, 24, 24).data);
        setSample(rgb ? { src, rgb } : null);
      } catch {
        setSample(null);
      }
    };
    image.onerror = () => setSample(null);
    image.src = src;
    return () => { image.onload = null; image.onerror = null; };
  }, [src]);

  return useMemo(() => {
    if (!sample || sample.src !== src) return undefined;
    const tone = toneFrom(sample.rgb, resolved === "dark");
    return {
      "--music-stage-start": tone.start,
      "--music-stage-end": tone.end,
      "--music-stage-ink": tone.ink,
      "--music-stage-muted": tone.muted,
    } as CSSProperties;
  }, [sample, src, resolved]);
}
