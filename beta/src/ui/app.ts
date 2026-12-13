/**
 * The open shot and everything the student can do to it. No layout here: the workspace draws the
 * screen and calls these methods; every change goes through History so it can be undone.
 */
import { compareDrawings, sizeChange } from '../core/check';
import { detectDevice, type DeviceInfo } from '../core/device';
import { History } from '../core/history';
import {
  circlePoints, exposureAt, exposureStarts, holdsLocked, nextSwatchId, placeAt, placedPoints, setKey, squarePoints, swatchName, totalFrames,
  type Key, type LightId, type Project, type Shape,
} from '../core/project';
import { DEFAULT_FILL, fillFrom, polygonMask, prepareFill, type FillMap, type FillOptions } from '../fill/fill';
import { clearCache } from '../render/render';

export type Mode = 'open' | 'fill' | 'check' | 'light' | 'send';
export type Tool = 'fill' | 'lasso' | 'brush' | 'eraser' | 'picker' | 'edit' | 'pen' | 'circle' | 'square';

export const MODE_TOOLS: Record<Mode, Tool[]> = {
  open: [],
  fill: ['fill', 'lasso', 'brush', 'eraser', 'picker'],
  check: ['fill', 'brush', 'eraser', 'picker'],
  light: ['edit', 'pen', 'circle', 'square'],
  send: [],
};

export interface View { onion: boolean; grey: boolean; partView: boolean; unlit: boolean }

type Listener = (what: 'all' | 'frame' | 'canvas' | 'panel' | 'timeline') => void;

export class App {
  project: Project | null = null;
  mode: Mode = 'open';
  tool: Tool = 'fill';
  frame = 1;
  swatch = 1;
  lightId: LightId = 'shadow';
  part = 0;
  shape: number | null = null;
  newRemove = false;
  brushSize = 12;
  fillOpts: FillOptions = { ...DEFAULT_FILL };
  view: View = { onion: false, grey: false, partView: false, unlit: false };
  exportChoice = { line: true, color: true, lights: {} as Record<string, boolean>, combined: true };
  playing = false;
  dirty = false;
  readonly history = new History();
  readonly device: DeviceInfo = detectDevice(navigator as Navigator & { deviceMemory?: number });
  private listeners: Listener[] = [];
  private maps = new Map<number, FillMap>();
  private timer = 0;

  on(l: Listener): void { this.listeners.push(l); }
  emit(what: Parameters<Listener>[0] = 'all'): void { for (const l of this.listeners) l(what); }

  load(p: Project): void {
    this.project = p;
    this.maps.clear();
    clearCache();
    this.history.clear();
    this.frame = p.range[0];
    this.swatch = p.swatches[0]?.id ?? 1;
    this.part = 0;
    this.shape = null;
    this.dirty = false;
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
  setTool(t: Tool): void { this.tool = t; this.emit('panel'); this.emit('canvas'); }

  setFrame(f: number): void {
    const n = Math.max(1, Math.min(this.frames, Math.round(f)));
    if (n === this.frame) return;
    this.frame = n;
    this.emit('frame');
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
  setFillOptions(o: Partial<FillOptions>): void { this.fillOpts = { ...this.fillOpts, ...o }; this.maps.clear(); }

  /** Change paint pixels, remembering the old values for undo. */
  private paintPixels(di: number, idx: number[] | Int32Array, value: number, label: string): number {
    const p = this.project!, d = p.drawings[di]!;
    const changed: number[] = [], old: number[] = [];
    for (const i of idx) if (d.paint[i] !== value) { changed.push(i); old.push(d.paint[i]!); d.paint[i] = value; }
    if (!changed.length) return 0;
    d.rev++;
    const restore = (vals: (i: number) => number) => { for (let k = 0; k < changed.length; k++) d.paint[changed[k]!] = vals(k); d.rev++; this.touch(); };
    this.history.push({ label, undo: () => restore((k) => old[k]!), redo: () => restore(() => value) });
    this.touch();
    return changed.length;
  }

  private touch(): void { this.dirty = true; this.emit('canvas'); this.emit('timeline'); }

  /** Fill the closed area under a point on the current drawing. `exact` refuses points on a line (drag fill). */
  fillAt(x: number, y: number, exact = false): boolean {
    const p = this.project;
    if (!p) return false;
    const di = this.di;
    const r = fillFrom(this.mapFor(di), Math.floor(x), Math.floor(y), exact);
    if (!r) return false;
    const idx: number[] = [];
    for (let yy = r.y0; yy <= r.y1; yy++) for (let xx = r.x0; xx <= r.x1; xx++) { const i = yy * p.width + xx; if (r.mask[i]) idx.push(i); }
    const n = this.paintPixels(di, idx, this.swatch, `Fill ${swatchName(p, this.swatch)}`);
    if (n) {
      const seeds = (p.seeds[di] ??= []);
      const near = seeds.findIndex((s) => Math.hypot(s.x - x, s.y - y) < 4);
      const seed = { x: Math.floor(x), y: Math.floor(y), swatch: this.swatch, area: r.count };
      if (near >= 0) seeds[near] = seed; else seeds.push(seed);
      this.emit('panel');
    }
    return n > 0;
  }

  /** Paint inside a loop: Shift adds the current swatch, Alt clears. */
  lassoFill(pts: [number, number][], clearIt: boolean): void {
    const p = this.project;
    if (!p) return;
    const a = polygonMask(pts, p.width, p.height);
    if (!a) return;
    const idx: number[] = [];
    for (let y = a.y0; y <= a.y1; y++) for (let x = a.x0; x <= a.x1; x++) { const i = y * p.width + x; if (a.mask[i]) idx.push(i); }
    this.paintPixels(this.di, idx, clearIt ? 0 : this.swatch, clearIt ? 'Lasso clear' : 'Lasso fill');
  }

  /** A hard round brush stroke (no pressure fade, so flats stay solid). */
  brush(pts: [number, number][], erase: boolean): void {
    const p = this.project;
    if (!p || !pts.length) return;
    const r = this.brushSize / 2, r2 = r * r, w = p.width, h = p.height;
    const hit = new Set<number>();
    const dab = (cx: number, cy: number) => {
      for (let y = Math.max(0, Math.floor(cy - r)); y <= Math.min(h - 1, Math.ceil(cy + r)); y++)
        for (let x = Math.max(0, Math.floor(cx - r)); x <= Math.min(w - 1, Math.ceil(cx + r)); x++)
          if ((x - cx) ** 2 + (y - cy) ** 2 <= r2) hit.add(y * w + x);
    };
    for (let k = 0; k < pts.length; k++) {
      const [x1, y1] = pts[k]!, [x0, y0] = pts[Math.max(0, k - 1)]!;
      const n = Math.max(1, Math.ceil(Math.hypot(x1 - x0, y1 - y0) / Math.max(1, r / 2)));
      for (let s = 0; s <= n; s++) dab(x0 + ((x1 - x0) * s) / n, y0 + ((y1 - y0) * s) / n);
    }
    this.paintPixels(this.di, [...hit], erase ? 0 : this.swatch, erase ? 'Erase' : 'Brush');
  }

  /** The swatch under a point (0 = none). */
  swatchAt(x: number, y: number): number {
    const p = this.project;
    if (!p) return 0;
    return p.drawings[this.di]!.paint[Math.floor(y) * p.width + Math.floor(x)] ?? 0;
  }

  /**
   * Repeat this drawing's fills on every later drawing that is not approved, and flag the ones
   * where a part was not found or changed size a lot. Returns how many drawings were filled and flagged.
   */
  carryFills(): { filled: number; flagged: number } {
    const p = this.project;
    if (!p) return { filled: 0, flagged: 0 };
    const from = this.di, src = p.drawings[from]!.paint;
    // only fills still showing on this drawing (an undone or erased fill is not repeated)
    const seeds = (p.seeds[from] ?? []).filter((s) => src[s.y * p.width + s.x] === s.swatch);
    p.seeds[from] = seeds;
    if (!seeds.length) return { filled: 0, flagged: 0 };
    const order = [...new Set(p.exposures.map((e) => e.drawing))];
    const later = order.slice(order.indexOf(from) + 1).filter((d) => !p.approved[d]);
    const before = new Map(later.map((d) => [d, p.drawings[d]!.paint.slice()] as const));
    const oldFlags = { ...p.flags };
    let filled = 0, flagged = 0;
    let prev = p.drawings[from]!.paint;
    let cur = seeds.map((s) => ({ ...s }));
    for (const di of later) {
      const d = p.drawings[di]!, m = this.mapFor(di);
      let reason: string | null = null;
      const next: typeof cur = [];
      for (const s of cur) {
        const name = swatchName(p, s.swatch);
        const r = this.bestFill(m, prev, s);
        if (!r) { reason ??= `${name} was not found here`; next.push(s); continue; }
        reason ??= sizeChange(name, s.area, r.res.count);
        const { res } = r;
        for (let y = res.y0; y <= res.y1; y++) for (let x = res.x0; x <= res.x1; x++) { const i = y * p.width + x; if (res.mask[i]) d.paint[i] = s.swatch; }
        next.push({ ...s, x: r.x, y: r.y });
      }
      reason ??= compareDrawings(prev, d.paint, (id) => swatchName(p, id));
      d.rev++;
      filled++;
      if (reason) { p.flags[di] = reason; flagged++; } else delete p.flags[di];
      p.seeds[di] = next.map((s) => ({ ...s }));
      prev = d.paint;
      cur = next;
    }
    const after = new Map(later.map((d) => [d, p.drawings[d]!.paint.slice()] as const));
    const newFlags = { ...p.flags };
    const put = (src: Map<number, Uint8Array>, flags: Record<number, string>) => {
      for (const [d, paint] of src) { p.drawings[d]!.paint.set(paint); p.drawings[d]!.rev++; }
      p.flags = { ...flags };
      this.touch();
    };
    this.history.push({ label: 'Carry fills', undo: () => put(before, oldFlags), redo: () => put(after, newFlags) });
    this.touch();
    return { filled, flagged };
  }

  /**
   * Find the area on the next drawing that best matches a part as it moved: try the same spot
   * first, then points spread over where that part was on the drawing before, and keep the area
   * whose size is closest. Stops early on a good match.
   */
  private bestFill(m: FillMap, prev: Uint8Array, s: { x: number; y: number; swatch: number; area: number }) {
    const p = this.project!, w = p.width, h = p.height;
    const spread: [number, number][] = [];
    let x0 = w, y0 = h, x1 = -1, y1 = -1;
    for (let y = 0; y < h; y += 2) for (let x = 0; x < w; x += 2) {
      if (prev[y * w + x] !== s.swatch) continue;
      if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y;
    }
    if (x1 >= 0) {
      const n = 6;
      for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) {
        const x = Math.round(x0 + ((x1 - x0) * (i + 0.5)) / n), y = Math.round(y0 + ((y1 - y0) * (j + 0.5)) / n);
        if (prev[y * w + x] === s.swatch) spread.push([x, y]);
      }
      spread.sort((a, b) => Math.hypot(a[0] - s.x, a[1] - s.y) - Math.hypot(b[0] - s.x, b[1] - s.y));
    }
    const cands: [number, number][] = [[s.x, s.y], ...spread];
    let best: { res: NonNullable<ReturnType<typeof fillFrom>>; x: number; y: number; score: number } | null = null;
    const tried: NonNullable<ReturnType<typeof fillFrom>>[] = [];
    for (const [x, y] of cands) {
      if (tried.some((t) => x >= t.x0 && x <= t.x1 && y >= t.y0 && y <= t.y1 && t.mask[y * w + x])) continue;
      const res = fillFrom(m, x, y, true);
      if (!res) continue;
      tried.push(res);
      const score = Math.abs(res.count - s.area) / Math.max(1, s.area);
      if (!best || score < best.score) best = { res, x, y, score };
      if (score < 0.15) break;
    }
    return best;
  }

  approve(di: number, yes = true): void {
    const p = this.project!;
    const was = { a: !!p.approved[di], f: p.flags[di] };
    const set = (a: boolean, f: string | undefined) => {
      if (a) p.approved[di] = true; else delete p.approved[di];
      if (f) p.flags[di] = f; else delete p.flags[di];
      this.touch(); this.emit('panel');
    };
    set(yes, yes ? undefined : was.f);
    this.history.push({ label: yes ? 'Approve' : 'Unapprove', undo: () => set(was.a, was.f), redo: () => set(yes, yes ? undefined : was.f) });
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
  /** Drawings with no paint at all. */
  emptyDrawings(): number[] {
    const p = this.project;
    if (!p) return [];
    return p.drawings.map((d, i) => (d.paint.some((v) => v) ? -1 : i)).filter((i) => i >= 0);
  }

  // ---- swatches

  addSwatch(color: string, name?: string): number {
    const p = this.project!;
    const id = nextSwatchId(p);
    if (!id) return 0;
    const s = { id, name: name ?? `Swatch ${p.swatches.length + 1}`, color, grad: null };
    const add = () => { p.swatches.push(s); this.swatch = id; clearCache(); this.touch(); this.emit('panel'); };
    const remove = () => { p.swatches = p.swatches.filter((q) => q !== s); clearCache(); this.touch(); this.emit('panel'); };
    add();
    this.history.push({ label: 'Add swatch', undo: remove, redo: add });
    return id;
  }
  /** Change a swatch; every drawing that uses it updates. */
  editSwatch(id: number, change: Partial<{ name: string; color: string; grad: Project['swatches'][number]['grad'] }>, record = true): void {
    const p = this.project!, s = p.swatches.find((q) => q.id === id);
    if (!s) return;
    const before = { name: s.name, color: s.color, grad: s.grad };
    Object.assign(s, change);
    const after = { name: s.name, color: s.color, grad: s.grad };
    clearCache(); this.touch();
    if (record) this.history.push({ label: 'Change swatch', undo: () => { Object.assign(s, before); clearCache(); this.touch(); this.emit('panel'); }, redo: () => { Object.assign(s, after); clearCache(); this.touch(); this.emit('panel'); } });
  }

  // ---- light

  get light() { return this.project!.lights.find((l) => l.id === this.lightId)!; }

  editLight(id: LightId, change: Partial<{ color: string; strength: number; on: boolean }>): void {
    const l = this.project!.lights.find((q) => q.id === id);
    if (!l) return;
    Object.assign(l, change);
    this.dirty = true;
    this.emit('canvas'); this.emit('timeline');
  }

  addShape(pts: [number, number][]): Shape | null {
    const p = this.project;
    if (!p || pts.length < 3 || this.light.covers) return null;
    const s: Shape = { id: p.nextShape++, light: this.lightId, part: this.part, pts, soft: 6, strength: 100, remove: this.newRemove, keys: [{ at: this.ei, dx: 0, dy: 0, scale: 1 }] };
    const add = () => { p.shapes.push(s); this.shape = s.id; this.light.on = true; this.touch(); this.emit('panel'); };
    const remove = () => { p.shapes = p.shapes.filter((q) => q !== s); if (this.shape === s.id) this.shape = null; this.touch(); this.emit('panel'); };
    add();
    this.history.push({ label: s.remove ? 'Remove shape' : 'New shape', undo: remove, redo: add });
    return s;
  }
  circleShape(cx: number, cy: number, r: number) { return this.addShape(circlePoints(cx, cy, Math.max(4, r))); }
  squareShape(x0: number, y0: number, x1: number, y1: number) { return this.addShape(squarePoints(Math.min(x0, x1), Math.min(y0, y1), Math.max(x0, x1), Math.max(y0, y1))); }

  get selected(): Shape | null { return this.project?.shapes.find((s) => s.id === this.shape) ?? null; }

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
    for (let i = list.length - 1; i >= 0; i--) if (inside(placedPoints(list[i]!, this.ei), x, y)) return list[i]!;
    return null;
  }

  /** Change where the selected shape sits on this drawing (sets or updates this drawing's key). */
  placeShape(s: Shape, k: Omit<Key, 'at'>, record?: Key[]): void {
    setKey(s, { at: this.ei, ...k });
    if (record) {
      const before = record, after = s.keys.map((q) => ({ ...q }));
      this.history.push({ label: 'Move shape', undo: () => { s.keys = before.map((q) => ({ ...q })); this.touch(); }, redo: () => { s.keys = after.map((q) => ({ ...q })); this.touch(); } });
    }
    this.touch();
  }
  placeNow(s: Shape): Key { return placeAt(s.keys, this.ei); }

  editShape(s: Shape, change: Partial<Pick<Shape, 'soft' | 'strength' | 'remove' | 'part'>>): void {
    Object.assign(s, change);
    this.touch();
  }

  /** Add a key on this drawing for the selected shape, or remove it if there is one (keeping at least one). */
  toggleKey(): string {
    const s = this.selected;
    if (!s) return 'Pick a shape first.';
    const at = this.ei, i = s.keys.findIndex((k) => k.at === at);
    const before = s.keys.map((k) => ({ ...k }));
    if (i >= 0) { if (s.keys.length === 1) return 'A shape keeps at least one key.'; s.keys.splice(i, 1); }
    else setKey(s, placeAt(s.keys, at));
    const after = s.keys.map((k) => ({ ...k }));
    this.history.push({ label: 'Key', undo: () => { s.keys = before; this.touch(); }, redo: () => { s.keys = after; this.touch(); } });
    this.touch();
    return i >= 0 ? 'Key removed.' : `Key added on drawing ${this.di + 1}.`;
  }

  /** Move a key to another drawing (keys always sit on the start of a drawing). */
  moveKey(s: Shape, from: number, to: number): void {
    if (from === to || s.keys.some((k) => k.at === to)) return;
    const k = s.keys.find((q) => q.at === from);
    if (!k) return;
    k.at = to;
    s.keys.sort((a, b) => a.at - b.at);
    this.touch();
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

function inside(pts: [number, number][], x: number, y: number): boolean {
  let c = false;
  for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) {
    const [xi, yi] = pts[i]!, [xj, yj] = pts[j]!;
    if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) c = !c;
  }
  return c;
}
