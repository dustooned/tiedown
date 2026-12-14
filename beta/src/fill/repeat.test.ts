import { describe, expect, it } from 'vitest';
import { HAND_PAINT, paintOwner, paintOwners, REPEATED_PAINT, setPaintOwner } from '../core/fill-ownership';
import { newProject } from '../core/project';
import { App } from '../ui/app';

const width = 120, height = 90;
const cell = (x: number, y: number) => y * width + x;

function shot(widths: number[], crossing = -1) {
  const p = newProject('Repeat fills test', width, height);
  p.swatches = [
    { id: 1, name: 'Skin', color: '#f5c4b3', grad: null },
    { id: 2, name: 'Hair', color: '#fac775', grad: null },
    { id: 3, name: 'Coat', color: '#534ab7', grad: null },
    { id: 4, name: 'Eyes', color: '#ffffff', grad: null },
  ];
  p.drawings = widths.map((face, di) => {
    const data = new Uint8ClampedArray(width * height * 4);
    const ink = (x: number, y: number) => { data[cell(x, y) * 4 + 3] = 255; };
    for (let x = 25; x <= 25 + face; x++) { ink(x, 20); ink(x, 66); }
    for (let y = 20; y <= 66; y++) {
      ink(25, y); ink(25 + face, y);
      if (di === crossing) ink(25 + Math.round(face / 2), y);
    }
    return { id: String(di), line: { width, height, data, colorSpace: 'srgb' }, paint: new Uint8Array(width * height), rev: 0 };
  });
  p.exposures = widths.map((_, drawing) => ({ drawing, length: 2 }));
  p.range = [1, p.exposures.length * 2];
  const app = new App();
  app.load(p);
  app.setFillOptions({ gap: 0, under: 0 });
  app.fillAt(37, 40);
  return { app, p };
}

describe('Repeat Fills', () => {
  it('removes obsolete automatic paint but preserves hand strokes, erasures, existing paint and approvals', () => {
    const { app, p } = shot([54, 54, 54]);
    const draft = p.drawings[1]!;
    draft.paintOwners = paintOwners(draft.paint.length);
    const obsolete = cell(94, 45), unrelated = cell(100, 45), existing = cell(44, 35);
    const stroke = cell(40, 40), erased = cell(50, 45);
    draft.paint[obsolete] = 1;
    draft.paint[unrelated] = 3;
    draft.paint[existing] = 4;
    setPaintOwner(draft.paintOwners, obsolete, REPEATED_PAINT);
    setPaintOwner(draft.paintOwners, unrelated, REPEATED_PAINT);
    app.gotoDrawing(1);
    app.brushSize = 1;
    app.swatch = 2;
    app.brush([[40, 40]], false);
    app.brush([[50, 45]], true);
    app.approve(2);
    app.gotoDrawing(0);
    app.carryFills();
    expect(draft.paint[obsolete]).toBe(0);
    expect(draft.paint[unrelated]).toBe(3);
    expect(draft.paint[existing]).toBe(4);
    expect(draft.paint[stroke]).toBe(2);
    expect(draft.paint[erased]).toBe(0);
    expect(paintOwner(draft.paintOwners, erased)).toBe(HAND_PAINT);
    expect(p.drawings[2]!.paint.some(Boolean)).toBe(false);
    const generatedSeeds = p.seeds[1];
    expect(generatedSeeds?.length).toBe(1);
    expect(app.undo()).toBe('Repeat fills');
    expect(draft.paint[obsolete]).toBe(1);
    expect(paintOwner(draft.paintOwners, obsolete)).toBe(REPEATED_PAINT);
    expect(p.seeds[1]).toBeUndefined();
    expect(app.redo()).toBe('Repeat fills');
    expect(p.seeds[1]).toEqual(generatedSeeds);
    expect(draft.paint[erased]).toBe(0);
  });

  it('flags a crossing against the last approval and avoids cascading the doubtful guess', () => {
    const { app, p } = shot([54, 54, 54], 1);
    app.approve(0);
    expect(app.carryFills()).toEqual({ processed: 2, flagged: 1 });
    expect(p.fillReview?.[1]).toEqual({ swatch: 1, reference: 0 });
    expect(p.flags[1]).toMatch(/Skin is now in 2 pieces/);
    expect(p.flags[2]).toBeUndefined();
    expect(p.drawings[2]!.paint[cell(73, 40)]).toBe(1);
  });

  it('catches cumulative drift and switches its comparison to a newer approval', () => {
    const { app, p } = shot([54, 49, 43, 36, 30]);
    app.approve(0);
    app.carryFills();
    expect(app.flagged()).toEqual([4]);
    expect(p.fillReview?.[4]?.reference).toBe(0);
    app.gotoDrawing(1);
    app.carryFills();
    expect(p.fillReview?.[4]?.reference).toBe(0);
    app.approve(3);
    app.gotoDrawing(0);
    app.carryFills();
    expect(app.flagged()).toEqual([]);
  });
});
