/**
 * Draw a frame: the student's line on top of colour, with each light clipped to its part.
 * Every layer can also be drawn alone (for PNG export and the export switches).
 */
import {
  ORIGINAL_PAINT, placedPoints, supportsDirectionalEdge,
  type DirectionalEdge, type Drawing, type Gradient, type Light, type Project, type ShadowSuggestion, type Shape,
} from '../core/project';
import { hexRgb, paintAlpha } from '../core/paint';
import { connectedPart, shadowSuggestionApplies } from '../core/shadow-transfer';


export function makeCanvas(w: number, h: number): HTMLCanvasElement {
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  return c;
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
let cacheDrawings: Drawing[] | undefined;
let connectedMask: {
  drawing: Drawing; rev: number; anchor: number; part: number; canvas: HTMLCanvasElement;
  bounds?: [number, number, number, number];
} | undefined;
export function clearCache(): void { cache.clear(); cacheDrawings = undefined; connectedMask = undefined; }
function useCache(p: Project): void {
  const sig = p.swatches.map((s) => `${s.id}:${s.sourceRgb}:${s.color}:${s.grad ? s.grad.kind + s.grad.color2 + s.grad.angle : ''}`).join('|');
  if (cacheDrawings !== p.drawings || sig !== swatchSig) {
    cache.clear();
    cacheDrawings = p.drawings;
    swatchSig = sig;
  }
}

function bbox(paint: Uint8Array, w: number, h: number, id: number): [number, number, number, number] | null {
  let x0 = w, y0 = h, x1 = -1, y1 = -1;
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    if (paint[y * w + x] === id) { if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; }
  }
  return x1 < 0 ? null : [x0, y0, x1, y1];
}

function gradientPaint(ctx: CanvasRenderingContext2D, color: string, grad: Gradient, cx: number, cy: number, r: number): CanvasGradient {
  const angle = grad.angle * Math.PI / 180;
  const dx = Math.cos(angle) * r, dy = Math.sin(angle) * r;
  const paint = grad.kind === 'radial'
    ? ctx.createRadialGradient(cx, cy - r * 0.3, 0, cx, cy, r)
    : ctx.createLinearGradient(cx - dx, cy - dy, cx + dx, cy + dy);
  paint.addColorStop(0, color);
  paint.addColorStop(1, grad.color2);
  return paint;
}

/** The colour layer of a drawing: each swatch painted where the paint says, gradients across the part. */
export function colorLayer(p: Project, di: number): HTMLCanvasElement {
  useCache(p);
  const d = p.drawings[di]!;
  const key = `c${di}:${d.rev}`;
  const hit = cache.get(key);
  if (hit) return hit;
  const { width: w, height: h } = p;
  const c = makeCanvas(w, h), x = c.getContext('2d')!;
  const img = x.createImageData(w, h);
  const swatches = new Map(p.swatches.map((s) => [s.id, { rgb: hexRgb(s.color), original: s.sourceRgb }]));
  const source = d.sourceFill?.image.data;
  for (let i = 0; i < d.paint.length; i++) {
    const id = d.paint[i]!, offset = i * 4;
    if (!id) continue;
    if (source && id === ORIGINAL_PAINT) {
      for (let c = 0; c < 4; c++) img.data[offset + c] = source[offset + c]!;
      continue;
    }
    const swatch = swatches.get(id);
    if (!swatch) continue;
    img.data[offset] = swatch.rgb >> 16;
    img.data[offset + 1] = (swatch.rgb >> 8) & 255;
    img.data[offset + 2] = swatch.rgb & 255;
    img.data[offset + 3] = paintAlpha(id, source, offset, swatch.original);
  }
  for (const s of p.swatches) {
    if (!s.grad) continue;
    const b = bbox(d.paint, w, h, s.id);
    if (!b) continue;
    const [x0, y0, x1, y1] = b;
    const cx = (x0 + x1) / 2, cy = (y0 + y1) / 2, r = Math.hypot(x1 - x0, y1 - y0) / 2;
    if (!r) continue;
    // Replace RGB in this part and keep the paint's original coverage at soft edges.
    const gw = x1 - x0 + 1, gh = y1 - y0 + 1;
    x.fillStyle = gradientPaint(x, s.color, s.grad, cx, cy, r);
    x.fillRect(x0, y0, gw, gh);
    const gradient = x.getImageData(x0, y0, gw, gh).data;
    for (let row = 0; row < gh; row++) {
      for (let col = 0; col < gw; col++) {
        const i = (y0 + row) * w + x0 + col;
        if (d.paint[i] !== s.id) continue;
        const j = (row * gw + col) * 4;
        for (let c = 0; c < 3; c++) img.data[i * 4 + c] = gradient[j + c]!;
      }
    }
    x.clearRect(x0, y0, gw, gh);
  }
  x.putImageData(img, 0, 0);
  cache.set(key, c);
  return c;
}

/** White where a part is painted (part 0 = anything painted). */
export function partMask(p: Project, di: number, part: number, usePaintOpacity = true): HTMLCanvasElement {
  useCache(p);
  const d = p.drawings[di]!;
  const key = `m${di}:${part}:${d.rev}:${usePaintOpacity}`;
  const hit = cache.get(key);
  if (hit) return hit;
  const c = makeCanvas(p.width, p.height), x = c.getContext('2d')!;
  const img = x.createImageData(p.width, p.height);
  const source = usePaintOpacity ? d.sourceFill?.image.data : undefined;
  const colors = source ? new Map(p.swatches.map((s) => [s.id, s.sourceRgb])) : null;
  for (let i = 0; i < d.paint.length; i++) {
    const s = d.paint[i]!;
    if (s && (part === 0 || s === part)) {
      const offset = i * 4;
      img.data[offset] = img.data[offset + 1] = img.data[offset + 2] = 255;
      img.data[offset + 3] = paintAlpha(s, source, offset, colors?.get(s));
    }
  }
  x.putImageData(img, 0, 0);
  cache.set(key, c);
  return c;
}

/** A review thumbnail with a tint over the flagged part and the student's ink above it. */
export function checkPreview(p: Project, di: number, swatch?: number): HTMLCanvasElement {
  const max = Math.min(1, 500 / Math.max(p.width, p.height));
  const c = makeCanvas(Math.max(1, Math.round(p.width * max)), Math.max(1, Math.round(p.height * max)));
  const g = c.getContext('2d')!;
  g.drawImage(colorLayer(p, di), 0, 0, c.width, c.height);
  if (swatch !== undefined) {
    const highlight = makeCanvas(c.width, c.height), h = highlight.getContext('2d')!;
    h.fillStyle = '#ffaf36';
    h.fillRect(0, 0, c.width, c.height);
    h.globalCompositeOperation = 'destination-in';
    h.drawImage(partMask(p, di, swatch), 0, 0, c.width, c.height);
    g.globalAlpha = 0.64;
    g.drawImage(highlight, 0, 0);
    g.globalAlpha = 1;
  }
  g.drawImage(lineOf(p.drawings[di]!), 0, 0, c.width, c.height);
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
export function lightLayer(p: Project, ei: number, light: Light, usePaintOpacity = true, preview?: ShadowSuggestion): HTMLCanvasElement | null {
  const e = p.exposures[ei];
  if (!e) return null;
  const { width: w, height: h } = p;
  const out = makeCanvas(w, h), o = out.getContext('2d')!;
  if (light.covers) {
    o.fillStyle = light.color; o.fillRect(0, 0, w, h);
    o.globalCompositeOperation = 'destination-in';
    o.drawImage(partMask(p, e.drawing, 0, usePaintOpacity), 0, 0);
    return out;
  }
  const shapes = p.shapes.filter((s) => s.light === light.id);
  if (!shapes.length) return null;
  const suggestions = light.id === 'shadow' ? (p.shadowSuggestions ?? []).filter((s) => s.at === ei && s.accepted) : [];
  if (light.id === 'shadow' && preview?.at === ei) suggestions.push(preview);
  const parts = [...new Set(shapes.map((s) => s.part))];
  for (const part of parts) {
    const layer = makeCanvas(w, h), l = layer.getContext('2d')!;
    for (const s of shapes.filter((q) => q.part === part && !q.remove)) {
      const suggestion = suggestions.find((q) => shadowSuggestionApplies(p, q, s));
      const clip = suggestion && connectedPartMask(p, e.drawing, suggestion).canvas;
      drawShape(layer, s, ei, light.color, suggestion, clip);
    }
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
    l.drawImage(partMask(p, e.drawing, part, usePaintOpacity), 0, 0);
    o.drawImage(layer, 0, 0);
  }
  return out;
}

function connectedPartMask(p: Project, di: number, suggestion: ShadowSuggestion) {
  const drawing = p.drawings[di]!, { anchor, part } = suggestion;
  if (connectedMask?.drawing === drawing && connectedMask.rev === drawing.rev &&
    connectedMask.anchor === anchor && connectedMask.part === part) return connectedMask;
  const canvas = makeCanvas(p.width, p.height), ctx = canvas.getContext('2d')!;
  const image = ctx.createImageData(p.width, p.height);
  const region = connectedPart(drawing.paint, p.width, part, anchor);
  for (const i of region?.pixels ?? []) image.data[i * 4 + 3] = 255;
  ctx.putImageData(image, 0, 0);
  return connectedMask = { drawing, rev: drawing.rev, anchor, part, canvas, bounds: region?.bounds };
}

function shapeMask(points: [number, number][], color: string, width: number, height: number, x = 0, y = 0): HTMLCanvasElement {
  const canvas = makeCanvas(width, height), ctx = canvas.getContext('2d')!;
  ctx.translate(-x, -y);
  ctx.fillStyle = color;
  tracePath(ctx, points);
  ctx.fill();
  ctx.resetTransform();
  return canvas;
}

/** Solid interiors keep their opacity because the shifted copies have a total weight of one. */
const EDGE_WEIGHTS = [112 / 256, 64 / 256, 40 / 256, 24 / 256, 16 / 256];

function directionalMask(
  c: HTMLCanvasElement, points: [number, number][], color: string, edge: DirectionalEdge,
): { canvas: HTMLCanvasElement; x: number; y: number } | null {
  const distance = Math.max(0, Math.min(120, edge.distance)), softness = Math.max(0, Math.min(60, edge.softness));
  const angle = (edge.angle % 360) * Math.PI / 180;
  const dx = Math.cos(angle) * distance, dy = Math.sin(angle) * distance;
  const pad = Math.ceil(4 * softness) + 2;
  const xs = points.map(([x]) => x), ys = points.map(([, y]) => y);
  // Keep source pixels just outside the frame that can be blurred or shifted onto it.
  const left = Math.max(Math.floor(Math.min(...xs)) - pad, Math.floor(-Math.max(dx, 0)) - pad);
  const top = Math.max(Math.floor(Math.min(...ys)) - pad, Math.floor(-Math.max(dy, 0)) - pad);
  const right = Math.min(Math.ceil(Math.max(...xs)) + pad, c.width + Math.ceil(-Math.min(dx, 0)) + pad);
  const bottom = Math.min(Math.ceil(Math.max(...ys)) + pad, c.height + Math.ceil(-Math.min(dy, 0)) + pad);
  const x = Math.max(0, Math.floor(left + Math.min(dx, 0)));
  const y = Math.max(0, Math.floor(top + Math.min(dy, 0)));
  const w = Math.min(c.width, Math.ceil(right + Math.max(dx, 0))) - x;
  const h = Math.min(c.height, Math.ceil(bottom + Math.max(dy, 0))) - y;
  if (w <= 0 || h <= 0 || right <= left || bottom <= top) return null;

  const wide = shapeMask(points, color, right - left, bottom - top, left, top);
  if (!distance) {
    soften(wide, softness);
    return { canvas: wide, x: left, y: top };
  }
  const narrow = softness ? makeCanvas(wide.width, wide.height) : wide;
  if (softness) {
    narrow.getContext('2d')!.drawImage(wide, 0, 0);
    soften(narrow, softness * .35);
    soften(wide, softness);
  }
  const canvas = makeCanvas(w, h), ctx = canvas.getContext('2d')!;
  ctx.globalCompositeOperation = 'lighter';
  for (const [i, weight] of EDGE_WEIGHTS.entries()) {
    const t = i / (EDGE_WEIGHTS.length - 1);
    const offset = .6 * t + .4 * (2 ** (10 * (t - 1)) - 2 ** -10) / (1 - 2 ** -10);
    ctx.globalAlpha = weight;
    ctx.drawImage(i < 2 ? narrow : wide, left - x + dx * offset, top - y + dy * offset);
  }
  ctx.globalAlpha = 1;
  ctx.globalCompositeOperation = 'source-over';
  return { canvas, x, y };
}

function drawShape(c: HTMLCanvasElement, s: Shape, ei: number, color: string, suggestion?: ShadowSuggestion, clip?: HTMLCanvasElement): void {
  if (s.pts.length < 3) return;
  const points = suggestion?.points ?? placedPoints(s, ei);
  const edge = s.directionalEdge;
  const directional = edge?.on && supportsDirectionalEdge(s) &&
    [edge.angle, edge.distance, edge.softness].every(Number.isFinite);
  const raster = directional ? directionalMask(c, points, color, edge) :
    { canvas: shapeMask(points, color, c.width, c.height), x: 0, y: 0 };
  if (!raster) return;
  const { canvas, x, y } = raster;
  if (!directional) soften(canvas, s.soft);
  const grad = s.gradient;
  if (!s.remove && grad && Number.isFinite(grad.angle) && /^#[\da-f]{6}$/i.test(grad.color2)) {
    const xs = points.map(([px]) => px), ys = points.map(([, py]) => py);
    const left = Math.min(...xs), right = Math.max(...xs), top = Math.min(...ys), bottom = Math.max(...ys);
    const r = Math.max(1, Math.hypot(right - left, bottom - top) / 2);
    const ctx = canvas.getContext('2d')!;
    // Colour the softened mask in drawing coordinates so the taper and its crop cannot shift the gradient.
    ctx.fillStyle = gradientPaint(ctx, color, grad, (left + right) / 2 - x, (top + bottom) / 2 - y, r);
    ctx.globalCompositeOperation = 'source-in';
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.globalCompositeOperation = 'source-over';
  }
  if (clip) {
    const ctx = canvas.getContext('2d')!;
    ctx.globalCompositeOperation = 'destination-in';
    ctx.drawImage(clip, -x, -y);
  }
  const ctx = c.getContext('2d')!;
  ctx.globalAlpha = s.remove ? 1 : s.strength / 100;
  ctx.drawImage(canvas, x, y);
  ctx.globalAlpha = 1;
}

export interface Show {
  color: boolean;
  line: boolean;
  lights: boolean;
  /** Per-light export switches (missing = on). */
  only?: Partial<Record<string, boolean>>;
  background?: string | null;
  /** Only Check can display a pending suggestion. */
  shadowPreview?: ShadowSuggestion;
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
      const layer = lightLayer(p, ei, light, true, show.shadowPreview);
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

/** Use the same crop and renderer for the current drawing and the optional Check preview. */
export function compareShadow(p: Project, suggestion: ShadowSuggestion, proposed: boolean): HTMLCanvasElement {
  const di = p.exposures[suggestion.at]!.drawing;
  const box = connectedPartMask(p, di, suggestion).bounds;
  const frame = composeFrame(p, suggestion.at, { color: true, line: true, lights: true,
    shadowPreview: proposed ? suggestion : undefined });
  if (!box) return frame;
  const [left, top, right, bottom] = box;
  const margin = Math.ceil(Math.max(right - left, bottom - top) * .25);
  const x = Math.max(0, left - margin), y = Math.max(0, top - margin);
  const w = Math.min(p.width, right + margin) - x, h = Math.min(p.height, bottom + margin) - y;
  const scale = Math.min(1, 480 / Math.max(w, h));
  const out = makeCanvas(Math.max(1, Math.round(w * scale)), Math.max(1, Math.round(h * scale)));
  out.getContext('2d')!.drawImage(frame, x, y, w, h, 0, 0, out.width, out.height);
  return out;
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
