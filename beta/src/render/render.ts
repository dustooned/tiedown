/**
 * Draw a frame: the student's line on top of colour, with each light clipped to its part.
 * Every layer can also be drawn alone (for PNG export and the export switches).
 */
import { placedPoints, type Drawing, type Light, type Project, type Shape } from '../core/project';


export function makeCanvas(w: number, h: number): HTMLCanvasElement {
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  return c;
}

function hex(c: string): [number, number, number] {
  const v = c.replace('#', '');
  const n = parseInt(v.length === 3 ? v.split('').map((x) => x + x).join('') : v, 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

/** Does this browser blur with ctx.filter? (Older Safari ignores it.) */
let filterWorks: boolean | null = null;
function canFilter(): boolean {
  if (filterWorks !== null) return filterWorks;
  const c = makeCanvas(8, 8), x = c.getContext('2d')!;
  x.filter = 'blur(2px)';
  x.fillRect(4, 0, 4, 8);
  filterWorks = x.getImageData(2, 4, 1, 1).data[3]! > 0;
  return filterWorks;
}

/** Soften a canvas in place by `px`. Falls back to shrinking and enlarging where ctx.filter is ignored. */
function soften(c: HTMLCanvasElement, px: number): void {
  if (px <= 0) return;
  const tmp = makeCanvas(c.width, c.height), t = tmp.getContext('2d')!;
  if (canFilter()) {
    t.filter = `blur(${px}px)`;
    t.drawImage(c, 0, 0);
  } else {
    const s = Math.max(1, Math.round(px / 2));
    const small = makeCanvas(Math.max(1, Math.round(c.width / s)), Math.max(1, Math.round(c.height / s)));
    small.getContext('2d')!.drawImage(c, 0, 0, small.width, small.height);
    t.imageSmoothingQuality = 'high';
    t.drawImage(small, 0, 0, c.width, c.height);
  }
  const x = c.getContext('2d')!;
  x.clearRect(0, 0, c.width, c.height);
  x.drawImage(tmp, 0, 0);
}

// ---- caches: a drawing's colour and part masks are rebuilt only when its paint or the swatches change

const cache = new Map<string, HTMLCanvasElement>();
let swatchSig = '';
export function clearCache(): void { cache.clear(); }
function sigOf(p: Project) { return p.swatches.map((s) => `${s.id}${s.color}${s.grad ? s.grad.kind + s.grad.color2 + s.grad.angle : ''}`).join('|'); }

function bbox(paint: Uint8Array, w: number, h: number, id: number): [number, number, number, number] | null {
  let x0 = w, y0 = h, x1 = -1, y1 = -1;
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    if (paint[y * w + x] === id) { if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; }
  }
  return x1 < 0 ? null : [x0, y0, x1, y1];
}

/** The colour layer of a drawing: each swatch painted where the paint says, gradients across the part. */
export function colorLayer(p: Project, di: number): HTMLCanvasElement {
  const sig = sigOf(p);
  if (sig !== swatchSig) { cache.clear(); swatchSig = sig; }
  const d = p.drawings[di]!;
  const key = `c${di}:${d.rev}`;
  const hit = cache.get(key);
  if (hit) return hit;
  const { width: w, height: h } = p;
  const c = makeCanvas(w, h), x = c.getContext('2d')!;
  const img = x.createImageData(w, h);
  const rgb = new Map<number, [number, number, number]>();
  for (const s of p.swatches) rgb.set(s.id, hex(s.color));
  for (let i = 0; i < d.paint.length; i++) {
    const s = d.paint[i]!;
    if (!s) continue;
    const c3 = rgb.get(s);
    if (!c3) continue;
    img.data[i * 4] = c3[0]; img.data[i * 4 + 1] = c3[1]; img.data[i * 4 + 2] = c3[2]; img.data[i * 4 + 3] = 255;
  }
  x.putImageData(img, 0, 0);
  for (const s of p.swatches) {
    if (!s.grad) continue;
    const b = bbox(d.paint, w, h, s.id);
    if (!b) continue;
    const [x0, y0, x1, y1] = b;
    const cx = (x0 + x1) / 2, cy = (y0 + y1) / 2, r = Math.hypot(x1 - x0, y1 - y0) / 2;
    let g: CanvasGradient;
    if (s.grad.kind === 'radial') g = x.createRadialGradient(cx, cy - r * 0.3, 0, cx, cy, r);
    else {
      const a = (s.grad.angle * Math.PI) / 180, dx = Math.cos(a) * r, dy = Math.sin(a) * r;
      g = x.createLinearGradient(cx - dx, cy - dy, cx + dx, cy + dy);
    }
    g.addColorStop(0, s.color); g.addColorStop(1, s.grad.color2);
    const m = partMask(p, di, s.id);
    const tmp = makeCanvas(w, h), t = tmp.getContext('2d')!;
    t.fillStyle = g; t.fillRect(0, 0, w, h);
    t.globalCompositeOperation = 'destination-in'; t.drawImage(m, 0, 0);
    x.drawImage(tmp, 0, 0);
  }
  cache.set(key, c);
  return c;
}

/** White where a part is painted (part 0 = anything painted). */
export function partMask(p: Project, di: number, part: number): HTMLCanvasElement {
  const d = p.drawings[di]!;
  const key = `m${di}:${part}:${d.rev}`;
  const hit = cache.get(key);
  if (hit) return hit;
  const c = makeCanvas(p.width, p.height), x = c.getContext('2d')!;
  const img = x.createImageData(p.width, p.height);
  for (let i = 0; i < d.paint.length; i++) {
    const s = d.paint[i]!;
    if (s && (part === 0 || s === part)) { img.data[i * 4] = img.data[i * 4 + 1] = img.data[i * 4 + 2] = img.data[i * 4 + 3] = 255; }
  }
  x.putImageData(img, 0, 0);
  cache.set(key, c);
  return c;
}

export function lineLayer(d: Drawing): HTMLCanvasElement {
  const c = makeCanvas(d.line.width, d.line.height);
  c.getContext('2d')!.putImageData(d.line, 0, 0);
  return c;
}
const lineCache = new WeakMap<Drawing, HTMLCanvasElement>();
export function lineOf(d: Drawing): HTMLCanvasElement {
  let c = lineCache.get(d);
  if (!c) { c = lineLayer(d); lineCache.set(d, c); }
  return c;
}

function tracePath(x: CanvasRenderingContext2D, pts: [number, number][]): void {
  x.beginPath();
  pts.forEach(([px, py], i) => (i ? x.lineTo(px, py) : x.moveTo(px, py)));
  x.closePath();
}

/**
 * One light on one exposure, as its own transparent picture: the light's colour where its shapes
 * are, cut by remove shapes, and kept inside each shape's part.
 */
export function lightLayer(p: Project, ei: number, light: Light): HTMLCanvasElement | null {
  const e = p.exposures[ei];
  if (!e) return null;
  const { width: w, height: h } = p;
  const out = makeCanvas(w, h), o = out.getContext('2d')!;
  if (light.covers) {
    o.fillStyle = light.color; o.fillRect(0, 0, w, h);
    o.globalCompositeOperation = 'destination-in';
    o.drawImage(partMask(p, e.drawing, 0), 0, 0);
    return out;
  }
  const shapes = p.shapes.filter((s) => s.light === light.id);
  if (!shapes.length) return null;
  const parts = [...new Set(shapes.map((s) => s.part))];
  for (const part of parts) {
    const layer = makeCanvas(w, h), l = layer.getContext('2d')!;
    for (const s of shapes.filter((q) => q.part === part && !q.remove)) drawShape(layer, s, ei, light.color);
    for (const s of shapes.filter((q) => q.part === part && q.remove)) {
      const cut = makeCanvas(w, h);
      drawShape(cut, s, ei, '#000');
      l.globalCompositeOperation = 'destination-out';
      l.globalAlpha = s.strength / 100;
      l.drawImage(cut, 0, 0);
      l.globalAlpha = 1;
      l.globalCompositeOperation = 'source-over';
    }
    l.globalCompositeOperation = 'destination-in';
    l.drawImage(partMask(p, e.drawing, part), 0, 0);
    o.drawImage(layer, 0, 0);
  }
  return out;
}

function drawShape(c: HTMLCanvasElement, s: Shape, ei: number, color: string): void {
  if (s.pts.length < 3) return;
  const tmp = makeCanvas(c.width, c.height), t = tmp.getContext('2d')!;
  t.fillStyle = color;
  tracePath(t, placedPoints(s, ei));
  t.fill();
  soften(tmp, s.soft);
  const x = c.getContext('2d')!;
  x.globalAlpha = s.remove ? 1 : s.strength / 100;
  x.drawImage(tmp, 0, 0);
  x.globalAlpha = 1;
}

export interface Show {
  color: boolean;
  line: boolean;
  lights: boolean;
  /** Per-light export switches (missing = on). */
  only?: Partial<Record<string, boolean>>;
  background?: string | null;
}

/** The whole frame for one exposure. */
export function composeFrame(p: Project, ei: number, show: Show, target?: HTMLCanvasElement): HTMLCanvasElement {
  const c = target ?? makeCanvas(p.width, p.height);
  if (c.width !== p.width || c.height !== p.height) { c.width = p.width; c.height = p.height; }
  const x = c.getContext('2d')!;
  x.clearRect(0, 0, c.width, c.height);
  const e = p.exposures[ei];
  if (!e) return c;
  if (show.background) { x.fillStyle = show.background; x.fillRect(0, 0, c.width, c.height); }
  // colour and light are worked out on their own canvas, so blend modes see only the paint
  const art = makeCanvas(p.width, p.height), a = art.getContext('2d')!;
  if (show.color) a.drawImage(colorLayer(p, e.drawing), 0, 0);
  if (show.lights) {
    for (const light of p.lights) {
      if (!light.on || show.only?.[light.id] === false) continue;
      const layer = lightLayer(p, ei, light);
      if (!layer) continue;
      a.globalAlpha = light.strength / 100;
      a.globalCompositeOperation = show.color ? light.blend : 'source-over';
      a.drawImage(layer, 0, 0);
    }
    a.globalAlpha = 1; a.globalCompositeOperation = 'source-over';
  }
  x.drawImage(art, 0, 0);
  if (show.line) x.drawImage(lineOf(p.drawings[e.drawing]!), 0, 0);
  return c;
}

/** Lines in blue on black with one part in white: for checking fills and choosing parts. */
export function partView(p: Project, ei: number, part: number, target: HTMLCanvasElement): void {
  const e = p.exposures[ei];
  const x = target.getContext('2d')!;
  x.fillStyle = '#000'; x.fillRect(0, 0, target.width, target.height);
  if (!e) return;
  x.drawImage(partMask(p, e.drawing, part), 0, 0);
  const tint = makeCanvas(p.width, p.height), t = tint.getContext('2d')!;
  t.drawImage(lineOf(p.drawings[e.drawing]!), 0, 0);
  t.globalCompositeOperation = 'source-in';
  t.fillStyle = '#4f8fe0'; t.fillRect(0, 0, p.width, p.height);
  x.drawImage(tint, 0, 0);
}
