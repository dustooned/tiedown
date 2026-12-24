import './style.css';
import { totalFrames, type LayerDraft, type Project } from './core/project';
import { refreshTwoDopeProject } from './core/source-refresh';
import { download } from './io/exportpng';
import { inspect, libraryImportGroups, picturesToProject, type Found } from './io/importer';
import { listLibrary, moveLibraryProject, readLibraryProject, removeLibraryFolder, removeLibraryProject, saveLibraryFolder, writeLibraryProject, type LibraryFolder, type LibraryProject } from './io/library';
import { openProject, saveProject } from './io/projectfile';
import { layerToProject, type TwoDopeFile } from './io/twodope';
import { exportTwoDope, exportTwoDopeLayers, validatePreviousCopy } from './io/twodope-export';
import { entryBytes, LIMITS, listZip } from './io/zipread';
import { openVideo, videoImportSize } from './io/video';
import { isOpaque, removeWhite } from './io/images';
import { composeFrame, makeCanvas } from './render/render';
import { layerBytes, SceneLayers, type SceneLayer } from './render/scene-layers';
import { sampleProject } from './sample';
import { App } from './ui/app';
import { ask, busy } from './ui/dialog';
import { h, toast } from './ui/dom';
import { homeScreen } from './ui/home';
import { loadPrefs, savePrefs, type Prefs } from './ui/prefs';
import { showTour } from './ui/tutorial';
import { Workspace } from './ui/workspace';

const root = document.getElementById('app')!;
const app = new App();
let prefs = loadPrefs();
let active: { id: string; saved?: number; revision: number; origin?: LibraryProject['origin']; folder?: string } | null = null;
let homeFolder: string | undefined;
let saveQueue = Promise.resolve();
let changingProject = false;
let sourceArchive: TwoDopeFile | null = null;
let exportingToTwoDope = false;
let sourceAction: 'send' | 'send-project' | 'layers' | 'refresh' | 'update' | 'context' | 'switch' = 'send';

const importTypes = '.2dope,.tiedown,.zip,image/png,image/jpeg,image/webp,.mp4,.mov,.m4v,.webm,.gif,.psd,.ora,.svg,.pdf';
const picker = h('input', { type: 'file', multiple: true, hidden: true, 'aria-label': 'Open a project or shot', accept: importTypes });
picker.addEventListener('change', () => { const f = [...(picker.files ?? [])]; picker.value = ''; if (f.length) void openFiles(f); });
const folderPicker = h('input', { type: 'file', webkitdirectory: true, multiple: true, hidden: true, 'aria-label': 'Open a shot folder' });
folderPicker.addEventListener('change', () => { const f = [...(folderPicker.files ?? [])]; folderPicker.value = ''; if (f.length) void openFiles(f); });
const libraryPicker = h('input', { type: 'file', multiple: true, hidden: true, 'aria-label': 'Import files into Projects', accept: importTypes });
libraryPicker.addEventListener('change', () => {
  const files = [...(libraryPicker.files ?? [])];
  libraryPicker.value = '';
  if (files.length) void importIntoLibrary(files, homeFolder);
});
document.body.append(picker, folderPicker, libraryPicker);
const sourcePicker = h('input', { type: 'file', hidden: true, accept: '.2dope,.zip', 'aria-label': 'Original 2Dope file' });
const returnPicker = h('input', { type: 'file', hidden: true, accept: '.2dope', 'aria-label': 'Returned 2Dope copy' });
document.body.append(sourcePicker, returnPicker);
sourcePicker.addEventListener('change', () => {
  const file = sourcePicker.files?.[0];
  sourcePicker.value = '';
  if (!file) return;
  if (sourceAction === 'layers') void projectAction(() => openAnotherLayer(file));
  else if (sourceAction === 'refresh') void projectAction(() => refreshSource(file));
  else if (sourceAction === 'context') void projectAction(() => showSceneContext(file));
  else if (sourceAction === 'switch') void projectAction(() => switchWorkingLayer(file));
  else if (sourceAction === 'update') void projectAction(async () => {
    const original = await inspect([file]);
    if (original.kind !== '2dope' || original.file.archiveKey !== app.project?.source.twoDope?.archiveKey) throw new Error('Choose the original 2Dope file for this shot.');
    sourceArchive = original.file;
    const pick = await ask('Choose the returned copy', 'The source matches. Now open the 2Dope copy you want to update.',
      [{ label: 'Cancel', value: false }, { label: 'Choose returned copy', value: true, primary: true }], false);
    if (pick) returnPicker.click();
  });
  else void sendToTwoDope(file, undefined, sourceAction === 'send-project');
});
returnPicker.addEventListener('change', () => {
  const file = returnPicker.files?.[0];
  returnPicker.value = '';
  if (file) void projectAction(() => updateReturnedShot(file));
});

const host = {
  get prefs() { return prefs; },
  setPrefs(p: Partial<Prefs>) { prefs = { ...prefs, ...p }; savePrefs(prefs); ws.renderAll(); },
  open: () => picker.click(),
  openAnotherLayer: () => {
    if (sourceArchive?.archiveKey === app.project?.source.twoDope?.archiveKey) void projectAction(() => openAnotherLayer());
    else { sourceAction = 'layers'; sourcePicker.click(); }
  },
  refreshSource: () => { sourceAction = 'refresh'; sourcePicker.click(); },
  toggleSceneContext: () => {
    const origin = app.project?.source.twoDope;
    if (!origin?.archiveKey) return;
    if (app.sceneContextOn) { ws.setSceneContext(); return; }
    if (sourceArchive?.archiveKey === origin.archiveKey) void projectAction(() => showSceneContext());
    else { sourceAction = 'context'; sourcePicker.click(); app.emit('panel'); }
  },
  switchLayer: () => void projectAction(() => switchWorkingLayer()),
  sample: () => void projectAction(async () => {
    const w = busy('Opening sample');
    try {
      if (await load(sampleProject())) {
        app.setMode('fill');
        toast('Sample loaded. Pick a swatch and click inside the face.', 4500);
      }
    } finally { w.close(); }
  }),
  save: () => void save(),
  sendToTwoDope: () => void sendToTwoDope(),
  sendProjectToTwoDope: () => void sendToTwoDope(undefined, undefined, true),
  updateReturnedShot: () => {
    if (sourceArchive?.archiveKey === app.project?.source.twoDope?.archiveKey) returnPicker.click();
    else { sourceAction = 'update'; sourcePicker.click(); }
  },
  home: () => void projectAction(async () => {
    app.stop();
    const w = active && active.revision !== app.revision ? busy('Saving project') : null;
    try { if (await preserveCurrent()) await showHome(); } finally { w?.close(); }
  }),
  tour: () => showTour({ onSample: app.project ? undefined : host.sample }),
  manual: () => window.open('./manual.html', '_blank', 'noopener'),
};
const ws = new Workspace(app, host);

if (import.meta.env.PROD && window.isSecureContext && navigator.serviceWorker) {
  navigator.serviceWorker.addEventListener('controllerchange', () => {
    const status = document.querySelector<HTMLElement>('.offline-ready');
    if (status) status.hidden = !navigator.serviceWorker.controller;
  });
  void navigator.serviceWorker.register('./sw.js').catch(() => {});
}

async function load(p: Project, entry?: LibraryProject, archive?: Blob): Promise<boolean> {
  if (!await preserveCurrent()) return false;
  active = entry ? { id: entry.id, saved: entry.saved, revision: entry.preview ? 0 : -1, origin: entry.origin } :
    { id: crypto.randomUUID(), revision: -1, origin: archive ? 'tiedown' : p.source.kind,
      folder: root.contains(ws.el) ? undefined : homeFolder };
  app.load(p);
  app.mode = 'open';
  root.replaceChildren(ws.el);
  ws.reset();
  document.title = `${p.layerSceneName ?? p.name} · TieDown`;
  if (!entry?.preview) {
    try { await checkpoint(archive); } catch (e) { toast(`Could not add to Projects. ${(e as Error).message} You can still export a copy.`, 6500); }
  }
  return true;
}

async function showHome(): Promise<void> {
  if (app.sceneContextOn) ws.setSceneContext();
  let projects: LibraryProject[] = [], folders: LibraryFolder[] = [], libraryUnavailable = false;
  try { ({ projects, folders } = await listLibrary()); } catch { libraryUnavailable = true; }
  const folder = folders.find((item) => item.id === homeFolder);
  homeFolder = folder?.id;
  root.replaceChildren(homeScreen({
    open: host.open, openFolder: () => folderPicker.click(), sample: host.sample, manual: host.manual,
    importFiles: () => libraryPicker.click(),
    importDropped: (files, destination) => void importIntoLibrary(files, destination),
    tour: () => showTour({ onSample: host.sample }),
    openProject: (id) => void projectAction(() => openFromLibrary(id)),
    exportProject: (id) => void projectAction(async () => {
      const { entry, blob } = await readLibraryProject(id);
      download(blob, projectFilename(entry.name));
      toast('Project copy downloaded.');
    }),
    removeProject: (entry) => void projectAction(() => removeFromLibrary(entry)),
    createFolder: () => void projectAction(() => editFolderName()),
    manageFolder: (item) => void projectAction(() => manageFolder(item)),
    viewFolder: (destination) => void projectAction(async () => {
      homeFolder = destination;
      await showHome();
      document.getElementById('projects-heading')?.focus();
    }),
    chooseFolder: (entry) => void projectAction(() => chooseProjectFolder(entry, folders)),
    moveProject: (id, destination) => void projectAction(() => moveProject(id, destination)),
  }, projects, folders, folder, libraryUnavailable));
  document.title = 'TieDown';
}

async function editFolderName(folder?: LibraryFolder): Promise<void> {
  const name = h('input', { type: 'text', value: folder?.name ?? '', maxlength: 80, 'aria-label': 'Folder name' });
  const confirmed = ask(folder ? 'Rename folder' : 'New folder', h('label', { class: 'field' }, 'Folder name', name),
    [{ label: 'Cancel', value: false }, { label: folder ? 'Rename' : 'Create', value: true, primary: true }], false);
  name.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' && !e.isComposing) name.closest('.dialog')?.querySelector<HTMLButtonElement>('footer .primary')?.click();
  });
  name.focus();
  name.select();
  if (!await confirmed || !name.value.trim()) return;
  await saveLibraryFolder(name.value, folder?.id);
  await showHome();
}

async function manageFolder(folder: LibraryFolder): Promise<void> {
  const action = await ask('Folder options', folder.name, [
    { label: 'Cancel', value: '' }, { label: 'Rename', value: 'rename' }, { label: 'Remove folder', value: 'remove' },
  ], '');
  if (action === 'rename') await editFolderName(folder);
  if (action !== 'remove') return;
  if (!await ask('Remove folder?', `Projects in “${folder.name}” will move back to Projects.`,
    [{ label: 'Cancel', value: false }, { label: 'Remove folder', value: true, primary: true }], false)) return;
  await removeLibraryFolder(folder.id);
  await showHome();
  toast('Folder removed. Its projects are in Projects.');
}

async function chooseProjectFolder(project: LibraryProject, folders: LibraryFolder[]): Promise<void> {
  const folder = h('select', { 'aria-label': 'Destination folder' }, h('option', { value: '' }, 'Projects'),
    ...folders.map((item) => h('option', { value: item.id, selected: item.id === project.folder }, item.name)));
  const confirmed = await ask(`Move ${project.name}`, h('label', { class: 'field' }, 'Destination folder', folder),
    [{ label: 'Cancel', value: false }, { label: 'Move', value: true, primary: true }], false);
  if (confirmed && (folder.value || undefined) !== project.folder) await moveProject(project.id, folder.value || undefined);
}

async function moveProject(id: string, destination?: string): Promise<void> {
  await moveLibraryProject(id, destination);
  await showHome();
  toast(destination ? 'Project moved to folder.' : 'Project moved to Projects.');
}

async function showSceneContext(file?: File): Promise<void> {
  const p = app.project, origin = p?.source.twoDope;
  if (!p || !origin?.archiveKey) return;
  const progress = busy('Opening live scene');
  try {
    const found = file && await inspect([file]);
    const source = found ? (found.kind === '2dope' ? found.file : undefined) : sourceArchive;
    if (source?.archiveKey !== origin.archiveKey) throw new Error('Choose the original 2Dope file for this shot.');
    const { openTwoDopeScene } = await import('./vendor/2dope-scene.js');
    const { layers, skipped, room } = await openSceneLayers(p.layerDrafts ?? [], origin.archiveKey, progress.set);
    if (app.project !== p) return;
    const context = openTwoDopeScene(JSON.stringify(source.file), origin.layerId, layers.map((layer) => layer.id), async (key) => {
      const entry = source.entries.get(key);
      return entry ? entryBytes(entry) : null;
    }, (app.device.profile === 'lite' ? 96 : 240) * 1024 * 1024, () => ws.refreshSceneContext(), (message) => toast(message));
    sourceArchive = source;
    ws.setSceneContext(context, new SceneLayers(layers, room));
    if (skipped.length) toast(`${skipped.join(', ')} ${skipped.length === 1 ? 'shows its' : 'show their'} original 2Dope artwork here. This shot is too large to preview every edit at once on this device.`, 6500);
  } catch (error) {
    app.emit('panel');
    throw error;
  } finally { progress.close(); }
}

/** Open the other edited layers for the live scene, within what this device can hold. The saved layers are only read. */
async function openSceneLayers(drafts: readonly LayerDraft[], archiveKey: string, progress: (done: number, all: number) => void) {
  const layers: SceneLayer[] = [], skipped: string[] = [];
  let room = (app.device.profile === 'lite' ? 192 : 768) * 1024 * 1024;
  for (const [i, draft] of drafts.entries()) {
    progress(i, drafts.length);
    const project = await openLayerDraft(draft, archiveKey), bytes = layerBytes(project);
    if (bytes > room) { skipped.push(draft.name); continue; }
    room -= bytes;
    layers.push({ id: draft.id, name: draft.name, project });
  }
  return { layers, skipped, room };
}

async function projectAction(action: () => Promise<void>): Promise<void> {
  if (changingProject) return;
  changingProject = true;
  try { await action(); }
  catch (e) { toast((e as Error).message, 5000); }
  finally { changingProject = false; }
}

async function openFromLibrary(id: string): Promise<void> {
  const w = busy('Opening project');
  try {
    const { entry, blob } = await readLibraryProject(id);
    const z = await listZip(blob);
    try { await load(await openProject(z.entries), entry, blob); } finally { await z.close(); }
  } finally { w.close(); }
}

async function removeFromLibrary(entry: LibraryProject): Promise<void> {
  const remove = await ask('Remove project?', `Remove “${entry.name}” from this browser? Downloaded project files are kept.`,
    [{ label: 'Cancel', value: false, primary: true }, { label: 'Remove', value: true }], false);
  if (!remove) return;
  await removeLibraryProject(entry);
  if (active?.id === entry.id) {
    active = null;
    app.project = null;
    app.dirty = false;
    sourceArchive = null;
  }
  await showHome();
  toast('Project removed.');
}

function openFiles(files: File[]): Promise<void> {
  return projectAction(async () => handle(await inspect(files)));
}

interface LibraryImport { folder?: string; total: number; errors: string[] }

function importIntoLibrary(files: File[], folder?: string): Promise<void> {
  return projectAction(async () => {
    const target: LibraryImport = { folder, total: 0, errors: [] };
    for (const group of libraryImportGroups(files)) {
      try { await handle(await inspect(group), target); }
      catch (e) { target.errors.push(`${group[0]!.name} · ${(e as Error).message}`); }
    }
    await showHome();
    if (target.total) toast(`${target.total} ${target.total === 1 ? 'project' : 'projects'} added.`);
    if (target.errors.length) await ask('Some files could not be imported', h('ul', { class: 'import-results' },
      ...target.errors.slice(0, 12).map((message) => h('li', {}, message)),
      target.errors.length > 12 ? h('li', {}, `${target.errors.length - 12} more files could not be read.`) : null),
      [{ label: 'Done', value: undefined, primary: true }], undefined);
  });
}

async function receiveImport(p: Project, target?: LibraryImport, archive?: Blob, source?: TwoDopeFile): Promise<boolean> {
  if (!target) {
    if (!await load(p, undefined, archive)) return false;
    if (source) sourceArchive = source;
    return true;
  }
  const blob = archive ?? await saveProject(p);
  await writeLibraryProject({ id: crypto.randomUUID(), name: p.layerSceneName ?? p.name, frames: totalFrames(p),
    origin: archive ? 'tiedown' : p.source.kind, preview: projectPreview(p), folder: target.folder }, blob);
  target.total++;
  return true;
}

async function handle(found: Found, target?: LibraryImport, depth = 0): Promise<void> {
  const b = () => busy('Opening');
  if (found.kind === 'unsupported') {
    if (target) throw new Error(found.message);
    await ask('Can’t open that yet', found.message, [{ label: 'OK', value: 0, primary: true }], 0);
    return;
  }
  if (found.kind === 'tiedown') {
    const w = b();
    try { await receiveImport(await found.open(), target, found.archive); } finally { w.close(); }
    return;
  }
  if (found.kind === 'nested') {
    try {
      if (depth >= 3) throw new Error('Open the project files from inside this ZIP first.');
      const openChoice = async (choice: (typeof found.choices)[number]) =>
        handle(await inspect([new File([await choice.blob()], choice.name)]), target, depth + 1);
      if (target) {
        for (const choice of found.choices) {
          try { await openChoice(choice); }
          catch (e) { target.errors.push(`${choice.name} · ${(e as Error).message}`); }
        }
      } else {
        const pick = await ask('Which file?', 'Pick the project to open from this ZIP.',
          found.choices.map((c, i) => ({ label: c.name, value: i, primary: i === 0 })), -1);
        if (pick >= 0) await openChoice(found.choices[pick]!);
      }
    } finally { await found.close(); }
    return;
  }
  if (found.kind === 'video') { await importMovie(found.file, target); return; }
  if (found.kind === 'document') {
    const w = busy('Reading artwork');
    try {
      const { openDocument } = await import('./io/document-import');
      await receiveImport(await openDocument(found.file, app.device.maxSide, w.set), target);
    } finally { w.close(); }
    return;
  }
  if (found.kind === '2dope') {
    const layers = found.file.layers;
    if (!layers.length) { await found.close(); throw new Error('This 2Dope file has no drawings layer in its main shot.'); }
    let id = layers[0]!.id;
    if (layers.length > 1) {
      const pick = await ask('Which layer is your line art?',
        h('div', {}, h('p', {}, 'TieDown colours one drawings layer at a time. Pick the one with the character line art.'),
          h('p', { class: 'muted small' }, 'Hidden layers are listed too.')),
        layers.map((l, i) => ({ label: `${l.name} · ${l.drawings} drawings${l.visible ? '' : ' (hidden)'}`, value: i, primary: i === 0 })), -1);
      if (pick < 0) { await found.close(); return; }
      id = layers[pick]!.id;
    }
    const w = busy('Reading drawings');
    let keepSource = false;
    try {
      const project = await layerToProject(found.file, id, found.name, w.set);
      if (layers.length > 1) project.name += ` · ${layers.find((layer) => layer.id === id)!.name}`;
      keepSource = await receiveImport(project, target, undefined, found.file) && !target;
    } finally { w.close(); if (!keepSource) await found.close(); }
    return;
  }
  // pictures
  const notes: string[] = [];
  if (found.missing.length) notes.push(`Numbers ${found.missing.slice(0, 6).join(', ')}${found.missing.length > 6 ? '…' : ''} are missing from the sequence.`);
  if (found.others) notes.push(`${found.others} other picture${found.others > 1 ? 's' : ''} with different names will be left out.`);
  if (notes.length) {
    const go = await ask(`Open ${found.items.length} pictures?`, h('div', {}, ...notes.map((n) => h('p', {}, n))),
      [{ label: 'Cancel', value: false }, { label: 'Open anyway', value: true, primary: true }], false);
    if (!go) { await found.close?.(); return; }
  }
  const w = busy('Reading pictures');
  try { await receiveImport(await picturesToProject(found, app.device.maxSide, w.set), target); } finally { w.close(); await found.close?.(); }
}

async function importMovie(file: File, target?: LibraryImport): Promise<void> {
  const reading = busy('Reading video');
  let movie: Awaited<ReturnType<typeof openVideo>>;
  try { movie = await openVideo(file); } finally { reading.close(); }
  try {
    const rate = h('select', { 'aria-label': 'Import frame rate' }, ...[12, 24, 25, 30, 60].map((fps) =>
      h('option', { value: fps, selected: fps === movie.fps }, `${fps} fps`)));
    const lift = h('input', { type: 'checkbox', checked: true });
    const sample = makeCanvas(movie.preview.width, movie.preview.height), g = sample.getContext('2d')!;
    const original = movie.preview.getContext('2d')!.getImageData(0, 0, sample.width, sample.height);
    const summary = h('p', { class: 'muted' });
    const update = () => {
      const count = movie.frames(Number(rate.value)), size = videoImportSize(movie.w, movie.h, count, app.device.maxSide);
      summary.textContent = `${count} frames · ${size[0]} × ${size[1]}`;
      g.putImageData(lift.checked && isOpaque(original) ? removeWhite(original) : original, 0, 0);
    };
    rate.onchange = lift.onchange = update; update();
    const accept = await ask('Open video', h('div', {},
      h('label', { class: 'field' }, h('span', {}, 'Import frame rate'), rate),
      h('label', { class: 'toggle' }, lift, h('span', {}, 'Lift white background on opaque frames')),
      h('div', { class: 'video-import-preview' }, sample), summary), [
      { label: 'Cancel', value: false }, { label: 'Import drawings', value: true, primary: true },
    ], false);
    if (!accept) return;
    const w = busy('Sampling video frames');
    try { await receiveImport(await movie.importShot(Number(rate.value), app.device.maxSide, lift.checked, w.set), target); } finally { w.close(); }
  } finally { movie.close(); }
}

async function sendToTwoDope(original?: File, previous?: TwoDopeFile, wholeProject = false): Promise<void> {
  const p = app.project;
  const origin = p?.source.twoDope, archiveKey = origin?.archiveKey;
  if (!p || !archiveKey || exportingToTwoDope) return;
  if (!original && sourceArchive?.archiveKey !== archiveKey) {
    sourceAction = wholeProject ? 'send-project' : 'send';
    sourcePicker.click();
    return;
  }
  exportingToTwoDope = true;
  const choice = structuredClone(app.exportChoice), revision = app.revision;
  const w = busy(wholeProject ? 'Returning project layers to 2Dope' : 'Making 2Dope copy');
  try {
    let source = sourceArchive;
    if (original) {
      const found = await inspect([original]);
      if (found.kind !== '2dope') throw new Error('Choose the original .2dope project file.');
      source = found.file;
    }
    if (source?.archiveKey !== archiveKey) throw new Error('Choose the original .2dope project file.');
    const blob = wholeProject ? await exportTwoDopeLayers([
      { id: origin.layerId, name: origin.layerName ?? p.name, open: () => p },
      ...(p.layerDrafts ?? []).map((draft) => ({ id: draft.id, name: draft.name, open: () => openLayerDraft(draft, archiveKey) })),
    ], source, choice, w.set) : await exportTwoDope(p, source, choice, w.set, previous);
    if (app.project !== p || app.revision !== revision) throw new Error('The project changed during export. Try exporting again.');
    sourceArchive = source;
    const name = wholeProject ? p.layerSceneName ?? source.file.name : p.name;
    download(blob, `${name.replace(/[^\w-]+/g, '_') || 'shot'}_TieDown.2dope`);
    toast('Downloaded the 2Dope copy. Open it in 2Dope.');
  } catch (e) {
    toast(`Could not export to 2Dope. ${(e as Error).message}`, 6500);
  } finally {
    w.close();
    exportingToTwoDope = false;
  }
}

async function updateReturnedShot(file: File): Promise<void> {
  const source = sourceArchive, origin = app.project?.source.twoDope;
  if (!origin || !source || source.archiveKey !== origin.archiveKey) return;
  const previous = await inspect([file]);
  if (previous.kind !== '2dope') throw new Error('Choose the previously returned 2Dope file.');
  const update = validatePreviousCopy(source, previous.file, origin.layerId) !== undefined;
  const accepted = await ask(update ? 'Update the returned lighting?' : 'Add this layer to the returned copy?',
    update ? 'A new download uses the current TieDown lighting. The previous precomp stays in the project bin, and edits in the rest of the 2Dope shot travel with the copy.' :
      'The new download adds a TieDown precomp for this source layer and keeps the other characters and edits in the returned shot.', [
    { label: 'Cancel', value: false, primary: true }, { label: 'Download updated copy', value: true },
  ], false);
  if (accepted) await sendToTwoDope(undefined, previous.file);
}

async function openAnotherLayer(original?: File): Promise<void> {
  const p = app.project, origin = p?.source.twoDope;
  if (!p || !origin) return;
  const found = original ? await inspect([original]) : null;
  const source = found?.kind === '2dope' ? found.file : original ? null : sourceArchive;
  if (!source || source.archiveKey !== origin.archiveKey) throw new Error('Choose the original 2Dope file for this shot.');
  const layers = source.layers.filter((layer) => layer.id !== origin.layerId);
  if (!layers.length) { toast('This shot has one drawings layer.'); return; }
  const picked = await ask('Open another layer', 'This layer opens as a separate TieDown project.',
    layers.map((layer) => ({ label: `${layer.name} · ${layer.drawings} drawings`, value: layer })), null);
  if (!picked) return;
  const w = busy('Reading drawings');
  try {
    const next = await layerToProject(source, picked.id, p.source.name, w.set);
    next.name = `${source.file.name || p.name} · ${picked.name}`;
    if (await load(next)) sourceArchive = source;
  } finally { w.close(); }
}

async function openLayerDraft(draft: LayerDraft, archiveKey: string): Promise<Project> {
  const zip = await listZip(draft.archive);
  try {
    const project = await openProject(zip.entries);
    const origin = project.source.twoDope;
    if (origin?.archiveKey !== archiveKey || origin.layerId !== draft.id) throw new Error('This saved layer belongs to a different source shot.');
    return project;
  } finally { await zip.close(); }
}

async function switchWorkingLayer(original?: File): Promise<void> {
  const p = app.project, origin = p?.source.twoDope;
  if (!p || !origin?.archiveKey) return;
  const found = original && await inspect([original]);
  if (found && (found.kind !== '2dope' || found.file.archiveKey !== origin.archiveKey)) {
    throw new Error('Choose the original 2Dope file for this scene.');
  }
  if (found?.kind === '2dope') sourceArchive = found.file;
  const source = sourceArchive?.archiveKey === origin.archiveKey ? sourceArchive : undefined;
  const drafts = p.layerDrafts ?? [];
  const connect = () => { sourceAction = 'switch'; sourcePicker.click(); };
  if (!source && !drafts.length) { connect(); return; }
  const layers = source ? source.layers.filter((layer) => layer.id !== origin.layerId) : drafts;
  if (!layers.length) { toast('This shot has one editable drawings layer.'); return; }
  app.stop();
  const choices = layers.map((layer) => ({ label: layer.name, value: { id: layer.id } }));
  const choice = await ask('Which layer do you want to edit?', 'Each layer keeps its own fills, lights and approvals in this TieDown project.',
    [...choices, ...(!source ? [{ label: 'Connect original 2Dope file', value: { id: '' } }] : []),
      { label: 'Cancel', value: null }], null);
  if (!choice) return;
  if (!choice.id) { connect(); return; }
  const pick = layers.find((layer) => layer.id === choice.id)!;
  const currentFrame = origin.firstFrame + app.frame, currentMode = app.mode, contextOn = app.sceneContextOn;
  const revision = app.revision;
  const w = busy('Switching layers');
  try {
    const draft = drafts.find((other) => other.id === pick.id);
    const next = draft ? await openLayerDraft(draft, origin.archiveKey) : await layerToProject(source!, pick.id, p.source.name, w.set);
    const sceneName = p.layerSceneName ?? source?.file.name ?? p.source.name.replace(/\.2dope$/i, '');
    if (!draft) next.name = `${sceneName} · ${pick.name}`;
    next.layerSceneName = sceneName;
    const archive = await saveProject({ ...p, layerDrafts: undefined, layerSceneName: undefined });
    if (archive.size > LIMITS.file) throw new Error('This layer is too large to keep in a shared project. Open the other layer as a separate project.');
    const previousName = origin.layerName ?? source?.layers.find((layer) => layer.id === origin.layerId)?.name ?? p.name;
    next.layerDrafts = [...drafts.filter((other) => other !== draft), { id: origin.layerId, name: previousName, archive }];
    if (app.project !== p || app.revision !== revision) throw new Error('The current layer changed during the switch. Try again.');
    app.load(next);
    app.revision = revision + 1;
    app.dirty = true;
    app.setFrame(currentFrame - next.source.twoDope!.firstFrame);
    app.setMode(currentMode);
    ws.reset();
    document.title = `${sceneName} · TieDown`;
    try { await checkpoint(); } catch { toast('The layers are open. Export a project copy to save the changes.'); }
    if (contextOn && source) await showSceneContext();
  } finally { w.close(); }
}

async function refreshSource(file: File): Promise<void> {
  const current = app.project, origin = current?.source.twoDope;
  if (!current || !origin) return;
  const found = await inspect([file]);
  if (found.kind !== '2dope') throw new Error('Choose the revised 2Dope source project.');
  const source = found.file;
  if (source.archiveKey === origin.archiveKey) { toast('This is already the source for this project.'); return; }
  let layer = source.layers.find((candidate) => candidate.id === origin.layerId);
  if (!layer) {
    if (!source.layers.length) throw new Error('The revised shot has no drawings to match.');
    layer = await ask('Which layer was revised?', 'Choose the drawings layer to compare with this TieDown project.',
      source.layers.map((candidate) => ({ label: candidate.name, value: candidate })), undefined);
    if (!layer) return;
  }
  const w = busy('Matching revised drawings');
  let result: ReturnType<typeof refreshTwoDopeProject>;
  let missingDrafts = 0, refreshedDrawings = 0, flaggedDraftDrawings = 0;
  try {
    result = refreshTwoDopeProject(current, await layerToProject(source, layer.id, found.name, w.set));
    const layerDrafts: LayerDraft[] = [];
    for (const draft of current.layerDrafts ?? []) {
      const revised = source.layers.find((candidate) => candidate.id === draft.id && candidate.id !== layer.id);
      if (!revised) { missingDrafts++; continue; }
      const old = await openLayerDraft(draft, origin.archiveKey!);
      const rematched = refreshTwoDopeProject(old, await layerToProject(source, revised.id, found.name, w.set));
      const archive = await saveProject(rematched.project);
      if (archive.size > LIMITS.file) throw new Error('A revised layer is too large to save in this project.');
      layerDrafts.push({ id: revised.id, name: revised.name, archive });
      refreshedDrawings += rematched.matched;
      flaggedDraftDrawings += rematched.flagged;
    }
    if (layerDrafts.length) {
      result.project.layerDrafts = layerDrafts;
      result.project.layerSceneName = `${current.layerSceneName ?? source.file.name} · Revised`;
    }
  }
  finally { w.close(); }
  const copy = await ask('Review source refresh', h('div', {},
    h('p', {}, `${result.matched} of ${result.project.drawings.length} drawings matched. ${result.flagged} need review in Check.`),
    result.skippedKeys ? h('p', {}, `${result.skippedKeys} lighting key${result.skippedKeys === 1 ? '' : 's'} need a new match.`) : null,
    result.project.layerDrafts?.length ? h('p', {}, `Other layers kept ${refreshedDrawings} matched drawings and have ${flaggedDraftDrawings} to review.`) : null,
    missingDrafts ? h('p', {}, `${missingDrafts} layer${missingDrafts === 1 ? '' : 's'} could not be matched and will stay in the original project.`) : null,
    h('p', {}, 'This opens a revised copy alongside your current project.')), [
    { label: 'Cancel', value: false }, { label: 'Open revised copy', value: true, primary: true },
  ], false);
  if (copy && await load(result.project)) { sourceArchive = source; app.setMode('check'); }
}

async function save(): Promise<void> {
  const p = app.project;
  if (!p) return;
  const revision = app.revision;
  const w = busy('Saving');
  try {
    const blob = await saveProject(p);
    if (app.project !== p || app.revision !== revision) throw new Error('The project changed during export. Try saving again.');
    download(blob, projectFilename(p.layerSceneName ?? p.name));
    await checkpoint(blob).catch(() => undefined);
    if (app.project === p && app.revision === revision) {
      app.dirty = false;
      ws.renderAll();
    }
    toast('Saved. Keep the .tiedown file next to your original.');
  } catch (e) { toast(`Save failed: ${(e as Error).message}`); } finally { w.close(); }
}

function projectFilename(name: string): string {
  return `${name.replace(/[^\w-]+/g, '_') || 'shot'}.tiedown`;
}

function projectPreview(p: Project): string | undefined {
  if (!p.exposures[0]) return undefined;
  try {
    const painted = p.exposures.findIndex((e) => p.drawings[e.drawing]?.paint.some(Boolean));
    const canvas = makeCanvas(360, 204), x = canvas.getContext('2d')!;
    const frame = composeFrame(p, Math.max(painted, 0), { color: true, line: true, lights: true });
    const scale = Math.min(canvas.width / frame.width, canvas.height / frame.height);
    const w = frame.width * scale, h = frame.height * scale;
    x.fillStyle = '#e8ded6'; x.fillRect(0, 0, canvas.width, canvas.height);
    x.drawImage(frame, (canvas.width - w) / 2, (canvas.height - h) / 2, w, h);
    return canvas.toDataURL('image/webp', .8);
  } catch (error) {
    // A failed thumbnail must not prevent writing the editable archive.
    console.warn('Could not render the project thumbnail.', error);
    return undefined;
  }
}

function checkpoint(archive?: Blob): Promise<void> {
  const p = app.project, current = active, requestedRevision = app.revision;
  if (!p || !current || current.revision === requestedRevision) return Promise.resolve();
  const job = saveQueue.then(async () => {
    if (active !== current || app.project !== p || current.revision === app.revision) return;
    const revision = app.revision;
    const blob = archive && revision === requestedRevision ? archive : await saveProject(p);
    // Only commit an archive that represents one revision of this project.
    if (active !== current || app.project !== p || app.revision !== revision) return;
    const preview = projectPreview(p);
    const saved = await writeLibraryProject({ id: current.id, name: p.layerSceneName ?? p.name, frames: totalFrames(p), origin: current.origin, preview, folder: current.folder }, blob, current.saved);
    current.revision = revision;
    current.saved = saved.saved;
  });
  saveQueue = job.catch(() => undefined);
  return job;
}

async function preserveCurrent(): Promise<boolean> {
  try {
    while (active && active.revision !== app.revision) await checkpoint();
    return true;
  } catch (e) {
    if (!app.dirty) return true;
    toast(`Could not save to Projects. ${(e as Error).message} Export a project copy before leaving.`, 6500);
    return false;
  }
}

setInterval(() => { void checkpoint().catch(() => undefined); }, 60_000);
window.addEventListener('beforeunload', (e) => { if (app.dirty && active?.revision !== app.revision) e.preventDefault(); });

// drop files anywhere
window.addEventListener('dragover', (e) => { if (e.dataTransfer?.types.includes('Files')) { e.preventDefault(); document.body.classList.add('dropping'); } });
window.addEventListener('dragleave', (e) => { if (!e.relatedTarget) document.body.classList.remove('dropping'); });
window.addEventListener('drop', (e) => {
  document.body.classList.remove('dropping');
  const files = [...(e.dataTransfer?.files ?? [])];
  if (!files.length) return;
  e.preventDefault();
  if (document.querySelector('.backdrop')) return;
  void openFiles(files);
});

window.addEventListener('keydown', (e) => {
  if (document.querySelector('.backdrop')) return;
  if (!app.project || !root.contains(ws.el)) return;
  if (ws.key(e)) e.preventDefault();
});

void showHome().then(() => {
  if (!prefs.tourDone) {
    prefs = { ...prefs, tourDone: true };
    savePrefs(prefs);
    showTour({ onSample: host.sample });
  }
});
