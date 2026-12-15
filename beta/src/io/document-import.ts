import { defaultSwatch, newProject, totalFrames, type Project } from '../core/project';
import { samePixels } from '../core/sequence';
import { decode, fit, imagePng, isOpaque, removeWhite } from './images';
import { mapSourcePaint } from './source-paint';
import { entryBlob, entryBytes, listZip, shownName } from './zipread';
import { makeCanvas } from '../render/render';

const MAX_BYTES = 80 * 1024 * 1024;
const MAX_PIXELS = 28_000_000;
const inkName = /^(?:line(?:[ -]?art)?s?|inks?)(?:\b|_)/i;
const paintName = /^(?:colou?rs?|fills?|flats?)(?:\b|_)/i;

function artProject(file: File, width: number, height: number, fps = 24): Project {
  const p = newProject(file.name.replace(/\.[^.]+$/, ''), width, height, fps);
  p.source = { kind: 'images', name: file.name };
  return p;
}

function append(p: Project, line: ImageData, length: number): void {
  const last = p.exposures.at(-1), d = last && p.drawings[last.drawing];
  if (last && d && samePixels(d.line.data, line.data)) { last.length += length; return; }
  const drawing = p.drawings.length;
  p.drawings.push({ id: `d${drawing + 1}`, line, paint: new Uint8Array(p.width * p.height), rev: 0 });
  p.exposures.push({ drawing, length });
}

const lift = (image: ImageData) => isOpaque(image) ? removeWhite(image) : image;

async function svgImage(file: File, maxSide: number): Promise<ImageData> {
  // Load as an image so SVG scripts and external references do not run in the page.
  const url = URL.createObjectURL(new Blob([file], { type: 'image/svg+xml' }));
  try {
    const img = new Image(); img.src = url; await img.decode();
    const scale = Math.min(1, maxSide / Math.max(img.naturalWidth, img.naturalHeight));
    const c = makeCanvas(Math.max(1, Math.round(img.naturalWidth * scale)), Math.max(1, Math.round(img.naturalHeight * scale)));
    const g = c.getContext('2d')!; g.drawImage(img, 0, 0, c.width, c.height);
    return g.getImageData(0, 0, c.width, c.height);
  } finally { URL.revokeObjectURL(url); }
}

async function fromLayers(file: File, maxSide: number): Promise<{ line: ImageData; color?: ImageData }> {
  if (/\.psd$/i.test(file.name)) {
    const { readPsd } = await import('../vendor/2dope-media.js');
    const psd = readPsd(new Uint8Array(await file.arrayBuffer()));
    const { width, height } = psd, scale = Math.min(1, maxSide / Math.max(width, height));
    const layers = psd.layers.filter((l) => l.visible);
    const ink = layers.filter((l) => inkName.test(l.name)), fills = layers.filter((l) => paintName.test(l.name));
    if (!layers.length) throw new Error('This PSD has no visible layers.');
    const read = (use: typeof layers) => {
      const c = makeCanvas(Math.max(1, Math.round(width * scale)), Math.max(1, Math.round(height * scale)));
      const g = c.getContext('2d')!;
      for (const l of use) {
        const layer = makeCanvas(l.width, l.height);
        layer.getContext('2d')!.putImageData(new ImageData(l.rgba, l.width, l.height), 0, 0);
        g.globalAlpha = l.opacity;
        g.globalCompositeOperation = l.blend === 'normal' ? 'source-over' : l.blend === 'add' ? 'lighter' : l.blend as GlobalCompositeOperation;
        g.drawImage(layer, l.left * scale, l.top * scale, l.width * scale, l.height * scale);
        layer.width = layer.height = 0;
      }
      return g.getImageData(0, 0, c.width, c.height);
    };
    return { line: read(ink.length ? ink : layers), color: ink.length && fills.length ? read(fills) : undefined };
  }

  const zip = await listZip(file);
  const entries = new Map(zip.entries.map((e) => [shownName(e), e]));
  try {
    const stack = entries.get('stack.xml');
    if (!stack) throw new Error('This OpenRaster file has no layer stack.');
    const xml = new DOMParser().parseFromString(new TextDecoder().decode(await entryBytes(stack)), 'application/xml');
    const width = Number(xml.documentElement.getAttribute('w')), height = Number(xml.documentElement.getAttribute('h'));
    if (!(width > 0 && height > 0 && width <= 8192 && height <= 8192)) throw new Error('This OpenRaster file has an invalid page size.');
    const scale = Math.min(1, maxSide / Math.max(width, height));
    const layers = [...xml.querySelectorAll('layer')].filter((l) => !l.closest('[visibility="hidden"]')).reverse();
    const ink = layers.filter((l) => inkName.test(l.getAttribute('name') ?? ''));
    const fills = layers.filter((l) => paintName.test(l.getAttribute('name') ?? ''));
    const read = async (use: Element[]) => {
      const c = makeCanvas(Math.max(1, Math.round(width * scale)), Math.max(1, Math.round(height * scale))), g = c.getContext('2d')!;
      for (const l of use) {
        const e = entries.get(l.getAttribute('src') ?? '');
        if (!e) continue;
        const bmp = await createImageBitmap(await entryBlob(e));
        const mode = l.getAttribute('composite-op')?.replace(/^svg:/, '') ?? 'src-over';
        const opacity = Number(l.getAttribute('opacity') ?? 1);
        g.globalAlpha = Number.isFinite(opacity) ? Math.max(0, Math.min(1, opacity)) : 1;
        g.globalCompositeOperation = 'source-over';
        if (mode === 'plus') g.globalCompositeOperation = 'lighter';
        else if (mode !== 'src-over') g.globalCompositeOperation = mode as GlobalCompositeOperation;
        g.drawImage(bmp, Number(l.getAttribute('x') ?? 0) * scale, Number(l.getAttribute('y') ?? 0) * scale, bmp.width * scale, bmp.height * scale);
        bmp.close();
      }
      return g.getImageData(0, 0, c.width, c.height);
    };
    const merged = entries.get('mergedimage.png');
    if (!layers.length && !merged) throw new Error('This OpenRaster file has no visible artwork.');
    return { line: ink.length || !merged ? await read(ink.length ? ink : layers) : fit(await decode(await entryBlob(merged)), maxSide),
      color: ink.length && fills.length ? await read(fills) : undefined };
  } finally { await zip.close(); }
}

export async function openDocument(file: File, maxSide: number, progress: (done: number, all: number) => void): Promise<Project> {
  if (file.size > MAX_BYTES) throw new Error('Open a document under 80 MB or export a smaller picture sequence.');
  if (/\.pdf$/i.test(file.name)) {
    const { openPdf } = await import('./pdf-import');
    let p: Project | undefined;
    const total = await openPdf(file, Math.min(maxSide, 1440), (image) => {
      p ??= artProject(file, image.width, image.height);
      append(p, lift(image), 1);
    }, progress);
    if (!p) throw new Error('This PDF has no pages.');
    p.range = [1, totalFrames(p)];
    p.source.note = `Opened ${totalFrames(p)} of ${total} PDF pages as drawings in page order.`;
    return p;
  }
  if (/\.gif$/i.test(file.name)) {
    const { decodeGif, gifHolds } = await import('../vendor/2dope-media.js');
    const gif = decodeGif(new Uint8Array(await file.arrayBuffer()), MAX_PIXELS);
    if (!gif.frames.length) throw new Error('This GIF has no frames.');
    const first = fit(new ImageData(gif.frames[0]!.rgba, gif.width, gif.height), maxSide);
    const p = artProject(file, first.width, first.height, 100);
    const holds = gifHolds(gif.frames.map((frame) => frame.delay), p.fps);
    for (const [i, frame] of gif.frames.entries()) {
      progress(i, gif.frames.length);
      append(p, lift(i === 0 ? first : fit(new ImageData(frame.rgba, gif.width, gif.height), maxSide)), holds[i]!);
    }
    p.range = [1, totalFrames(p)];
    p.source.note = 'GIF delays were imported in hundredths of a second.';
    return p;
  }
  const layers = /\.svg$/i.test(file.name) ? { line: await svgImage(file, maxSide), color: undefined } : await fromLayers(file, maxSide);
  const p = artProject(file, layers.line.width, layers.line.height);
  append(p, lift(layers.line), 1);
  if (layers.color) {
    p.swatches = [];
    const image = layers.color, d = p.drawings[0]!;
    const png = await imagePng(image);
    d.sourceFill = { image, png }; d.paint = mapSourcePaint(p, image, new Map());
    if (!p.swatches.length) p.swatches.push(defaultSwatch());
    p.source.note = 'Named ink and colour layers were imported as separate drawing planes.';
  } else p.source.note = 'Opened as a raster drawing.';
  return p;
}
