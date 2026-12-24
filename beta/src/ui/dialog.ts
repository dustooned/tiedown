/** A small modal: a title, a body, and buttons that resolve with their value. Escape cancels. */
import { h } from './dom';
import { icon } from './icons';

export interface Choice<T> { label: string; value: T; primary?: boolean }

export function ask<T>(title: string, body: Node | string | ((close: (value: T) => void) => Node), choices: Choice<T>[], cancel: T, layout = ''): Promise<T> {
  return new Promise((resolve) => {
    const prev = document.activeElement as HTMLElement | null;
    const done = (v: T) => { back.remove(); document.removeEventListener('keydown', key, true); prev?.focus?.(); resolve(v); };
    const key = (e: KeyboardEvent) => { if (e.key === 'Escape') { e.stopPropagation(); done(cancel); } };
    const buttons = choices.map((c) => h('button', { type: 'button', class: c.primary ? 'btn primary' : 'btn', onclick: () => done(c.value) }, c.label));
    const box = h('div', { class: `dialog ${layout}`, role: 'dialog', 'aria-modal': 'true', 'aria-label': title },
      h('header', {}, h('h2', {}, title), h('button', { type: 'button', class: 'icon-btn', 'aria-label': 'Close', onclick: () => done(cancel) }, icon('close'))),
      h('div', { class: 'dialog-body' }, typeof body === 'function' ? body(done) : body),
      h('footer', {}, ...buttons));
    const back = h('div', { class: 'backdrop', onclick: (e: Event) => { if (e.target === back) done(cancel); } }, box);
    document.body.append(back);
    document.addEventListener('keydown', key, true);
    (buttons.find((_, i) => choices[i]!.primary) ?? buttons[0])?.focus();
  });
}

/** A progress line shown while a long job runs. */
export function busy(title: string): { set: (done: number, all: number) => void; close: () => void } {
  const bar = h('progress', { max: 1, value: 0 });
  const text = h('p', {}, 'Starting…');
  const back = h('div', { class: 'backdrop' }, h('div', { class: 'dialog small', role: 'alertdialog', 'aria-label': title }, h('header', {}, h('h2', {}, title)), h('div', { class: 'dialog-body' }, text, bar)));
  document.body.append(back);
  return {
    set: (d, a) => { bar.max = Math.max(1, a); bar.value = d; text.textContent = `${d} of ${a}`; },
    close: () => back.remove(),
  };
}
