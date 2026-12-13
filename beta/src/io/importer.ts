/**
 * One Open button takes everything. Files are recognised by what is inside, not just the name:
 * a .2dope, a TieDown project and an OpenRaster file are all ZIPs underneath.
 */
import type { FileEntry } from '@zip.js/zip.js';
import { newProject, type Drawing, type Project } from '../core/project';
import { groupSequences, holds, missingNumbers, naturalCompare, samePixels } from '../core/sequence';
import { decode, fit, isOpaque, PICTURE, removeWhite } from './images';
import { openProject } from './projectfile';
import { readTwoDope, type TwoDopeFile } from './twodope';
import { entryBlob, entryBytes, listZip, shownName, startsAsZip } from './zipread';

export type Found =
  | { kind: 'tiedown'; archive: Blob; open: () => Promise<Project> }
  | { kind: '2dope'; name: string; file: TwoDopeFile }
  | { kind: 'pictures'; name: string; items: { name: string; blob: () => Promise<Blob> }[]; missing: number[]; others: number }
  | { kind: 'nested'; name: string; choices: { name: string; blob: () => Promise<Blob> }[] }
  | { kind: 'unsupported'; message: string };

const LATER = /\.(mp4|mov|webm|m4v|gif|psd|ora|svg|pdf)$/i;
const NEVER = /\.(heic|heif|tif|tiff|eps|prores)$/i;

/** What a set of dropped or picked files holds. */
export async function inspect(files: File[]): Promise<Found> {
  if (files.length === 1) {
    const f = files[0]!;
    if (await startsAsZip(f)) return inspectZip(f, f.name);
    if (NEVER.test(f.name)) return { kind: 'unsupported', message: `TieDown cannot read ${ext(f.name)} files. Save it as PNG or JPG, or MP4 for video.` };
    if (LATER.test(f.name)) return { kind: 'unsupported', message: `${ext(f.name)} files open in a later beta. For now, export PNG pictures or a .2dope from your app.` };
  }
  const pics = files.filter((f) => PICTURE.test(f.name)).sort((a, b) => naturalCompare(a.name, b.name));
  if (!pics.length) return { kind: 'unsupported', message: 'No pictures, .2dope or ZIP found. TieDown opens PNG, JPG and WebP pictures, ZIPs of them, .2dope and .tiedown files.' };
  const groups = groupSequences(pics.map((f) => f.name));
  const main = groups[0]!;
  const byName = new Map(pics.map((f) => [f.name, f] as const));
  return {
    kind: 'pictures', name: main[0] ?? 'Shot',
    items: main.map((n) => ({ name: n, blob: async () => byName.get(n)! })),
    missing: missingNumbers(main), others: pics.length - main.length,
  };
}

async function inspectZip(blob: Blob, name: string): Promise<Found> {
  const z = await listZip(blob);
  const names = z.entries.map(shownName);
  if (names.includes('project.json')) {
    const pj = z.entries.find((e) => shownName(e) === 'project.json')!;
    const text = new TextDecoder().decode(await entryBytes(pj));
    if (text.includes('"format":"tiedown"')) {
      return { kind: 'tiedown', archive: blob, open: async () => {
        try { return await openProject(z.entries); } finally { await z.close(); }
      } };
    }
    return { kind: '2dope', name, file: await readTwoDope(z.entries, z.skipped === 0) };
  }
  const nested = z.entries.filter((e) => /\.(2dope|tiedown)$/i.test(shownName(e)));
  if (nested.length) {
    return { kind: 'nested', name, choices: nested.sort((a, b) => naturalCompare(shownName(a), shownName(b))).map((e) => ({ name: shownName(e), blob: () => entryBlob(e) })) };
  }
  const pics = z.entries.filter((e) => PICTURE.test(shownName(e)));
  if (pics.length) {
    // folders named lines/ or line/ win when a ZIP holds several kinds of picture
    const lines = pics.filter((e) => /(^|\/)lines?\//i.test(shownName(e)));
    const use = lines.length ? lines : pics;
    const groups = groupSequences(use.map(shownName));
    const main = groups[0]!;
    const byName = new Map(use.map((e) => [shownName(e), e] as const));
    return {
      kind: 'pictures', name: main[0] ?? name,
      items: main.map((n) => ({ name: n, blob: () => entryBlob(byName.get(n) as FileEntry) })),
      missing: missingNumbers(main), others: pics.length - main.length,
    };
  }
  return { kind: 'unsupported', message: 'This ZIP has no pictures, .2dope or TieDown project in it.' };
}

/** A picture sequence as a shot: identical neighbours become one held drawing. */
export async function picturesToProject(found: Extract<Found, { kind: 'pictures' }>, maxSide: number, onProgress?: (done: number, all: number) => void): Promise<Project> {
  const frames: ImageData[] = [];
  let lifted = false;
  let w = 0, h = 0;
  for (let i = 0; i < found.items.length; i++) {
    onProgress?.(i, found.items.length);
    let img = fit(await decode(await found.items[i]!.blob()), maxSide);
    if (!w) { w = img.width; h = img.height; }
    if (img.width !== w || img.height !== h) throw new Error(`${found.items[i]!.name} is ${img.width}×${img.height}, but the first picture is ${w}×${h}. All pictures in a shot need the same size.`);
    if (isOpaque(img)) { img = removeWhite(img); lifted = true; }
    frames.push(img);
  }
  const base = found.name.split('/').pop()!.replace(/[_\-. ]*\d+\.\w+$/, '').replace(/\.\w+$/, '') || 'Shot';
  const p = newProject(base, w, h);
  p.source = { kind: 'images', name: found.name };
  const runs = holds(frames, (a, b) => samePixels(a.data, b.data));
  runs.forEach((r, i) => {
    const d: Drawing = { id: `d${i + 1}`, line: frames[r.index]!, paint: new Uint8Array(w * h), rev: 0 };
    p.drawings.push(d);
    p.exposures.push({ drawing: i, length: r.length });
  });
  p.range = [1, frames.length];
  const notes: string[] = [];
  if (lifted) notes.push('The white background was removed so the lines can be filled');
  if (runs.length < frames.length) notes.push(`${frames.length - runs.length} repeated pictures became holds`);
  if (notes.length) p.source.note = notes.join('. ') + '.';
  return p;
}

function ext(name: string) { return (name.split('.').pop() ?? '').toUpperCase(); }
