import { describe, expect, it } from 'vitest';
import { lightingSpill, paintSpecks } from './pixel-check';

const width = 18, height = 14;
const offset = (x: number, y: number) => (y * width + x) * 4;
const transparent = () => new Uint8ClampedArray(width * height * 4);
const image = () => {
  const data = transparent();
  for (let y = 2; y < height - 2; y++) for (let x = 2; x < width - 2; x++) {
    data.set([115 + x * 2, 104, 134, 255], offset(x, y));
  }
  return { data, width, height } as ImageData;
};

describe('paint speck check', () => {
  it('locates tiny clear holes and high-contrast colour islands inside paint', () => {
    const paint = image();
    paint.data.set([0, 0, 0, 0], offset(5, 4));
    for (const [x, y] of [[10, 7], [11, 7], [10, 8], [11, 8]]) paint.data.set([249, 236, 220, 255], offset(x!, y!));
    expect(paintSpecks(paint, transparent())).toEqual({ count: 2, spots: [
      { x: 5, y: 4, width: 1, height: 1 }, { x: 10, y: 7, width: 2, height: 2 },
    ] });
  });

  it('leaves silhouettes, bigger islands, gentle gradients and inked details out of the results', () => {
    const paint = image(), ink = transparent();
    paint.data[offset(2, 4) + 3] = 64;
    paint.data.set([250, 244, 231, 255], offset(7, 4));
    ink[offset(7, 5) + 3] = 220;
    for (let x = 5; x < 10; x++) paint.data[offset(x, 8) + 3] = 0;
    expect(paintSpecks(paint, ink)).toEqual({ count: 0, spots: [] });
  });
});

describe('lighting coverage check', () => {
  it('locates added alpha on translucent paint and in empty pixels, allowing for ink and rounding', () => {
    const paint = image(), ink = transparent();
    paint.data[offset(4, 3) + 3] = 128;
    paint.data[offset(5, 3) + 3] = 128;
    ink[offset(5, 3) + 3] = 128;
    const lit = paint.data.slice();
    lit[offset(4, 3) + 3] = 184;
    lit[offset(5, 3) + 3] = 193;
    lit[offset(1, 3) + 3] = 42;
    expect(lightingSpill(paint, lit, ink)).toEqual({ count: 2, spots: [{ x: 1, y: 3, width: 4, height: 1 }] });
  });
});
