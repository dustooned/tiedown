/**
 * Send: every layer as its own transparent PNG sequence with matching frame numbers, plus the
 * combined picture, in one ZIP. A note lists the stacking order and blend modes for other apps.
 */
import { BlobWriter, BlobReader, TextReader, ZipWriter } from '@zip.js/zip.js';
import { exposureAt, exposureStarts, holdProgress, lightOpacity, type Project } from '../core/project';
import { colorLayer, composeFrame, lightLayer, litInkLayer, makeCanvas } from '../render/render';

export interface ExportChoice { line: boolean; color: boolean; lights: Record<string, boolean>; combined: boolean }

const blob = (c: HTMLCanvasElement) => new Promise<Blob>((res, rej) => c.toBlob((b) => (b ? res(b) : rej(new Error('picture failed'))), 'image/png'));

const BLEND_NAME: Record<string, string> = { 'soft-light': 'Soft Light', multiply: 'Multiply', screen: 'Screen', 'source-over': 'Normal' };

export async function exportPngLayers(p: Project, choice: ExportChoice, onProgress?: (done: number, all: number) => void): Promise<Blob> {
  const zip = new ZipWriter(new BlobWriter('application/zip'));
  const [a, b] = p.range;
  const safe = p.name.replace(/[^\w-]+/g, '_') || 'shot';
  const { line, color, combined } = choice;
  const only = Object.fromEntries(p.lights.map((l) => [l.id, choice.lights[l.id] !== false]));
  const lights = p.lights.filter((l) => l.on && only[l.id]);
  const inkLit = line && lights.some((l) => l.affectInk && lightOpacity(p, l) > 0);
  const stack: string[] = [];
  if (color) stack.push('color (Normal)');
  for (const l of lights) stack.push(`${folder(l.name)} (${BLEND_NAME[l.blend] ?? l.blend}, ${Number(lightOpacity(p, l).toFixed(4))}% opacity, clipped to color)`);
  if (line) stack.push('line (Normal, on top)');
  const note = [
    `TieDown export: ${p.name}`, `${p.width}×${p.height}, ${p.fps} fps, frames ${a} to ${b}.`, '',
    'Stack these folders bottom to top:', ...stack.map((s, i) => `${i + 1}. ${s}`), '',
    'Each light is already cut to its part. Use the blend mode and opacity listed above.',
    ...(inkLit ? ['The line sequence includes light passes with Affect ink enabled.'] : []),
    combined ? 'The "combined" folder holds the finished picture.' : '',
  ].join('\n');
  await zip.add(`${safe}/README.txt`, new TextReader(note));
  const total = b - a + 1;
  const starts = exposureStarts(p);
  let renderedExposure = -1, renderedProgress = 0;
  let pictures: { path: string; png: Blob }[] = [];
  for (let f = a; f <= b; f++) {
    onProgress?.(f - a, total);
    const ei = exposureAt(p, f), progress = holdProgress(p, ei, f, starts[ei]);
    // Holds reuse the encoded images. New exposures can have different light keys on the same drawing.
    if (ei !== renderedExposure || progress !== renderedProgress) {
      pictures = [];
      const e = p.exposures[ei]!;
      if (line) pictures.push({ path: `line/${safe}_line`, png: await blob(litInkLayer(p, ei, only, undefined, progress)) });
      if (color) pictures.push({ path: `color/${safe}_color`, png: await blob(colorLayer(p, e.drawing)) });
      for (const l of lights) {
        const layer = lightLayer(p, ei, l, true, undefined, 'paint', progress) ?? makeCanvas(p.width, p.height);
        const name = folder(l.name);
        pictures.push({ path: `${name}/${safe}_${name}`, png: await blob(layer) });
      }
      if (combined) {
        const frame = composeFrame(p, ei, { color, line, lights: true, only, holdProgress: progress });
        pictures.push({ path: `combined/${safe}`, png: await blob(frame) });
      }
      renderedExposure = ei;
      renderedProgress = progress;
    }
    const n = String(f).padStart(4, '0');
    for (const { path, png } of pictures) {
      await zip.add(`${safe}/${path}_${n}.png`, new BlobReader(png));
    }
  }
  return zip.close();
}

const folder = (name: string) => name.toLowerCase().replace(/\s+/g, '-');

export function download(b: Blob, name: string): void {
  const url = URL.createObjectURL(b);
  const a = document.createElement('a');
  a.href = url; a.download = name;
  document.body.append(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 10000);
}
