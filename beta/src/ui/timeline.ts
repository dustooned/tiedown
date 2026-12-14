/**
 * The timeline: one cell per drawing, as wide as it is held, so timing reads at a glance (like
 * 2Dope's exposure sheet laid on its side). Gold marks need a look, teal ticks are approved.
 * In Light, each shape of the chosen light gets a row of keys; keys sit on drawings.
 */
import { exposureStarts, type Drawing } from '../core/project';
import type { App } from './app';
import { h } from './dom';
import { icon } from './icons';

export class Timeline {
  readonly el = h('section', { class: 'timeline', 'aria-label': 'Timeline' });
  private readonly playButton = this.button('play', 'Play (Space)', () => this.app.play());
  private readonly frameNumber = h('b');
  private readonly frameTotal = document.createTextNode('');
  private readonly drawingInfo = h('span', { class: 'tl-sub' });
  private readonly controls: HTMLElement;
  private readonly scroll = h('div', { class: 'tl-scroll' });
  private readonly paintedDrawings = new WeakMap<Drawing, { rev: number; painted: boolean }>();
  private readonly follow = window.matchMedia('(pointer: coarse)');
  private unit = 18;

  constructor(private readonly app: App, private readonly classic: () => boolean) {
    this.controls = h('div', { class: 'tl-controls' },
      this.button('first', 'First frame', () => { if (app.project) app.setFrame(app.project.range[0]); }),
      this.button('prev', 'Previous drawing ( , )', () => app.stepDrawing(-1)),
      this.playButton,
      this.button('next', 'Next drawing ( . )', () => app.stepDrawing(1)),
      h('span', { class: 'tl-count', 'aria-live': 'off' }, this.frameNumber, this.frameTotal),
      this.drawingInfo);
  }

  render(): void {
    const app = this.app, p = app.project;
    if (!p) { this.el.replaceChildren(); return; }
    // A pointer press or keyboard focus on Pause can span several playback ticks.
    if (!this.controls.parentElement) this.el.append(this.controls, this.scroll);
    const starts = exposureStarts(p);
    const frames = app.frames;
    const width = Math.max(320, (this.el.parentElement?.clientWidth ?? 900) - 260);
    this.unit = Math.max(this.follow.matches ? 14 : 6, Math.min(28, Math.floor(width / Math.max(1, frames))));

    const playLabel = app.playing ? 'Pause (Space)' : 'Play (Space)';
    if (this.playButton.title !== playLabel) {
      this.playButton.title = playLabel;
      this.playButton.setAttribute('aria-label', playLabel);
      this.playButton.replaceChildren(icon(app.playing ? 'pause' : 'play'));
    }
    this.frameNumber.textContent = String(app.frame);
    this.frameTotal.data = ` / ${frames}`;
    this.drawingInfo.textContent = `drawing ${app.ei + 1} of ${p.exposures.length} · ${p.fps} fps`;

    const rows = h('div', { class: 'tl-rows' });
    const cells = h('div', { class: 'tl-row tl-drawings', role: 'list', 'aria-label': 'Drawings' });
    p.exposures.forEach((e, i) => {
      const d = e.drawing;
      const drawing = p.drawings[d]!;
      let state = this.paintedDrawings.get(drawing);
      if (state?.rev !== drawing.rev) {
        state = { rev: drawing.rev, painted: drawing.paint.some(Boolean) };
        this.paintedDrawings.set(drawing, state);
      }
      const flag = p.flags[d], ok = p.approved[d];
      const cell = h('button', {
        type: 'button', role: 'listitem',
        class: `tl-cell${i === app.ei ? ' on' : ''}${state.painted ? ' painted' : ''}${flag ? ' flag' : ''}${ok ? ' ok' : ''}`,
        style: `width:${e.length * this.unit}px`,
        title: `Drawing ${d + 1}, held ${e.length} frame${e.length > 1 ? 's' : ''}${flag ? ` — ${flag}` : ''}${ok ? ' — approved' : ''}`,
        onclick: (ev: Event) => {
          const me = ev as MouseEvent, r = (ev.currentTarget as HTMLElement).getBoundingClientRect();
          const offset = me.detail === 0 ? 0 : Math.max(0, Math.min(e.length - 1, Math.floor((me.clientX - r.left) / this.unit)));
          app.setFrame(starts[i]! + offset);
        },
      }, h('span', { class: 'n' }, String(d + 1)), flag ? icon('flag', 'mini') : null, ok ? icon('ok', 'mini') : null);
      cells.append(cell);
    });
    rows.append(this.label('Drawings'), cells);

    if (app.mode === 'light') {
      const shapes = p.shapes.filter((s) => s.light === app.lightId);
      const show = this.classic() ? shapes : shapes.filter((s) => s.id === app.shape);
      for (const s of show.slice(0, 8)) {
        const row = h('div', { class: `tl-row tl-keys${s.id === app.shape ? ' sel' : ''}` });
        p.exposures.forEach((e, i) => {
          const has = s.keys.some((k) => k.at === i);
          const slot = h('div', {
            class: 'tl-slot', style: `width:${e.length * this.unit}px`,
            ondragover: (ev: Event) => ev.preventDefault(),
            ondrop: (ev: Event) => {
              const from = Number((ev as DragEvent).dataTransfer?.getData('text/plain'));
              if (Number.isFinite(from)) { app.moveKey(s, from, i); app.shape = s.id; app.setFrame(starts[i]!); app.emit('timeline'); }
            },
          });
          if (has) {
            const k = h('button', {
              type: 'button', class: 'tl-key', draggable: 'true', title: `Key on drawing ${e.drawing + 1} — drag to move`,
              'aria-label': `Key on drawing ${e.drawing + 1}`,
              onclick: () => { app.shape = s.id; app.setFrame(starts[i]!); app.emit('panel'); },
              ondragstart: (ev: Event) => (ev as DragEvent).dataTransfer?.setData('text/plain', String(i)),
            }, icon('key', 'mini'));
            slot.append(k);
          }
          row.append(slot);
        });
        rows.append(this.label(`${s.remove ? '−' : '+'} Shape ${s.id}`), row);
      }
      if (!show.length) rows.append(this.label('Keys'), h('div', { class: 'tl-row tl-empty' }, shapes.length ? 'Pick a shape to see its keys.' : 'Draw a shape to start keys.'));
    }

    const head = h('div', { class: 'tl-playhead', style: `left:calc(var(--tl-label) + ${(app.frame - 1) * this.unit + this.unit / 2}px)` });
    const range = h('div', { class: 'tl-range', style: `left:calc(var(--tl-label) + ${(p.range[0] - 1) * this.unit}px);width:${(p.range[1] - p.range[0] + 1) * this.unit}px` });
    const track = h('div', { class: 'tl-track' }, range, rows, head);
    this.scroll.replaceChildren(track);
  }

  private button(name: Parameters<typeof icon>[0], label: string, fn: () => void): HTMLButtonElement {
    return h('button', { type: 'button', class: 'icon-btn', title: label, 'aria-label': label, onclick: fn }, icon(name));
  }

  private label(text: string) { return h('div', { class: 'tl-label' }, text); }
}
