/**
 * Send: every layer as its own transparent PNG sequence with matching frame numbers, plus the
 * combined picture, in one ZIP. A note lists the stacking order and blend modes for other apps.
 */
import { BlobWriter, BlobReader, TextReader, ZipWriter } from '@zip.js/zip.js';
import { exposureAt, type Project } from '../core/project';
import { colorLayer, composeFrame, lightLayer, lineOf, makeCanvas } from '../render/render';

export interface ExportChoice { line: boolean; color: boolean; lights: Record<string, boolean>; combined: boolean }

const blob = (c: HTMLCanvasElement) => new Promise<Blob>((res, rej) => c.toBlob((b) => (b ? res(b) : rej(new Error('picture failed'))), 'image/png'));

const BLEND_NAME: Record<string, string> = { 'soft-light': 'Soft Light', multiply: 'Multiply', screen: 'Screen', 'source-over': 'Normal' };

export async function exportPngLayers(p: Project, choice: ExportChoice, onProgress?: (done: number, all: number) => void): Promise<Blob> {
  const zip = new ZipWriter(new BlobWriter('application/zip'));
  const [a, b] = p.range;
  const safe = p.name.replace(/[^\w-]+/g, '_') || 'shot';
  const lights = p.lights.filter((l) => l.on && choice.lights[l.id] !== false);
  const stack: string[] = [];
  if (choice.color) stack.push('color (Normal)');
  for (const l of lights) stack.push(`${folder(l.name)} (${BLEND_NAME[l.blend] ?? l.blend}, ${l.strength}% opacity, clipped to color)`);
  if (choice.line) stack.push('line (Normal, on top)');
  const note = [
    `TieDown export: ${p.name}`, `${p.width}×${p.height}, ${p.fps} fps, frames ${a} to ${b}.`, '',
    'Stack these folders bottom to top:', ...stack.map((s, i) => `${i + 1}. ${s}`), '',
    'Each light is already cut to its part. Use the blend mode and opacity listed above.',
    choice.combined ? 'The "combined" folder holds the finished picture.' : '',
  ].join('\n');
  await zip.add(`${safe}/README.txt`, new TextReader(note));
  const total = b - a + 1;
  for (let f = a; f <= b; f++) {
    onProgress?.(f - a, total);
    const ei = exposureAt(p, f), e = p.exposures[ei]!;
    const n = String(f).padStart(4, '0');
    if (choice.line) await zip.add(`${safe}/line/${safe}_line_${n}.png`, new BlobReader(await blob(lineOf(p.drawings[e.drawing]!))));
    if (choice.color) await zip.add(`${safe}/color/${safe}_color_${n}.png`, new BlobReader(await blob(colorLayer(p, e.drawing))));
    for (const l of lights) {
      const layer = lightLayer(p, ei, l) ?? makeCanvas(p.width, p.height);
      await zip.add(`${safe}/${folder(l.name)}/${safe}_${folder(l.name)}_${n}.png`, new BlobReader(await blob(layer)));
    }
    if (choice.combined) {
      const c = composeFrame(p, ei, { color: choice.color, line: choice.line, lights: true, only: Object.fromEntries(p.lights.map((l) => [l.id, choice.lights[l.id] !== false])) });
      await zip.add(`${safe}/combined/${safe}_${n}.png`, new BlobReader(await blob(c)));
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
