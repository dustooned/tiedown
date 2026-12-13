import './style.css';
import type { Project } from './core/project';
import { readAutosave, writeAutosave, type Autosaved } from './io/autosave';
import { download } from './io/exportpng';
import { inspect, picturesToProject, type Found } from './io/importer';
import { openProject, saveProject } from './io/projectfile';
import { layerToProject, type TwoDopeFile } from './io/twodope';
import { exportTwoDope } from './io/twodope-export';
import { listZip } from './io/zipread';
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
let saved: Autosaved | null = null;
let sourceArchive: TwoDopeFile | null = null;
let exportingToTwoDope = false;

const picker = h('input', { type: 'file', multiple: true, hidden: true, accept: '.2dope,.tiedown,.zip,image/png,image/jpeg,image/webp,.mp4,.mov,.gif,.psd' }) as HTMLInputElement;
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
  sample: () => { load(sampleProject()); app.setMode('fill'); toast('Sample loaded. Pick a swatch and click inside the face.', 4500); },
  save: () => void save(),
  sendToTwoDope: () => void sendToTwoDope(),
  home: () => void showHome(),
  tour: () => showTour({ onSample: app.project ? undefined : host.sample }),
  manual: () => window.open('./manual.html', '_blank', 'noopener'),
};
const ws = new Workspace(app, host);

function load(p: Project): void {
  app.load(p);
  app.mode = 'open';
  root.replaceChildren(ws.el);
  ws.reset();
  document.title = `${p.name} · TieDown`;
}

async function showHome(): Promise<void> {
  app.stop();
  if (app.project && app.dirty) await autosave();
  saved = await readAutosave();
  root.replaceChildren(homeScreen({
    open: host.open, sample: host.sample, manual: host.manual,
    tour: () => showTour({ onSample: host.sample }),
    resume: () => void resume(),
  }, saved));
  document.title = 'TieDown';
}

async function resume(): Promise<void> {
  if (!saved) return;
  const b = busy('Opening');
  try {
    const z = await listZip(saved.blob);
    const p = await openProject(z.entries);
    await z.close();
    load(p);
  } catch (e) { toast(`Could not open the autosave: ${(e as Error).message}`); } finally { b.close(); }
}

async function openFiles(files: File[]): Promise<void> {
  let found: Found;
  try { found = await inspect(files); } catch (e) { toast((e as Error).message, 5000); return; }
  await handle(found);
}

async function handle(found: Found): Promise<void> {
  const b = () => busy('Opening');
  if (found.kind === 'unsupported') { await ask('Can’t open that yet', found.message, [{ label: 'OK', value: 0, primary: true }], 0); return; }
  if (found.kind === 'tiedown') { const w = b(); try { load(await found.open()); } catch (e) { toast((e as Error).message); } finally { w.close(); } return; }
  if (found.kind === 'nested') {
    const pick = await ask('Which file?', 'This ZIP holds more than one project. Pick one to open.',
      found.choices.map((c, i) => ({ label: c.name, value: i, primary: i === 0 })), -1);
    if (pick < 0) return;
    const c = found.choices[pick]!;
    const blob = await c.blob();
    await openFiles([new File([blob], c.name)]);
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
      sourceArchive = found.file;
      load(project);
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
  try { load(await picturesToProject(found, app.device.maxSide, w.set)); } catch (e) { toast((e as Error).message, 6000); } finally { w.close(); }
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
  const w = busy('Saving');
  try {
    const blob = await saveProject(p);
    download(blob, `${p.name.replace(/[^\w-]+/g, '_') || 'shot'}.tiedown`);
    await writeAutosave(p.name, blob).catch(() => undefined);
    app.dirty = false;
    ws.renderAll();
    toast('Saved. Keep the .tiedown file next to your original.');
  } catch (e) { toast(`Save failed: ${(e as Error).message}`); } finally { w.close(); }
}

async function autosave(): Promise<void> {
  const p = app.project;
  if (!p || !app.dirty) return;
  try { await writeAutosave(p.name, await saveProject(p)); } catch { /* storage full or private mode: the manual Save still works */ }
}
setInterval(() => void autosave(), 60_000);
window.addEventListener('beforeunload', (e) => { if (app.dirty) e.preventDefault(); });

// drop files anywhere
window.addEventListener('dragover', (e) => { if (e.dataTransfer?.types.includes('Files')) { e.preventDefault(); document.body.classList.add('dropping'); } });
window.addEventListener('dragleave', (e) => { if (!e.relatedTarget) document.body.classList.remove('dropping'); });
window.addEventListener('drop', (e) => {
  document.body.classList.remove('dropping');
  const files = [...(e.dataTransfer?.files ?? [])];
  if (!files.length) return;
  e.preventDefault();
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
