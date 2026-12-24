/**
 * Draw a frame: the student's line on top of colour, with each light clipped to its part.
 * Every layer can also be drawn alone (for PNG export and the export switches).
 */
import {
  fillCandidateBounds, gradientAngle, lightOpacity, lineStyleOf, ORIGINAL_PAINT, resolvedLightShape, supportsDirectionalEdge,
  type DirectionalEdge, type Drawing, type FillReview, type Gradient, type Light, type Project, type ShadowSuggestion, type Shape,
} from '../core/project';
import { fadeOutline, pathBounds, pointFeatherOutline, posedLightPath, shiftDuringHold, traceLightPath, type LightPath } from '../core/lightpath';
import { matteDistances } from '../core/matte';
import type { FillCoverage } from '../core/fill-coverage';
import { hexRgb, paintAlpha } from '../core/paint';
import type { PixelSpot } from '../core/pixel-check';
import { connectedPart, shadowSuggestionApplies, trackedLight } from '../core/shadow-transfer';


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

interface PaintLayer { canvas: HTMLCanvasElement; pigment?: HTMLCanvasElement }
interface ShotCache { sig: string; paint: Map<string, PaintLayer>; masks: Map<string, HTMLCanvasElement> }
/** One cache per open shot, so drawing another character in the live scene leaves the working layer's alone. */
let shotCaches = new WeakMap<Drawing[], ShotCache>();
let paintCache = new Map<string, PaintLayer>();
let maskCache = new Map<string, HTMLCanvasElement>();
const distanceCache = new WeakMap<Drawing, { rev: number; distance: Uint8Array }>();
const textureCache = new WeakMap<ImageData, HTMLCanvasElement>();
type LightTarget = 'paint' | 'ink';
const connectedMasks = new Map<LightTarget, {
  drawing: Drawing; rev: number; anchor: number; part: number; canvas: HTMLCanvasElement;
  bounds?: [number, number, number, number];
}>();
export function clearCache(): void { shotCaches = new WeakMap(); paintCache.clear(); maskCache.clear(); connectedMasks.clear(); }
function useCache(p: Project): void {
  const sig = p.swatches.map((s) => `${s.id}:${s.sourceRgb}:${s.color}:${s.grad ? s.grad.kind + s.grad.color2 + s.grad.angle : ''}`).join('|');
  let cache = shotCaches.get(p.drawings);
  if (cache?.sig !== sig) shotCaches.set(p.drawings, cache = { sig, paint: new Map(), masks: new Map() });
  paintCache = cache.paint;
  maskCache = cache.masks;
}

function bbox(paint: Uint8Array, w: number, h: number, id: number): [number, number, number, number] | null {
  let x0 = w, y0 = h, x1 = -1, y1 = -1;
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    if (paint[y * w + x] === id) { if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; }
  }
  return x1 < 0 ? null : [x0, y0, x1, y1];
}

function gradientPaint(ctx: CanvasRenderingContext2D, color: string, grad: Gradient, cx: number, cy: number, r: number): CanvasGradient | string {
  if (r <= 0 || ![cx, cy, r].every(Number.isFinite)) return color;
  const angle = gradientAngle(grad) * Math.PI / 180;
  const dx = Math.cos(angle) * r, dy = Math.sin(angle) * r;
  const radial = grad.kind === 'radial';
  const [x0, y0, x1, y1] = radial ? [cx, cy - r * 0.3, cx, cy] as const : [cx - dx, cy - dy, cx + dx, cy + dy] as const;
  if (![x0, y0, x1, y1].every(Number.isFinite)) return color;
  try {
    const paint = radial ? ctx.createRadialGradient(x0, y0, 0, x1, y1, r) : ctx.createLinearGradient(x0, y0, x1, y1);
    paint.addColorStop(0, color);
    paint.addColorStop(1, grad.color2);
    return paint;
  } catch {
    return color;
  }
}

/** The colour layer of a drawing: each swatch painted where the paint says, gradients across the part. */
export function colorLayer(p: Project, di: number): HTMLCanvasElement {
  return paintLayer(p, di).canvas;
}

function featherMatte(d: Drawing, width: number): ((i: number, alpha: number) => number) | undefined {
  if (!d.matteFeather) return;
  let cached = distanceCache.get(d);
  if (cached?.rev !== d.rev) {
    cached = { rev: d.rev, distance: matteDistances(d.paint, width, 9) };
    distanceCache.set(d, cached);
  }
  const { distance } = cached, feather = d.matteFeather;
  return (i, alpha) => {
    const radius = Math.min(8, feather[d.paint[i]!] ?? 0);
    return radius > 0 ? Math.round(alpha * Math.min(1, (distance[i]! - .5) / radius)) : alpha;
  };
}

function paintLayer(p: Project, di: number): PaintLayer {
  useCache(p);
  const d = p.drawings[di]!;
  const key = `${di}:${d.rev}`;
  const hit = paintCache.get(key);
  if (hit) return hit;
  const { width: w, height: h } = p;
  const c = makeCanvas(w, h), x = c.getContext('2d')!;
  const img = x.createImageData(w, h);
  const looks = p.swatches.map((s) => ({ ...s, ...d.paintLooks?.[s.id] }));
  const swatches = new Map(looks.map((s) => [s.id, { rgb: hexRgb(s.color), original: s.sourceRgb }]));
  const source = d.sourceFill?.image.data;
  const feather = featherMatte(d, w);
  let translucent = false;
  for (let i = 0; i < d.paint.length; i++) {
    const id = d.paint[i]!, offset = i * 4;
    if (!id) continue;
    if (source && id === ORIGINAL_PAINT) {
      for (let c = 0; c < 4; c++) img.data[offset + c] = source[offset + c]!;
    } else {
      const swatch = swatches.get(id);
      if (!swatch) continue;
      img.data[offset] = swatch.rgb >> 16;
      img.data[offset + 1] = (swatch.rgb >> 8) & 255;
      img.data[offset + 2] = swatch.rgb & 255;
      img.data[offset + 3] = paintAlpha(id, source, offset, swatch.original);
    }
    const alpha = feather ? feather(i, img.data[offset + 3]!) : img.data[offset + 3]!;
    img.data[offset + 3] = alpha;
    translucent ||= alpha > 0 && alpha < 255;
  }
  for (const s of looks) {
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
  const layer: PaintLayer = { canvas: c };
  if (translucent) {
    // Use the original RGB at translucent pixels so blending never reads a colour rounded by alpha.
    for (let alpha = 3; alpha < img.data.length; alpha += 4) {
      if (img.data[alpha]) img.data[alpha] = 255;
    }
    layer.pigment = makeCanvas(w, h);
    layer.pigment.getContext('2d')!.putImageData(img, 0, 0);
  }
  paintCache.set(key, layer);
  return layer;
}

/** White where a part is painted (part 0 = anything painted). */
export function partMask(p: Project, di: number, part: number, usePaintOpacity = true): HTMLCanvasElement {
  useCache(p);
  const d = p.drawings[di]!;
  const key = `${di}:${part}:${d.rev}:${usePaintOpacity}`;
  const hit = maskCache.get(key);
  if (hit) return hit;
  const c = makeCanvas(p.width, p.height), x = c.getContext('2d')!;
  const img = x.createImageData(p.width, p.height);
  const source = usePaintOpacity ? d.sourceFill?.image.data : undefined;
  const feather = usePaintOpacity ? featherMatte(d, p.width) : undefined;
  const colors = source ? new Map(p.swatches.map((s) => [s.id, s.sourceRgb])) : null;
  for (let i = 0; i < d.paint.length; i++) {
    const s = d.paint[i]!;
    if (s && (part === 0 || s === part)) {
      const offset = i * 4;
      img.data[offset] = img.data[offset + 1] = img.data[offset + 2] = 255;
      const alpha = paintAlpha(s, source, offset, colors?.get(s));
      img.data[offset + 3] = feather ? feather(i, alpha) : alpha;
    }
  }
  x.putImageData(img, 0, 0);
  maskCache.set(key, c);
  return c;
}

/** A review thumbnail with a tint over the flagged part and the student's ink above it. */
export function checkPreview(p: Project, di: number, swatch?: number, candidates: FillReview['candidates'] = [], patch?: FillCoverage): HTMLCanvasElement {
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
  if (patch?.runs) {
    g.save();
    g.scale(c.width / p.width, c.height / p.height);
    g.beginPath();
    for (const [i, length] of patch.runs) g.rect(i % p.width, Math.floor(i / p.width), length, 1);
    g.fillStyle = 'rgba(255, 120, 56, .85)';
    g.fill();
    g.restore();
  }
  g.drawImage(inkLayer(p, di), 0, 0, c.width, c.height);
  if (patch && !patch.runs) {
    g.save();
    g.strokeStyle = '#ff7838';
    g.lineWidth = 2;
    for (const { x, y, width, height } of patch.spots) {
      g.strokeRect(x * c.width / p.width, y * c.height / p.height, width * c.width / p.width, height * c.height / p.height);
    }
    g.restore();
  }
  for (const candidate of candidates) {
    const [left, top, right, bottom] = fillCandidateBounds(candidate);
    const x = left * c.width / p.width, y = top * c.height / p.height;
    const w = (right - left + 1) * c.width / p.width, h = (bottom - top + 1) * c.height / p.height;
    g.strokeStyle = '#30271c'; g.lineWidth = 4; g.setLineDash([]); g.strokeRect(x, y, w, h);
    g.strokeStyle = '#ffbc5f'; g.lineWidth = 2; g.setLineDash([4, 3]); g.strokeRect(x, y, w, h);
  }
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

type InkEntry = { revision: number; signature: string; canvas: HTMLCanvasElement };
const inkCache = new WeakMap<Drawing, InkEntry>();
const inkPigmentCache = new WeakMap<Drawing, InkEntry>();

/** Nearby paint can own the ink beyond a fill boundary. A tie between swatches stays unassigned. */
function nearestPaint(paint: Uint8Array, width: number, height: number, index: number): number {
  if (paint[index]) return index;
  const x = index % width, y = Math.floor(index / width);
  let distance = 17, nearest = -1, part = 0;
  for (let yy = Math.max(0, y - 4); yy <= Math.min(height - 1, y + 4); yy++) {
    for (let xx = Math.max(0, x - 4); xx <= Math.min(width - 1, x + 4); xx++) {
      const at = yy * width + xx, nearby = paint[at]!, d = (xx - x) ** 2 + (yy - y) ** 2;
      if (!nearby || d > distance) continue;
      if (d === distance && nearby !== part) part = 0;
      if (d < distance) { distance = d; nearest = at; part = nearby; }
    }
  }
  return part ? nearest : -1;
}

/**
 * Styled ink shares the original alpha. Brush marks take precedence over a part's ink colour, then
 * the matched fill shade, then the colour for all lines. Line colour switched off keeps the drawn colour.
 */
export function inkLayer(p: Project, di: number, opaque = false): HTMLCanvasElement {
  const d = p.drawings[di]!, style = lineStyleOf(p), active = style.on && style.mix > 0;
  const rules = active ? Object.entries(p.inkColors ?? {}) : [], marks = active ? d.ink : undefined, match = active && style.matchFills;
  if (!opaque && !marks && !rules.length && !match) return lineOf(d);
  const swatchColors = marks || match ? p.swatches.map((s) => [s.id, s.color]) : [];
  const signature = JSON.stringify([rules, swatchColors, active && [style.matchFills, style.depth, style.mix]]);
  const cache = opaque ? inkPigmentCache : inkCache;
  const cached = cache.get(d);
  if (cached?.revision === d.rev && cached.signature === signature) return cached.canvas;
  const tints = new Map(rules.map(([part, color]) => [Number(part), hexRgb(color)]));
  const brushes = new Map(p.swatches.map((s) => [s.id, hexRgb(s.color)]));
  const keep = 1 - style.depth / 100, matched = new Map<number, number>();
  const fillShade = (id: number) => {
    let rgb = matched.get(id);
    if (rgb === undefined) {
      const local = d.paintLooks?.[id];
      const base = local ? hexRgb(local.color) : brushes.get(id);
      rgb = base === undefined || !Number.isFinite(base) ? -1 :
        (Math.round((base >> 16) * keep) << 16) | (Math.round(((base >> 8) & 255) * keep) << 8) | Math.round((base & 255) * keep);
      matched.set(id, rgb);
    }
    return rgb < 0 ? undefined : rgb;
  };
  const hasParts = rules.some(([part]) => part !== '0') || match;
  const mix = style.mix / 100;
  const { data, width, height } = d.line;
  let styled: Uint8ClampedArray<ArrayBuffer> | undefined;
  for (let i = 0; i < d.paint.length; i++) {
    const offset = i * 4;
    if (!data[offset + 3]) continue;
    if (opaque && data[offset + 3] !== 255) {
      styled ??= new Uint8ClampedArray(data);
      styled[offset + 3] = 255;
    }
    const brush = brushes.get(marks?.[i] ?? 0);
    const nearest = brush === undefined && hasParts ? nearestPaint(d.paint, width, height, i) : -1;
    const part = d.paint[nearest] ?? 0;
    const rgb = brush ?? tints.get(part) ?? (match && part ? fillShade(part) : undefined) ?? tints.get(0);
    if (rgb === undefined || !Number.isFinite(rgb)) continue;
    const r = data[offset]!, g = data[offset + 1]!, b = data[offset + 2]!;
    const nr = Math.round(r + ((rgb >> 16) - r) * mix), ng = Math.round(g + (((rgb >> 8) & 255) - g) * mix), nb = Math.round(b + ((rgb & 255) - b) * mix);
    if (nr === r && ng === g && nb === b) continue;
    styled ??= new Uint8ClampedArray(data);
    styled[offset] = nr;
    styled[offset + 1] = ng;
    styled[offset + 2] = nb;
  }
  const canvas = styled ? makeCanvas(width, height) : lineOf(d);
  if (styled) canvas.getContext('2d')!.putImageData(new ImageData(styled, width, height), 0, 0);
  cache.set(d, { revision: d.rev, signature, canvas });
  return canvas;
}

function inkMask(p: Project, di: number, part: number): HTMLCanvasElement {
  useCache(p);
  const d = p.drawings[di]!, key = `ink:${di}:${part}:${d.rev}`;
  const cached = maskCache.get(key);
  if (cached) return cached;
  const { width, height } = p, canvas = makeCanvas(width, height), ctx = canvas.getContext('2d')!;
  const mask = ctx.createImageData(width, height);
  for (let i = 0; i < d.paint.length; i++) {
    const alpha = i * 4 + 3;
    if (d.line.data[alpha] && (!part || d.paint[nearestPaint(d.paint, width, height, i)] === part)) mask.data[alpha] = 255;
  }
  ctx.putImageData(mask, 0, 0);
  maskCache.set(key, canvas);
  return canvas;
}

/**
 * One light on one exposure, as its own transparent picture: the light's colour where its shapes
 * are, cut by remove shapes, and kept inside each shape's part.
 */
export function lightLayer(p: Project, ei: number, light: Light, usePaintOpacity = true, preview?: ShadowSuggestion, target: LightTarget = 'paint', progress = 0): HTMLCanvasElement | null {
  const e = p.exposures[ei];
  if (!e) return null;
  const { width: w, height: h } = p;
  const mask = (part: number) => target === 'ink' ? inkMask(p, e.drawing, part) : partMask(p, e.drawing, part, usePaintOpacity);
  const out = makeCanvas(w, h), o = out.getContext('2d')!;
  if (light.covers) {
    o.fillStyle = light.color; o.fillRect(0, 0, w, h);
    o.globalCompositeOperation = 'destination-in';
    o.drawImage(mask(0), 0, 0);
    return out;
  }
  const shapes = p.shapes.filter((s) => s.light === light.id);
  if (!shapes.length) return null;
  const tones = light.id === 'shadow' && p.shadowSettings?.mode === 'swatch' ?
    new Map(p.swatches.filter((s) => s.shadowColor && /^#[0-9a-f]{6}$/i.test(s.shadowColor)).map((s) => [s.id, s.shadowColor!])) : undefined;
  const suggestions = light.id === 'shadow' ? (p.shadowSuggestions ?? []).filter((s) => s.at === ei && s.accepted) : [];
  if (light.id === 'shadow' && preview?.at === ei) suggestions.push(preview);
  const parts = [...new Set(shapes.map((s) => s.part))];
  for (const part of parts) {
    const layer = makeCanvas(w, h), l = layer.getContext('2d')!;
    const additions = shapes.filter((q) => q.part === part && !q.remove);
    const add = (canvas: HTMLCanvasElement, color: string) => additions.forEach((s) => {
      const suggestion = suggestions.find((q) => shadowSuggestionApplies(p, q, s)) ?? trackedLight(p, s, ei);
      const clip = suggestion && connectedPartMask(p, e.drawing, suggestion, target).canvas;
      drawShape(canvas, resolvedLightShape(p, s), ei, color, progress, suggestion ?? undefined, clip || undefined);
    });
    if (part === 0 && tones?.size && additions.length) drawShadowTones(p, e.drawing, layer, tones, light.color, target, add);
    else add(layer, tones?.get(part) ?? light.color);
    for (const s of shapes.filter((q) => q.part === part && q.remove)) {
      const cut = makeCanvas(w, h);
      drawShape(cut, resolvedLightShape(p, s), ei, '#000', progress);
      l.globalCompositeOperation = 'destination-out';
      l.globalAlpha = s.strength / 100;
      l.drawImage(cut, 0, 0);
      l.globalAlpha = 1;
      l.globalCompositeOperation = 'source-over';
    }
    l.globalCompositeOperation = 'destination-in';
    l.drawImage(mask(part), 0, 0);
    o.drawImage(layer, 0, 0);
  }
  if (light.id === 'transmission' && light.shadowOnly) {
    const shadow = p.lights.find((l) => l.id === 'shadow' && l.on && lightOpacity(p, l) > 0);
    const coverage = shadow && lightLayer(p, ei, shadow, false, preview, target, progress);
    if (!coverage) return null;
    o.globalCompositeOperation = 'destination-in'; o.drawImage(coverage, 0, 0);
  }
  return out;
}

function drawShadowTones(p: Project, di: number, canvas: HTMLCanvasElement, tones: ReadonlyMap<number, string>, fallback: string,
  target: LightTarget, draw: (canvas: HTMLCanvasElement, color: string) => void): void {
  const { width, height } = p, d = p.drawings[di]!;
  const ids = target === 'paint' ? d.paint : d.paint.map((_, i) => d.line.data[i * 4 + 3] ? d.paint[nearestPaint(d.paint, width, height, i)] ?? 0 : 0);
  const colors = new Set(Array.from(new Set(ids), (id) => tones.get(id) ?? fallback));
  if (colors.size === 1) { draw(canvas, colors.values().next().value ?? fallback); return; }
  const slice = makeCanvas(width, height), ctx = slice.getContext('2d')!;
  const matte = makeCanvas(width, height), mask = matte.getContext('2d')!;
  const pixels = mask.createImageData(width, height), out = canvas.getContext('2d')!;
  const colorsById = Array.from({ length: 256 }, (_, i) => tones.get(i) ?? fallback);
  for (const color of colors) {
    ctx.clearRect(0, 0, width, height);
    draw(slice, color);
    for (let i = 0; i < ids.length; i++) pixels.data[i * 4 + 3] = colorsById[ids[i]!] === color ? 255 : 0;
    mask.putImageData(pixels, 0, 0);
    ctx.globalCompositeOperation = 'destination-in';
    ctx.drawImage(matte, 0, 0);
    ctx.globalCompositeOperation = 'source-over';
    out.drawImage(slice, 0, 0);
  }
}

function connectedPartMask(p: Project, di: number, suggestion: ShadowSuggestion, target: LightTarget = 'paint') {
  const drawing = p.drawings[di]!, { anchor, part } = suggestion;
  const connectedMask = connectedMasks.get(target);
  if (connectedMask?.drawing === drawing && connectedMask.rev === drawing.rev &&
    connectedMask.anchor === anchor && connectedMask.part === part) return connectedMask;
  const canvas = makeCanvas(p.width, p.height), ctx = canvas.getContext('2d')!;
  const image = ctx.createImageData(p.width, p.height);
  const region = connectedPart(drawing.paint, p.width, part, anchor);
  for (const i of region?.pixels ?? []) image.data[i * 4 + 3] = 255;
  if (target === 'ink' && region) {
    for (let i = 0; i < drawing.paint.length; i++) {
      if (drawing.paint[i] || !drawing.line.data[i * 4 + 3]) continue;
      const nearest = nearestPaint(drawing.paint, p.width, p.height, i);
      if (nearest >= 0 && image.data[nearest * 4 + 3]) image.data[i * 4 + 3] = 255;
    }
  }
  ctx.putImageData(image, 0, 0);
  const result = { drawing, rev: drawing.rev, anchor, part, canvas, bounds: region?.bounds };
  connectedMasks.set(target, result);
  return result;
}

function shapeMask(path: LightPath, color: string, width: number, height: number, x = 0, y = 0): HTMLCanvasElement {
  const canvas = makeCanvas(width, height), ctx = canvas.getContext('2d')!;
  ctx.translate(-x, -y);
  ctx.fillStyle = color;
  traceLightPath(ctx, path);
  ctx.fill();
  ctx.resetTransform();
  return canvas;
}

/** Solid interiors keep their opacity because the shifted copies have a total weight of one. */
const EDGE_WEIGHTS = [112 / 256, 64 / 256, 40 / 256, 24 / 256, 16 / 256];

function directionalMask(
  c: HTMLCanvasElement, path: LightPath, color: string, edge: DirectionalEdge,
): { canvas: HTMLCanvasElement; x: number; y: number } | null {
  const distance = Math.max(0, Math.min(120, edge.distance)), softness = Math.max(0, Math.min(60, edge.softness));
  const angle = (edge.angle % 360) * Math.PI / 180;
  const dx = Math.cos(angle) * distance, dy = Math.sin(angle) * distance;
  const pad = Math.ceil(4 * softness) + 2;
  const [minX, minY, maxX, maxY] = pathBounds(path);
  // Keep source pixels just outside the frame that can be blurred or shifted onto it.
  const left = Math.max(Math.floor(minX) - pad, Math.floor(-Math.max(dx, 0)) - pad);
  const top = Math.max(Math.floor(minY) - pad, Math.floor(-Math.max(dy, 0)) - pad);
  const right = Math.min(Math.ceil(maxX) + pad, c.width + Math.ceil(-Math.min(dx, 0)) + pad);
  const bottom = Math.min(Math.ceil(maxY) + pad, c.height + Math.ceil(-Math.min(dy, 0)) + pad);
  const x = Math.max(0, Math.floor(left + Math.min(dx, 0)));
  const y = Math.max(0, Math.floor(top + Math.min(dy, 0)));
  const w = Math.min(c.width, Math.ceil(right + Math.max(dx, 0))) - x;
  const h = Math.min(c.height, Math.ceil(bottom + Math.max(dy, 0))) - y;
  if (w <= 0 || h <= 0 || right <= left || bottom <= top) return null;

  const wide = shapeMask(path, color, right - left, bottom - top, left, top);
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

function drawShape(c: HTMLCanvasElement, s: Shape, ei: number, color: string, progress: number, suggestion?: ShadowSuggestion, clip?: HTMLCanvasElement): void {
  if (s.pts.length < 3) return;
  const path = shiftDuringHold(suggestion ?? posedLightPath(s, ei), s, ei, progress);
  const edge = s.directionalEdge;
  const directional = edge?.on && supportsDirectionalEdge(s) &&
    [edge.angle, edge.distance, edge.softness].every(Number.isFinite);
  const raster = directional ? directionalMask(c, path, color, edge) :
    { canvas: shapeMask(path, color, c.width, c.height), x: 0, y: 0 };
  if (!raster) return;
  const { canvas, x, y } = raster;
  if (!directional && s.pointFeather) {
    const { points, radii } = pointFeatherOutline(s, path), ctx = canvas.getContext('2d')!;
    const outer = fadeOutline(points, radii, 0, 0);
    ctx.globalCompositeOperation = 'lighter';
    ctx.globalAlpha = 1 / 17;
    ctx.fillStyle = color;
    for (let i = 1; i <= 17; i++) {
      const ring = points.map(([px, py], j) => [px + (outer[j]![0] - px) * i / 17, py + (outer[j]![1] - py) * i / 17] as const);
      traceLightPath(ctx, { points: ring }); ctx.fill();
    }
    ctx.globalAlpha = 1;
    ctx.globalCompositeOperation = 'source-in';
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.globalCompositeOperation = 'source-over';
  } else if (!directional) soften(canvas, s.soft);
  const grad = s.gradient;
  if (!s.remove && grad && /^#[\da-f]{6}$/i.test(grad.color2)) {
    const [left, top, right, bottom] = pathBounds(path);
    const r = Math.max(1, Math.hypot(right - left, bottom - top) / 2);
    const ctx = canvas.getContext('2d')!;
    // Colour the softened mask in drawing coordinates so the taper and its crop cannot shift the gradient.
    ctx.fillStyle = gradientPaint(ctx, color, grad, (left + right) / 2 - x, (top + bottom) / 2 - y, r);
    ctx.globalCompositeOperation = 'source-in';
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.globalCompositeOperation = 'source-over';
  }
  const texture = s.texture;
  if (texture && texture.strength > 0 && texture.masks.length) {
    const image = texture.masks[Math.max(0, Math.min(texture.masks.length - 1, ei - texture.first))]!;
    let tile = textureCache.get(image);
    if (!tile) {
      tile = makeCanvas(image.width, image.height); tile.getContext('2d')!.putImageData(image, 0, 0);
      textureCache.set(image, tile);
    }
    const ctx = canvas.getContext('2d')!, pattern = ctx.createPattern(tile, 'repeat');
    if (pattern) {
      const [left, top, right, bottom] = pathBounds(path);
      pattern.setTransform(new DOMMatrix().translate(left - x, top - y).scale(Math.max(1, right - left) / image.width, Math.max(1, bottom - top) / image.height));
      ctx.save(); ctx.globalCompositeOperation = 'destination-out'; ctx.globalAlpha = texture.strength / 100;
      ctx.fillStyle = pattern; ctx.fillRect(0, 0, canvas.width, canvas.height); ctx.restore();
    }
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
  holdProgress?: number;
}

/** Blend on opaque ink pigment, then apply the original stroke coverage once. */
export function litInkLayer(p: Project, ei: number, only?: Show['only'], preview?: ShadowSuggestion, progress = 0): HTMLCanvasElement {
  const di = p.exposures[ei]!.drawing, original = inkLayer(p, di);
  let art: CanvasRenderingContext2D | undefined;
  for (const light of p.lights) {
    const strength = lightOpacity(p, light);
    if (!light.affectInk || !light.on || strength <= 0 || only?.[light.id] === false) continue;
    const layer = lightLayer(p, ei, light, false, preview, 'ink', progress);
    if (!layer) continue;
    if (!art) {
      art = makeCanvas(p.width, p.height).getContext('2d')!;
      art.drawImage(inkLayer(p, di, true), 0, 0);
    }
    art.globalAlpha = strength / 100;
    art.globalCompositeOperation = light.blend;
    art.drawImage(layer, 0, 0);
  }
  if (!art) return original;
  art.globalAlpha = 1;
  art.globalCompositeOperation = 'destination-in';
  art.drawImage(original, 0, 0);
  return art.canvas;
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
  const paint = show.color ? paintLayer(p, e.drawing) : undefined;
  const pigment = paint?.pigment;
  if (paint && !pigment) a.drawImage(paint.canvas, 0, 0);
  let mixedPigment = false;
  if (show.lights) {
    for (const light of p.lights) {
      const strength = lightOpacity(p, light);
      if (!light.on || strength === 0 || show.only?.[light.id] === false) continue;
      const layer = lightLayer(p, ei, light, !pigment, show.shadowPreview, 'paint', show.holdProgress);
      if (!layer) continue;
      if (pigment && !mixedPigment) {
        a.drawImage(pigment, 0, 0);
        mixedPigment = true;
      }
      a.globalAlpha = strength / 100;
      a.globalCompositeOperation = show.color ? light.blend : 'source-over';
      a.drawImage(layer, 0, 0);
    }
    a.globalAlpha = 1; a.globalCompositeOperation = 'source-over';
  }
  if (paint && pigment) {
    // Apply paint coverage once. Adding clipped light on top of translucent paint thickens its edge.
    if (mixedPigment) a.globalCompositeOperation = 'destination-in';
    a.drawImage(paint.canvas, 0, 0);
  }
  x.drawImage(art, 0, 0);
  if (show.line) x.drawImage(show.lights ? litInkLayer(p, ei, show.only, show.shadowPreview, show.holdProgress) : inkLayer(p, e.drawing), 0, 0);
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

/** A fixed camera crop keeps the before, flagged and playback frames at the same scale. */
export function lightingReviewFrame(p: Project, region: PixelSpot, part: number) {
  const pad = Math.ceil(Math.max(region.width, region.height) * .13);
  const x = Math.max(0, Math.floor(region.x) - pad), y = Math.max(0, Math.floor(region.y) - pad);
  const w = Math.min(p.width, Math.ceil(region.x + region.width) + pad) - x;
  const h = Math.min(p.height, Math.ceil(region.y + region.height) + pad) - y;
  const scale = Math.min(1, 480 / Math.max(w, h));
  const width = Math.max(1, Math.round(w * scale)), height = Math.max(1, Math.round(h * scale));
  const frame = makeCanvas(p.width, p.height), matte = makeCanvas(width, height);
  const mask = matte.getContext('2d')!;
  const outlines = new Map<number, HTMLCanvasElement>();
  const artwork = new Map<string, { exposure: number; art: HTMLCanvasElement; outline: HTMLCanvasElement }>();
  return (exposure: number, progress: number) => {
    const key = `${exposure}:${progress}`, hit = artwork.get(key);
    if (hit) return hit;
    composeFrame(p, exposure, { color: true, line: true, lights: true, holdProgress: progress }, frame);
    const art = makeCanvas(width, height);
    art.getContext('2d')!.drawImage(frame, x, y, w, h, 0, 0, width, height);
    let outline = outlines.get(exposure);
    if (!outline) {
      outline = makeCanvas(width, height);
      mask.clearRect(0, 0, width, height);
      mask.drawImage(partMask(p, p.exposures[exposure]!.drawing, part, false), x, y, w, h, 0, 0, width, height);
      const g = outline.getContext('2d')!;
      for (const [dx, dy] of [[-2, 0], [2, 0], [0, -2], [0, 2]]) g.drawImage(matte, dx!, dy!);
      g.globalCompositeOperation = 'destination-out'; g.drawImage(matte, 0, 0);
      g.globalCompositeOperation = 'source-in'; g.fillStyle = '#f6b849'; g.fillRect(0, 0, width, height);
      outlines.set(exposure, outline);
    }
    const result = { exposure, art, outline };
    if (artwork.size === 32) artwork.delete(artwork.keys().next().value!);
    artwork.set(key, result);
    return result;
  };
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
