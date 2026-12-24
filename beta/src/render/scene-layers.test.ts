import { describe, expect, it } from 'vitest';
import { newProject, type Project } from '../core/project';
import { layerBytes, sceneMoment } from './scene-layers';

/** A layer that enters the shot on its own frame, with holds of 3, 5 and 2. */
function layer(firstFrame: number): Project {
  const p = newProject('Layer', 4, 4);
  p.source.twoDope = { layerId: 'L2', firstFrame };
  p.exposures = [{ drawing: 0, length: 3 }, { drawing: 1, length: 5 }, { drawing: 0, length: 2 }];
  return p;
}

describe('saved layers in the live scene', () => {
  it('follows the scene clock from the frame the layer enters', () => {
    const p = layer(12), at = (frame: number) => sceneMoment(p, frame, true).exposure;
    expect([12, 14, 15, 19, 20, 21].map(at)).toEqual([0, 0, 1, 1, 2, 2]);
  });

  it('stays on the first or last drawing outside the layer', () => {
    const p = layer(12);
    expect(sceneMoment(p, 0, true).exposure).toBe(0);
    expect(sceneMoment(p, 90, true).exposure).toBe(2);
  });

  it('moves a light through a held drawing only while lights show', () => {
    const p = layer(0);
    p.shapes = [{ id: 1, light: 'shadow', part: 0, pts: [[0, 0], [2, 0], [2, 2]], soft: 0, strength: 100, remove: false,
      keys: [{ at: 0, dx: 0, dy: 0, scale: 1 }], holdMotion: { 1: [4, 0] } } as unknown as Project['shapes'][number]];
    expect(sceneMoment(p, 5, true)).toEqual({ exposure: 1, progress: 0.5 });
    expect(sceneMoment(p, 5, false)).toEqual({ exposure: 1, progress: 0 });
  });

  it('counts every picture a layer holds', () => {
    const p = layer(0), image = { width: 4, height: 4, data: new Uint8ClampedArray(64), colorSpace: 'srgb' } as ImageData;
    p.drawings = [{ id: 'a', line: image, paint: new Uint8Array(16), rev: 0 },
      { id: 'b', line: image, paint: new Uint8Array(16), sourceFill: { image, png: new Blob() }, rev: 0 }];
    expect(layerBytes(p)).toBe(64 * 3 + 32);
  });
});
