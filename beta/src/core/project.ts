/**
 * A TieDown shot: the student's drawings (line art they made, never changed here), the paint
 * under each line (one swatch number per pixel), the timing (holds), and the light shapes on top.
 *
 * A drawing's paint stores which swatch or imported fill each pixel uses. Swatches can be
 * recolored together and are also named parts that light can be clipped to.
 */

export interface Gradient { kind: 'linear' | 'radial'; color2: string; angle: number }
export interface PaintLook { color: string; grad: Gradient | null }

export function gradientAngle(gradient: Gradient): number {
  return Number.isFinite(gradient.angle) ? gradient.angle % 360 : 90;
}

export interface Swatch {
  /** 1..255. 0 in paint means "not painted". */
  id: number;
  name: string;
  color: string;
  grad: Gradient | null;
  /** Original 2Dope RGB for an imported swatch, independent of later palette edits. */
  sourceRgb?: number;
  shadowColor?: string;
}

/** In drawings with sourceFill, this paint byte keeps the original RGBA pixel directly. */
export const ORIGINAL_PAINT = 255;

/** How TieDown recolours the drawn lines across the shot. */
export interface LineStyle {
  /** False shows every line in its drawn colour. Ink colours and brush marks stay saved. */
  on: boolean;
  /** Lines without their own ink colour take a darker shade of the fill beside them. */
  matchFills?: boolean;
  /** For matched lines, how much darker than the fill, 0–100. */
  depth?: number;
  /** How much the new colour replaces the drawn colour, 0–100. */
  mix?: number;
}

export const DEFAULT_LINE_STYLE: Required<LineStyle> = { on: true, matchFills: false, depth: 45, mix: 100 };

export function lineStyleOf(p: Pick<Project, 'lineStyle'>): Required<LineStyle> {
  const s = p.lineStyle, clamp = (v: unknown, d: number) => Number.isFinite(v) ? Math.max(0, Math.min(100, v as number)) : d;
  return { on: s?.on !== false, matchFills: !!s?.matchFills, depth: clamp(s?.depth, DEFAULT_LINE_STYLE.depth), mix: clamp(s?.mix, DEFAULT_LINE_STYLE.mix) };
}

/** Whether this drawing's lines differ from their drawn colour. */
export function linesRecoloured(p: Project, di: number): boolean {
  const style = lineStyleOf(p);
  if (!style.on || style.mix <= 0) return false;
  return style.matchFills || !!p.drawings[di]?.ink || Object.keys(p.inkColors ?? {}).length > 0;
}

export interface Drawing {
  id: string;
  /** The student's line art, RGBA. Read only. */
  line: ImageData;
  /** Original raster plane when the working line also includes rendered 2Dope vectors. */
  rasterLine?: ImageData;
  /** 0 = empty, otherwise a swatch or ORIGINAL_PAINT when this drawing has sourceFill. */
  paint: Uint8Array;
  /** Packed marks for hand edits and Repeat Fills, including erasures. */
  paintOwners?: Uint8Array;
  /** Swatch IDs brushed onto the existing ink on this drawing, with 0 for no override. */
  ink?: Uint8Array;
  /** Local colour and gradient overrides keyed by swatch ID. */
  paintLooks?: Record<number, PaintLook>;
  /** Inward feather in pixels, keyed by swatch ID. */
  matteFeather?: Record<number, number>;
  /** Original 2Dope paint. Keep the PNG bytes for saves and lossless export. */
  sourceFill?: { image: ImageData; png: Blob };
  /** Bumped on every paint change (caches key on it). */
  rev: number;
}

/** One drawing shown for `length` frames (a hold). */
export interface Exposure { drawing: number; length: number }

export type LightId = 'lit' | 'shadow' | 'ambient' | 'rim' | 'bounce' | 'occlusion' | 'highlight' | 'transmission';
export interface ShadowSettings { mode: 'single' | 'swatch'; fill: number }

export interface Light {
  id: LightId;
  name: string;
  color: string;
  /** 0..100 */
  strength: number;
  on: boolean;
  /** How it mixes with the colour beneath. */
  blend: GlobalCompositeOperation;
  /** Apply this pass to the raster ink as well as the flat paint. */
  affectInk?: boolean;
  shadowOnly?: boolean;
  /** Lit side covers every painted part; the others are drawn shapes. */
  covers: boolean;
  /** Shown under "More lights". */
  more: boolean;
}

/** A pose on one exposure. Corner offsets are in shape pixels, before scale and translation. */
export interface Key {
  at: number;
  dx: number;
  dy: number;
  scale: number;
  corners?: readonly (readonly [number, number])[];
  /** Outgoing Bézier handles in shape pixels. The incoming handle mirrors each vector. */
  tangents?: readonly (readonly [number, number])[];
}

export interface DirectionalEdge {
  on: boolean;
  /** Clockwise degrees from right. */
  angle: number;
  /** Maximum offset and blur radius in drawing pixels. */
  distance: number;
  softness: number;
}

export interface LightTexture {
  name: string;
  first: number;
  strength: number;
  masks: ImageData[];
}

export interface Shape {
  id: number;
  light: LightId;
  /** Swatch id the shape stays inside; 0 = the whole character. */
  part: number;
  /** Outline in drawing pixels (a circle or square is stored as points too). */
  pts: [number, number][];
  /** Edge softness in pixels, 0 = hard. */
  soft: number;
  /** Find the same part on later drawings between manual keys. */
  tracking?: boolean;
  pointFeather?: Record<number, number>;
  angleSource?: number;
  softnessSource?: number;
  /** Translation at the last frame of a hold, indexed by exposure. */
  holdMotion?: Record<number, readonly [number, number]>;
  texture?: LightTexture;
  directionalEdge?: DirectionalEdge;
  /** Two colours across the posed shape, starting with the light's colour. */
  gradient?: Gradient;
  /** 0..100, multiplies the light's strength. */
  strength: number;
  /** A remove shape cuts the light away instead of adding it. */
  remove: boolean;
  keys: Key[];
}

export function supportsDirectionalEdge(shape: Shape): boolean {
  return shape.light === 'shadow' && !shape.remove && shape.part > 0;
}

export function hasShapeAngle(shape: Shape): boolean {
  return (supportsDirectionalEdge(shape) && !!shape.directionalEdge?.on) || shape.gradient?.kind === 'linear';
}

export function resolvedLightShape(p: Project, shape: Shape): Shape {
  if (!shape.angleSource && !shape.softnessSource) return shape;
  const link = (key: 'angleSource' | 'softnessSource') => {
    const path = [shape];
    let current = shape;
    while (current[key] !== undefined) {
      const linked = p.shapes.find((s) => s.id === current[key]);
      if (!linked || path.includes(linked) || (key === 'angleSource' && !hasShapeAngle(linked))) break;
      path.push(linked);
      current = linked;
    }
    return { current, reversed: path.length % 2 === 0 };
  };
  const angle = link('angleSource'), softness = link('softnessSource').current;
  const direction = (s: Shape) => supportsDirectionalEdge(s) && s.directionalEdge?.on ? s.directionalEdge : undefined;
  const degrees = ((direction(angle.current)?.angle ?? angle.current.gradient?.angle ?? 0) + (angle.reversed ? 180 : 0)) % 360;
  const soft = direction(softness)?.softness ?? softness.soft;
  const edge = shape.directionalEdge, grad = shape.gradient;
  return { ...shape, soft: shape.softnessSource ? soft : shape.soft,
    directionalEdge: edge && { ...edge, softness: shape.softnessSource ? soft : edge.softness,
      angle: angle.current !== shape && direction(shape) ? degrees : edge.angle },
    gradient: grad && { ...grad, angle: angle.current !== shape && !direction(shape) ? degrees : grad.angle } };
}

/** A fill the student made, kept so it can be repeated on later drawings. */
export interface Seed { x: number; y: number; swatch: number; area: number; repeated?: true; reviewed?: true }

type FillBounds = readonly [left: number, top: number, right: number, bottom: number];
/** Older saves stored only the inclusive bounds. New candidates retain the original flood seed. */
export type FillCandidate = FillBounds | { bounds: FillBounds; seed: readonly [x: number, y: number] };

export function fillCandidateBounds(candidate: FillCandidate): FillBounds {
  return 'bounds' in candidate ? candidate.bounds : candidate;
}

export interface FillReview {
  swatch: number;
  reference: number;
  candidates?: readonly FillCandidate[];
}

export interface ShadowSuggestion {
  shape: number;
  part: number;
  from: number;
  at: number;
  anchor: number;
  points: [number, number][];
  tangents?: readonly (readonly [number, number])[];
  accepted?: true;
}

export interface ReferenceImage {
  name: string;
  image: Blob;
}

export interface LayerDraft {
  id: string;
  name: string;
  archive: Blob;
}

export interface Project {
  name: string;
  width: number;
  height: number;
  fps: number;
  drawings: Drawing[];
  exposures: Exposure[];
  swatches: Swatch[];
  lights: Light[];
  shadowSettings?: ShadowSettings;
  shapes: Shape[];
  shadowSuggestions?: ShadowSuggestion[];
  /** Signatures of lighting changes reviewed as intentional. */
  dismissedLighting?: string[];
  /** Shot-wide ink colours linked to flat swatches. Part 0 is the default for all ink. */
  inkColors?: Record<number, string>;
  /** Shot-wide switches for line colouring. Absent means on, full strength, with no fill matching. */
  lineStyle?: LineStyle;
  /** An independent viewing and color-sampling image, excluded from artwork exports. */
  reference?: ReferenceImage;
  /** A preview backdrop behind the drawing in Fill and Light. */
  scene?: { color?: string; still?: ReferenceImage };
  /** Inactive character layers kept as editable project data in the same archive. */
  layerDrafts?: LayerDraft[];
  layerSceneName?: string;
  /** Fills made on each drawing, by drawing index. */
  seeds: Record<number, Seed[]>;
  /** Drawings that need a look, by drawing index, with the reason. */
  flags: Record<number, string>;
  /** Part and comparison drawing for flags recorded by Repeat Fills. */
  fillReview?: Record<number, FillReview>;
  /** Drawings the student approved: carrying fills never changes them. */
  approved: Record<number, true>;
  /** Playback and export range, 1-based inclusive frames. */
  range: [number, number];
  source: {
    kind: 'sample' | 'images' | '2dope' | 'tiedown';
    name: string;
    note?: string;
    /** Original 2Dope layer and its first imported frame (zero-based in the main comp). */
    twoDope?: { layerId: string; layerName?: string; firstFrame: number; archiveKey?: string };
  };
  nextShape: number;
}

export function lightOpacity(p: Project, light: Light): number {
  return light.id === 'shadow' ? light.strength * (1 - (p.shadowSettings?.fill ?? 0) / 100) : light.strength;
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
    { id: 'transmission', name: 'Transmission', color: '#f18771', strength: 40, on: false, blend: 'screen', covers: false, more: true, shadowOnly: true },
  ];
}

export function defaultSwatch(): Swatch {
  return { id: 1, name: 'Swatch 1', color: '#9fd4c9', grad: null };
}

export function newProject(name: string, width: number, height: number, fps = 24): Project {
  return {
    name, width, height, fps, drawings: [], exposures: [],
    swatches: [defaultSwatch()],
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

export function movesInHold(p: Project, exposure: number, light?: LightId): boolean {
  const followsShadow = light === 'transmission' && p.lights.find((l) => l.id === light)?.shadowOnly;
  return p.exposures[exposure]!.length > 1 && p.shapes.some((s) =>
    (!light || s.light === light || (followsShadow && s.light === 'shadow')) && s.holdMotion?.[exposure]?.some(Boolean));
}

export function holdProgress(p: Project, exposure: number, frame: number, start?: number): number {
  if (!movesInHold(p, exposure)) return 0;
  return Math.max(0, Math.min(1, (frame - (start ?? exposureStarts(p)[exposure]!)) / (p.exposures[exposure]!.length - 1)));
}

/** Where a shape sits on an exposure: keys interpolate between drawings, and hold before the first and after the last. */
export function placeAt(keys: readonly Key[], at: number): Key {
  if (!keys.length) return { at, dx: 0, dy: 0, scale: 1 };
  const k = [...keys].sort((a, b) => a.at - b.at);
  if (at <= k[0]!.at) return { ...k[0]!, at };
  for (let i = 0; i < k.length - 1; i++) {
    const a = k[i]!, b = k[i + 1]!;
    if (at < b.at) {
      if (at === a.at) return { ...a };
      const t = (at - a.at) / (b.at - a.at);
      const lerp = (from: number, to: number) => from + (to - from) * t;
      const pose: Key = { at, dx: lerp(a.dx, b.dx), dy: lerp(a.dy, b.dy), scale: lerp(a.scale, b.scale) };
      const count = Math.max(a.corners?.length ?? 0, b.corners?.length ?? 0);
      if (count) {
        pose.corners = Array.from({ length: count }, (_, index) => {
          const start = a.corners?.[index], end = b.corners?.[index];
          return [lerp(start?.[0] ?? 0, end?.[0] ?? 0), lerp(start?.[1] ?? 0, end?.[1] ?? 0)];
        });
      }
      const handles = Math.max(a.tangents?.length ?? 0, b.tangents?.length ?? 0);
      if (handles) {
        pose.tangents = Array.from({ length: handles }, (_, index): readonly [number, number] => {
          const start = a.tangents?.[index], end = b.tangents?.[index];
          return [lerp(start?.[0] ?? 0, end?.[0] ?? 0), lerp(start?.[1] ?? 0, end?.[1] ?? 0)];
        });
      }
      return pose;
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

/** Move one corner in drawing pixels while leaving the rest of the pose intact. */
export function moveCorner(shape: Shape, pose: Key, corner: number, dx: number, dy: number): Key {
  const corners = shape.pts.map((_, index): readonly [number, number] => {
    const offset = pose.corners?.[index] ?? [0, 0];
    if (index !== corner) return offset;
    return [offset[0] + dx / pose.scale, offset[1] + dy / pose.scale];
  });
  return { ...pose, corners };
}

/** Deform the outline, then move and scale it around the base shape's centre. */
export function placedPoints(shape: Shape, at: number, k = placeAt(shape.keys, at)): [number, number][] {
  let cx = 0, cy = 0;
  for (const [x, y] of shape.pts) { cx += x; cy += y; }
  cx /= shape.pts.length || 1; cy /= shape.pts.length || 1;
  return shape.pts.map(([x, y], index) => {
    const corner = k.corners?.[index];
    return [cx + (x - cx + (corner?.[0] ?? 0)) * k.scale + k.dx,
      cy + (y - cy + (corner?.[1] ?? 0)) * k.scale + k.dy];
  });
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
  const end = p.drawings.some((d) => d.sourceFill) ? ORIGINAL_PAINT : 256;
  for (let i = 1; i < end; i++) if (!p.swatches.some((s) => s.id === i)) return i;
  return 0;
}
