/** Turning picture files into line art TieDown can fill. */

export const PICTURE = /\.(png|jpe?g|webp)$/i;

export function imagePng(img: ImageData): Promise<Blob> {
  const canvas = document.createElement('canvas');
  canvas.width = img.width; canvas.height = img.height;
  canvas.getContext('2d')!.putImageData(img, 0, 0);
  return new Promise((resolve, reject) => canvas.toBlob((blob) => blob ? resolve(blob) : reject(new Error('Could not make a PNG.'))));
}

export async function decode(blob: Blob): Promise<ImageData> {
  const bmp = await createImageBitmap(blob);
  const c = document.createElement('canvas');
  c.width = bmp.width; c.height = bmp.height;
  const x = c.getContext('2d', { willReadFrequently: true })!;
  x.drawImage(bmp, 0, 0);
  bmp.close();
  return x.getImageData(0, 0, c.width, c.height);
}

/** Preserve the file's pixel placement when a 2Dope plane is smaller than its drawing page. */
export async function decodePlane(blob: Blob, w: number, h: number): Promise<ImageData> {
  const image = await decode(blob);
  if (image.width === w && image.height === h) return image;
  const plane = new ImageData(w, h);
  const bytes = Math.min(w, image.width) * 4;
  for (let y = 0; y < Math.min(h, image.height); y++) {
    const row = y * image.width * 4;
    plane.data.set(image.data.subarray(row, row + bytes), y * w * 4);
  }
  return plane;
}

/** True when nothing in the picture is see-through (a white background, a JPG). */
export function isOpaque(img: ImageData): boolean {
  const d = img.data;
  for (let i = 3; i < d.length; i += 4 * 7) if (d[i]! < 250) return false;
  return true;
}

/**
 * Lift dark line art off a light background: darkness becomes the line's opacity, and the line
 * keeps its own colour. Fill finds lines by opacity, so a white background has to go first.
 */
export function removeWhite(img: ImageData): ImageData {
  const out = new ImageData(img.width, img.height);
  const s = img.data, d = out.data;
  for (let i = 0; i < s.length; i += 4) {
    const r = s[i]!, g = s[i + 1]!, b = s[i + 2]!;
    const lum = 0.299 * r + 0.587 * g + 0.114 * b;
    const a = Math.max(0, Math.min(255, Math.round((235 - lum) * (255 / 200))));
    const k = a > 0 ? 255 / Math.max(1, a) : 0;
    // un-premultiply against white so the colour stays true at the soft edges
    d[i] = Math.max(0, Math.min(255, Math.round(255 - (255 - r) * k)));
    d[i + 1] = Math.max(0, Math.min(255, Math.round(255 - (255 - g) * k)));
    d[i + 2] = Math.max(0, Math.min(255, Math.round(255 - (255 - b) * k)));
    d[i + 3] = a;
  }
  return out;
}

/** Shrink a picture so its longest side fits `max` (Lite devices). */
export function fit(img: ImageData, max: number): ImageData {
  const s = Math.min(1, max / Math.max(img.width, img.height));
  if (s >= 1) return img;
  const src = document.createElement('canvas');
  src.width = img.width; src.height = img.height;
  src.getContext('2d')!.putImageData(img, 0, 0);
  const c = document.createElement('canvas');
  c.width = Math.round(img.width * s); c.height = Math.round(img.height * s);
  const x = c.getContext('2d', { willReadFrequently: true })!;
  x.imageSmoothingQuality = 'high';
  x.drawImage(src, 0, 0, c.width, c.height);
  return x.getImageData(0, 0, c.width, c.height);
}

/** A few strong colours from a picture, for "suggest swatches" from concept art. */
export function suggestColors(img: ImageData, count = 6): string[] {
  const bins = new Map<number, { n: number; r: number; g: number; b: number }>();
  const d = img.data;
  const step = Math.max(1, Math.floor(d.length / 4 / 40000)) * 4;
  for (let i = 0; i < d.length; i += step) {
    if (d[i + 3]! < 200) continue;
    const r = d[i]!, g = d[i + 1]!, b = d[i + 2]!;
    const k = ((r >> 5) << 6) | ((g >> 5) << 3) | (b >> 5);
    const e = bins.get(k) ?? { n: 0, r: 0, g: 0, b: 0 };
    e.n++; e.r += r; e.g += g; e.b += b;
    bins.set(k, e);
  }
  const picks: [number, number, number][] = [];
  for (const e of [...bins.values()].sort((a, b) => b.n - a.n)) {
    const c: [number, number, number] = [e.r / e.n, e.g / e.n, e.b / e.n];
    if (picks.every((p) => Math.hypot(p[0] - c[0], p[1] - c[1], p[2] - c[2]) > 48)) picks.push(c);
    if (picks.length >= count) break;
  }
  return picks.map(toHex);
}

export function toHex([r, g, b]: [number, number, number]): string {
  return '#' + [r, g, b].map((v) => Math.round(v).toString(16).padStart(2, '0')).join('');
}
