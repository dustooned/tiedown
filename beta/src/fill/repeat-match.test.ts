import { describe, expect, it } from 'vitest';
import { newProject } from '../core/project';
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
