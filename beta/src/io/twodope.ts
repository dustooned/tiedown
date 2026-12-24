/**
 * Reading one drawings layer from a 2Dope project (.2dope, a ZIP with project.json and assets).
 */
import type { FileEntry } from '@zip.js/zip.js';
import { newProject, type Drawing, type Project } from '../core/project';
import { decodePlane } from './images';
import { mapSourcePaint } from './source-paint';
import { compFrames, layerTiming, type LayerTiming } from './twodope-timing';
import { entryBlob, entryBytes, shownName } from './zipread';

interface DrawingFile { num: number; line: string | null; fill: string | null; vectors?: unknown[] }
export interface LayerFile extends LayerTiming {
  name: string;
  visible?: boolean;
  parts?: { line?: object; fill?: object };
  transform?: object;
  blend?: string;
  cel?: string;
  painted?: boolean;
  still?: boolean;
  alphaLock?: boolean;
  clip?: boolean;
  adjust?: boolean;
  video?: object;
  caption?: object;
  title?: object;
  tweenVectors?: boolean;
}

export function twoDopeReturnIssue(layer: LayerFile): string | undefined {
  if (layer.clip) return 'This layer clips to another drawing. Choose its base layer to send a 2Dope copy, or export PNG layers.';
  if (layer.adjust || layer.video || layer.caption || layer.title || layer.parts?.fill) {
    return 'This layer uses source settings that need a plain drawings layer for 2Dope return. Export PNG layers or prepare a plain copy in 2Dope.';
  }
}
interface CompFile {
  name: string; width: number; height: number; fps: number; layers: LayerFile[];
  duration?: number | null;
  background?: string | null;
  folder?: string | null;
  playbackRange?: { start: number; end: number };
}
interface ProjectFile {
  format?: string; schema: number; name: string; canvas: { width: number; height: number }; fps: number; main: string;
  savedBy?: string; created?: string; modified?: string; folders?: Record<string, { name: string; parent: string | null }>;
  comps: Record<string, CompFile>; drawings: Record<string, DrawingFile>;
}

/** 2Dope's schema numbers this reader has been written against. */
export const KNOWN_SCHEMA = 22;

export interface TwoDopeLayer { id: string; name: string; drawings: number; frames: number; visible: boolean }
export interface TwoDopeFile {
  file: ProjectFile;
  entries: Map<string, FileEntry>;
  layers: TwoDopeLayer[];
  archiveKey: string;
  complete: boolean;
}

/** Compare content across a fresh pick or a ZIP that wraps the same files. */
function archiveKey(entries: Map<string, FileEntry>): string {
  const manifest = JSON.stringify([...entries.keys()].sort().map((name) => {
    const entry = entries.get(name)!;
    return [name, entry.uncompressedSize, entry.signature];
  }));
  let hash = 0xcbf29ce484222325n;
  for (let i = 0; i < manifest.length; i++) hash = BigInt.asUintN(64, (hash ^ BigInt(manifest.charCodeAt(i))) * 0x100000001b3n);
  return hash.toString(16);
}

export async function readTwoDope(entries: FileEntry[], complete = true): Promise<TwoDopeFile> {
  const map = new Map(entries.map((e) => [shownName(e), e] as const));
  const json = map.get('project.json');
  if (!json) throw new Error('This file has no project.json, so it is not a 2Dope project.');
  const file = JSON.parse(new TextDecoder().decode(await entryBytes(json))) as ProjectFile;
  if (!file.comps || !file.drawings || !file.main) throw new Error('This 2Dope file is missing its shot.');
  if (file.schema > KNOWN_SCHEMA) throw new Error(`This file was saved by a newer 2Dope (version ${file.schema}). Update TieDown to open it.`);
  const main = file.comps[file.main];
  if (!main) throw new Error('This 2Dope file is missing its main shot.');
  const shotFrames = compFrames(file.comps, file.main);
  const layers: TwoDopeLayer[] = [];
  for (const layer of main.layers) {
    if (layer.kind !== 'drawings' || !layer.exposures?.length) continue;
    const { holds, frames } = layerTiming(layer, shotFrames);
    if (frames) layers.push({
      id: layer.id, name: layer.name, visible: layer.visible !== false,
      drawings: new Set(holds.map((e) => e.drawing)).size, frames,
    });
  }
  return { file, entries: map, layers, archiveKey: archiveKey(map), complete: complete && map.size === entries.length };
}

/** One drawings layer as a TieDown shot, with a linked palette and the original paint. */
export async function layerToProject(src: TwoDopeFile, layerId: string, fileName: string, onProgress?: (done: number, all: number) => void): Promise<Project> {
  const { file, entries } = src;
  const main = file.comps[file.main]!;
  const layer = main.layers.find((l) => l.id === layerId);
  if (!layer?.exposures) throw new Error('That layer has no drawings.');
  const { firstFrame, holds, frames } = layerTiming(layer, compFrames(file.comps, file.main));
  if (!frames) throw new Error('That layer has no drawings inside the shot range.');
  const w = file.canvas.width, h = file.canvas.height;
  const p = newProject(file.name || fileName, w, h, main.fps || file.fps || 24);
  // An untouched round trip should keep the original artwork. Lit side is opt-in on 2Dope imports.
  p.lights.find((light) => light.id === 'lit')!.on = false;
  p.swatches = [];
  p.source = { kind: '2dope', name: fileName, twoDope: { layerId, layerName: layer.name, firstFrame, archiveKey: src.archiveKey } };
  if (main.background && /^#[\da-f]{6}$/i.test(main.background)) p.scene = { color: main.background };
  const order = [...new Set(holds.map((e) => e.drawing))];
  const colors = new Map<number, number>();
  let vectors = 0, unreadableVectors = 0;
  for (let i = 0; i < order.length; i++) {
    onProgress?.(i, order.length);
    const df = file.drawings[order[i]!];
    const lineEntry = df?.line ? entries.get(df.line) : undefined;
    let line = lineEntry ? await decodePlane(await entryBlob(lineEntry), w, h) : new ImageData(w, h);
    let rasterLine: ImageData | undefined;
    if (df?.vectors?.length) {
      try {
        const { paintTwoDopeVectors } = await import('../vendor/2dope-ink.js');
        const canvas = document.createElement('canvas');
        canvas.width = w; canvas.height = h;
        const ctx = canvas.getContext('2d', { willReadFrequently: true })!;
        ctx.putImageData(line, 0, 0);
        paintTwoDopeVectors(ctx, df.vectors);
        rasterLine = line;
        line = ctx.getImageData(0, 0, w, h);
        vectors++;
      } catch { unreadableVectors++; }
    }
    let paint = new Uint8Array(w * h);
    let sourceFill: Drawing['sourceFill'];
    if (df?.fill) {
      const entry = entries.get(df.fill);
      if (!entry) throw new Error('A colour picture is missing from the 2Dope file.');
      const png = await entryBlob(entry);
      const image = await decodePlane(png, w, h);
      sourceFill = { image, png };
      paint = mapSourcePaint(p, image, colors);
    }
    const d: Drawing = { id: order[i]!, line, rasterLine, paint, sourceFill, rev: 0 };
    p.drawings.push(d);
  }
  const drawingIndices = new Map(order.map((id, i) => [id, i]));
  p.exposures = holds.map((e) => ({ drawing: drawingIndices.get(e.drawing)!, length: e.length }));
  p.range = [1, frames];
  if (!p.swatches.length) p.swatches = newProject('', 1, 1).swatches;
  const notes: string[] = [];
  const issue = twoDopeReturnIssue(layer);
  if (issue) notes.push(issue);
  if (vectors && layer.tweenVectors) notes.push('TieDown shows the vector poses on their drawings. The original vector tween plays in 2Dope.');
  if (unreadableVectors) notes.push(`Vector ink could not be read on ${unreadableVectors} drawing${unreadableVectors === 1 ? '' : 's'}. Rasterize those strokes in a 2Dope copy to bring them into TieDown.`);
  if (notes.length) p.source.note = notes.join(' ');
  return p;
}
