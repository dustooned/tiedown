/**
 * The working screen: top bar with the five modes, a tool rail, the canvas, the side panel and the
 * timeline. Screen styles (Minimal, Simple, Studio, Classic) change only what is shown, never what
 * TieDown can do.
 */
import { fadeOutline, outlinePoints, pathBounds, pointFeatherOutline, setTangent, shiftDuringHold, traceLightPath, type LightPath, type Point } from '../core/lightpath';
import type { PixelSpot } from '../core/pixel-check';
import { gradientAngle, holdProgress, moveCorner, resolvedLightShape, setKey, supportsDirectionalEdge, type DirectionalEdge, type Gradient, type Key, type LightId, type Project, type Shape } from '../core/project';
import { nearestInk } from '../core/snap';
import { proposedLightPath } from '../core/shadow-transfer';
import { composeFrame, inkLayer, lineOf, litInkLayer, makeCanvas, partView } from '../render/render';
import type { SceneLayers } from '../render/scene-layers';
import { previewTwoDope } from '../render/twodope-preview';
import type { SceneContext } from '../vendor/2dope-scene.js';
import { MODE_TOOLS, type App, type Mode, type PixelFinding, type Tool } from './app';
import { ask } from './dialog';
import { h, toast } from './dom';
import { icon, type IconName } from './icons';
import { renderPanel, swatchChipFill, type PanelHost } from './panels';
import { STYLE_INFO, type ScreenStyle } from './prefs';
import { readBitmap, ReferencePanel } from './reference';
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
  ink: { label: 'Ink brush', icon: 'pen', key: 'K' },
  edit: { label: 'Move', icon: 'edit', key: 'V' },
  corners: { label: 'Corners', icon: 'corners', key: 'Q' },
  pen: { label: 'Points', icon: 'pen', key: 'P' },
  circle: { label: 'Circle', icon: 'circle', key: 'C' },
  square: { label: 'Square', icon: 'square', key: 'R' },
};

const BACKGROUNDS: Record<string, string | null> = { paper: '#f7f2e8', white: '#ffffff', grey: '#8d8a85', dark: '#2b2a2e', black: '#000000', none: null };
const POINT_LIMITS = [4, 6, 8, 12] as const;
const SNAP_SCREEN_RADIUS = 10;
const SNAP_IMAGE_RADIUS = 32;

interface ShapeDrag {
  pointer: number;
  shape: Shape;
  pose: Key;
  start: [number, number];
  handle: ShapeHandle | null;
  preview?: Shape;
}
type ShapeHandle = { kind: 'point' | 'tangent'; index: number; point: Point; side?: number } |
  { kind: 'fade'; edge?: DirectionalEdge } | { kind: 'gradient'; center: Point };
type ShapeChange = { pose: Key; label: string } | { softness: number } | { edge: DirectionalEdge } | { gradient: Gradient };

export interface WorkspaceHost extends PanelHost { home(): void; tour(): void; manual(): void }

export class Workspace {
  readonly el: HTMLElement;
  private readonly canvas = h('canvas', { class: 'stage-canvas', 'aria-label': 'Drawing' });
  private readonly stage = h('div', { class: 'stage' });
  private readonly sceneStatus = h('div', { class: 'scene-status', role: 'status', hidden: true });
  private readonly eraseBrush = h('button', { type: 'button', class: 'btn',
    onclick: () => this.app.setEraseWholeArea(false) }, 'Brush');
  private readonly eraseArea = h('button', { type: 'button', class: 'btn', title: 'Tap a fill to clear its colour and lighting matte',
    onclick: () => this.app.setEraseWholeArea(true) }, 'Whole area');
  private readonly eraseControls = h('div', { class: 'erase-controls', role: 'group', 'aria-label': 'Eraser mode', hidden: true },
    this.eraseBrush, this.eraseArea);
  private readonly workbench = h('div', { class: 'workbench' });
  private readonly rail = h('nav', { class: 'rail', 'aria-label': 'Tools' });
  private readonly compactLayout = window.matchMedia('(max-width: 900px)');
  private readonly settingsToggle = h('button', { type: 'button', class: 'btn settings-toggle',
    'aria-expanded': 'false', 'aria-controls': 'workspace-settings', onclick: () => this.setMobileSettings(!this.mobileSettingsOpen) },
    icon('customize'), 'Settings');
  private readonly moreButton = h('button', { type: 'button', class: 'btn workspace-more', 'aria-haspopup': 'dialog',
    onclick: () => void this.mobileActions() }, icon('more'), 'More');
  private readonly settingsClose = h('button', { type: 'button', class: 'icon-btn', 'aria-label': 'Close settings',
    onclick: () => this.setMobileSettings(false) }, icon('close'));
  private readonly settingsScrim = h('div', { class: 'settings-scrim', hidden: true, 'aria-hidden': 'true',
    onclick: () => this.setMobileSettings(false) });
  private readonly panelContent = h('div', { class: 'panel-content' });
  private readonly panel = h('aside', { id: 'workspace-settings', class: 'panel', 'aria-label': 'Settings' },
    h('div', { class: 'settings-heading' }, h('h2', {}, 'Settings'), this.settingsClose), this.panelContent);
  private readonly top = h('header', { class: 'topbar' });
  private readonly timeline: Timeline;
  private readonly reference: ReferencePanel;
  private frameCanvas = makeCanvas(1, 1);
  private sceneFill = makeCanvas(1, 1);
  private sceneInk?: HTMLCanvasElement;
  private sceneArtRevision = 0;
  private sceneContext?: SceneContext;
  private sceneLayers?: SceneLayers;
  private sceneOwner?: Project;
  private drawingPlacement?: DOMMatrix;
  private sceneWasVisible = false;
  private zoom = 1;
  private ox = 0;
  private oy = 0;
  private fitted = false;
  private stageSize?: { width: number; height: number };
  private drag: { kind: string; pts: [number, number][]; x0: number; y0: number; sx: number; sy: number } | null = null;
  private shapeDrag: ShapeDrag | null = null;
  private selectedPoint: { shape: number; index: number } | null = null;
  private pen: [number, number][] = [];
  private penTangents: Point[] = [];
  private penHandle: { pointer: number; index: number; start: Point } | null = null;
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
  private snapPreview: [number, number] | null = null;
  private space = false;
  /** The tool and step that were active when the hand was turned on; changing either turns it off. */
  private handFor: { tool: string; mode: string } | null = null;
  private panelOpen = true;
  private mobileSettingsOpen = false;
  private panelNeedsPausedFrame = false;
  private swatchFieldPointer: number | null = null;
  private swatchPanelPending = false;
  private panelMode?: Mode;
  private raf = 0;
  private needFrame = true;
  private renderedExposure = -1;
  private renderedProgress = 0;
  private sceneAsset?: Blob;
  private sceneBitmap?: ImageBitmap;

  constructor(private readonly app: App, private readonly host: WorkspaceHost) {
    this.timeline = new Timeline(app, () => host.prefs.style === 'classic');
    this.reference = new ReferencePanel(app, () => this.setReferenceVisible(false, true));
    this.stage.append(this.canvas, this.sceneStatus, this.eraseControls);
    this.workbench.append(this.stage, this.reference.el);
    this.el = h('div', { class: 'ws' }, this.top, h('div', { class: 'ws-main' }, this.rail, this.workbench, this.settingsScrim, this.panel), this.timeline.el);
    this.compactLayout.addEventListener('change', () => {
      this.mobileSettingsOpen = false;
      this.syncSettings();
      if (this.el.isConnected) this.fit();
    });
    this.panelContent.addEventListener('pointerdown', (e) => {
      if (this.swatchFieldPointer !== null || !document.activeElement?.matches('.swatch-fields input')) return;
      this.swatchFieldPointer = e.pointerId;
      const release = (event: PointerEvent) => {
        if (event.pointerId !== this.swatchFieldPointer) return;
        this.swatchFieldPointer = null;
        window.removeEventListener('pointerup', release, true);
        window.removeEventListener('pointercancel', release, true);
        requestAnimationFrame(() => { if (this.swatchPanelPending) this.panelRender(); });
      };
      window.addEventListener('pointerup', release, true);
      window.addEventListener('pointercancel', release, true);
    }, true);
    app.on((what) => {
      if (this.space && this.handFor && (app.tool !== this.handFor.tool || app.mode !== this.handFor.mode)) this.setHand(false);
      if (what === 'all' || what === 'frame' || what === 'panel' || app.mode !== 'light') {
        this.snapPreview = null;
      }
      const drag = this.shapeDrag;
      if (drag && (what === 'all' || what === 'panel' || app.mode !== 'light' || app.playing || app.ei !== drag.pose.at ||
        app.selected !== drag.shape || app.tool !== (drag.handle === null ? 'edit' : 'corners'))) this.cancelShapeDrag();
      if (what === 'frame' || (this.penLight !== null && (app.mode !== 'light' || app.tool !== 'pen' || app.lightId !== this.penLight))) {
        this.clearPoints();
      }
      if (what === 'all') { this.needFrame = true; this.renderAll(); }
      else if (what === 'frame') {
        this.timeline.render();
        // Keep touch controls mounted throughout playback, even when the drawing changes.
        if (app.playing) this.panelNeedsPausedFrame = true;
        else this.panelRender();
      }
      else if (what === 'canvas') this.needFrame = true;
      else if (what === 'panel') {
        this.panelRender(); this.railRender();
        const strip = this.top.querySelector<HTMLElement>('.swatch-strip');
        if (strip) this.renderSwatchStrip(strip);
      }
      else if (what === 'timeline') {
        this.timeline.render();
        if (!app.playing && this.panelNeedsPausedFrame) this.panelRender();
      }
      this.schedule();
    });
    this.bindCanvas();
    this.updatePoints();
    new ResizeObserver(([entry]) => {
      const previous = this.stageSize;
      this.stageSize = entry?.contentRect;
      if (!this.fitted || (this.compactLayout.matches && previous && this.isFit(previous))) this.fit();
      this.schedule();
    }).observe(this.stage);
  }

  /** Called when a new shot is loaded. */
  reset(): void {
    this.mobileSettingsOpen = false;
    this.panelMode = undefined;
    this.setSceneContext();
    this.setReferenceVisible(false);
    this.fitted = false;
    this.selectedPoint = null;
    this.clearPoints();
    this.renderAll();
    requestAnimationFrame(() => this.fit());
  }

  renderAll(): void {
    const style = this.host.prefs.style;
    if (!this.canViewReference()) this.setReferenceVisible(false);
    const context = !!this.visibleScene();
    if (context !== this.sceneWasVisible) { this.sceneWasVisible = context; this.fit(); }
    this.reference.sync();
    this.el.dataset.style = style;
    this.el.dataset.mode = this.app.mode;
    this.el.classList.toggle('panel-left', this.host.prefs.panelLeft);
    this.el.classList.toggle('hide-tool-labels', !this.host.prefs.labels);
    this.syncSettings();
    this.topRender(); this.railRender(); this.panelRender(); this.timeline.render();
    this.schedule();
  }

  // ---- top bar

  private syncSettings(): void {
    const compact = this.compactLayout.matches, open = compact ? this.mobileSettingsOpen : this.panelOpen;
    this.el.classList.toggle('panel-closed', !open);
    this.settingsToggle.setAttribute('aria-expanded', String(compact && open));
    this.settingsScrim.hidden = !compact || !open;
  }

  private setMobileSettings(open: boolean): void {
    if (!this.compactLayout.matches || this.mobileSettingsOpen === open) return;
    if (open) this.app.stop();
    this.mobileSettingsOpen = open;
    this.syncSettings();
    (open ? this.settingsClose : this.settingsToggle).focus({ preventScroll: true });
  }

  private changeHistory(redo = false): void {
    const label = redo ? this.app.redo() : this.app.undo();
    if (label) toast(redo ? 'Redid ' + label : 'Undid ' + label);
  }

  private stylePicker(): HTMLSelectElement {
    const style = this.host.prefs.style;
    return h('select', { class: 'style-sel', 'aria-label': 'Screen style', title: STYLE_INFO[style].help,
      onchange: (e: Event) => { this.host.setPrefs({ style: (e.target as HTMLSelectElement).value as ScreenStyle }); } },
    ...(Object.keys(STYLE_INFO) as ScreenStyle[]).map((s) => h('option', { value: s, selected: s === style }, STYLE_INFO[s].label)));
  }

  private async mobileActions(): Promise<void> {
    const switchLayer = this.app.project?.source.twoDope?.archiveKey ? this.host.switchLayer : undefined;
    const actions = [
      { label: 'Save project', value: this.host.save, primary: true },
      { label: 'Undo', value: () => this.changeHistory() },
      { label: 'Redo', value: () => this.changeHistory(true) },
      ...(switchLayer ? [{ label: 'Switch 2Dope layer', value: switchLayer }] : []),
      { label: 'Take the tour', value: this.host.tour },
      { label: 'Manual', value: this.host.manual },
    ];
    const action = await ask<(() => void) | null>('More', h('label', { class: 'field' }, 'Screen style', this.stylePicker()),
      actions, null, 'mobile-actions');
    action?.();
  }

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
    const strip = style === 'studio' && (app.mode === 'fill' || app.mode === 'check')
      ? h('div', { class: 'swatch-strip', role: 'group', 'aria-label': 'Quick swatches' }) : null;
    if (strip) this.renderSwatchStrip(strip);
    this.top.replaceChildren(...[
      ib('home', 'Home', () => { this.setReferenceVisible(false); this.host.home(); }, { class: 'icon-btn workspace-home' }),
      h('div', { class: 'brand-sm' }, h('b', {}, 'TieDown'), h('span', { class: 'shot-name', title: p.name }, p.name), app.dirty ? h('span', { class: 'dirty', title: 'Not saved yet' }, '•') : null),
      this.settingsToggle,
      this.moreButton,
      tabs,
      strip,
      h('div', { class: 'top-right' },
        ib('undo', 'Undo (Ctrl+Z)', () => this.changeHistory()),
        ib('redo', 'Redo (Ctrl+Shift+Z)', () => this.changeHistory(true)),
        ib('save', 'Save project (Ctrl+S)', this.host.save),
        p.source.twoDope?.archiveKey && this.host.switchLayer ? ib('compare', 'Switch 2Dope layer', this.host.switchLayer) : null,
        this.stylePicker(),
        ib('tour', 'Take the tour', this.host.tour),
        ib('book', 'Manual', this.host.manual),
        style === 'minimal' ? ib('customize', this.panelOpen ? 'Hide panel' : 'Show panel', () => { this.panelOpen = !this.panelOpen; this.renderAll(); }) : null)].filter((n): n is HTMLElement => !!n));
  }

  private renderSwatchStrip(strip: HTMLElement): void {
    const app = this.app, active = document.activeElement as HTMLElement | null;
    const restore = strip.contains(active) ? active?.dataset.swatchFocus : undefined;
    strip.replaceChildren(...app.project!.swatches.map((s) => {
      const button = h('button', { type: 'button', 'aria-label': s.name, 'aria-pressed': String(app.swatch === s.id),
        class: 'strip-sw', title: s.name, 'data-swatch-focus': `quick-${s.id}`, onclick: () => app.selectSwatch(s.id) });
      button.style.background = swatchChipFill(s);
      return button;
    }));
    if (restore) strip.querySelector<HTMLElement>(`[data-swatch-focus="${restore}"]`)?.focus({ preventScroll: true });
  }

  // ---- tool rail

  private railRender(): void {
    const app = this.app;
    const tools = MODE_TOOLS[app.mode];
    this.eraseControls.hidden = app.tool !== 'eraser' || !tools.includes('eraser');
    this.eraseBrush.setAttribute('aria-pressed', String(!app.eraseWholeArea));
    this.eraseArea.setAttribute('aria-pressed', String(app.eraseWholeArea));
    const view = (name: IconName, label: string, on: boolean, fn: () => void) =>
      h('button', { type: 'button', class: `tool view${on ? ' on' : ''}`, 'aria-pressed': String(on), title: label, onclick: fn }, icon(name), h('span', { class: 'tool-l' }, label));
    this.rail.replaceChildren(...[
      ...tools.map((t) => h('button', {
        type: 'button', class: `tool${app.tool === t ? ' on' : ''}`, 'aria-pressed': String(app.tool === t), title: `${TOOL_INFO[t].label} (${TOOL_INFO[t].key})`,
        onclick: () => { this.setHand(false); app.setTool(t); },
      }, icon(TOOL_INFO[t].icon), h('span', { class: 'tool-l' }, TOOL_INFO[t].label))),
      tools.length ? h('hr') : null,
      app.mode !== 'send' ? view('onion', 'Onion', app.view.onion, () => { app.view.onion = !app.view.onion; app.emit('canvas'); this.railRender(); }) : null,
      app.mode !== 'send' ? view('grey', 'Grey', app.view.grey, () => { app.view.grey = !app.view.grey; app.emit('canvas'); this.railRender(); }) : null,
      app.mode === 'light' ? view('compare', 'Before', app.view.unlit, () => { app.view.unlit = !app.view.unlit; app.emit('canvas'); this.railRender(); }) : null,
      this.canViewReference() ? h('button', {
        type: 'button', class: `tool view${this.reference.visible ? ' on' : ''}`,
        'aria-label': 'View Reference', title: 'View Reference', 'aria-controls': this.reference.el.id,
        'aria-expanded': String(this.reference.visible),
        onclick: () => this.setReferenceVisible(!this.reference.visible, true),
      }, icon('image'), h('span', { class: 'tool-l' }, 'Reference')) : null,
      view('fit', 'Fit', false, () => this.fit()),
    ].filter((n): n is HTMLButtonElement | HTMLHRElement => !!n));
  }

  private canViewReference(): boolean { return this.app.mode === 'fill' || this.app.mode === 'light'; }

  private visibleScene(): SceneContext | undefined {
    if (this.sceneOwner === this.app.project && this.canViewReference() && !this.app.view.partView) return this.sceneContext;
  }

  setSceneContext(context?: SceneContext, layers?: SceneLayers): void {
    if (this.sceneContext === context) return;
    this.sceneContext?.dispose();
    this.sceneLayers?.dispose();
    this.sceneContext = context;
    this.sceneLayers = layers;
    this.sceneOwner = context ? this.app.project ?? undefined : undefined;
    this.app.sceneContextOn = !!context;
    this.drawingPlacement = undefined;
    this.sceneInk = undefined;
    if (!context) this.sceneFill.width = this.sceneFill.height = 1;
    if (this.app.project) this.app.emit('all');
  }

  refreshSceneContext(): void { this.schedule(); }

  private get drawingZoom(): number {
    const m = this.drawingPlacement;
    return m ? this.zoom * Math.max(.0001, Math.sqrt(Math.abs(m.a * m.d - m.b * m.c))) : this.zoom;
  }

  private setReferenceVisible(visible: boolean, refocus = false): void {
    if (this.reference.visible === visible) return;
    const previous = this.stage.getBoundingClientRect();
    const centered = this.isFit(previous);
    this.workbench.classList.toggle('reference-open', visible);
    this.reference.setVisible(visible);
    const next = this.stage.getBoundingClientRect();
    if (previous.width !== next.width || previous.height !== next.height) {
      if (centered) this.fit();
      else {
        this.ox += (next.width - previous.width) / 2;
        this.oy += (next.height - previous.height) / 2;
      }
    }
    this.railRender();
    if (refocus) this.rail.querySelector<HTMLElement>('[aria-controls="reference-panel"]')?.focus();
    this.schedule();
  }

  private panelRender(): void {
    // Committing a swatch text field on blur can happen before the next button gets its click.
    if (this.swatchFieldPointer !== null && this.app.mode === 'fill') { this.swatchPanelPending = true; return; }
    this.swatchPanelPending = false;
    this.panelNeedsPausedFrame = false;
    const app = this.app;
    const compact = this.compactLayout.matches, samePanel = !compact || this.panelMode === app.mode;
    const scrollbox = compact ? this.panelContent : this.panel;
    const scroll = samePanel ? scrollbox.scrollTop : 0;
    const open = new Set(samePanel ? [...this.panelContent.querySelectorAll('details[open] > summary')].map((d) => d.textContent) : []);
    const active = document.activeElement as HTMLElement | null;
    const focus = samePanel && this.panelContent.contains(active) ? active?.dataset.swatchFocus : undefined;
    this.panelMode = app.mode;
    const controls = app.mode !== 'light' || app.light.covers ? null : app.tool === 'pen' ? this.pointControls :
      app.tool === 'corners' && app.selected ? this.curveControls(app.selected) : null;
    this.panelContent.replaceChildren(renderPanel(app, this.host, controls, (finding, spot) => this.locatePixel(finding, spot)));
    this.panelContent.querySelectorAll('details').forEach((d) => { if (open.has(d.querySelector('summary')?.textContent ?? '')) d.open = true; });
    scrollbox.scrollTop = scroll;
    if (focus) this.panelContent.querySelector<HTMLElement>(`[data-swatch-focus="${focus}"]`)?.focus({ preventScroll: true });
  }

  // ---- canvas

  private fitZoom(view: { width: number; height: number }, page: { width: number; height: number }): number {
    return Math.min(Math.max(1, view.width - 48) / page.width, Math.max(1, view.height - 48) / page.height);
  }

  private isFit(view: { width: number; height: number }): boolean {
    const p = this.visibleScene() ?? this.app.project;
    return !!p && Math.abs(this.zoom - this.fitZoom(view, p)) < .001 &&
      Math.abs(this.ox - (view.width - p.width * this.zoom) / 2) < 1 &&
      Math.abs(this.oy - (view.height - p.height * this.zoom) / 2) < 1;
  }

  private locatePixel(finding: PixelFinding, region?: PixelSpot): void {
    const spot = region ?? finding.spots[0];
    if (!spot) return;
    this.app.stop();
    this.app.setFrame(finding.frame);
    this.app.view.partView = false;
    if (finding.kind === 'light' || 'signature' in finding) this.app.view.unlit = false;
    const stage = this.stage.getBoundingClientRect();
    this.zoom = Math.min(Math.max(3, this.zoom), .8 * Math.min(stage.width / spot.width, stage.height / spot.height));
    this.ox = stage.width / 2 - (spot.x + spot.width / 2) * this.zoom;
    this.oy = stage.height / 2 - (spot.y + spot.height / 2) * this.zoom;
    this.app.emit('canvas');
    this.app.emit('panel');
  }

  fit(): void {
    const p = this.visibleScene() ?? this.app.project;
    if (!p) return;
    const r = this.stage.getBoundingClientRect();
    if (r.width < 10 || r.height < 10) return;
    this.zoom = this.fitZoom(r, p);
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
    const app = this.app, project = app.project, drag = this.shapeDrag, preview = drag?.preview;
    if (!project) return;
    const p = preview ? { ...project, shapes: project.shapes.map((s) => s === drag.shape ? preview : s) } : project;
    const dpr = window.devicePixelRatio || 1;
    const r = this.stage.getBoundingClientRect();
    const W = Math.max(1, Math.round(r.width * dpr)), H = Math.max(1, Math.round(r.height * dpr));
    if (this.canvas.width !== W || this.canvas.height !== H) { this.canvas.width = W; this.canvas.height = H; }
    const context = this.visibleScene();
    if (!!context !== this.sceneWasVisible) { this.sceneWasVisible = !!context; this.fit(); this.needFrame = true; }
    const exposure = app.ei, progress = app.mode === 'fill' ? 0 : holdProgress(p, exposure, app.frame);
    // A held exposure shares the same artwork across its timeline frames. Edits still invalidate it.
    if (this.needFrame || exposure !== this.renderedExposure || progress !== this.renderedProgress) {
      if (!context && (this.frameCanvas.width !== p.width || this.frameCanvas.height !== p.height)) this.frameCanvas = makeCanvas(p.width, p.height);
      if (context) {
        const lights = app.mode === 'light' && !app.view.unlit;
        composeFrame(p, exposure, { color: true, line: false, lights, holdProgress: progress }, this.sceneFill);
        this.sceneInk = lights ? litInkLayer(p, exposure, undefined, undefined, progress) : inkLayer(p, app.di);
        this.sceneArtRevision++;
      } else if (app.mode === 'send') {
        const choice = app.exportChoice;
        if (app.exportPreview === '2dope') previewTwoDope(p, exposure, choice, this.frameCanvas, progress);
        else composeFrame(p, exposure, { color: choice.color, line: choice.line, lights: true, only: choice.lights,
          background: app.exportPreview === 'mp4' || app.exportPreview === 'gif' ? '#fff' : undefined, holdProgress: progress }, this.frameCanvas);
      } else if (app.view.partView && (app.mode === 'check' || app.mode === 'light')) partView(p, exposure, app.part, this.frameCanvas);
      else composeFrame(p, exposure, { color: true, line: true, lights: !app.view.unlit && app.mode !== 'fill', holdProgress: progress }, this.frameCanvas);
      this.renderedExposure = exposure;
      this.renderedProgress = progress;
      this.needFrame = false;
    }
    const x = this.canvas.getContext('2d')!;
    x.setTransform(1, 0, 0, 1, 0, 0);
    x.clearRect(0, 0, W, H);
    x.setTransform(dpr * this.zoom, 0, 0, dpr * this.zoom, dpr * this.ox, dpr * this.oy);
    const pref = this.host.prefs.background, bg = /^#[0-9a-f]{6}$/i.test(pref) ? pref : BACKGROUNDS[pref] ?? null;
    const page = context ?? p;
    if (bg) { x.fillStyle = bg; x.fillRect(0, 0, page.width, page.height); } else this.checker(x, page.width, page.height);
    this.canvas.style.filter = app.mode !== 'send' && app.view.grey ? 'grayscale(1)' : '';
    if (context && this.sceneInk) {
      const frame = p.source.twoDope!.firstFrame + app.frame - 1;
      const limit = app.device.profile === 'lite' ? 960 : 1440;
      const others = this.sceneLayers?.at(frame, app.mode === 'light' && !app.view.unlit);
      const art = new Map(others?.art).set(p.source.twoDope!.layerId, { line: this.sceneInk, fill: this.sceneFill });
      const scene = context.draw(frame, art, `${this.sceneArtRevision}/${others?.key ?? ''}`, limit, app.playing);
      x.imageSmoothingEnabled = true;
      x.drawImage(scene.canvas, 0, 0, page.width, page.height);
      const matrix = new DOMMatrix(context.placement(frame));
      this.drawingPlacement = matrix;
      const invertible = Math.abs(matrix.a * matrix.d - matrix.b * matrix.c) > 1e-8;
      this.setSceneStatus(!invertible ? 'The selected layer has no visible scale on this frame.' : scene.loading ? 'Loading scene layers…' : '');
      if (invertible) {
        x.transform(matrix.a, matrix.b, matrix.c, matrix.d, matrix.e, matrix.f);
        this.drawOnion(x, p, exposure);
        this.overlay(x, p);
      }
      return;
    }
    this.drawingPlacement = undefined;
    this.setSceneStatus('');
    this.drawScene(x, p);
    x.shadowColor = 'rgba(0,0,0,.18)'; x.shadowBlur = 0;
    this.drawOnion(x, p, exposure);
    x.imageSmoothingEnabled = this.zoom < 2;
    x.drawImage(this.frameCanvas, 0, 0);
    this.overlay(x, p);
  }

  private setSceneStatus(text: string): void {
    if (this.sceneStatus.textContent !== text) this.sceneStatus.textContent = text;
    this.sceneStatus.hidden = !text;
  }

  private drawOnion(x: CanvasRenderingContext2D, p: Project, exposure: number): void {
    const app = this.app;
    if (app.mode !== 'send' && app.view.onion && exposure > 0) {
      const prev = p.exposures[exposure - 1]!.drawing;
      const tint = makeCanvas(p.width, p.height), t = tint.getContext('2d')!;
      t.drawImage(lineOf(p.drawings[prev]!), 0, 0);
      t.globalCompositeOperation = 'source-in'; t.fillStyle = '#c4523d'; t.fillRect(0, 0, p.width, p.height);
      x.globalAlpha = 0.35; x.drawImage(tint, 0, 0); x.globalAlpha = 1;
    }
  }

  private drawScene(ctx: CanvasRenderingContext2D, p: Project): void {
    const scene = this.app.view.scene && (this.app.mode === 'fill' || this.app.mode === 'light') ? p.scene : undefined;
    const asset = scene?.still?.image;
    if (asset !== this.sceneAsset) {
      this.sceneBitmap?.close(); this.sceneBitmap = undefined; this.sceneAsset = asset;
      if (asset) void readBitmap(asset).then((bitmap) => {
        if (this.sceneAsset !== asset) { bitmap.close(); return; }
        this.sceneBitmap = bitmap; this.schedule();
      }, () => { if (this.sceneAsset === asset) toast('Could not show the background still.'); });
    }
    if (scene?.color) { ctx.fillStyle = scene.color; ctx.fillRect(0, 0, p.width, p.height); }
    const bitmap = this.sceneBitmap;
    if (bitmap) {
      const scale = Math.min(p.width / bitmap.width, p.height / bitmap.height);
      const width = bitmap.width * scale, height = bitmap.height * scale;
      ctx.imageSmoothingEnabled = true;
      ctx.drawImage(bitmap, (p.width - width) / 2, (p.height - height) / 2, width, height);
    }
  }

  private checker(x: CanvasRenderingContext2D, w: number, h: number): void {
    const s = 16;
    x.fillStyle = '#ffffff'; x.fillRect(0, 0, w, h);
    x.fillStyle = '#d8d8de';
    for (let yy = 0; yy < h; yy += s) for (let xx = (yy / s) % 2 ? s : 0; xx < w; xx += s * 2) x.fillRect(xx, yy, s, s);
  }

  private overlay(x: CanvasRenderingContext2D, p: Project): void {
    const app = this.app;
    if (app.mode === 'check' && !app.playing && !app.view.partView) this.drawPixelFindings(x);
    const snap = this.host.prefs.snapToLine && app.mode === 'light' ? this.snapPreview : null;
    const lw = 1.5 / this.drawingZoom;
    x.lineWidth = lw;
    if (app.mode === 'light' && !app.playing) {
      for (const s of p.shapes.filter((q) => q.light === app.lightId)) {
        const selected = s.id === app.shape, path = shiftDuringHold(proposedLightPath(p, s, app.ei), s, app.ei, this.renderedProgress);
        if (!path.points.length) continue;
        if (selected) this.drawLightGuides(x, resolvedLightShape(p, s), path);
        traceLightPath(x, path);
        x.setLineDash([]);
        x.strokeStyle = selected ? (s.remove ? '#ff9182' : '#f2a541') : 'rgba(140,175,255,.78)';
        x.lineWidth = (selected ? 2 : 1.25) / this.drawingZoom;
        x.stroke();
        if (app.tool === 'corners' && selected) {
          const index = this.selectedPoint?.shape === s.id ? this.selectedPoint.index : -1;
          const handles = this.tangentHandles(path, index), point = path.points[index];
          if (handles && point) {
            x.beginPath(); x.moveTo(...handles[0]); x.lineTo(...point); x.lineTo(...handles[1]);
            x.strokeStyle = '#f2a541'; x.lineWidth = 1 / this.drawingZoom; x.stroke();
            handles.forEach((p) => this.drawHandle(x, p, '#ffdc96', 4));
          }
          path.points.forEach((p, i) => this.drawHandle(x, p, i === index ? '#fff0c4' : '#f2a541', i === index ? 5.5 : 4.25));
        }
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
      const atLimit = this.pen.length === Number(this.pointLimit.value);
      const path = { points: this.pen, tangents: this.penTangents };
      traceLightPath(x, path, atLimit);
      const target = snap ?? this.hover;
      if (target && !this.penHandle && !atLimit) x.lineTo(...target);
      x.stroke();
      if (this.penHandle) {
        const handles = this.tangentHandles(path, this.penHandle.index);
        if (handles) {
          x.beginPath(); x.moveTo(...handles[0]); x.lineTo(...handles[1]); x.stroke();
          handles.forEach((p) => this.drawHandle(x, p, '#ffdc96', 4));
        }
      }
      for (const [a, b] of this.pen) { x.fillStyle = '#f2a541'; x.fillRect(a - 3 / this.drawingZoom, b - 3 / this.drawingZoom, 6 / this.drawingZoom, 6 / this.drawingZoom); }
    }
    if (snap) {
      x.beginPath(); x.arc(snap[0], snap[1], 8 / this.drawingZoom, 0, Math.PI * 2);
      x.lineWidth = 4 / this.drawingZoom; x.strokeStyle = '#26242d'; x.stroke();
      x.lineWidth = 2 / this.drawingZoom; x.strokeStyle = '#68dfcf'; x.stroke();
    }
    if (this.hover && (app.tool === 'brush' || (app.tool === 'eraser' && !app.eraseWholeArea) || app.tool === 'ink') && (app.mode === 'fill' || app.mode === 'check')) {
      x.beginPath(); x.arc(this.hover[0], this.hover[1], app.brushSize / 2, 0, Math.PI * 2); x.strokeStyle = 'rgba(43,42,46,.6)'; x.lineWidth = lw; x.stroke();
    }
  }

  private drawPixelFindings(ctx: CanvasRenderingContext2D): void {
    const app = this.app, zoom = this.drawingZoom;
    ctx.save();
    for (const finding of app.pixelScan?.findings ?? []) {
      if (app.lightingDismissed(finding)) continue;
      const lighting = finding.kind === 'light' || 'signature' in finding;
      if (lighting ? finding.exposure !== app.ei || app.view.unlit : finding.drawing !== app.di) continue;
      for (const spot of finding.spots) {
        const w = spot.width + 16 / zoom, h = spot.height + 16 / zoom;
        const x = spot.x - 8 / zoom, y = spot.y - 8 / zoom;
        ctx.strokeStyle = '#201524'; ctx.lineWidth = 4 / zoom; ctx.strokeRect(x, y, w, h);
        ctx.strokeStyle = '#ffc962'; ctx.lineWidth = 2 / zoom; ctx.strokeRect(x, y, w, h);
      }
    }
    ctx.restore();
  }

  private drawHandle(x: CanvasRenderingContext2D, p: Point, color: string, radius = 4.5): void {
    x.beginPath(); x.arc(...p, radius / this.drawingZoom, 0, Math.PI * 2);
    x.fillStyle = color; x.fill();
    x.strokeStyle = '#27232a'; x.lineWidth = 1.5 / this.drawingZoom; x.stroke();
  }

  private fadeGuide(shape: Shape, path: LightPath) {
    const outline = outlinePoints(path);
    const edge = supportsDirectionalEdge(shape) && shape.directionalEdge?.on ? shape.directionalEdge : undefined;
    const angle = (edge?.angle ?? 0) * Math.PI / 180;
    const dx = Math.cos(angle) * (edge?.distance ?? 0), dy = Math.sin(angle) * (edge?.distance ?? 0);
    const extent = 2 * (edge?.softness ?? shape.soft);
    const feather = !edge && shape.pointFeather ? pointFeatherOutline(shape, path) : undefined;
    const outer = fadeOutline(feather?.points ?? outline, feather?.radii ?? extent, dx, dy);
    const east = outer.reduce((a, b) => b[0] > a[0] ? b : a);
    const handle: Point = [east[0] + Math.max(0, 11 / this.drawingZoom - extent), east[1]];
    return { outer, handle, edge, visible: !!(extent || dx || dy || feather?.radii.some(Boolean)) };
  }

  private gradientGuide(shape: Shape, path: LightPath) {
    const [left, top, right, bottom] = pathBounds(path);
    const center: Point = [(left + right) / 2, (top + bottom) / 2];
    const radius = Math.max(1, Math.hypot(right - left, bottom - top) / 2);
    const angle = (shape.gradient?.kind === 'linear' ? gradientAngle(shape.gradient) : 0) * Math.PI / 180;
    const dx = Math.cos(angle) * radius, dy = Math.sin(angle) * radius;
    const start: Point = shape.gradient?.kind === 'radial' ? [center[0], center[1] - .3 * radius] : [center[0] - dx, center[1] - dy];
    const end: Point = [center[0] + dx, center[1] + dy];
    return { center, start, end };
  }

  private drawLightGuides(x: CanvasRenderingContext2D, shape: Shape, path: LightPath): void {
    const editing = this.app.tool === 'corners';
    const fade = this.fadeGuide(shape, path);
    if (fade.visible) {
      traceLightPath(x, { points: fade.outer });
      x.lineCap = 'round';
      x.setLineDash([0.1 / this.drawingZoom, 5 / this.drawingZoom]);
      x.strokeStyle = '#252432'; x.lineWidth = 3.6 / this.drawingZoom; x.stroke();
      x.strokeStyle = '#b8ddff'; x.lineWidth = 1.8 / this.drawingZoom; x.stroke();
      x.setLineDash([]);
      x.lineCap = 'butt';
    }
    if (editing && !shape.softnessSource) this.drawHandle(x, fade.handle, '#b8ddff');
    if (editing && shape.gradient && !shape.remove) {
      const { start, end } = this.gradientGuide(shape, path);
      x.beginPath(); x.moveTo(...start); x.lineTo(...end);
      x.lineWidth = 1 / this.drawingZoom; x.strokeStyle = 'rgba(255,255,255,.8)'; x.stroke();
      this.drawHandle(x, start, this.app.light.color, 3.5);
      this.drawHandle(x, end, shape.gradient.color2, 4.5);
    }
  }

  private tangentHandles(path: LightPath, index: number): [Point, Point] | null {
    const p = path.points[index], t = path.tangents?.[index];
    if (!p || !t || (!t[0] && !t[1])) return null;
    return [[p[0] - t[0], p[1] - t[1]], [p[0] + t[0], p[1] + t[1]]];
  }

  private curveControls(shape: Shape): HTMLElement {
    const index = this.selectedPoint?.shape === shape.id ? this.selectedPoint.index : -1;
    const pose = this.app.placeNow(shape), handle = pose.tangents?.[index];
    const smooth = !!(handle && (handle[0] || handle[1]));
    const edge = resolvedLightShape(this.app.project!, shape);
    const feather = h('input', { type: 'number', min: 0, max: 60, value: shape.pointFeather?.[index] ?? edge.soft, 'aria-label': 'Point feather' });
    feather.onchange = () => {
      if (feather.value !== '') this.app.setPointFeather(shape, index, Math.min(60, Math.max(0, Number(feather.value))));
    };
    return h('section', { class: 'pnl-sec', 'aria-label': 'Shape points' },
      h('h3', {}, index < 0 ? 'Shape points' : `Point ${index + 1}`),
      index < 0 ? h('p', { class: 'muted small' }, 'Select an outline point to edit its curve.') :
        h('button', { type: 'button', class: 'btn', onclick: () => this.toggleTangent(shape, index) }, smooth ? 'Make sharp' : 'Make smooth'),
      index >= 0 && !(supportsDirectionalEdge(shape) && shape.directionalEdge?.on) ? h('div', {},
        h('label', { class: 'field' }, h('span', {}, 'Point feather (px)'), feather),
        shape.pointFeather?.[index] !== undefined ? h('button', { type: 'button', class: 'btn', onclick: () => this.app.setPointFeather(shape, index) }, 'Use shape softness') : null) : null,
      h('p', { class: 'muted small' }, 'Drag amber handles to bend the edge. Drag the blue handle to adjust the dotted fade.'));
  }

  private toggleTangent(shape: Shape, index: number): void {
    const pose = this.app.placeNow(shape), path = proposedLightPath(this.app.project!, shape, pose.at);
    if (this.tangentHandles(path, index)) {
      this.app.commitShapePose(shape, setTangent(shape, pose, index, 0, 0), 'Make point sharp');
      return;
    }
    const count = path.points.length;
    const prev = path.points[(index + count - 1) % count]!, next = path.points[(index + 1) % count]!;
    this.app.commitShapePose(shape, setTangent(shape, pose, index, (next[0] - prev[0]) / 6, (next[1] - prev[1]) / 6), 'Make point smooth');
  }

  private toDrawing(e: PointerEvent | WheelEvent): [number, number] {
    const r = this.canvas.getBoundingClientRect();
    const x = (e.clientX - r.left - this.ox) / this.zoom, y = (e.clientY - r.top - this.oy) / this.zoom;
    if (!this.drawingPlacement) return [x, y];
    const local = this.drawingPlacement.inverse().transformPoint({ x, y });
    return [local.x, local.y];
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
    c.addEventListener('pointercancel', (e) => {
      this.drag = null;
      if (this.penHandle?.pointer === e.pointerId) this.penHandle = null;
      if (this.shapeDrag?.pointer === e.pointerId) this.cancelShapeDrag();
      this.schedule();
    });
    c.addEventListener('lostpointercapture', (e) => {
      if (this.penHandle?.pointer === e.pointerId) this.penHandle = null;
      if (this.shapeDrag?.pointer === e.pointerId) this.cancelShapeDrag();
    });
    c.addEventListener('pointerleave', () => { this.hover = null; this.snapPreview = null; this.schedule(); });
    c.addEventListener('dblclick', () => this.finishPen());
    c.addEventListener('contextmenu', (e) => e.preventDefault());
  }

  private down(e: PointerEvent): void {
    const app = this.app;
    if (!app.project || this.shapeDrag) return;
    this.canvas.setPointerCapture(e.pointerId);
    const [x, y] = this.toDrawing(e);
    this.snapPreview = null;
    if (e.button === 1 || e.button === 2 || this.space || app.mode === 'open' || app.mode === 'send') {
      this.drag = { kind: 'pan', pts: [], x0: this.ox, y0: this.oy, sx: e.clientX, sy: e.clientY };
      this.canvas.style.cursor = 'grabbing';
      return;
    }
    if (e.button !== 0 || !Number.isFinite(x) || !Number.isFinite(y)) return;
    app.stop();
    const base = { pts: [[x, y]] as [number, number][], x0: x, y0: y, sx: e.clientX, sy: e.clientY };
    switch (app.tool) {
      case 'fill': if (!app.fillAt(x, y)) toast(app.fillRefused ?? 'That spot is on a line or outside the drawing.'); this.drag = { kind: 'fill', ...base }; break;
      case 'lasso': this.drag = { kind: 'lasso', ...base }; break;
      case 'eraser':
        if (app.eraseWholeArea) {
          if (!app.eraseAreaAt(x, y)) toast('Tap inside a painted area to clear it.');
        } else this.drag = { kind: 'brush', ...base };
        break;
      case 'brush': case 'ink': this.drag = { kind: 'brush', ...base }; break;
      case 'picker': { const s = app.swatchAt(x, y); if (s) { app.selectSwatch(s); toast(`Picked ${app.project.swatches.find((q) => q.id === s)?.name}`); } else toast('No colour there yet.'); break; }
      case 'edit': case 'corners': {
        const selected = app.tool === 'corners' && app.selected?.light === app.lightId ? app.selected : null;
        const radius = (e.pointerType === 'touch' ? 20 : 12) / this.drawingZoom;
        let handle = selected && this.pickShapeHandle(selected, x, y, radius);
        const s = handle ? selected : app.shapeAt(x, y);
        if (!handle && s && app.tool === 'corners') handle = this.pickShapeHandle(s, x, y, radius);
        app.shape = s?.id ?? null;
        if (s && handle?.kind === 'point') this.selectedPoint = { shape: s.id, index: handle.index };
        else if (this.selectedPoint?.shape !== s?.id) this.selectedPoint = null;
        app.emit('panel'); app.emit('timeline'); app.emit('canvas');
        if (s && (app.tool === 'edit' || handle)) {
          this.shapeDrag = { shape: s, pose: app.placeNow(s), pointer: e.pointerId, start: [x, y], handle };
          this.canvas.style.cursor = 'grabbing';
        }
        break;
      }
      case 'pen': {
        if (app.light.covers) { toast(`${app.light.name} covers all colour. Choose Shadow or another light to draw shapes.`); break; }
        const first = this.pen[0];
        if (first && this.pen.length > 2 && Math.hypot(first[0] - x, first[1] - y) * this.drawingZoom < 10) this.finishPen();
        else if (this.pen.length < Number(this.pointLimit.value)) {
          const point = this.snapPoint(x, y, e.altKey);
          const last = this.pen[this.pen.length - 1];
          if (!last || Math.hypot(last[0] - point[0], last[1] - point[1]) * this.drawingZoom >= 2) {
            this.penLight = app.lightId;
            this.pen.push(point);
            this.penTangents.push([0, 0]);
            this.penHandle = { pointer: e.pointerId, index: this.pen.length - 1, start: [x, y] };
            this.updatePoints();
          }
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
    if ((!Number.isFinite(x) || !Number.isFinite(y)) && this.drag?.kind !== 'pan') return;
    this.hover = [x, y];
    if (this.penHandle?.pointer === e.pointerId) {
      const { index, start: [px, py] } = this.penHandle;
      const dx = x - px, dy = y - py;
      const length = Math.hypot(dx, dy);
      const scale = length * this.drawingZoom >= 3 ? Math.min(1, 2000 / length) : 0;
      this.penTangents[index] = [dx * scale, dy * scale];
      this.snapPreview = null;
      this.schedule();
      return;
    }
    const shapeDrag = this.shapeDrag;
    if (shapeDrag) {
      if (shapeDrag.pointer !== e.pointerId) return;
      const change = this.dragChange(shapeDrag, x, y, e.altKey);
      if (change) {
        const preview = { ...shapeDrag.shape, keys: [...shapeDrag.shape.keys] };
        if ('pose' in change) setKey(preview, change.pose);
        else if ('edge' in change) preview.directionalEdge = change.edge;
        else if ('gradient' in change) preview.gradient = change.gradient;
        else preview.soft = change.softness;
        shapeDrag.preview = preview;
      } else shapeDrag.preview = undefined;
      this.needFrame = true;
      this.schedule();
      return;
    }
    const d = this.drag;
    if (!d) {
      const app = this.app;
      const placing = app.mode === 'light' && app.tool === 'pen' && !app.light.covers &&
        this.pen.length < Number(this.pointLimit.value);
      if (placing) this.snapPoint(x, y, e.altKey);
      if (placing || this.pen.length || app.tool === 'brush' || app.tool === 'eraser' || app.tool === 'ink') this.schedule();
      return;
    }
    if (d.kind === 'pan') { this.ox = d.x0 + e.clientX - d.sx; this.oy = d.y0 + e.clientY - d.sy; this.schedule(); return; }
    const last = d.pts[d.pts.length - 1]!;
    if (Math.hypot(last[0] - x, last[1] - y) * this.drawingZoom < 2) return;
    d.pts.push([x, y]);
    if (d.kind === 'fill') this.app.fillAt(x, y, true);
    this.schedule();
  }

  private up(e: PointerEvent): void {
    if (this.penHandle?.pointer === e.pointerId) { this.penHandle = null; this.schedule(); return; }
    const shapeDrag = this.shapeDrag;
    if (shapeDrag) {
      if (shapeDrag.pointer !== e.pointerId) return;
      const [x, y] = this.toDrawing(e);
      const change = Number.isFinite(x) && Number.isFinite(y) ? this.dragChange(shapeDrag, x, y, e.altKey) : null;
      this.cancelShapeDrag();
      if (!change) return;
      if ('pose' in change) this.app.commitShapePose(shapeDrag.shape, change.pose, change.label);
      else if ('edge' in change) { this.app.commitDirectionalEdge(shapeDrag.shape, change.edge); this.app.emit('panel'); }
      else if ('gradient' in change) this.app.commitShapeGradient(shapeDrag.shape, change.gradient);
      else this.app.commitSoftness(shapeDrag.shape, change.softness);
      return;
    }
    const d = this.drag, app = this.app;
    this.drag = null;
    this.canvas.style.cursor = '';
    if (!d) return;
    const [x, y] = this.toDrawing(e);
    if (d.kind === 'lasso' && d.pts.length > 2) app.lassoFill(d.pts, e.altKey || app.lassoErase, app.lassoErase && !e.altKey);
    if (d.kind === 'brush') app.brush(d.pts, app.tool === 'eraser' || (app.tool === 'ink' && e.altKey), app.tool === 'ink');
    if (d.kind === 'circle') { const r = Math.hypot(x - d.x0, y - d.y0); if (r * this.drawingZoom > 4) app.circleShape(d.x0, d.y0, r); }
    if (d.kind === 'square' && Math.abs(x - d.x0) * this.drawingZoom > 4 && Math.abs(y - d.y0) * this.drawingZoom > 4) app.squareShape(d.x0, d.y0, x, y);
    this.schedule();
  }

  private snapPoint(x: number, y: number, bypass: boolean): [number, number] {
    const line = this.app.project?.drawings[this.app.di]?.line;
    this.snapPreview = !bypass && this.host.prefs.snapToLine && line
      ? nearestInk(line, x, y, Math.min(SNAP_IMAGE_RADIUS, SNAP_SCREEN_RADIUS / this.drawingZoom))
      : null;
    return this.snapPreview ?? [x, y];
  }

  private pickShapeHandle(shape: Shape, x: number, y: number, radius: number): ShapeHandle | null {
    const path = shiftDuringHold(proposedLightPath(this.app.project!, shape, this.app.ei), shape, this.app.ei, this.renderedProgress);
    if (!path.points.length) return null;
    const near = (p: Point) => Math.hypot(p[0] - x, p[1] - y);
    const index = this.selectedPoint?.shape === shape.id ? this.selectedPoint.index : -1;
    const handles = this.tangentHandles(path, index), center = path.points[index];
    if (handles && center) {
      const side = nearestCorner(handles, x, y, radius * .75);
      if (side !== null && near(handles[side]!) < near(center)) {
        return { kind: 'tangent', index, point: center, side: side ? 1 : -1 };
      }
    }
    const anchor = nearestCorner(path.points, x, y, radius);
    if (anchor !== null && near(path.points[anchor]!) <= radius * .55) return { kind: 'point', index: anchor, point: path.points[anchor]! };
    const appearance = resolvedLightShape(this.app.project!, shape), fade = this.fadeGuide(appearance, path);
    if (shape.gradient?.kind === 'linear' && !shape.remove && !(shape.angleSource && !fade.edge)) {
      const guide = this.gradientGuide(appearance, path);
      if (near(guide.end) < Math.min(radius, near(fade.handle))) return { kind: 'gradient', center: guide.center };
    }
    if (!shape.softnessSource && near(fade.handle) < radius) return { kind: 'fade', edge: fade.edge };
    return anchor === null ? null : { kind: 'point', index: anchor, point: path.points[anchor]! };
  }

  private dragChange(drag: ShapeDrag, x: number, y: number, bypassSnap: boolean): ShapeChange | null {
    const dx = x - drag.start[0], dy = y - drag.start[1];
    if (Math.hypot(dx, dy) * this.drawingZoom < 2) {
      this.snapPreview = null;
      return null;
    }
    const handle = drag.handle;
    if (!handle) return { pose: { ...drag.pose, dx: drag.pose.dx + dx, dy: drag.pose.dy + dy }, label: 'Move shape' };
    if (handle.kind === 'fade') {
      const prior = handle.edge?.softness ?? drag.shape.soft;
      const softness = Math.round(Math.max(0, Math.min(60, prior + dx / 2)));
      if (softness === prior) return null;
      return handle.edge ? { edge: { ...handle.edge, softness } } : { softness };
    }
    if (handle.kind === 'gradient') {
      const gradient = drag.shape.gradient;
      if (!gradient) return null;
      const [cx, cy] = handle.center;
      const angle = (Math.round(Math.atan2(y - cy, x - cx) * 180 / Math.PI) + 360) % 360;
      return angle === gradient.angle ? null : { gradient: { ...gradient, angle } };
    }
    const [cx, cy] = handle.point;
    if (handle.kind === 'tangent') {
      const side = handle.side ?? 1;
      return { pose: setTangent(drag.shape, drag.pose, handle.index, (x - cx) * side, (y - cy) * side), label: 'Adjust curve' };
    }
    const [tx, ty] = this.snapPoint(cx + dx, cy + dy, bypassSnap);
    if (Math.hypot(tx - cx, ty - cy) < 1e-6) return null;
    return { pose: moveCorner(drag.shape, drag.pose, handle.index, tx - cx, ty - cy), label: 'Move point' };
  }

  private cancelShapeDrag(): void {
    this.shapeDrag = null;
    this.snapPreview = null;
    this.canvas.style.cursor = this.space ? 'grab' : '';
    this.needFrame = true;
    this.schedule();
  }

  private finishPen(): void {
    if (this.pen.length < 3) return;
    const points = this.pen, tangents = this.penTangents;
    this.clearPoints();
    if (this.app.addShape(points, tangents)) this.app.setTool('corners');
  }

  private clearPoints(): void {
    this.pen = [];
    this.penTangents = [];
    this.penHandle = null;
    this.penLight = null;
    this.snapPreview = null;
    this.updatePoints();
  }

  private undoPoint(): void {
    this.pen.pop();
    this.penTangents.pop();
    if (!this.pen.length) this.penLight = null;
    this.updatePoints();
  }

  private updatePoints(): void {
    const count = this.pen.length, limit = Number(this.pointLimit.value);
    this.pointCount.textContent = count === 0 ? 'Tap for a corner or drag a point to curve the edge.'
      : count === limit ? `${count} of ${limit} points. Ready to finish.` : `${count} of ${limit} points.`;
    this.finishPoints.disabled = count < 3;
    this.removePoint.disabled = count === 0;
    if (count === limit) this.snapPreview = null;
    for (const option of this.pointLimit.options) option.disabled = Number(option.value) < count;
    this.schedule();
  }

  // ---- keyboard

  private setHand(on: boolean): void {
    this.space = on;
    this.handFor = on ? { tool: this.app.tool, mode: this.app.mode } : null;
    this.canvas.style.cursor = on ? 'grab' : '';
  }

  key(e: KeyboardEvent): boolean {
    const app = this.app;
    const t = e.target as HTMLElement;
    if (e.key === 'Escape' && this.mobileSettingsOpen) { this.setMobileSettings(false); return true; }
    if ((e.key === ' ' || e.key === 'Enter') && t?.closest?.('button, summary, input, select, textarea, a[href]')) return false;
    if (e.key.startsWith('Arrow') && t?.matches('input[type="range"][data-swatch-focus]')) return false;
    if (t && (t.tagName === 'INPUT' && !['checkbox', 'range', 'radio'].includes((t as HTMLInputElement).type) || t.tagName === 'SELECT' || t.tagName === 'TEXTAREA')) return false;
    const k = e.key.toLowerCase(), mod = e.ctrlKey || e.metaKey;
    if (mod && k === 'z') { const l = e.shiftKey ? app.redo() : app.undo(); if (l) toast(`${e.shiftKey ? 'Redid' : 'Undid'} ${l}`); return true; }
    if (mod && k === 'y') { const l = app.redo(); if (l) toast(`Redid ${l}`); return true; }
    if (mod && k === 's') { this.host.save(); return true; }
    if (mod) return false;
    if (e.key === ' ') { if (!e.repeat) app.play(); return true; }
    if (k === 'h') { this.setHand(!this.space); toast(this.space ? 'Hand: drag to move the view. Press H again, or pick a tool, to stop.' : 'Hand off.'); return true; }
    if (k === ',' ) { app.stepDrawing(-1); return true; }
    if (k === '.') { app.stepDrawing(1); return true; }
    if (e.key === 'ArrowLeft') { app.step(-1); return true; }
    if (e.key === 'ArrowRight') { app.step(1); return true; }
    if (e.key === 'Enter' && this.pen.length && t.tagName !== 'BUTTON') { this.finishPen(); return true; }
    if (e.key === 'Escape') {
      if (this.shapeDrag) { this.cancelShapeDrag(); return true; }
      if (this.pen.length) { this.clearPoints(); return true; }
      return false;
    }
    if (e.key === 'Backspace' && this.pen.length) { this.undoPoint(); return true; }
    if ((e.key === 'Delete' || e.key === 'Backspace') && app.selected) { app.deleteShape(); return true; }
    if (/^[1-9]$/.test(k) && (app.mode === 'fill' || app.mode === 'check')) {
      const s = app.project?.swatches[Number(k) - 1];
      if (s) app.selectSwatch(s.id);
      return true;
    }
    const tool = (Object.keys(TOOL_INFO) as Tool[]).find((q) => TOOL_INFO[q].key.toLowerCase() === k);
    if (tool && MODE_TOOLS[app.mode].includes(tool)) { this.setHand(false); app.setTool(tool); return true; }
    if (k === 'k' && app.mode === 'light') { toast(app.toggleKey()); return true; }
    if (k === 'o') { app.view.onion = !app.view.onion; app.emit('canvas'); this.railRender(); return true; }
    if (k === 'g') { app.view.grey = !app.view.grey; app.emit('canvas'); this.railRender(); return true; }
    if (k === 'u' && app.mode === 'light') { app.view.unlit = !app.view.unlit; app.emit('canvas'); this.railRender(); return true; }
    if (k === '0') { this.fit(); return true; }
    if (k === '?') { this.host.tour(); return true; }
    return false;
  }
}

function nearestCorner(points: readonly Point[], x: number, y: number, radius: number): number | null {
  let best: number | null = null;
  let distance = radius;
  for (const [i, [px, py]] of points.entries()) {
    const d = Math.hypot(px - x, py - y);
    if (d < distance) { best = i; distance = d; }
  }
  return best;
}

function swColor(app: App): string {
  return app.project?.swatches.find((s) => s.id === app.swatch)?.color ?? '#000';
}
