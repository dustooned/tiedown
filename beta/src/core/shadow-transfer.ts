import { type Project, type ShadowSuggestion, type Shape } from './project';
import { pathBounds, posedLightPath, type Point } from './lightpath';

/** Exclusive right and bottom edges. */
type Bounds = [left: number, top: number, right: number, bottom: number];

export function connectedPart(paint: Uint8Array, width: number, part: number, anchor: number) {
  if (paint[anchor] !== part || !part) return null;
  const pixels = [anchor], seen = new Uint8Array(paint.length);
  seen[anchor] = 1;
  let left = width, top = paint.length / width, right = 0, bottom = 0;
  const add = (i: number) => {
    if (paint[i] !== part || seen[i]) return;
    seen[i] = 1;
    pixels.push(i);
  };
  for (let head = 0; head < pixels.length; head++) {
    const i = pixels[head]!, x = i % width, y = Math.floor(i / width);
    left = Math.min(left, x); top = Math.min(top, y);
    right = Math.max(right, x + 1); bottom = Math.max(bottom, y + 1);
    if (x > 0) add(i - 1);
    if (x < width - 1) add(i + 1);
    add(i - width);
    add(i + width);
  }
  return { pixels, bounds: [left, top, right, bottom] as Bounds };
}

function nearestPart(paint: Uint8Array, width: number, part: number, x: number, y: number): number {
  const start = Math.round(y) * width + Math.round(x);
  if (x >= 0 && x < width - 0.5 && paint[start] === part) return start;
  let nearest = -1, distance = Infinity;
  for (let i = 0; i < paint.length; i++) {
    if (paint[i] !== part) continue;
    const d = (i % width - x) ** 2 + (Math.floor(i / width) - y) ** 2;
    if (d < distance) { nearest = i; distance = d; }
  }
  return nearest;
}

export function canCarryShadow(shape: Shape, from: number): boolean {
  return shape.light === 'shadow' && !shape.remove && shape.part > 0 &&
    shape.keys.some((key) => key.at === from) && shape.keys.every((key) => key.at <= from);
}

export function shadowSuggestionApplies(p: Project, s: ShadowSuggestion, shape: Shape) {
  const drawing = p.exposures[s.at]?.drawing;
  return drawing !== undefined && s.at > s.from && s.shape === shape.id && s.part === shape.part &&
    shape.light === 'shadow' && !shape.remove && p.drawings[drawing]?.paint[s.anchor] === s.part &&
    (s.accepted ? !shape.keys.some((key) => key.at === s.at) : canCarryShadow(shape, s.from));
}

export function warpShadows(p: Project, shape: Shape, from: number): ShadowSuggestion[] {
  const source = p.exposures[from];
  if (!source || !p.approved[source.drawing] || !canCarryShadow(shape, from)) return [];
  const path = posedLightPath(shape, from), { points } = path;
  if (points.length < 3) return [];
  const cx = points.reduce((sum, pt) => sum + pt[0], 0) / points.length;
  const cy = points.reduce((sum, pt) => sum + pt[1], 0) / points.length;
  const { width } = p, part = shape.part, paint = p.drawings[source.drawing]!.paint;
  const sourceRegion = connectedPart(paint, width, part, nearestPart(paint, width, part, cx, cy));
  if (!sourceRegion) return [];
  const [left, top, right, bottom] = sourceRegion.bounds, w = right - left, h = bottom - top;
  const x = (left + right - 1) / 2, y = (top + bottom - 1) / 2;
  const [minX, minY, maxX, maxY] = pathBounds(path);
  if (maxX < left || minX >= right || maxY < top || minY >= bottom) return [];

  const accepted = new Set(p.shadowSuggestions?.filter((s) =>
    s.accepted && shadowSuggestionApplies(p, s, shape)).map((s) => s.at));
  const results: ShadowSuggestion[] = [];
  for (let at = from + 1; at < p.exposures.length; at++) {
    const { drawing } = p.exposures[at]!;
    if (p.approved[drawing] || accepted.has(at)) continue;
    const target = p.drawings[drawing]!.paint;
    const anchor = nearestPart(target, width, part, x, y);
    const region = connectedPart(target, width, part, anchor);
    if (!region) continue;
    const [l, t, r, b] = region.bounds;
    const sx = (r - l) / w, sy = (b - t) / h;
    // A small disconnected patch of the same swatch is often a different body part.
    if (sx < .5 || sy < .5 || sx > 2 || sy > 2 ||
      Math.abs((l + r - 1) / 2 - x) > w || Math.abs((t + b - 1) / 2 - y) > h) continue;
    results.push({ shape: shape.id, part, from, at, anchor,
      points: points.map(([px, py]) => [l + (px - left) * sx, t + (py - top) * sy]),
      ...(path.tangents ? { tangents: path.tangents.map(([dx, dy]): Point => [dx * sx, dy * sy]) } : {}) });
  }
  return results;
}
