/** The first screen: big illustrated cards for the four ways in, and the five steps at a glance. */
import type { Autosaved } from '../io/autosave';
import { art, type ArtName } from './art';
import { h } from './dom';
import { icon } from './icons';

export interface HomeActions { open(): void; sample(): void; tour(): void; manual(): void; resume(): void }

const card = (kind: ArtName, title: string, text: string, fn: () => void, extra = '') =>
  h('button', { type: 'button', class: `card ${extra}`, onclick: fn }, art(kind), h('span', { class: 'card-text' }, h('h3', {}, title), h('small', {}, text)));

export function homeScreen(a: HomeActions, saved: Autosaved | null): HTMLElement {
  const steps: [ArtName, string, string][] = [
    ['openStep', '1 Open', 'Your 2Dope file or picture sequence'],
    ['fillStep', '2 Fill', 'Flat colour, right under the line'],
    ['checkStep', '3 Check', 'Find leaks, flicker and misses'],
    ['lightStep', '4 Light', 'Lit side, shadow, then rim'],
    ['sendStep', '5 Send', 'Every layer as its own pictures'],
  ];
  return h('div', { class: 'home' },
    h('header', { class: 'home-top' },
      h('div', { class: 'brand' }, h('span', { class: 'logo', 'aria-hidden': 'true' }, icon('fill')), h('b', {}, 'TieDown'), h('span', { class: 'beta' }, 'beta')),
      h('div', { class: 'home-actions' },
        h('button', { type: 'button', class: 'btn ghost', onclick: a.manual }, icon('book'), 'Manual'),
        h('button', { type: 'button', class: 'btn primary', onclick: a.open }, icon('plus'), 'Open a shot'))),
    h('main', { class: 'home-main' },
      h('section', { class: 'hero' },
        h('h1', {}, 'Colour and light for your finished animation.'),
        h('p', {}, 'Bring in the line art you drew in 2Dope or any app. TieDown fills it, helps you check it, lights it, and hands every layer back. It never changes your lines.')),
      h('div', { class: 'cards' },
        saved ? card('empty', `Carry on with ${saved.name}`, `Autosaved ${ago(saved.saved)}`, a.resume, 'resume') : null,
        card('open', 'Open a shot', '.2dope, PNG or JPG pictures, or a ZIP of them. You can also drop files anywhere.', a.open),
        card('sample', 'Try the sample', 'A short head turn, ready to fill and light.', a.sample),
        card('tour', 'Take the tour', 'Two minutes, six cards: the whole idea.', a.tour),
        card('manual', 'Read the manual', 'Every tool, with pictures and keyboard keys.', a.manual)),
      h('section', { class: 'steps' },
        h('h2', {}, 'Five steps, always in this order'),
        h('ol', { class: 'step-row' }, ...steps.map(([k, t, s]) => h('li', {}, art(k, 'step-art'), h('b', {}, t), h('small', {}, s))))),
      h('footer', { class: 'home-foot' }, h('small', {}, 'Your files stay on this computer. Nothing is uploaded.'))));
}

function ago(t: number): string {
  const m = Math.round((Date.now() - t) / 60000);
  if (m < 1) return 'just now';
  if (m < 60) return `${m} min ago`;
  const hr = Math.round(m / 60);
  return hr < 48 ? `${hr} h ago` : `${Math.round(hr / 24)} days ago`;
}
