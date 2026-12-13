import { ORIGINAL_PAINT, type Drawing, type Swatch } from './project';

/** Read the RGB channels at a byte offset as a packed number. */
export function pixelRgb(data: Uint8ClampedArray, offset: number): number {
  return (data[offset]! << 16) | (data[offset + 1]! << 8) | data[offset + 2]!;
}

export function hexRgb(hex: string): number {
  const value = hex.slice(1);
  return parseInt(value.length === 3 ? value.split('').map((x) => x + x).join('') : value, 16);
}

/** Paint retains source opacity where it still points to the original pigment. New paint is solid. */
export function paintAlpha(code: number, source: Uint8ClampedArray | undefined, offset: number, sourceRgb?: number): number {
  if (!code) return 0;
  if (source && (code === ORIGINAL_PAINT || (source[offset + 3] && pixelRgb(source, offset) === sourceRgb))) {
    return source[offset + 3]!;
  }
  return 255;
}

/** Usable for original-PNG export even after save/reopen, palette edits elsewhere, or Undo. */
export function preservesSourceFill(drawing: Drawing, swatches: readonly Swatch[]): boolean {
  const source = drawing.sourceFill?.image.data;
  if (!source) return false;
  const unchanged = new Map(swatches.filter((s) => !s.grad && s.sourceRgb === hexRgb(s.color)).map((s) => [s.id, s.sourceRgb]));
  return drawing.paint.every((code, index) => {
    const offset = index * 4;
    if (!source[offset + 3]) return code === 0;
    return code === ORIGINAL_PAINT || unchanged.get(code) === pixelRgb(source, offset);
  });
}
