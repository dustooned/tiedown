import { BlobReader, BlobWriter, TextReader, ZipWriter } from '@zip.js/zip.js';
import { lightOpacity, linesRecoloured, movesInHold, totalFrames, type Project } from '../core/project';
import { preservesSourceFill } from '../core/paint';
import { inkLayer, lineOf, litInkLayer } from '../render/render';
import { twoDopeColor, twoDopeLight, twoDopePasses } from '../render/twodope-preview';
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

type ShotFile = TwoDopeFile['file'];

function layerFactory(p: Project, frames: number, prefix: string) {
  return (part: string, name: string, opacity = 100): LayerFile => ({
    id: `${prefix}-${part}`, name, kind: 'drawings', start: 0, in: 0, out: frames,
    exposures: [], visible: true, transform: identity(p.width, p.height, opacity),
  });
}

function celNumbers(file: ShotFile) {
  const used = new Set(Object.values(file.drawings).map((drawing) => drawing.num));
  let next = 1, count = Object.keys(file.drawings).length;
  return () => {
    if (++count > 20_000) throw new Error('This shot has too many drawing cels for 2Dope.');
    while (used.has(next)) next++;
    return next++;
  };
}

function rasterWriter(file: ShotFile, zip: ZipWriter<Blob>, prefix: string, celNumber: () => number) {
  return async (part: string, key: number | string, plane: 'line' | 'fill', canvas: HTMLCanvasElement | null, existing?: string): Promise<string> => {
    const id = `${prefix}-${part}-${key}`, path = existing ?? (canvas ? `assets/${id}.png` : null);
    const drawing = { num: celNumber(), line: null, fill: null, vectors: [] };
    if (canvas && path) await zip.add(path, new BlobReader(await png(canvas)), { level: 0 });
    file.drawings[id] = { ...drawing, [plane]: path };
    return id;
  };
}

type CelWriter = ReturnType<typeof rasterWriter>;

/** Use a drawing's raster line where 2Dope stored one beside its vectors. */
function withRasterLines(p: Project): Project {
  return p.drawings.some((d) => d.rasterLine) ? {
    ...p, drawings: p.drawings.map((d) => d.rasterLine ? { ...d, line: d.rasterLine } : d),
  } : p;
}

/**
 * Write the Color layer and one clipped layer per light pass, one cel per hold (or per frame while a
 * light moves inside a hold). `each` runs first for every exposure so callers can add their Line cels.
 * Returns the layers top first, ready to sit under the Line layer.
 */
async function writePaintLayers(
  p: Project, choice: ExportChoice, makeLayer: ReturnType<typeof layerFactory>, writeCel: CelWriter,
  each: (i: number) => Promise<void>, standalone = false, sourceFill?: (drawing: number) => string | null,
): Promise<LayerFile[]> {
  const passes = twoDopePasses(p, choice, standalone);
  const lights = passes.layers.map((pass) => ({
    pass, cels: new Map<number | string, string>(), empty: undefined as string | undefined,
    layer: { ...makeLayer(pass.light.id, pass.light.name, pass.opacity), visible: pass.visible, clip: true, blend: pass.native } as LayerFile,
  }));
  const color = makeLayer('color', 'Color', choice.color ? 100 : 0);
  const colors = new Map<number, string>();
  for (const [i, exposure] of p.exposures.entries()) {
    await each(i);
    let base = colors.get(exposure.drawing);
    if (!base) {
      const existing = passes.bakeLit ? null : sourceFill?.(exposure.drawing) ?? null;
      base = existing ? await writeCel('color', exposure.drawing, 'fill', null, existing)
        : await writeCel('color', exposure.drawing, 'fill', twoDopeColor(p, i, passes.bakeLit));
      colors.set(exposure.drawing, base);
    }
    // The 2Dope clipping group applies the color plane's opacity when it draws these passes.
    color.exposures!.push({ drawing: base, length: exposure.length });
    for (const entry of lights) {
      const { light } = entry.pass;
      const moving = !light.covers && movesInHold(p, i, light.id), count = moving ? exposure.length : 1;
      for (let sub = 0; sub < count; sub++) {
        const key = light.covers ? exposure.drawing : moving ? `${i + 1}-${sub + 1}` : i + 1;
        let id = entry.cels.get(key);
        if (!id) {
          const matte = twoDopeLight(p, i, entry.pass, moving ? sub / (count - 1) : 0);
          id = matte ? await writeCel(light.id, key, 'fill', matte) : (entry.empty ??= await writeCel(light.id, 'empty', 'fill', null));
          entry.cels.set(key, id);
        }
        entry.layer.exposures!.push({ drawing: id, length: moving ? 1 : exposure.length });
      }
    }
  }
  return [...lights.map(({ layer }) => layer).reverse(), color];
}

function inkLights(p: Project, choice: ExportChoice) {
  return p.lights.filter((light) => light.affectInk && light.on && lightOpacity(p, light) > 0 &&
    choice.lights[light.id] !== false && (light.covers || p.shapes.some((s) => s.light === light.id && !s.remove && s.strength > 0)));
}

/** Build a native shot from sampled drawings and raster passes, keeping 2Dope's timeline exposures. */
export async function exportStandaloneTwoDope(p: Project, choice: ExportChoice, onProgress?: (done: number, all: number) => void): Promise<Blob> {
  const frames = totalFrames(p), [from, to] = p.range;
  if (!p.exposures.length || frames < 1 || frames > 1_000_000 ||
      p.exposures.some((e) => !Number.isInteger(e.length) || e.length < 1 || !p.drawings[e.drawing])) {
    throw new Error('This shot has timing that 2Dope cannot open.');
  }
  if (![p.width, p.height].every((n) => Number.isInteger(n) && n > 0 && n <= 8192) || !(p.fps >= 1 && p.fps <= 240)) {
    throw new Error('This shot has a size or frame rate that 2Dope cannot open.');
  }
  const stamp = new Date().toISOString(), name = p.name.slice(0, 200) || 'TieDown shot';
  const comp: ShotFile['comps'][string] = {
    name, width: p.width, height: p.height, fps: p.fps, background: null, folder: null, duration: frames, layers: [],
    ...(from > 1 || to < frames ? { playbackRange: { start: from - 1, end: to } } : {}),
  };
  const file: ShotFile = { format: '2dope', schema: 3, savedBy: 'TieDown', name, created: stamp, modified: stamp,
    canvas: { width: p.width, height: p.height }, fps: p.fps, main: 'main', comps: { main: comp }, folders: {}, drawings: {} };
  const zip = new ZipWriter(new BlobWriter('application/zip'), { useWebWorkers: false });
  const makeLayer = layerFactory(p, frames, 'td'), writeCel = rasterWriter(file, zip, 'td', celNumbers(file));
  const line = makeLayer('line', 'Line');
  line.visible = choice.line;
  const shades = inkLights(p, choice), lines = new Map<number, string>(), art = withRasterLines(p);
  try {
    const passes = await writePaintLayers(p, choice, makeLayer, writeCel, async (i) => {
      onProgress?.(i, p.exposures.length);
      const { drawing, length } = p.exposures[i]!;
      if (!shades.length) {
        let cel = lines.get(drawing);
        if (!cel) {
          cel = await writeCel('line', drawing, 'line', inkLayer(art, drawing));
          lines.set(drawing, cel);
        }
        line.exposures!.push({ drawing: cel, length });
        return;
      }
      const moving = shades.some((light) => movesInHold(p, i, light.id));
      const count = moving ? length : 1;
      for (let sub = 0; sub < count; sub++) {
        const lit = litInkLayer(art, i, choice.lights, undefined, moving ? sub / (count - 1) : 0);
        const cel = await writeCel('lit-ink', `${i + 1}-${sub + 1}`, 'line', lit);
        line.exposures!.push({ drawing: cel, length: moving ? 1 : length });
      }
    }, true);
    comp.layers = [line, ...passes];
    if (frames * comp.layers.length > 1_000_000) throw new Error('This shot has too many frames across its 2Dope layers.');
    await zip.add('project.json', new TextReader(JSON.stringify(file)));
    const result = await zip.close();
    onProgress?.(p.exposures.length, p.exposures.length);
    return result;
  } catch (error) {
    await zip.close().catch(() => undefined);
    throw error;
  }
}

export interface TwoDopeReturnLayer {
  id: string;
  name: string;
  open(): Project | Promise<Project>;
}

/** Make a separate copy of the source shot with an editable 2Dope precomp above its source. */
export async function exportTwoDope(
  p: Project, src: TwoDopeFile, choice: ExportChoice, onProgress?: (done: number, all: number) => void,
  previous?: TwoDopeFile,
): Promise<Blob> {
  const origin = p.source.twoDope;
  if (!origin?.archiveKey) throw new Error('Open the original .2dope in this version of TieDown to enable this export.');
  if (origin.archiveKey !== src.archiveKey) throw new Error('Choose the same .2dope you opened in TieDown.');
  return exportTwoDopeLayers([{ id: origin.layerId, name: p.name, open: () => p }], src, choice, onProgress, previous);
}

/** Write the original assets once and open each saved character only when its return passes are needed. */
export async function exportTwoDopeLayers(
  layers: readonly TwoDopeReturnLayer[], src: TwoDopeFile, choice: ExportChoice,
  onProgress?: (done: number, all: number) => void, previous?: TwoDopeFile,
): Promise<Blob> {
  if (!layers.length || new Set(layers.map((layer) => layer.id)).size !== layers.length) {
    throw new Error('Choose distinct 2Dope layers to export.');
  }
  if (!src.complete) throw new Error('Some files in the original archive could not be copied.');
  if (src.file.format !== '2dope' || !Number.isInteger(src.file.schema) || src.file.schema < 2) {
    throw new Error('Open the original shot in 2Dope and save it in the current format first.');
  }

  const baseArchive = previous ?? src;
  const file = structuredClone(baseArchive.file);
  const main = file.comps[file.main]!;
  const wrappers = new Map<string, LayerFile>();
  if (previous) for (const layer of layers) {
    const index = validatePreviousCopy(src, previous, layer.id);
    if (index !== undefined) wrappers.set(layer.id, main.layers[index]!);
  }
  const replaced = new Set(wrappers.values());
  main.layers = main.layers.filter((layer) => !replaced.has(layer));
  const shotFrames = compFrames(file.comps, file.main);
  const plans = layers.map((layer) => {
    const source = main.layers.find((candidate) => candidate.id === layer.id);
    if (source?.kind !== 'drawings' || !source.transform) throw new Error('The original drawings layer is missing.');
    const issue = twoDopeReturnIssue(source);
    if (issue) throw new Error(layers.length > 1 ? layer.name + '. ' + issue : issue);
    const wrapper = wrappers.get(layer.id);
    return { layer, source, visible: wrapper ? wrapper.visible !== false : source.visible, timing: layerTiming(source, shotFrames) };
  });
  if (Object.keys(file.comps).length + plans.length > 500 || main.layers.length + plans.length > 1000) {
    throw new Error('This shot has too many layers or compositions for the TieDown precomps.');
  }
  for (const drawing of Object.values(file.drawings)) {
    for (const path of [drawing.line, drawing.fill]) {
      if (path && !baseArchive.entries.has(path)) throw new Error('A drawing picture is missing from the 2Dope archive.');
    }
  }
  const celNumber = celNumbers(file);

  // 2Dope stores layers top first. Use a fresh prefix for the wrapper, child layers, and assets.
  const ids = new Set([...Object.keys(file.comps), ...Object.keys(file.drawings),
    ...Object.values(file.comps).flatMap((comp) => comp.layers.map((layer) => layer.id))]);
  const names = [...baseArchive.entries.keys()];
  let suffix = 0;
  const progressTotal = baseArchive.entries.size - 1 + plans.reduce((n, plan) => n + plan.timing.holds.length, 0);
  let done = 0;
  const advance = () => { onProgress?.(done++, progressTotal); };
  const zip = new ZipWriter(new BlobWriter('application/zip'), { useWebWorkers: false });
  try {
    for (const [name, entry] of baseArchive.entries) {
      if (name === 'project.json') continue;
      advance();
      const blob = await entry.getData(new BlobWriter(), { checkSignature: true });
      await zip.add(name, new BlobReader(blob), { level: 0 });
    }
    for (const { layer, source, visible, timing } of plans) {
      let prefix: string;
      do { prefix = `td${++suffix}`; }
      while ([...ids].some((id) => id === prefix || id.startsWith(prefix + '-')) ||
        names.some((name) => name.startsWith(`assets/${prefix}-`)));
      try {
        const p = await layer.open(), origin = p.source.twoDope;
        if (origin?.archiveKey !== src.archiveKey || origin.layerId !== layer.id) throw new Error('Choose the same .2dope you opened in TieDown.');
        await writeReturnedLayer(p, source, timing, visible, file, prefix, choice, zip, celNumber, advance);
      } catch (error) {
        if (plans.length === 1) throw error;
        throw new Error(`${layer.name}. ${(error as Error).message}`, { cause: error });
      }
    }
    await zip.add('project.json', new TextReader(JSON.stringify(file)));
    const result = await zip.close();
    onProgress?.(progressTotal, progressTotal);
    return result;
  } catch (error) {
    await zip.close().catch(() => undefined);
    throw error;
  }
}

async function writeReturnedLayer(
  p: Project, source: LayerFile, timing: ReturnType<typeof layerTiming>, visible: LayerFile['visible'],
  file: TwoDopeFile['file'], prefix: string, choice: ExportChoice, zip: ZipWriter<Blob>, celNumber: () => number, advance: () => void,
): Promise<void> {
  const main = file.comps[file.main]!, { firstFrame, holds, frames } = timing;
  if (firstFrame !== p.source.twoDope?.firstFrame || frames !== totalFrames(p) || holds.length !== p.exposures.length ||
      holds.some((hold, i) => hold.length !== p.exposures[i]!.length || hold.drawing !== p.drawings[p.exposures[i]!.drawing]?.id)) {
    throw new Error('The timing in this TieDown project differs from its original layer.');
  }
  if (file.canvas.width !== p.width || file.canvas.height !== p.height || main.fps !== p.fps) {
    throw new Error('The TieDown project size or frame rate differs from the original shot.');
  }
  if (Object.keys(file.comps).length >= 500) throw new Error('This shot already has too many compositions for another precomp.');
  const makeLayer = layerFactory(p, frames, prefix);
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
  const shadedInk = p.drawings.some((d) => !!file.drawings[d.id]?.line) && inkLights(p, choice).length > 0;
  const sourceLinePart = parts?.line as { tint?: string | null; opacity?: object } | undefined;
  const rasterProject = withRasterLines(p);
  // A native vector layer preserves tweening and any source tint when the raster uses TieDown's ink colours.
  const separateVectors = shadedInk && !!(tweenVectors || sourceLinePart?.tint) &&
    !!exposures?.some((e) => file.drawings[e.drawing]?.vectors?.length);
  if (separateVectors && Object.keys(file.comps).length >= 499) throw new Error('This shot has too many compositions for the TieDown ink and shot precomps.');
  const linePart = separateVectors && sourceLinePart ? { ...sourceLinePart, opacity: { value: 100 } } : sourceLinePart;
  const tintedLines = new Map<string, HTMLCanvasElement>();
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
        if (!vectorsOnly && di !== undefined && drawing.line && linesRecoloured(p, di)) {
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
  const comp: TwoDopeFile['file']['comps'][string] = {
    name: 'TieDown', width: p.width, height: p.height, fps: p.fps, duration: frames, background: null, folder: null, layers: [],
  };
  file.comps[prefix] = comp;

  // Advance the new precomp once per main-comp frame. Keep the source start so its transform,
  // opacity and effects keys continue to run in the same layer time.
  main.layers.splice(main.layers.indexOf(source), 0, {
    ...placement, id: prefix, name: `TieDown · ${source.name}`, kind: 'comp', comp: prefix, visible,
    in: firstFrame, out: firstFrame + frames, timeRemap: shotClock,
  });
  source.visible = false;

  for (const [name, styled] of tintedLines) {
    await zip.add(name, new BlobReader(await png(styled)), { level: 0 });
  }
  const writeCel = rasterWriter(file, zip, prefix, celNumber);
  const sourceFill = (di: number) => preservesSourceFill(p.drawings[di]!, p.swatches) ? file.drawings[p.drawings[di]!.id]?.fill ?? null : null;
  const paint = await writePaintLayers(p, choice, makeLayer, writeCel, async (i) => {
    advance();
    if (!shadedInk) return;
    const exposure = p.exposures[i]!, original = file.drawings[p.drawings[exposure.drawing]!.id]!;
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
  }, false, sourceFill);
  comp.layers = [lineLayer, ...paint];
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
