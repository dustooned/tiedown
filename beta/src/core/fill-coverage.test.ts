import { describe, expect, it } from 'vitest';
import { fillCoverage, fillReference } from './fill-coverage';
import type { Drawing } from './project';

const width = 120, height = 90;
const cell = (x: number, y: number) => y * width + x;
type Box = [number, number, number, number];
const face: Box = [20, 20, 86, 66], eye: Box = [45, 32, 65, 47], blink: Box = [45, 37, 65, 42];

function drawing(boxes: readonly Box[], fills: readonly (readonly [Box, number])[]): Drawing {
  const paint = new Uint8Array(width * height), data = new Uint8ClampedArray(width * height * 4);
  for (const [x0, y0, x1, y1] of boxes) {
    for (let x = x0; x <= x1; x++) { data[cell(x, y0) * 4 + 3] = 255; data[cell(x, y1) * 4 + 3] = 255; }
    for (let y = y0; y <= y1; y++) { data[cell(x0, y) * 4 + 3] = 255; data[cell(x1, y) * 4 + 3] = 255; }
  }
  for (const [[x0, y0, x1, y1], id] of fills) {
    for (let y = y0 + 1; y < y1; y++) for (let x = x0 + 1; x < x1; x++) {
      if (!data[cell(x, y) * 4 + 3]) paint[cell(x, y)] = id;
    }
  }
  return { id: 'fixture', line: { width, height, data, colorSpace: 'srgb' }, paint, rev: 0 };
}

const threshold = 24;
const approved = () => drawing([face, eye], [[face, 1], [eye, 4]]);
const check = (target: Drawing, prior = approved()) => fillCoverage(target, width, threshold, fillReference(prior, width, threshold));

describe('ink-boundary fill review', () => {
  it('accepts a much smaller eye when the current outline is filled', () => {
    const target = drawing([face, blink], [[face, 1], [blink, 4]]);
    expect(check(target)).toEqual([]);
  });

  it('highlights the unpainted pixels inside that same blink', () => {
    const target = drawing([face, blink], [[face, 1], [blink, 4]]);
    for (let y = 39; y <= 40; y++) for (let x = 52; x <= 57; x++) target.paint[cell(x, y)] = 0;
    expect(check(target)).toEqual([{
      kind: 'fill-gap', swatch: 4, count: 12, spots: [{ x: 52, y: 39, width: 6, height: 2 }],
      runs: [[cell(52, 39), 6], [cell(52, 40), 6]],
    }]);
  });

  it('accepts the smaller eye outline if it is entirely closed by the blink, and flags a blank visible eye', () => {
    const closed = drawing([face, [46, 39, 64, 39]], [[face, 1]]);
    expect(check(closed)).toEqual([]);
    const blank = drawing([face, blink], [[face, 1], [blink, 0]]);
    expect(check(blank)).toEqual([expect.objectContaining({ kind: 'fill-gap', swatch: 4 })]);
  });

  it('does not demand face colour in the area split by a crossing hand', () => {
    const part: Box = [58, 20, 86, 66];
    const target = drawing([face, part], [[face, 1], [part, 3]]);
    expect(check(target)).toEqual([]);
    const unpaintedHand = drawing([face, part], [[face, 1], [part, 0]]);
    expect(check(unpaintedHand)).toEqual([]);
  });

  it('locates foreground paint that escapes through a gap into the surrounding open area', () => {
    const target = approved();
    for (let y = 35; y <= 43; y++) {
      target.line.data[cell(20, y) * 4 + 3] = 0;
      for (let x = 10; x <= 20; x++) target.paint[cell(x, y)] = 1;
    }
    expect(check(target)).toEqual([expect.objectContaining({ kind: 'fill-leak', swatch: 1,
      count: 90, spots: [{ x: 10, y: 35, width: 10, height: 9 }] })]);
  });

  it('allows a reference colour that is already used for the background', () => {
    const prior = approved(), target = approved();
    for (let y = 5; y < 15; y++) for (let x = 5; x < 15; x++) prior.paint[cell(x, y)] = 1;
    for (let y = 4; y < 16; y++) for (let x = 4; x < 16; x++) target.paint[cell(x, y)] = 1;
    expect(check(target, prior)).toEqual([]);
  });
});
