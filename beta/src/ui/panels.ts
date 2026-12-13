/**
 * The side panel: what you can set in the current mode, in plain words, with a short "how" card
 * at the bottom that teaches the step. Everything advanced sits under a "More" fold.
 */
import { holdsLocked, supportsDirectionalEdge, swatchName, type DirectionalEdge, type Gradient, type LightId, type ShadowSuggestion, type Shape } from '../core/project';
import { canCarryShadow, shadowSuggestionApplies } from '../core/shadow-transfer';
import { exportPngLayers, download } from '../io/exportpng';
import { checkPreview, compareShadow } from '../render/render';
import type { App, Mode, PixelFinding } from './app';
import { art, type ArtName } from './art';
import { ask, busy } from './dialog';
import { h, toast } from './dom';
import { icon, type IconName } from './icons';
import { reviewLighting, type LocateFinding } from './lighting-review';
import type { Prefs } from './prefs';

export interface PanelHost {
  open(): void;
  sample(): void;
  save(): void;
  sendToTwoDope(): void;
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

const section = (title: string, ...kids: (Node | null | false)[]) => h('section', { class: 'pnl-sec' }, h('h3', {}, title), ...kids);
const fold = (title: string, ...kids: (Node | null | false)[]) => h('details', { class: 'pnl-fold' }, h('summary', {}, title), ...kids);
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
  return app.tool === 'brush' || app.tool === 'eraser' || app.tool === 'ink' ?
    slider('Brush size', app.brushSize, 1, 80, (v) => { app.brushSize = v; }, ' px') : null;
}

export function renderPanel(app: App, host: PanelHost, pointControls: HTMLElement | null, locatePixel: LocateFinding): HTMLElement {
  const p = app.project!;
  const body = h('div', { class: 'pnl-body' });
  switch (app.mode) {
    case 'open': body.append(...openPanel(app, host)); break;
    case 'fill': body.append(...fillPanel(app)); break;
    case 'check': body.append(...checkPanel(app, locatePixel)); break;
    case 'light': body.append(...lightPanel(app, host, pointControls)); break;
    case 'send': body.append(...sendPanel(app, host)); break;
  }
  const hint = HINTS[app.mode];
  body.append(h('aside', { class: 'hint-card' }, art(hint.art, 'hint-art'), h('div', {}, h('h4', {}, hint.title), h('p', {}, hint.text))));
  void p;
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
    section('Behind the drawing',
      h('div', { class: 'chips' }, ...(['paper', 'white', 'grey', 'dark', 'none'] as const).map((b) =>
        h('button', { type: 'button', class: `chip${host.prefs.background === b ? ' on' : ''}`, 'aria-pressed': String(host.prefs.background === b), onclick: () => host.setPrefs({ background: b }) }, b === 'none' ? 'See-through' : b[0]!.toUpperCase() + b.slice(1)))),
    ),
    section('Start over', h('div', { class: 'row' }, btn('Open another', host.open, 'open'), btn('Sample', host.sample, 'image'))),
    h('p', { class: 'muted small' }, `This computer: ${app.device.profile === 'lite' ? 'Lite' : 'Full'} (${app.device.reason}).`),
  ];
}

// ---- Fill

function fillPanel(app: App): Node[] {
  const p = app.project!;
  const list = h('div', { class: 'swatches', role: 'radiogroup', 'aria-label': 'Swatches' });
  p.swatches.forEach((s, i) => {
    const color = h('input', { type: 'color', value: s.color, 'aria-label': `${s.name} colour` }) as HTMLInputElement;
    const original = s.color;
    color.addEventListener('input', () => app.editSwatch(s.id, { color: color.value }, false));
    color.addEventListener('change', () => { const v = color.value; app.editSwatch(s.id, { color: original }, false); app.editSwatch(s.id, { color: v }); });
    const name = h('input', { type: 'text', value: s.name, class: 'sw-name', 'aria-label': 'Swatch name' }) as HTMLInputElement;
    name.addEventListener('change', () => app.editSwatch(s.id, { name: name.value.trim() || s.name }));
    const row = h('div', {
      class: `sw${app.swatch === s.id ? ' on' : ''}`, role: 'radio', 'aria-checked': String(app.swatch === s.id), tabindex: 0,
      onclick: (e: Event) => { if (e.target === row || (e.target as HTMLElement).classList.contains('sw-key')) { app.swatch = s.id; app.emit('panel'); } },
      onkeydown: (e: Event) => { if ((e as KeyboardEvent).key === 'Enter' && e.target === row) { app.swatch = s.id; app.emit('panel'); } },
    }, h('span', { class: 'sw-key' }, i < 9 ? String(i + 1) : ''), color, name,
      h('button', { type: 'button', class: `icon-btn${s.grad ? ' on' : ''}`, title: s.grad ? 'Remove gradient' : 'Add a gradient', 'aria-label': 'Gradient', 'aria-pressed': String(!!s.grad),
        onclick: () => app.editSwatch(s.id, { grad: s.grad ? null : { kind: 'linear', color2: shade(s.color), angle: 90 } }) }, icon('gradient')));
    list.append(row);
    if (s.grad && app.swatch === s.id) {
      const c2 = h('input', { type: 'color', value: s.grad.color2, 'aria-label': 'Second colour' }) as HTMLInputElement;
      c2.addEventListener('change', () => app.editSwatch(s.id, { grad: { ...s.grad!, color2: c2.value } }));
      list.append(h('div', { class: 'sw-grad' }, h('span', {}, 'to'), c2,
        h('select', { 'aria-label': 'Gradient shape', onchange: (e: Event) => app.editSwatch(s.id, { grad: { ...s.grad!, kind: (e.target as HTMLSelectElement).value as 'linear' | 'radial' } }) },
          h('option', { value: 'linear', selected: s.grad.kind === 'linear' }, 'Straight'), h('option', { value: 'radial', selected: s.grad.kind === 'radial' }, 'Round')),
        slider('Angle', s.grad.angle, 0, 360, (v) => app.editSwatch(s.id, { grad: { ...s.grad!, angle: v } }, false), '°')));
    }
  });
  const seeds = app.activeFillSeeds(app.di).length;
  return [
    section('Swatches', list, h('div', { class: 'row' }, btn('New swatch', () => app.addSwatch('#9fd4c9'), 'plus')),
      h('p', { class: 'muted small' }, 'Change a swatch and every drawing that uses it changes too. Swatches are also the parts that light can stay inside.')),
    inkControls(app),
    section('Next drawings',
      h('p', { class: 'muted' }, seeds ? `${seeds} fill${seeds > 1 ? 's' : ''} on this drawing can be repeated on the drawings after it.` : 'Fill this drawing first, then repeat it on the rest.'),
      btn('Repeat fills on later drawings', () => {
        const r = app.carryFills();
        if (!r.processed) { toast(seeds ? 'No later drawings to repeat on.' : 'Use Fill on this drawing first.'); return; }
        toast(`Checked ${r.processed} later drawing${r.processed === 1 ? '' : 's'}. ${r.flagged ? `${r.flagged} ready to review in Check.` : 'Nothing flagged.'}`, 4500);
      }, 'wand', 'btn primary wide'),
      h('p', { class: 'muted small' }, 'Repeat keeps hand edits, erasures, and approved drawings.')),
    section('Tools',
      brushSizeControl(app),
      h('ul', { class: 'keys' },
        h('li', {}, h('kbd', {}, 'F'), ' Fill: click a shape, or drag across several'),
        h('li', {}, h('kbd', {}, 'L'), ' Lasso: draw round an area. Hold Alt to clear'),
        h('li', {}, h('kbd', {}, 'B'), ' Brush and ', h('kbd', {}, 'E'), ' Eraser: hard edges, for touch-ups'),
        h('li', {}, h('kbd', {}, 'I'), ' Pick: take the swatch under the cursor'))),
    fold('More fill settings',
      slider('Close gaps up to', app.fillOpts.gap, 0, 16, (v) => app.setFillOptions({ gap: v }), ' px'),
      slider('Go under the line by', app.fillOpts.under, 0, 6, (v) => app.setFillOptions({ under: v }), ' px'),
      slider('Line strength that stops fill', app.fillOpts.threshold, 4, 200, (v) => app.setFillOptions({ threshold: v })),
      h('p', { class: 'muted small' }, 'Raise "close gaps" if colour leaks through a small break in the line. TieDown closes it for the fill only; your line is not changed.')),
  ];
}

function inkControls(app: App): HTMLElement {
  const p = app.project!, part = app.inkPart, color = p.inkColors?.[part];
  const target = h('select', { 'aria-label': 'Ink target', onchange: (e: Event) => {
    app.inkPart = Number((e.target as HTMLSelectElement).value);
    app.emit('panel');
  } }, h('option', { value: 0, selected: part === 0 }, 'All lines'), ...p.swatches.map((s) =>
    h('option', { value: s.id, selected: part === s.id }, `${s.name}${p.inkColors?.[s.id] ? ' · Custom ink' : ''}`)));
  const pick = h('input', { type: 'color', value: color ?? '#47333f', 'aria-label': 'Shot ink colour' });
  pick.addEventListener('change', () => app.setInkColor(part, pick.value));
  return section('Ink colour', h('label', { class: 'field' }, h('span', {}, 'Ink target'), target),
    toggle('Colour this ink across the shot', !!color, (on) => app.setInkColor(part, on ? pick.value : undefined)),
    color ? h('label', { class: 'field' }, h('span', {}, 'Shot ink colour'), pick) : null,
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
        review ? btn('Compare', () => {
          app.stop();
          const preview = (drawing: number, label: string) => h('figure', {},
            h('figcaption', {}, `${label} · Drawing ${drawing + 1}`), checkPreview(p, drawing, review.swatch));
          const baseline = p.approved[review.reference] ? 'Last approved' : 'Reference';
          const body = h('div', {},
            h('p', {}, p.flags[di]!),
            review.swatch !== undefined ? h('p', { class: 'muted small' }, `${swatchName(p, review.swatch)} is highlighted in amber where it has paint.`) : null,
            h('div', { class: 'check-compare' }, preview(review.reference, baseline), preview(di, 'Flagged')));
          void ask('Compare fills', body, [{ label: 'Back to drawing', value: true, primary: true }], false, 'check-dialog');
        }, 'compare') : null)),
    ...shadowCheck(app),
    section(`Flags (${flagged.length})`, flagged.length ? list : h('p', { class: 'muted' }, 'Nothing flagged. Play the shot to check by eye too.'),
      empty.length ? h('p', { class: 'muted small' }, `${empty.length} drawing${empty.length > 1 ? 's have' : ' has'} no colour yet: ${empty.slice(0, 8).map((d) => d + 1).join(', ')}${empty.length > 8 ? '…' : ''}.`) : null),
    section('Ways to look',
      toggle('Grey: check light and dark only', app.view.grey, (v) => { app.view.grey = v; app.emit('canvas'); }, 'Shortcut G'),
      toggle('Part view: one part in white', app.view.partView, (v) => { app.view.partView = v; app.emit('canvas'); }),
      app.view.partView ? partSelect(app) : null,
      toggle('Onion skin: see the drawing before', app.view.onion, (v) => { app.view.onion = v; app.emit('canvas'); }, 'Shortcut O')),
  ];
}

function pixelCheck(app: App, locate: LocateFinding): HTMLElement {
  const scan = app.pixelScan;
  const active: PixelFinding[] = [], dismissed: PixelFinding[] = [];
  for (const finding of scan?.findings ?? []) (app.lightingDismissed(finding) ? dismissed : active).push(finding);
  const list = (findings: PixelFinding[]) => h('ol', { class: 'flags' }, ...findings.map((finding) => {
    const here = finding.kind === 'paint' ? finding.drawing === app.di : finding.exposure === app.ei;
    const label = 'signature' in finding ?
      `Possible ${finding.shadow ? 'shadow' : 'lighting'} ${finding.kind} on ${swatchName(app.project!, finding.part)}${finding.kind === 'jump' ? ` from frame ${finding.frame - 1}` : ''}` :
      finding.kind === 'paint' ? `${finding.count} possible paint speck${finding.count === 1 ? '' : 's'}` :
      `${finding.count} pixel${finding.count === 1 ? '' : 's'} with excess light coverage`;
    return h('li', {}, h('button', { type: 'button', class: `flag-row${here ? ' on' : ''}`, onclick: () => {
      if ('signature' in finding) void reviewLighting(app, finding, locate);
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
  active.length ? list(active) : null,
  dismissed.length ? fold(`Dismissed (${dismissed.length})`, list(dismissed)) : null);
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
    grad.kind === 'linear' ? angle : null));
}

function shapeEdgeControls(app: App, shape: Shape): HTMLElement {
  const standard = () => slider('Edge softness', shape.soft, 0, 60, (v) => app.editShape(shape, { soft: v }), ' px');
  if (!supportsDirectionalEdge(shape)) return standard();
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
      adjust('Angle', 'angle', 359, '°'), adjust('Distance', 'distance', 120, ' px'), adjust('Softness', 'softness', 60, ' px'),
      h('p', { class: 'muted small' }, '0° extends right. 90° extends down.')) : standard());
}

function lightPanel(app: App, host: PanelHost, pointControls: HTMLElement | null): Node[] {
  const p = app.project!;
  const row = (id: LightId) => {
    const l = p.lights.find((q) => q.id === id)!;
    const count = p.shapes.filter((s) => s.light === id).length;
    const color = h('input', { type: 'color', value: l.color, 'aria-label': `${l.name} colour` }) as HTMLInputElement;
    color.addEventListener('input', () => app.editLight(id, { color: color.value }));
    const on = h('input', { type: 'checkbox', 'aria-label': `Show ${l.name}` }) as HTMLInputElement;
    on.checked = l.on;
    on.addEventListener('change', () => app.editLight(id, { on: on.checked }));
    return h('div', { class: `light${app.lightId === id ? ' on' : ''}` },
      h('button', { type: 'button', class: 'light-pick', 'aria-pressed': String(app.lightId === id), onclick: () => { app.lightId = id; app.shape = null; app.emit('all'); } },
        h('span', { class: 'light-dot', style: `background:${l.color}` }), h('b', {}, l.name), h('small', {}, l.covers ? 'covers all colour' : `${count} shape${count === 1 ? '' : 's'}`)),
      color, on);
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
      l.covers ? h('p', { class: 'muted small' }, 'The lit side washes over every coloured part. Shadow shapes then cut into it.') : h('div', {},
        h('label', { class: 'field' }, h('span', {}, 'Stays inside'), partSelect(app)),
        h('div', { class: 'seg', role: 'group', 'aria-label': 'New shapes' },
          h('button', { type: 'button', class: app.newRemove ? '' : 'on', 'aria-pressed': String(!app.newRemove), onclick: () => { app.newRemove = false; app.emit('panel'); } }, icon('plus', 'mini'), 'Add light'),
          h('button', { type: 'button', class: app.newRemove ? 'on' : '', 'aria-pressed': String(app.newRemove), onclick: () => { app.newRemove = true; app.emit('panel'); } }, icon('minus', 'mini'), 'Cut away')),
        h('ul', { class: 'keys' },
          h('li', {}, h('kbd', {}, 'C'), ' Circle and ', h('kbd', {}, 'R'), ' Square: drag to draw'),
          h('li', {}, h('kbd', {}, 'P'), ' Tap for corners, drag for curves, then Finish'),
          h('li', {}, h('kbd', {}, 'V'), ' Move: drag the whole shape'),
          h('li', {}, h('kbd', {}, 'Q'), ' Edit points, curve handles and fade')))),
    s ? section(`Shape ${s.id}`,
      shapeEdgeControls(app, s),
      s.remove ? null : shapeGradientControls(app, s, l.color),
      slider('Strength', s.strength, 0, 100, (v) => app.editShape(s, { strength: v }), '%'),
      slider('Size', Math.round(app.placeNow(s).scale * 100), 20, 300, (v) => app.resizeShape(s, v / 100), '%'),
      toggle('Cuts light away', s.remove, (v) => { app.editShape(s, { remove: v }); app.emit('panel'); }),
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
      toggle('Grey', app.view.grey, (v) => { app.view.grey = v; app.emit('canvas'); })),
  ];
}

// ---- Send

function sendPanel(app: App, host: PanelHost): Node[] {
  const p = app.project!, c = app.exportChoice;
  const frames = app.frames;
  const from = h('input', { type: 'number', min: 1, max: frames, value: p.range[0], 'aria-label': 'First frame' }) as HTMLInputElement;
  const to = h('input', { type: 'number', min: 1, max: frames, value: p.range[1], 'aria-label': 'Last frame' }) as HTMLInputElement;
  const setRange = () => {
    const a = Math.max(1, Math.min(frames, Number(from.value) || 1)), b = Math.max(a, Math.min(frames, Number(to.value) || frames));
    app.setRange(a, b);
  };
  from.addEventListener('change', setRange); to.addEventListener('change', setRange);
  return [
    section('Layers to export',
      toggle('Line (your drawing)', c.line, (v) => { c.line = v; }),
      toggle('Colour', c.color, (v) => { c.color = v; }),
      ...p.lights.filter((l) => l.on).map((l) => toggle(l.name, c.lights[l.id] !== false, (v) => { c.lights[l.id] = v; })),
      toggle('Combined picture too', c.combined, (v) => { c.combined = v; })),
    section('Frames', h('div', { class: 'row range' }, h('label', {}, 'From ', from), h('label', {}, 'to ', to), btn('All', () => { app.setRange(1, frames); app.emit('panel'); }))),
    section('Export',
      btn('PNG layers (ZIP)', async () => {
        const b = busy('Making pictures');
        try {
          const zip = await exportPngLayers(p, c, b.set);
          download(zip, `${p.name.replace(/[^\w-]+/g, '_') || 'shot'}_layers.zip`);
          toast('Exported. Open README.txt in the ZIP for the stacking order.');
        } catch (e) { toast(`Export failed: ${(e as Error).message}`); } finally { b.close(); }
      }, 'zip', 'btn primary wide'),
      btn('Save project (.tiedown)', host.save, 'save', 'btn wide'),
      h('p', { class: 'muted small' }, 'Keep both files: your .2dope or pictures, and the .tiedown project with every swatch, shape and key.')),
    section('2Dope',
      p.source.twoDope?.archiveKey
        ? btn('Back to 2Dope', host.sendToTwoDope, 'save', 'btn wide') : null,
      p.source.twoDope?.archiveKey
        ? h('p', { class: 'muted small' }, 'Downloads a new .2dope with Line, Color and Shadow across the full source layer. Use the switches above for those three layers. For other lights and ink lighting, use PNG layers.')
        : h('p', { class: 'muted small' }, 'Open an original .2dope to send Line, Color and Shadow back to 2Dope.')),
    section('Coming next',
      h('ul', { class: 'soon' },
        h('li', {}, 'MP4 video export'),
        h('li', {}, 'Video import and a web link to share'))),
  ];
}
