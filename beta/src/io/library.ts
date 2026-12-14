/** The local project list and its editable archives are saved together in IndexedDB. */
import type { Project } from '../core/project';

const DB = 'tiedown', PROJECTS = 'projects', FILES = 'project-files', FOLDERS = 'folders';

export interface LibraryFolder { id: string; name: string }

export interface LibraryProject {
  id: string;
  name: string;
  saved: number;
  frames?: number;
  origin?: Project['source']['kind'];
  preview?: string;
  folder?: string;
}

function open(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(DB, 3);
    let blocked = false;
    request.onblocked = () => { blocked = true; reject(new Error('Close any older TieDown tabs and try again.')); };
    request.onupgradeneeded = (event) => {
      const db = request.result;
      const tx = request.transaction!;
      db.createObjectStore(FOLDERS, { keyPath: 'id' });
      if (event.oldVersion >= 2) {
        tx.objectStore(PROJECTS).createIndex('folder', 'folder');
        return;
      }
      const projects = db.createObjectStore(PROJECTS, { keyPath: 'id' });
      projects.createIndex('folder', 'folder');
      const files = db.createObjectStore(FILES);
      if (!db.objectStoreNames.contains('autosave')) return;
      const previous = request.transaction!.objectStore('autosave').get('current');
      previous.onsuccess = () => {
        const saved = previous.result as { name: string; saved: number; blob: Blob } | undefined;
        if (!saved) return;
        const id = 'recovered-autosave';
        projects.put({ id, name: saved.name, saved: saved.saved } satisfies LibraryProject);
        files.put(saved.blob, id);
      };
    };
    request.onsuccess = () => {
      const db = request.result;
      if (blocked) db.close();
      else { db.onversionchange = () => db.close(); resolve(db); }
    };
    request.onerror = () => reject(request.error);
  });
}

function read<T>(request: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

async function transact<T>(stores: string[], mode: IDBTransactionMode, run: (tx: IDBTransaction) => Promise<T>): Promise<T> {
  const db = await open();
  try {
    const tx = db.transaction(stores, mode);
    const done = new Promise<void>((resolve, reject) => {
      tx.oncomplete = () => resolve();
      tx.onabort = () => reject(tx.error ?? new Error('Project storage was interrupted.'));
    });
    const [result] = await Promise.all([run(tx).catch((error) => {
      try { tx.abort(); } catch { /* The transaction has already ended. */ }
      throw error;
    }), done]);
    return result;
  } finally { db.close(); }
}

export async function listLibrary(): Promise<{ projects: LibraryProject[]; folders: LibraryFolder[] }> {
  const [projects, folders] = await transact([PROJECTS, FOLDERS], 'readonly', (tx) => Promise.all([
    read<LibraryProject[]>(tx.objectStore(PROJECTS).getAll()),
    read<LibraryFolder[]>(tx.objectStore(FOLDERS).getAll()),
  ]));
  return { projects: projects.sort((a, b) => b.saved - a.saved), folders: folders.sort((a, b) => a.name.localeCompare(b.name)) };
}

export function readLibraryProject(id: string): Promise<{ entry: LibraryProject; blob: Blob }> {
  return transact([PROJECTS, FILES], 'readonly', async (tx) => {
    const [entry, blob] = await Promise.all([
      read<LibraryProject | undefined>(tx.objectStore(PROJECTS).get(id)),
      read<Blob | undefined>(tx.objectStore(FILES).get(id)),
    ]);
    if (!entry || !blob) throw new Error('This project is no longer in your library.');
    return { entry, blob };
  });
}

export function writeLibraryProject(project: Omit<LibraryProject, 'saved'>, blob: Blob, expected?: number): Promise<LibraryProject> {
  return transact([PROJECTS, FILES, FOLDERS], 'readwrite', async (tx) => {
    const projects = tx.objectStore(PROJECTS);
    const existing = await read<LibraryProject | undefined>(projects.get(project.id));
    if (existing?.saved !== expected) throw new Error('This project was changed or removed in another tab.');
    if (!existing && project.folder && !await read(tx.objectStore(FOLDERS).getKey(project.folder))) {
      throw new Error('That folder was removed. Choose another import destination.');
    }
    const entry = {
      ...project, folder: existing ? existing.folder : project.folder, preview: project.preview ?? existing?.preview,
      saved: Math.max(Date.now(), (expected ?? 0) + 1),
    };
    projects.put(entry);
    tx.objectStore(FILES).put(blob, entry.id);
    return entry;
  });
}

export function removeLibraryProject(entry: LibraryProject): Promise<void> {
  return transact([PROJECTS, FILES], 'readwrite', async (tx) => {
    const projects = tx.objectStore(PROJECTS);
    const existing = await read<LibraryProject | undefined>(projects.get(entry.id));
    if (existing?.saved !== entry.saved) throw new Error('This project was changed or removed in another tab.');
    projects.delete(entry.id);
    tx.objectStore(FILES).delete(entry.id);
  });
}

export function saveLibraryFolder(name: string, id?: string): Promise<LibraryFolder> {
  return transact([FOLDERS], 'readwrite', async (tx) => {
    const folders = tx.objectStore(FOLDERS);
    const all = await read<LibraryFolder[]>(folders.getAll());
    const label = name.trim();
    if (!label || label.length > 80) throw new Error('Choose a folder name from 1 to 80 characters.');
    if (id && !all.some((folder) => folder.id === id)) throw new Error('That folder was removed.');
    if (all.some((folder) => folder.id !== id && folder.name.toLowerCase() === label.toLowerCase())) {
      throw new Error('A folder already has that name.');
    }
    const folder = { id: id ?? crypto.randomUUID(), name: label };
    folders.put(folder);
    return folder;
  });
}

export function moveLibraryProject(id: string, folder?: string): Promise<void> {
  return transact([PROJECTS, FOLDERS], 'readwrite', async (tx) => {
    const projects = tx.objectStore(PROJECTS);
    const entry = await read<LibraryProject | undefined>(projects.get(id));
    if (!entry) throw new Error('This project is no longer in your library.');
    if (folder && !await read(tx.objectStore(FOLDERS).getKey(folder))) throw new Error('That folder was removed.');
    if (entry.folder !== folder) projects.put({ ...entry, folder });
  });
}

export function removeLibraryFolder(id: string): Promise<void> {
  return transact([PROJECTS, FOLDERS], 'readwrite', async (tx) => {
    const projects = tx.objectStore(PROJECTS);
    const contents = await read<LibraryProject[]>(projects.index('folder').getAll(id));
    for (const project of contents) projects.put({ ...project, folder: undefined });
    tx.objectStore(FOLDERS).delete(id);
  });
}
