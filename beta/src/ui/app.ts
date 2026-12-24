/**
 * The open shot and everything the student can do to it. No layout here: the workspace draws the
 * screen and calls these methods; every change goes through History so it can be undone.
 */
import { areas, comparePartAreas } from '../core/check';
import { detectDevice, type DeviceInfo } from '../core/device';
import { fillCoverage, fillReference, type FillCoverage, type FillReference } from '../core/fill-coverage';
import { HAND_PAINT, paintOwner, paintOwners, REPEATED_PAINT, setPaintOwner } from '../core/fill-ownership';
import { History } from '../core/history';
import { lightingChanges, sampleLighting, type LightChange } from '../core/light-check';
import { outlinePoints, shiftDuringHold, type Point } from '../core/lightpath';
import { matteEdits } from '../core/matte';
import { automaticShadowTone, hexRgb, pixelRgb } from '../core/paint';
import { lightingSpill, paintSpecks, type PixelReport } from '../core/pixel-check';
import { samePixels } from '../core/sequence';
import {
  circlePoints, exposureAt, exposureStarts, fillCandidateBounds, holdProgress, holdsLocked, lightOpacity, lineStyleOf, movesInHold, nextSwatchId, ORIGINAL_PAINT, setKey, squarePoints, swatchName, totalFrames,
  type DirectionalEdge, type Drawing, type FillCandidate, type FillReview, type Gradient, type Key, type LightId, type LightTexture, type LineStyle, type PaintLook, type Project, type ReferenceImage, type Seed, type ShadowSettings, type ShadowSuggestion, type Shape, type Swatch,
} from '../core/project';
import { canCarryShadow, proposedLightPath, shadowSuggestionApplies, trackedLight, trackedPose, warpShadows } from '../core/shadow-transfer';
import { despeckle } from '../io/images';
import { DEFAULT_FILL, fillFrom, isBackground, polygonMask, prepareFill, type FillMap, type FillOptions } from '../fill/fill';
import { repeatDrawing } from '../fill/repeat';
import { clearCache, colorLayer, composeFrame, makeCanvas } from '../render/render';

export type Mode = 'open' | 'fill' | 'check' | 'light' | 'send';
export type Tool = 'fill' | 'lasso' | 'brush' | 'eraser' | 'picker' | 'ink' | 'edit' | 'corners' | 'pen' | 'circle' | 'square';

export const MODE_TOOLS: Record<Mode, Tool[]> = {
  open: [],
  fill: ['fill', 'lasso', 'brush', 'eraser', 'picker', 'ink'],
  check: ['fill', 'brush', 'eraser', 'picker'],
  light: ['edit', 'corners', 'pen', 'circle', 'square'],
  send: [],
};

export interface View { onion: boolean; grey: boolean; partView: boolean; unlit: boolean; scene: boolean }

interface FindingLocation {
  drawing: number;
  exposure: number;
  frame: number;
}
export type LightingFinding = PixelReport & FindingLocation & LightChange & { shadow: boolean };
export type FillFinding = FillCoverage & FindingLocation & { reference: number };
export type PixelFinding = (PixelReport & FindingLocation & { kind: 'paint' | 'light' }) | LightingFinding | FillFinding;

type Listener = (what: 'all' | 'frame' | 'canvas' | 'panel' | 'timeline') => void;
interface RepeatState {
  paint: Uint8Array;
  owners?: Uint8Array;
  seeds?: Seed[];
  flag?: string;
  review?: FillReview;
}

interface PaintEdit {
  seed?: Seed;
  updateReview?: (edited: boolean) => void;
  keepScan?: true;
}

function replaceEntry<T>(record: Record<number, T>, i: number, value: T | undefined): void {
  if (value === undefined) delete record[i];
  else record[i] = value;
}

export class App {
  project: Project | null = null;
  mode: Mode = 'open';
  tool: Tool = 'fill';
  frame = 1;
  swatch = 1;
  inkPart = 0;
  lightId: LightId = 'shadow';
  part = 0;
  shape: number | null = null;
  newRemove = false;
  lassoErase = false;
  eraseWholeArea = false;
  brushSize = 12;
  fillOpts: FillOptions = { ...DEFAULT_FILL };
  /** Refuse fills that would colour the open space around the drawing. */
  fillInside = true;
  /** Why the last fill was refused, for the message shown to the user. */
  fillRefused: string | null = null;
  view: View = { onion: false, grey: false, partView: false, unlit: false, scene: false };
  sceneContextOn = false;
  exportChoice = { line: true, color: true, lights: {} as Record<string, boolean>, combined: true };
  exportPreview: 'png' | '2dope' | 'mp4' | 'gif' = 'png';
  playing = false;
  dirty = false;
  revision = 0;
  pixelScan: { drawings: number; fillReferences: number; findings: PixelFinding[]; tracking: { shape: Shape; exposure: number; frame: number }[] } | null = null;
  readonly history = new History();
  readonly device: DeviceInfo = detectDevice(navigator as Navigator & { deviceMemory?: number });
  private listeners: Listener[] = [];
  private maps = new Map<number, FillMap>();
  private timer = 0;

  on(l: Listener): void { this.listeners.push(l); }
  emit(what: Parameters<Listener>[0] = 'all'): void { for (const l of this.listeners) l(what); }

  load(p: Project): void {
    this.stop();
    this.project = p;
    // Shots imported before the speck cleaner existed still carry paper grain and video noise.
    if (p.source.kind === 'images') for (const d of p.drawings) if (despeckle(d.line.data, d.line.width, d.line.height)) d.rev++;
    this.maps.clear();
    clearCache();
    this.history.clear();
    this.lineStyleStart = null;
    this.frame = p.range[0];
    this.swatch = p.swatches[0]?.id ?? 1;
    this.inkPart = 0;
    this.lassoErase = false;
    this.eraseWholeArea = false;
    this.view.scene = !!p.scene?.still;
    this.sceneContextOn = false;
    this.exportPreview = 'png';
    this.part = 0;
    this.shape = null;
    this.dirty = false;
    this.revision = 0;
    this.pixelScan = null;
    this.emit('all');
  }

  // ---- where we are

  get ei(): number { return this.project ? exposureAt(this.project, this.frame) : 0; }
  get di(): number { return this.project?.exposures[this.ei]?.drawing ?? 0; }
  get frames(): number { return this.project ? totalFrames(this.project) : 0; }

  setMode(m: Mode): void {
    this.stop();
    this.mode = m;
    const tools = MODE_TOOLS[m];
    if (tools.length && !tools.includes(this.tool)) this.tool = tools[0]!;
    this.view.partView = false;
    this.emit('all');
  }
  setTool(t: Tool, subtract = false): void { this.tool = t; this.lassoErase = subtract; this.emit('panel'); this.emit('canvas'); }

  setEraseWholeArea(on: boolean): void {
    this.eraseWholeArea = on;
    this.emit('panel');
    this.emit('canvas');
  }

  setFrame(f: number): void {
    const n = Math.max(1, Math.min(this.frames, Math.round(f)));
    if (n === this.frame) return;
    this.frame = n;
    this.emit('frame');
  }
  setRange(a: number, b: number): void {
    const p = this.project;
    if (!p || (p.range[0] === a && p.range[1] === b)) return;
    p.range = [a, b];
    this.touch('timeline');
  }
  step(by: number): void { this.setFrame(this.frame + by); }
  /** Jump to the start of the next or previous drawing. */
  stepDrawing(dir: 1 | -1): void {
    if (!this.project) return;
    const starts = exposureStarts(this.project), i = this.ei;
    if (dir < 0 && this.frame > starts[i]!) this.setFrame(starts[i]!);
    else this.setFrame(starts[Math.max(0, Math.min(starts.length - 1, i + dir))]!);
  }

  play(): void {
    if (!this.project) return;
    if (this.playing) return this.stop();
    this.playing = true;
    const [a, b] = this.project.range;
    if (this.frame >= b) this.frame = a;
    this.timer = window.setInterval(() => {
      const [s, e] = this.project!.range;
      this.frame = this.frame >= e || this.frame < s ? s : this.frame + 1;
      this.emit('frame');
    }, 1000 / (this.project.fps || 24));
    this.emit('timeline');
  }
  stop(): void {
    if (!this.playing) return;
    this.playing = false;
    clearInterval(this.timer);
    this.emit('timeline');
  }

  // ---- paint

  private mapFor(di: number): FillMap {
    const p = this.project!;
    let m = this.maps.get(di);
    if (!m || m.opts !== this.fillOpts) {
      const d = p.drawings[di]!, a = new Uint8Array(p.width * p.height);
      for (let i = 0; i < a.length; i++) a[i] = d.line.data[i * 4 + 3]!;
      m = prepareFill(a, p.width, p.height, this.fillOpts);
      this.maps.set(di, m);
    }
    return m;
  }
  setFillInside(on: boolean): void { this.fillInside = on; this.emit('panel'); }

  setFillOptions(o: Partial<FillOptions>): void {
    const next = { ...this.fillOpts, ...o };
    if (next.threshold !== this.fillOpts.threshold) this.pixelScan = null;
    this.fillOpts = next;
    this.maps.clear();
  }

  /** Mark a deliberate edit, even when an eraser clears an area that is already empty. */
  private paintPixels(di: number, idx: number[] | Int32Array, value: number, label: string, edit: PaintEdit = {}): void {
    const p = this.project!, d = p.drawings[di]!;
    const { seed, updateReview, keepScan } = edit;
    const changed: number[] = [], old: number[] = [];
    const hadOwners = !!d.paintOwners;
    for (const i of idx) {
      const owner = paintOwner(d.paintOwners, i);
      if (d.paint[i] === value && owner === HAND_PAINT) continue;
      changed.push(i);
      old.push(d.paint[i]! | (owner << 8));
    }
    const previousSeeds = p.seeds[di];
    const hasSeed = seed && previousSeeds?.some((s) => !s.repeated && s.swatch === seed.swatch && Math.hypot(s.x - seed.x, s.y - seed.y) < 4);
    if (!changed.length && (!seed || hasSeed) && !updateReview) return;
    const seeds = seed ? [...(previousSeeds ?? []).filter((s) => seed.reviewed ? s.x !== seed.x || s.y !== seed.y :
      Math.hypot(s.x - seed.x, s.y - seed.y) >= 4), seed] : previousSeeds;
    const apply = (edited: boolean) => {
      if (changed.length) {
        const owners = d.paintOwners ??= paintOwners(d.paint.length);
        for (const [k, i] of changed.entries()) {
          d.paint[i] = edited ? value : old[k]! & 255;
          setPaintOwner(owners, i, edited ? HAND_PAINT : old[k]! >> 8);
        }
        if (!edited && !hadOwners) d.paintOwners = undefined;
        d.rev++;
      }
      if (seed) replaceEntry(p.seeds, di, edited ? seeds : previousSeeds);
      updateReview?.(edited);
      this.touch('canvas', keepScan);
      if (seed) this.emit('panel');
    };
    apply(true);
    this.history.push({ label, undo: () => apply(false), redo: () => apply(true) });
  }

  private touch(what: 'canvas' | 'all' | 'timeline' = 'canvas', keepScan = false): void {
    const hadScan = this.pixelScan !== null;
    if (!keepScan) this.pixelScan = null;
    this.dirty = true;
    this.revision++;
    this.emit(what);
    if (what === 'canvas') this.emit('timeline');
    if (hadScan && this.mode === 'check' && what !== 'all') this.emit('panel');
  }

  /** Fill the closed area under a point on the current drawing. `exact` refuses points on a line (drag fill). */
  fillAt(x: number, y: number, exact = false): boolean {
    const p = this.project;
    if (!p) return false;
    const di = this.di;
    this.fillRefused = null;
    const r = fillFrom(this.mapFor(di), Math.floor(x), Math.floor(y), exact);
    if (!r) return false;
    if (this.fillInside && isBackground(r, p.width, p.height)) {
      this.fillRefused = 'That is the background. Fills stay inside the lines; turn off "Keep fills off the background" to colour it.';
      return false;
    }
    const idx: number[] = [];
    let nearest = Infinity;
    const seed = { x: Math.floor(x), y: Math.floor(y), swatch: this.swatch, area: r.count };
    for (let yy = r.y0; yy <= r.y1; yy++) for (let xx = r.x0; xx <= r.x1; xx++) {
      const i = yy * p.width + xx;
      if (!r.mask[i]) continue;
      idx.push(i);
      const distance = (xx - x) ** 2 + (yy - y) ** 2;
      if (distance < nearest) { nearest = distance; seed.x = xx; seed.y = yy; }
    }
    this.paintPixels(di, idx, this.swatch, `Fill ${swatchName(p, this.swatch)}`, { seed });
    return true;
  }

  /** Colours the whole-area eraser removed entirely from a drawing, so Repeat clears their copies. */
  private erased = new WeakMap<Drawing, Set<number>>();

  /** Clear the clicked fill and its lighting matte on this drawing. */
  eraseAreaAt(x: number, y: number): boolean {
    const p = this.project, di = this.di;
    if (!p) return false;
    const sx = Math.floor(x), sy = Math.floor(y);
    if (sx < 0 || sy < 0 || sx >= p.width || sy >= p.height) return false;
    const d = p.drawings[di]!, anchor = sy * p.width + sx, code = d.paint[anchor];
    if (!code) return false;
    // Unmapped imported colours share a paint byte, so also match their actual pigment.
    const original = code === ORIGINAL_PAINT ? d.sourceFill?.image.data : undefined;
    const rgb = original ? pixelRgb(original, anchor * 4) : undefined;
    const r = fillFrom(this.mapFor(di), sx, sy, false, (i) =>
      d.paint[i] === code && (!original || pixelRgb(original, i * 4) === rgb));
    if (!r) return false;
    const pixels = new Int32Array(r.count);
    let count = 0;
    for (let yy = r.y0; yy <= r.y1; yy++) for (let xx = r.x0; xx <= r.x1; xx++) {
      const i = yy * p.width + xx;
      if (r.mask[i]) pixels[count++] = i;
    }
    this.paintPixels(di, pixels, 0, 'Erase area');
    if (code !== ORIGINAL_PAINT && !d.paint.includes(code)) {
      let gone = this.erased.get(d);
      if (!gone) this.erased.set(d, gone = new Set());
      gone.add(code);
    }
    this.emit('panel');
    return true;
  }

  /** Paint inside a loop: Shift adds the current swatch, Alt clears. */
  lassoFill(pts: [number, number][], clearIt: boolean, selectedOnly = false): void {
    const p = this.project;
    if (!p) return;
    const a = polygonMask(pts, p.width, p.height);
    if (!a) return;
    const idx: number[] = [];
    const paint = p.drawings[this.di]!.paint;
    for (let y = a.y0; y <= a.y1; y++) for (let x = a.x0; x <= a.x1; x++) {
      const i = y * p.width + x;
      if (a.mask[i] && (!selectedOnly || paint[i] === this.swatch)) idx.push(i);
    }
    this.paintPixels(this.di, idx, clearIt ? 0 : this.swatch, clearIt ? 'Lasso clear' : 'Lasso fill');
  }

  /** A hard round brush stroke (no pressure fade, so flats stay solid). */
  brush(pts: [number, number][], erase: boolean, ink = false): void {
    const p = this.project;
    if (!p || !pts.length) return;
    const r = this.brushSize / 2, r2 = r * r, w = p.width, h = p.height;
    const hit = new Set<number>();
    const dab = (cx: number, cy: number) => {
      if (this.brushSize === 1) {
        const x = Math.floor(cx), y = Math.floor(cy);
        if (x >= 0 && y >= 0 && x < w && y < h) hit.add(y * w + x);
        return;
      }
      for (let y = Math.max(0, Math.floor(cy - r)); y <= Math.min(h - 1, Math.ceil(cy + r)); y++)
        for (let x = Math.max(0, Math.floor(cx - r)); x <= Math.min(w - 1, Math.ceil(cx + r)); x++)
          if ((x - cx) ** 2 + (y - cy) ** 2 <= r2) hit.add(y * w + x);
    };
    for (let k = 0; k < pts.length; k++) {
      const [x1, y1] = pts[k]!, [x0, y0] = pts[Math.max(0, k - 1)]!;
      const n = Math.max(1, Math.ceil(Math.hypot(x1 - x0, y1 - y0) / Math.max(1, r / 2)));
      for (let s = 0; s <= n; s++) dab(x0 + ((x1 - x0) * s) / n, y0 + ((y1 - y0) * s) / n);
    }
    if (ink) this.paintInk(hit, erase ? 0 : this.swatch);
    else this.paintPixels(this.di, [...hit], erase ? 0 : this.swatch, erase ? 'Erase' : 'Brush');
  }

  private paintInk(hit: Set<number>, swatch: number): void {
    const d = this.project!.drawings[this.di]!;
    const changed: [number, number][] = [];
    for (const i of hit) {
      const old = d.ink?.[i] ?? 0;
      if (d.line.data[i * 4 + 3] && old !== swatch) changed.push([i, old]);
    }
    if (!changed.length) return;
    const apply = (painted: boolean) => {
      const marks = d.ink ??= new Uint8Array(d.paint.length);
      for (const [i, old] of changed) marks[i] = painted ? swatch : old;
      if ((!painted || !swatch) && !marks.some(Boolean)) d.ink = undefined;
      d.rev++;
      this.touch();
    };
    apply(true);
    this.history.push({ label: 'Ink brush', undo: () => apply(false), redo: () => apply(true) });
  }

  setInkColor(part: number, color?: string): void {
    const p = this.project!;
    const before = p.inkColors?.[part];
    if (before === color) return;
    const apply = (value: string | undefined) => {
      replaceEntry(p.inkColors ??= {}, part, value);
      this.touch();
      this.emit('panel');
    };
    apply(color);
    this.history.push({ label: 'Ink colour', undo: () => apply(before), redo: () => apply(color) });
  }

  private lineStyleStart: { before: LineStyle | undefined } | null = null;

  /** Change the shot's line colouring. Pass record = false while a slider moves, then call again with true. */
  setLineStyle(change: Partial<LineStyle>, record = true): void {
    const p = this.project!;
    this.lineStyleStart ??= { before: p.lineStyle && { ...p.lineStyle } };
    p.lineStyle = { ...lineStyleOf(p), ...change };
    this.touch();
    if (!record) return;
    const { before } = this.lineStyleStart, after = { ...p.lineStyle };
    this.lineStyleStart = null;
    if (JSON.stringify(before ?? null) === JSON.stringify(after)) return;
    const apply = (value: LineStyle | undefined) => { p.lineStyle = value && { ...value }; this.touch(); this.emit('panel'); };
    this.emit('panel');
    this.history.push({ label: 'Line colour', undo: () => apply(before), redo: () => apply(after) });
  }

  /** Pick an existing swatch, or make one from preserved paint that has no swatch yet. */
  swatchAt(x: number, y: number): number {
    const p = this.project;
    if (!p) return 0;
    const px = Math.floor(x), py = Math.floor(y);
    if (px < 0 || px >= p.width || py < 0 || py >= p.height) return 0;
    const d = p.drawings[this.di]!, offset = py * p.width + px;
    const id = d.paint[offset] ?? 0;
    if (id !== ORIGINAL_PAINT || !d.sourceFill) return id;
    const rgb = pixelRgb(d.sourceFill.image.data, offset * 4);
    return p.swatches.find((s) => hexRgb(s.color) === rgb)?.id ?? this.addSwatch(`#${rgb.toString(16).padStart(6, '0')}`);
  }

  activeFillSeeds(di: number): Seed[] {
    const p = this.project!, paint = p.drawings[di]!.paint;
    return (p.seeds[di] ?? []).filter((s) => paint[s.y * p.width + s.x] === s.swatch);
  }

  /** Find the most recent approval in timeline order, including on held or reused drawings. */
  private approvedBefore(end: number): number | null {
    const p = this.project!;
    for (let i = end - 1; i >= 0; i--) {
      const di = p.exposures[i]!.drawing;
      if (p.approved[di]) return di;
    }
    return null;
  }

  reviewFor(di = this.di): (Omit<FillReview, 'swatch'> & { swatch?: number }) | null {
    const p = this.project!;
    if (!p.flags[di]) return null;
    const stored = p.fillReview?.[di];
    if (stored && p.drawings[stored.reference]) return stored;
    // Older projects recorded the message only.
    const near = this.approvedBefore(this.ei) ?? p.exposures[this.ei - 1]?.drawing;
    return near !== undefined && near !== di ? { reference: near } : null;
  }

  /** Apply the reviewed swatch to one candidate, with the flag and paint in the same Undo step. */
  applyFillCandidate(di: number, expected: ReturnType<App['reviewFor']>, x: number, y: number, choice?: FillCandidate): boolean {
    const p = this.project, review = p?.fillReview?.[di];
    if (!p || !review || review !== expected || !p.flags[di] || p.approved[di]) return false;
    if (!p.swatches.some((s) => s.id === review.swatch) || (choice && !review.candidates?.includes(choice))) return false;
    const map = this.mapFor(di), d = p.drawings[di]!, tap = y * map.w + x;
    if (!Number.isInteger(x) || !Number.isInteger(y) || x < 0 || y < 0 || x >= map.w || y >= map.h || map.barrier[tap]) return false;
    for (const candidate of choice ? [choice] : review.candidates ?? []) {
      const [left, top, right, bottom] = fillCandidateBounds(candidate);
      if (x < left || x > right || y < top || y > bottom) continue;
      const [sx, sy] = 'seed' in candidate ? candidate.seed : [x, y];
      const r = fillFrom(map, sx, sy, true);
      if (!r?.mask[tap] || r.x0 !== left || r.y0 !== top || r.x1 !== right || r.y1 !== bottom || isBackground(r, map.w, map.h)) continue;
      const idx: number[] = [];
      let seed: Seed | undefined, nearest = Infinity;
      for (let yy = top; yy <= bottom; yy++) for (let xx = left; xx <= right; xx++) {
        const i = yy * map.w + xx;
        if (!r.mask[i]) continue;
        const paint = d.paint[i], owner = paintOwner(d.paintOwners, i);
        if (paint !== review.swatch && owner !== REPEATED_PAINT && (paint || owner === HAND_PAINT)) continue;
        idx.push(i);
        if (map.barrier[i]) continue;
        const distance = (xx - x) ** 2 + (yy - y) ** 2;
        if (distance >= nearest) continue;
        nearest = distance;
        seed = { x: xx, y: yy, area: r.count, swatch: review.swatch, reviewed: true };
      }
      if (!seed) return false;
      const previousFlag = p.flags[di];
      this.paintPixels(di, idx, review.swatch, `Fill ${swatchName(p, review.swatch)} in Compare`, { seed, updateReview: (edited) => {
        replaceEntry(p.flags, di, edited ? undefined : previousFlag);
        replaceEntry(p.fillReview!, di, edited ? undefined : review);
      } });
      return true;
    }
    return false;
  }

  /**
   * Repair only the highlighted pixels from the current scan: fill a gap, or clear a leak.
   * Hand erasures inside a gap are kept, and a cleared leak becomes a hand erasure so Repeat Fills leaves it empty.
   */
  repairFill(finding: FillFinding): number {
    const p = this.project, scan = this.pixelScan;
    if (!p || !scan || !finding.runs?.length || !scan.findings.includes(finding) ||
      p.approved[finding.drawing] || !p.approved[finding.reference] || !p.swatches.some((s) => s.id === finding.swatch)) return 0;
    const d = p.drawings[finding.drawing]!, leak = finding.kind === 'fill-leak';
    const threshold = this.fillOpts.threshold, pixels: number[] = [];
    for (const [start, length] of finding.runs) for (let i = start; i < start + length; i++) {
      if (d.line.data[i * 4 + 3]! >= threshold) continue;
      if (leak ? d.paint[i] === finding.swatch : d.paint[i] === 0 && paintOwner(d.paintOwners, i) !== HAND_PAINT) pixels.push(i);
    }
    if (!pixels.length) return 0;
    const remaining = { ...scan, findings: scan.findings.filter((entry) => entry !== finding) };
    const name = swatchName(p, finding.swatch);
    this.paintPixels(finding.drawing, pixels, leak ? 0 : finding.swatch, leak ? `Clear highlighted ${name} leak` : `Fill highlighted ${name} patch`, {
      keepScan: true,
      updateReview: (edited) => { this.pixelScan = this.fillOpts.threshold === threshold ? (edited ? remaining : scan) : null; },
    });
    return pixels.length;
  }

  /** Repeat forward once per drawing, and use approvals as checkpoints. */
  carryFills(): { processed: number; flagged: number } {
    const p = this.project;
    if (!p) return { processed: 0, flagged: 0 };
    const from = this.di;
    let seeds = this.activeFillSeeds(from);
    if (!seeds.length) return { processed: 0, flagged: 0 };
    // Colours erased away on the source drawing: their repeated copies downstream are leftovers.
    // (Undoing the erase puts the colour back on the source, which takes it off this list.)
    const onSource = new Set(p.drawings[from]!.paint);
    const stale = new Set([...this.erased.get(p.drawings[from]!) ?? []].filter((id) => !onSource.has(id)));

    const tracked = new Set(seeds.map((s) => s.swatch));
    const visited = new Set(p.exposures.slice(0, this.ei + 1).map((e) => e.drawing));
    const startingAreas = areas(p.drawings[from]!.paint);
    const referenceAreas = (di: number) => {
      const result = areas(p.drawings[di]!.paint);
      for (const swatch of tracked) {
        if (!result.has(swatch) && startingAreas.has(swatch)) result.set(swatch, startingAreas.get(swatch)!);
      }
      return result;
    };
    let reference = this.approvedBefore(this.ei + 1) ?? from;
    let baseline = referenceAreas(reference);
    const areaTotal = (values: ReadonlyMap<number, number>) => [...values.values()].reduce((sum, n) => sum + n, 0);
    let referencePaint = areaTotal(baseline);
    let previous = p.drawings[from]!.paint;
    let processed = 0, flagged = 0;
    const changes: { di: number; before: RepeatState; after: RepeatState }[] = [];

    for (const { drawing: di } of p.exposures.slice(this.ei + 1)) {
      const d = p.drawings[di]!;
      if (p.approved[di]) {
        reference = di;
        baseline = referenceAreas(di);
        referencePaint = areaTotal(baseline);
        previous = d.paint;
        const trustedSeeds = this.activeFillSeeds(di).filter((s) => tracked.has(s.swatch));
        // Adopt the nearest approved seed for each matching part. Keep other seeds in play.
        const remaining = [...trustedSeeds];
        seeds = seeds.map((seed) => {
          let index = -1, nearest = Infinity;
          for (const [i, trusted] of remaining.entries()) {
            if (trusted.swatch !== seed.swatch) continue;
            const distance = (trusted.x - seed.x) ** 2 + (trusted.y - seed.y) ** 2;
            if (distance < nearest) { index = i; nearest = distance; }
          }
          return index < 0 ? seed : remaining.splice(index, 1)[0]!;
        });
        continue;
      }
      if (visited.has(di)) continue;
      visited.add(di);
      processed++;
      const before = { paint: d.paint, owners: d.paintOwners, seeds: p.seeds[di], flag: p.flags[di], review: p.fillReview?.[di] };
      const manual = (before.seeds ?? []).filter((s) => !s.repeated);
      const reviewed = manual.filter((s) => s.reviewed && d.paint[s.y * p.width + s.x] === s.swatch);
      const guess = repeatDrawing(d, this.mapFor(di), previous, seeds, (id) => swatchName(p, id), stale, reviewed);
      const filled = areas(guess.paint);
      const issue = guess.issue ?? comparePartAreas(baseline, filled, (id) => {
        if (!tracked.has(id)) return null;
        const beforeArea = baseline.get(id) ?? 0, afterArea = filled.get(id) ?? 0;
        // A small detail such as an eyelid can shrink while the same colour still fills the current ink.
        if (beforeArea <= referencePaint * 0.12 && afterArea < beforeArea && guess.covered.has(id)) return null;
        return swatchName(p, id);
      });
      const repeated = guess.seeds.filter((s) => !manual.some((m) => m.swatch === s.swatch && Math.hypot(m.x - s.x, m.y - s.y) < 4));
      const after: RepeatState = {
        paint: guess.paint, owners: guess.owners.some(Boolean) ? guess.owners : undefined, seeds: [...manual, ...repeated],
        flag: issue?.reason, review: issue ? { swatch: issue.swatch, reference, ...(issue.candidates ? { candidates: issue.candidates } : {}) } : undefined,
      };
      const sameOwners = !before.owners || !after.owners
        ? before.owners === after.owners
        : samePixels(before.owners, after.owners);
      if (before.flag !== after.flag || JSON.stringify(before.review) !== JSON.stringify(after.review) || !sameOwners || !samePixels(before.paint, after.paint) ||
          JSON.stringify(before.seeds ?? []) !== JSON.stringify(after.seeds)) changes.push({ di, before, after });
      if (issue) flagged++;
      else {
        // A doubtful guess stays available for review without driving the next drawing.
        previous = guess.paint;
        seeds = guess.seeds;
      }
    }

    if (!changes.length) return { processed, flagged };
    const put = (which: 'before' | 'after') => {
      for (const change of changes) {
        const { di } = change, value = change[which], d = p.drawings[di]!;
        d.paint = value.paint;
        d.paintOwners = value.owners;
        d.rev++;
        replaceEntry(p.seeds, di, value.seeds);
        replaceEntry(p.flags, di, value.flag);
        replaceEntry(p.fillReview ??= {}, di, value.review);
      }
      this.touch();
      this.emit('panel');
    };
    put('after');
    this.history.push({ label: 'Repeat fills', undo: () => put('before'), redo: () => put('after') });
    return { processed, flagged };
  }

  approve(di: number, yes = true): void {
    const p = this.project!;
    const was = { a: !!p.approved[di], f: p.flags[di], review: p.fillReview?.[di] };
    const set = (a: boolean, f: string | undefined, review: FillReview | undefined) => {
      if (a) p.approved[di] = true; else delete p.approved[di];
      replaceEntry(p.flags, di, f);
      replaceEntry(p.fillReview ??= {}, di, review);
      this.touch(); this.emit('panel');
    };
    const next = () => set(yes, yes ? undefined : was.f, yes ? undefined : was.review);
    next();
    this.history.push({ label: yes ? 'Approve' : 'Unapprove', undo: () => set(was.a, was.f, was.review), redo: next });
  }

  /** Flagged drawings in timeline order. */
  flagged(): number[] {
    const p = this.project;
    if (!p) return [];
    return [...new Set(p.exposures.map((e) => e.drawing))].filter((d) => p.flags[d]);
  }
  gotoDrawing(di: number): void {
    const p = this.project;
    if (!p) return;
    const i = p.exposures.findIndex((e) => e.drawing === di);
    if (i >= 0) this.setFrame(exposureStarts(p)[i]!);
  }
  nextFlag(): boolean {
    const f = this.flagged();
    if (!f.length) return false;
    const order = [...new Set(this.project!.exposures.map((e) => e.drawing))];
    const here = order.indexOf(this.di);
    const next = f.find((d) => order.indexOf(d) > here) ?? f[0]!;
    this.gotoDrawing(next);
    return true;
  }

  /** Review at source resolution. A hold shares one render, while a reused cel can have different light keys. */
  async scanPixels(progress: (done: number, all: number) => void): Promise<void> {
    const p = this.project;
    if (!p) return;
    this.stop();
    const revision = this.revision, starts = exposureStarts(p), threshold = this.fillOpts.threshold;
    const findings: PixelFinding[] = [], seen = new Set<number>();
    const lights = p.lights.filter((light) => light.on && lightOpacity(p, light) > 0);
    const shapes = p.shapes.filter((shape) => !shape.remove && shape.strength > 0 && lights.some((light) => light.id === shape.light && !light.covers));
    const track = shapes.filter((shape) => shape.tracking);
    const tracking: NonNullable<App['pixelScan']>['tracking'] = [];
    const parts = new Set(shapes.some((shape) => shape.part === 0) ? p.swatches.map((s) => s.id) : shapes.map((shape) => shape.part));
    const lit = shapes.length || lights.some((light) => light.covers) ?
      makeCanvas(p.width, p.height).getContext('2d', { willReadFrequently: true }) : null;
    const samples: ReturnType<typeof sampleLighting>[] = [];
    const ends: ReturnType<typeof sampleLighting>[] = [];
    let paint: ImageData | undefined, reference: FillReference | undefined;
    let referenceDrawing = -1, fillReferences = 0;
    let last = -1, slice = 0;
    for (const [exposure, { drawing }] of p.exposures.entries()) {
      if (performance.now() >= slice) {
        progress(exposure, p.exposures.length);
        await new Promise<void>((resolve) => window.setTimeout(resolve, 0));
        if (this.project !== p || this.revision !== revision || this.mode !== 'check' || this.fillOpts.threshold !== threshold) return;
        slice = performance.now() + 24;
      }
      if (p.approved[drawing] && drawing !== referenceDrawing) {
        referenceDrawing = drawing;
        reference = p.drawings[drawing]!.paint.some(Boolean) ? fillReference(p.drawings[drawing]!, p.width, threshold) : undefined;
        if (reference?.foreground.size) fillReferences++;
      }
      if (!lit && seen.has(drawing)) continue;
      const line = p.drawings[drawing]!.line.data, frame = starts[exposure]!;
      for (const shape of track) {
        if (trackedLight(p, shape, exposure) === null && !(p.shadowSuggestions ?? []).some((s) =>
          s.at === exposure && s.accepted && shadowSuggestionApplies(p, s, shape))) tracking.push({ shape, exposure, frame });
      }
      if (last !== drawing || !paint) {
        paint = colorLayer(p, drawing).getContext('2d')!.getImageData(0, 0, p.width, p.height);
        last = drawing;
      }
      if (!seen.has(drawing)) {
        seen.add(drawing);
        const report = paintSpecks(paint, line);
        if (report.count) findings.push({ ...report, kind: 'paint', drawing, exposure, frame });
        if (reference && !p.approved[drawing]) {
          for (const issue of fillCoverage(p.drawings[drawing]!, p.width, threshold, reference)) {
            findings.push({ ...issue, reference: referenceDrawing, drawing, exposure, frame });
          }
        }
      }
      if (lit) {
        composeFrame(p, exposure, { color: true, line: true, lights: true }, lit.canvas);
        const pixels = lit.getImageData(0, 0, p.width, p.height).data;
        const report = lightingSpill(paint, pixels, line);
        if (report.count) findings.push({ ...report, kind: 'light', drawing, exposure, frame });
        if (parts.size) {
          const ids = p.drawings[drawing]!.paint;
          samples.push(sampleLighting(parts, ids, paint, pixels, line));
          if (movesInHold(p, exposure)) {
            composeFrame(p, exposure, { color: true, line: true, lights: true, holdProgress: 1 }, lit.canvas);
            ends[exposure] = sampleLighting(parts, ids, paint, lit.getImageData(0, 0, p.width, p.height).data, line);
          }
        }
      }
    }
    for (const change of lightingChanges(samples, ends)) {
      const { part, exposure, spot } = change;
      const shadow = shapes.filter((shape) => shape.part === part || shape.part === 0).every((shape) => shape.light === 'shadow');
      findings.push({ ...change, shadow, drawing: p.exposures[exposure]!.drawing,
        frame: starts[exposure]!, count: 1, spots: [spot] });
    }
    findings.sort((a, b) => a.frame - b.frame);
    this.pixelScan = { drawings: seen.size, fillReferences, findings, tracking };
    this.emit('panel');
  }

  lightingDismissed(finding: PixelFinding): boolean {
    return 'signature' in finding && !!this.project?.dismissedLighting?.includes(finding.signature);
  }

  dismissLighting(finding: LightingFinding, dismissed: boolean): void {
    const p = this.project;
    if (!p || !this.pixelScan?.findings.includes(finding) || this.lightingDismissed(finding) === dismissed) return;
    const previous = p.dismissedLighting ?? [];
    const next = dismissed ? [...previous, finding.signature] : previous.filter((s) => s !== finding.signature);
    const apply = (signatures: string[]) => {
      p.dismissedLighting = signatures.length ? signatures : undefined;
      this.touch('canvas', true);
    };
    apply(next);
    this.history.push({ label: dismissed ? 'Dismiss lighting flag' : 'Restore lighting flag', undo: () => apply(previous), redo: () => apply(next) });
  }

  /** Drawings with no paint at all. */
  emptyDrawings(): number[] {
    const p = this.project;
    if (!p) return [];
    return p.drawings.map((d, i) => (d.paint.some((v) => v) ? -1 : i)).filter((i) => i >= 0);
  }

  // ---- swatches

  selectSwatch(id: number): void {
    if (id === this.swatch || !this.project?.swatches.some((s) => s.id === id)) return;
    this.swatch = id;
    this.emit('panel');
  }

  addSwatch(color: string, name?: string): number {
    return this.appendSwatches([{ color, name }], 'Add swatch')[0]?.id ?? 0;
  }

  duplicateSwatch(id: number): number {
    const source = this.project?.swatches.find((s) => s.id === id);
    if (!source) return 0;
    const { name, color, grad, shadowColor } = source;
    return this.appendSwatches([{ name: `${name} copy`, color, grad: grad && { ...grad }, shadowColor }], 'Duplicate swatch')[0]?.id ?? 0;
  }

  removeSwatch(id: number): string | null {
    const p = this.project!;
    const index = p.swatches.findIndex((s) => s.id === id);
    if (index < 0) return 'Swatch already removed.';
    if (p.swatches.length === 1) return 'Keep one swatch to paint with. You can change its colour or name.';
    if (p.shapes.some((shape) => shape.part === id) || p.shadowSuggestions?.some((s) => s.part === id)) {
      return 'A light uses this swatch as a mask. Change the light’s clipping part before removing it.';
    }
    if (p.inkColors?.[id] !== undefined || p.drawings.some((d) => d.ink?.includes(id))) {
      return 'This swatch is linked to line colour. Clear the line colour before removing it.';
    }
    if (p.drawings.some((d) => d.paint.includes(id) || d.paintLooks?.[id] || d.matteFeather?.[id])) {
      return 'This swatch is used by paint or a matte. Clear those edits before removing it.';
    }
    // Erased fills can leave inactive seeds and old Check comparisons behind. Drop those links
    // before this ID can be issued again, and restore them if the removal is undone.
    const before = p.swatches, selection = this.swatch, seeds = p.seeds, flags = p.flags, review = p.fillReview;
    const remaining = before.filter((s) => s.id !== id);
    const nextSeeds = { ...seeds }, nextFlags = { ...flags }, nextReview = review && { ...review };
    for (const [di, entries] of Object.entries(seeds)) {
      const kept = entries.filter((s) => s.swatch !== id);
      if (kept.length !== entries.length) replaceEntry(nextSeeds, Number(di), kept.length ? kept : undefined);
    }
    if (nextReview) for (const [di, entry] of Object.entries(nextReview)) {
      if (entry.swatch === id) { delete nextReview[Number(di)]; delete nextFlags[Number(di)]; }
    }
    const nextSelection = selection === id ? remaining[Math.min(index, remaining.length - 1)]!.id : selection;
    const redo = () => {
      p.seeds = nextSeeds; p.flags = nextFlags; p.fillReview = nextReview;
      this.applyPalette(remaining, nextSelection);
    };
    redo();
    this.history.push({ label: 'Remove swatch', undo: () => {
      p.seeds = seeds; p.flags = flags; p.fillReview = review;
      this.applyPalette(before, selection);
    }, redo });
    return null;
  }

  pickReferenceColor(color: string): number {
    const value = hexRgb(color);
    const id = this.project!.swatches.find((s) => hexRgb(s.color) === value)?.id;
    if (id === undefined) return this.addSwatch(color);
    this.selectSwatch(id);
    return id;
  }

  addReferenceSwatches(colors: string[]): number {
    const known = new Set(this.project!.swatches.map((s) => hexRgb(s.color)));
    const picks = colors.filter((color) => {
      const value = hexRgb(color);
      if (known.has(value)) return false;
      known.add(value);
      return true;
    });
    return this.appendSwatches(picks.map((color) => ({ color })), 'Add reference swatches').length;
  }

  private appendSwatches(colors: { color: string; name?: string; grad?: Gradient | null; shadowColor?: string }[], historyLabel: string): Swatch[] {
    const p = this.project!;
    const before = p.swatches, selection = this.swatch;
    const next = { ...p, swatches: [...before] };
    const added: Swatch[] = [];
    for (const { color, name, grad = null, shadowColor } of colors) {
      const id = nextSwatchId(next);
      if (!id) break;
      const s = { id, name: name ?? `Swatch ${id}`, color, grad, shadowColor };
      added.push(s);
      next.swatches.push(s);
    }
    if (added.length) {
      const redo = () => this.applyPalette(next.swatches, added[added.length - 1]!.id);
      redo();
      this.history.push({ label: historyLabel, undo: () => this.applyPalette(before, selection), redo });
    }
    return added;
  }

  private applyPalette(swatches: Swatch[], selection: number): void {
    this.project!.swatches = swatches;
    this.swatch = selection;
    if (this.inkPart && !swatches.some((s) => s.id === this.inkPart)) this.inkPart = 0;
    if (this.part && !swatches.some((s) => s.id === this.part)) this.part = 0;
    clearCache();
    this.touch();
    this.emit('panel');
  }

  setReference(reference?: ReferenceImage): void {
    const p = this.project;
    if (!p || p.reference === reference) return;
    const before = p.reference;
    const apply = (value: ReferenceImage | undefined) => {
      p.reference = value;
      this.touch('all');
    };
    const redo = () => apply(reference);
    redo();
    this.history.push({ label: reference ? 'Set reference image' : 'Remove reference image', undo: () => apply(before), redo });
  }

  setSceneStill(still?: ReferenceImage): void {
    const p = this.project;
    if (!p || p.scene?.still === still) return;
    const before = p.scene?.still, shown = this.view.scene;
    const apply = (value: ReferenceImage | undefined, visible: boolean) => {
      p.scene = p.scene?.color || value ? { color: p.scene?.color, still: value } : undefined;
      this.view.scene = visible;
      this.touch(); this.emit('panel');
    };
    const redo = () => apply(still, !!(still || p.scene?.color));
    redo();
    this.history.push({ label: 'Scene background', undo: () => apply(before, shown), redo });
  }

  setDrawingLook(di: number, id: number, look?: PaintLook): void {
    const d = this.project?.drawings[di];
    if (!d) return;
    const before = d.paintLooks?.[id];
    const apply = (value?: PaintLook) => {
      const looks = d.paintLooks ?? {};
      replaceEntry(looks, id, value);
      d.paintLooks = Object.keys(looks).length ? looks : undefined;
      d.rev++; clearCache(); this.touch(); this.emit('panel');
    };
    const redo = () => apply(look);
    redo();
    this.history.push({ label: 'Drawing swatch override', undo: () => apply(before), redo });
  }
  resizeMatte(grow: boolean): void {
    const p = this.project!, di = this.di, part = this.swatch;
    const changed = matteEdits(p.drawings[di]!.paint, p.width, part, grow);
    this.paintPixels(di, changed, grow ? part : 0, grow ? 'Grow matte' : 'Shrink matte');
  }

  setMatteFeather(radius: number): void {
    const d = this.project!.drawings[this.di]!, id = this.swatch;
    const before = d.matteFeather?.[id], next = Math.max(0, Math.min(8, Math.round(radius))) || undefined;
    if (before === next) return;
    const apply = (value?: number) => {
      const feather = d.matteFeather ?? {};
      replaceEntry(feather, id, value);
      d.matteFeather = Object.keys(feather).length ? feather : undefined;
      d.rev++; clearCache(); this.touch(); this.emit('panel');
    };
    const redo = () => apply(next);
    redo();
    this.history.push({ label: 'Feather matte', undo: () => apply(before), redo });
  }

  /** Change a swatch; every drawing that uses it updates. */
  editSwatch(id: number, change: Partial<{ name: string; color: string; grad: Project['swatches'][number]['grad'] }>, record = true): void {
    const p = this.project!, s = p.swatches.find((q) => q.id === id);
    if (!s) return;
    const before = { name: s.name, color: s.color, grad: s.grad };
    Object.assign(s, change);
    const after = { name: s.name, color: s.color, grad: s.grad };
    clearCache(); this.touch();
    if (!record) return;
    this.history.push({ label: 'Change swatch', undo: () => { Object.assign(s, before); clearCache(); this.touch(); this.emit('panel'); }, redo: () => { Object.assign(s, after); clearCache(); this.touch(); this.emit('panel'); } });
    this.emit('panel');
  }

  // ---- light

  get light() { return this.project!.lights.find((l) => l.id === this.lightId)!; }

  setShadowSettings(change: Partial<ShadowSettings>): void {
    const p = this.project!, before = p.shadowSettings;
    const next: ShadowSettings = { mode: 'single', fill: 0, ...before, ...change };
    const apply = (value?: ShadowSettings) => { p.shadowSettings = value; this.touch(); this.emit('panel'); };
    const redo = () => apply(next.mode === 'single' && next.fill === 0 ? undefined : next);
    redo();
    this.history.push({ label: 'Shadow settings', undo: () => apply(before), redo });
  }

  setShadowTones(part?: number, color?: string): void {
    const p = this.project!;
    const changes = p.swatches.filter((s) => part === undefined ? !s.shadowColor : s.id === part).map((s) => ({
      swatch: s, before: s.shadowColor, next: part === undefined ? automaticShadowTone(s.color) : color,
    }));
    if (!changes.length) return;
    const apply = (edit: boolean) => {
      for (const { swatch, before, next } of changes) swatch.shadowColor = edit ? next : before;
      this.touch(); this.emit('panel');
    };
    apply(true);
    this.history.push({ label: 'Shadow tones', undo: () => apply(false), redo: () => apply(true) });
  }

  editLight(id: LightId, change: Partial<{ color: string; strength: number; on: boolean; affectInk?: boolean }>): void {
    const l = this.project!.lights.find((q) => q.id === id);
    if (!l) return;
    Object.assign(l, change);
    this.touch();
  }

  setLightInk(id: LightId, on: boolean): void {
    const light = this.project?.lights.find((l) => l.id === id);
    if (!light || !!light.affectInk === on) return;
    const previous = light.affectInk;
    const apply = (value: boolean | undefined) => {
      this.editLight(id, { affectInk: value });
      this.emit('panel');
    };
    apply(on || undefined);
    this.history.push({ label: 'Affect ink', undo: () => apply(previous), redo: () => apply(on || undefined) });
  }

  addShape(pts: [number, number][], tangents?: readonly Point[]): Shape | null {
    const p = this.project;
    if (!p || pts.length < 3 || this.light.covers) return null;
    const key: Key = { at: this.ei, dx: 0, dy: 0, scale: 1, ...(tangents?.some(([x, y]) => x || y) ? { tangents } : {}) };
    const s: Shape = { id: p.nextShape++, light: this.lightId, part: this.part, pts, soft: 6, strength: 100, remove: this.newRemove, keys: [key] };
    const light = this.light;
    const add = () => { p.shapes.push(s); this.shape = s.id; light.on = true; this.touch(); this.emit('panel'); };
    const remove = () => { p.shapes = p.shapes.filter((q) => q !== s); if (this.shape === s.id) this.shape = null; this.touch(); this.emit('panel'); };
    add();
    this.history.push({ label: s.remove ? 'Remove shape' : 'New shape', undo: remove, redo: add });
    return s;
  }
  circleShape(cx: number, cy: number, r: number) { return this.addShape(circlePoints(cx, cy, Math.max(4, r))); }
  squareShape(x0: number, y0: number, x1: number, y1: number) { return this.addShape(squarePoints(Math.min(x0, x1), Math.min(y0, y1), Math.max(x0, x1), Math.max(y0, y1))); }

  get selected(): Shape | null { return this.project?.shapes.find((s) => s.id === this.shape) ?? null; }

  suggestShadows(): string {
    const p = this.project, shape = this.selected;
    if (!p || !shape || !canCarryShadow(shape, this.ei)) return 'Select a Shadow shape clipped to a named part on its last key.';
    if (!p.approved[this.di]) return 'Approve this drawing in Check first.';
    const suggestions = warpShadows(p, shape, this.ei);
    if (!suggestions.length) return 'No later drawings had a matching part ready for a suggestion.';
    const targets = new Set(suggestions.map((s) => s.at));
    const keep = (p.shadowSuggestions ?? []).filter((s) => s.shape !== shape.id || !targets.has(s.at));
    this.changeShadowSuggestions(p, [...keep, ...suggestions], 'Suggest shadows');
    this.gotoExposure(suggestions[0]!.at);
    this.setMode('check');
    return `${suggestions.length} shadow suggestion${suggestions.length === 1 ? '' : 's'} ready in Check.`;
  }

  shadowReviews(): ShadowSuggestion[] {
    const p = this.project;
    if (!p) return [];
    return (p.shadowSuggestions ?? []).filter((s) => {
      const shape = p.shapes.find((q) => q.id === s.shape), source = p.exposures[s.from], target = p.exposures[s.at];
      return shape && source && target && shadowSuggestionApplies(p, s, shape) &&
        (s.accepted || (p.approved[source.drawing] && !p.approved[target.drawing]));
    }).sort((a, b) => a.at - b.at);
  }

  reviewShadow(s: ShadowSuggestion, accept: boolean): void {
    const p = this.project;
    if (!p || !this.shadowReviews().includes(s) || (accept && s.accepted)) return;
    const next = (p.shadowSuggestions ?? []).flatMap((q): ShadowSuggestion[] =>
      q !== s ? [q] : accept ? [{ ...s, accepted: true }] : []);
    this.changeShadowSuggestions(p, next, accept ? 'Accept shadow' : s.accepted ? 'Remove accepted shadow' : 'Skip shadow');
  }

  gotoExposure(at: number): void {
    const start = this.project ? exposureStarts(this.project)[at] : undefined;
    if (start !== undefined) this.setFrame(start);
  }

  private changeShadowSuggestions(p: Project, next: ShadowSuggestion[], label: string): void {
    const before = p.shadowSuggestions;
    const apply = (suggestions: ShadowSuggestion[] | undefined) => {
      p.shadowSuggestions = suggestions;
      this.touch('all');
    };
    const redo = () => apply(next);
    redo();
    this.history.push({ label, undo: () => apply(before), redo });
  }

  deleteShape(): void {
    const p = this.project, s = this.selected;
    if (!p || !s) return;
    const i = p.shapes.indexOf(s);
    const remove = () => { p.shapes = p.shapes.filter((q) => q !== s); this.shape = null; this.touch(); this.emit('panel'); };
    const add = () => { p.shapes.splice(i, 0, s); this.shape = s.id; this.touch(); this.emit('panel'); };
    remove();
    this.history.push({ label: 'Delete shape', undo: add, redo: remove });
  }

  /** Topmost shape of the current light under a point. */
  shapeAt(x: number, y: number): Shape | null {
    const p = this.project;
    if (!p) return null;
    const list = p.shapes.filter((s) => s.light === this.lightId);
    const progress = holdProgress(p, this.ei, this.frame);
    for (let i = list.length - 1; i >= 0; i--) {
      const shape = list[i]!;
      if (inside(outlinePoints(shiftDuringHold(proposedLightPath(p, shape, this.ei), shape, this.ei, progress)), x, y)) return shape;
    }
    return null;
  }

  /** Resize the current pose without removing any of its corner edits. */
  resizeShape(s: Shape, scale: number): void {
    const next = { ...s, keys: [...s.keys] };
    setKey(next, { ...this.placeNow(s), scale });
    s.keys = next.keys;
    this.touch();
  }

  commitShapePose(s: Shape, pose: Key, label: string): void {
    const next = { ...s, keys: [...s.keys] };
    setKey(next, pose);
    this.changeShapeKeys(s, next.keys, label);
  }

  private changeShapeKeys(s: Shape, next: Key[], label: string): void {
    const before = s.keys;
    const apply = (keys: Key[]) => { s.keys = keys; this.touch(); };
    apply(next);
    this.history.push({ label, undo: () => apply(before), redo: () => apply(next) });
    this.emit('panel');
  }
  placeNow(s: Shape): Key { return trackedPose(this.project!, s, this.ei); }

  setShapeTracking(s: Shape, on: boolean): void {
    const before = s.tracking;
    const apply = (value?: boolean) => { s.tracking = value; this.touch(); this.emit('panel'); };
    const redo = () => apply(on || undefined);
    redo();
    this.history.push({ label: 'Track shape', undo: () => apply(before), redo });
  }

  setShapeOptions(s: Shape, next: Partial<Pick<Shape, 'part' | 'pointFeather' | 'angleSource' | 'softnessSource'>>): void {
    const before = { part: s.part, pointFeather: s.pointFeather, angleSource: s.angleSource, softnessSource: s.softnessSource };
    const apply = (value: typeof next) => { Object.assign(s, value); this.touch(); this.emit('panel'); };
    const redo = () => apply(next);
    redo();
    this.history.push({ label: 'Shape edge and clipping', undo: () => apply(before), redo });
  }

  setPointFeather(s: Shape, index: number, value?: number): void {
    const feather = { ...s.pointFeather };
    replaceEntry(feather, index, value);
    this.setShapeOptions(s, { pointFeather: Object.keys(feather).length ? feather : undefined });
  }

  setHoldMotion(s: Shape, at: number, dx: number, dy: number): void {
    const before = s.holdMotion, motion = { ...before };
    replaceEntry(motion, at, dx || dy ? [dx, dy] : undefined);
    const apply = (value?: Shape['holdMotion']) => { s.holdMotion = value; this.touch(); this.emit('panel'); };
    const redo = () => apply(Object.keys(motion).length ? motion : undefined);
    redo();
    this.history.push({ label: 'Move light during hold', undo: () => apply(before), redo });
  }

  setLightTexture(s: Shape, next?: LightTexture): void {
    const p = this.project!, before = s.texture;
    const pixels = p.shapes.reduce((sum, shape) => sum + ((shape === s ? next : shape.texture)?.masks ?? []).reduce((n, mask) => n + mask.width * mask.height, 0), 0);
    if (pixels > 9_000_000) throw new Error('These light textures exceed the project limit. Use smaller pictures or fewer frames.');
    const apply = (value?: LightTexture) => { s.texture = value; this.touch(); this.emit('panel'); };
    const redo = () => apply(next);
    redo();
    this.history.push({ label: 'Light texture', undo: () => apply(before), redo });
  }

  setLightLook(id: LightId, change: Partial<Pick<Project['lights'][number], 'blend' | 'color' | 'shadowOnly'>>): void {
    const light = this.project!.lights.find((l) => l.id === id)!;
    const before = { blend: light.blend, color: light.color, shadowOnly: light.shadowOnly };
    const apply = (value: typeof change) => { Object.assign(light, value); this.touch(); this.emit('panel'); };
    const redo = () => apply(change);
    redo();
    this.history.push({ label: 'Light appearance', undo: () => apply(before), redo });
  }

  applyLightColors(colors: ReadonlyMap<LightId, string>): void {
    const p = this.project!, before = p.lights;
    const next = before.map((light) => ({ ...light, color: colors.get(light.id) ?? light.color }));
    const apply = (value: Project['lights']) => { p.lights = value; this.touch(); this.emit('panel'); };
    const redo = () => apply(next);
    redo();
    this.history.push({ label: 'Scene light colours', undo: () => apply(before), redo });
  }

  suggestLightShape(): boolean {
    const p = this.project!, { part, lightId } = this;
    if (!part || (lightId !== 'ambient' && lightId !== 'rim')) return false;
    const paint = p.drawings[this.di]!.paint;
    let left = p.width, top = p.height, right = -1, bottom = -1;
    for (let i = 0; i < paint.length; i++) {
      if (paint[i] !== part) continue;
      const x = i % p.width, y = Math.floor(i / p.width);
      left = Math.min(left, x); top = Math.min(top, y);
      right = Math.max(right, x + 1); bottom = Math.max(bottom, y + 1);
    }
    if (right < left) return false;
    const w = right - left, h = bottom - top;
    const points: [number, number][] = lightId === 'rim' ?
      [[left - .1*w, top - .1*h], [right + .1*w, top - .1*h], [right, top + .22*h], [left + .2*w, top + .12*h], [left + .12*w, bottom], [left - .1*w, bottom]] :
      [[left - .1*w, top + .35*h], [left + .55*w, top + .48*h], [right + .1*w, top + .65*h], [right + .1*w, bottom + .1*h], [left - .1*w, bottom + .1*h]];
    const mode = this.newRemove;
    this.newRemove = false;
    const shape = this.addShape(points);
    this.newRemove = mode;
    if (shape) this.setTool('corners');
    return !!shape;
  }

  editShape(s: Shape, change: Partial<Pick<Shape, 'soft' | 'strength' | 'remove' | 'part' | 'directionalEdge' | 'gradient'>>): void {
    Object.assign(s, change);
    this.touch();
  }

  commitDirectionalEdge(s: Shape, next: DirectionalEdge, before = s.directionalEdge): void {
    const apply = (directionalEdge: DirectionalEdge | undefined) => this.editShape(s, { directionalEdge });
    const redo = () => apply(next);
    redo();
    this.history.push({ label: 'Directional edge', undo: () => apply(before), redo });
  }

  commitSoftness(s: Shape, next: number): void {
    const before = s.soft;
    if (before === next) return;
    const redo = () => this.editShape(s, { soft: next });
    redo();
    this.history.push({ label: 'Edge softness', undo: () => this.editShape(s, { soft: before }), redo });
    this.emit('panel');
  }

  commitShapeGradient(s: Shape, next: Gradient | undefined, before = s.gradient): void {
    if (next?.kind === before?.kind && next?.color2 === before?.color2 && next?.angle === before?.angle) return;
    const apply = (gradient: Gradient | undefined) => this.editShape(s, { gradient });
    const redo = () => apply(next);
    redo();
    this.history.push({ label: 'Shape gradient', undo: () => apply(before), redo });
    this.emit('panel');
  }

  /** Add a key on this drawing for the selected shape, or remove it if there is one (keeping at least one). */
  toggleKey(): string {
    const s = this.selected;
    if (!s) return 'Pick a shape first.';
    const at = this.ei;
    if (s.keys.some((k) => k.at === at)) {
      if (s.keys.length === 1) return 'A shape keeps at least one key.';
      this.changeShapeKeys(s, s.keys.filter((k) => k.at !== at), 'Remove key');
      return 'Key removed.';
    }
    this.commitShapePose(s, this.placeNow(s), 'Add key');
    return `Key added on drawing ${this.di + 1}.`;
  }

  /** Move a key to another drawing (keys always sit on the start of a drawing). */
  moveKey(s: Shape, from: number, to: number): void {
    if (from === to || s.keys.some((k) => k.at === to)) return;
    const k = s.keys.find((q) => q.at === from);
    if (!k) return;
    const keys = s.keys.map((key) => key === k ? { ...key, at: to } : key);
    this.changeShapeKeys(s, keys.sort((a, b) => a.at - b.at), 'Move key');
  }

  /** Change how many frames a drawing is held for. */
  setHold(ei: number, length: number): void {
    const p = this.project, e = p?.exposures[ei];
    if (!p || !e || holdsLocked(p)) return;
    const was = e.length, now = Math.max(1, Math.min(48, Math.round(length)));
    if (was === now) return;
    const set = (n: number) => {
      const atEnd = p.range[1] >= totalFrames(p);
      e.length = n;
      const all = totalFrames(p);
      p.range = [Math.min(p.range[0], all), atEnd ? all : Math.min(p.range[1], all)];
      this.frame = Math.min(this.frame, all);
      this.touch(); this.emit('all');
    };
    set(now);
    this.history.push({ label: 'Hold', undo: () => set(was), redo: () => set(now) });
  }

  undo(): string | null { const l = this.history.undo(); if (l) this.emit('all'); return l; }
  redo(): string | null { const l = this.history.redo(); if (l) this.emit('all'); return l; }
}

function inside(pts: readonly Point[], x: number, y: number): boolean {
  let c = false;
  for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) {
    const [xi, yi] = pts[i]!, [xj, yj] = pts[j]!;
    if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) c = !c;
  }
  return c;
}
