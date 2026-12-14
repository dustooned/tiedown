import { placeAt, type Drawing, type Key, type Project, type ShadowSuggestion, type Shape } from './project';
import { pathBounds, posedLightPath, type LightPath, type Point } from './lightpath';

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

function trackingSource(p: Project, shape: Shape, from: number) {
  const path = posedLightPath(shape, from), { points } = path;
  if (points.length < 3) return;
  const cx = points.reduce((sum, pt) => sum + pt[0], 0) / points.length;
  const cy = points.reduce((sum, pt) => sum + pt[1], 0) / points.length;
  const { width } = p, part = shape.part, paint = p.drawings[p.exposures[from]!.drawing]!.paint;
  const sourceRegion = connectedPart(paint, width, part, nearestPart(paint, width, part, cx, cy));
  if (!sourceRegion) return;
  const [left, top, right, bottom] = sourceRegion.bounds, w = right - left, h = bottom - top;
  const x = (left + right - 1) / 2, y = (top + bottom - 1) / 2;
  const [minX, minY, maxX, maxY] = pathBounds(path);
  if (maxX < left || minX >= right || maxY < top || minY >= bottom) return;
  return { path, left, top, w, h, x, y };
}

function transfer(p: Project, shape: Shape, from: number, at: number, source: NonNullable<ReturnType<typeof trackingSource>>): ShadowSuggestion | null {
  const { path, left, top, w, h, x, y } = source, { width } = p, { part } = shape;
  const target = p.drawings[p.exposures[at]!.drawing]!.paint;
  const anchor = nearestPart(target, width, part, x, y);
  const region = connectedPart(target, width, part, anchor);
  if (!region) return null;
  const [l, t, r, b] = region.bounds;
  const sx = (r - l) / w, sy = (b - t) / h;
  // A small disconnected patch of the same swatch is often a different body part.
  if (sx < .5 || sy < .5 || sx > 2 || sy > 2 ||
    Math.abs((l + r - 1) / 2 - x) > w || Math.abs((t + b - 1) / 2 - y) > h) return null;
  return { shape: shape.id, part, from, at, anchor,
    points: path.points.map(([px, py]) => [l + (px - left) * sx, t + (py - top) * sy]),
    ...(path.tangents ? { tangents: path.tangents.map(([dx, dy]): Point => [dx * sx, dy * sy]) } : {}) };
}

export function warpShadows(p: Project, shape: Shape, from: number): ShadowSuggestion[] {
  const source = p.exposures[from];
  if (!source || !p.approved[source.drawing] || !canCarryShadow(shape, from)) return [];
  const region = trackingSource(p, shape, from);
  if (!region) return [];
  const accepted = new Set(p.shadowSuggestions?.filter((s) =>
    s.accepted && shadowSuggestionApplies(p, s, shape)).map((s) => s.at));
  const results: ShadowSuggestion[] = [];
  for (let at = from + 1; at < p.exposures.length; at++) {
    const { drawing } = p.exposures[at]!;
    if (p.approved[drawing] || accepted.has(at)) continue;
    const proposal = transfer(p, shape, from, at, region);
    if (proposal) results.push(proposal);
  }
  return results;
}

const tracked = new WeakMap<Shape, {
  part: number; key: Key; source: Drawing; rev: number; points: Shape['pts']; region: ReturnType<typeof trackingSource>;
  targets: Map<number, { drawing: Drawing; rev: number; result: ShadowSuggestion | null }>;
}>();

/** Undefined means the exposure uses manual placement. Null means a matching matte could not be found. */
export function trackedLight(p: Project, shape: Shape, at: number): ShadowSuggestion | null | undefined {
  if (!shape.tracking || !shape.part || shape.remove) return;
  let key: Key | undefined;
  for (const candidate of shape.keys) if (candidate.at <= at && (!key || candidate.at > key.at)) key = candidate;
  if (!key || key.at === at) return;
  const original = p.exposures[key.at], exposure = p.exposures[at];
  if (!original || !exposure) return;
  const source = p.drawings[original.drawing]!, drawing = p.drawings[exposure.drawing]!;
  let cache = tracked.get(shape);
  if (!cache || cache.part !== shape.part || cache.key !== key || cache.source !== source || cache.rev !== source.rev || cache.points !== shape.pts) {
    cache = { part: shape.part, key, source, rev: source.rev, points: shape.pts, region: trackingSource(p, shape, key.at), targets: new Map() };
    tracked.set(shape, cache);
  }
  const hit = cache.targets.get(at);
  if (hit?.drawing === drawing && hit.rev === drawing.rev) return hit.result;
  const result = cache.region ? transfer(p, shape, key.at, at, cache.region) : null;
  if (cache.targets.size === 240) cache.targets.delete(cache.targets.keys().next().value!);
  cache.targets.set(at, { drawing, rev: drawing.rev, result });
  return result;
}

export function trackedPose(p: Project, shape: Shape, at: number): Key {
  const placement = acceptedLight(p, shape, at) ?? trackedLight(p, shape, at);
  if (!placement) return placeAt(shape.keys, at);
  const offsets = placement.points.map(([x, y], i) => [x - shape.pts[i]![0], y - shape.pts[i]![1]] as const);
  const dx = offsets.reduce((sum, p) => sum + p[0], 0) / offsets.length;
  const dy = offsets.reduce((sum, p) => sum + p[1], 0) / offsets.length;
  return { at, dx, dy, scale: 1, tangents: placement.tangents,
    corners: offsets.map(([x, y]) => [x - dx, y - dy]) };
}

function acceptedLight(p: Project, shape: Shape, at: number): ShadowSuggestion | undefined {
  return p.shadowSuggestions?.find((s) => s.at === at && s.accepted && shadowSuggestionApplies(p, s, shape));
}

export function proposedLightPath(p: Project, shape: Shape, at: number): LightPath {
  return acceptedLight(p, shape, at) ?? trackedLight(p, shape, at) ?? posedLightPath(shape, at);
}
