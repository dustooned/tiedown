import { BlobReader, BlobWriter, TextReader, ZipWriter } from '@zip.js/zip.js';
import { exposureAt, exposureStarts, holdProgress, lightOpacity, type Project } from '../core/project';
import { colorLayer, composeFrame, lightLayer, litInkLayer, makeCanvas } from '../render/render';
import type { ExportChoice } from './exportpng';

const png = (c: HTMLCanvasElement) => new Promise<Blob>((resolve, reject) =>
  c.toBlob((blob) => blob ? resolve(blob) : reject(new Error('Could not encode this picture.'))));

function artwork(p: Project, frame: number, choice: ExportChoice) {
  const at = exposureAt(p, frame), di = p.exposures[at]!.drawing, progress = holdProgress(p, at, frame);
  const layers: { name: string; canvas: HTMLCanvasElement; blend: GlobalCompositeOperation; opacity: number }[] = [];
  if (choice.color) layers.push({ name: 'Color', canvas: colorLayer(p, di), blend: 'source-over', opacity: 100 });
  for (const light of p.lights) {
    if (!light.on || choice.lights[light.id] === false) continue;
    const canvas = lightLayer(p, at, light, true, undefined, 'paint', progress);
    if (canvas) layers.push({ name: light.name, canvas, blend: choice.color ? light.blend : 'source-over', opacity: lightOpacity(p, light) });
  }
  if (choice.line) layers.push({ name: 'Line', canvas: litInkLayer(p, at, choice.lights, undefined, progress), blend: 'source-over', opacity: 100 });
  if (!layers.length) throw new Error('Choose a visible layer to export.');
  const merged = composeFrame(p, at, { color: choice.color, line: choice.line, lights: true, only: choice.lights, holdProgress: progress });
  return { layers: layers.reverse(), merged };
}

const blendKeys: Partial<Record<GlobalCompositeOperation, string>> = {
  'source-over': 'norm', multiply: 'mul ', screen: 'scrn', overlay: 'over', darken: 'dark', lighten: 'lite', 'soft-light': 'sLit', lighter: 'lddg',
};
const modeName: Partial<Record<GlobalCompositeOperation, string>> = { 'source-over': 'src-over', lighter: 'plus' };

export async function exportOra(p: Project, frame: number, choice: ExportChoice): Promise<Blob> {
  const { layers, merged } = artwork(p, frame, choice);
  const zip = new ZipWriter(new BlobWriter('image/openraster'));
  await zip.add('mimetype', new TextReader('image/openraster'), { level: 0 });
  const xml = [`<?xml version="1.0" encoding="UTF-8"?><image w="${p.width}" h="${p.height}" version="0.0.3"><stack>`];
  for (const [i, layer] of layers.entries()) {
    const url = `data/layer-${i + 1}.png`;
    const name = layer.name.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&apos;' })[c]!);
    xml.push(`<layer name="${name}" src="${url}" opacity="${layer.opacity / 100}" visibility="visible" x="0" y="0" composite-op="svg:${modeName[layer.blend] ?? layer.blend}"/>`);
    await zip.add(url, new BlobReader(await png(layer.canvas)), { level: 0 });
  }
  xml.push('</stack></image>');
  const thumbScale = Math.min(1, 256 / Math.max(p.width, p.height));
  const thumb = makeCanvas(Math.max(1, Math.round(p.width * thumbScale)), Math.max(1, Math.round(p.height * thumbScale)));
  thumb.getContext('2d')!.drawImage(merged, 0, 0, thumb.width, thumb.height);
  await zip.add('stack.xml', new TextReader(xml.join('\n')));
  await zip.add('mergedimage.png', new BlobReader(await png(merged)), { level: 0 });
  await zip.add('Thumbnails/thumbnail.png', new BlobReader(await png(thumb)), { level: 0 });
  return zip.close();
}

function segment(size: number) {
  const bytes = new Uint8Array(size);
  return { bytes, view: new DataView(bytes.buffer) };
}

function plane(data: Uint8ClampedArray, channel: number, compressionHeader: boolean): Uint8Array<ArrayBuffer> {
  const start = compressionHeader ? 2 : 0, output = new Uint8Array(data.length / 4 + start);
  for (let i = 0; i < output.length - start; i++) output[i + start] = data[i * 4 + channel]!;
  return output;
}

/** A single-frame, layered RGB PSD with raw channels and an exact merged preview. */
export function exportPsd(p: Project, frame: number, choice: ExportChoice): Blob {
  const { layers, merged } = artwork(p, frame, choice), { width, height } = p, size = width * height;
  if ((layers.length + 1) * size > 35_000_000) throw new Error('There are too many layer pixels for PSD export. Export fewer passes or use OpenRaster.');
  const records: Uint8Array<ArrayBuffer>[] = [], channels: Uint8Array<ArrayBuffer>[] = [];
  const encoder = new TextEncoder();
  for (const l of layers) {
    const name = encoder.encode(l.name.replace(/[^\x20-\x7e]/g, '?').slice(0, 63));
    const padded = Math.ceil((1 + name.length) / 4) * 4;
    const rec = segment(66 + padded), x = rec.view;
    x.setUint32(8, height); x.setUint32(12, width); x.setUint16(16, 4);
    const channelsById = [3, 0, 1, 2];
    const src = l.canvas.getContext('2d')!.getImageData(0, 0, width, height).data;
    for (const [i, channel] of channelsById.entries()) {
      x.setInt16(18 + i * 6, i - 1); x.setUint32(20 + i * 6, size + 2);
      channels.push(plane(src, channel, true));
    }
    rec.bytes.set(encoder.encode(`8BIM${blendKeys[l.blend] ?? 'norm'}`), 42);
    rec.bytes[50] = Math.round(l.opacity * 2.55);
    x.setUint32(54, 8 + padded);
    rec.bytes[66] = name.length; rec.bytes.set(name, 67);
    records.push(rec.bytes);
  }
  const layerSize = records.reduce((n, r) => n + r.length, 2) + channels.length * (size + 2);
  const header = segment(44), v = header.view;
  header.bytes.set(encoder.encode('8BPS')); v.setUint16(4, 1); v.setUint16(12, 4); v.setUint32(14, height); v.setUint32(18, width);
  v.setUint16(22, 8); v.setUint16(24, 3); v.setUint32(34, layerSize + 8); v.setUint32(38, layerSize); v.setInt16(42, -layers.length);
  const rgba = merged.getContext('2d')!.getImageData(0, 0, width, height).data;
  const composite = [0, 1, 2, 3].map((channel) => plane(rgba, channel, false));
  return new Blob([header.bytes, ...records, ...channels, new Uint8Array(6), ...composite], { type: 'image/vnd.adobe.photoshop' });
}

export async function exportSpriteSheet(p: Project, choice: ExportChoice, progress: (done: number, all: number) => void): Promise<Blob> {
  const maxSide = 4096, { width, height } = p, [from, to] = p.range;
  if (width > maxSide || height > maxSide) throw new Error('Sprite sheets require drawings up to 4096 px.');
  const count = to - from + 1;
  if (count > 600 || count * width * height > 125_000_000) throw new Error('Choose a shorter range to export this sprite sheet.');
  const cols = Math.min(Math.floor(maxSide / width), Math.ceil(Math.sqrt(count * height / width)));
  const rows = Math.floor(maxSide / height), perPage = cols * rows;
  const zip = new ZipWriter(new BlobWriter('application/zip'));
  const frames: { frame: number; sheet: string; x: number; y: number; width: number; height: number }[] = [];
  const buffer = makeCanvas(width, height);
  const starts = exposureStarts(p);
  let at = -1, renderedProgress = 0;
  for (let page = 0, base = 0; base < count; page++, base += perPage) {
    const items = Math.min(count - base, perPage), name = `sheet-${String(page + 1).padStart(2, '0')}.png`;
    const sheet = makeCanvas(Math.min(items, cols) * width, Math.ceil(items / cols) * height), g = sheet.getContext('2d')!;
    for (let i = 0; i < items; i++) {
      const frame = from + base + i, next = exposureAt(p, frame), fraction = holdProgress(p, next, frame, starts[next]);
      if (at !== next || fraction !== renderedProgress) {
        at = next; renderedProgress = fraction;
        composeFrame(p, at, { line: choice.line, color: choice.color, lights: true, only: choice.lights, holdProgress: fraction }, buffer);
      }
      const x = (i % cols) * width, y = Math.floor(i / cols) * height;
      g.drawImage(buffer, x, y);
      frames.push({ frame, sheet: name, x, y, width, height });
    }
    await zip.add(name, new BlobReader(await png(sheet)), { level: 0 });
    sheet.width = sheet.height = 0;
    progress(base + items, count);
  }
  await zip.add('frames.json', new TextReader(JSON.stringify({ name: p.name, fps: p.fps, frames }, null, 2)));
  return zip.close();
}
