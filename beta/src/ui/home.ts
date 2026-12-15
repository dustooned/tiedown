/** The local project browser and routes into the sample, tour and manual. */
import type { LibraryFolder, LibraryProject } from '../io/library';
import { samplePoster } from '../sample';
import { art } from './art';
import { h } from './dom';
import { icon, type IconName } from './icons';

export interface HomeActions {
  open(): void;
  openFolder(): void;
  importFiles(): void;
  importDropped(files: File[], folder?: string): void;
  sample(): void;
  tour(): void;
  manual(): void;
  openProject(id: string): void;
  exportProject(id: string): void;
  removeProject(entry: LibraryProject): void;
  createFolder(): void;
  manageFolder(folder: LibraryFolder): void;
  viewFolder(folder?: string): void;
  chooseFolder(project: LibraryProject): void;
  moveProject(id: string, folder?: string): void;
}

const ORIGINS = { tiedown: '.tiedown', '2dope': '.2dope', images: 'Pictures', sample: 'Sample' };
const PROJECT_DRAG = 'application/x-tiedown-project';
let poster: string | undefined;

function projectCard(a: HomeActions, project: LibraryProject, canMove: boolean): HTMLElement {
  const origin = project.origin && ORIGINS[project.origin];
  const frames = project.frames && `${project.frames} ${project.frames === 1 ? 'frame' : 'frames'}`;
  const detail = [origin, frames, `Saved ${ago(project.saved)}`].filter(Boolean).join(' · ');
  const label = origin ? `${project.name} (${origin})` : project.name;
  return h('li', { class: 'project-card', draggable: 'true', ondragstart: (e: Event) => {
    const data = (e as DragEvent).dataTransfer;
    if (e.target !== e.currentTarget || !data) return;
    data.effectAllowed = 'move';
    data.setData(PROJECT_DRAG, project.id);
  } },
    h('button', { type: 'button', class: 'project-open', 'aria-label': `Open ${label}`, onclick: () => a.openProject(project.id) },
      h('span', { class: 'project-preview' }, project.preview ? h('img', { src: project.preview, alt: '', loading: 'lazy', draggable: 'false' }) : art('noPreview', 'preview-art')),
      h('span', { class: 'project-caption' }, h('strong', {}, project.name), h('small', {}, detail))),
    h('div', { class: 'project-actions' },
      h('button', { type: 'button', class: 'btn ghost', 'aria-label': `Export ${label}`, onclick: () => a.exportProject(project.id) }, icon('save'), 'Export .tiedown'),
      canMove ? h('button', { type: 'button', class: 'btn ghost', 'aria-label': `Move ${label}`, title: 'Move to folder', onclick: () => a.chooseFolder(project) }, 'Move') : null,
      h('button', { type: 'button', class: 'icon-btn', 'aria-label': `Remove ${label}`, title: 'Remove from this browser', onclick: () => a.removeProject(project) }, icon('trash'))));
}

function folderMenu(a: HomeActions, folder: LibraryFolder): HTMLButtonElement {
  return h('button', { class: 'icon-btn', type: 'button', 'aria-label': `Manage folder ${folder.name}`,
    title: 'Folder options', onclick: () => a.manageFolder(folder) }, icon('more'));
}

function folderCard(a: HomeActions, folder: LibraryFolder, count: number): HTMLElement {
  return h('li', { class: 'folder-card', 'data-project-drop': folder.id },
    h('button', { class: 'folder-open', type: 'button', 'aria-label': `Open folder ${folder.name}`, onclick: () => a.viewFolder(folder.id) },
      icon('folder'), h('span', {}, h('strong', {}, folder.name), h('small', {}, `${count} ${count === 1 ? 'project' : 'projects'}`))),
    folderMenu(a, folder));
}

function link(symbol: IconName, title: string, action: () => void): HTMLElement {
  return h('button', { type: 'button', class: 'home-link', onclick: action }, icon(symbol), h('span', {}, title), icon('next'));
}

export function homeScreen(a: HomeActions, projects: LibraryProject[], folders: LibraryFolder[], folder: LibraryFolder | undefined, libraryUnavailable: boolean): HTMLElement {
  poster ??= samplePoster();
  const counts = new Map(folders.map((item) => [item.id, 0]));
  for (const project of projects) if (project.folder && counts.has(project.folder)) counts.set(project.folder, counts.get(project.folder)! + 1);
  const visible = projects.filter((project) => folder ? project.folder === folder.id : !project.folder || !counts.has(project.folder));
  const main = h('div', { class: 'home' },
    h('header', { class: 'home-top' },
      h('div', { class: 'brand' }, h('span', { class: 'logo', 'aria-hidden': 'true' }, icon('fill')), h('b', {}, 'TieDown')),
      h('div', { class: 'home-actions' },
        h('button', { type: 'button', class: 'btn ghost', onclick: a.manual }, icon('book'), 'Manual'),
        h('button', { type: 'button', class: 'btn primary', onclick: libraryUnavailable ? a.open : a.importFiles }, icon('open'), 'Import files'))),
    h('main', { class: 'home-main' },
      h('section', { class: 'home-projects', 'aria-labelledby': 'projects-heading' },
        folder ? h('nav', { class: 'project-path', 'aria-label': 'Project folder' },
          h('button', { type: 'button', class: 'btn ghost', 'data-project-drop': '', onclick: () => a.viewFolder() }, icon('home'), 'Projects'),
          icon('next'), h('span', { 'aria-current': 'page' }, folder.name)) : null,
        h('header', { class: 'home-heading' },
          h('h1', { id: 'projects-heading', tabindex: -1 }, folder?.name ?? 'Projects'),
          folder ? folderMenu(a, folder) : libraryUnavailable ? null :
            h('button', { type: 'button', class: 'btn', onclick: a.createFolder }, icon('plus'), 'New folder')),
        !folder && folders.length ? h('ul', { class: 'folder-list', 'aria-label': 'Folders' },
          ...folders.map((item) => folderCard(a, item, counts.get(item.id)!))) : null,
        visible.length ? h('ul', { class: 'project-list', 'aria-label': 'Saved projects' }, ...visible.map((p) => projectCard(a, p, folders.length > 0))) : null,
        h('button', { type: 'button', class: 'library-drop',
          onclick: libraryUnavailable ? a.open : a.importFiles }, icon('open'),
          h('span', {}, h('strong', {}, libraryUnavailable ? 'Browse files' : visible.length ? 'Add projects' : 'Drop files here or browse'),
            h('small', {}, libraryUnavailable ? 'Project storage is unavailable. You can still open shots and export copies.' :
              'TieDown or 2Dope projects, ZIPs, artwork and picture sequences'))),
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
  if (!libraryUnavailable) bindDrops(main, a, folder?.id);
  return main;
}

function bindDrops(home: HTMLElement, a: HomeActions, folder?: string): void {
  let hover: HTMLElement | null = null;
  const mark = (target: HTMLElement | null) => {
    if (target === hover) return;
    hover?.classList.remove('drop-target');
    target?.classList.add('drop-target');
    hover = target;
  };
  const dropTarget = (e: DragEvent) => (e.target as Element).closest<HTMLElement>('[data-project-drop]');
  home.addEventListener('dragover', (e) => {
    const data = e.dataTransfer;
    if (!data || document.querySelector('.backdrop')) return;
    const target = dropTarget(e);
    const files = data.types.includes('Files'), project = data.types.includes(PROJECT_DRAG);
    if (!files && !(project && target)) { mark(null); return; }
    e.preventDefault();
    e.stopPropagation();
    data.dropEffect = files ? 'copy' : 'move';
    mark(target ?? home.querySelector('.library-drop'));
  });
  home.addEventListener('dragleave', (e) => { if (!(e.relatedTarget instanceof Node) || !home.contains(e.relatedTarget)) mark(null); });
  home.addEventListener('dragend', () => mark(null));
  home.addEventListener('drop', (e) => {
    mark(null);
    const data = e.dataTransfer;
    if (!data || document.querySelector('.backdrop')) return;
    const target = dropTarget(e);
    const destination = target ? target.dataset.projectDrop || undefined : folder;
    const files = [...data.files];
    const project = data.getData(PROJECT_DRAG);
    if (!files.length && !(target && project)) return;
    e.preventDefault();
    e.stopPropagation();
    if (files.length) a.importDropped(files, destination);
    else a.moveProject(project, destination);
  });
}

function ago(t: number): string {
  const m = Math.round((Date.now() - t) / 60000);
  if (m < 1) return 'just now';
  if (m < 60) return `${m} min ago`;
  const hr = Math.round(m / 60);
  return hr < 48 ? `${hr} h ago` : `${Math.round(hr / 24)} days ago`;
}
