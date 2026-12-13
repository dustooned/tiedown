import { describe, expect, it } from 'vitest';
import { lightingChanges, sampleLighting } from './light-check';

function sample(x: number, shadow: boolean, part = 1) {
  const width = 80, height = 40;
  const ids = new Uint8Array(width * height), line = new Uint8ClampedArray(ids.length * 4);
  const data = line.slice(), lit = line.slice();
  for (let y = 8; y < 28; y++) for (let dx = 0; dx < 24; dx++) {
    const i = y * width + x + dx;
    ids[i] = part;
    data.set([200, 160, 130, 255], i * 4);
    lit.set(shadow && dx > 11 ? [130, 110, 95, 255] : [200, 160, 130, 255], i * 4);
  }
  return sampleLighting(new Set([1]), ids, { width, height, data } as ImageData, lit, line);
}

describe('lighting continuity', () => {
  it('follows the lighting relative to the moving swatch', () => {
    expect(lightingChanges([sample(4, true), sample(14, true), sample(28, true)])).toEqual([]);
  });

  it('marks the middle drawing of a flicker once, or the first drawing of a lasting jump', () => {
    const marked = { exposure: 1, part: 1, spot: { x: 14, y: 8, width: 24, height: 20 } };
    expect(lightingChanges([sample(4, true), sample(14, false), sample(28, true)])).toEqual([{ ...marked, kind: 'flicker' }]);
    expect(lightingChanges([sample(4, true), sample(14, false), sample(28, false)])).toEqual([{ ...marked, kind: 'jump' }]);
  });

  it('does not assume a lighting change when a swatch is absent during a pose', () => {
    expect(lightingChanges([sample(4, true), sample(14, false, 0), sample(28, true)])).toEqual([]);
  });
});
