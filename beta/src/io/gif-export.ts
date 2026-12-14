import { exposureStarts, holdProgress, movesInHold, type Project } from '../core/project';
import { composeFrame, makeCanvas } from '../render/render';
import type { ExportChoice } from './exportpng';

export async function exportGif(p: Project, choice: ExportChoice, progress: (done: number, all: number) => void): Promise<Blob> {
  const { gifHeader, gifFrame, ColourSample, medianCut, mapToPalette } = await import('../vendor/2dope-media.js');
  const [from, through] = p.range, starts = exposureStarts(p);
  const shots = p.exposures.flatMap((e, i) => {
    const start = Math.max(starts[i]!, from), end = Math.min(starts[i]! + e.length, through + 1);
    if (end <= start) return [];
    if (!movesInHold(p, i)) return [{ i, start: start - from, end: end - from, fraction: 0 }];
    return Array.from({ length: end - start }, (_, offset) => ({ i, start: start + offset - from, end: start + offset + 1 - from,
      fraction: holdProgress(p, i, start + offset, starts[i]) }));
  });
  const scale = Math.min(1, 480 / Math.max(p.width, p.height));
  const width = Math.max(1, Math.round(p.width * scale)), height = Math.max(1, Math.round(p.height * scale));
  if (shots.length * width * height > 28_000_000) throw new Error('Choose a shorter frame range for GIF export.');
  const art = makeCanvas(p.width, p.height), small = makeCanvas(width, height), g = small.getContext('2d', { willReadFrequently: true })!;
  const frame = ({ i, fraction }: typeof shots[number]) => {
    composeFrame(p, i, { color: choice.color, line: choice.line, lights: true, only: choice.lights, background: '#fff', holdProgress: fraction }, art);
    g.drawImage(art, 0, 0, width, height);
    return g.getImageData(0, 0, width, height).data;
  };
  const sample = new ColourSample();
  const step = Math.max(1, Math.ceil(shots.length / 16));
  for (let i = 0; i < shots.length; i += step) sample.add(frame(shots[i]!), Math.max(1, Math.floor(width * height / 1024)));
  const palette = medianCut(sample.px, 256), chunks: BlobPart[] = [gifHeader(width, height, palette)];
  for (const [index, shot] of shots.entries()) {
    progress(index, shots.length);
    if (index % 4 === 0) await new Promise<void>((resolve) => window.setTimeout(resolve, 0));
    const rgba = frame(shot), mapped = mapToPalette(rgba, width, height, palette, { dither: 'none', ditherScale: 1 });
    let remaining = Math.max(1, Math.round(shot.end * 100 / p.fps) - Math.round(shot.start * 100 / p.fps));
    while (remaining > 0) {
      const delay = Math.min(65535, remaining);
      chunks.push(gifFrame(rgba, width, height, delay, false, mapped));
      remaining -= delay;
    }
  }
  chunks.push(new Uint8Array([0x3b]));
  progress(shots.length, shots.length);
  return new Blob(chunks, { type: 'image/gif' });
}
