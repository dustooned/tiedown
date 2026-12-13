import type { FillIssue } from '../core/check';
import { HAND_PAINT, paintOwner, paintOwners, REPEATED_PAINT, setPaintOwner } from '../core/fill-ownership';
import type { Drawing, Seed } from '../core/project';
import { fillFrom, type FillMap, type FillResult } from './fill';

/** Try the old seed and a small grid across the previous region as the drawing moves. */
function bestFill(map: FillMap, previous: Uint8Array, seed: Seed) {
  const { w, h } = map;
  let x0 = w, y0 = h, x1 = -1, y1 = -1;
  for (let y = 0; y < h; y += 2) for (let x = 0; x < w; x += 2) {
    if (previous[y * w + x] !== seed.swatch) continue;
    if (x < x0) x0 = x; if (x > x1) x1 = x;
    if (y < y0) y0 = y; if (y > y1) y1 = y;
  }
  const spread: [number, number][] = [];
  if (x1 >= 0) {
    const steps = 6;
    for (let j = 0; j < steps; j++) for (let i = 0; i < steps; i++) {
      const x = Math.round(x0 + (x1 - x0) * (i + 0.5) / steps);
      const y = Math.round(y0 + (y1 - y0) * (j + 0.5) / steps);
      if (previous[y * w + x] === seed.swatch) spread.push([x, y]);
    }
    spread.sort((a, b) => Math.hypot(a[0] - seed.x, a[1] - seed.y) - Math.hypot(b[0] - seed.x, b[1] - seed.y));
  }
  let best: { region: FillResult; x: number; y: number; score: number } | null = null;
  const tried: FillResult[] = [];
  for (const [x, y] of [[seed.x, seed.y] as [number, number], ...spread]) {
    if (tried.some((r) => x >= r.x0 && x <= r.x1 && y >= r.y0 && y <= r.y1 && r.mask[y * w + x])) continue;
    const region = fillFrom(map, x, y, true);
    if (!region) continue;
    tried.push(region);
    const score = Math.abs(region.count - seed.area) / Math.max(1, seed.area);
    if (!best || score < best.score) best = { region, x, y, score };
    if (score < 0.15) break;
  }
  return best;
}

/** Stage one drawing so propagation can revise its own pixels without touching existing work. */
export function repeatDrawing(
  d: Drawing, map: FillMap, previous: Uint8Array, seeds: readonly Seed[], name: (id: number) => string,
): { paint: Uint8Array; owners: Uint8Array; seeds: Seed[]; issue: FillIssue | null } {
  const { w, h } = map;
  const paint = d.paint.slice();
  const owners = d.paintOwners?.slice() ?? paintOwners(paint.length);
  const active = new Set(seeds.map((s) => s.swatch));
  for (let i = 0; i < paint.length; i++) {
    if (active.has(paint[i]!) && paintOwner(owners, i) === REPEATED_PAINT) {
      paint[i] = 0;
      setPaintOwner(owners, i, 0);
    }
  }

  const next: Seed[] = [];
  let issue: FillIssue | null = null;
  for (const seed of seeds) {
    const found = bestFill(map, previous, seed);
    if (!found) {
      issue ??= { swatch: seed.swatch, reason: `No paint found for ${name(seed.swatch)} on this drawing` };
      continue;
    }
    const { region } = found;
    if (region.count > seed.area * 1.7 && (region.x0 === 0 || region.y0 === 0 || region.x1 === w - 1 || region.y1 === h - 1)) {
      issue ??= { swatch: seed.swatch, reason: `${name(seed.swatch)} fill may have reached the canvas edge` };
      continue;
    }
    let nearest = Infinity;
    let placed: Seed | undefined;
    for (let y = region.y0; y <= region.y1; y++) for (let x = region.x0; x <= region.x1; x++) {
      const i = y * w + x;
      if (!region.mask[i]) continue;
      if (paint[i] === 0 && paintOwner(owners, i) !== HAND_PAINT) {
        paint[i] = seed.swatch;
        setPaintOwner(owners, i, REPEATED_PAINT);
      }
      if (paint[i] !== seed.swatch) continue;
      const distance = (x - found.x) ** 2 + (y - found.y) ** 2;
      if (distance < nearest) {
        nearest = distance;
        placed = { ...seed, x, y, area: region.count, repeated: true };
      }
    }
    if (placed) next.push(placed);
    else issue ??= { swatch: seed.swatch, reason: `No open area for the ${name(seed.swatch)} fill` };
  }
  return { paint, owners, seeds: next, issue };
}
