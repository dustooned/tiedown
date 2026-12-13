/** One autosaved shot in IndexedDB, so a closed tab or a crash loses at most a minute of work. */
const DB = 'tiedown', STORE = 'autosave', KEY = 'current';

function open(): Promise<IDBDatabase> {
  return new Promise((res, rej) => {
    const r = indexedDB.open(DB, 1);
    r.onupgradeneeded = () => r.result.createObjectStore(STORE);
    r.onsuccess = () => res(r.result);
    r.onerror = () => rej(r.error);
  });
}

export interface Autosaved { name: string; saved: number; blob: Blob }

export async function writeAutosave(name: string, blob: Blob): Promise<void> {
  const db = await open();
  await new Promise<void>((res, rej) => {
    const t = db.transaction(STORE, 'readwrite');
    t.objectStore(STORE).put({ name, saved: Date.now(), blob } satisfies Autosaved, KEY);
    t.oncomplete = () => res();
    t.onerror = () => rej(t.error);
  });
  db.close();
}

export async function readAutosave(): Promise<Autosaved | null> {
  try {
    const db = await open();
    const v = await new Promise<Autosaved | null>((res, rej) => {
      const r = db.transaction(STORE).objectStore(STORE).get(KEY);
      r.onsuccess = () => res((r.result as Autosaved) ?? null);
      r.onerror = () => rej(r.error);
    });
    db.close();
    return v;
  } catch { return null; }
}
