import { describe, expect, it } from 'vitest';
import { App } from '../ui/app';
import { newProject, type Drawing } from './project';

function shot() {
  const app = new App(), p = newProject('Palette', 1, 1);
  const d: Drawing = { id: 'd1', paint: new Uint8Array(1), rev: 0,
    line: { width: 1, height: 1, colorSpace: 'srgb', data: new Uint8ClampedArray(4) } };
  p.drawings.push(d);
  p.exposures.push({ drawing: 0, length: 1 });
  app.load(p);
  return { app, p, d };
}

describe('swatch palette', () => {
  it('starts with one independent swatch and selects the nearest swatch after removal', () => {
    const { app, p } = shot();
    expect(p.swatches).toHaveLength(1);
    expect(app.removeSwatch(1)).toMatch(/Keep one/);
    const first = app.addSwatch('#123456');
    const second = app.addSwatch('#654321');
    app.selectSwatch(first);
    expect(app.removeSwatch(first)).toBeNull();
    expect(app.swatch).toBe(second);
    expect(app.undo()).toBe('Remove swatch');
    expect(p.swatches.map((s) => s.id)).toEqual([1, first, second]);
    expect(app.swatch).toBe(first);
    expect(app.redo()).toBe('Remove swatch');
    expect(p.swatches.map((s) => s.id)).toEqual([1, second]);
  });

  it('keeps paint and ink bindings and removes inactive Repeat Fills links before reusing an ID', () => {
    const { app, p, d } = shot(), id = app.addSwatch('#123456');
    d.paint[0] = id;
    expect(app.removeSwatch(id)).toMatch(/paint/);
    expect(d.paint[0]).toBe(id);
    d.paint[0] = 0;
    p.inkColors = { [id]: '#123456' };
    expect(app.removeSwatch(id)).toMatch(/line colour/);
    p.inkColors = undefined;
    p.seeds[0] = [{ x: 0, y: 0, swatch: id, area: 1 }];
    p.flags[0] = 'old flag';
    p.fillReview = { 0: { swatch: id, reference: 0 } };
    expect(app.removeSwatch(id)).toBeNull();
    expect(p.seeds[0]).toBeUndefined();
    expect(p.fillReview[0]).toBeUndefined();
    expect(p.flags[0]).toBeUndefined();
    expect(app.undo()).toBe('Remove swatch');
    expect(p.seeds[0]?.[0]?.swatch).toBe(id);
    expect(app.redo()).toBe('Remove swatch');
    expect(app.addSwatch('#654321')).toBe(id);
    expect(p.seeds[0]).toBeUndefined();
  });

  it('duplicates the look independently from the original imported pigment and linked artwork', () => {
    const { app, p, d } = shot(), original = p.swatches[0]!;
    original.sourceRgb = 0x9fd4c9;
    original.grad = { kind: 'radial', angle: 90, color2: '#999999' };
    original.shadowColor = '#123456';
    d.paint[0] = original.id;
    const id = app.duplicateSwatch(original.id);
    const copy = p.swatches[1]!;
    expect(copy).toMatchObject({ id, color: original.color, grad: original.grad, shadowColor: '#123456' });
    expect(copy.grad).not.toBe(original.grad);
    expect(copy.sourceRgb).toBeUndefined();
    expect(d.paint[0]).toBe(original.id);
  });
});
