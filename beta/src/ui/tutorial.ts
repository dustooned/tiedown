/**
 * The tour: six illustrated cards that explain the idea, then (if wanted) open the sample in the
 * first step. Offered once on first run; always under the compass button and on Home.
 */
import { art, type ArtName } from './art';
import { h } from './dom';
import { icon } from './icons';

interface Card { art: ArtName; title: string; text: string; try?: string }

export const TOUR: Card[] = [
  { art: 'welcome', title: 'Welcome to TieDown', text: 'You finished the animation. Now it needs colour and light. TieDown works on top of your line art, like layers of paint behind and glass in front. Your lines are never touched.' },
  { art: 'openStep', title: '1  Open', text: 'Open a .2dope file, a folder of numbered pictures, or a ZIP of them. Repeated pictures become holds, so you colour each drawing once. A white background is lifted off so the lines can be filled.', try: 'Drop files anywhere, or use Open a shot.' },
  { art: 'fillStep', title: '2  Fill', text: 'Pick a swatch and click inside a shape. The colour goes a little under the line, so no white edge is left. Fill one drawing, then press "Repeat fills on later drawings".', try: 'Keys: F fill, L lasso, B brush, 1 to 9 swatches.' },
  { art: 'checkStep', title: '3  Check', text: 'Scan the shot for small pixel issues, then play it to watch for flicker. Use the fill tools to fix a drawing and press "Looks right" when you approve it.', try: 'Grey view shows light and dark only.' },
  { art: 'lightStep', title: '4  Light', text: 'Pick the part the light stays inside. Tap to place a corner or drag as you place a point to make a curve. The solid line is the shape. The dotted line shows its fade.', try: 'Drag an amber handle to bend the edge or the blue handle to soften it.' },
  { art: 'sendStep', title: '5  Send', text: 'Export line, colour and every light as separate picture sequences with matching numbers, and save the .tiedown project to keep every shape editable.', try: 'Keep both: your original file and the .tiedown project.' },
];

export function showTour(opts: { onSample?: () => void; onDone?: () => void } = {}): void {
  let i = 0;
  const prev = document.activeElement as HTMLElement | null;
  const back = h('div', { class: 'backdrop tour-back' });
  const close = () => { back.remove(); document.removeEventListener('keydown', key, true); prev?.focus?.(); opts.onDone?.(); };
  const key = (e: KeyboardEvent) => {
    if (e.key === 'Escape') { e.stopPropagation(); close(); }
    else if (e.key === 'ArrowRight') { e.stopPropagation(); go(1); }
    else if (e.key === 'ArrowLeft') { e.stopPropagation(); go(-1); }
  };
  const go = (d: number) => { i = Math.max(0, Math.min(TOUR.length - 1, i + d)); render(); };
  const render = () => {
    const c = TOUR[i]!, last = i === TOUR.length - 1;
    const dots = h('div', { class: 'dots', role: 'tablist', 'aria-label': 'Tour cards' }, ...TOUR.map((_, j) =>
      h('button', { type: 'button', class: j === i ? 'on' : '', role: 'tab', 'aria-selected': String(j === i), 'aria-label': `Card ${j + 1}`, onclick: () => { i = j; render(); } })));
    const box = h('div', { class: 'dialog tour', role: 'dialog', 'aria-modal': 'true', 'aria-label': 'Tour' },
      art(c.art, 'tour-art'),
      h('div', { class: 'tour-body' },
        h('h2', {}, c.title),
        h('p', {}, c.text),
        c.try ? h('p', { class: 'tour-try' }, icon('sparkle', 'mini'), c.try) : null),
      h('footer', {},
        dots,
        h('span', { class: 'grow' }),
        i > 0 ? h('button', { type: 'button', class: 'btn', onclick: () => go(-1) }, 'Back') : h('button', { type: 'button', class: 'btn ghost', onclick: close }, 'Skip'),
        last && opts.onSample
          ? h('button', { type: 'button', class: 'btn primary', onclick: () => { close(); opts.onSample!(); } }, 'Try it on the sample')
          : h('button', { type: 'button', class: 'btn primary', onclick: () => (last ? close() : go(1)) }, last ? 'Done' : 'Next')));
    back.replaceChildren(box);
    (box.querySelector('.btn.primary') as HTMLElement | null)?.focus();
  };
  back.addEventListener('click', (e) => { if (e.target === back) close(); });
  document.body.append(back);
  document.addEventListener('keydown', key, true);
  render();
}
