import type { PixelSpot } from './pixel-check';

const GRID = 20;
const UNPAINTED = -256;
type Probe = { spot: PixelSpot; samples: Int16Array; count: number };
type LightingFrame = Map<number, Probe>;

/** Measure the visible lighting effect in each part's own coordinates. */
export function sampleLighting(
  partIds: ReadonlySet<number>, ids: Uint8Array, paint: ImageData, lit: Uint8ClampedArray, line: Uint8ClampedArray,
): LightingFrame {
  const { width, data } = paint;
  const boxes = new Map<number, [number, number, number, number]>();
  for (let i = 0; i < ids.length; i++) {
    const id = ids[i]!;
    if (!partIds.has(id)) continue;
    const x = i % width, y = Math.floor(i / width), box = boxes.get(id);
    if (!box) boxes.set(id, [x, y, x, y]);
    else {
      box[0] = Math.min(box[0], x); box[1] = Math.min(box[1], y);
      box[2] = Math.max(box[2], x); box[3] = Math.max(box[3], y);
    }
  }
  const result: LightingFrame = new Map();
  for (const [id, [x, y, right, bottom]] of boxes) {
    const w = right - x + 1, h = bottom - y + 1;
    if (w < 8 || h < 8) continue;
    const samples = new Int16Array(GRID * GRID * 3).fill(UNPAINTED);
    let count = 0;
    for (let row = 0; row < GRID; row++) for (let col = 0; col < GRID; col++) {
      const px = x + Math.floor(w * (col + .5) / GRID), py = y + Math.floor(h * (row + .5) / GRID);
      const i = py * width + px, rgba = i * 4;
      if (ids[i] !== id || data[rgba + 3]! < 240 || line[rgba + 3]! > 8) continue;
      const sample = (row * GRID + col) * 3;
      for (let channel = 0; channel < 3; channel++) samples[sample + channel] = lit[rgba + channel]! - data[rgba + channel]!;
      count++;
    }
    result.set(id, { spot: { x, y, width: w, height: h }, samples, count });
  }
  return result;
}

function compare(a: Probe, b: Probe): number | null {
  const w = a.spot.width / b.spot.width, h = a.spot.height / b.spot.height;
  if (w < .65 || w > 1.55 || h < .65 || h > 1.55) return null;
  let shared = 0, changed = 0;
  for (let i = 0; i < a.samples.length; i += 3) {
    if (a.samples[i] === UNPAINTED || b.samples[i] === UNPAINTED) continue;
    shared++;
    const change = Math.max(Math.abs(a.samples[i]! - b.samples[i]!), Math.abs(a.samples[i + 1]! - b.samples[i + 1]!),
      Math.abs(a.samples[i + 2]! - b.samples[i + 2]!));
    if (change >= 24) changed++;
  }
  return shared >= Math.max(32, Math.min(a.count, b.count) * .6) ? changed / shared : null;
}

export interface LightChange {
  kind: 'jump' | 'flicker';
  exposure: number;
  part: number;
  spot: PixelSpot;
  referenceSpot: PixelSpot;
  returnSpot?: PixelSpot;
  signature: string;
}

function lightSignature(probes: readonly Probe[]): string {
  let hash = 2166136261;
  for (const { samples, spot } of probes) {
    for (const value of [spot.x, spot.y, spot.width, spot.height]) hash = Math.imul(hash ^ value, 16777619);
    for (const value of samples) hash = Math.imul(hash ^ Math.round(value / 4), 16777619);
  }
  return (hash >>> 0).toString(16);
}

/** Identify large changes and prefer a one-drawing flicker when the next pose returns to the previous lighting. */
export function lightingChanges(frames: readonly LightingFrame[], ends: readonly (LightingFrame | undefined)[] = []): LightChange[] {
  const findings: LightChange[] = [];
  const flickerEnds = new Map<number, number>();
  for (let exposure = 1; exposure < frames.length; exposure++) {
    for (const [part, here] of frames[exposure]!) {
      if (flickerEnds.get(part) === exposure) continue;
      const prev = (ends[exposure - 1] ?? frames[exposure - 1]!).get(part);
      if (!prev || (compare(prev, here) ?? 0) < .18) continue;
      const next = frames[exposure + 1]?.get(part);
      const previousToReturn = ends[exposure]?.get(part) ?? here;
      const returns = next && (compare(previousToReturn, next) ?? 0) >= .18 && (compare(prev, next) ?? 1) <= .08;
      if (returns) flickerEnds.set(part, exposure + 1);
      const kind = returns ? 'flicker' : 'jump';
      const signature = lightSignature(returns ? [prev, here, next] : [prev, here]);
      findings.push({ kind, exposure, part, spot: here.spot, referenceSpot: prev.spot,
        returnSpot: returns ? next.spot : undefined, signature: `${kind}:${exposure}:${part}:${signature}` });
    }
  }
  return findings;
}
