import { describe, expect, it } from 'vitest';
import { newProject, type Drawing } from './project';
import { refreshTwoDopeProject } from './source-refresh';

const drawing = (id: string, value: number): Drawing => ({ id, rev: 0, paint: Uint8Array.of(1),
  line: { width: 1, height: 1, data: Uint8ClampedArray.of(value, 0, 0, 255) } as ImageData });
function fixture() {
  const p = newProject('Shot', 1, 1);
  p.swatches = [{ id: 1, name: 'Skin', color: '#884422', sourceRgb: 0x884422, grad: null }];
  p.drawings = [drawing('a', 30), drawing('b', 60), drawing('c', 90)];
  p.exposures = [{ drawing: 0, length: 2 }, { drawing: 1, length: 3 }, { drawing: 2, length: 2 }];
  p.range = [1, 7];
  return p;
}

describe('2Dope source refresh', () => {
  it('matches stable pixels and retimes keys while flagging changed art', () => {
    const old = fixture(), next = fixture();
    old.drawings[0]!.paint[0] = 0;
    old.approved[0] = true;
    old.shapes = [{ id: 1, light: 'shadow', part: 1, pts: [[0,0],[1,0],[1,1]], soft: 0, strength: 100, remove: false,
      keys: [{ at: 0, dx: 10, dy: 0, scale: 1 }, { at: 1, dx: 20, dy: 0, scale: 1 }, { at: 2, dx: 30, dy: 0, scale: 1 }] }];
    next.drawings = [drawing('new-c', 90), drawing('a', 30), drawing('b', 70)];
    const result = refreshTwoDopeProject(old, next);
    expect(result).toMatchObject({ matched: 2, flagged: 1, skippedKeys: 1 });
    expect(result.project.drawings[1]!.paint[0]).toBe(0);
    expect(result.project.approved[1]).toBe(true);
    expect(result.project.flags[2]).toContain('Source drawing changed');
    expect(result.project.shapes[0]?.keys.map((k) => [k.at, k.dx])).toEqual([[0,30],[1,10]]);
    expect(next.drawings[1]!.paint[0]).toBe(1);
  });

  it('leaves duplicate matches and reused-key counts for review', () => {
    const old = fixture(), next = fixture();
    old.drawings[2] = drawing('c', 60);
    next.drawings[1] = drawing('x', 60);
    next.drawings[2] = drawing('y', 60);
    old.shapes = [{ id: 1, light: 'shadow', part: 1, pts: [[0,0],[1,0],[1,1]], soft: 0, strength: 100, remove: false,
      keys: [{ at: 0, dx: 10, dy: 0, scale: 1 }] }];
    next.exposures.push({ drawing: 0, length: 2 });
    const result = refreshTwoDopeProject(old, next);
    expect(result.matched).toBe(1);
    expect(result.project.flags[0]).toContain('reused');
    expect(result.project.flags[1]).toContain('unmatched');
    expect(result.skippedKeys).toBe(1);
  });
});
