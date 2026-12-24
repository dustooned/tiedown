import { lightOpacity, type Light, type Project } from '../core/project';
import type { ExportChoice } from '../io/exportpng';
import { colorLayer, composeFrame, lightLayer, litInkLayer, makeCanvas } from './render';

const nativeBlend: Partial<Record<GlobalCompositeOperation, string>> = {
  'source-over': 'normal', multiply: 'multiply', screen: 'screen', overlay: 'overlay', darken: 'darken', lighten: 'lighten', lighter: 'add',
};

interface TwoDopePass { light: Light; visible: boolean; blend: GlobalCompositeOperation; native: string; opacity: number; softLight: boolean }

/** A standalone shot keeps the Soft Light result on its own layer above the original colour. */
export function twoDopePasses(p: Project, choice: ExportChoice, standalone = false) {
  const lit = p.lights.find((l) => l.id === 'lit');
  const softLit = !!lit?.on && lit.strength > 0 && choice.lights.lit !== false && choice.color && lit.blend === 'soft-light';
  const bakeLit = softLit && !standalone;
  const layers = p.lights.filter((l) => l.id === 'shadow' || (l.covers ? l.on : p.shapes.some((s) => s.light === l.id))).map((light): TwoDopePass => {
    const softLight = light.id === 'lit' && softLit && standalone;
    const blend = choice.color && nativeBlend[light.blend] ? light.blend : 'source-over';
    return { light, visible: light.on && choice.lights[light.id] !== false && !(light.id === 'lit' && bakeLit),
      blend, native: nativeBlend[blend]!, opacity: softLight ? 100 : lightOpacity(p, light), softLight };
  });
  return { bakeLit, layers };
}

export function twoDopeLight(p: Project, ei: number, pass: TwoDopePass, progress: number): HTMLCanvasElement | null {
  if (!pass.softLight) return lightLayer(p, ei, pass.light, false, undefined, 'paint', progress);
  const result = twoDopeColor(p, ei, true), ctx = result.getContext('2d')!;
  const image = ctx.getImageData(0, 0, result.width, result.height);
  // 2Dope reapplies the Color layer's matte when it composites the Lit side raster.
  for (let alpha = 3; alpha < image.data.length; alpha += 4) if (image.data[alpha]) image.data[alpha] = 255;
  ctx.putImageData(image, 0, 0);
  return result;
}

export function twoDopeColor(p: Project, ei: number, bakeLit: boolean): HTMLCanvasElement {
  if (!bakeLit) return colorLayer(p, p.exposures[ei]!.drawing);
  const only = Object.fromEntries(p.lights.map((light) => [light.id, light.id === 'lit']));
  return composeFrame(p, ei, { line: false, color: true, lights: true, only });
}

export function previewTwoDope(p: Project, ei: number, choice: ExportChoice, canvas: HTMLCanvasElement, progress = 0): void {
  const ctx = canvas.getContext('2d')!;
  ctx.clearRect(0, 0, canvas.width, canvas.height);
  const passes = twoDopePasses(p, choice, !p.source.twoDope?.archiveKey);
  const base = twoDopeColor(p, ei, passes.bakeLit);
  if (choice.color) ctx.drawImage(base, 0, 0);
  for (const pass of passes.layers) {
    if (!pass.visible) continue;
    const layer = twoDopeLight(p, ei, pass, progress);
    if (!layer) continue;
    const scratch = makeCanvas(p.width, p.height).getContext('2d')!;
    scratch.globalAlpha = pass.opacity / 100;
    scratch.drawImage(layer, 0, 0);
    scratch.globalAlpha = 1;
    scratch.globalCompositeOperation = 'destination-in';
    scratch.drawImage(base, 0, 0);
    ctx.globalCompositeOperation = pass.blend;
    ctx.drawImage(scratch.canvas, 0, 0);
    ctx.globalCompositeOperation = 'source-over';
  }
  if (choice.line) ctx.drawImage(litInkLayer(p, ei, choice.lights, undefined, progress), 0, 0);
}
