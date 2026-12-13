import { BlobReader, BlobWriter, TextReader, ZipWriter } from '@zip.js/zip.js';
import { totalFrames, type Project } from '../core/project';
import { preservesSourceFill } from '../core/paint';
import { colorLayer, inkLayer, lightLayer, lineOf } from '../render/render';
import type { ExportChoice } from './exportpng';
import type { LayerFile, TwoDopeFile } from './twodope';
import { compFrames, layerTiming } from './twodope-timing';

function identity(w: number, h: number, opacity = 100) {
  return {
    anchor: { value: [w / 2, h / 2] }, position: { value: [w / 2, h / 2] },
    scale: { value: [100, 100] }, rotation: { value: 0 }, opacity: { value: opacity },
  };
}

const png = (canvas: HTMLCanvasElement) => new Promise<Blob>((resolve, reject) => {
  canvas.toBlob((blob) => blob ? resolve(blob) : reject(new Error('Could not make a picture.')), 'image/png');
});

/** Make a separate copy of the source shot with an editable 2Dope precomp above its source. */
export async function exportTwoDope(
  p: Project, src: TwoDopeFile, choice: ExportChoice, onProgress?: (done: number, all: number) => void,
): Promise<Blob> {
  const origin = p.source.twoDope;
  if (!origin?.archiveKey) throw new Error('Open the original .2dope in this version of TieDown to enable this export.');
  if (origin.archiveKey !== src.archiveKey) throw new Error('Choose the same .2dope you opened in TieDown.');
  if (!src.complete) throw new Error('Some files in the original archive could not be copied.');
  if (src.file.format !== '2dope' || !Number.isInteger(src.file.schema) || src.file.schema < 2) {
    throw new Error('Open the original shot in 2Dope and save it in the current format first.');
  }

  const file = structuredClone(src.file);
  const main = file.comps[file.main]!;
  const index = main.layers.findIndex((layer) => layer.id === origin.layerId);
  const source = main.layers[index];
  if (source?.kind !== 'drawings' || !source.transform) throw new Error('The original drawings layer is missing.');
  if (source.clip) throw new Error('The selected layer is clipped to another layer. Choose its base drawings layer.');
  if (source.adjust || source.video || source.caption || source.title || source.parts?.fill) {
    throw new Error('Choose a plain drawings layer without custom Fill settings.');
  }
  const { firstFrame, holds, frames } = layerTiming(source, compFrames(file.comps, file.main));
  if (firstFrame !== origin.firstFrame || frames !== totalFrames(p) || holds.length !== p.exposures.length ||
      holds.some((hold, i) => hold.length !== p.exposures[i]!.length || hold.drawing !== p.drawings[p.exposures[i]!.drawing]?.id)) {
    throw new Error('The timing in this TieDown project differs from its original layer.');
  }
  if (file.canvas.width !== p.width || file.canvas.height !== p.height || main.fps !== p.fps) {
    throw new Error('The TieDown project size or frame rate differs from the original shot.');
  }
  if (Object.keys(file.comps).length >= 500 || main.layers.length >= 1000) {
    throw new Error('This shot already has too many layers or compositions for another precomp.');
  }
  for (const drawing of Object.values(file.drawings)) {
    for (const path of [drawing.line, drawing.fill]) {
      if (path && !src.entries.has(path)) throw new Error('A drawing picture is missing from the original archive.');
    }
  }
  const celNumbers = new Set(Object.values(file.drawings).map((drawing) => drawing.num));
  let nextCel = 1;
  let drawingCount = Object.keys(file.drawings).length;
  const celNumber = () => {
    if (++drawingCount > 20_000) throw new Error('This shot already has too many drawings for another precomp.');
    while (celNumbers.has(nextCel)) nextCel++;
    return nextCel++;
  };

  // 2Dope stores layers top first. Use a fresh prefix for the wrapper, child layers, and assets.
  const ids = new Set([...Object.keys(file.comps), ...Object.keys(file.drawings),
    ...Object.values(file.comps).flatMap((comp) => comp.layers.map((layer) => layer.id))]);
  const names = [...src.entries.keys()];
  let prefix: string;
  let suffix = 0;
  do { prefix = `td${++suffix}`; }
  while ([...ids].some((id) => id === prefix || id.startsWith(prefix + '-')) ||
    names.some((name) => name.startsWith(`assets/${prefix}-`)));
  const makeLayer = (part: string, name: string, opacity = 100): LayerFile => ({
    id: `${prefix}-${part}`, name, kind: 'drawings', start: 0, in: 0, out: frames,
    exposures: [], visible: true, transform: identity(p.width, p.height, opacity),
  });
  const {
    exposures, play, loop, speed, single, timeRemap, parts, tweenVectors, cel, painted, still, alphaLock, ...placement
  } = source;
  // Reuse unstyled PNGs and vectors. New raster ink belongs to the copy's independent drawings.
  const lineDrawings = new Map<string, string>();
  const projectLines = new Map(p.drawings.map((d, i) => [d.id, i]));
  const tintedLines = new Map<string, HTMLCanvasElement>();
  const shotInk = Object.keys(p.inkColors ?? {}).length > 0;
  const lineExposures = exposures?.map((exposure) => {
    let id = lineDrawings.get(exposure.drawing);
    if (!id) {
      const drawing = file.drawings[exposure.drawing];
      if (!drawing) throw new Error('A drawing is missing from the original layer.');
      id = `${prefix}-line-${lineDrawings.size + 1}`;
      lineDrawings.set(exposure.drawing, id);
      const copy = { ...drawing, num: celNumber(), fill: null };
      file.drawings[id] = copy;
      const di = projectLines.get(exposure.drawing);
      if (di !== undefined && drawing.line && (shotInk || p.drawings[di]!.ink)) {
        const styled = inkLayer(p, di);
        if (styled !== lineOf(p.drawings[di]!)) {
          const asset = `assets/${id}.png`;
          copy.line = asset;
          tintedLines.set(asset, styled);
        }
      }
    }
    return { drawing: id, length: exposure.length, ease: exposure.ease };
  });
  const line: LayerFile = {
    ...makeLayer('line', 'Line'), start: (source.start ?? 0) - firstFrame, exposures: lineExposures,
    play, loop, speed, single, timeRemap, tweenVectors,
    visible: choice.line, parts: { line: parts?.line, fill: { visible: false } },
  };
  const shadow = p.lights.find((light) => light.id === 'shadow');
  const dark: LayerFile = {
    ...makeLayer('shadow', 'Shadow', shadow?.strength ?? 100),
    visible: !!shadow?.on && choice.lights.shadow !== false,
    clip: true, blend: 'multiply',
  };
  const color = makeLayer('color', 'Color', choice.color ? 100 : 0);
  file.comps[prefix] = {
    name: 'TieDown', width: p.width, height: p.height, fps: p.fps,
    duration: frames, background: null, folder: null, layers: [line, dark, color],
  };

  // Advance the new precomp once per main-comp frame. Keep the source start so its transform,
  // opacity and effects keys continue to run in the same layer time.
  const linear = { interp: 'linear' } as const;
  const offset = firstFrame - (source.start ?? 0);
  if (Math.abs(offset) > 1_000_000 || Math.abs(offset + frames - 1) > 1_000_000 || firstFrame + frames > 1_000_000) {
    throw new Error('The source timing is outside the range the 2Dope file format can store.');
  }
  const keys = [{ f: offset, v: 0, in: linear, out: linear }];
  if (frames > 1) keys.push({ f: offset + frames - 1, v: frames - 1, in: linear, out: linear });
  main.layers.splice(index, 0, {
    ...placement, id: prefix, name: `TieDown · ${source.name}`, kind: 'comp', comp: prefix,
    in: firstFrame, out: firstFrame + frames, timeRemap: { keys, value: 0 },
  });
  source.visible = false;

  const zip = new ZipWriter(new BlobWriter('application/zip'), { useWebWorkers: false });
  const progressTotal = src.entries.size - 1 + p.exposures.length + tintedLines.size;
  let done = 0;
  for (const [name, entry] of src.entries) {
    if (name === 'project.json') continue;
    onProgress?.(done++, progressTotal);
    const blob = await entry.getData(new BlobWriter(), { checkSignature: true });
    await zip.add(name, new BlobReader(blob), { level: 0 });
  }
  for (const [name, styled] of tintedLines) {
    onProgress?.(done++, progressTotal);
    await zip.add(name, new BlobReader(await png(styled)), { level: 0 });
  }
  const colorDrawings = new Map<number, string>();
  const addDrawing = async (part: string, i: number, canvas: HTMLCanvasElement | null, original: string | null = null) => {
    const id = `${prefix}-${part}-${i}`;
    const fill = original ?? (canvas ? `assets/${id}.png` : null);
    const num = celNumber();
    if (canvas && fill) await zip.add(fill, new BlobReader(await png(canvas)), { level: 0 });
    file.drawings[id] = { num, line: null, fill, vectors: [] };
    return id;
  };
  let emptyShadow: string | undefined;
  for (const [i, exposure] of p.exposures.entries()) {
    onProgress?.(done++, progressTotal);
    let base = colorDrawings.get(exposure.drawing);
    if (!base) {
      const drawing = p.drawings[exposure.drawing]!;
      const original = preservesSourceFill(drawing, p.swatches) ? file.drawings[drawing.id]?.fill ?? null : null;
      base = await addDrawing('color', exposure.drawing, original ? null : colorLayer(p, exposure.drawing), original);
      colorDrawings.set(exposure.drawing, base);
    }
    // The 2Dope clipping group applies the color plane's opacity when it draws these passes.
    const matte = shadow ? lightLayer(p, i, shadow, false) : null;
    const shade = matte ? await addDrawing('shadow', i + 1, matte) : (emptyShadow ??= await addDrawing('shadow', 0, null));
    color.exposures!.push({ drawing: base, length: exposure.length });
    dark.exposures!.push({ drawing: shade, length: exposure.length });
  }
  await zip.add('project.json', new TextReader(JSON.stringify(file)));
  const result = await zip.close();
  onProgress?.(progressTotal, progressTotal);
  return result;
}
