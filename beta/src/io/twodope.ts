/**
 * Reading a 2Dope project (.2dope, a ZIP with project.json and PNG assets). This first beta reads
 * only: one drawings layer of the main comp, its line and colour, and its timing. Writing a
 * TieDown precomp back into the .2dope comes after the round-trip test in the build plan.
 */
import type { FileEntry } from '@zip.js/zip.js';
import { newProject, nextSwatchId, type Drawing, type Project } from '../core/project';
import { decode, toHex } from './images';
import { entryBlob, entryBytes, shownName } from './zipread';

interface DrawingFile { num: number; line: string | null; fill: string | null; vectors?: unknown[] }
interface LayerFile { id: string; name: string; kind: string; visible: boolean; exposures?: { drawing: string; length: number }[]; layers?: unknown }
interface CompFile { name: string; width: number; height: number; fps: number; layers: LayerFile[] }
interface ProjectFile { format?: string; schema: number; name: string; canvas: { width: number; height: number }; fps: number; main: string; comps: Record<string, CompFile>; drawings: Record<string, DrawingFile> }

/** 2Dope's schema numbers this reader has been written against. */
export const KNOWN_SCHEMA = 22;

export interface TwoDopeLayer { id: string; name: string; drawings: number; frames: number; visible: boolean }
export interface TwoDopeFile { file: ProjectFile; entries: Map<string, FileEntry>; layers: TwoDopeLayer[] }

export async function readTwoDope(entries: FileEntry[]): Promise<TwoDopeFile> {
  const map = new Map(entries.map((e) => [shownName(e), e] as const));
  const json = map.get('project.json');
  if (!json) throw new Error('This file has no project.json, so it is not a 2Dope project.');
  const file = JSON.parse(new TextDecoder().decode(await entryBytes(json))) as ProjectFile;
  if (!file.comps || !file.drawings || !file.main) throw new Error('This 2Dope file is missing its shot.');
  if (file.schema > KNOWN_SCHEMA) throw new Error(`This file was saved by a newer 2Dope (version ${file.schema}). Update TieDown to open it.`);
  const main = file.comps[file.main];
  if (!main) throw new Error('This 2Dope file is missing its main shot.');
  const layers = main.layers.filter((l) => l.kind === 'drawings' && l.exposures?.length).map((l) => ({
    id: l.id, name: l.name, visible: l.visible,
    drawings: new Set(l.exposures!.map((e) => e.drawing)).size,
    frames: l.exposures!.reduce((n, e) => n + e.length, 0),
  }));
  return { file, entries: map, layers };
}

/** One layer of a 2Dope file as a TieDown shot. Colour already painted in 2Dope becomes swatches. */
export async function layerToProject(src: TwoDopeFile, layerId: string, fileName: string, onProgress?: (done: number, all: number) => void): Promise<Project> {
  const { file, entries } = src;
  const main = file.comps[file.main]!;
  const layer = main.layers.find((l) => l.id === layerId);
  if (!layer?.exposures) throw new Error('That layer has no drawings.');
  const w = file.canvas.width, h = file.canvas.height;
  const p = newProject(file.name || fileName, w, h, main.fps || file.fps || 24);
  p.swatches = [];
  p.source = { kind: '2dope', name: fileName };
  const order: string[] = [];
  for (const e of layer.exposures) if (!order.includes(e.drawing)) order.push(e.drawing);
  const colors = new Map<string, number>();
  let vectors = 0;
  for (let i = 0; i < order.length; i++) {
    onProgress?.(i, order.length);
    const df = file.drawings[order[i]!];
    if (df?.vectors?.length) vectors++;
    const line = df?.line ? await image(entries, df.line, w, h) : new ImageData(w, h);
    const paint = new Uint8Array(w * h);
    if (df?.fill) {
      const fill = await image(entries, df.fill, w, h);
      for (let j = 0; j < paint.length; j++) {
        if (fill.data[j * 4 + 3]! < 128) continue;
        const c = toHex([fill.data[j * 4]!, fill.data[j * 4 + 1]!, fill.data[j * 4 + 2]!]);
        let id = colors.get(c);
        if (id === undefined) {
          id = colors.size < 24 ? nextSwatchId(p) : 0;
          if (id) { p.swatches.push({ id, name: `Color ${id}`, color: c, grad: null }); colors.set(c, id); }
        }
        if (id) paint[j] = id;
      }
    }
    const d: Drawing = { id: order[i]!, line, paint, rev: 0 };
    p.drawings.push(d);
  }
  p.exposures = layer.exposures.map((e) => ({ drawing: order.indexOf(e.drawing), length: e.length }));
  p.range = [1, p.exposures.reduce((n, e) => n + e.length, 0)];
  if (!p.swatches.length) p.swatches = newProject('', 1, 1).swatches;
  const notes: string[] = [];
  if (vectors) notes.push(`${vectors} drawing${vectors > 1 ? 's have' : ' has'} vector lines, which this beta does not show yet`);
  if (colors.size >= 24) notes.push('only the first 24 colours became swatches');
  if (notes.length) p.source.note = notes.join('; ') + '.';
  return p;
}

async function image(entries: Map<string, FileEntry>, path: string, w: number, h: number): Promise<ImageData> {
  const e = entries.get(path);
  if (!e) return new ImageData(w, h);
  const img = await decode(await entryBlob(e));
  if (img.width === w && img.height === h) return img;
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  const x = c.getContext('2d', { willReadFrequently: true })!;
  const src = document.createElement('canvas');
  src.width = img.width; src.height = img.height;
  src.getContext('2d')!.putImageData(img, 0, 0);
  x.drawImage(src, 0, 0);
  return x.getImageData(0, 0, w, h);
}
