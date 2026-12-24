/** The other edited characters in a live 2Dope scene, drawn from the layers saved in this project. */
import { exposureAt, exposureStarts, holdProgress, totalFrames, type Project } from '../core/project';
import type { SceneArt } from '../vendor/2dope-scene.js';
import { composeFrame, inkLayer, litInkLayer } from './render';

export interface SceneLayer { id: string; name: string; project: Project }

/** Which exposure of a saved layer shows on a frame of the main 2Dope shot, and how far a moving light is through it. */
export function sceneMoment(p: Project, sceneFrame: number, lights: boolean): { exposure: number; progress: number } {
  const frame = Math.max(1, Math.min(totalFrames(p), sceneFrame - p.source.twoDope!.firstFrame + 1));
  const exposure = exposureAt(p, frame);
  return { exposure, progress: lights ? holdProgress(p, exposure, frame, exposureStarts(p)[exposure]) : 0 };
}

/** Picture data a saved layer keeps in memory while the scene is open. */
export function layerBytes(p: Project): number {
  return p.drawings.reduce((sum, d) => sum + d.line.data.byteLength + d.paint.byteLength + (d.ink?.byteLength ?? 0) +
    (d.paintOwners?.byteLength ?? 0) + (d.rasterLine?.data.byteLength ?? 0) + (d.sourceFill?.image.data.byteLength ?? 0), 0);
}

export class SceneLayers {
  /** Finished frames, least recently shown first. */
  private readonly frames = new Map<string, SceneArt & { bytes: number }>();
  private bytes = 0;
  /** `room` is how many bytes of finished frames to keep, so a loop redraws nothing. The frame on screen is always kept. */
  constructor(private readonly layers: readonly SceneLayer[], private readonly room: number) {}

  /** Artwork by 2Dope layer ID for one scene frame. */
  at(sceneFrame: number, lights: boolean): { art: Map<string, SceneArt>; key: string } {
    const moments = this.layers.map(({ id, project }) => {
      const { exposure, progress } = sceneMoment(project, sceneFrame, lights);
      return { id, project, exposure, progress, key: `${id}:${exposure}:${progress}:${lights}` };
    });
    const showing = new Set(moments.map((moment) => moment.key)), art = new Map<string, SceneArt>();
    for (const { id, project: p, exposure, progress, key } of moments) {
      let frame = this.frames.get(key);
      if (frame) this.frames.delete(key);
      else {
        const bytes = p.width * p.height * 8;
        this.trim(bytes, showing);
        const di = p.exposures[exposure]!.drawing;
        // Paint and ink canvases are cached per drawing. A fresh drawing object lets them go once this frame is finished.
        const view = { ...p, drawings: p.drawings.map((d, i) => i === di ? { ...d } : d) };
        frame = { bytes, fill: composeFrame(view, exposure, { color: true, line: false, lights, holdProgress: progress }),
          line: lights ? litInkLayer(view, exposure, undefined, undefined, progress) : inkLayer(view, di) };
        this.bytes += bytes;
      }
      this.frames.set(key, frame);
      art.set(id, frame);
    }
    return { art, key: [...showing].join('|') };
  }

  private trim(incoming: number, keep: ReadonlySet<string>): void {
    for (const [key, frame] of this.frames) {
      if (this.bytes + incoming <= this.room) return;
      if (!keep.has(key)) this.release(key, frame);
    }
  }

  private release(key: string, { fill, line, bytes }: SceneArt & { bytes: number }): void {
    fill.width = fill.height = line.width = line.height = 0;
    this.frames.delete(key);
    this.bytes -= bytes;
  }

  dispose(): void { for (const [key, frame] of this.frames) this.release(key, frame); }
}
