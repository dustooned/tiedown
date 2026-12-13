/**
 * The working screen: top bar with the five modes, a tool rail, the canvas, the side panel and the
 * timeline. Screen styles (Minimal, Simple, Studio, Classic) change only what is shown, never what
 * TieDown can do.
 */
import { placedPoints, type LightId } from '../core/project';
import { composeFrame, lineOf, makeCanvas, partView } from '../render/render';
import { MODE_TOOLS, type App, type Mode, type Tool } from './app';
import { h, toast } from './dom';
import { icon, type IconName } from './icons';
import { renderPanel, type PanelHost } from './panels';
import { STYLE_INFO, type ScreenStyle } from './prefs';
import { Timeline } from './timeline';

export const MODES: { id: Mode; label: string; icon: IconName; help: string }[] = [
  { id: 'open', label: 'Open', icon: 'open', help: 'Bring in line art, set timing' },
  { id: 'fill', label: 'Fill', icon: 'fill', help: 'Flat colour under the line' },
  { id: 'check', label: 'Check', icon: 'check', help: 'Find and fix mistakes' },
  { id: 'light', label: 'Light', icon: 'light', help: 'Lit side, shadow, rim, bounce' },
  { id: 'send', label: 'Send', icon: 'send', help: 'Export layers or save' },
];

const TOOL_INFO: Record<Tool, { label: string; icon: IconName; key: string }> = {
  fill: { label: 'Fill', icon: 'fill', key: 'F' },
  lasso: { label: 'Lasso', icon: 'lasso', key: 'L' },
  brush: { label: 'Brush', icon: 'brush', key: 'B' },
  eraser: { label: 'Eraser', icon: 'eraser', key: 'E' },
  picker: { label: 'Pick', icon: 'picker', key: 'I' },
  edit: { label: 'Move', icon: 'edit', key: 'V' },
  pen: { label: 'Points', icon: 'pen', key: 'P' },
  circle: { label: 'Circle', icon: 'circle', key: 'C' },
  square: { label: 'Square', icon: 'square', key: 'R' },
};

const BACKGROUNDS: Record<string, string | null> = { paper: '#f7f2e8', white: '#ffffff', grey: '#8d8a85', dark: '#2b2a2e', none: null };
const POINT_LIMITS = [4, 6, 8, 12] as const;

export interface WorkspaceHost extends PanelHost { home(): void; tour(): void; manual(): void }

export class Workspace {
  readonly el: HTMLElement;
  private readonly canvas = h('canvas', { class: 'stage-canvas', 'aria-label': 'Drawing' });
  private readonly stage = h('div', { class: 'stage' });
  private readonly rail = h('nav', { class: 'rail', 'aria-label': 'Tools' });
  private readonly panel = h('aside', { class: 'panel', 'aria-label': 'Settings' });
  private readonly top = h('header', { class: 'topbar' });
  private readonly timeline: Timeline;
  private frameCanvas = makeCanvas(1, 1);
  private zoom = 1;
  private ox = 0;
  private oy = 0;
  private fitted = false;
  private drag: { kind: string; pts: [number, number][]; x0: number; y0: number; sx: number; sy: number; key?: { dx: number; dy: number; scale: number }; keys?: { at: number; dx: number; dy: number; scale: number }[] } | null = null;
  private pen: [number, number][] = [];
  private penLight: LightId | null = null;
  private readonly pointLimit = h('select', { 'aria-label': 'Point limit', onchange: () => this.updatePoints() },
    ...POINT_LIMITS.map((n) => h('option', { value: n, selected: n === 8 }, String(n))));
  private readonly pointCount = h('p', { class: 'muted small', role: 'status' });
  private readonly finishPoints = h('button', { type: 'button', class: 'btn primary', onclick: () => this.finishPen() }, 'Finish');
  private readonly removePoint = h('button', { type: 'button', class: 'btn', onclick: () => this.undoPoint() }, 'Remove last point');
  private readonly pointControls = h('section', { class: 'pnl-sec point-controls', 'aria-label': 'Custom shape' },
    h('h3', {}, 'Custom shape'),
    h('label', { class: 'field' }, h('span', {}, 'Point limit'), this.pointLimit),
    this.pointCount, h('div', { class: 'row' }, this.finishPoints, this.removePoint));
  private hover: [number, number] | null = null;
  private space = false;
  private panelOpen = true;
  private raf = 0;
  private needFrame = true;

  constructor(private readonly app: App, private readonly host: WorkspaceHost) {
    this.timeline = new Timeline(app, () => host.prefs.style === 'classic');
    this.stage.append(this.canvas);
    this.el = h('div', { class: 'ws' }, this.top, h('div', { class: 'ws-main' }, this.rail, this.stage, this.panel), this.timeline.el);
    app.on((what) => {
      if (what === 'frame' || (this.penLight !== null && (app.mode !== 'light' || app.tool !== 'pen' || app.lightId !== this.penLight))) {
        this.clearPoints();
      }
      if (what === 'all') { this.needFrame = true; this.renderAll(); }
      else if (what === 'frame') { this.needFrame = true; this.timeline.render(); this.panelRender(); }
      else if (what === 'canvas') this.needFrame = true;
      else if (what === 'panel') { this.panelRender(); this.railRender(); }
      else if (what === 'timeline') this.timeline.render();
      this.schedule();
    });
    this.bindCanvas();
    this.updatePoints();
    new ResizeObserver(() => { if (!this.fitted) this.fit(); this.schedule(); }).observe(this.stage);
  }

  /** Called when a new shot is loaded. */
  reset(): void { this.fitted = false; this.clearPoints(); this.renderAll(); requestAnimationFrame(() => this.fit()); }

  renderAll(): void {
    const style = this.host.prefs.style;
    this.el.dataset.style = style;
    this.el.dataset.mode = this.app.mode;
    this.el.classList.toggle('panel-left', this.host.prefs.panelLeft);
    this.el.classList.toggle('panel-closed', !this.panelOpen);
    this.topRender(); this.railRender(); this.panelRender(); this.timeline.render();
    this.schedule();
  }

  // ---- top bar

  private topRender(): void {
    const app = this.app, p = app.project!;
    const style = this.host.prefs.style;
    const ib = (name: IconName, label: string, fn: () => void, extra: Record<string, string> = {}) =>
      h('button', { type: 'button', class: 'icon-btn', title: label, 'aria-label': label, onclick: fn, ...extra }, icon(name));
    const tabs = h('nav', { class: 'modes', 'aria-label': 'Steps' }, ...MODES.map((m, i) =>
      h('button', {
        type: 'button', class: `mode${app.mode === m.id ? ' on' : ''}`, 'aria-current': app.mode === m.id ? 'step' : null,
        title: `${m.label}: ${m.help}`, onclick: () => app.setMode(m.id),
      }, h('span', { class: 'mode-n' }, String(i + 1)), icon(m.icon), h('span', { class: 'mode-l' }, m.label))));
    const styleSel = h('select', { class: 'style-sel', 'aria-label': 'Screen style', title: STYLE_INFO[style].help,
      onchange: (e: Event) => { this.host.setPrefs({ style: (e.target as HTMLSelectElement).value as ScreenStyle }); } },
      ...(Object.keys(STYLE_INFO) as ScreenStyle[]).map((s) => h('option', { value: s, selected: s === style }, STYLE_INFO[s].label)));
    const strip = style === 'studio' && (app.mode === 'fill' || app.mode === 'check')
      ? h('div', { class: 'swatch-strip', role: 'radiogroup', 'aria-label': 'Swatches' }, ...p.swatches.map((s, i) =>
        h('button', { type: 'button', role: 'radio', 'aria-checked': String(app.swatch === s.id), class: `strip-sw${app.swatch === s.id ? ' on' : ''}`, style: `background:${s.color}`, title: `${i + 1} ${s.name}`, onclick: () => { app.swatch = s.id; app.emit('panel'); this.topRender(); } })))
      : null;
    this.top.replaceChildren(...[
      ib('home', 'Home', this.host.home),
      h('div', { class: 'brand-sm' }, h('b', {}, 'TieDown'), h('span', { class: 'shot-name', title: p.name }, p.name), app.dirty ? h('span', { class: 'dirty', title: 'Not saved yet' }, '•') : null),
      tabs,
      strip,
      h('div', { class: 'top-right' },
        ib('undo', 'Undo (Ctrl+Z)', () => { const l = app.undo(); if (l) toast(`Undid ${l}`); }),
        ib('redo', 'Redo (Ctrl+Shift+Z)', () => { const l = app.redo(); if (l) toast(`Redid ${l}`); }),
        ib('save', 'Save project (Ctrl+S)', this.host.save),
        styleSel,
        ib('tour', 'Take the tour', this.host.tour),
        ib('book', 'Manual', this.host.manual),
        style === 'minimal' ? ib('customize', this.panelOpen ? 'Hide panel' : 'Show panel', () => { this.panelOpen = !this.panelOpen; this.renderAll(); }) : null)].filter((n): n is HTMLElement => !!n));
  }

  // ---- tool rail

  private railRender(): void {
    const app = this.app;
    const tools = MODE_TOOLS[app.mode];
    const view = (name: IconName, label: string, on: boolean, fn: () => void) =>
      h('button', { type: 'button', class: `tool view${on ? ' on' : ''}`, 'aria-pressed': String(on), title: label, onclick: fn }, icon(name), h('span', { class: 'tool-l' }, label));
    this.rail.replaceChildren(...[
      ...tools.map((t) => h('button', {
        type: 'button', class: `tool${app.tool === t ? ' on' : ''}`, 'aria-pressed': String(app.tool === t), title: `${TOOL_INFO[t].label} (${TOOL_INFO[t].key})`,
        onclick: () => app.setTool(t),
      }, icon(TOOL_INFO[t].icon), h('span', { class: 'tool-l' }, TOOL_INFO[t].label))),
      tools.length ? h('hr') : null,
      view('onion', 'Onion', app.view.onion, () => { app.view.onion = !app.view.onion; app.emit('canvas'); this.railRender(); }),
      view('grey', 'Grey', app.view.grey, () => { app.view.grey = !app.view.grey; app.emit('canvas'); this.railRender(); }),
      app.mode === 'light' ? view('compare', 'Before', app.view.unlit, () => { app.view.unlit = !app.view.unlit; app.emit('canvas'); this.railRender(); }) : null,
      view('fit', 'Fit', false, () => this.fit()),
    ].filter((n): n is HTMLButtonElement | HTMLHRElement => !!n));
  }

  private panelRender(): void {
    const scroll = this.panel.scrollTop;
    const open = [...this.panel.querySelectorAll('details')].map((d) => d.open);
    const app = this.app;
    const controls = app.mode === 'light' && app.tool === 'pen' && !app.light.covers ? this.pointControls : null;
    this.panel.replaceChildren(renderPanel(app, this.host, controls));
    this.panel.querySelectorAll('details').forEach((d, i) => { if (open[i]) d.open = true; });
    this.panel.scrollTop = scroll;
  }

  // ---- canvas

  fit(): void {
    const p = this.app.project;
    if (!p) return;
    const r = this.stage.getBoundingClientRect();
    if (r.width < 10 || r.height < 10) return;
    this.zoom = Math.min((r.width - 48) / p.width, (r.height - 48) / p.height);
    this.ox = (r.width - p.width * this.zoom) / 2;
    this.oy = (r.height - p.height * this.zoom) / 2;
    this.fitted = true;
    this.schedule();
  }

  private schedule(): void {
    if (this.raf) return;
    this.raf = requestAnimationFrame(() => { this.raf = 0; this.draw(); });
  }

  private draw(): void {
    const app = this.app, p = app.project;
    if (!p) return;
    const dpr = window.devicePixelRatio || 1;
    const r = this.stage.getBoundingClientRect();
    const W = Math.max(1, Math.round(r.width * dpr)), H = Math.max(1, Math.round(r.height * dpr));
    if (this.canvas.width !== W || this.canvas.height !== H) { this.canvas.width = W; this.canvas.height = H; }
    if (this.needFrame) {
      this.needFrame = false;
      if (this.frameCanvas.width !== p.width || this.frameCanvas.height !== p.height) this.frameCanvas = makeCanvas(p.width, p.height);
      if (app.view.partView && app.mode === 'check') partView(p, app.ei, app.part, this.frameCanvas);
      else composeFrame(p, app.ei, { color: true, line: true, lights: !app.view.unlit && app.mode !== 'fill' }, this.frameCanvas);
    }
    const x = this.canvas.getContext('2d')!;
    x.setTransform(1, 0, 0, 1, 0, 0);
    x.clearRect(0, 0, W, H);
    x.setTransform(dpr * this.zoom, 0, 0, dpr * this.zoom, dpr * this.ox, dpr * this.oy);
    const bg = BACKGROUNDS[this.host.prefs.background] ?? null;
    if (bg) { x.fillStyle = bg; x.fillRect(0, 0, p.width, p.height); } else this.checker(x, p.width, p.height);
    x.shadowColor = 'rgba(0,0,0,.18)'; x.shadowBlur = 0;
    if (app.view.onion && app.ei > 0) {
      const prev = p.exposures[app.ei - 1]!.drawing;
      const tint = makeCanvas(p.width, p.height), t = tint.getContext('2d')!;
      t.drawImage(lineOf(p.drawings[prev]!), 0, 0);
      t.globalCompositeOperation = 'source-in'; t.fillStyle = '#c4523d'; t.fillRect(0, 0, p.width, p.height);
      x.globalAlpha = 0.35; x.drawImage(tint, 0, 0); x.globalAlpha = 1;
    }
    x.imageSmoothingEnabled = this.zoom < 2;
    x.drawImage(this.frameCanvas, 0, 0);
    this.canvas.style.filter = app.view.grey ? 'grayscale(1)' : '';
    this.overlay(x);
  }

  private checker(x: CanvasRenderingContext2D, w: number, h: number): void {
    const s = 16;
    x.fillStyle = '#ffffff'; x.fillRect(0, 0, w, h);
    x.fillStyle = '#d8d8de';
    for (let yy = 0; yy < h; yy += s) for (let xx = (yy / s) % 2 ? s : 0; xx < w; xx += s * 2) x.fillRect(xx, yy, s, s);
  }

  private overlay(x: CanvasRenderingContext2D): void {
    const app = this.app, p = app.project!;
    const lw = 1.5 / this.zoom;
    x.lineWidth = lw;
    if (app.mode === 'light') {
      for (const s of p.shapes.filter((q) => q.light === app.lightId)) {
        const pts = placedPoints(s, app.ei);
        x.beginPath(); pts.forEach(([a, b], i) => (i ? x.lineTo(a, b) : x.moveTo(a, b))); x.closePath();
        x.setLineDash(s.remove ? [6 / this.zoom, 4 / this.zoom] : []);
        x.strokeStyle = s.id === app.shape ? '#f2a541' : 'rgba(91,140,255,.85)';
        x.lineWidth = (s.id === app.shape ? 2.5 : 1.5) / this.zoom;
        x.stroke();
      }
      x.setLineDash([]);
    }
    const d = this.drag;
    x.strokeStyle = '#f2a541'; x.lineWidth = lw * 1.4;
    if (d && (d.kind === 'lasso' || d.kind === 'brush')) {
      x.beginPath(); d.pts.forEach(([a, b], i) => (i ? x.lineTo(a, b) : x.moveTo(a, b)));
      if (d.kind === 'brush') { x.lineWidth = app.brushSize; x.lineCap = 'round'; x.lineJoin = 'round'; x.strokeStyle = app.tool === 'eraser' ? 'rgba(255,255,255,.7)' : swColor(app); }
      x.stroke(); x.lineWidth = lw;
    }
    if (d?.kind === 'circle') { const [a, b] = d.pts[d.pts.length - 1]!; x.beginPath(); x.arc(d.x0, d.y0, Math.hypot(a - d.x0, b - d.y0), 0, Math.PI * 2); x.stroke(); }
    if (d?.kind === 'square') { const [a, b] = d.pts[d.pts.length - 1]!; x.strokeRect(d.x0, d.y0, a - d.x0, b - d.y0); }
    if (this.pen.length) {
      x.beginPath(); this.pen.forEach(([a, b], i) => (i ? x.lineTo(a, b) : x.moveTo(a, b)));
      if (this.hover && this.pen.length < Number(this.pointLimit.value)) x.lineTo(this.hover[0], this.hover[1]);
      x.stroke();
      if (this.pen.length === Number(this.pointLimit.value)) {
        const [ax, ay] = this.pen[0]!, [bx, by] = this.pen[this.pen.length - 1]!;
        x.beginPath(); x.moveTo(bx, by); x.lineTo(ax, ay);
        x.setLineDash([4 / this.zoom, 4 / this.zoom]); x.stroke(); x.setLineDash([]);
      }
      for (const [a, b] of this.pen) { x.fillStyle = '#f2a541'; x.fillRect(a - 3 / this.zoom, b - 3 / this.zoom, 6 / this.zoom, 6 / this.zoom); }
    }
    if (this.hover && (app.tool === 'brush' || app.tool === 'eraser') && (app.mode === 'fill' || app.mode === 'check')) {
      x.beginPath(); x.arc(this.hover[0], this.hover[1], app.brushSize / 2, 0, Math.PI * 2); x.strokeStyle = 'rgba(43,42,46,.6)'; x.lineWidth = lw; x.stroke();
    }
  }

  private toDrawing(e: PointerEvent | WheelEvent): [number, number] {
    const r = this.canvas.getBoundingClientRect();
    return [(e.clientX - r.left - this.ox) / this.zoom, (e.clientY - r.top - this.oy) / this.zoom];
  }

  private bindCanvas(): void {
    const c = this.canvas;
    c.addEventListener('wheel', (e) => {
      e.preventDefault();
      if (e.ctrlKey || e.metaKey || !e.shiftKey) {
        const r = c.getBoundingClientRect(), mx = e.clientX - r.left, my = e.clientY - r.top;
        const z = Math.max(0.05, Math.min(16, this.zoom * Math.exp(-e.deltaY * 0.0015)));
        this.ox = mx - ((mx - this.ox) * z) / this.zoom; this.oy = my - ((my - this.oy) * z) / this.zoom; this.zoom = z;
      } else { this.ox -= e.deltaX || e.deltaY; }
      this.schedule();
    }, { passive: false });
    c.addEventListener('pointerdown', (e) => this.down(e));
    c.addEventListener('pointermove', (e) => this.move(e));
    c.addEventListener('pointerup', (e) => this.up(e));
    c.addEventListener('pointercancel', () => { this.drag = null; this.schedule(); });
    c.addEventListener('pointerleave', () => { this.hover = null; this.schedule(); });
    c.addEventListener('dblclick', () => this.finishPen());
    c.addEventListener('contextmenu', (e) => e.preventDefault());
  }

  private down(e: PointerEvent): void {
    const app = this.app;
    if (!app.project) return;
    this.canvas.setPointerCapture(e.pointerId);
    const [x, y] = this.toDrawing(e);
    if (e.button === 1 || e.button === 2 || this.space || app.mode === 'open' || app.mode === 'send') {
      this.drag = { kind: 'pan', pts: [], x0: this.ox, y0: this.oy, sx: e.clientX, sy: e.clientY };
      this.canvas.style.cursor = 'grabbing';
      return;
    }
    if (e.button !== 0) return;
    app.stop();
    const base = { pts: [[x, y]] as [number, number][], x0: x, y0: y, sx: e.clientX, sy: e.clientY };
    switch (app.tool) {
      case 'fill': if (!app.fillAt(x, y)) toast('That spot is on a line or outside the drawing.'); this.drag = { kind: 'fill', ...base }; break;
      case 'lasso': this.drag = { kind: 'lasso', ...base }; break;
      case 'brush': case 'eraser': this.drag = { kind: 'brush', ...base }; break;
      case 'picker': { const s = app.swatchAt(x, y); if (s) { app.swatch = s; app.emit('panel'); toast(`Picked ${app.project.swatches.find((q) => q.id === s)?.name}`); } else toast('No colour there yet.'); break; }
      case 'edit': {
        const s = app.shapeAt(x, y);
        app.shape = s?.id ?? null;
        app.emit('panel'); app.emit('timeline'); app.emit('canvas');
        if (s) { const k = app.placeNow(s); this.drag = { kind: 'move', ...base, key: { dx: k.dx, dy: k.dy, scale: k.scale }, keys: s.keys.map((q) => ({ ...q })) }; }
        break;
      }
      case 'pen': {
        if (app.light.covers) { toast(`${app.light.name} covers all colour. Choose Shadow or another light to draw shapes.`); break; }
        const first = this.pen[0];
        if (first && this.pen.length > 2 && Math.hypot(first[0] - x, first[1] - y) * this.zoom < 10) this.finishPen();
        else if (this.pen.length < Number(this.pointLimit.value)) {
          const last = this.pen[this.pen.length - 1];
          if (last && Math.hypot(last[0] - x, last[1] - y) * this.zoom < 2) break;
          this.penLight = app.lightId;
          this.pen.push([x, y]);
          this.updatePoints();
        }
        break;
      }
      case 'circle': case 'square':
        if (app.light.covers) { toast(`${app.light.name} covers all colour. Choose Shadow or another light to draw shapes.`); break; }
        this.drag = { kind: app.tool, ...base }; break;
    }
    this.schedule();
  }

  private move(e: PointerEvent): void {
    const [x, y] = this.toDrawing(e);
    this.hover = [x, y];
    const d = this.drag;
    if (!d) { if (this.pen.length || this.app.tool === 'brush' || this.app.tool === 'eraser') this.schedule(); return; }
    if (d.kind === 'pan') { this.ox = d.x0 + e.clientX - d.sx; this.oy = d.y0 + e.clientY - d.sy; this.schedule(); return; }
    const last = d.pts[d.pts.length - 1]!;
    if (Math.hypot(last[0] - x, last[1] - y) * this.zoom < 2) return;
    d.pts.push([x, y]);
    if (d.kind === 'fill') this.app.fillAt(x, y, true);
    if (d.kind === 'move' && d.key) {
      const s = this.app.selected;
      if (s) this.app.placeShape(s, { dx: d.key.dx + x - d.x0, dy: d.key.dy + y - d.y0, scale: d.key.scale });
    }
    this.schedule();
  }

  private up(e: PointerEvent): void {
    const d = this.drag, app = this.app;
    this.drag = null;
    this.canvas.style.cursor = '';
    if (!d) return;
    const [x, y] = this.toDrawing(e);
    if (d.kind === 'lasso' && d.pts.length > 2) app.lassoFill(d.pts, e.altKey);
    if (d.kind === 'brush') app.brush(d.pts, app.tool === 'eraser');
    if (d.kind === 'circle') { const r = Math.hypot(x - d.x0, y - d.y0); if (r * this.zoom > 4) app.circleShape(d.x0, d.y0, r); }
    if (d.kind === 'square' && Math.abs(x - d.x0) * this.zoom > 4 && Math.abs(y - d.y0) * this.zoom > 4) app.squareShape(d.x0, d.y0, x, y);
    if (d.kind === 'move' && d.keys) {
      const s = app.selected;
      if (s && (x !== d.x0 || y !== d.y0)) app.placeShape(s, { dx: d.key!.dx + x - d.x0, dy: d.key!.dy + y - d.y0, scale: d.key!.scale }, d.keys);
      app.emit('timeline'); app.emit('panel');
    }
    this.schedule();
  }

  private finishPen(): void {
    if (this.pen.length < 3) return;
    const points = this.pen;
    this.clearPoints();
    this.app.addShape(points);
  }

  private clearPoints(): void {
    this.pen = [];
    this.penLight = null;
    this.updatePoints();
  }

  private undoPoint(): void {
    this.pen.pop();
    if (!this.pen.length) this.penLight = null;
    this.updatePoints();
  }

  private updatePoints(): void {
    const count = this.pen.length, limit = Number(this.pointLimit.value);
    this.pointCount.textContent = count === 0 ? 'Tap the canvas to place at least 3 points.'
      : count === limit ? `${count} of ${limit} points. Ready to finish.` : `${count} of ${limit} points.`;
    this.finishPoints.disabled = count < 3;
    this.removePoint.disabled = count === 0;
    for (const option of this.pointLimit.options) option.disabled = Number(option.value) < count;
    this.schedule();
  }

  // ---- keyboard

  key(e: KeyboardEvent): boolean {
    const app = this.app;
    const t = e.target as HTMLElement;
    if (t && (t.tagName === 'INPUT' && !['checkbox', 'range', 'radio'].includes((t as HTMLInputElement).type) || t.tagName === 'SELECT' || t.tagName === 'TEXTAREA')) return false;
    const k = e.key.toLowerCase(), mod = e.ctrlKey || e.metaKey;
    if (mod && k === 'z') { const l = e.shiftKey ? app.redo() : app.undo(); if (l) toast(`${e.shiftKey ? 'Redid' : 'Undid'} ${l}`); return true; }
    if (mod && k === 'y') { const l = app.redo(); if (l) toast(`Redid ${l}`); return true; }
    if (mod && k === 's') { this.host.save(); return true; }
    if (mod) return false;
    if (e.key === ' ') { if (!e.repeat) app.play(); return true; }
    if (k === 'h') { this.space = !this.space; this.canvas.style.cursor = this.space ? 'grab' : ''; toast(this.space ? 'Hand: drag to move the view. Press H again to stop.' : 'Hand off.'); return true; }
    if (k === ',' ) { app.stepDrawing(-1); return true; }
    if (k === '.') { app.stepDrawing(1); return true; }
    if (e.key === 'ArrowLeft') { app.step(-1); return true; }
    if (e.key === 'ArrowRight') { app.step(1); return true; }
    if (e.key === 'Enter' && this.pen.length && t.tagName !== 'BUTTON') { this.finishPen(); return true; }
    if (e.key === 'Escape') { if (this.pen.length) { this.clearPoints(); return true; } return false; }
    if (e.key === 'Backspace' && this.pen.length) { this.undoPoint(); return true; }
    if ((e.key === 'Delete' || e.key === 'Backspace') && app.selected) { app.deleteShape(); return true; }
    if (/^[1-9]$/.test(k) && (app.mode === 'fill' || app.mode === 'check')) {
      const s = app.project?.swatches[Number(k) - 1];
      if (s) { app.swatch = s.id; app.emit('panel'); this.topRender(); }
      return true;
    }
    const tool = (Object.keys(TOOL_INFO) as Tool[]).find((q) => TOOL_INFO[q].key.toLowerCase() === k);
    if (tool && MODE_TOOLS[app.mode].includes(tool)) { app.setTool(tool); return true; }
    if (k === 'k' && app.mode === 'light') { toast(app.toggleKey()); return true; }
    if (k === 'o') { app.view.onion = !app.view.onion; app.emit('canvas'); this.railRender(); return true; }
    if (k === 'g') { app.view.grey = !app.view.grey; app.emit('canvas'); this.railRender(); return true; }
    if (k === 'u' && app.mode === 'light') { app.view.unlit = !app.view.unlit; app.emit('canvas'); this.railRender(); return true; }
    if (k === '0') { this.fit(); return true; }
    if (k === '?') { this.host.tour(); return true; }
    return false;
  }
}

function swColor(app: App): string {
  return app.project?.swatches.find((s) => s.id === app.swatch)?.color ?? '#000';
}
