import { describe, expect, it } from 'vitest';
import { HAND_PAINT, paintOwner, REPEATED_PAINT } from '../core/fill-ownership';
import { newProject, ORIGINAL_PAINT } from '../core/project';
import { App } from '../ui/app';

const width = 32, height = 20;
const cell = (x: number, y: number) => y * width + x;

function shot() {
  const p = newProject('Eraser test', width, height);
  const ink = new Uint8ClampedArray(width * height * 4);
  for (let y = 0; y < height; y++) ink[cell(15, y) * 4 + 3] = 255;
  p.drawings = ['first', 'second'].map((id) => ({
    id, line: { width, height, data: ink.slice(), colorSpace: 'srgb' }, paint: new Uint8Array(width * height), rev: 0,
  }));
  p.exposures = [{ drawing: 0, length: 2 }, { drawing: 1, length: 3 }];
  p.range = [1, 5];
  const app = new App();
  app.load(p);
  app.fillInside = false;
  app.setFillOptions({ gap: 0 });
  return { app, p, ink };
}

describe('Whole area eraser', () => {
  it('clears paint under the edge without crossing the line, and keeps the correction through Repeat Fills', () => {
    const { app, p, ink } = shot();
    app.fillAt(7, 10);
    app.fillAt(24, 10);
    app.carryFills();
    const drawing = p.drawings[1]!, firstPaint = p.drawings[0]!.paint.slice();
    const left = cell(7, 10), right = cell(24, 10), edge = cell(15, 10), accent = cell(5, 9);
    app.setFrame(4);
    app.brushSize = 1;
    app.swatch = 2;
    app.brush([[5, 9]], false);
    expect(paintOwner(drawing.paintOwners, left)).toBe(REPEATED_PAINT);
    expect(drawing.paint[edge]).toBe(1);

    expect(app.eraseAreaAt(7, 10)).toBe(true);
    expect([drawing.paint[left], drawing.paint[edge], drawing.paint[right], drawing.paint[accent]]).toEqual([0, 0, 1, 2]);
    expect(drawing.line.data).toEqual(ink);
    expect(p.drawings[0]!.paint).toEqual(firstPaint);
    expect(app.activeFillSeeds(1).map(seed => seed.x)).toEqual([24]);

    expect(app.undo()).toBe('Erase area');
    expect(drawing.paint[left]).toBe(1);
    expect(drawing.paint[edge]).toBe(1);
    expect(paintOwner(drawing.paintOwners, left)).toBe(REPEATED_PAINT);
    expect(app.redo()).toBe('Erase area');
    app.setFrame(1);
    app.carryFills();
    expect(drawing.paint[left]).toBe(0);
    expect(paintOwner(drawing.paintOwners, left)).toBe(HAND_PAINT);
    expect(drawing.paint[right]).toBe(1);
  });

  it('clears one connected imported pigment even when adjacent pigments share its paint byte', () => {
    const { app, p } = shot();
    const d = p.drawings[0]!, data = new Uint8ClampedArray(width * height * 4);
    const pixels = [cell(4, 7), cell(5, 7), cell(6, 7), cell(10, 7)];
    for (const i of pixels) {
      d.paint[i] = ORIGINAL_PAINT;
      data.set([i === pixels[2] ? 90 : 145, 30, 90, i === pixels[1] ? 110 : 255], i * 4);
    }
    d.sourceFill = { image: { width, height, data, colorSpace: 'srgb' }, png: new Blob() };

    expect(app.eraseAreaAt(4, 7)).toBe(true);
    expect(pixels.map(i => d.paint[i])).toEqual([0, 0, ORIGINAL_PAINT, ORIGINAL_PAINT]);
    expect(app.eraseAreaAt(4, 7)).toBe(false);
    expect(app.undo()).toBe('Erase area');
    expect(pixels.map(i => d.paint[i])).toEqual(pixels.map(() => ORIGINAL_PAINT));
  });
});
