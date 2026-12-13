import { describe, expect, it } from 'vitest';
import { groupSequences, holds, missingNumbers, naturalCompare } from './sequence';
import { compareDrawings, sizeChange } from './check';
import { exposureAt, exposureStarts, newProject, placeAt, setKey, type Shape } from './project';
import { detectDevice } from './device';
import { History } from './history';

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
    expect(sizeChange('Skin', 1000, 1600)).toBe('Skin grew by 60%');
    expect(sizeChange('Hair', 1000, 0)).toBe('Hair was not found here');
  });
  it('compares paint part by part', () => {
    const a = new Uint8Array(1000).fill(1), b = new Uint8Array(1000).fill(1);
    b.fill(0, 0, 600);
    expect(compareDrawings(a, b, () => 'Skin')).toBe('Skin shrank by 60%');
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
