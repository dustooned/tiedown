import { HAND_PAINT, paintOwner } from './fill-ownership';
import type { PixelReport, PixelSpot } from './pixel-check';
import { ORIGINAL_PAINT, type Drawing } from './project';

interface InkRegion { size: number; enclosed: boolean; background: boolean }
interface InkRegions { labels: Int32Array; regions: InkRegion[] }

export interface FillCoverage extends PixelReport {
  kind: 'fill-gap' | 'fill-leak';
  swatch: number;
  /** Runs of marked pixels within a row, encoded as [first pixel, length]. */
  runs?: readonly (readonly [number, number])[];
}

const MAX_PATCHES = 8;
const MAX_RUNS = 4096;
const LEAK = 256;

/** Label open space once using the ink threshold. Check measures the actual outline, including breaks in it. */
function inkRegions(drawing: Drawing, width: number, queue: Int32Array, threshold: number): InkRegions {
  const length = drawing.paint.length, height = length / width, ink = drawing.line.data;
  const labels = new Int32Array(length), regions: InkRegion[] = [{ size: 0, enclosed: false, background: false }];
  for (let start = 0; start < length; start++) {
    if (labels[start] || ink[start * 4 + 3]! >= threshold) continue;
    const id = regions.length;
    let count = 0, border = 0, edges = 0;
    const push = (i: number) => {
      if (labels[i] || ink[i * 4 + 3]! >= threshold) return;
      labels[i] = id;
      queue[count++] = i;
    };
    push(start);
    for (let head = 0; head < count; head++) {
      const i = queue[head]!, x = i % width, y = Math.floor(i / width);
      const edge = (x === 0 ? 1 : 0) | (x === width - 1 ? 2 : 0) | (y === 0 ? 4 : 0) | (y === height - 1 ? 8 : 0);
      if (edge) { border++; edges |= edge; }
      if (x > 0) push(i - 1);
      if (x < width - 1) push(i + 1);
      if (y > 0) push(i - width);
      if (y < height - 1) push(i + width);
    }
    regions.push({ size: count, enclosed: edges === 0, background: edges === 15 || border >= width + height - 2 });
  }
  return { labels, regions };
}

export interface FillReference {
  ink: InkRegions;
  paint: Uint8Array;
  swatches: Uint8Array;
  foreground: ReadonlySet<number>;
  background: ReadonlySet<number>;
}

function count(row: Map<number, number>[], index: number, key: number): void {
  const counts = row[index] ??= new Map();
  counts.set(key, (counts.get(key) ?? 0) + 1);
}

/** Learn colours from solidly painted, enclosed regions on an approved drawing. */
export function fillReference(drawing: Drawing, width: number, threshold: number): FillReference {
  const ink = inkRegions(drawing, width, new Int32Array(drawing.paint.length), threshold);
  const colours: Map<number, number>[] = [], background = new Set<number>(), foreground = new Set<number>();
  for (let i = 0; i < drawing.paint.length; i++) {
    const swatch = drawing.paint[i]!, id = ink.labels[i]!;
    if (!swatch || swatch === ORIGINAL_PAINT || !id) continue;
    if (ink.regions[id]!.enclosed) count(colours, id, swatch);
    else if (ink.regions[id]!.background) background.add(swatch);
  }
  const swatches = new Uint8Array(ink.regions.length);
  colours.forEach((counts, id) => {
    for (const [swatch, pixels] of counts) if (pixels >= ink.regions[id]!.size * 0.85) {
      swatches[id] = swatch;
      foreground.add(swatch);
      break;
    }
  });
  return { ink, paint: drawing.paint, swatches, foreground, background };
}

/** Match a current ink region to the approved region that covered most of it. */
function expectedPaint(ink: InkRegions, paint: Uint8Array, reference: FillReference): Uint8Array {
  const overlap: Map<number, number>[] = [], paintCounts: Map<number, number>[] = [];
  for (let i = 0; i < paint.length; i++) {
    const target = ink.labels[i]!, previous = reference.ink.labels[i]!;
    if (!target || !ink.regions[target]!.enclosed) continue;
    if (reference.swatches[previous]) count(overlap, target, previous);
    if (paint[i]) count(paintCounts, target, paint[i]!);
  }
  const matches = new Map<number, { previous: number; pixels: number }>(), destinations = new Map<number, number>();
  overlap.forEach((counts, target) => {
    for (const [previous, pixels] of counts) if (pixels >= ink.regions[target]!.size * 0.7) {
      matches.set(target, { previous, pixels });
      destinations.set(previous, (destinations.get(previous) ?? 0) + 1);
      break;
    }
  });
  const expected = new Uint8Array(ink.regions.length);
  for (const [target, { previous, pixels }] of matches) {
    const colour = reference.swatches[previous]!, counts = paintCounts[target];
    const same = counts?.get(colour) ?? 0;
    const other = [...counts?.values() ?? []].reduce((sum, n) => sum + n, 0) - same;
    if (other > Math.max(2, ink.regions[target]!.size * 0.15)) continue;
    // An occlusion can divide a reference part into several new areas. Empty pieces need stronger evidence.
    if (!same && (destinations.get(previous) ?? 0) > 1 && pixels <= reference.ink.regions[previous]!.size * 0.55) continue;
    expected[target] = colour;
  }
  return expected;
}

function interior(labels: Int32Array, i: number, id: number, width: number): boolean {
  const x = i % width;
  return x > 0 && x < width - 1 && labels[i - 1] === id && labels[i + 1] === id && labels[i - width] === id && labels[i + width] === id;
}

export function fillCoverage(drawing: Drawing, width: number, threshold: number, reference: FillReference): FillCoverage[] {
  if (!reference.foreground.size) return [];
  const { paint } = drawing, length = paint.length, queue = new Int32Array(length);
  const ink = inkRegions(drawing, width, queue, threshold), expected = expectedPaint(ink, paint, reference);
  const marks = new Uint16Array(length);
  /** Foreground paint sitting in space that is open and unpainted on the approved drawing. */
  const leaked = (i: number) => {
    const id = ink.labels[i]!, swatch = paint[i]!;
    return !!id && !!swatch && ink.regions[id]!.background && reference.ink.regions[reference.ink.labels[i]!]!.background &&
      !reference.paint[i] && reference.foreground.has(swatch) && !reference.background.has(swatch);
  };
  for (let i = 0; i < length; i++) {
    const id = ink.labels[i]!, swatch = paint[i]!;
    if (!id || !interior(ink.labels, i, id, width)) continue;
    if (!swatch) {
      const colour = expected[id]!;
      if (colour && paintOwner(drawing.paintOwners, i) !== HAND_PAINT) marks[i] = colour;
    } else if (leaked(i)) marks[i] = LEAK + swatch;
  }

  const findings: FillCoverage[] = [];
  for (let start = 0; start < length; start++) {
    const code = marks[start];
    if (!code) continue;
    let size = 0, x0 = width, x1 = 0, y0 = length / width, y1 = 0;
    const push = (i: number) => {
      if (marks[i] !== code) return;
      marks[i] = 0;
      queue[size++] = i;
    };
    push(start);
    for (let head = 0; head < size; head++) {
      const i = queue[head]!, x = i % width, y = Math.floor(i / width);
      x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y);
      if (x > 0) push(i - 1);
      if (x < width - 1) push(i + 1);
      push(i - width); push(i + width);
    }
    const minimum = code >= LEAK ? 16 : Math.max(6, Math.min(64, Math.ceil(ink.regions[ink.labels[start]!]!.size * 0.01)));
    if (size < minimum || (findings.length === MAX_PATCHES && size <= findings.at(-1)!.count)) continue;
    if (code >= LEAK) {
      // Marks stop one pixel short of the ink. Take in that rim, corners included, so clearing the leak leaves no fringe.
      const patch = new Set(queue.subarray(0, size)), swatch = code - LEAK;
      const rim = (i: number) => {
        if (patch.has(i) || paint[i] !== swatch || !leaked(i) || interior(ink.labels, i, ink.labels[i]!, width)) return;
        patch.add(i);
        queue[size++] = i;
        const x = i % width, y = Math.floor(i / width);
        x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y);
      };
      for (let pass = 0, from = 0; pass < 2; pass++) for (const end = size; from < end; from++) {
        const i = queue[from]!, x = i % width;
        if (x > 0) rim(i - 1);
        if (x < width - 1) rim(i + 1);
        if (i >= width) rim(i - width);
        if (i < length - width) rim(i + width);
      }
    }
    const spot: PixelSpot = { x: x0, y: y0, width: x1 - x0 + 1, height: y1 - y0 + 1 };
    const pixels = queue.subarray(0, size).sort(), runs: [number, number][] = [];
    for (const i of pixels) {
      const last = runs.at(-1);
      if (last && i % width && last[0] + last[1] === i) last[1]++;
      else runs.push([i, 1]);
      if (runs.length > MAX_RUNS) break;
    }
    findings.push({ kind: code >= LEAK ? 'fill-leak' : 'fill-gap', swatch: code % LEAK, count: size, spots: [spot],
      runs: runs.length <= MAX_RUNS ? runs : undefined });
    findings.sort((a, b) => b.count - a.count);
    if (findings.length > MAX_PATCHES) findings.pop();
  }
  return findings;
}
