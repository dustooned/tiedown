import { lightOpacity, type Project } from '../core/project';
import type { ExportChoice } from '../io/exportpng';
import { colorLayer, composeFrame, lightLayer, litInkLayer, makeCanvas } from './render';

const nativeBlend: Partial<Record<GlobalCompositeOperation, string>> = {
  'source-over': 'normal', multiply: 'multiply', screen: 'screen', overlay: 'overlay', darken: 'darken', lighten: 'lighten', lighter: 'add',
};

/** 2Dope uses native clipping for the light passes and a raster for Lit side's Soft Light blend. */
export function twoDopePasses(p: Project, choice: ExportChoice) {
  const lit = p.lights.find((l) => l.id === 'lit');
  const bakeLit = !!lit?.on && lit.strength > 0 && choice.lights.lit !== false && choice.color && lit.blend === 'soft-light';
  const layers = p.lights.filter((l) => l.id === 'shadow' || (l.covers ? l.on : p.shapes.some((s) => s.light === l.id))).map((light) => {
    const blend = choice.color && nativeBlend[light.blend] ? light.blend : 'source-over';
    return { light, visible: light.on && choice.lights[light.id] !== false && !(light.id === 'lit' && bakeLit),
      blend, native: nativeBlend[blend]! };
  });
  return { bakeLit, layers };
}

export function twoDopeColor(p: Project, ei: number, bakeLit: boolean): HTMLCanvasElement {
  if (!bakeLit) return colorLayer(p, p.exposures[ei]!.drawing);
  const only = Object.fromEntries(p.lights.map((light) => [light.id, light.id === 'lit']));
  return composeFrame(p, ei, { line: false, color: true, lights: true, only });
}

export function previewTwoDope(p: Project, ei: number, choice: ExportChoice, canvas: HTMLCanvasElement, progress = 0): void {
  const ctx = canvas.getContext('2d')!;
  ctx.clearRect(0, 0, canvas.width, canvas.height);
  const passes = twoDopePasses(p, choice);
  const base = twoDopeColor(p, ei, passes.bakeLit);
  if (choice.color) ctx.drawImage(base, 0, 0);
  for (const { light, blend, visible } of passes.layers) {
    if (!visible) continue;
    const pass = lightLayer(p, ei, light, false, undefined, 'paint', progress);
    if (!pass) continue;
    const scratch = makeCanvas(p.width, p.height).getContext('2d')!;
    scratch.globalAlpha = lightOpacity(p, light) / 100;
    scratch.drawImage(pass, 0, 0);
    scratch.globalAlpha = 1;
    scratch.globalCompositeOperation = 'destination-in';
    scratch.drawImage(base, 0, 0);
    ctx.globalCompositeOperation = blend;
    ctx.drawImage(scratch.canvas, 0, 0);
    ctx.globalCompositeOperation = 'source-over';
  }
  if (choice.line) ctx.drawImage(litInkLayer(p, ei, choice.lights, undefined, progress), 0, 0);
}
