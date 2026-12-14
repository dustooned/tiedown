import { pixelRgb } from '../core/paint';
import { nextSwatchId, ORIGINAL_PAINT, type Project } from '../core/project';

// Keep the complete RGBA plane and link the first 24 solid colours to editable parts.
export function mapSourcePaint(p: Project, image: ImageData, colors: Map<number, number>): Uint8Array<ArrayBuffer> {
  const paint = new Uint8Array(p.width * p.height), data = image.data;
  for (let i = 0; i < paint.length; i++) {
    const offset = i * 4, alpha = data[offset + 3]!;
    if (!alpha) continue;
    const rgb = pixelRgb(data, offset);
    let id = colors.get(rgb);
    if (id === undefined && alpha >= 128 && colors.size < 24) {
      id = nextSwatchId(p);
      p.swatches.push({ id, name: `Color ${id}`, color: `#${rgb.toString(16).padStart(6, '0')}`, grad: null, sourceRgb: rgb });
      colors.set(rgb, id);
    }
    paint[i] = id ?? ORIGINAL_PAINT;
  }
  return paint;
}
