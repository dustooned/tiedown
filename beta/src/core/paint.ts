import { ORIGINAL_PAINT, type Drawing, type Swatch } from './project';

/** Read the RGB channels at a byte offset as a packed number. */
export function pixelRgb(data: Uint8ClampedArray, offset: number): number {
  return (data[offset]! << 16) | (data[offset + 1]! << 8) | data[offset + 2]!;
}

export function hexRgb(hex: string): number {
  const value = hex.slice(1);
  return parseInt(value.length === 3 ? value.split('').map((x) => x + x).join('') : value, 16);
}

export function automaticShadowTone(base: string): string {
  const rgb = hexRgb(base), channels = [rgb >> 16, (rgb >> 8) & 255, rgb & 255];
  const grey = channels[0]! * .2126 + channels[1]! * .7152 + channels[2]! * .0722;
  return '#' + channels.map((value) => Math.round((value * .72 + grey * .28) * .63).toString(16).padStart(2, '0')).join('');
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
  const unchanged = new Map<number, number>();
  for (const s of swatches) {
    const look = drawing.paintLooks?.[s.id] ?? s;
    if (!look.grad && s.sourceRgb !== undefined && s.sourceRgb === hexRgb(look.color)) unchanged.set(s.id, s.sourceRgb);
  }
  return drawing.paint.every((code, index) => {
    const offset = index * 4;
    if (!source[offset + 3]) return code === 0;
    if (drawing.matteFeather?.[code]) return false;
    return code === ORIGINAL_PAINT || unchanged.get(code) === pixelRgb(source, offset);
  });
}
