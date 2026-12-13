/**
 * The TieDown project file (.tiedown): a ZIP with project.json, each drawing's line as PNG and its
 * paint as a PNG whose red channel holds the swatch number. Version 2 can also retain an
 * original RGBA fill PNG separately from the editable paint. Version 3 keeps ownership marks
 * in the green channel of the paint PNG for hand edits and automatic fills. Version 4
 * can store a reference image as a separate asset. Version 5 keeps shadow suggestions.
 * Version 6 adds Directional Edge. Version 7 stores light gradients. Version 8 keeps curve handles.
 * Version 9 keeps shot ink colours and uses the blue channel of paint PNGs for ink brush marks.
 * Version 10 adds the per-light Affect ink setting.
 */
import { BlobWriter, TextReader, BlobReader as ZBlobReader, ZipWriter, type FileEntry } from '@zip.js/zip.js';
import { updateFillFlag } from '../core/check';
import { paintOwner, paintOwners, setPaintOwner } from '../core/fill-ownership';
import type { Drawing, Project } from '../core/project';
import { decode, decodePlane } from './images';
import { entryBlob, entryBytes, shownName } from './zipread';

export const FORMAT = 'tiedown';
export const VERSION = 10;
const REFERENCE_PATH = 'reference/image';

function canvasBlob(c: HTMLCanvasElement): Promise<Blob> {
  return new Promise((res, rej) => c.toBlob((b) => (b ? res(b) : rej(new Error('Could not make a picture'))), 'image/png'));
}

function paintToCanvas(d: Drawing, w: number, h: number): HTMLCanvasElement {
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  const x = c.getContext('2d')!;
  const img = x.createImageData(w, h);
  for (let i = 0; i < d.paint.length; i++) {
    img.data[i * 4] = d.paint[i]!;
    img.data[i * 4 + 1] = paintOwner(d.paintOwners, i);
    img.data[i * 4 + 2] = d.ink?.[i] ?? 0;
    img.data[i * 4 + 3] = 255;
  }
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
  const { drawings, reference, shadowSuggestions, inkColors, ...rest } = p;
  const curved = p.shapes.some((s) => s.keys.some((k) => k.tangents)) || shadowSuggestions?.some((s) => s.tangents);
  const hasInkColors = !!inkColors && Object.keys(inkColors).length > 0;
  const version = p.lights.some((light) => light.affectInk) ? 10 : hasInkColors || drawings.some((d) => d.ink) ? 9 : curved ? 8 : p.shapes.some((s) => s.gradient) ? 7 : p.shapes.some((s) => s.directionalEdge) ? 6 : shadowSuggestions?.length ? 5 :
    reference ? 4 : drawings.some((d) => d.paintOwners) ? 3 : drawings.some((d) => d.sourceFill) ? 2 : 1;
  const json = {
    format: FORMAT, version, ...rest,
    ...(reference ? { reference: { name: reference.name, type: reference.image.type } } : {}),
    ...(hasInkColors ? { inkColors } : {}),
    ...(shadowSuggestions?.length ? { shadowSuggestions } : {}),
    drawings: drawings.map((d) => ({
      id: d.id, ...(d.sourceFill ? { sourceFill: true } : {}), ...(d.paintOwners ? { paintOwners: true } : {}), ...(d.ink ? { ink: true } : {}),
    })),
  };
  await zip.add('project.json', new TextReader(JSON.stringify(json)));
  if (reference) await zip.add(REFERENCE_PATH, new ZBlobReader(reference.image), { level: 0 });
  for (let i = 0; i < drawings.length; i++) {
    const d = drawings[i]!;
    await zip.add(`drawings/${i}-line.png`, new ZBlobReader(await canvasBlob(lineToCanvas(d))));
    await zip.add(`drawings/${i}-paint.png`, new ZBlobReader(await canvasBlob(paintToCanvas(d, p.width, p.height))));
    if (d.sourceFill) await zip.add(`drawings/${i}-source-fill.png`, new ZBlobReader(d.sourceFill.png), { level: 0 });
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
    const owners = raw.drawings[i].paintOwners ? paintOwners(paint.length) : undefined;
    const ink = raw.version >= 9 && raw.drawings[i].ink ? new Uint8Array(paint.length) : undefined;
    if ((owners || ink) && !pe) throw new Error('An editable paint picture is missing from this TieDown project.');
    if (pe) {
      const img = await decode(await entryBlob(pe));
      for (let j = 0; j < paint.length; j++) {
        paint[j] = img.data[j * 4]!;
        if (owners) setPaintOwner(owners, j, img.data[j * 4 + 1]! & 3);
        if (ink) ink[j] = img.data[j * 4 + 2]!;
      }
    }
    let sourceFill: Drawing['sourceFill'];
    if (raw.drawings[i].sourceFill) {
      const entry = map.get(`drawings/${i}-source-fill.png`);
      if (!entry) throw new Error('An original colour picture is missing from this TieDown project.');
      const png = await entryBlob(entry);
      sourceFill = { image: await decodePlane(png, raw.width, raw.height), png };
    }
    drawings.push({ id: raw.drawings[i].id, line, paint, paintOwners: owners, ink, sourceFill, rev: 0 });
  }
  let reference: Project['reference'];
  if (raw.reference) {
    const entry = map.get(REFERENCE_PATH);
    if (!entry) throw new Error('The reference image is missing from this TieDown project.');
    const image = await entryBlob(entry);
    reference = { name: String(raw.reference.name || 'Reference image'), image: image.slice(0, image.size, String(raw.reference.type || '')) };
  }
  const { format: _f, version: _v, flags, dismissedLighting, ...rest } = raw;
  void _f; void _v;
  const dismissed = Array.isArray(dismissedLighting) ? dismissedLighting.filter((value) => typeof value === 'string') : undefined;
  return { ...rest, drawings, reference, dismissedLighting: dismissed, flags: Object.fromEntries(Object.entries(flags ?? {}).map(([i, message]) =>
    [i, typeof message === 'string' ? updateFillFlag(message) : undefined])) } as Project;
}

export function isTieDownJson(text: string): boolean {
  return text.includes(`"format":"${FORMAT}"`);
}
