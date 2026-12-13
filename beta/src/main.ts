import './style.css';
import { totalFrames, type Project } from './core/project';
import { download } from './io/exportpng';
import { inspect, picturesToProject, type Found } from './io/importer';
import { listLibrary, readLibraryProject, removeLibraryProject, writeLibraryProject, type LibraryProject } from './io/library';
import { openProject, saveProject } from './io/projectfile';
import { layerToProject, type TwoDopeFile } from './io/twodope';
import { exportTwoDope } from './io/twodope-export';
import { listZip } from './io/zipread';
import { composeFrame, makeCanvas } from './render/render';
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
let active: { id: string; saved?: number; revision: number; origin?: LibraryProject['origin'] } | null = null;
let saveQueue = Promise.resolve();
let changingProject = false;
let sourceArchive: TwoDopeFile | null = null;
let exportingToTwoDope = false;

const picker = h('input', { type: 'file', multiple: true, hidden: true, 'aria-label': 'Open a project or shot', accept: '.2dope,.tiedown,.zip,image/png,image/jpeg,image/webp,.mp4,.mov,.gif,.psd' });
picker.addEventListener('change', () => { const f = [...(picker.files ?? [])]; picker.value = ''; if (f.length) void openFiles(f); });
document.body.append(picker);
const sourcePicker = h('input', { type: 'file', hidden: true, accept: '.2dope,.zip', 'aria-label': 'Original 2Dope file' });
document.body.append(sourcePicker);
sourcePicker.addEventListener('change', () => {
  const file = sourcePicker.files?.[0];
  sourcePicker.value = '';
  if (file) void sendToTwoDope(file);
});

const host = {
  get prefs() { return prefs; },
  setPrefs(p: Partial<Prefs>) { prefs = { ...prefs, ...p }; savePrefs(prefs); ws.renderAll(); },
  open: () => picker.click(),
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
  home: () => void projectAction(async () => {
    app.stop();
    const w = active && active.revision !== app.revision ? busy('Saving project') : null;
    try { if (await preserveCurrent()) await showHome(); } finally { w?.close(); }
  }),
  tour: () => showTour({ onSample: app.project ? undefined : host.sample }),
  manual: () => window.open('./manual.html', '_blank', 'noopener'),
};
const ws = new Workspace(app, host);

async function load(p: Project, entry?: LibraryProject, archive?: Blob): Promise<boolean> {
  if (!await preserveCurrent()) return false;
  active = entry ? { id: entry.id, saved: entry.saved, revision: entry.preview ? 0 : -1, origin: entry.origin } :
    { id: crypto.randomUUID(), revision: -1, origin: archive ? 'tiedown' : p.source.kind };
  app.load(p);
  app.mode = 'open';
  root.replaceChildren(ws.el);
  ws.reset();
  document.title = `${p.name} · TieDown`;
  if (!entry?.preview) {
    try { await checkpoint(archive); } catch (e) { toast(`Could not add to Projects. ${(e as Error).message} You can still export a copy.`, 6500); }
  }
  return true;
}

async function showHome(): Promise<void> {
  let projects: LibraryProject[] = [], libraryUnavailable = false;
  try { projects = await listLibrary(); } catch { libraryUnavailable = true; }
  root.replaceChildren(homeScreen({
    open: host.open, sample: host.sample, manual: host.manual,
    tour: () => showTour({ onSample: host.sample }),
    openProject: (id) => void projectAction(() => openFromLibrary(id)),
    exportProject: (id) => void projectAction(async () => {
      const { entry, blob } = await readLibraryProject(id);
      download(blob, projectFilename(entry.name));
      toast('Project copy downloaded.');
    }),
    removeProject: (entry) => void projectAction(() => removeFromLibrary(entry)),
  }, projects, libraryUnavailable));
  document.title = 'TieDown';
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

async function handle(found: Found): Promise<void> {
  const b = () => busy('Opening');
  if (found.kind === 'unsupported') { await ask('Can’t open that yet', found.message, [{ label: 'OK', value: 0, primary: true }], 0); return; }
  if (found.kind === 'tiedown') {
    const w = b();
    try { await load(await found.open(), undefined, found.archive); } finally { w.close(); }
    return;
  }
  if (found.kind === 'nested') {
    const pick = await ask('Which file?', 'This ZIP holds more than one project. Pick one to open.',
      found.choices.map((c, i) => ({ label: c.name, value: i, primary: i === 0 })), -1);
    if (pick < 0) return;
    const c = found.choices[pick]!;
    const blob = await c.blob();
    await handle(await inspect([new File([blob], c.name)]));
    return;
  }
  if (found.kind === '2dope') {
    const layers = found.file.layers;
    if (!layers.length) { toast('This 2Dope file has no drawings layer in its main shot.'); return; }
    let id = layers[0]!.id;
    if (layers.length > 1) {
      const pick = await ask('Which layer is your line art?',
        h('div', {}, h('p', {}, 'TieDown colours one drawings layer at a time. Pick the one with the character line art.'),
          h('p', { class: 'muted small' }, 'Hidden layers are listed too.')),
        layers.map((l, i) => ({ label: `${l.name} · ${l.drawings} drawings${l.visible ? '' : ' (hidden)'}`, value: i, primary: i === 0 })), -1);
      if (pick < 0) return;
      id = layers[pick]!.id;
    }
    const w = busy('Reading drawings');
    try {
      const project = await layerToProject(found.file, id, found.name, w.set);
      if (await load(project)) sourceArchive = found.file;
    } catch (e) { toast((e as Error).message, 5000); } finally { w.close(); }
    return;
  }
  // pictures
  const notes: string[] = [];
  if (found.missing.length) notes.push(`Numbers ${found.missing.slice(0, 6).join(', ')}${found.missing.length > 6 ? '…' : ''} are missing from the sequence.`);
  if (found.others) notes.push(`${found.others} other picture${found.others > 1 ? 's' : ''} with different names will be left out.`);
  if (notes.length) {
    const go = await ask(`Open ${found.items.length} pictures?`, h('div', {}, ...notes.map((n) => h('p', {}, n))),
      [{ label: 'Cancel', value: false }, { label: 'Open anyway', value: true, primary: true }], false);
    if (!go) return;
  }
  const w = busy('Reading pictures');
  try { await load(await picturesToProject(found, app.device.maxSide, w.set)); } catch (e) { toast((e as Error).message, 6000); } finally { w.close(); }
}

async function sendToTwoDope(original?: File): Promise<void> {
  const p = app.project;
  const archiveKey = p?.source.twoDope?.archiveKey;
  if (!p || !archiveKey || exportingToTwoDope) return;
  if (!original && sourceArchive?.archiveKey !== archiveKey) {
    sourcePicker.click();
    return;
  }
  exportingToTwoDope = true;
  const w = busy('Making 2Dope copy');
  try {
    let source = sourceArchive;
    if (original) {
      const found = await inspect([original]);
      if (found.kind !== '2dope') throw new Error('Choose the original .2dope project file.');
      source = found.file;
    }
    if (!source) throw new Error('Choose the original .2dope project file.');
    const blob = await exportTwoDope(p, source, structuredClone(app.exportChoice), w.set);
    sourceArchive = source;
    download(blob, `${p.name.replace(/[^\w-]+/g, '_') || 'shot'}_TieDown.2dope`);
    toast('Downloaded the 2Dope copy. Open it in 2Dope.');
  } catch (e) {
    toast(`Could not export to 2Dope. ${(e as Error).message}`, 6500);
  } finally {
    w.close();
    exportingToTwoDope = false;
  }
}

async function save(): Promise<void> {
  const p = app.project;
  if (!p) return;
  const revision = app.revision;
  const w = busy('Saving');
  try {
    const blob = await saveProject(p);
    if (app.project !== p || app.revision !== revision) throw new Error('The project changed during export. Try saving again.');
    download(blob, projectFilename(p.name));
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
  const painted = p.exposures.findIndex((e) => p.drawings[e.drawing]?.paint.some(Boolean));
  const canvas = makeCanvas(360, 204), x = canvas.getContext('2d')!;
  const frame = composeFrame(p, Math.max(painted, 0), { color: true, line: true, lights: true });
  const scale = Math.min(canvas.width / frame.width, canvas.height / frame.height);
  const w = frame.width * scale, h = frame.height * scale;
  x.fillStyle = '#e8ded6'; x.fillRect(0, 0, canvas.width, canvas.height);
  x.drawImage(frame, (canvas.width - w) / 2, (canvas.height - h) / 2, w, h);
  return canvas.toDataURL('image/webp', .8);
}

function checkpoint(archive?: Blob): Promise<void> {
  const p = app.project, current = active, requestedRevision = app.revision;
  if (!p || !current || current.revision === requestedRevision) return Promise.resolve();
  const job = saveQueue.then(async () => {
    if (active !== current || current.revision === app.revision) return;
    const revision = app.revision;
    const blob = archive && revision === requestedRevision ? archive : await saveProject(p);
    // Only commit an archive that represents one revision of this project.
    if (active !== current || app.revision !== revision) return;
    const preview = projectPreview(p);
    const saved = await writeLibraryProject({ id: current.id, name: p.name, frames: totalFrames(p), origin: current.origin, preview }, blob, current.saved);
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
