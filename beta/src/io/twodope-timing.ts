/** Resolve 2Dope layer time into TieDown holds. These rules mirror 2Dope's core/comp.ts. */
interface ExposureFile {
  drawing: string;
  length: number;
  panelId?: string;
  ease?: unknown;
}

interface KeySide {
  interp: 'hold' | 'linear' | 'bezier';
  slope?: number;
  influence?: number;
}

interface RemapKey {
  f: number;
  v: number;
  in: KeySide;
  out: KeySide;
}

export interface LayerTiming {
  kind: string;
  id: string;
  start?: number;
  in?: number;
  out?: number | null;
  play?: 'once' | 'loop' | 'pingpong' | 'single';
  loop?: boolean;
  speed?: number;
  single?: number;
  timeRemap?: { value?: number; keys?: RemapKey[] };
  exposures?: ExposureFile[];
  comp?: string;
}

interface CompTiming {
  fps: number;
  duration?: number | null;
  layers: LayerTiming[];
  audio?: {
    start: number;
    trimIn: number;
    trimOut: number;
    link?: { layer: string; drawing: string; occurrence: number; offset: number; panelId?: string } | null;
  }[];
}

const maxFrames = 1_000_000;
const holdLength = (layer: LayerTiming) => (layer.exposures ?? []).reduce((sum, e) => sum + e.length, 0);
const mode = (layer: LayerTiming) => layer.play ?? (layer.loop ? 'loop' : 'once');
const speed = (layer: LayerTiming) => Math.max(0.01, layer.speed || 1);
const framesAtRate = (length: number, rate: number) => Math.ceil(length / rate - 1e-9);
const playsOn = (layer: LayerTiming) => mode(layer) !== 'once' || !!layer.timeRemap?.keys?.length;

export function compFrames(comps: Record<string, CompTiming>, id: string, seen = new Set<string>()): number {
  const comp = comps[id];
  if (!comp || seen.has(id)) return 1;
  if (comp.duration != null) return comp.duration;
  const branch = new Set(seen).add(id);
  let end = 1;
  for (const clip of comp.audio ?? []) {
    let start = clip.start;
    const link = clip.link;
    if (link) {
      const layer = comp.layers.find((l) => l.id === link.layer && l.kind === 'drawings');
      const exposures = layer?.exposures ?? [];
      let occurrence = 0;
      const index = exposures.findIndex((e) => link.panelId ? e.panelId === link.panelId : e.drawing === link.drawing && occurrence++ === link.occurrence);
      if (index < 0) continue;
      start = (layer?.start ?? 0) + link.offset;
      for (let i = 0; i < index; i++) start += exposures[i]!.length;
    }
    end = Math.max(end, Math.ceil(start + (clip.trimOut - clip.trimIn) * comp.fps));
  }
  for (const layer of comp.layers) {
    const start = layer.start ?? 0;
    if (layer.out != null) end = Math.max(end, layer.out);
    else if (layer.kind === 'drawings') {
      end = Math.max(end, start + framesAtRate(holdLength(layer), playsOn(layer) ? 1 : speed(layer)));
    } else if (layer.kind === 'comp' && layer.comp && comps[layer.comp]) {
      const rate = speed(layer) * comps[layer.comp]!.fps / comp.fps;
      end = Math.max(end, start + framesAtRate(compFrames(comps, layer.comp, branch), rate));
    }
  }
  return end;
}

function cubic(p1: number, p2: number, t: number): number {
  const v = 1 - t;
  return 3 * v * v * t * p1 + 3 * v * t * t * p2 + t * t * t;
}

function remappedFrame(keys: RemapKey[], frame: number): number {
  let lo = 0, hi = keys.length - 1;
  if (frame <= keys[lo]!.f) return keys[lo]!.v;
  if (frame >= keys[hi]!.f) return keys[hi]!.v;
  while (hi - lo > 1) {
    const mid = (lo + hi) >> 1;
    if (keys[mid]!.f <= frame) lo = mid;
    else hi = mid;
  }
  const a = keys[lo]!, b = keys[hi]!;
  if (a.out.interp === 'hold' || frame === a.f) return a.v;
  const x = (frame - a.f) / (b.f - a.f);
  if (a.out.interp === 'linear' && b.in.interp !== 'bezier') return a.v + (b.v - a.v) * x;
  // Match 2Dope's time handles, including asymmetric ease and overshoot.
  const influence = (s: KeySide) => s.interp === 'bezier' ? Math.max(0.01, Math.min(1, s.influence ?? 1 / 3)) : 1 / 3;
  const slope = (s: KeySide) => s.interp === 'bezier' ? (s.slope ?? 0) : 1;
  const i0 = influence(a.out), i1 = influence(b.in);
  const scale = Math.max(1, i0 + i1);
  const t1 = i0 / scale, t2 = 1 - i1 / scale;
  let u0 = 0, u1 = 1;
  for (let i = 0; i < 48; i++) {
    const mid = (u0 + u1) / 2;
    if (cubic(t1, t2, mid) < x) u0 = mid;
    else u1 = mid;
  }
  return a.v + (b.v - a.v) * cubic(slope(a.out) * t1, 1 - slope(b.in) * (1 - t2), (u0 + u1) / 2);
}

/** The selected layer's span on the main comp, re-based to frame 1 in TieDown. */
export function layerTiming(layer: LayerTiming, shotFrames: number): { firstFrame: number; holds: ExposureFile[]; frames: number } {
  const exposures = layer.exposures ?? [];
  const ends: number[] = [];
  let length = 0;
  for (const exposure of exposures) {
    length += exposure.length;
    if (!Number.isSafeInteger(exposure.length) || exposure.length < 1 || length > maxFrames) {
      throw new Error('This 2Dope layer has invalid or oversized holds.');
    }
    ends.push(length);
  }
  const start = layer.start ?? 0;
  const play = mode(layer), rate = speed(layer);
  const keys = [...(layer.timeRemap?.keys ?? [])].sort((a, b) => a.f - b.f);
  const firstFrame = Math.max(0, layer.in ?? 0, keys.length || play === 'single' ? 0 : start);
  const end = Math.min(shotFrames, layer.out ?? (playsOn(layer) ? shotFrames : start + framesAtRate(length, rate)));
  const frames = length ? Math.max(0, end - firstFrame) : 0;
  if (!Number.isSafeInteger(firstFrame) || !Number.isSafeInteger(frames) || frames > maxFrames) {
    throw new Error('This 2Dope layer has invalid or oversized timing.');
  }
  const holds: ExposureFile[] = [];
  const last = length - 1;
  const clamp = (n: number) => Math.max(0, Math.min(last, Math.round(n)));
  let previous = -1;
  for (let i = 0; i < frames; i++) {
    const local = firstFrame + i - start;
    let frame = Math.floor(local * rate + 1e-9);
    if (keys.length) frame = clamp(remappedFrame(keys, local));
    else if (play === 'single') frame = clamp(layer.single ?? 0);
    else if (play === 'loop') frame %= length;
    else if (play === 'pingpong' && last > 0) {
      frame %= 2 * last;
      frame = Math.min(frame, 2 * last - frame);
    } else frame = Math.min(frame, last);
    if (!Number.isFinite(frame)) throw new Error('This 2Dope layer has invalid time remapping.');
    let lo = 0, hi = ends.length - 1;
    while (lo < hi) {
      const mid = (lo + hi) >> 1;
      if (frame < ends[mid]!) hi = mid;
      else lo = mid + 1;
    }
    if (lo === previous) holds[holds.length - 1]!.length++;
    else holds.push({ drawing: exposures[lo]!.drawing, length: 1 });
    previous = lo;
  }
  return { firstFrame, holds, frames };
}
