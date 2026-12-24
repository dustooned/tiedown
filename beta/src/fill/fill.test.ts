import { describe, expect, it } from 'vitest';
import { fillFrom, isBackground, prepareFill } from './fill';

describe('isBackground', () => {
  const ring = (w: number, h: number, x0: number, y0: number, x1: number, y1: number) => {
    const a = new Uint8Array(w * h);
    for (let x = x0; x <= x1; x++) { a[y0 * w + x] = 255; a[y1 * w + x] = 255; }
    for (let y = y0; y <= y1; y++) { a[y * w + x0] = 255; a[y * w + x1] = 255; }
    return a;
  };
  it('tells the space around a drawing from a part inside it or cut off by the edge', () => {
    const w = 80, h = 60, a = ring(w, h, 20, 15, 60, 45);
    // A body cut off by the bottom edge.
    for (let x = 5; x <= 75; x++) a[40 * w + x] = 255;
    for (let y = 40; y < h; y++) { a[y * w + 5] = 255; a[y * w + 75] = 255; }
    const map = prepareFill(a, w, h, { threshold: 24, gap: 0, under: 0 });
    expect(isBackground(fillFrom(map, 2, 2)!, w, h)).toBe(true);
    expect(isBackground(fillFrom(map, 40, 30)!, w, h)).toBe(false);
    expect(isBackground(fillFrom(map, 40, 55)!, w, h)).toBe(false);
  });
});
