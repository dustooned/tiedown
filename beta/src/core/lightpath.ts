import { placeAt, placedPoints, type Key, type Shape } from './project';

export type Point = readonly [number, number];
export interface LightPath { points: readonly Point[]; tangents?: readonly Point[] }
const ZERO: Point = [0, 0];

export function posedLightPath(shape: Shape, at: number): LightPath {
  const pose = placeAt(shape.keys, at);
  return { points: placedPoints(shape, at, pose), tangents: pose.tangents?.map(([x, y]) => [x * pose.scale, y * pose.scale]) };
}

export function shiftDuringHold(path: LightPath, shape: Shape, exposure: number, progress: number): LightPath {
  const motion = shape.holdMotion?.[exposure];
  if (!motion || !progress) return path;
  const [dx, dy] = motion;
  return { ...path, points: path.points.map(([x, y]) => [x + dx * progress, y + dy * progress]) };
}

export function setTangent(shape: Shape, pose: Key, index: number, dx: number, dy: number): Key {
  const n = Math.hypot(dx, dy);
  const scale = n > 0 ? Math.min(n, 2000) / n / pose.scale : 0;
  const tangents = shape.pts.map((_, i): Point => i === index ? [dx * scale, dy * scale] : pose.tangents?.[i] ?? ZERO);
  return { ...pose, tangents: tangents.some(([x, y]) => x || y) ? tangents : undefined };
}

function segments(path: LightPath, visit: (start: Point, out: Point, into: Point, end: Point, curved: boolean, index: number) => void, closed = true): void {
  path.points.forEach((start, i) => {
    if (!closed && i === path.points.length - 1) return;
    const j = (i + 1) % path.points.length, end = path.points[j]!;
    const a = path.tangents?.[i] ?? ZERO, b = path.tangents?.[j] ?? ZERO;
    visit(start, [start[0] + a[0], start[1] + a[1]], [end[0] - b[0], end[1] - b[1]], end, !!(a[0] || a[1] || b[0] || b[1]), i);
  });
}

export function traceLightPath(ctx: CanvasRenderingContext2D, path: LightPath, closed = true): void {
  ctx.beginPath();
  if (!path.points.length) return;
  ctx.moveTo(...path.points[0]!);
  if (!path.tangents) {
    for (const p of path.points.slice(1)) ctx.lineTo(...p);
  } else segments(path, (_, out, into, end, curved) => {
    if (curved) ctx.bezierCurveTo(...out, ...into, ...end);
    else ctx.lineTo(...end);
  }, closed);
  if (closed) ctx.closePath();
}

/** Sample the curves for hit-testing and offset guides. The painted outline uses the real Bézier path. */
export function outlinePoints(path: LightPath, sample?: (index: number, t: number) => void): readonly Point[] {
  if (!path.tangents) return path.points;
  const points: Point[] = [];
  segments(path, (a, b, c, d, curved, index) => {
    points.push(a);
    sample?.(index, 0);
    const steps = curved ? Math.min(96, Math.max(8, Math.ceil((Math.hypot(b[0]-a[0], b[1]-a[1]) +
      Math.hypot(c[0]-b[0], c[1]-b[1]) + Math.hypot(d[0]-c[0], d[1]-c[1])) / 6))) : 1;
    for (let i = 1; i < steps; i++) {
      const t = i / steps, u = 1 - t;
      points.push([u**3*a[0] + 3*u*u*t*b[0] + 3*u*t*t*c[0] + t**3*d[0], u**3*a[1] + 3*u*u*t*b[1] + 3*u*t*t*c[1] + t**3*d[1]]);
      sample?.(index, t);
    }
  });
  return points;
}

export function pointFeatherOutline(shape: Shape, path: LightPath) {
  const radii = path.points.map((_, i) => Math.max(0, Math.min(60, shape.pointFeather?.[i] ?? shape.soft)) * 2);
  if (!path.tangents) return { points: path.points, radii };
  const sampled: number[] = [];
  const points = outlinePoints(path, (i, t) => sampled.push(radii[i]! * (1 - t) + radii[(i + 1) % radii.length]! * t));
  return { points, radii: sampled };
}

export function pathBounds(path: LightPath): [number, number, number, number] {
  const pts = outlinePoints(path);
  const xs = pts.map(([x]) => x), ys = pts.map(([, y]) => y);
  return [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)];
}

/** A dotted guide approximately two blur radii beyond the path, in drawing coordinates. */
export function fadeOutline(points: readonly Point[], extent: number | readonly number[], dx: number, dy: number): Point[] {
  const n = points.length;
  const area = points.reduce((sum, [x,y], i) => {
    const [nx, ny] = points[(i + 1) % n]!;
    return sum + x*ny - nx*y;
  }, 0);
  const winding = area < 0 ? -1 : 1;
  const normal = (a: Point, b: Point): Point => {
    const x = b[0] - a[0], y = b[1] - a[1], length = Math.hypot(x, y) || 1;
    return [winding * y / length, -winding * x / length];
  };
  return points.map((p, i) => {
    const prev = normal(points[(i + n - 1) % n]!, p), next = normal(p, points[(i + 1) % n]!);
    const dot = prev[0] * next[0] + prev[1] * next[1];
    const scale = (typeof extent === 'number' ? extent : extent[i] ?? 0) / Math.max(0.5, 1 + dot);
    return [p[0] + dx + (prev[0] + next[0]) * scale, p[1] + dy + (prev[1] + next[1]) * scale];
  });
}
