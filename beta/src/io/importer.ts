/**
 * One Open button takes everything. Files are recognised by what is inside, not just the name:
 * a .2dope, a TieDown project and an OpenRaster file are all ZIPs underneath.
 */
import { newProject, type Project } from '../core/project';
import { frameNumber, groupSequences, missingNumbers, naturalCompare, samePixels } from '../core/sequence';
import { decode, fit, imagePng, isOpaque, PICTURE, removeWhite } from './images';
import { openProject } from './projectfile';
import { mapSourcePaint } from './source-paint';
import { readTwoDope, type TwoDopeFile } from './twodope';
import { entryBlob, entryBytes, listZip, shownName, startsAsZip } from './zipread';
import { VIDEO } from './video';

interface Picture { name: string; blob: () => Promise<Blob> }
interface LayeredPicture extends Picture { color?: Picture; matte?: Picture }
interface PictureTiming { name?: string; fps: number; cuts?: Set<number> }

export type Found =
  | { kind: 'tiedown'; archive: Blob; open: () => Promise<Project> }
  | { kind: '2dope'; name: string; file: TwoDopeFile; close: () => Promise<void> }
  | { kind: 'video'; file: File }
  | { kind: 'document'; file: File }
  | { kind: 'pictures'; name: string; items: LayeredPicture[]; missing: number[]; others: number; timing?: PictureTiming; close?: () => Promise<void> }
  | { kind: 'nested'; name: string; choices: { name: string; blob: () => Promise<Blob> }[]; close: () => Promise<void> }
  | { kind: 'unsupported'; message: string };

const ART_DOCUMENT = /\.(gif|svg|ora|psd|pdf)$/i;
const NEVER = /\.(heic|heif|tif|tiff|eps|prores)$/i;

/** Project archives, documents and videos are separate shots. Keep sequence frames and passes together. */
export function libraryImportGroups(files: File[]): File[][] {
  const groups: File[][] = [], pictures: File[] = [];
  for (const file of files) {
    if (PICTURE.test(file.name) || file.name === 'export.json') pictures.push(file);
    else groups.push([file]);
  }
  if (pictures.length) groups.push(pictures);
  return groups;
}

/** What a set of dropped or picked files holds. */
export async function inspect(files: File[]): Promise<Found> {
  if (files.length === 1) {
    const f = files[0]!;
    if (ART_DOCUMENT.test(f.name)) return { kind: 'document', file: f };
    if (await startsAsZip(f)) return inspectZip(f, f.name);
    if (VIDEO.test(f.name)) return { kind: 'video', file: f };
    if (NEVER.test(f.name)) return { kind: 'unsupported', message: `TieDown cannot read ${ext(f.name)} files. Save it as PNG or JPG, or MP4 for video.` };
  }
  const pics = files.filter((f) => PICTURE.test(f.name)).sort((a, b) => naturalCompare(a.name, b.name));
  if (!pics.length) return { kind: 'unsupported', message: 'Choose a TieDown or 2Dope project, an artwork file, a picture sequence, or a supported video.' };
  const manifest = files.find((f) => f.name === 'export.json' && f.webkitRelativePath);
  return pickPictures(pics.map((f) => ({ name: f.webkitRelativePath || f.name, blob: async () => f })), manifest && await readTiming(manifest));
}

async function readTiming(asset: Blob): Promise<(PictureTiming & { frames: number }) | undefined> {
  if (asset.size > 1_000_000) return;
  try {
    const data = JSON.parse(await asset.text());
    const { name, fps, frames, exposures } = data;
    if (data.format !== '2dope-export' || data.version !== 1 || !Number.isFinite(fps) || fps < 1 || fps > 240 || !Number.isInteger(frames)) return;
    const cuts = new Set<number>();
    let at = 0;
    if (Array.isArray(exposures)) for (const exposure of exposures) {
      if (exposure?.fromFrame !== at || !Number.isSafeInteger(exposure.length) || exposure.length < 1) break;
      cuts.add(at); at += exposure.length;
    }
    return { name: typeof name === 'string' ? name.slice(0, 128) : undefined, fps, frames, cuts: at === frames ? cuts : undefined };
  } catch { return; }
}

function pickPictures(pics: Picture[], manifest?: PictureTiming & { frames: number }): Extract<Found, { kind: 'pictures' }> {
  const line = pics.filter((f) => /(^|\/)lines?\//i.test(f.name));
  const use = line.length ? line : pics;
  const byName = new Map(use.map((f) => [f.name, f]));
  const main = groupSequences([...byName.keys()])[0]!;
  const byPass = (folder: RegExp) => {
    const candidates = pics.filter((f) => folder.test(f.name) && !main.includes(f.name));
    const byFrame = new Map<number | null, Picture | undefined>();
    for (const f of candidates) {
      const n = frameNumber(f.name);
      byFrame.set(n, byFrame.has(n) ? undefined : f);
    }
    return byFrame;
  };
  const colors = byPass(/(^|\/)(colou?rs?|fills?|flats?)\//i), mattes = byPass(/(^|\/)mattes?\//i);
  const items = main.map((name) => {
    const n = frameNumber(name), color = colors.get(n), matte = color || manifest ? undefined : mattes.get(n);
    return { ...byName.get(name)!, color, matte };
  });
  const missing = missingNumbers(main);
  const timing = manifest && { ...manifest, cuts: manifest.frames === items.length && !missing.length ? manifest.cuts : undefined };
  const extras = pics.filter((pic) => !manifest || !/(^|\/)(combined|mattes?)\//i.test(pic.name) || main.includes(pic.name));
  return { kind: 'pictures', name: main[0] ?? 'Shot', items, missing, timing,
    others: extras.length - items.length - items.filter((item) => item.color || item.matte).length };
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
    try { return { kind: '2dope', name, file: await readTwoDope(z.entries, z.skipped === 0), close: z.close }; }
    catch (error) { await z.close(); throw error; }
  }
  const nested = z.entries.filter((e) => /\.(2dope|tiedown)$/i.test(shownName(e)));
  if (nested.length) {
    return { kind: 'nested', name, choices: nested.sort((a, b) => naturalCompare(shownName(a), shownName(b))).map((e) => ({ name: shownName(e), blob: () => entryBlob(e) })), close: z.close };
  }
  const pics = z.entries.filter((e) => PICTURE.test(shownName(e)));
  if (pics.length) {
    const meta = z.entries.find((e) => shownName(e) === 'export.json' || /^[^/]+\/export\.json$/.test(shownName(e)));
    const manifest = meta && meta.uncompressedSize <= 1_000_000 ? await readTiming(await entryBlob(meta)) : undefined;
    return { ...pickPictures(pics.map((e) => ({ name: shownName(e), blob: () => entryBlob(e) })), manifest), close: z.close };
  }
  await z.close();
  return { kind: 'unsupported', message: 'This ZIP has no pictures, .2dope or TieDown project in it.' };
}

/** A picture sequence as a shot: identical neighbours become one held drawing. */
export async function picturesToProject(found: Extract<Found, { kind: 'pictures' }>, maxSide: number, onProgress?: (done: number, all: number) => void): Promise<Project> {
  const base = found.name.split('/').pop()!.replace(/[_\-. ]*\d+\.\w+$/, '').replace(/\.\w+$/, '') || 'Shot';
  const p = newProject(found.timing?.name || base, 0, 0, found.timing?.fps), colors = new Map<number, number>();
  const named = found.items.some((item) => item.color || item.matte);
  if (named) p.swatches = [];
  let lifted = false, keptPixels = 0;
  for (let i = 0; i < found.items.length; i++) {
    onProgress?.(i, found.items.length);
    const item = found.items[i]!;
    const read = async (file: Picture) => {
      const img = fit(await decode(await file.blob()), maxSide);
      if (img.width !== p.width || img.height !== p.height) throw new Error(`${file.name} is ${img.width}×${img.height}. All passes in this shot must match ${p.width}×${p.height}.`);
      return img;
    };
    let line = i === 0 ? fit(await decode(await item.blob()), maxSide) : await read(item);
    if (i === 0) { p.width = line.width; p.height = line.height; }
    if (isOpaque(line)) { line = removeWhite(line); lifted = true; }
    const pass = item.color ?? item.matte;
    const image = pass ? await read(pass) : undefined;
    if (image && item.matte) {
      for (let j = 0; j < image.data.length; j += 4) {
        const coverage = (image.data[j]! + image.data[j + 1]! + image.data[j + 2]!) / 765;
        image.data[j + 3] = coverage * image.data[j + 3]!;
        image.data[j] = 245; image.data[j + 1] = 196; image.data[j + 2] = 179;
      }
    }
    const exposure = p.exposures.at(-1), last = exposure && p.drawings[exposure.drawing];
    const lastColor = last?.sourceFill?.image;
    if (exposure && last && !found.timing?.cuts?.has(i) && samePixels(last.line.data, line.data) &&
      (image && lastColor ? samePixels(image.data, lastColor.data) : !image && !lastColor)) { exposure.length++; continue; }
    keptPixels += p.width * p.height * (image ? 2 : 1);
    if (keptPixels > 42_000_000) throw new Error('This shot has too many full-size drawings. Split the image sequence into shorter shots.');
    const paint = image ? mapSourcePaint(p, image, colors) : new Uint8Array(p.width * p.height);
    const drawing = p.drawings.length;
    p.drawings.push({ id: `d${drawing + 1}`, line, paint, rev: 0, sourceFill: image ? { image, png: await imagePng(image) } : undefined });
    p.exposures.push({ drawing, length: 1 });
  }
  p.source = { kind: 'images', name: found.name };
  if (!p.swatches.length) p.swatches = newProject('', 1, 1).swatches;
  p.range = [1, found.items.length];
  const notes: string[] = [];
  if (lifted) notes.push('The white background was removed so the lines can be filled');
  if (p.drawings.length < found.items.length) notes.push(`${found.items.length - p.drawings.length} repeated pictures became holds`);
  if (named) notes.push('Named colour and matte files matched the ink by frame number');
  if (found.timing) notes.push('The frame rate came from the 2Dope sequence manifest');
  if (notes.length) p.source.note = notes.join('. ') + '.';
  return p;
}

function ext(name: string) { return (name.split('.').pop() ?? '').toUpperCase(); }
