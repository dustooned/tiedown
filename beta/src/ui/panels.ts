/**
 * The side panel: what you can set in the current mode, in plain words, with a short "how" card
 * at the bottom that teaches the step. Everything advanced sits under a "More" fold.
 */
import { fillCandidateBounds, gradientAngle, hasShapeAngle, holdsLocked, lineStyleOf, resolvedLightShape, supportsDirectionalEdge, swatchName, type DirectionalEdge, type FillCandidate, type Gradient, type LightId, type ShadowSuggestion, type Shape, type Swatch } from '../core/project';
import { canCarryShadow, shadowSuggestionApplies } from '../core/shadow-transfer';
import { naturalCompare } from '../core/sequence';
import { exportPngLayers, exportPngSequence, download } from '../io/exportpng';
import { exportMp4 } from '../io/video';
import { checkPreview, compareShadow, makeCanvas } from '../render/render';
import type { App, FillFinding, Mode, PixelFinding } from './app';
import { art, type ArtName } from './art';
import { ask, busy } from './dialog';
import { h, toast } from './dom';
import { icon, type IconName } from './icons';
import { reviewLighting, type LocateFinding } from './lighting-review';
import { readBitmap } from './reference';
import type { Prefs } from './prefs';
import { exportStandaloneTwoDope } from '../io/twodope-export';

export interface PanelHost {
  open(): void;
  openAnotherLayer(): void;
  refreshSource(): void;
  toggleSceneContext?(): void;
  switchLayer?(): void;
  sample(): void;
  save(): void;
  sendToTwoDope(): void;
  sendProjectToTwoDope?(): void;
  updateReturnedShot(): void;
  prefs: Prefs;
  setPrefs(p: Partial<Prefs>): void;
}

export const HINTS: Record<Mode, { art: ArtName; title: string; text: string }> = {
  open: { art: 'openStep', title: 'Your lines stay yours', text: 'TieDown puts colour and light under and over your line art. It never redraws, cleans or moves a line.' },
  fill: { art: 'fillStep', title: 'Fill right up under the line', text: 'Click inside a shape. The colour slides a little under the line, so no white edge is left between line and colour.' },
  check: { art: 'checkStep', title: 'Play it, then look closer', text: 'Scan for small spots, then play the shot to check for flicker.' },
  light: { art: 'lightStep', title: 'Light first, shadow second', text: 'Choose a light, pick the part it falls on, then draw where it lands. It stays inside that part, even across the line.' },
  send: { art: 'sendStep', title: 'Every layer on its own', text: 'Line, colour and each light come out as separate picture sequences with matching numbers, ready for your editor.' },
};

/** A small icon beside each panel heading so students can find a section at a glance. */
const SECTION_ICONS: Record<string, IconName> = {
  'This shot': 'frames', 'Timing': 'clock', 'Start over': 'restart', 'Swatches': 'palette', 'Line colour': 'pen',
  'Next drawings': 'wand', 'Tools': 'tools', 'This drawing': 'image', 'Ways to look': 'eye', 'Shot checks': 'list',
  'Lights': 'light', 'Compare': 'compare', 'Behind the drawing': 'scene', 'Send preview': 'eye', 'Layers to export': 'layers',
  'Frames': 'frames', 'Export': 'send', '2Dope': 'open', 'Share TieDown': 'link',
  'Customize workspace': 'customize', 'Edit matte': 'matte', 'Light appearance': 'sparkle', 'Light texture': 'gradient',
  'More export formats': 'more', 'More fill settings': 'customize', 'More lights': 'light', 'Move during this hold': 'track',
  'Scene background': 'scene', 'Shadow tones and fill': 'shadow', 'Shape clipping and links': 'part', 'This drawing only': 'image',
};
const heading = (title: string) => {
  const name = SECTION_ICONS[title];
  return name ? [icon(name, 'icon sec-icon'), h('span', {}, title)] : [title];
};
const section = (title: string, ...kids: (Node | null | false)[]) => h('section', { class: 'pnl-sec' }, h('h3', {}, ...heading(title)), ...kids);
const fold = (title: string, ...kids: (Node | null | false)[]) => h('details', { class: 'pnl-fold' }, h('summary', {}, ...heading(title)), ...kids);
/** A large export choice: icon, format name and what it is for. */
const tile = (name: string, note: string, ic: IconName, fn: () => void, primary = false) =>
  h('button', { type: 'button', class: `export-tile${primary ? ' primary' : ''}`, onclick: fn },
    h('span', { class: 'tile-icon' }, icon(ic)), h('span', { class: 'tile-text' }, h('b', {}, name), h('small', {}, note)));
const btn = (label: string, fn: () => void, ic?: IconName, cls = 'btn') => h('button', { type: 'button', class: cls, onclick: fn }, ic ? icon(ic) : null, label);

function slider(label: string, value: number, min: number, max: number, onInput: (v: number) => void, unit = '', onDone?: () => void): HTMLElement {
  const out = h('output', {}, `${value}${unit}`);
  const input = h('input', { type: 'range', min, max, value, 'aria-label': label });
  input.addEventListener('input', () => { out.textContent = `${input.value}${unit}`; onInput(Number(input.value)); });
  if (onDone) input.addEventListener('change', onDone);
  return h('label', { class: 'slider' }, h('span', {}, label), out, input);
}

function toggle(label: string, on: boolean, fn: (v: boolean) => void, help?: string): HTMLElement {
  const box = h('input', { type: 'checkbox' }) as HTMLInputElement;
  box.checked = on;
  box.addEventListener('change', () => fn(box.checked));
  return h('label', { class: 'toggle', title: help ?? null }, box, h('span', {}, label));
}

function brushSizeControl(app: App): HTMLElement | null {
  return app.tool === 'brush' || (app.tool === 'eraser' && !app.eraseWholeArea) || app.tool === 'ink' ?
    slider('Brush size', app.brushSize, 1, 80, (v) => { app.brushSize = v; }, ' px') : null;
}

/** What shows behind the drawing while you work: never part of the picture or its exports. */
const BACKDROPS = [['paper', 'Paper', '#f7f2e8'], ['white', 'White', '#ffffff'], ['grey', 'Grey', '#8d8a85'],
  ['dark', 'Dark', '#2b2a2e'], ['black', 'Black', '#000000'], ['none', 'Transparent', '']] as const;
function backdropControls(host: PanelHost): HTMLElement {
  const now = host.prefs.background, custom = now.startsWith('#');
  const pick = h('input', { type: 'color', value: custom ? now : '#6a8caf', 'aria-label': 'Custom background colour' }) as HTMLInputElement;
  // Apply on close: the whole workspace redraws on a preference change, which would shut the picker.
  pick.addEventListener('change', () => host.setPrefs({ background: pick.value }));
  const chip = (id: string, label: string, color: string) =>
    h('button', { type: 'button', class: `chip bg-chip${now === id ? ' on' : ''}`, 'aria-pressed': String(now === id), title: `${label} background`, onclick: () => host.setPrefs({ background: id }) },
      h('span', { class: `bg-swatch${color ? '' : ' checker'}`, style: color ? `background:${color}` : null }), label);
  return h('div', { class: 'bg-pick' },
    h('div', { class: 'muted small' }, 'Background while you work'),
    h('div', { class: 'chips' }, ...BACKDROPS.map(([id, label, color]) => chip(id, label, color)),
      h('label', { class: `chip bg-chip${custom ? ' on' : ''}`, title: 'Custom background colour' },
        h('span', { class: 'bg-swatch', style: `background:${pick.value}` }), 'Custom', pick)));
}

function sceneControls(app: App, host: PanelHost): HTMLElement {
  const p = app.project!;
  const picker = h('input', { type: 'file', accept: 'image/png,image/jpeg,image/webp', hidden: true, 'aria-label': 'Background still' });
  picker.onchange = async () => {
    const image = picker.files?.[0];
    if (!image) return;
    try {
      (await readBitmap(image)).close();
      if (app.project === p) app.setSceneStill({ image, name: image.name });
    } catch (error) { toast((error as Error).message); }
  };
  return fold('Scene background',
    p.source.twoDope?.archiveKey && host.toggleSceneContext ?
      toggle('Show live 2Dope scene', app.sceneContextOn, host.toggleSceneContext) : null,
    p.scene ? toggle('Show background', app.view.scene, (value) => { app.view.scene = value; app.emit('canvas'); }) : null,
    picker, h('div', { class: 'row' }, btn(p.scene?.still ? 'Replace still' : 'Choose still', () => picker.click(), 'image'),
      p.scene?.still ? btn('Remove still', () => app.setSceneStill(), 'trash') : null));
}

export function renderPanel(app: App, host: PanelHost, pointControls: HTMLElement | null, locatePixel: LocateFinding): HTMLElement {
  const body = h('div', { class: 'pnl-body' });
  switch (app.mode) {
    case 'open': body.append(...openPanel(app, host)); break;
    case 'fill': body.append(...fillPanel(app, host)); break;
    case 'check': body.append(...checkPanel(app, locatePixel)); break;
    case 'light': body.append(...lightPanel(app, host, pointControls)); break;
    case 'send': body.append(...sendPanel(app, host)); break;
  }
  const hint = HINTS[app.mode];
  if (host.prefs.hints) body.append(h('aside', { class: 'hint-card' }, art(hint.art, 'hint-art'), h('div', {}, h('h4', {}, hint.title), h('p', {}, hint.text))));
  return body;
}

// ---- Open

function openPanel(app: App, host: PanelHost): Node[] {
  const p = app.project!;
  const ei = app.ei, e = p.exposures[ei]!;
  const drawings = p.drawings.length;
  return [
    section('This shot',
      h('dl', { class: 'facts' },
        h('dt', {}, 'Size'), h('dd', {}, `${p.width} × ${p.height}`),
        h('dt', {}, 'Speed'), h('dd', {}, `${p.fps} frames a second`),
        h('dt', {}, 'Length'), h('dd', {}, `${app.frames} frames, ${drawings} drawing${drawings === 1 ? '' : 's'}`),
        h('dt', {}, 'From'), h('dd', {}, p.source.name)),
      p.source.note ? h('p', { class: 'note' }, icon('warn', 'mini'), p.source.note) : null,
    ),
    section('Timing',
      h('p', { class: 'muted' }, `Drawing ${e.drawing + 1} is held for ${e.length} frame${e.length > 1 ? 's' : ''}.`),
      holdsLocked(p) ? h('p', { class: 'muted small' }, '2Dope timing is locked. Change holds in 2Dope.') : h('div', { class: 'stepper' },
        btn('Shorter', () => app.setHold(ei, e.length - 1), 'minus'),
        h('b', {}, String(e.length)),
        btn('Longer', () => app.setHold(ei, e.length + 1), 'plus')),
      !holdsLocked(p) && h('p', { class: 'muted small' }, 'Repeated pictures were already joined into holds, so each drawing is coloured once.'),
    ),
    section('Behind the drawing', backdropControls(host)),
    section('Start over', h('div', { class: 'row' }, btn('Open another', host.open, 'open'), btn('Sample', host.sample, 'image')),
      p.source.twoDope ? h('div', { class: 'row' }, btn('Open another 2Dope layer', host.openAnotherLayer, 'open'),
        btn('Refresh source', host.refreshSource, 'open')) : null),
    fold('Customize workspace', toggle('Settings on the left', host.prefs.panelLeft, (panelLeft) => host.setPrefs({ panelLeft })),
      toggle('Tool labels in Simple and Classic', host.prefs.labels, (labels) => host.setPrefs({ labels })),
      toggle('Step tips', host.prefs.hints, (hints) => host.setPrefs({ hints }))),
    h('p', { class: 'muted small' }, `This computer: ${app.device.profile === 'lite' ? 'Lite' : 'Full'} (${app.device.reason}).`),
  ];
}

// ---- Fill

const NEW_SWATCH_COLOURS = ['#9fd4c9', '#efad83', '#9cb8ee', '#e9cc7d', '#c7a6df', '#ec9ba6'];

export function swatchChipFill({ color, grad }: Pick<Swatch, 'color' | 'grad'>): string {
  if (!grad) return color;
  return grad.kind === 'radial' ? `radial-gradient(circle at 50% 35%, ${color}, ${grad.color2})`
    : `linear-gradient(${gradientAngle(grad) + 90}deg, ${color}, ${grad.color2})`;
}

function swatchPanel(app: App): HTMLElement {
  const p = app.project!;
  const add = () => {
    const color = NEW_SWATCH_COLOURS.find((c) => !p.swatches.some((s) => s.color.toLowerCase() === c)) ?? NEW_SWATCH_COLOURS[0]!;
    if (!app.addSwatch(color)) toast('This palette is full.');
  };
  const list = h('div', { class: 'swatches', role: 'group', 'aria-label': 'Swatches' }, ...p.swatches.map((s, i) => {
    const on = s.id === app.swatch;
    const chip = h('span', { class: 'swatch-chip' }, on ? icon('ok', 'icon swatch-picked') : null);
    chip.style.background = swatchChipFill(s);
    return h('button', { type: 'button', class: 'swatch-tile', 'aria-pressed': String(on),
      title: i < 9 ? `${s.name} (${i + 1})` : s.name, 'data-swatch-focus': `swatch-${s.id}`,
      'aria-keyshortcuts': i < 9 ? String(i + 1) : null, onclick: () => app.selectSwatch(s.id) },
      chip, h('span', { class: 'swatch-label' }, s.name));
  }), h('button', { type: 'button', class: 'swatch-tile swatch-add', 'data-swatch-focus': 'add',
    'aria-label': 'Add swatch', onclick: add }, h('span', { class: 'swatch-chip' }, icon('plus')), h('span', { class: 'swatch-label' }, 'Add')));
  const selected = p.swatches.find((s) => s.id === app.swatch);
  if (!selected) return section('Swatches', list);

  const preview = (color: string) => {
    app.editSwatch(selected.id, { color }, false);
    const chip = list.querySelector<HTMLElement>('.swatch-tile[aria-pressed="true"] .swatch-chip');
    if (chip) chip.style.background = swatchChipFill(selected);
  };
  const tools = h('div', { class: 'swatch-tools' },
    h('label', { class: 'btn swatch-colour' }, icon('picker'), 'Colour',
      swatchColour(selected.color, `${selected.name} colour`, 'colour', (color) => app.editSwatch(selected.id, { color }), preview)),
    h('button', { type: 'button', class: 'btn swatch-remove', 'data-swatch-focus': 'remove', 'aria-label': `Remove ${selected.name}`,
      onclick: () => { const message = app.removeSwatch(selected.id); toast(message ?? `Removed ${selected.name}. Undo to restore it.`); } }, icon('trash'), 'Remove'));
  return section('Swatches', list, tools, swatchOptions(app, selected));
}

function swatchColour(value: string, label: string, focus: string, update: (value: string) => void, preview?: (value: string) => void): HTMLInputElement {
  const input = h('input', { type: 'color', value, 'aria-label': label, 'data-swatch-focus': focus });
  if (preview) input.addEventListener('input', () => preview(input.value));
  input.addEventListener('change', () => { preview?.(value); if (input.value !== value) update(input.value); });
  return input;
}

function swatchOptions(app: App, swatch: Swatch): HTMLElement {
  const { id, name, color, grad } = swatch;
  const edit = (change: Partial<Pick<Swatch, 'name' | 'color' | 'grad'>>) => app.editSwatch(id, change);
  const textField = (label: string, value: string, focus: string, width: number, update: (input: HTMLInputElement) => void) => {
    const input = h('input', { type: 'text', value, maxlength: width, 'data-swatch-focus': focus, spellcheck: 'false' });
    input.addEventListener('change', () => update(input));
    input.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); update(input); } });
    return h('label', { class: 'field' }, label, input);
  };
  const options = h('details', { class: 'swatch-options' }, h('summary', {}, icon('more'), 'Swatch options'),
    h('div', { class: 'swatch-fields' },
      textField('Name', name, 'name', 100, (input) => {
        const next = input.value.trim() || name;
        if (next !== name) edit({ name: next });
        else input.value = name;
      }),
      textField('Hex', color.toUpperCase(), 'hex', 7, (input) => {
        const hex = input.value.trim().replace(/^#/, '').toLowerCase();
        if (!/^[\da-f]{6}$/.test(hex)) { input.value = color.toUpperCase(); toast('Enter a six-digit hex colour, such as #9FD4C9.'); }
        else if (`#${hex}` !== color) edit({ color: `#${hex}` });
      })),
    h('div', { class: 'row swatch-option-actions' },
      h('button', { type: 'button', class: 'btn', 'aria-pressed': String(!!grad), 'data-swatch-focus': 'gradient',
        onclick: () => edit({ grad: grad ? null : { kind: 'linear', color2: shade(swatch.color), angle: 90 } }) }, icon('gradient'), 'Gradient'),
      h('button', { type: 'button', class: 'btn', 'data-swatch-focus': 'duplicate', onclick: () => {
        if (!app.duplicateSwatch(id)) toast('This palette is full.');
      } }, icon('copy'), 'Duplicate')));
  if (!grad) return options;
  const gradientSettings = h('div', { class: 'swatch-gradient' },
    h('label', { class: 'field' }, 'Second colour', swatchColour(grad.color2, 'Second colour', 'colour2', (color2) => edit({ grad: { ...grad, color2 } }))),
    h('label', { class: 'field' }, 'Shape', h('select', { 'data-swatch-focus': 'gradient-shape', onchange: (e: Event) => {
      edit({ grad: { ...grad, kind: (e.target as HTMLSelectElement).value === 'radial' ? 'radial' : 'linear' } });
    } }, h('option', { value: 'linear', selected: grad.kind === 'linear' }, 'Straight'), h('option', { value: 'radial', selected: grad.kind === 'radial' }, 'Round'))));
  options.append(gradientSettings);
  if (grad.kind === 'linear') {
    const angle = slider('Angle', grad.angle, 0, 360, (v) => app.editSwatch(id, { grad: { ...grad, angle: v } }, false), '°', () => {
      const value = Number(angle.querySelector('input')!.value);
      app.editSwatch(id, { grad }, false);
      edit({ grad: { ...grad, angle: value } });
    });
    angle.querySelector('input')!.dataset.swatchFocus = 'angle';
    options.append(angle);
  }
  return options;
}

function fillPanel(app: App, host: PanelHost): Node[] {
  const seeds = app.activeFillSeeds(app.di).length, drawingLook = drawingSwatchControls(app);
  return [
    swatchPanel(app),
    ...(drawingLook ? [drawingLook, matteControls(app)] : []),
    inkControls(app),
    sceneControls(app, host),
    section('Next drawings',
      h('p', { class: 'muted' }, seeds ? `${seeds} fill${seeds > 1 ? 's' : ''} on this drawing can be repeated on the drawings after it.` : 'Fill this drawing first, then repeat it on the rest.'),
      btn('Repeat fills on later drawings', () => {
        const r = app.carryFills();
        if (!r.processed) { toast(seeds ? 'No later drawings to repeat on.' : 'Use Fill on this drawing first.'); return; }
        toast(`Checked ${r.processed} later drawing${r.processed === 1 ? '' : 's'}. ${r.flagged ? `${r.flagged} ready to review in Check.` : 'Nothing flagged.'}`, 4500);
      }, 'wand', 'btn primary wide'),
      h('p', { class: 'muted small' }, 'Repeat keeps hand edits, erasures, and approved drawings.')),
    section('Tools',
      toggle('Keep fills off the background', app.fillInside, (on) => app.setFillInside(on),
        'Fill refuses the open space around the drawing, so a stray click cannot colour the background.'),
      backdropControls(host),
      brushSizeControl(app),
      h('ul', { class: 'keys' },
        h('li', {}, h('kbd', {}, 'F'), ' Fill: click a shape, or drag across several'),
        h('li', {}, h('kbd', {}, 'L'), ' Lasso: draw round an area. Hold Alt to clear'),
        h('li', {}, h('kbd', {}, 'B'), ' Brush for touch-ups. Use ', h('kbd', {}, 'E'), ' Eraser in Brush or Whole area mode.'),
        h('li', {}, h('kbd', {}, 'I'), ' Pick: take the swatch under the cursor'))),
    fold('More fill settings',
      slider('Close gaps up to', app.fillOpts.gap, 0, 16, (v) => app.setFillOptions({ gap: v }), ' px'),
      slider('Go under the line by', app.fillOpts.under, 0, 6, (v) => app.setFillOptions({ under: v }), ' px'),
      slider('Line strength that stops fill', app.fillOpts.threshold, 4, 200, (v) => app.setFillOptions({ threshold: v })),
      h('p', { class: 'muted small' }, 'Raise "close gaps" if colour leaks through a small break in the line. TieDown closes it for the fill only; your line is not changed.')),
  ];
}

function matteControls(app: App): HTMLElement {
  const p = app.project!, d = p.drawings[app.di]!;
  const amount = h('input', { type: 'number', value: d.matteFeather?.[app.swatch] ?? 0, min: 0, max: 8, 'aria-label': 'Matte feather' });
  amount.onchange = () => { if (amount.value !== '') app.setMatteFeather(Number(amount.value)); };
  return fold('Edit matte', h('p', { class: 'muted small' }, `${swatchName(p, app.swatch)} on drawing ${app.di + 1}${app.tool === 'lasso' && app.lassoErase ? ' · Subtract' : ''}`),
    h('div', { class: 'row' }, btn('Add with lasso', () => app.setTool('lasso'), 'plus'),
      btn('Subtract with lasso', () => app.setTool('lasso', true), 'minus')),
    h('div', { class: 'row' }, btn('Grow 1 px', () => app.resizeMatte(true), 'plus'), btn('Shrink 1 px', () => app.resizeMatte(false), 'minus')),
    h('label', { class: 'field' }, h('span', {}, 'Feather inward (px)'), amount));
}

function drawingSwatchControls(app: App): HTMLElement | null {
  const p = app.project!, di = app.di, swatch = p.swatches.find((s) => s.id === app.swatch);
  if (!swatch) return null;
  const local = p.drawings[di]!.paintLooks?.[swatch.id];
  const set = (look?: { color: string; grad: Gradient | null }) => app.setDrawingLook(di, swatch.id, look);
  const enable = toggle(`${swatch.name} on drawing ${di + 1}`, !!local, (on) => set(on ? { color: swatch.color, grad: swatch.grad } : undefined));
  if (!local) return fold('This drawing only', enable);
  const color = h('input', { type: 'color', value: local.color, 'aria-label': 'Drawing colour' });
  color.onchange = () => set({ ...local, color: color.value });
  const grad = local.grad;
  const end = h('input', { type: 'color', value: grad?.color2, 'aria-label': 'Drawing gradient end' });
  const angle = h('input', { type: 'number', value: grad?.angle, min: 0, max: 359, 'aria-label': 'Drawing gradient angle' });
  if (grad) {
    end.onchange = () => set({ ...local, grad: { ...grad, color2: end.value } });
    angle.onchange = () => { if (angle.value !== '') set({ ...local, grad: { ...grad, angle: Math.min(359, Math.max(0, Number(angle.value))) } }); };
  }
  return fold('This drawing only', enable, h('label', { class: 'field' }, h('span', {}, 'Drawing colour'), color),
    toggle('Drawing gradient', !!grad, (on) => set({ ...local, grad: on ? { kind: 'linear', color2: shade(local.color), angle: 90 } : null })),
    grad ? h('div', { class: 'sw-grad' }, h('span', {}, 'to'), end,
      h('select', { 'aria-label': 'Drawing gradient shape', onchange: (event: Event) => {
        const kind = (event.target as HTMLSelectElement).value === 'radial' ? 'radial' : 'linear';
        set({ ...local, grad: { ...grad, kind } });
      } }, h('option', { value: 'linear', selected: grad.kind === 'linear' }, 'Straight'),
      h('option', { value: 'radial', selected: grad.kind === 'radial' }, 'Round')),
      grad.kind === 'linear' ? angle : null) : null);
}

function inkControls(app: App): HTMLElement {
  const p = app.project!, part = app.inkPart, color = p.inkColors?.[part], style = lineStyleOf(p);
  if (!style.on) {
    return section('Line colour', toggle('Colour lines', false, (on) => app.setLineStyle({ on })),
      h('p', { class: 'muted small' }, 'Lines show their drawn colour. Your ink colours and brush marks are kept for when you turn this back on.'));
  }
  const target = h('select', { 'aria-label': 'Ink target', onchange: (e: Event) => {
    app.inkPart = Number((e.target as HTMLSelectElement).value);
    app.emit('panel');
  } }, h('option', { value: 0, selected: part === 0 }, 'All lines'), ...p.swatches.map((s) =>
    h('option', { value: s.id, selected: part === s.id }, `Lines by ${s.name}${p.inkColors?.[s.id] ? ' · Custom' : ''}`)));
  const pick = h('input', { type: 'color', value: color ?? '#47333f', 'aria-label': 'Shot ink colour' });
  pick.addEventListener('change', () => app.setInkColor(part, pick.value));
  const custom = Object.keys(p.inkColors ?? {}).length;
  return section('Line colour',
    toggle('Colour lines', true, (on) => app.setLineStyle({ on }), 'Turn off to see the drawn line colour. Nothing is deleted.'),
    slider('Strength', style.mix, 0, 100, (v) => app.setLineStyle({ mix: v }, false), '%', () => app.setLineStyle({}, true)),
    toggle('Match lines to fills', style.matchFills, (matchFills) => app.setLineStyle({ matchFills }),
      'Each line takes a darker shade of the fill beside it, so colour holds follow their swatches.'),
    style.matchFills ? slider('Darker than fill', style.depth, 0, 100, (v) => app.setLineStyle({ depth: v }, false), '%', () => app.setLineStyle({}, true)) : null,
    h('label', { class: 'field' }, h('span', {}, 'Colour for'), target),
    toggle(part ? 'Custom colour for these lines' : 'One colour for all lines', !!color, (on) => app.setInkColor(part, on ? pick.value : undefined)),
    color ? h('label', { class: 'field' }, h('span', {}, 'Line colour'), pick) : null,
    custom > 1 || (custom && !color) ? btn('Clear all line colours', () => {
      for (const id of Object.keys(p.inkColors ?? {})) app.setInkColor(Number(id), undefined);
    }, 'close') : null,
    h('p', { class: 'muted small' }, style.matchFills ? 'Order: brush marks, then a custom colour for a swatch, then the matched fill, then the colour for all lines.'
      : 'Order: brush marks, then a custom colour for a swatch, then the colour for all lines.'),
    app.tool === 'ink' ? h('p', { class: 'muted small' }, 'Brush the lines with the selected swatch. Hold Alt to remove a brush mark.') :
      btn('Ink brush', () => app.setTool('ink'), 'pen'));
}

function shade(hex: string): string {
  const n = parseInt(hex.slice(1), 16);
  const f = (v: number) => Math.round(v * 0.62).toString(16).padStart(2, '0');
  return `#${f((n >> 16) & 255)}${f((n >> 8) & 255)}${f(n & 255)}`;
}

// ---- Check

function checkPanel(app: App, locatePixel: LocateFinding): Node[] {
  const p = app.project!;
  const flagged = app.flagged(), empty = app.emptyDrawings();
  const di = app.di;
  const review = app.reviewFor(di);
  const list = h('ol', { class: 'flags' }, ...flagged.map((d) => h('li', {},
    h('button', { type: 'button', class: `flag-row${d === di ? ' on' : ''}`, onclick: () => app.gotoDrawing(d) }, icon('flag', 'mini'), h('b', {}, `Drawing ${d + 1}`), h('span', {}, p.flags[d]!)))));
  return [
    pixelCheck(app, locatePixel),
    section('This drawing',
      brushSizeControl(app),
      p.flags[di] ? h('p', { class: 'note' }, icon('flag', 'mini'), p.flags[di]!) : h('p', { class: 'muted' }, p.approved[di] ? 'Approved. Repeating fills will leave it alone.' : 'Ready for review.'),
      h('div', { class: 'row' },
        p.approved[di] ? btn('Unapprove', () => app.approve(di, false), 'close') : btn('Looks right', () => { app.approve(di); app.nextFlag(); }, 'ok', 'btn primary'),
        btn('Next flag', () => { if (!app.nextFlag()) toast('No flags left.'); }, 'next'),
        review ? btn('Compare', () => compareFills(app, di, review), 'compare') : null)),
    ...shadowCheck(app),
    app.pixelScan?.tracking.length ? fold(`Tracking gaps (${app.pixelScan.tracking.length})`,
      ...app.pixelScan.tracking.slice(0, 100).map(({ shape, exposure, frame }) => btn(`Frame ${frame} · ${swatchName(p, shape.part)} · Shape ${shape.id}`, () => {
        app.lightId = shape.light; app.shape = shape.id; app.part = shape.part;
        app.gotoExposure(exposure); app.setMode('light'); app.setTool('edit');
      }, 'flag')),
      app.pixelScan.tracking.length > 100 ? h('p', { class: 'muted small' }, 'Showing the earliest 100 gaps. Add keys and scan again to update the list.') : null) : h('div', { hidden: true }),
    section(`Flags (${flagged.length})`, flagged.length ? list : h('p', { class: 'muted' }, 'Nothing flagged. Play the shot to check by eye too.'),
      empty.length ? h('p', { class: 'muted small' }, `${empty.length} drawing${empty.length > 1 ? 's have' : ' has'} no colour yet: ${empty.slice(0, 8).map((d) => d + 1).join(', ')}${empty.length > 8 ? '…' : ''}.`) : null),
    section('Ways to look',
      toggle('Grey: check light and dark only', app.view.grey, (v) => { app.view.grey = v; app.emit('canvas'); }, 'Shortcut G'),
      toggle('Part view: one part in white', app.view.partView, (v) => { app.view.partView = v; app.emit('canvas'); }),
      app.view.partView ? partSelect(app) : null,
      toggle('Onion skin: see the drawing before', app.view.onion, (v) => { app.view.onion = v; app.emit('canvas'); }, 'Shortcut O')),
  ];
}

function compareFills(app: App, di: number, review: NonNullable<ReturnType<App['reviewFor']>>): void {
  const p = app.project!;
  app.stop();
  const baseline = p.approved[review.reference] ? 'Last approved' : 'Reference';
  const name = review.swatch === undefined ? undefined : swatchName(p, review.swatch);
  const candidates = review.candidates ?? [];
  void ask<boolean>('Compare fills', (close) => {
    const flagged = checkPreview(p, di, review.swatch, candidates);
    const target = h('div', { class: 'fill-candidates' }, flagged);
    const status = h('p', { class: 'muted small', role: 'status' });
    const apply = (x: number, y: number, candidate?: FillCandidate) => {
      if (app.project !== p || !app.applyFillCandidate(di, review, x, y, candidate)) {
        status.textContent = 'Choose inside an open, outlined area. If the outlines have changed, run Repeat Fills again.';
        return;
      }
      close(true);
      toast(`Filled ${name} on drawing ${di + 1}. Undo restores the original paint and flag.`);
    };
    const actions = h('div', { class: 'row fill-candidate-actions' });
    if (candidates.length) {
      flagged.addEventListener('click', (event) => {
        const box = flagged.getBoundingClientRect();
        apply(Math.floor((event.clientX - box.left) / box.width * p.width), Math.floor((event.clientY - box.top) / box.height * p.height));
      });
      flagged.classList.add('pick-fill-candidate');
      for (const [i, candidate] of candidates.entries()) {
        if (!('seed' in candidate)) continue;
        const [left, top, right] = fillCandidateBounds(candidate);
        const marker = h('span', { class: 'fill-candidate-number', 'aria-hidden': 'true' }, String(i + 1));
        marker.style.left = `${((left + right + 1) / 2 / p.width) * 100}%`;
        marker.style.top = `${top / p.height * 100}%`;
        target.append(marker);
        actions.append(btn(`Fill area ${i + 1}`, () => apply(...candidate.seed, candidate), 'fill'));
      }
    }
    return h('div', {}, h('p', {}, p.flags[di]!),
      candidates.length ? h('p', { class: 'muted small' }, `Tap an outlined area to fill it with ${name}.`) :
        name ? h('p', { class: 'muted small' }, `${name} is highlighted in amber where it has paint.`) : null,
      h('div', { class: 'check-compare' },
        h('figure', {}, h('figcaption', {}, `${baseline} · Drawing ${review.reference + 1}`), checkPreview(p, review.reference, review.swatch)),
        h('figure', {}, h('figcaption', {}, `Flagged · Drawing ${di + 1}`), target)),
      actions.childElementCount ? actions : null, candidates.length ? status : null);
  }, [{ label: 'Back to drawing', value: false, primary: !candidates.length }], false, 'check-dialog');
}

function pixelCheck(app: App, locate: LocateFinding): HTMLElement {
  const scan = app.pixelScan;
  const active: PixelFinding[] = [], dismissed: PixelFinding[] = [];
  for (const finding of scan?.findings ?? []) (app.lightingDismissed(finding) ? dismissed : active).push(finding);
  const list = (findings: PixelFinding[]) => h('ol', { class: 'flags' }, ...findings.map((finding) => {
    const coverage = finding.kind === 'fill-gap' || finding.kind === 'fill-leak';
    const here = finding.kind === 'paint' || coverage ? finding.drawing === app.di : finding.exposure === app.ei;
    const label = 'signature' in finding ?
      `Possible ${finding.shadow ? 'shadow' : 'lighting'} ${finding.kind} on ${swatchName(app.project!, finding.part)}${finding.kind === 'jump' ? ` from frame ${finding.frame - 1}` : ''}` :
      coverage ? fillFindingTitle(app, finding) : finding.kind === 'paint' ? `${finding.count} possible paint speck${finding.count === 1 ? '' : 's'}` :
      `${finding.count} pixel${finding.count === 1 ? '' : 's'} with excess light coverage`;
    return h('li', {}, h('button', { type: 'button', class: `flag-row${here ? ' on' : ''}`, onclick: () => {
      if (coverage) void reviewFillCoverage(app, finding, locate);
      else if ('signature' in finding) void reviewLighting(app, finding, locate);
      else locate(finding);
    } },
      icon('flag', 'mini'), h('b', {}, `Frame ${finding.frame}`), h('span', {}, label)));
  }));
  return section('Shot checks', btn('Scan shot', async () => {
    const progress = busy('Checking paint and lighting');
    try { await app.scanPixels(progress.set); }
    catch { toast('Could not scan this shot.'); }
    finally { progress.close(); }
  }, 'check'), scan ? h('p', { class: 'muted small', role: 'status' },
    `${scan.drawings} drawing${scan.drawings === 1 ? '' : 's'} scanned. ${active.length ? 'Select a result to inspect it.' : dismissed.length ? 'No open flags.' : 'No issues flagged.'}`) : null,
  scan && !scan.fillReferences ? h('p', { class: 'muted small' }, 'Approve a painted reference drawing with closed fills to check later drawings for missed fills and leaks.') : null,
  active.length ? list(active) : null,
  dismissed.length ? fold(`Dismissed (${dismissed.length})`, list(dismissed)) : null);
}

function fillFindingTitle(app: App, finding: FillFinding): string {
  const name = swatchName(app.project!, finding.swatch);
  return finding.kind === 'fill-gap' ? `Possible missing ${name} fill` : `Possible ${name} leak into the background`;
}

async function reviewFillCoverage(app: App, finding: FillFinding, locate: LocateFinding): Promise<void> {
  const p = app.project!;
  app.stop();
  const reference = checkPreview(p, finding.reference, finding.swatch), flagged = checkPreview(p, finding.drawing, undefined, [], finding);
  const figure = (label: string, canvas: HTMLCanvasElement) => h('figure', {}, h('figcaption', {}, label), canvas);
  const body = h('div', {},
    h('p', {}, finding.kind === 'fill-gap' ? 'The highlighted patch is unpainted inside a region that matches the approved fill.' :
      'The highlighted paint extends into an area that is open and unpainted on the approved drawing.'),
    h('div', { class: 'check-compare' }, figure(`Approved · Drawing ${finding.reference + 1}`, reference),
      figure(`Flagged · Drawing ${finding.drawing + 1}`, flagged)));
  const leak = finding.kind === 'fill-leak', canRepair = !!finding.runs?.length;
  const action = await ask<'back' | 'locate' | 'repair'>(fillFindingTitle(app, finding), body, [
    { label: 'Back', value: 'back' }, { label: leak ? 'Go to leak' : 'Go to patch', value: 'locate', primary: !canRepair },
    ...(canRepair ? [{ label: leak ? 'Clear highlighted leak' : 'Fill highlighted patch', value: 'repair' as const, primary: true }] : []),
  ], 'back', 'check-dialog');
  if (action === 'back' || app.project !== p) return;
  if (action === 'locate') {
    if (app.pixelScan?.findings.includes(finding)) locate(finding);
    return;
  }
  if (!app.repairFill(finding)) { toast(`This ${leak ? 'leak' : 'patch'} has changed. Scan the shot again.`); return; }
  locate(finding);
  toast(leak ? 'Cleared the highlighted leak. Undo restores the paint and flag.' :
    'Filled the highlighted patch. Undo restores the paint and flag.');
}

function shadowCheck(app: App): Node[] {
  const p = app.project!, reviews = app.shadowReviews();
  const pending = reviews.filter((s) => !s.accepted), here = reviews.filter((s) => s.at === app.ei);
  if (!pending.length && !here.length) return [];
  const next = pending.find((s) => s.at > app.ei) ?? pending[0];
  const name = (s: ShadowSuggestion) => swatchName(p, s.part);
  return [section(`Shadow suggestions (${pending.length})`,
    ...here.map((s) => h('div', { class: 'row' },
      h('span', {}, `${name(s)}${s.accepted ? ' · Accepted' : ''}`),
      s.accepted ? btn('Remove accepted shadow', () => app.reviewShadow(s, false), 'undo') :
        btn('Review shadow', async () => {
          if (!app.shadowReviews().includes(s)) { app.emit('panel'); return; }
          app.stop();
          const shadowOn = p.lights.some((light) => light.id === 'shadow' && light.on);
          const view = shadowOn ? p : { ...p, lights: p.lights.map((light) => light.id === 'shadow' ? { ...light, on: true } : light) };
          const figure = (label: string, proposed: boolean) =>
            h('figure', {}, h('figcaption', {}, label), compareShadow(view, s, proposed));
          const body = h('div', {},
            h('p', {}, `${name(s)} · from approved drawing ${p.exposures[s.from]!.drawing + 1}`),
            !shadowOn ? h('p', { class: 'muted small' }, 'Shadow is shown here for review. Turn it on in Light to see it on the canvas.') : null,
            h('div', { class: 'check-compare' }, figure('Current shadow', false), figure('Suggested shadow', true)));
          const result = await ask('Review shadow', body, [
            { label: 'Back', value: 'back' },
            { label: 'Skip shadow', value: 'skip' },
            { label: 'Edit in Light', value: 'edit' },
            { label: 'Accept shadow', value: 'accept', primary: true },
          ], 'back', 'check-dialog');
          if (result === 'accept' || result === 'skip') app.reviewShadow(s, result === 'accept');
          if (result === 'edit' && app.shadowReviews().includes(s)) {
            app.lightId = 'shadow';
            app.shape = s.shape;
            app.part = s.part;
            app.setMode('light');
          }
        }, 'compare', 'btn primary'))),
    next && next.at !== app.ei ? btn('Next shadow suggestion', () => app.gotoExposure(next.at), 'next') : null)];
}

function partSelect(app: App): HTMLElement {
  const p = app.project!;
  return h('select', { class: 'wide', 'aria-label': 'Part', onchange: (e: Event) => { app.part = Number((e.target as HTMLSelectElement).value); app.emit('canvas'); app.emit('panel'); } },
    h('option', { value: 0, selected: app.part === 0 }, 'Whole character'),
    ...p.swatches.map((s) => h('option', { value: s.id, selected: app.part === s.id }, s.name)));
}

// ---- Light

function shapeGradientControls(app: App, shape: Shape, color: string): HTMLElement {
  const grad = shape.gradient;
  const enable = toggle('Gradient fill', !!grad, (on) => {
    const darker = shade(color);
    app.commitShapeGradient(shape, on ? { kind: 'linear', color2: darker === color.toLowerCase() ? '#808080' : darker, angle: 90 } : undefined);
  });
  if (!grad) return enable;

  const end = h('input', { type: 'color', value: grad.color2, 'aria-label': 'Gradient end colour' });
  end.addEventListener('change', () => app.commitShapeGradient(shape, { ...grad, color2: end.value }));
  let beforeAngle: Gradient | undefined;
  const angle = slider('Gradient angle', grad.angle, 0, 359, (value) => {
    const current = shape.gradient;
    if (!current || value === current.angle) return;
    beforeAngle ??= current;
    app.editShape(shape, { gradient: { ...current, angle: value } });
  }, '°', () => {
    if (beforeAngle && shape.gradient) app.commitShapeGradient(shape, shape.gradient, beforeAngle);
    beforeAngle = undefined;
  });
  return h('div', {}, enable, h('div', { class: 'sw-grad' }, h('span', {}, 'End colour'), end,
    h('select', { 'aria-label': 'Gradient shape', onchange: (e: Event) => {
      const kind = (e.target as HTMLSelectElement).value === 'radial' ? 'radial' : 'linear';
      app.commitShapeGradient(shape, { ...grad, kind });
    } }, h('option', { value: 'linear', selected: grad.kind === 'linear' }, 'Straight'),
    h('option', { value: 'radial', selected: grad.kind === 'radial' }, 'Round')),
    grad.kind === 'linear' && !(shape.angleSource && !shape.directionalEdge?.on) ? angle : null));
}

function shapeEdgeControls(app: App, shape: Shape): HTMLElement {
  const standard = () => slider('Edge softness', shape.soft, 0, 60, (v) => app.editShape(shape, { soft: v }), ' px');
  const softness = () => shape.softnessSource ? h('p', { class: 'muted small' }, `Linked softness · ${resolvedLightShape(app.project!, shape).soft} px`) : standard();
  if (!supportsDirectionalEdge(shape)) return softness();
  const edge = shape.directionalEdge ?? { on: false, angle: 0, distance: 24, softness: shape.soft };
  const adjust = (label: string, key: 'angle' | 'distance' | 'softness', max: number, unit: string) => {
    let before: DirectionalEdge | undefined;
    return slider(label, edge[key], 0, max, (v) => {
      const current = shape.directionalEdge;
      if (!current?.on || current[key] === v) return;
      before ??= current;
      app.editShape(shape, { directionalEdge: { ...current, [key]: v } });
    }, unit, () => {
      if (before && shape.directionalEdge) app.commitDirectionalEdge(shape, shape.directionalEdge, before);
      before = undefined;
    });
  };
  return h('div', { role: 'group', 'aria-label': 'Shadow edge' },
    toggle('Directional Edge', edge.on, (on) => {
      app.commitDirectionalEdge(shape, { ...(shape.directionalEdge ?? edge), on });
      app.emit('panel');
    }),
    edge.on ? h('div', {},
      shape.angleSource ? null : adjust('Angle', 'angle', 359, '°'), adjust('Distance', 'distance', 120, ' px'),
      shape.softnessSource ? null : adjust('Softness', 'softness', 60, ' px'),
      h('p', { class: 'muted small' }, '0° extends right. 90° extends down.')) : softness());
}

function shapeOptions(app: App, shape: Shape): HTMLElement {
  const p = app.project!;
  const select = (label: string, key: 'angleSource' | 'softnessSource', choices: Shape[]) => {
    const linked = shape[key];
    return h('label', { class: 'field' }, h('span', {}, label), h('select', { onchange: (e: Event) => {
      const id = Number((e.target as HTMLSelectElement).value);
      app.setShapeOptions(shape, { [key]: id || undefined });
    } }, h('option', { value: 0, selected: !linked }, 'Independent'),
    ...choices.filter((other) => {
      let at: Shape | undefined = other;
      const seen = new Set<number>();
      while (at && !seen.has(at.id)) {
        if (at === shape) return false;
        seen.add(at.id);
        const id: number | undefined = at[key];
        at = p.shapes.find((q) => q.id === id);
      }
      return true;
    }).map((other) => h('option', { value: other.id, selected: other.id === linked }, `${p.lights.find((l) => l.id === other.light)?.name ?? 'Light'} · Shape ${other.id}`)),
    linked && !choices.some((other) => other.id === linked) ? h('option', { value: linked, selected: true }, 'Source unavailable') : null));
  };
  return fold('Shape clipping and links',
    h('label', { class: 'field' }, h('span', {}, 'Clip shape to'), h('select', { onchange: (e: Event) => {
      app.part = Number((e.target as HTMLSelectElement).value); app.setShapeOptions(shape, { part: app.part });
    } }, h('option', { value: 0, selected: shape.part === 0 }, 'Whole character'), ...p.swatches.map((s) =>
      h('option', { value: s.id, selected: s.id === shape.part }, s.name)))),
    hasShapeAngle(shape) || shape.angleSource ? select('Opposite angle from', 'angleSource', p.shapes.filter(hasShapeAngle)) : null,
    select('Softness from', 'softnessSource', p.shapes));
}

function holdMotionControls(app: App, shape: Shape): HTMLElement | null {
  const p = app.project!, at = app.ei;
  if (p.exposures[at]!.length < 2) return null;
  const [x, y] = shape.holdMotion?.[at] ?? [0, 0];
  const dx = h('input', { type: 'number', value: x, min: -p.width, max: p.width, 'aria-label': 'End of hold X' });
  const dy = h('input', { type: 'number', value: y, min: -p.height, max: p.height, 'aria-label': 'End of hold Y' });
  const apply = () => app.setHoldMotion(shape, at, Math.max(-p.width, Math.min(p.width, Number(dx.value))),
    Math.max(-p.height, Math.min(p.height, Number(dy.value))));
  dx.onchange = dy.onchange = apply;
  return fold('Move during this hold', h('label', { class: 'field' }, h('span', {}, 'End X offset (px)'), dx),
    h('label', { class: 'field' }, h('span', {}, 'End Y offset (px)'), dy),
    x || y ? btn('Clear hold motion', () => app.setHoldMotion(shape, at, 0, 0)) : null);
}

function lightTextureControls(app: App, shape: Shape): HTMLElement {
  const p = app.project!, texture = shape.texture, at = app.ei;
  const picker = h('input', { type: 'file', multiple: true, accept: 'image/png,image/jpeg,image/webp', hidden: true, 'aria-label': 'Light texture pictures' });
  const strength = h('input', { type: 'number', min: 0, max: 100, value: texture?.strength ?? 30, 'aria-label': 'Texture strength' });
  strength.onchange = () => {
    if (texture && strength.value !== '') app.setLightTexture(shape, { ...texture, strength: Math.max(0, Math.min(100, Number(strength.value))) });
  };
  picker.onchange = async () => {
    const files = [...(picker.files ?? [])].sort((a, b) => naturalCompare(a.name, b.name));
    if (!files.length) return;
    if (files.length > 32) { toast('Choose at most 32 texture images.'); return; }
    const progress = busy('Reading texture');
    try {
      const masks: ImageData[] = [];
      for (const [i, file] of files.entries()) {
        progress.set(i, files.length);
        const img = await readBitmap(file);
        const scale = Math.min(1, 512 / Math.max(img.width, img.height));
        const c = makeCanvas(Math.max(1, Math.round(img.width * scale)), Math.max(1, Math.round(img.height * scale)));
        const g = c.getContext('2d')!;
        g.drawImage(img, 0, 0, c.width, c.height); img.close();
        const data = g.getImageData(0, 0, c.width, c.height);
        for (let j = 0; j < data.data.length; j += 4) {
          const white = (.2126 * data.data[j]! + .7152 * data.data[j + 1]! + .0722 * data.data[j + 2]!) / 255;
          data.data[j + 3] = (1 - white) * data.data[j + 3]!;
          data.data.fill(0, j, j + 3);
        }
        masks.push(data);
      }
      if (app.project === p && p.shapes.includes(shape)) app.setLightTexture(shape, { name: files[0]!.name, first: at, strength: texture?.strength ?? 30, masks });
    } catch (error) { toast((error as Error).message, 5000); }
    finally { progress.close(); }
  };
  return fold('Light texture', picker, btn(texture ? 'Replace texture pictures' : 'Choose greyscale texture', () => picker.click(), 'image'),
    texture ? h('p', { class: 'muted small' }, `${texture.name} · ${texture.masks.length} picture${texture.masks.length === 1 ? '' : 's'}`) : null,
    texture ? h('label', { class: 'field' }, h('span', {}, 'Texture strength (%)'), strength) : null,
    texture ? btn('Remove texture', () => app.setLightTexture(shape), 'trash') : null);
}

function appearanceControls(app: App): HTMLElement {
  const p = app.project!, light = app.light;
  const modes: [GlobalCompositeOperation, string][] = [['source-over', 'Normal'], ['multiply', 'Multiply'], ['screen', 'Screen'],
    ['overlay', 'Overlay'], ['darken', 'Darken'], ['lighten', 'Lighten'], ['lighter', 'Add']];
  if (light.id === 'lit') modes.push(['soft-light', 'Soft Light']);
  const picker = h('input', { type: 'file', accept: '.json,application/json', hidden: true, 'aria-label': 'Light colour preset' });
  picker.onchange = async () => {
    const file = picker.files?.[0];
    if (!file) return;
    try {
      if (file.size > 4096) throw Error();
      const preset = JSON.parse(await file.text());
      if (preset.format !== 'tiedown-light-colors' || !preset.colors || typeof preset.colors !== 'object') throw Error();
      const colors = new Map<LightId, string>();
      for (const { id } of p.lights) {
        const color = preset.colors[id];
        if (typeof color === 'string' && /^#[\da-f]{6}$/i.test(color)) colors.set(id, color);
      }
      if (!colors.size) throw Error();
      if (app.project === p) app.applyLightColors(colors);
    } catch { toast('Choose a TieDown light colour preset.'); }
  };
  return fold('Light appearance', h('label', { class: 'field' }, h('span', {}, 'Blend mode'), h('select', { onchange: (e: Event) => {
    const mode = modes.find(([id]) => id === (e.target as HTMLSelectElement).value);
    if (mode) app.setLightLook(light.id, { blend: mode[0] });
  } }, ...modes.map(([id, name]) => h('option', { value: id, selected: id === light.blend }, name)))), picker,
  h('div', { class: 'row' }, btn('Save light colours', () => {
    const colors = Object.fromEntries(p.lights.map((l) => [l.id, l.color]));
    download(new Blob([JSON.stringify({ format: 'tiedown-light-colors', colors }, null, 2)], { type: 'application/json' }), 'Light colours.json');
  }, 'save'), btn('Load light colours', () => picker.click(), 'open')));
}

function shadowControls(app: App): HTMLElement {
  const p = app.project!, { mode = 'single', fill = 0 } = p.shadowSettings ?? {};
  const swatch = p.swatches.find((s) => s.id === app.part);
  const tone = h('input', { type: 'color', value: swatch?.shadowColor ?? app.light.color, 'aria-label': 'Part shadow tone' });
  const lift = h('input', { type: 'number', value: fill, min: 0, max: 100, 'aria-label': 'Shadow fill' });
  if (swatch) tone.onchange = () => app.setShadowTones(swatch.id, tone.value);
  lift.onchange = () => { if (lift.value !== '') app.setShadowSettings({ fill: Math.min(100, Math.max(0, Number(lift.value))) }); };
  return fold('Shadow tones and fill',
    h('label', { class: 'field' }, h('span', {}, 'Shadow colour'), h('select', { onchange: (ev: Event) => {
      app.setShadowSettings({ mode: (ev.target as HTMLSelectElement).value === 'swatch' ? 'swatch' : 'single' });
    } }, h('option', { value: 'single', selected: mode === 'single' }, 'Single colour'), h('option', { value: 'swatch', selected: mode === 'swatch' }, 'By swatch'))),
    mode === 'swatch' ? btn('Auto shadow tones', () => app.setShadowTones(), 'wand') : null,
    mode === 'swatch' && swatch ? h('div', {}, h('label', { class: 'field' }, h('span', {}, `${swatch.name} shadow tone`), tone),
      swatch.shadowColor ? btn('Use default shadow colour', () => app.setShadowTones(swatch.id)) : null) : null,
    h('label', { class: 'field' }, h('span', {}, 'Shadow fill (%)'), lift));
}

function lightPanel(app: App, host: PanelHost, pointControls: HTMLElement | null): Node[] {
  const p = app.project!;
  const row = (id: LightId) => {
    const l = p.lights.find((q) => q.id === id)!;
    const count = p.shapes.filter((s) => s.light === id).length;
    const color = h('input', { type: 'color', value: l.color, 'aria-label': `${l.name} colour` }) as HTMLInputElement;
    color.addEventListener('input', () => app.editLight(id, { color: color.value }));
    const shown = h('button', { type: 'button', class: `light-tog${l.on ? ' on' : ''}`, 'aria-pressed': String(l.on),
      title: l.on ? `Hide ${l.name} while working` : `Show ${l.name}`, 'aria-label': `Show ${l.name}`,
      onclick: () => app.editLight(id, { on: !l.on }) }, icon('eye'));
    const final = l.on && app.exportChoice.lights[id] !== false;
    const kept = h('button', { type: 'button', class: `light-tog${final ? ' on' : ''}`, 'aria-pressed': String(final), disabled: !l.on,
      title: final ? `${l.name} is in the final render. Click to leave it out of exports.` : `${l.name} is left out of exports. Click to include it.`,
      'aria-label': `Include ${l.name} in the final render`,
      onclick: () => { app.exportChoice.lights[id] = !final; app.emit('panel'); app.emit('canvas'); } }, icon('film'));
    return h('div', { class: `light${app.lightId === id ? ' on' : ''}${l.on ? '' : ' off'}` },
      h('button', { type: 'button', class: 'light-pick', 'aria-pressed': String(app.lightId === id), onclick: () => { app.lightId = id; app.shape = null; app.emit('all'); } },
        h('span', { class: 'light-dot', style: `background:${l.color}` }), h('b', {}, l.name),
        l.covers ? h('small', {}, 'covers all colour')
          : h('small', { class: 'light-count', title: `${count} shape${count === 1 ? '' : 's'} on this light` }, icon('part'), h('span', {}, String(count)), count === 1 ? ' shape' : ' shapes')),
      color, shown, kept);
  };
  const l = app.light, s = app.selected;
  const carried = s && (p.shadowSuggestions ?? []).some((q) => q.accepted && q.shape === s.id && q.at === app.ei &&
    shadowSuggestionApplies(p, q, s));
  const main = p.lights.filter((q) => !q.more).map((q) => row(q.id));
  const more = p.lights.filter((q) => q.more).map((q) => row(q.id));
  const snap = !l.covers && (app.tool === 'pen' || app.tool === 'corners')
    ? h('div', { class: 'pnl-sec' }, toggle('Snap to line', host.prefs.snapToLine,
      (snapToLine) => host.setPrefs({ snapToLine }), 'Hold Alt or Option to place a point freely.'))
    : null;
  return [
    ...(pointControls ? [pointControls] : []),
    ...(snap ? [snap] : []),
    section('Lights', ...main, fold('More lights', ...more)),
    section(l.name,
      slider('Strength', l.strength, 0, 100, (v) => app.editLight(l.id, { strength: v }), '%'),
      toggle('Affect ink', !!l.affectInk, (on) => app.setLightInk(l.id, on), 'Apply this light to the existing line work.'),
      l.id === 'transmission' ? toggle('Inside the Shadow pass', !!l.shadowOnly, (v) => app.setLightLook(l.id, { shadowOnly: v })) : null,
      l.covers ? h('p', { class: 'muted small' }, 'The lit side washes over every coloured part. Shadow shapes then cut into it.') : h('div', {},
        h('label', { class: 'field' }, h('span', {}, 'Stays inside'), partSelect(app)),
        app.part > 0 && (l.id === 'ambient' || l.id === 'rim') ? btn('Suggest shape', () => {
          if (!app.suggestLightShape()) toast('Fill this part before suggesting a shape.');
        }, 'wand') : null,
        h('div', { class: 'seg', role: 'group', 'aria-label': 'New shapes' },
          h('button', { type: 'button', class: app.newRemove ? '' : 'on', 'aria-pressed': String(!app.newRemove), onclick: () => { app.newRemove = false; app.emit('panel'); } }, icon('plus', 'mini'), 'Add light'),
          h('button', { type: 'button', class: app.newRemove ? 'on' : '', 'aria-pressed': String(app.newRemove), onclick: () => { app.newRemove = true; app.emit('panel'); } }, icon('minus', 'mini'), 'Cut away')),
        h('ul', { class: 'keys' },
          h('li', {}, h('kbd', {}, 'C'), ' Circle and ', h('kbd', {}, 'R'), ' Square: drag to draw'),
          h('li', {}, h('kbd', {}, 'P'), ' Tap for corners, drag for curves, then Finish'),
          h('li', {}, h('kbd', {}, 'V'), ' Move: drag the whole shape'),
          h('li', {}, h('kbd', {}, 'Q'), ' Edit points, curve handles and fade')))),
    ...(l.id === 'shadow' ? [shadowControls(app)] : []),
    appearanceControls(app),
    s ? section(`Shape ${s.id}`,
      shapeEdgeControls(app, s),
      shapeOptions(app, s),
      holdMotionControls(app, s),
      lightTextureControls(app, s),
      s.remove ? null : shapeGradientControls(app, s, l.color),
      slider('Strength', s.strength, 0, 100, (v) => app.editShape(s, { strength: v }), '%'),
      slider('Size', Math.round(app.placeNow(s).scale * 100), 20, 300, (v) => app.resizeShape(s, v / 100), '%'),
      toggle('Cuts light away', s.remove, (v) => { app.editShape(s, { remove: v }); app.emit('panel'); }),
      s.part > 0 && !s.remove ? toggle('Track part between keys', !!s.tracking, (on) => app.setShapeTracking(s, on)) : null,
      h('p', { class: 'muted small' }, `${s.keys.length} key${s.keys.length > 1 ? 's' : ''}. ${s.keys.some((k) => k.at === app.ei) ? 'This drawing has a key.' : 'Moving the shape or a corner adds a key here.'}`),
      carried ? h('p', { class: 'muted small' }, 'This drawing shows the accepted suggestion. A manual key here takes its place.') : null,
      s.light === 'shadow' && !s.remove && s.part > 0
        ? canCarryShadow(s, app.ei) && p.approved[app.di]
          ? btn('Suggest shadows', () => { app.stop(); toast(app.suggestShadows()); })
          : canCarryShadow(s, app.ei) ? h('p', { class: 'muted small' }, 'Approve this drawing in Check to suggest shadows for later drawings.') : null
        : null,
      h('div', { class: 'row' }, btn(s.keys.some((k) => k.at === app.ei) ? 'Remove key' : 'Add key', () => toast(app.toggleKey()), 'key'), btn('Delete', () => app.deleteShape(), 'trash')))
      : h('p', { class: 'muted small pad' }, l.covers ? '' : 'Draw a shape, or click one with Move (V) to change it.'),
    section('Compare', toggle('Hide all light (before)', app.view.unlit, (v) => { app.view.unlit = v; app.emit('canvas'); }, 'Shortcut U'),
      toggle('Grey', app.view.grey, (v) => { app.view.grey = v; app.emit('canvas'); }),
      toggle('Part view: one part in white', app.view.partView, (v) => { app.view.partView = v; app.emit('canvas'); app.emit('panel'); }),
      app.view.partView && l.covers ? partSelect(app) : null),
    sceneControls(app, host),
  ];
}

// ---- Send

function sendPanel(app: App, host: PanelHost): Node[] {
  const p = app.project!, c = app.exportChoice;
  const in2Dope = app.exportPreview === '2dope', canReturn = !!p.source.twoDope?.archiveKey;
  const updateCanvas = () => app.emit('canvas');
  const preset = (paint: boolean, light: boolean) => {
    c.line = c.color = paint;
    c.lights = Object.fromEntries(p.lights.map((l) => [l.id, light]));
    app.emit('panel'); updateCanvas();
  };
  const frames = app.frames;
  const from = h('input', { type: 'number', min: 1, max: frames, value: p.range[0], 'aria-label': 'First frame' }) as HTMLInputElement;
  const to = h('input', { type: 'number', min: 1, max: frames, value: p.range[1], 'aria-label': 'Last frame' }) as HTMLInputElement;
  const setRange = () => {
    const a = Math.max(1, Math.min(frames, Number(from.value) || 1)), b = Math.max(a, Math.min(frames, Number(to.value) || frames));
    app.setRange(a, b);
  };
  from.addEventListener('change', setRange); to.addEventListener('change', setRange);
  return [
    section('Send preview',
      h('label', { class: 'field' }, h('span', {}, 'Preview format'),
        h('select', { 'aria-label': 'Preview format', onchange: (e: Event) => {
          const format = (e.target as HTMLSelectElement).value;
          app.exportPreview = format === '2dope' || format === 'mp4' || format === 'gif' ? format : 'png';
          app.emit('panel'); updateCanvas();
        } }, h('option', { value: 'png', selected: app.exportPreview === 'png' }, 'PNG layers'),
        h('option', { value: 'mp4', selected: app.exportPreview === 'mp4' }, 'MP4'),
        h('option', { value: 'gif', selected: app.exportPreview === 'gif' }, 'GIF'),
        h('option', { value: '2dope', selected: in2Dope }, '2Dope'))),
      in2Dope ? h('p', { class: 'muted small' }, canReturn ? 'Full source layer. A Soft Light Lit side bakes into Color when both are enabled.'
        : 'A Soft Light Lit side is kept as its own layer above Color.') : null),
    section('Layers to export',
      h('div', { class: 'row' }, btn('Everything', () => preset(true, true)), btn('No lighting', () => preset(true, false)), btn('Lighting only', () => preset(false, true))),
      toggle('Line (your drawing)', c.line, (v) => { c.line = v; updateCanvas(); }),
      toggle('Colour', c.color, (v) => { c.color = v; updateCanvas(); }),
      ...p.lights.filter((l) => l.on).map((l) => toggle(l.name, c.lights[l.id] !== false, (v) => { c.lights[l.id] = v; updateCanvas(); })),
      !in2Dope ? toggle('Combined picture too', c.combined, (v) => { c.combined = v; }) : null),
    section('Frames', h('div', { class: 'row range' }, h('label', {}, 'From ', from), h('label', {}, 'to ', to), btn('All', () => { app.setRange(1, frames); app.emit('panel'); }))),
    section('Export',
      h('div', { class: 'export-tiles' },
      tile('PNG layers', 'Each pass as its own picture sequence, for compositing', 'layers', async () => {
        const b = busy('Making pictures');
        try {
          const zip = await exportPngLayers(p, c, b.set);
          download(zip, `${p.name.replace(/[^\w-]+/g, '_') || 'shot'}_layers.zip`);
          toast('Exported. Open README.txt in the ZIP for the stacking order.');
        } catch (e) { toast(`Export failed: ${(e as Error).message}`); } finally { b.close(); }
      }, true),
      tile('Transparent video', 'PNG frames with alpha for Resolve, Premiere and Final Cut', 'alpha', async () => {
        const choice = structuredClone(c), progress = busy('Making transparent frames');
        try {
          download(await exportPngSequence(p, choice, progress.set), `${p.name.replace(/[^\w-]+/g, '_') || 'shot'}_transparent.zip`);
          toast('Unzip it and import the folder as one clip. README.txt has steps for Resolve, Premiere and Final Cut.', 6500);
        } catch (error) { toast(`Export failed: ${(error as Error).message}`); }
        finally { progress.close(); }
      }),
      tile('MP4 video', 'Quick preview to share. White background', 'film', async () => {
        const progress = busy('Making MP4');
        try { download(await exportMp4(p, structuredClone(c), progress.set), `${p.name.replace(/[^\w-]+/g, '_') || 'shot'}.mp4`); }
        catch (error) { toast(`Export failed: ${(error as Error).message}`); }
        finally { progress.close(); }
      }),
      tile('GIF', 'Looping animation for the web', 'gif', async () => {
        const progress = busy('Making GIF');
        try {
          const { exportGif } = await import('../io/gif-export');
          download(await exportGif(p, c, progress.set), `${p.name}.gif`);
        } catch (error) { toast((error as Error).message, 5000); }
        finally { progress.close(); }
      })),
      btn('Save project (.tiedown)', host.save, 'save', 'btn wide'),
      h('p', { class: 'muted small' }, 'Keep both files: your .2dope or pictures, and the .tiedown project with every swatch, shape and key.')),
    fold('More export formats',
      ...(['PSD', 'OpenRaster', 'Sprite sheet'] as const).map((format) => btn(format === 'Sprite sheet' ? 'Sprite sheet (ZIP)' : `${format} (current frame)`, async () => {
        const frame = app.frame, choice = structuredClone(c), progress = busy(`Making ${format}`);
        try {
          const { exportOra, exportPsd, exportSpriteSheet } = await import('../io/still-export');
          const name = p.name.replace(/[^\w-]+/g, '_') || 'shot';
          if (format === 'Sprite sheet') download(await exportSpriteSheet(p, choice, progress.set), `${name}_sprites.zip`);
          else if (format === 'PSD') download(exportPsd(p, frame, choice), `${name}_${frame}.psd`);
          else download(await exportOra(p, frame, choice), `${name}_${frame}.ora`);
        } catch (error) { toast((error as Error).message, 5000); }
        finally { progress.close(); }
      }, format === 'Sprite sheet' ? 'frames' : 'layers'))),
    section('2Dope',
      p.source.twoDope?.archiveKey
        ? btn('Back to 2Dope', host.sendToTwoDope, 'send', 'btn primary wide') : null,
      canReturn && p.layerDrafts?.length && host.sendProjectToTwoDope ? h('div', {},
        btn('Send all project layers to 2Dope', host.sendProjectToTwoDope, 'send', 'btn wide'),
        h('p', { class: 'muted small' }, `Includes ${p.layerDrafts.length + 1} editable layers. The export switches apply to every layer in the copy.`)) : null,
      canReturn ? btn('Add to or update a returned 2Dope copy', host.updateReturnedShot, 'layers', 'btn wide') : null,
      !canReturn ? btn('New 2Dope project (.2dope)', async () => {
        const choice = structuredClone(c), revision = app.revision, progress = busy('Making 2Dope project');
        try {
          const blob = await exportStandaloneTwoDope(p, choice, progress.set);
          if (app.project !== p || app.revision !== revision) throw new Error('The project changed during export. Try exporting again.');
          download(blob, `${p.name.replace(/[^\w-]+/g, '_') || 'shot'}.2dope`);
          toast('Downloaded the 2Dope project. Open it in 2Dope.');
        } catch (error) { toast(`Could not export to 2Dope. ${(error as Error).message}`, 6500); }
        finally { progress.close(); }
      }, 'open', 'btn primary wide') : null,
      canReturn
        ? h('p', { class: 'muted small' }, 'Returns Line, Color and the light passes in a 2Dope precomp. Affect ink passes are baked into the raster Line.')
        : h('p', { class: 'muted small' }, 'Makes a 2Dope shot with Line, Color and each light pass on its own layer, keeping every hold. Affect ink passes are baked into the Line.')),
    section('Share TieDown', btn('Copy app link', async () => {
      try { await navigator.clipboard.writeText(new URL('./', window.location.href).href); toast('TieDown link copied.'); }
      catch { toast('Could not copy the link. Use the web address from this tab.'); }
    }, 'link')),
  ];
}
