import { exposureAt, exposureStarts, holdProgress, newProject, type Project } from '../core/project';
import { samePixels } from '../core/sequence';
import { composeFrame, makeCanvas } from '../render/render';
import type { ExportChoice } from './exportpng';
import { isOpaque, removeWhite } from './images';

export const VIDEO = /\.(mp4|mov|m4v|webm)$/i;
const FPS = [12, 24, 25, 30, 60];

export function videoImportSize(w: number, h: number, frames: number, maxSide: number): [number, number] {
  // Each unique drawing retains RGBA ink and one swatch byte per pixel.
  const scale = Math.min(1, maxSide / Math.max(w, h), Math.sqrt(384 * 1024 * 1024 / (5 * w * h * frames)));
  return [Math.max(1, Math.round(w * scale)), Math.max(1, Math.round(h * scale))];
}

export async function openVideo(file: File) {
  const { Input, BlobSource, ALL_FORMATS, CanvasSink } = await import('mediabunny');
  const input = new Input({ source: new BlobSource(file), formats: ALL_FORMATS });
  try {
    const track = await input.getPrimaryVideoTrack();
    if (!track || !await track.canDecode()) throw new Error('This browser cannot decode this video. Try MP4 with H.264 or a PNG sequence.');
    const [start, end] = await Promise.all([track.getFirstTimestamp(), track.computeDuration()]);
    const duration = end - start, w = track.displayWidth, h = track.displayHeight;
    if (!(duration > 0 && Number.isFinite(duration) && w > 0 && h > 0)) throw new Error('The clip is missing a usable duration or picture size.');
    const rate = (await track.computePacketStats(60).catch(() => null))?.averagePacketRate || 24;
    const fps = FPS.reduce((a, b) => Math.abs(b - rate) < Math.abs(a - rate) ? b : a, 24);
    const thumb = await new CanvasSink(track, { width: Math.min(400, w) }).getCanvas(start);
    if (!thumb) throw new Error('Could not decode the first video frame.');
    const preview = makeCanvas(thumb.canvas.width, thumb.canvas.height);
    preview.getContext('2d')!.drawImage(thumb.canvas, 0, 0);
    const frames = (rate: number) => Math.max(1, Math.ceil(duration * rate - 1e-5));
    const importShot = async (rate: number, maxSide: number, liftWhite: boolean, progress: (done: number, total: number) => void): Promise<Project> => {
      const count = frames(rate);
      if (count > 1800) throw new Error('Choose a shorter clip or a lower import frame rate. TieDown stores the sampled drawings in memory.');
      const [width, height] = videoImportSize(w, h, count, maxSide);
      const p = newProject(file.name.replace(/\.\w+$/, ''), width, height, rate);
      p.source = { kind: 'images', name: file.name };
      const g = makeCanvas(width, height).getContext('2d', { willReadFrequently: true })!;
      const sink = new CanvasSink(track, { width, height, fit: 'fill' });
      const timestamps = Array.from({ length: count }, (_, i) => start + i / rate);
      let i = 0, lifted = false;
      for await (const result of sink.canvasesAtTimestamps(timestamps)) {
        if (!result) throw new Error(`The video stopped decoding at frame ${i + 1}.`);
        g.clearRect(0, 0, width, height);
        g.drawImage(result.canvas, 0, 0);
        let line = g.getImageData(0, 0, width, height);
        if (liftWhite && isOpaque(line)) { line = removeWhite(line); lifted = true; }
        const prev = p.exposures.at(-1);
        if (prev && samePixels(p.drawings[prev.drawing]!.line.data, line.data)) prev.length++;
        else {
          p.exposures.push({ drawing: p.drawings.length, length: 1 });
          p.drawings.push({ id: `d${p.drawings.length + 1}`, line, paint: new Uint8Array(width * height), rev: 0 });
        }
        progress(++i, count);
      }
      if (i !== count) throw new Error('The video ended before the selected frames could be sampled.');
      p.range = [1, i];
      p.source.note = `${i} frames sampled at ${rate} fps.${lifted ? ' White backdrop lifted from opaque frames.' : ''}`;
      return p;
    };
    return { w, h, fps, duration, preview, frames, importShot, close: () => input.dispose() };
  } catch (error) { input.dispose(); throw error; }
}

export async function exportMp4(p: Project, choice: ExportChoice, progress: (done: number, all: number) => void): Promise<Blob> {
  const { Output, BufferTarget, Mp4OutputFormat, CanvasSource, canEncodeVideo } = await import('mediabunny');
  const width = p.width + p.width % 2, height = p.height + p.height % 2;
  const bitrate = Math.round(Math.max(2_000_000, width * height * p.fps * .13));
  if (!await canEncodeVideo('avc', { width, height, frameRate: p.fps, bitrate })) {
    throw new Error('This browser cannot encode MP4 at this size and frame rate. PNG layers are available.');
  }
  const canvas = makeCanvas(width, height), frame = makeCanvas(p.width, p.height), g = canvas.getContext('2d')!;
  const target = new BufferTarget();
  const output = new Output({ target, format: new Mp4OutputFormat({ fastStart: false }) });
  const video = new CanvasSource(canvas, { codec: 'avc', bitrate, keyFrameInterval: 2 });
  output.addVideoTrack(video, { frameRate: p.fps });
  const [first, last] = p.range, starts = exposureStarts(p);
  let previous = -1, renderedProgress = 0;
  try {
    await output.start();
    for (let f = first; f <= last; f++) {
      const exposure = exposureAt(p, f), fraction = holdProgress(p, exposure, f, starts[exposure]);
      if (exposure !== previous || fraction !== renderedProgress) {
        composeFrame(p, exposure, { color: choice.color, line: choice.line, lights: true, only: choice.lights, holdProgress: fraction }, frame);
        g.fillStyle = '#fff'; g.fillRect(0, 0, width, height); g.drawImage(frame, 0, 0);
        previous = exposure;
        renderedProgress = fraction;
      }
      await video.add((f - first) / p.fps, 1 / p.fps);
      progress(f - first + 1, last - first + 1);
    }
    video.close();
    await output.finalize();
    if (!target.buffer?.byteLength) throw new Error('The browser did not produce an MP4.');
    return new Blob([target.buffer], { type: 'video/mp4' });
  } finally {
    if (output.state !== 'finalized' && output.state !== 'canceled') await output.cancel().catch(() => {});
    canvas.width = frame.width = 0;
  }
}
