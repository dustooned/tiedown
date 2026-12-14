/** The local project browser and routes into the sample, tour and manual. */
import type { LibraryProject } from '../io/library';
import { samplePoster } from '../sample';
import { h } from './dom';
import { icon, type IconName } from './icons';

export interface HomeActions {
  open(): void;
  openFolder(): void;
  sample(): void;
  tour(): void;
  manual(): void;
  openProject(id: string): void;
  exportProject(id: string): void;
  removeProject(entry: LibraryProject): void;
}

const ORIGINS = { tiedown: '.tiedown', '2dope': '.2dope', images: 'Pictures', sample: 'Sample' };
let poster: string | undefined;

function projectCard(a: HomeActions, project: LibraryProject): HTMLElement {
  const origin = project.origin && ORIGINS[project.origin];
  const frames = project.frames && `${project.frames} ${project.frames === 1 ? 'frame' : 'frames'}`;
  const detail = [origin, frames, `Saved ${ago(project.saved)}`].filter(Boolean).join(' · ');
  const label = origin ? `${project.name} (${origin})` : project.name;
  return h('li', { class: 'project-card' },
    h('button', { type: 'button', class: 'project-open', 'aria-label': `Open ${label}`, onclick: () => a.openProject(project.id) },
      h('span', { class: 'project-preview' }, project.preview ? h('img', { src: project.preview, alt: '', loading: 'lazy' }) : icon('zip')),
      h('span', { class: 'project-caption' }, h('strong', {}, project.name), h('small', {}, detail))),
    h('div', { class: 'project-actions' },
      h('button', { type: 'button', class: 'btn ghost', 'aria-label': `Export ${label}`, onclick: () => a.exportProject(project.id) }, icon('save'), 'Export .tiedown'),
      h('button', { type: 'button', class: 'icon-btn', 'aria-label': `Remove ${label}`, title: 'Remove from this browser', onclick: () => a.removeProject(project) }, icon('trash'))));
}

function link(symbol: IconName, title: string, action: () => void): HTMLElement {
  return h('button', { type: 'button', class: 'home-link', onclick: action }, icon(symbol), h('span', {}, title), icon('next'));
}

export function homeScreen(a: HomeActions, projects: LibraryProject[], libraryUnavailable: boolean): HTMLElement {
  poster ??= samplePoster();
  return h('div', { class: 'home' },
    h('header', { class: 'home-top' },
      h('div', { class: 'brand' }, h('span', { class: 'logo', 'aria-hidden': 'true' }, icon('fill')), h('b', {}, 'TieDown')),
      h('div', { class: 'home-actions' },
        h('button', { type: 'button', class: 'btn ghost', onclick: a.manual }, icon('book'), 'Manual'),
        h('button', { type: 'button', class: 'btn primary', onclick: a.open }, icon('open'), 'Import project'))),
    h('main', { class: 'home-main' },
      h('section', { class: 'home-projects', 'aria-labelledby': 'projects-heading' },
        h('header', { class: 'home-heading' },
          h('h1', { id: 'projects-heading' }, 'Projects'),
          h('p', {}, 'Colour and light your finished animation.')),
        projects.length ? h('ul', { class: 'project-list' }, ...projects.map((p) => projectCard(a, p))) :
          h('div', { class: 'home-empty' }, icon('open'),
            h('h2', {}, libraryUnavailable ? 'Project storage is unavailable' : 'Open your first shot'),
            h('p', {}, libraryUnavailable ? 'You can still open shots and export project copies.' :
              'Drop a .tiedown, .2dope, picture sequence or ZIP here.'),
            h('button', { type: 'button', class: 'btn', onclick: a.open }, 'Browse files')),
      h('footer', { class: 'home-foot' }, 'Projects are saved in this browser. Export a copy to back up or move a shot.',
        h('span', { class: 'offline-ready muted', hidden: !navigator.serviceWorker?.controller }, ' · Available offline'))),
      h('aside', { class: 'home-learn', 'aria-labelledby': 'learn-heading' },
        h('h2', { id: 'learn-heading' }, 'Get started'),
        h('button', { type: 'button', class: 'card home-sample', onclick: a.sample },
          h('img', { src: poster, alt: '', width: 480, height: 270 }),
          h('span', { class: 'sample-info' }, icon('play'), h('span', {}, h('strong', {}, 'Try the sample'), h('small', {}, 'A head turn to fill and light')))),
        h('div', { class: 'home-links' },
          link('open', 'Open a shot', a.open),
          link('open', 'Open a picture folder', a.openFolder),
          link('tour', 'Take the tour', a.tour),
          link('book', 'Read the manual', a.manual)))));
}

function ago(t: number): string {
  const m = Math.round((Date.now() - t) / 60000);
  if (m < 1) return 'just now';
  if (m < 60) return `${m} min ago`;
  const hr = Math.round(m / 60);
  return hr < 48 ? `${hr} h ago` : `${Math.round(hr / 24)} days ago`;
}
