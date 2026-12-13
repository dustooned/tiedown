/**
 * A TieDown shot: the student's drawings (line art they made, never changed here), the paint
 * under each line (one swatch number per pixel), the timing (holds), and the light shapes on top.
 *
 * Colour lives in swatches, not in pixels: a drawing's paint stores which swatch each pixel uses,
 * so changing a swatch recolours every drawing at once and a swatch is also a "part" that light
 * can be clipped to.
 */

export interface Gradient { kind: 'linear' | 'radial'; color2: string; angle: number }

export interface Swatch {
  /** 1..255. 0 in paint means "not painted". */
  id: number;
  name: string;
  color: string;
  grad: Gradient | null;
}

export interface Drawing {
  id: string;
  /** The student's line art, RGBA. Read only. */
  line: ImageData;
  /** One swatch id per pixel (0 = empty). */
  paint: Uint8Array;
  /** Bumped on every paint change (caches key on it). */
  rev: number;
}

/** One drawing shown for `length` frames (a hold). */
export interface Exposure { drawing: number; length: number }

export type LightId = 'lit' | 'shadow' | 'ambient' | 'rim' | 'bounce' | 'occlusion' | 'highlight';

export interface Light {
  id: LightId;
  name: string;
  color: string;
  /** 0..100 */
  strength: number;
  on: boolean;
  /** How it mixes with the colour beneath. */
  blend: GlobalCompositeOperation;
  /** Lit side covers every painted part; the others are drawn shapes. */
  covers: boolean;
  /** Shown under "More lights". */
  more: boolean;
}

/** Where a shape sits on one exposure. Keys sit on drawings, never between them. */
export interface Key { at: number; dx: number; dy: number; scale: number }

export interface Shape {
  id: number;
  light: LightId;
  /** Swatch id the shape stays inside; 0 = the whole character. */
  part: number;
  /** Outline in drawing pixels (a circle or square is stored as points too). */
  pts: [number, number][];
  /** Edge softness in pixels, 0 = hard. */
  soft: number;
  /** 0..100, multiplies the light's strength. */
  strength: number;
  /** A remove shape cuts the light away instead of adding it. */
  remove: boolean;
  keys: Key[];
}

/** A fill the student made, kept so it can be repeated on later drawings. */
export interface Seed { x: number; y: number; swatch: number; area: number }

export interface Project {
  name: string;
  width: number;
  height: number;
  fps: number;
  drawings: Drawing[];
  exposures: Exposure[];
  swatches: Swatch[];
  lights: Light[];
  shapes: Shape[];
  /** Fills made on each drawing, by drawing index. */
  seeds: Record<number, Seed[]>;
  /** Drawings that need a look, by drawing index, with the reason. */
  flags: Record<number, string>;
  /** Drawings the student approved: carrying fills never changes them. */
  approved: Record<number, true>;
  /** Playback and export range, 1-based inclusive frames. */
  range: [number, number];
  source: {
    kind: 'sample' | 'images' | '2dope' | 'tiedown';
    name: string;
    note?: string;
    /** Original 2Dope layer and its first imported frame (zero-based in the main comp). */
    twoDope?: { layerId: string; firstFrame: number; archiveKey?: string };
  };
  nextShape: number;
}

export function holdsLocked(p: Project): boolean {
  // Early TieDown saves could lose the source type after being reopened and saved again.
  return p.source.kind === '2dope' || !!p.source.twoDope ||
    (p.source.kind === 'tiedown' && /\.2dope$/i.test(p.source.name));
}

export function defaultLights(): Light[] {
  return [
    { id: 'lit', name: 'Lit side', color: '#ffe9c2', strength: 35, on: true, blend: 'soft-light', covers: true, more: false },
    { id: 'shadow', name: 'Shadow', color: '#3c3489', strength: 55, on: true, blend: 'multiply', covers: false, more: false },
    { id: 'ambient', name: 'Ambient', color: '#85b7eb', strength: 35, on: false, blend: 'screen', covers: false, more: false },
    { id: 'rim', name: 'Rim', color: '#fff6dd', strength: 85, on: false, blend: 'screen', covers: false, more: false },
    { id: 'bounce', name: 'Bounce', color: '#ef9f27', strength: 35, on: false, blend: 'screen', covers: false, more: false },
    { id: 'occlusion', name: 'Occlusion', color: '#26215c', strength: 40, on: false, blend: 'multiply', covers: false, more: true },
    { id: 'highlight', name: 'Highlight', color: '#ffffff', strength: 70, on: false, blend: 'screen', covers: false, more: true },
  ];
}

export const STARTER_SWATCHES: Omit<Swatch, 'id'>[] = [
  { name: 'Skin', color: '#f5c4b3', grad: null },
  { name: 'Hair', color: '#fac775', grad: { kind: 'linear', color2: '#ba7517', angle: 90 } },
  { name: 'Coat', color: '#534ab7', grad: null },
  { name: 'Eyes', color: '#ffffff', grad: null },
];

export function newProject(name: string, width: number, height: number, fps = 24): Project {
  return {
    name, width, height, fps, drawings: [], exposures: [],
    swatches: STARTER_SWATCHES.map((s, i) => ({ ...s, id: i + 1 })),
    lights: defaultLights(), shapes: [], seeds: {}, flags: {}, approved: {},
    range: [1, 1], source: { kind: 'images', name }, nextShape: 1,
  };
}

export function totalFrames(p: Project): number {
  return p.exposures.reduce((n, e) => n + e.length, 0);
}

/** First frame (1-based) of each exposure. */
export function exposureStarts(p: Project): number[] {
  const out: number[] = [];
  let f = 1;
  for (const e of p.exposures) { out.push(f); f += e.length; }
  return out;
}

/** The exposure index showing at a 1-based frame. */
export function exposureAt(p: Project, frame: number): number {
  let f = 1;
  for (let i = 0; i < p.exposures.length; i++) {
    const len = p.exposures[i]!.length;
    if (frame < f + len) return i;
    f += len;
  }
  return Math.max(0, p.exposures.length - 1);
}

/** Where a shape sits on an exposure: keys interpolate between drawings, and hold before the first and after the last. */
export function placeAt(keys: readonly Key[], at: number): Key {
  if (!keys.length) return { at, dx: 0, dy: 0, scale: 1 };
  const k = [...keys].sort((a, b) => a.at - b.at);
  if (at <= k[0]!.at) return { ...k[0]!, at };
  for (let i = 0; i < k.length - 1; i++) {
    const a = k[i]!, b = k[i + 1]!;
    if (at < b.at) {
      const t = (at - a.at) / (b.at - a.at);
      return { at, dx: a.dx + (b.dx - a.dx) * t, dy: a.dy + (b.dy - a.dy) * t, scale: a.scale + (b.scale - a.scale) * t };
    }
  }
  return { ...k[k.length - 1]!, at };
}

/** Set or replace the key on one exposure. */
export function setKey(shape: Shape, key: Key): void {
  const i = shape.keys.findIndex((k) => k.at === key.at);
  if (i >= 0) shape.keys[i] = key; else shape.keys.push(key);
  shape.keys.sort((a, b) => a.at - b.at);
}

/** A shape's outline placed on an exposure: moved and scaled about its own centre. */
export function placedPoints(shape: Shape, at: number): [number, number][] {
  const k = placeAt(shape.keys, at);
  let cx = 0, cy = 0;
  for (const [x, y] of shape.pts) { cx += x; cy += y; }
  cx /= shape.pts.length || 1; cy /= shape.pts.length || 1;
  return shape.pts.map(([x, y]) => [cx + (x - cx) * k.scale + k.dx, cy + (y - cy) * k.scale + k.dy]);
}

export function circlePoints(cx: number, cy: number, r: number, n = 32): [number, number][] {
  return Array.from({ length: n }, (_, i) => {
    const a = (i / n) * Math.PI * 2;
    return [cx + Math.cos(a) * r, cy + Math.sin(a) * r] as [number, number];
  });
}

export function squarePoints(x0: number, y0: number, x1: number, y1: number): [number, number][] {
  return [[x0, y0], [x1, y0], [x1, y1], [x0, y1]];
}

export function swatchName(p: Project, id: number): string {
  return id === 0 ? 'Whole character' : p.swatches.find((s) => s.id === id)?.name ?? `Part ${id}`;
}

export function nextSwatchId(p: Project): number {
  for (let i = 1; i < 256; i++) if (!p.swatches.some((s) => s.id === i)) return i;
  return 0;
}
