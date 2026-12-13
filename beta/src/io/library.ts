/** The local project list and its editable archives are saved together in IndexedDB. */
import type { Project } from '../core/project';

const DB = 'tiedown', PROJECTS = 'projects', FILES = 'project-files';

export interface LibraryProject {
  id: string;
  name: string;
  saved: number;
  frames?: number;
  origin?: Project['source']['kind'];
  preview?: string;
}

function open(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(DB, 2);
    let blocked = false;
    request.onblocked = () => { blocked = true; reject(new Error('Close any older TieDown tabs and try again.')); };
    request.onupgradeneeded = () => {
      const db = request.result;
      const projects = db.createObjectStore(PROJECTS, { keyPath: 'id' });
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
    request.onsuccess = () => { if (blocked) request.result.close(); else resolve(request.result); };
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
    const [result] = await Promise.all([run(tx), done]);
    return result;
  } finally { db.close(); }
}

export async function listLibrary(): Promise<LibraryProject[]> {
  const projects = await transact([PROJECTS], 'readonly', (tx) => read<LibraryProject[]>(tx.objectStore(PROJECTS).getAll()));
  return projects.sort((a, b) => b.saved - a.saved);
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

/** Check the stored version in the write transaction so an older tab cannot replace a newer copy. */
function update<T>(id: string, expected: number | undefined, change: (projects: IDBObjectStore, files: IDBObjectStore) => T): Promise<T> {
  return transact([PROJECTS, FILES], 'readwrite', (tx) => new Promise((resolve, reject) => {
    const projects = tx.objectStore(PROJECTS);
    const request = projects.get(id);
    request.onerror = () => reject(request.error);
    request.onsuccess = () => {
      const existing = request.result as LibraryProject | undefined;
      if (existing?.saved !== expected) { reject(new Error('This project was changed or removed in another tab.')); return; }
      try { resolve(change(projects, tx.objectStore(FILES))); } catch (error) { tx.abort(); reject(error); }
    };
  }));
}

export function writeLibraryProject(project: Omit<LibraryProject, 'saved'>, blob: Blob, expected?: number): Promise<LibraryProject> {
  const entry = { ...project, saved: Math.max(Date.now(), (expected ?? 0) + 1) };
  return update(entry.id, expected, (projects, files) => {
    projects.put(entry);
    files.put(blob, entry.id);
    return entry;
  });
}

export function removeLibraryProject(entry: LibraryProject): Promise<void> {
  return update(entry.id, entry.saved, (projects, files) => {
    projects.delete(entry.id);
    files.delete(entry.id);
  });
}
