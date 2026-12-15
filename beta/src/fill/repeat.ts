import type { FillIssue } from '../core/check';
import { HAND_PAINT, paintOwner, paintOwners, REPEATED_PAINT, setPaintOwner } from '../core/fill-ownership';
import type { Drawing, Seed } from '../core/project';
import { fillFrom, type FillMap } from './fill';

/**
 * Repeat fills match each open area of the new drawing to last drawing's paint by overlap, not by
 * size: an area takes the colour that covered most of it before. That keeps colours on their own
 * part when parts move past the old click, fills every piece of a part that a line splits, and
 * refuses areas that join two parts through a gap. Areas with no overlap use size and distance
 * to find a match. If several matches are close, those areas are left for Check.
 */

/** Regions examined per drawing. Each flood fill allocates image-sized buffers, so keep this bounded. */
const MAX_REGIONS = 160;
/** Share of an area that must have been one colour before. */
const MAJORITY = 0.5;
/** An area joins two parts when it holds this share of each, and the other part is this share of the area. */
const JOINED = 0.25, JOINED_AREA = 0.15;
/** An area holding most of a part that is this much bigger than the part has leaked into open space. */
const SPILL = 1.6;
/** Pieces smaller than this share of the part (or MIN pixels) are slivers and do not ask for review. */
const PIECE_SHARE = 0.05, PIECE_MIN = 40;
/** Minimum lead on a size-and-distance score before a fallback can pick one region. */
const MATCH_MARGIN = 0.12;

interface Spot { sx: number; sy: number; x0: number; y0: number; x1: number; y1: number }

interface Region {
  pixels: Int32Array;
  count: number;
  bounds: readonly [number, number, number, number];
  seed: readonly [number, number];
  /** Pixels per colour from the previous drawing. */
  before: Map<number, number>;
  cx: number;
  cy: number;
  edge: boolean;
}

function contenders(regions: readonly Region[], score: (region: Region) => number): Region[] {
  const ranked = regions.map((region) => ({ region, score: score(region) })).filter((match) => Number.isFinite(match.score));
  ranked.sort((a, b) => a.score - b.score);
  const best = ranked[0]?.score ?? Infinity;
  return ranked.filter((match) => match.score - best < MATCH_MARGIN).map(({ region }) => region);
}

/** Count earlier painted pieces only for colours that might have split. A saved click is not a piece count. */
function paintPieces(paint: Uint8Array, width: number, minimum: ReadonlyMap<number, number>): Map<number, number> {
  const counts = new Map<number, number>();
  if (!minimum.size) return counts;
  const seen = new Uint8Array(paint.length), stack: number[] = [];
  for (let start = 0; start < paint.length; start++) {
    if (seen[start]) continue;
    const swatch = paint[start]!, min = minimum.get(swatch);
    if (min === undefined) continue;
    const push = (i: number) => {
      if (paint[i] !== swatch || seen[i]) return;
      seen[i] = 1;
      stack.push(i);
    };
    let count = 0;
    push(start);
    while (stack.length) {
      const i = stack.pop()!, x = i % width;
      count++;
      if (x) push(i - 1);
      if (x < width - 1) push(i + 1);
      push(i - width);
      push(i + width);
    }
    if (count >= min) counts.set(swatch, (counts.get(swatch) ?? 0) + 1);
  }
  return counts;
}

/** Find the open areas of `map`, starting from `points`, without repeating an area already found. */
function collect(map: FillMap, previous: Uint8Array, points: Iterable<number>, labels: Int32Array, regions: Region[]): void {
  const { w, h } = map;
  for (const at of points) {
    if (regions.length >= MAX_REGIONS) return;
    if (labels[at]! >= 0 || map.barrier[at]) continue;
    const x = at % w, y = (at - x) / w;
    const found = fillFrom(map, x, y, true);
    if (!found) { labels[at] = -2; continue; }
    // Gap closing depends on where a fill starts, so a nearby start can return the same area with a
    // slightly different edge. Fold such a copy into the area already found.
    const seen = new Map<number, number>();
    for (let yy = found.y0; yy <= found.y1; yy++) for (let xx = found.x0; xx <= found.x1; xx++) {
      const i = yy * w + xx;
      if (found.mask[i] && labels[i]! >= 0) seen.set(labels[i]!, (seen.get(labels[i]!) ?? 0) + 1);
    }
    const [same] = [...seen].sort((a, b) => b[1] - a[1]);
    if (same && same[1] >= 0.5 * found.count) {
      for (let yy = found.y0; yy <= found.y1; yy++) for (let xx = found.x0; xx <= found.x1; xx++) {
        const i = yy * w + xx;
        if (found.mask[i] && labels[i]! < 0) labels[i] = same[0];
      }
      continue;
    }
    const id = regions.length, pixels = new Int32Array(found.count), before = new Map<number, number>();
    let n = 0, sx = 0, sy = 0;
    for (let yy = found.y0; yy <= found.y1; yy++) for (let xx = found.x0; xx <= found.x1; xx++) {
      const i = yy * w + xx;
      if (!found.mask[i]) continue;
      pixels[n++] = i;
      if (labels[i]! < 0) labels[i] = id;
      sx += xx; sy += yy;
      const old = previous[i]!;
      if (old) before.set(old, (before.get(old) ?? 0) + 1);
    }
    regions.push({ pixels, count: n, bounds: [found.x0, found.y0, found.x1, found.y1], seed: [x, y], before, cx: sx / n, cy: sy / n,
      edge: found.x0 === 0 || found.y0 === 0 || found.x1 === w - 1 || found.y1 === h - 1 });
  }
}

/** Sample every `step`th pixel where `keep` holds. */
function* sample(n: number, step: number, keep: (i: number) => boolean) {
  for (let i = 0; i < n; i += step) if (keep(i)) yield i;
}

/** Stage one drawing so propagation can revise its own pixels without touching existing work. */
export function repeatDrawing(
  d: Drawing, map: FillMap, previous: Uint8Array, seeds: readonly Seed[], name: (id: number) => string,
  stale: ReadonlySet<number> = new Set(), reviewed: readonly Seed[] = [],
): { paint: Uint8Array; owners: Uint8Array; seeds: Seed[]; issue: FillIssue | null; covered: ReadonlySet<number> } {
  const { w, h } = map, N = w * h;
  const paint = d.paint.slice();
  const owners = d.paintOwners?.slice() ?? paintOwners(paint.length);
  const active = new Set(seeds.map((s) => s.swatch));
  // Clear earlier repeats of the colours being repeated, and of colours the source drawing no longer
  // has at all (an accidental fill that was erased there).
  for (let i = 0; i < paint.length; i++) {
    if ((active.has(paint[i]!) || stale.has(paint[i]!)) && paintOwner(owners, i) === REPEATED_PAINT) {
      paint[i] = 0;
      setPaintOwner(owners, i, 0);
    }
  }

  // Last drawing's coverage for each repeated colour.
  const area = new Map<number, number>(), spot = new Map<number, Spot>(), every = new Map<number, number>();
  for (let i = 0; i < N; i++) {
    const s = previous[i]!;
    if (s) every.set(s, (every.get(s) ?? 0) + 1);
    if (!active.has(s)) continue;
    area.set(s, (area.get(s) ?? 0) + 1);
    const x = i % w, y = (i - x) / w;
    let t = spot.get(s);
    if (!t) spot.set(s, t = { sx: 0, sy: 0, x0: x, y0: y, x1: x, y1: y });
    t.sx += x; t.sy += y;
    if (x < t.x0) t.x0 = x; if (x > t.x1) t.x1 = x; if (y < t.y0) t.y0 = y; if (y > t.y1) t.y1 = y;
  }
  const clicks = new Map<number, number>();
  for (const seed of seeds) clicks.set(seed.swatch, (clicks.get(seed.swatch) ?? 0) + 1);

  // Open areas that overlap last drawing's paint, found from a sample of that paint and the old clicks.
  const labels = new Int32Array(N).fill(-1), regions: Region[] = [];
  const painted = [...area.values()].reduce((a, b) => a + b, 0);
  collect(map, previous, [
    ...seeds.map((s) => Math.round(s.y) * w + Math.round(s.x)).filter((i) => i >= 0 && i < N),
    ...sample(N, Math.max(1, Math.floor(painted / 4000)), (i) => active.has(previous[i]!)),
  ], labels, regions);

  const owner = new Map<Region, number>(), blocked = new Set<Region>();
  const issues: { rank: number; issue: FillIssue; soft?: true }[] = [];
  const report = (rank: number, swatch: number, reason: string, soft = false) =>
    issues.push({ rank, issue: { swatch, reason }, ...(soft ? { soft: true as const } : {}) });
  const discardSoft = (swatch: number) => {
    const index = issues.findIndex(({ issue, soft }) => soft && issue.swatch === swatch);
    if (index >= 0) issues.splice(index, 1);
  };
  const chooseMatch = (swatch: number, matches: Region[]): { region: Region; reviewed: boolean } | undefined => {
    if (matches.length < 2) return matches[0] && { region: matches[0], reviewed: false };
    const chosen = matches.find((region) => reviewed.some((seed) => seed.swatch === swatch &&
      regions[labels[seed.y * w + seed.x]!] === region));
    for (const region of matches) {
      if (region === chosen) continue;
      blocked.add(region);
      owner.delete(region);
    }
    discardSoft(swatch);
    if (chosen) return { region: chosen, reviewed: true };
    issues.push({ rank: 1, issue: { swatch, reason: `${name(swatch)} could fit in more than one area. Check where the colour should go`,
      candidates: matches.slice(0, 4).map(({ bounds, seed }) => ({ bounds, seed })) } });
    return undefined;
  };
  for (const r of regions) {
    let swatch = 0, most = 0;
    for (const [s, n] of r.before) if (active.has(s) && n > most) { swatch = s; most = n; }
    if (!swatch) continue;
    const part = area.get(swatch)!;
    // Two parts joined through a gap: the area holds a real share of this part and of another one.
    // A small area that is half old eye and half old face is just a moved eye, and a face that now
    // covers where the eyes were is just a moved face.
    const joined = most >= JOINED * part ? [...r.before].find(([s, n]) => s !== swatch && n >= JOINED * (every.get(s) ?? Infinity) && n >= JOINED_AREA * r.count) : undefined;
    if (most / r.count >= MAJORITY || joined) {
      if (joined) {
        blocked.add(r);
        report(0, swatch, `${name(swatch)} may have leaked into ${active.has(joined[0]) ? name(joined[0]) : 'another part'} through a gap`);
      } else if (r.edge && r.count > 2 * part) {
        blocked.add(r);
        report(0, swatch, `${name(swatch)} fill may have reached the canvas edge`);
      } else owner.set(r, swatch);
    } else if (most >= MAJORITY * part && r.count > SPILL * part) {
      // Either the part leaked into open space, or it moved away and the background now covers its
      // old place. A matching area elsewhere (below) settles which.
      blocked.add(r);
      report(0, swatch, r.edge ? `${name(swatch)} fill may have reached the canvas edge` : `${name(swatch)} may have leaked through a gap`, true);
    }
  }

  // A small part (an eye) can move further than its own width. Follow the part around it: shift last
  // drawing's paint by how the matched part holding it moved, and match by overlap again.
  const matched = new Set(owner.values());
  const moved = new Map<number, { dx: number; dy: number }>();
  for (const s of matched) {
    let sx = 0, sy = 0, n = 0;
    for (const [r, o] of owner) if (o === s) { sx += r.cx * r.count; sy += r.cy * r.count; n += r.count; }
    const t = spot.get(s)!, a = area.get(s)!;
    moved.set(s, { dx: sx / n - t.sx / a, dy: sy / n - t.sy / a });
  }
  // Each click whose part found no area of its own: predict where it went from the part around it,
  // then take the nearby open area of about the same size. In a head turn the features slide
  // across the face faster than its outline moves, so search a window, not one shifted spot.
  const guideFor = (px: number, py: number) => {
    let guide = -1, best = Infinity;
    for (const m of moved.keys()) {
      const g = spot.get(m)!, inside = g.x0 <= px && px <= g.x1 && g.y0 <= py && py <= g.y1;
      const d = inside ? area.get(m)! : 1e12 + Math.hypot(g.sx / area.get(m)! - px, g.sy / area.get(m)! - py);
      if (d < best) { best = d; guide = m; }
    }
    return guide;
  };
  const claimed = new Set<Region>();
  for (const seed of seeds) {
    if (!spot.has(seed.swatch) || issues.some(({ issue, soft }) => issue.swatch === seed.swatch && !soft)) continue;
    const size = Math.max(1, seed.area), reach = Math.max(3 * Math.sqrt(size), 0.08 * Math.max(w, h));
    const guide = guideFor(seed.x, seed.y), shift = moved.get(guide) ?? { dx: 0, dy: 0 };
    const tx = seed.x + shift.dx, ty = seed.y + shift.dy;
    // Already covered: an area of this colour near the predicted spot.
    const near = (r: Region) => Math.hypot(r.cx - tx, r.cy - ty) <= Math.max(Math.sqrt(size), 0.5 * reach);
    if ([...owner].some(([r, o]) => o === seed.swatch && !claimed.has(r) && near(r) && Math.abs(r.count - size) <= 0.5 * size)) continue;
    const step = Math.max(2, Math.round(Math.sqrt(size) / 4)), points: number[] = [];
    for (let y = Math.max(0, Math.round(ty - reach)); y <= Math.min(h - 1, ty + reach); y += step)
      for (let x = Math.max(0, Math.round(tx - reach)); x <= Math.min(w - 1, tx + reach); x += step) points.push(y * w + x);
    collect(map, previous, points, labels, regions);
    const matches = contenders(regions, (r) => {
      if (blocked.has(r) || claimed.has(r)) return Infinity;
      const taken = owner.get(r);
      // Reclaim an area another part took by plain overlap only when it is a small piece of that part.
      if (taken !== undefined && taken !== seed.swatch && r.count > 0.5 * (area.get(taken) ?? 0)) return Infinity;
      const off = Math.hypot(r.cx - tx, r.cy - ty);
      const sized = Math.abs(r.count - size) / size;
      return off > reach || sized > 0.35 ? Infinity : sized + off / reach;
    });
    const pick = chooseMatch(seed.swatch, matches)?.region;
    if (!pick) continue;
    owner.set(pick, seed.swatch);
    claimed.add(pick);
    matched.add(seed.swatch);
    discardSoft(seed.swatch);
  }

  // A colour with no matching area moved too far to overlap: take the nearest open area of its size.
  for (const seed of seeds) {
    if (matched.has(seed.swatch) || issues.some(({ issue, soft }) => issue.swatch === seed.swatch && !soft)) continue;
    collect(map, previous, sample(N, Math.max(2, Math.floor(Math.sqrt(N / 2500))), () => true), labels, regions);
    const part = area.get(seed.swatch) ?? seed.area;
    const matches = contenders(regions, (r) => {
      if (owner.has(r) || blocked.has(r) || (r.edge && r.count > SPILL * part)) return Infinity;
      const size = Math.abs(r.count - part) / Math.max(1, part);
      return size > 0.5 ? Infinity : size + Math.hypot(r.cx - seed.x, r.cy - seed.y) / Math.max(w, h);
    });
    const choice = chooseMatch(seed.swatch, matches);
    if (!choice && matches.length > 1) continue;
    const best = choice?.region;
    if (best) {
      owner.set(best, seed.swatch);
      matched.add(seed.swatch);
      discardSoft(seed.swatch);
      if (!choice?.reviewed) report(2, seed.swatch, `${name(seed.swatch)} moved a long way. Check that it landed on the right part`);
    } else if (!issues.some(({ issue, soft }) => soft && issue.swatch === seed.swatch)) {
      report(1, seed.swatch, `No paint found for ${name(seed.swatch)} on this drawing`);
    }
  }

  // Paint the matched areas, keeping hand strokes and existing paint, and place one seed in each.
  const next: Seed[] = [], pieces = new Map<number, number>(), covered = new Set<number>(), uncertain = new Set<number>();
  for (const [r, swatch] of owner) {
    const id = regions.indexOf(r);
    const kept = seeds.find((s) => s.swatch === swatch && labels[Math.round(s.y) * w + Math.round(s.x)] === id);
    const tx = kept?.x ?? r.cx, ty = kept?.y ?? r.cy;
    let placed: Seed | undefined, nearest = Infinity, painted = 0;
    for (const i of r.pixels) {
      if (paint[i] === 0 && paintOwner(owners, i) !== HAND_PAINT) {
        paint[i] = swatch;
        setPaintOwner(owners, i, REPEATED_PAINT);
      }
      if (paint[i] !== swatch) continue;
      painted++;
      const x = i % w, y = (i - x) / w, distance = (x - tx) ** 2 + (y - ty) ** 2;
      if (distance < nearest) { nearest = distance; placed = { x, y, swatch, area: r.count, repeated: true }; }
    }
    if (placed) next.push(placed);
    if (!r.edge && painted >= r.count * 0.98 && (r.before.get(swatch) ?? 0) >= r.count * 0.75) covered.add(swatch);
    else uncertain.add(swatch);
    if (r.count >= Math.max(PIECE_MIN, PIECE_SHARE * (area.get(swatch) ?? r.count))) pieces.set(swatch, (pieces.get(swatch) ?? 0) + 1);
  }
  const possibleSplits = new Map<number, number>();
  for (const [swatch, count] of pieces) {
    if (count > (clicks.get(swatch) ?? 1)) possibleSplits.set(swatch, Math.max(PIECE_MIN, PIECE_SHARE * (area.get(swatch) ?? 0)));
  }
  const earlier = paintPieces(previous, w, possibleSplits);
  for (const swatch of active) {
    if (!next.some((s) => s.swatch === swatch) && matched.has(swatch)) report(1, swatch, `No open area for the ${name(swatch)} fill`);
    const count = pieces.get(swatch) ?? 0;
    if (count > Math.max(clicks.get(swatch) ?? 1, earlier.get(swatch) ?? 0)) {
      report(2, swatch, `${name(swatch)} is now in ${count} pieces. Check that each piece should be ${name(swatch)}`);
    }
  }
  for (const swatch of covered) if (uncertain.has(swatch) || next.filter((seed) => seed.swatch === swatch).length < (clicks.get(swatch) ?? 1)) covered.delete(swatch);
  issues.sort((a, b) => a.rank - b.rank);
  return { paint, owners, seeds: next, issue: issues[0]?.issue ?? null, covered };
}
