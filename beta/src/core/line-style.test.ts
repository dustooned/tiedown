import { describe, expect, it } from 'vitest';
import { App } from '../ui/app';
import { lineStyleOf, linesRecoloured, newProject, type Project } from './project';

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
  it('undoes a toggle on the current shot after an unfinished strength edit on another shot', () => {
    const app = new App(), first = newProject('First', 32, 32), second = newProject('Second', 32, 32);
    first.lineStyle = { on: true, mix: 20 };
    second.lineStyle = { on: true, mix: 75 };
    app.load(first);
    app.setLineStyle({ mix: 40 }, false);
    app.load(second);
    app.setLineStyle({ on: false });
    expect(app.undo()).toBe('Line colour');
    expect(second.lineStyle).toEqual({ on: true, mix: 75 });
  });
});
