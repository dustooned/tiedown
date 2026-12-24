/**
 * The TieDown project file (.tiedown): a ZIP with project.json, each drawing's line as PNG and its
 * paint as a PNG whose red channel holds the swatch number. Version 2 can also retain an
 * original RGBA fill PNG separately from the editable paint. Version 3 keeps ownership marks
 * in the green channel of the paint PNG for hand edits and automatic fills. Version 4
 * can store a reference image as a separate asset. Version 5 keeps shadow suggestions.
 * Version 6 adds Directional Edge. Version 7 stores light gradients. Version 8 keeps curve handles.
 * Version 9 keeps shot ink colours and uses the blue channel of paint PNGs for ink brush marks.
 * Version 10 adds the per-light Affect ink setting.
 * Version 11 keeps the native raster plane of imported mixed raster/vector drawings.
 * Version 12 adds the optional scene background still.
 * Version 13 allows per-drawing colour, gradient and matte overrides.
 * Version 14 adds per-swatch shadow tones and Shadow fill.
 * Version 15 adds optional per-shape matte tracking.
 * Version 16 adds point feathering and shape links.
 * Version 17 adds transmission and optional motion during a hold.
 * Version 18 keeps light texture masks as separate PNG assets.
 * Version 19 can keep additional editable 2Dope layers as inactive drafts.
 */
import { BlobWriter, TextReader, BlobReader as ZBlobReader, ZipWriter, type FileEntry } from '@zip.js/zip.js';
import { updateFillFlag } from '../core/check';
import { paintOwner, paintOwners, setPaintOwner } from '../core/fill-ownership';
import { defaultLights, gradientAngle, type Drawing, type Gradient, type Project } from '../core/project';
import { decode, decodePlane } from './images';
import { entryBlob, entryBytes, shownName } from './zipread';

export const FORMAT = 'tiedown';
export const VERSION = 20;
const REFERENCE_PATH = 'reference/image';
const SCENE_PATH = 'reference/scene';

/** Older or interrupted files can be missing a usable angle. Keep the gradient and its colours. */
function restoreGradientAngle(gradient?: Gradient | null): void {
  if (gradient && typeof gradient === 'object' && !Number.isFinite(gradient.angle)) gradient.angle = gradientAngle(gradient);
}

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
function lineToCanvas(line: ImageData): HTMLCanvasElement {
  const c = document.createElement('canvas');
  c.width = line.width; c.height = line.height;
  c.getContext('2d')!.putImageData(line, 0, 0);
  return c;
}

function projectVersion(p: Project): number {
  if (p.lineStyle) return 20;
  if (p.layerDrafts?.length) return 19;
  if (p.shapes.some((s) => s.texture)) return 18;
  if (p.shapes.some((s) => s.holdMotion || s.light === 'transmission') || p.lights.some((l) => l.id === 'transmission' && l.on)) return 17;
  if (p.shapes.some((s) => s.pointFeather || s.angleSource || s.softnessSource)) return 16;
  if (p.shapes.some((s) => s.tracking)) return 15;
  if (p.shadowSettings || p.swatches.some((s) => s.shadowColor)) return 14;
  if (p.drawings.some((d) => d.paintLooks || d.matteFeather)) return 13;
  if (p.scene?.still) return 12;
  if (p.drawings.some((d) => d.rasterLine)) return 11;
  if (p.lights.some((light) => light.affectInk)) return 10;
  if (Object.keys(p.inkColors ?? {}).length || p.drawings.some((d) => d.ink)) return 9;
  if (p.shapes.some((s) => s.keys.some((k) => k.tangents)) || p.shadowSuggestions?.some((s) => s.tangents)) return 8;
  if (p.shapes.some((s) => s.gradient)) return 7;
  if (p.shapes.some((s) => s.directionalEdge)) return 6;
  if (p.shadowSuggestions?.length) return 5;
  if (p.reference) return 4;
  if (p.drawings.some((d) => d.paintOwners)) return 3;
  return p.drawings.some((d) => d.sourceFill) ? 2 : 1;
}

export async function saveProject(p: Project): Promise<Blob> {
  const zip = new ZipWriter(new BlobWriter('application/zip'));
  const { drawings, reference, scene, shadowSuggestions, inkColors, shapes, layerDrafts, ...rest } = p;
  const hasInkColors = Object.keys(inkColors ?? {}).length > 0;
  const json = {
    format: FORMAT, version: projectVersion(p), ...rest,
    shapes: shapes.map(({ texture, ...shape }) => ({ ...shape, ...(texture ? {
      texture: { name: texture.name, first: texture.first, strength: texture.strength, count: texture.masks.length },
    } : {}) })),
    ...(reference ? { reference: { name: reference.name, type: reference.image.type } } : {}),
    ...(scene ? { scene: { color: scene.color, ...(scene.still ? { still: { name: scene.still.name, type: scene.still.image.type } } : {}) } } : {}),
    ...(hasInkColors ? { inkColors } : {}),
    ...(shadowSuggestions?.length ? { shadowSuggestions } : {}),
    ...(layerDrafts?.length ? { layerDrafts: layerDrafts.map(({ id, name }) => ({ id, name })) } : {}),
    drawings: drawings.map((d) => ({
      id: d.id, ...(d.sourceFill ? { sourceFill: true } : {}), ...(d.paintOwners ? { paintOwners: true } : {}), ...(d.ink ? { ink: true } : {}),
      ...(d.rasterLine ? { rasterLine: true } : {}), ...(d.paintLooks ? { paintLooks: d.paintLooks } : {}),
      ...(d.matteFeather ? { matteFeather: d.matteFeather } : {}),
    })),
  };
  await zip.add('project.json', new TextReader(JSON.stringify(json)));
  if (reference) await zip.add(REFERENCE_PATH, new ZBlobReader(reference.image), { level: 0 });
  if (scene?.still) await zip.add(SCENE_PATH, new ZBlobReader(scene.still.image), { level: 0 });
  for (const [i, draft] of (layerDrafts ?? []).entries()) {
    await zip.add(`layers/${i}.tiedown`, new ZBlobReader(draft.archive), { level: 0 });
  }
  for (const [index, shape] of shapes.entries()) {
    for (const [i, mask] of (shape.texture?.masks ?? []).entries()) {
      await zip.add(`textures/${index}-${i}.png`, new ZBlobReader(await canvasBlob(lineToCanvas(mask))));
    }
  }
  for (let i = 0; i < drawings.length; i++) {
    const d = drawings[i]!;
    await zip.add(`drawings/${i}-line.png`, new ZBlobReader(await canvasBlob(lineToCanvas(d.line))));
    if (d.rasterLine) await zip.add(`drawings/${i}-raster-line.png`, new ZBlobReader(await canvasBlob(lineToCanvas(d.rasterLine))));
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
    let rasterLine: ImageData | undefined;
    if (raw.drawings[i].rasterLine) {
      const re = map.get(`drawings/${i}-raster-line.png`);
      if (!re) throw new Error('An original raster ink picture is missing from this TieDown project.');
      rasterLine = await decodePlane(await entryBlob(re), raw.width, raw.height);
    }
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
    const paintLooks: Drawing['paintLooks'] = raw.drawings[i].paintLooks;
    for (const look of Object.values(paintLooks ?? {})) restoreGradientAngle(look?.grad);
    drawings.push({ id: raw.drawings[i].id, line, rasterLine, paint, paintOwners: owners, ink, sourceFill,
      paintLooks, matteFeather: raw.drawings[i].matteFeather, rev: 0 });
  }
  let reference: Project['reference'];
  if (raw.reference) {
    const entry = map.get(REFERENCE_PATH);
    if (!entry) throw new Error('The reference image is missing from this TieDown project.');
    const image = await entryBlob(entry);
    reference = { name: String(raw.reference.name || 'Reference image'), image: image.slice(0, image.size, String(raw.reference.type || '')) };
  }
  const { format: _f, version: _v, flags, dismissedLighting, scene: storedScene, shapes: storedShapes, layerDrafts: storedDrafts, ...rest } = raw;
  const scene: Project['scene'] = storedScene ? { color: typeof storedScene.color === 'string' && /^#[0-9a-f]{6}$/i.test(storedScene.color) ? storedScene.color : undefined } : undefined;
  if (scene && storedScene.still) {
    const entry = map.get(SCENE_PATH);
    if (!entry) throw new Error('The background still is missing from this TieDown project.');
    const image = await entryBlob(entry);
    scene.still = { name: String(storedScene.still.name || 'Scene background'), image: image.slice(0, image.size, String(storedScene.still.type || '')) };
  }
  void _f; void _v;
  const dismissed = Array.isArray(dismissedLighting) ? dismissedLighting.filter((value) => typeof value === 'string') : undefined;
  const lights: Project['lights'] = Array.isArray(rest.lights) ? rest.lights : defaultLights();
  for (const swatch of (rest.swatches ?? []) as Project['swatches']) restoreGradientAngle(swatch.grad);
  const missing = defaultLights().filter((l) => !lights.some((old) => old.id === l.id));
  const shapes: Project['shapes'] = [];
  let texturePixels = 0;
  for (const [index, { texture, ...shape }] of (storedShapes ?? []).entries()) {
    restoreGradientAngle(shape.gradient);
    if (texture && Number.isInteger(texture.count) && texture.count > 0 && texture.count <= 32) {
      const masks: ImageData[] = [];
      for (let i = 0; i < texture.count; i++) {
        const entry = map.get(`textures/${index}-${i}.png`);
        if (!entry) throw new Error('A light texture is missing from this project.');
        const image = await decode(await entryBlob(entry));
        texturePixels += image.width * image.height;
        if (image.width > 512 || image.height > 512 || texturePixels > 9_000_000) throw new Error('The saved light textures are too large.');
        masks.push(image);
      }
      shape.texture = { name: String(texture.name ?? 'Texture'), first: Math.max(0, Math.floor(Number(texture.first) || 0)),
        strength: Math.max(0, Math.min(100, Number(texture.strength) || 0)), masks };
    }
    shapes.push(shape);
  }
  const layerDrafts: Project['layerDrafts'] = [];
  if (Array.isArray(storedDrafts)) {
    const seen = new Set([rest.source?.twoDope?.layerId]);
    for (const [i, draft] of storedDrafts.entries()) {
      if (!draft || typeof draft.id !== 'string' || !draft.id || seen.has(draft.id)) throw new Error('A saved character layer has an invalid ID.');
      const entry = map.get(`layers/${i}.tiedown`);
      if (!entry) throw new Error('A saved character layer is missing from this TieDown project.');
      seen.add(draft.id);
      layerDrafts.push({ id: draft.id, name: String(draft.name || draft.id), archive: await entryBlob(entry) });
    }
  }
  return { ...rest, shapes, lights: [...lights, ...missing], drawings, reference, scene, layerDrafts: layerDrafts.length ? layerDrafts : undefined,
    dismissedLighting: dismissed, flags: Object.fromEntries(Object.entries(flags ?? {}).map(([i, message]) =>
    [i, typeof message === 'string' ? updateFillFlag(message) : undefined])) } as Project;
}

export function isTieDownJson(text: string): boolean {
  return text.includes(`"format":"${FORMAT}"`);
}
