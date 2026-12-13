import { describe, expect, it } from 'vitest';
import { groupSequences, holds, missingNumbers, naturalCompare } from './sequence';
import { areas, comparePartAreas, sizeChange, updateFillFlag } from './check';
import { exposureAt, exposureStarts, moveCorner, newProject, placeAt, placedPoints, setKey, type Shape } from './project';
import { detectDevice } from './device';
import { History } from './history';
import { fadeOutline, outlinePoints, posedLightPath, setTangent } from './lightpath';

describe('sequences', () => {
  it('sorts by the number in the name', () => {
    expect(['f10.png', 'f2.png', 'f1.png'].sort(naturalCompare)).toEqual(['f1.png', 'f2.png', 'f10.png']);
  });
  it('groups several name patterns, largest first', () => {
    const g = groupSequences(['walk_1.png', 'bg.png', 'walk_2.png', 'walk_3.png']);
    expect(g[0]).toEqual(['walk_1.png', 'walk_2.png', 'walk_3.png']);
    expect(g[1]).toEqual(['bg.png']);
  });
  it('finds missing numbers when numbering starts at 1001', () => {
    expect(missingNumbers(['a1001.png', 'a1002.png', 'a1005.png'])).toEqual([1003, 1004]);
  });
  it('turns identical frames in a row into one hold', () => {
    expect(holds(['a', 'a', 'b', 'b', 'b', 'a'], (x, y) => x === y)).toEqual([
      { index: 0, length: 2 }, { index: 2, length: 3 }, { index: 5, length: 1 },
    ]);
  });
});

describe('check', () => {
  it('flags big size changes and missing parts', () => {
    expect(sizeChange('Skin', 1000, 1100)).toBeNull();
    expect(sizeChange('Skin', 1000, 1600)).toBe('Fill coverage for Skin is 60% higher than on the reference drawing');
    expect(sizeChange('Hair', 1000, 0)).toBe('No paint found for Hair on this drawing');
    expect(updateFillFlag('Eyes shrank by 50%')).toBe('Fill coverage for Eyes is 50% lower than on the reference drawing');
  });
  it('compares paint part by part', () => {
    const a = new Uint8Array(1000).fill(1), b = new Uint8Array(1000).fill(1);
    b.fill(0, 0, 600);
    expect(comparePartAreas(areas(a), areas(b), () => 'Skin')).toEqual({ swatch: 1, reason: 'Fill coverage for Skin is 60% lower than on the reference drawing' });
  });
});

describe('timing and keys', () => {
  it('finds the exposure under a frame', () => {
    const p = newProject('t', 10, 10);
    p.exposures = [{ drawing: 0, length: 2 }, { drawing: 1, length: 3 }];
    expect(exposureStarts(p)).toEqual([1, 3]);
    expect(exposureAt(p, 1)).toBe(0);
    expect(exposureAt(p, 3)).toBe(1);
    expect(exposureAt(p, 5)).toBe(1);
  });
  it('interpolates keys between drawings and holds outside them', () => {
    const s: Shape = { id: 1, light: 'shadow', part: 0, pts: [], soft: 0, strength: 100, remove: false, keys: [] };
    setKey(s, { at: 4, dx: 10, dy: 0, scale: 1 });
    setKey(s, { at: 0, dx: 0, dy: 0, scale: 1 });
    expect(s.keys.map((k) => k.at)).toEqual([0, 4]);
    expect(placeAt(s.keys, 2).dx).toBe(5);
    expect(placeAt(s.keys, 9).dx).toBe(10);
  });
  it('interpolates a changed corner from a legacy key and holds the outline on repeated frames', () => {
    const p = newProject('t', 40, 40);
    p.exposures = [{ drawing: 0, length: 3 }, { drawing: 1, length: 2 }, { drawing: 2, length: 4 }];
    const s: Shape = {
      id: 1, light: 'shadow', part: 0, pts: [[0, 0], [10, 0], [10, 10], [0, 10]],
      soft: 0, strength: 100, remove: false, keys: [{ at: 0, dx: 0, dy: 0, scale: 1 }],
    };
    setKey(s, moveCorner(s, placeAt(s.keys, 2), 1, 4, -6));
    const frame = (f: number) => placedPoints(s, exposureAt(p, f));
    expect(frame(1)).toEqual(s.pts);
    expect(frame(4)).toEqual([[0, 0], [12, -3], [10, 10], [0, 10]]);
    expect(frame(5)).toEqual(frame(4));
    expect(frame(6)).toEqual([[0, 0], [14, -6], [10, 10], [0, 10]]);
    expect(frame(9)).toEqual(frame(6));
  });
  it('moves a corner in drawing pixels even when its pose is scaled and translated', () => {
    const s: Shape = {
      id: 1, light: 'shadow', part: 0, pts: [[0, 0], [10, 0], [10, 10], [0, 10]],
      soft: 0, strength: 100, remove: false, keys: [{ at: 0, dx: 3, dy: 4, scale: 2 }],
    };
    const before = placedPoints(s, 0);
    setKey(s, moveCorner(s, placeAt(s.keys, 0), 2, 6, -4));
    expect(placedPoints(s, 0)).toEqual([before[0], before[1], [24, 15], before[3]]);
    expect(s.pts[2]).toEqual([10, 10]);
  });
  it('interpolates curve handles from a sharp key while keeping the anchors fixed', () => {
    const s: Shape = {
      id: 1, light: 'shadow', part: 0, pts: [[0, 0], [40, 0], [40, 40], [0, 40]],
      soft: 0, strength: 100, remove: false, keys: [{ at: 0, dx: 0, dy: 0, scale: 2 }],
    };
    setKey(s, setTangent(s, placeAt(s.keys, 2), 0, 12, -20));
    expect(outlinePoints(posedLightPath(s, 0))).toEqual(placedPoints(s, 0));
    expect(posedLightPath(s, 1).tangents?.[0]).toEqual([6, -10]);
    const path = posedLightPath(s, 2);
    expect(path.points).toEqual(placedPoints(s, 0));
    expect(path.tangents?.[0]).toEqual([12, -20]);
    expect(outlinePoints(path).some(([, y]) => y < -20)).toBe(true);
  });
  it('puts the fade guide outside the solid outline and respects the directional offset', () => {
    const points = [[0, 0], [10, 0], [10, 10], [0, 10]] as const;
    expect(fadeOutline(points, 2, 5, 0)).toEqual([[3, -2], [17, -2], [17, 12], [3, 12]]);
    expect(fadeOutline([...points].reverse(), 2, 5, 0)).toEqual([[3, 12], [17, 12], [17, -2], [3, -2]]);
  });
});

describe('device', () => {
  it('treats an iPad as Lite', () => {
    expect(detectDevice({ userAgent: 'Macintosh', maxTouchPoints: 5, deviceMemory: 8, hardwareConcurrency: 8 }).profile).toBe('lite');
    expect(detectDevice({ deviceMemory: 16, hardwareConcurrency: 12 }).profile).toBe('full');
  });
});

describe('history', () => {
  it('undoes and redoes', () => {
    let v = 0;
    const h = new History();
    h.push({ label: 'add', undo: () => { v = 0; }, redo: () => { v = 1; } });
    v = 1;
    expect(h.undo()).toBe('add');
    expect(v).toBe(0);
    h.redo();
    expect(v).toBe(1);
  });
});
