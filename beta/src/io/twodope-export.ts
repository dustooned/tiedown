import { BlobReader, BlobWriter, TextReader, ZipWriter } from '@zip.js/zip.js';
import { lightOpacity, movesInHold, totalFrames, type Project } from '../core/project';
import { preservesSourceFill } from '../core/paint';
import { inkLayer, lightLayer, lineOf, litInkLayer } from '../render/render';
import { twoDopeColor, twoDopePasses } from '../render/twodope-preview';
import type { ExportChoice } from './exportpng';
import { twoDopeReturnIssue, type LayerFile, type TwoDopeFile } from './twodope';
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
  previous?: TwoDopeFile,
): Promise<Blob> {
  const origin = p.source.twoDope;
  if (!origin?.archiveKey) throw new Error('Open the original .2dope in this version of TieDown to enable this export.');
  if (origin.archiveKey !== src.archiveKey) throw new Error('Choose the same .2dope you opened in TieDown.');
  if (!src.complete) throw new Error('Some files in the original archive could not be copied.');
  if (src.file.format !== '2dope' || !Number.isInteger(src.file.schema) || src.file.schema < 2) {
    throw new Error('Open the original shot in 2Dope and save it in the current format first.');
  }

  const wrapperIndex = previous ? validatePreviousCopy(src, previous, origin.layerId) : undefined;
  const baseArchive = previous ?? src;
  const file = structuredClone(baseArchive.file);
  const main = file.comps[file.main]!;
  if (wrapperIndex !== undefined) main.layers.splice(wrapperIndex, 1);
  const index = main.layers.findIndex((layer) => layer.id === origin.layerId);
  const source = main.layers[index];
  if (source?.kind !== 'drawings' || !source.transform) throw new Error('The original drawings layer is missing.');
  const issue = twoDopeReturnIssue(source);
  if (issue) throw new Error(issue);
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
      if (path && !baseArchive.entries.has(path)) throw new Error('A drawing picture is missing from the 2Dope archive.');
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
  const names = [...baseArchive.entries.keys()];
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
  // Preserve source layer time for transforms and Line part keys. The returned raster has one cel per TieDown exposure.
  const linear = { interp: 'linear' } as const;
  const offset = firstFrame - (source.start ?? 0);
  if (Math.abs(offset) > 1_000_000 || Math.abs(offset + frames - 1) > 1_000_000 || firstFrame + frames > 1_000_000) {
    throw new Error('The source timing is outside the range the 2Dope file format can store.');
  }
  const keys = [{ f: offset, v: 0, in: linear, out: linear }];
  if (frames > 1) keys.push({ f: offset + frames - 1, v: frames - 1, in: linear, out: linear });
  const shotClock = { keys, value: 0 };
  const shadedInk = p.drawings.some((d) => !!file.drawings[d.id]?.line) && p.lights.some((light) =>
    light.affectInk && light.on && lightOpacity(p, light) > 0 && choice.lights[light.id] !== false &&
    (light.covers || p.shapes.some((s) => s.light === light.id && !s.remove && s.strength > 0)));
  const sourceLinePart = parts?.line as { tint?: string | null; opacity?: object } | undefined;
  const rasterProject = p.drawings.some((d) => d.rasterLine) ? {
    ...p, drawings: p.drawings.map((d) => d.rasterLine ? { ...d, line: d.rasterLine } : d),
  } : p;
  // A native vector layer preserves tweening and any source tint when the raster uses TieDown's ink colours.
  const separateVectors = shadedInk && !!(tweenVectors || sourceLinePart?.tint) &&
    !!exposures?.some((e) => file.drawings[e.drawing]?.vectors?.length);
  if (separateVectors && Object.keys(file.comps).length >= 499) throw new Error('This shot has too many compositions for the TieDown ink and shot precomps.');
  const linePart = separateVectors && sourceLinePart ? { ...sourceLinePart, opacity: { value: 100 } } : sourceLinePart;
  const tintedLines = new Map<string, HTMLCanvasElement>();
  const shotInk = Object.keys(p.inkColors ?? {}).length > 0;
  const nativeLine = (vectorsOnly: boolean): LayerFile => {
    const lineId = vectorsOnly ? 'vectors' : 'line';
    const lineDrawings = new Map<string, string>();
    const projectLines = new Map(p.drawings.map((d, i) => [d.id, i]));
    const lineExposures = exposures?.map((exposure) => {
      let id = lineDrawings.get(exposure.drawing);
      if (!id) {
        const drawing = file.drawings[exposure.drawing];
        if (!drawing) throw new Error('A drawing is missing from the original layer.');
        id = `${prefix}-${lineId}-${lineDrawings.size + 1}`;
        lineDrawings.set(exposure.drawing, id);
        const copy = { ...drawing, num: celNumber(), line: vectorsOnly ? null : drawing.line, fill: null };
        file.drawings[id] = copy;
        const di = projectLines.get(exposure.drawing);
        if (!vectorsOnly && di !== undefined && drawing.line && (shotInk || p.drawings[di]!.ink)) {
          const styled = inkLayer(rasterProject, di);
          if (styled !== lineOf(rasterProject.drawings[di]!)) {
            const asset = `assets/${id}.png`;
            copy.line = asset;
            tintedLines.set(asset, styled);
          }
        }
      }
      return { drawing: id, length: exposure.length, ease: exposure.ease };
    });
    return {
      ...makeLayer(lineId, vectorsOnly ? 'Vector ink' : 'Line'), start: -offset, exposures: lineExposures,
      play, loop, speed, single, timeRemap, tweenVectors,
      visible: vectorsOnly || choice.line, parts: { line: linePart, fill: { visible: false } },
    };
  };
  const line: LayerFile = shadedInk ? {
    ...makeLayer(separateVectors ? 'raster-ink' : 'line', separateVectors ? 'Raster ink' : 'Line'),
    start: -offset, timeRemap: offset ? shotClock : undefined, visible: separateVectors || choice.line,
    // A source tint applied after the baked light would replace the shaded pixels.
    parts: { line: linePart && { ...linePart, tint: null, grad: undefined }, fill: { visible: false } },
  } : nativeLine(false);
  let lineLayer = line;
  if (separateVectors) {
    const inkComp = `${prefix}-ink`;
    file.comps[inkComp] = { name: 'Line', width: p.width, height: p.height, fps: p.fps,
      duration: frames, background: null, folder: null, layers: [nativeLine(true), line] };
    // Apply source Line opacity to the assembled ink so overlapping vector and raster strokes keep their coverage.
    lineLayer = { ...makeLayer('line', 'Line'), kind: 'comp', comp: inkComp, start: -offset, timeRemap: offset ? shotClock : undefined,
      transform: { ...identity(p.width, p.height), opacity: sourceLinePart?.opacity ?? { value: 100 } }, visible: choice.line, exposures: undefined };
  }
  const passes = twoDopePasses(p, choice);
  const lights = passes.layers.map(({ light, visible, native }) => ({ light, layer: {
    ...makeLayer(light.id, light.name, lightOpacity(p, light)), visible, clip: true, blend: native,
  }, drawings: new Map<number | string, string>(), empty: undefined as string | undefined }));
  const color = makeLayer('color', 'Color', choice.color ? 100 : 0);
  file.comps[prefix] = {
    name: 'TieDown', width: p.width, height: p.height, fps: p.fps,
    duration: frames, background: null, folder: null, layers: [lineLayer, ...lights.map(({ layer }) => layer).reverse(), color],
  };

  // Advance the new precomp once per main-comp frame. Keep the source start so its transform,
  // opacity and effects keys continue to run in the same layer time.
  main.layers.splice(index, 0, {
    ...placement, id: prefix, name: `TieDown · ${source.name}`, kind: 'comp', comp: prefix,
    in: firstFrame, out: firstFrame + frames, timeRemap: shotClock,
  });
  source.visible = false;

  const zip = new ZipWriter(new BlobWriter('application/zip'), { useWebWorkers: false });
  const progressTotal = baseArchive.entries.size - 1 + p.exposures.length + tintedLines.size;
  let done = 0;
  for (const [name, entry] of baseArchive.entries) {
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
  const addDrawing = async (part: string, i: number | string, canvas: HTMLCanvasElement | null, original: string | null = null) => {
    const id = `${prefix}-${part}-${i}`;
    const fill = original ?? (canvas ? `assets/${id}.png` : null);
    const num = celNumber();
    if (canvas && fill) await zip.add(fill, new BlobReader(await png(canvas)), { level: 0 });
    file.drawings[id] = { num, line: null, fill, vectors: [] };
    return id;
  };
  for (const [i, exposure] of p.exposures.entries()) {
    onProgress?.(done++, progressTotal);
    const drawing = p.drawings[exposure.drawing]!;
    if (shadedInk) {
      const original = file.drawings[drawing.id]!;
      const moving = original.line && p.lights.some((l) => l.on && l.affectInk && choice.lights[l.id] !== false && movesInHold(p, i, l.id));
      const count = moving ? exposure.length : 1;
      for (let sub = 0; sub < count; sub++) {
        const id = `${prefix}-lit-ink-${i + 1}${moving ? `-${sub + 1}` : ''}`;
        const copy = { ...original, num: celNumber(), fill: null, vectors: separateVectors ? [] : original.vectors };
        if (original.line) {
          const raster = litInkLayer(rasterProject, i, choice.lights, undefined, moving ? sub / (count - 1) : 0);
          if (raster !== lineOf(rasterProject.drawings[exposure.drawing]!)) {
            copy.line = `assets/${id}.png`;
            await zip.add(copy.line, new BlobReader(await png(raster)), { level: 0 });
          }
        }
        file.drawings[id] = copy;
        line.exposures!.push({ drawing: id, length: moving ? 1 : exposure.length });
      }
    }
    let base = colorDrawings.get(exposure.drawing);
    if (!base) {
      const original = !passes.bakeLit && preservesSourceFill(drawing, p.swatches) ? file.drawings[drawing.id]?.fill ?? null : null;
      base = await addDrawing('color', exposure.drawing, original ? null : twoDopeColor(p, i, passes.bakeLit), original);
      colorDrawings.set(exposure.drawing, base);
    }
    // The 2Dope clipping group applies the color plane's opacity when it draws these passes.
    color.exposures!.push({ drawing: base, length: exposure.length });
    for (const pass of lights) {
      const { light } = pass;
      const moving = !light.covers && movesInHold(p, i, light.id), count = moving ? exposure.length : 1;
      for (let sub = 0; sub < count; sub++) {
        const key = light.covers ? exposure.drawing : moving ? `${i + 1}-${sub + 1}` : i + 1;
        let id = pass.drawings.get(key);
        if (!id) {
          const matte = lightLayer(p, i, light, false, undefined, 'paint', moving ? sub / (count - 1) : 0);
          id = matte ? await addDrawing(light.id, key, matte) : (pass.empty ??= await addDrawing(light.id, 0, null));
          pass.drawings.set(key, id);
        }
        pass.layer.exposures!.push({ drawing: id, length: moving ? 1 : exposure.length });
      }
    }
  }
  await zip.add('project.json', new TextReader(JSON.stringify(file)));
  const result = await zip.close();
  onProgress?.(progressTotal, progressTotal);
  return result;
}

/** Identify a previously exported instance by its position and check that it wraps the same source art. */
export function validatePreviousCopy(source: TwoDopeFile, previous: TwoDopeFile, layerId: string): number | undefined {
  if (!previous.complete || previous.file.format !== '2dope') throw new Error('Choose a complete returned TieDown .2dope copy.');
  const main = previous.file.comps[previous.file.main]!;
  const at = main.layers.findIndex((layer) => layer.id === layerId), base = main.layers[at], wrapper = main.layers[at - 1];
  const original = source.file.comps[source.file.main]!.layers.find((layer) => layer.id === layerId);
  const isReturned = (layer?: LayerFile) => {
    const child = layer?.comp && previous.file.comps[layer.comp];
    return layer?.kind === 'comp' && layer.id.startsWith('td') && layer.name.startsWith('TieDown · ') &&
      child && child.name === 'TieDown' && ['Line', 'Shadow', 'Color'].every((name) => child.layers.some((pass) => pass.name === name));
  };
  if (base?.kind !== 'drawings' || !original?.exposures || !main.layers.some(isReturned)) throw new Error('Choose a returned TieDown copy that contains the matching source layer.');
  const previouslyReturned = isReturned(wrapper) && (wrapper!.name === `TieDown · ${base.name}` || wrapper!.name === `TieDown · ${original.name}`);
  for (const { drawing } of original.exposures) {
    const a = source.file.drawings[drawing], b = previous.file.drawings[drawing];
    if (!a || !b || JSON.stringify(a.vectors ?? []) !== JSON.stringify(b.vectors ?? [])) {
      throw new Error('The returned copy has different source artwork. Refresh the source first.');
    }
    for (const plane of ['line', 'fill'] as const) {
      const first = a[plane], second = b[plane];
      if (!first && !second) continue;
      const x = first ? source.entries.get(first) : undefined, y = second ? previous.entries.get(second) : undefined;
      if (!x || !y || x.signature !== y.signature || x.uncompressedSize !== y.uncompressedSize) {
        throw new Error('The returned copy has different source artwork. Refresh the source first.');
      }
    }
  }
  return previouslyReturned ? at - 1 : undefined;
}
