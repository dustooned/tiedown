import { describe, expect, it } from 'vitest';
import { nearestInk } from './snap';

function ink(width: number, height: number, points: [number, number, number][]) {
  const data = new Uint8ClampedArray(width * height * 4);
  for (const [x, y, alpha] of points) data[(y * width + x) * 4 + 3] = alpha;
  return { width, height, data };
}

describe('snap to line', () => {
  it('favors nearby visible ink and skips transparent or faint pixels', () => {
    const line = ink(20, 10, [[6, 4, 24], [10, 4, 120], [14, 4, 255]]);
    expect(nearestInk(line, 5.5, 4.5, 6)).toEqual([10.5, 4.5]);
    expect(nearestInk(line, 5.5, 4.5, 3)).toBeNull();
  });

  it('uses a circular radius, includes the boundary, and handles drawing edges', () => {
    const line = ink(10, 10, [[0, 0, 255], [3, 3, 255]]);
    expect(nearestInk(line, -1.5, 0.5, 2)).toEqual([0.5, 0.5]);
    expect(nearestInk(line, 5.5, 5.5, 2)).toBeNull();
    expect(nearestInk(line, -10, 0.5, 2)).toBeNull();
  });

  it('uses the stronger ink when two pixels are equally close', () => {
    const line = ink(10, 10, [[3, 5, 100], [5, 5, 240]]);
    expect(nearestInk(line, 4.5, 5.5, 2)).toEqual([5.5, 5.5]);
  });
});
