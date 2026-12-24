import { describe, expect, it } from 'vitest';
import { despeckle } from './images';

describe('despeckle', () => {
  it('clears lone faint dots and keeps strokes and solid dots', () => {
    const w = 20, h = 10, d = new Uint8ClampedArray(w * h * 4);
    const set = (x: number, y: number, a: number) => { d[(y * w + x) * 4 + 3] = a; };
    set(2, 2, 90); set(3, 2, 60);            // faint speck pair
    set(10, 5, 255);                          // solid single dot: kept
    for (let x = 5; x < 15; x++) set(x, 8, 80); // faint but long stroke: kept
    expect(despeckle(d, w, h)).toBe(2);
    expect(d[(2 * w + 2) * 4 + 3]).toBe(0);
    expect(d[(5 * w + 10) * 4 + 3]).toBe(255);
    expect(d[(8 * w + 9) * 4 + 3]).toBe(80);
  });
});
