/**
 * Looking inside a ZIP before unpacking it: the list of files first, then only what is used.
 * Unsafe paths, hidden system files and very large archives are refused.
 */
import { BlobReader, BlobWriter, Uint8ArrayWriter, ZipReader, type Entry, type FileEntry } from '@zip.js/zip.js';

export const LIMITS = { entries: 20000, file: 256 * 1024 * 1024, total: 1024 * 1024 * 1024 };

export function isClutter(path: string): boolean {
  return path.startsWith('__MACOSX/') || path.split('/').some((p) => p.startsWith('.')) || /thumbs\.db$/i.test(path);
}
export function isUnsafe(path: string): boolean {
  return path.includes('..') || path.startsWith('/') || /^[a-z]:/i.test(path) || path.includes('\\');
}

export interface ZipList { entries: FileEntry[]; skipped: number; close: () => Promise<void> }

export async function listZip(blob: Blob): Promise<ZipList> {
  const reader = new ZipReader(new BlobReader(blob), { useWebWorkers: false });
  const all: Entry[] = await reader.getEntries();
  if (all.length > LIMITS.entries) { await reader.close(); throw new Error(`This ZIP holds ${all.length} files, more than TieDown opens at once.`); }
  let total = 0, skipped = 0;
  const entries: FileEntry[] = [];
  for (const e of all) {
    if (e.directory) continue;
    if (isClutter(e.filename) || isUnsafe(e.filename)) { skipped++; continue; }
    if (e.uncompressedSize > LIMITS.file) { skipped++; continue; }
    total += e.uncompressedSize;
    entries.push(e as FileEntry);
  }
  if (total > LIMITS.total) { await reader.close(); throw new Error('This ZIP is too large to open.'); }
  return { entries: stripWrapper(entries), skipped, close: () => reader.close() };
}

/** If everything sits in one folder, step into it. */
function stripWrapper(entries: FileEntry[]): FileEntry[] {
  const first = entries[0]?.filename.split('/')[0];
  if (!first || !entries.every((e) => e.filename.startsWith(first + '/'))) return entries;
  for (const e of entries) (e as FileEntry & { shown?: string }).shown = e.filename.slice(first.length + 1);
  return entries;
}

export const shownName = (e: FileEntry) => (e as FileEntry & { shown?: string }).shown ?? e.filename;

export async function entryBlob(e: FileEntry): Promise<Blob> {
  return e.getData(new BlobWriter());
}
export async function entryBytes(e: FileEntry): Promise<Uint8Array> {
  return e.getData(new Uint8ArrayWriter());
}

export async function startsAsZip(blob: Blob): Promise<boolean> {
  const b = new Uint8Array(await blob.slice(0, 4).arrayBuffer());
  return b.length >= 4 && b[0] === 0x50 && b[1] === 0x4b;
}
