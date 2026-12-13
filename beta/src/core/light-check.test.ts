import { describe, expect, it } from 'vitest';
import { lightingChanges, sampleLighting } from './light-check';
import { lightingReviewWindow } from './lighting-review';
import { newProject } from './project';

function sample(x: number, shadow: boolean, part = 1, red = 130) {
  const width = 80, height = 40;
  const ids = new Uint8Array(width * height), line = new Uint8ClampedArray(ids.length * 4);
  const data = line.slice(), lit = line.slice();
  for (let y = 8; y < 28; y++) for (let dx = 0; dx < 24; dx++) {
    const i = y * width + x + dx;
    ids[i] = part;
    data.set([200, 160, 130, 255], i * 4);
    lit.set(shadow && dx > 11 ? [red, 110, 95, 255] : [200, 160, 130, 255], i * 4);
  }
  return sampleLighting(new Set([1]), ids, { width, height, data } as ImageData, lit, line);
}

describe('lighting continuity', () => {
  it('follows the lighting relative to the moving swatch', () => {
    expect(lightingChanges([sample(4, true), sample(14, true), sample(28, true)])).toEqual([]);
  });

  it('marks the middle drawing of a flicker once, or the first drawing of a lasting jump', () => {
    const spot = (x: number) => ({ x, y: 8, width: 24, height: 20 });
    const marked = { exposure: 1, part: 1, spot: spot(14), referenceSpot: spot(4), signature: expect.any(String) };
    expect(lightingChanges([sample(4, true), sample(14, false), sample(28, true)])).toEqual([{ ...marked, kind: 'flicker', returnSpot: spot(28) }]);
    expect(lightingChanges([sample(4, true), sample(14, false), sample(28, false)])).toEqual([{ ...marked, kind: 'jump' }]);
  });

  it('keeps a dismissal tied to the measured lighting change', () => {
    const scan = (red: number) => lightingChanges([sample(4, true, 1, red), sample(14, false), sample(28, false)])[0]!.signature;
    expect(scan(130)).toBe(scan(130));
    expect(scan(130)).not.toBe(scan(100));
  });

  it('plays the return of a short flicker and keeps a long hold out of the loop', () => {
    const p = newProject('Timing', 80, 40);
    p.exposures = [{ drawing: 0, length: 11 }, { drawing: 1, length: 13 }, { drawing: 2, length: 48 }];
    const flicker = lightingChanges([sample(4, true), sample(14, false), sample(28, true)])[0]!;
    expect(lightingReviewWindow(p, flicker)).toEqual({ start: 6, end: 30, includeReturn: true });
    p.exposures[1]!.length = 48;
    expect(lightingReviewWindow(p, flicker)).toEqual({ start: 6, end: 17, includeReturn: false });
  });

  it('does not assume a lighting change when a swatch is absent during a pose', () => {
    expect(lightingChanges([sample(4, true), sample(14, false, 0), sample(28, true)])).toEqual([]);
  });
});
