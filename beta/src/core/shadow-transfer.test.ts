import { describe, expect, it } from 'vitest';
import { newProject, placedPoints, setKey, type Shape } from './project';
import { connectedPart, shadowSuggestionApplies, trackedLight, trackedPose, warpShadows } from './shadow-transfer';

function shot() {
  const p = newProject('Shadows', 32, 24);
  for (let i = 0; i < 4; i++) {
    const paint = new Uint8Array(32 * 24);
    for (let y = 5; y < 15; y++) paint.fill(1, y * 32 + 8 + 2 * i, y * 32 + 20 + 2 * i);
    // Another disconnected area shares the paint swatch.
    paint[18 * 32 + 18] = 1;
    p.drawings.push({ id: String(i), line: { width: 32, height: 24 } as ImageData, paint, rev: 0 });
    p.exposures.push({ drawing: i, length: i + 2 });
  }
  const shape: Shape = { id: 1, light: 'shadow', part: 1, soft: 2, strength: 100, remove: false,
    pts: [[14, 5], [20, 5], [20, 14], [14, 14]], keys: [{ at: 0, dx: 0, dy: 0, scale: 1 }] };
  p.shapes.push(shape);
  return { p, shape };
}

describe('shadow suggestions', () => {
  it('transfers from an approved key, skips approved targets, and clips to the matched component', () => {
    const { p, shape } = shot();
    expect(warpShadows(p, shape, 0)).toEqual([]);
    p.approved = { 0: true, 2: true };
    p.drawings[3]!.paint.fill(0);
    const [suggestion, ...rest] = warpShadows(p, shape, 0);
    expect(rest).toEqual([]);
    expect(suggestion).toMatchObject({ at: 1, from: 0, points: [[16, 5], [22, 5], [22, 14], [16, 14]] });
    const m = connectedPart(p.drawings[1]!.paint, p.width, 1, suggestion!.anchor)!;
    expect(m.bounds).toEqual([10, 5, 22, 15]);
    expect(m.pixels).toHaveLength(120);
    expect(m.pixels).not.toContain(18 * 32 + 18);
  });

  it('keeps accepted suggestions separate and lets manual keys take precedence', () => {
    const { p, shape } = shot();
    p.approved[0] = true;
    const first = warpShadows(p, shape, 0)[0]!;
    const accepted = { ...first, accepted: true as const };
    p.shadowSuggestions = [accepted];
    expect(warpShadows(p, shape, 0).map((s) => s.at)).toEqual([2, 3]);
    shape.keys.push({ at: 2, dx: 4, dy: 0, scale: 1 });
    expect(warpShadows(p, shape, 0)).toEqual([]);
    expect(shadowSuggestionApplies(p, accepted, shape)).toBe(true);
    shape.keys.push({ at: 1, dx: 2, dy: 0, scale: 1 });
    expect(shadowSuggestionApplies(p, accepted, shape)).toBe(false);
  });

  it('tracks from the earlier key, keeps manual placements, and reports a lost matte after an edit', () => {
    const { p, shape } = shot();
    shape.tracking = true;
    expect(trackedLight(p, shape, 0)).toBeUndefined();
    expect(trackedLight(p, shape, 1)?.points).toEqual([[16, 5], [22, 5], [22, 14], [16, 14]]);
    const pose = trackedPose(p, shape, 1);
    expect(placedPoints(shape, 1, pose)).toEqual(trackedLight(p, shape, 1)?.points);
    setKey(shape, { ...pose, dx: pose.dx + 1 });
    expect(trackedLight(p, shape, 1)).toBeUndefined();
    expect(trackedLight(p, shape, 2)?.points[0]).toEqual([19, 5]);
    p.drawings[2]!.paint.fill(0);
    p.drawings[2]!.rev++;
    expect(trackedLight(p, shape, 2)).toBeNull();
  });
});
