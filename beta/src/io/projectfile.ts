/**
 * The TieDown project file (.tiedown): a ZIP with project.json, each drawing's line as PNG and its
 * paint as a PNG whose red channel holds the swatch number. Keeps every editable shape and key.
 */
import { BlobWriter, TextReader, BlobReader as ZBlobReader, ZipWriter, type FileEntry } from '@zip.js/zip.js';
import type { Drawing, Project } from '../core/project';
import { decode } from './images';
import { entryBlob, entryBytes, shownName } from './zipread';

export const FORMAT = 'tiedown';
export const VERSION = 1;

function canvasBlob(c: HTMLCanvasElement): Promise<Blob> {
  return new Promise((res, rej) => c.toBlob((b) => (b ? res(b) : rej(new Error('Could not make a picture'))), 'image/png'));
}

function paintToCanvas(d: Drawing, w: number, h: number): HTMLCanvasElement {
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  const x = c.getContext('2d')!;
  const img = x.createImageData(w, h);
  for (let i = 0; i < d.paint.length; i++) { img.data[i * 4] = d.paint[i]!; img.data[i * 4 + 3] = 255; }
  x.putImageData(img, 0, 0);
  return c;
}
function lineToCanvas(d: Drawing): HTMLCanvasElement {
  const c = document.createElement('canvas');
  c.width = d.line.width; c.height = d.line.height;
  c.getContext('2d')!.putImageData(d.line, 0, 0);
  return c;
}

export async function saveProject(p: Project): Promise<Blob> {
  const zip = new ZipWriter(new BlobWriter('application/zip'));
  const { drawings, ...rest } = p;
  const json = { format: FORMAT, version: VERSION, ...rest, drawings: drawings.map((d) => ({ id: d.id })) };
  await zip.add('project.json', new TextReader(JSON.stringify(json)));
  for (let i = 0; i < drawings.length; i++) {
    const d = drawings[i]!;
    await zip.add(`drawings/${i}-line.png`, new ZBlobReader(await canvasBlob(lineToCanvas(d))));
    await zip.add(`drawings/${i}-paint.png`, new ZBlobReader(await canvasBlob(paintToCanvas(d, p.width, p.height))));
  }
  return zip.close();
}

export async function openProject(entries: FileEntry[]): Promise<Project> {
  const map = new Map(entries.map((e) => [shownName(e), e] as const));
  const json = map.get('project.json');
  if (!json) throw new Error('This is not a TieDown project.');
  const raw = JSON.parse(new TextDecoder().decode(await entryBytes(json)));
  if (raw.format !== FORMAT) throw new Error('This is not a TieDown project.');
  if (raw.version > VERSION) throw new Error('This project was saved by a newer TieDown.');
  const drawings: Drawing[] = [];
  for (let i = 0; i < raw.drawings.length; i++) {
    const le = map.get(`drawings/${i}-line.png`), pe = map.get(`drawings/${i}-paint.png`);
    const line = le ? await decode(await entryBlob(le)) : new ImageData(raw.width, raw.height);
    const paint = new Uint8Array(raw.width * raw.height);
    if (pe) {
      const img = await decode(await entryBlob(pe));
      for (let j = 0; j < paint.length; j++) paint[j] = img.data[j * 4]!;
    }
    drawings.push({ id: raw.drawings[i].id, line, paint, rev: 0 });
  }
  const { format: _f, version: _v, ...rest } = raw;
  void _f; void _v;
  return { ...rest, drawings, source: { ...rest.source, kind: 'tiedown' } } as Project;
}

export function isTieDownJson(text: string): boolean {
  return text.includes(`"format":"${FORMAT}"`);
}
