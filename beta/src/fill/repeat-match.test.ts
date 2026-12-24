import { describe, expect, it } from 'vitest';
import { HAND_PAINT, paintOwner } from '../core/fill-ownership';
import { fillCandidateBounds, newProject } from '../core/project';
import { App } from '../ui/app';

const width = 120, height = 90;
const cell = (x: number, y: number) => y * width + x;
type Box = [x0: number, y0: number, x1: number, y1: number];

/** Each drawing is a set of outlined boxes; `holes` are gaps punched in the outline ink. */
function shot(drawings: { boxes: Box[]; holes?: Box[] }[]) {
  const p = newProject('Repeat matching test', width, height);
  p.swatches = [
    { id: 1, name: 'Skin', color: '#f5c4b3', grad: null },
    { id: 2, name: 'Hair', color: '#fac775', grad: null },
    { id: 3, name: 'Coat', color: '#534ab7', grad: null },
    { id: 4, name: 'Eyes', color: '#ffffff', grad: null },
  ];
  p.drawings = drawings.map(({ boxes, holes = [] }, di) => {
    const data = new Uint8ClampedArray(width * height * 4);
    const ink = (x: number, y: number) => { data[cell(x, y) * 4 + 3] = 255; };
    for (const [x0, y0, x1, y1] of boxes) {
      for (let x = x0; x <= x1; x++) { ink(x, y0); ink(x, y1); }
      for (let y = y0; y <= y1; y++) { ink(x0, y); ink(x1, y); }
    }
    for (const [x0, y0, x1, y1] of holes) for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) data[cell(x, y) * 4 + 3] = 0;
    return { id: String(di), line: { width, height, data, colorSpace: 'srgb' }, paint: new Uint8Array(width * height), rev: 0 };
  });
  p.exposures = drawings.map((_, drawing) => ({ drawing, length: 2 }));
  p.range = [1, p.exposures.length * 2];
  const app = new App();
  app.load(p);
  app.setFillOptions({ gap: 0, under: 0 });
  const fill = (x: number, y: number, swatch: number) => { app.swatch = swatch; return app.fillAt(x, y); };
  return { app, p, fill };
}

describe('Repeat fill matching', () => {
  it('keeps each colour on its own part when the parts move past the old click', () => {
    // Skin is clicked near its right edge. On the next drawing both parts shift left, so the old
    // click point now sits inside the Coat part.
    const { app, p, fill } = shot([
      { boxes: [[25, 20, 55, 66], [58, 20, 90, 66]] },
      { boxes: [[17, 20, 47, 66], [50, 20, 82, 66]] },
    ]);
    fill(52, 40, 1);
    fill(75, 40, 3);
    app.carryFills();
    const next = p.drawings[1]!.paint;
    expect(next[cell(30, 40)]).toBe(1);
    expect(next[cell(60, 40)]).toBe(3);
    expect(next[cell(52, 40)]).toBe(3);
    expect(p.flags[1]).toBeUndefined();
  });

  it('fills both pieces when a line splits a part, and asks for a look', () => {
    const { app, p, fill } = shot([
      { boxes: [[25, 20, 85, 66]] },
      { boxes: [[25, 20, 85, 66], [55, 20, 55, 66]] },
    ]);
    fill(40, 40, 1);
    app.carryFills();
    const next = p.drawings[1]!.paint;
    expect(next[cell(40, 40)]).toBe(1);
    expect(next[cell(70, 40)]).toBe(1);
    expect(p.flags[1]).toMatch(/Skin is now in 2 pieces/);
  });

  it('uses the earlier paint to recognize multiple pieces even if only one has a saved click', () => {
    const boxes: Box[] = [[12, 20, 40, 66], [46, 20, 74, 66], [80, 20, 108, 66]];
    const { app, p, fill } = shot([{ boxes }, { boxes }, { boxes: [...boxes, [93, 20, 93, 66]] }]);
    for (const x of [26, 60, 94]) fill(x, 40, 1);
    p.seeds[0] = p.seeds[0]!.slice(0, 1);
    app.carryFills();
    for (const x of [26, 60, 94]) expect(p.drawings[1]!.paint[cell(x, 40)]).toBe(1);
    expect(p.flags[1]).toBeUndefined();
    expect(p.flags[2]).toMatch(/Skin is now in 4 pieces/);
  });

  it('does not pour a colour through a gap into the neighbouring part', () => {
    // A hole in the shared wall joins Skin and Hair into one open area on the next drawing.
    const { app, p, fill } = shot([
      { boxes: [[25, 20, 55, 66], [55, 20, 85, 66]] },
      { boxes: [[25, 20, 55, 66], [55, 20, 85, 66]], holes: [[55, 38, 55, 46]] },
    ]);
    fill(40, 40, 1);
    fill(70, 40, 2);
    app.carryFills();
    const next = p.drawings[1]!.paint;
    expect(next[cell(40, 40)]).toBe(0);
    expect(next[cell(70, 40)]).toBe(0);
    expect(p.flags[1]).toMatch(/leaked|joined/);
  });

  it('still follows a part through a large move', () => {
    const { app, p, fill } = shot([
      { boxes: [[10, 20, 40, 66]] },
      { boxes: [[70, 20, 100, 66]] },
    ]);
    fill(25, 40, 1);
    app.carryFills();
    expect(p.drawings[1]!.paint[cell(85, 40)]).toBe(1);
    expect(p.drawings[1]!.paint[cell(25, 40)]).toBe(0);
  });

  it('follows a small part that moves further than its own width, using the part around it', () => {
    // A 6-pixel eye inside a face; the whole head shifts 14 pixels right.
    const { app, p, fill } = shot([
      { boxes: [[20, 20, 60, 66], [32, 34, 38, 40]] },
      { boxes: [[34, 20, 74, 66], [46, 34, 52, 40]] },
    ]);
    fill(25, 50, 1);
    fill(35, 37, 4);
    app.carryFills();
    const next = p.drawings[1]!.paint;
    expect(next[cell(49, 37)]).toBe(4);
    expect(next[cell(40, 50)]).toBe(1);
    expect(p.flags[1]).toBeUndefined();
  });

  it('accepts a shrinking eye when repeat fills its current ink outline', () => {
    const face: Box = [20, 20, 86, 66];
    const { app, p, fill } = shot([
      { boxes: [face, [45, 32, 65, 47]] },
      { boxes: [face, [45, 37, 65, 42]] },
    ]);
    fill(25, 50, 1);
    fill(53, 39, 4);
    app.approve(0);
    expect(app.carryFills()).toEqual({ processed: 1, flagged: 0 });
    expect(p.drawings[1]!.paint[cell(53, 39)]).toBe(4);
    expect(p.drawings[1]!.paint[cell(53, 34)]).toBe(1);
  });

  it('leaves two equally plausible pockets unfilled when the old eye closes', () => {
    const face: Box = [20, 20, 86, 66], eye: Box = [50, 34, 56, 40];
    const { app, p, fill } = shot([
      { boxes: [face, eye] },
      { boxes: [face, [41, 34, 47, 40], [59, 34, 65, 40]] },
      { boxes: [face, eye] },
    ]);
    fill(25, 50, 1);
    fill(53, 37, 4);
    app.approve(0);
    app.carryFills();
    expect(p.drawings[1]!.paint[cell(44, 37)]).toBe(0);
    expect(p.drawings[1]!.paint[cell(62, 37)]).toBe(0);
    expect(p.drawings[1]!.paint[cell(25, 50)]).toBe(1);
    const review = app.reviewFor(1);
    expect(review).toMatchObject({ swatch: 4, reference: 0 });
    expect(review?.candidates?.map(fillCandidateBounds)).toEqual([[42, 35, 46, 39], [60, 35, 64, 39]]);
    expect(p.flags[1]).toMatch(/more than one area/i);
    expect(p.drawings[2]!.paint[cell(53, 37)]).toBe(4);
    expect(p.flags[2]).toBeUndefined();

    expect(app.applyFillCandidate(1, review, 25, 50)).toBe(false);
    expect(app.applyFillCandidate(1, review, 44, 37)).toBe(true);
    expect(p.drawings[1]!.paint[cell(44, 37)]).toBe(4);
    expect(paintOwner(p.drawings[1]!.paintOwners, cell(44, 37))).toBe(HAND_PAINT);
    expect(p.drawings[1]!.paint[cell(62, 37)]).toBe(0);
    expect(p.flags[1]).toBeUndefined();
    expect(p.approved[1]).toBeUndefined();
    expect(app.undo()).toBe('Fill Eyes in Compare');
    expect(p.drawings[1]!.paint[cell(44, 37)]).toBe(0);
    expect(app.reviewFor(1)).toBe(review);
    expect(app.redo()).toBe('Fill Eyes in Compare');
    expect(app.carryFills().flagged).toBe(0);
    expect(p.drawings[1]!.paint[cell(44, 37)]).toBe(4);
    expect(p.drawings[1]!.paint[cell(62, 37)]).toBe(0);
  });

  it('fills a chosen eye beside a crossing hand while preserving the hand, a stroke and a hand erasure', () => {
    const face: Box = [20, 20, 86, 66], eye: Box = [50, 34, 56, 40], hand: Box = [48, 20, 58, 66];
    const { app, p, fill } = shot([{ boxes: [face, eye] }, { boxes: [face, hand, [41, 34, 47, 40], [59, 34, 65, 40]] }]);
    fill(25, 50, 1);
    fill(53, 37, 4);
    app.approve(0);
    app.gotoDrawing(1);
    fill(53, 50, 3);
    app.brushSize = 1;
    app.brush([[61, 37]], false);
    app.brush([[63, 37]], true);
    app.gotoDrawing(0);
    app.carryFills();
    const review = p.fillReview?.[1];
    expect(review?.candidates).toHaveLength(2);
    // An earlier save can still offer tap-to-fill using its stored candidate bounds.
    review!.candidates = review!.candidates!.map(fillCandidateBounds);
    expect(app.applyFillCandidate(1, review!, 62, 37)).toBe(true);
    const corrected = p.drawings[1]!;
    expect(corrected.paint[cell(62, 37)]).toBe(4);
    expect(corrected.paint[cell(53, 50)]).toBe(3);
    expect(corrected.paint[cell(61, 37)]).toBe(3);
    expect(corrected.paint[cell(63, 37)]).toBe(0);
    expect(paintOwner(corrected.paintOwners, cell(63, 37))).toBe(HAND_PAINT);
    expect(corrected.paint[cell(44, 37)]).toBe(0);
  });

  it('withholds a long-distance match when two regions are just as plausible', () => {
    const { app, p, fill } = shot([
      { boxes: [[54, 34, 66, 55]] },
      { boxes: [[2, 34, 14, 55], [106, 34, 118, 55]] },
    ]);
    fill(60, 44, 3);
    app.carryFills();
    expect(p.drawings[1]!.paint[cell(8, 44)]).toBe(0);
    expect(p.drawings[1]!.paint[cell(112, 44)]).toBe(0);
    expect(p.flags[1]).toMatch(/more than one area/i);
  });

  it('removes an accidental background fill from later drawings after it is erased', () => {
    const { app, p, fill } = shot([
      { boxes: [[25, 20, 85, 66]] },
      { boxes: [[27, 20, 87, 66]] },
    ]);
    fill(40, 40, 1);
    expect(fill(5, 5, 3)).toBe(false);
    expect(app.fillRefused).toMatch(/background/);
    app.fillInside = false;
    fill(5, 5, 3);
    app.carryFills();
    expect(p.drawings[1]!.paint[cell(5, 5)]).toBe(3);
    expect(app.eraseAreaAt(5, 5)).toBe(true);
    app.carryFills();
    expect(p.drawings[1]!.paint[cell(5, 5)]).toBe(0);
    expect(p.drawings[1]!.paint[cell(50, 40)]).toBe(1);
  });
});
