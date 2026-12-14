import { describe, expect, it } from 'vitest';
import { lineStyleOf, linesRecoloured, type Project } from './project';

const shot = (extra: Partial<Project>) => ({ drawings: [{ ink: undefined }], inkColors: {}, ...extra }) as unknown as Project;

describe('line style', () => {
  it('defaults older projects to on at full strength', () => {
    expect(lineStyleOf({})).toEqual({ on: true, matchFills: false, depth: 45, mix: 100 });
  });
  it('clamps saved values', () => {
    expect(lineStyleOf({ lineStyle: { on: true, mix: 250, depth: -3 } })).toMatchObject({ mix: 100, depth: 0 });
  });
  it('keeps colours saved but unused while switched off', () => {
    expect(linesRecoloured(shot({ inkColors: { 0: '#ff0000' } }), 0)).toBe(true);
    expect(linesRecoloured(shot({ inkColors: { 0: '#ff0000' }, lineStyle: { on: false } }), 0)).toBe(false);
    expect(linesRecoloured(shot({ inkColors: { 0: '#ff0000' }, lineStyle: { on: true, mix: 0 } }), 0)).toBe(false);
  });
  it('treats matching fills as recolouring', () => {
    expect(linesRecoloured(shot({}), 0)).toBe(false);
    expect(linesRecoloured(shot({ lineStyle: { on: true, matchFills: true } }), 0)).toBe(true);
  });
});
