import { describe, expect, it } from 'vitest';
import { compFrames, layerTiming, type LayerTiming } from './twodope-timing';

const layer: LayerTiming = {
  kind: 'drawings', id: 'original',
  exposures: [{ drawing: 'a', length: 2 }, { drawing: 'b', length: 2 }, { drawing: 'c', length: 2 }],
};
const draws = (timing: LayerTiming, frames: number) => layerTiming(timing, frames).holds
  .flatMap((hold) => Array<string>(hold.length).fill(hold.drawing));

describe('2Dope layer timing', () => {
  it('clips at the layer in and out, including trims within a hold', () => {
    expect(layerTiming({ ...layer, start: 3, in: 4, out: 8 }, 10)).toEqual({
      firstFrame: 4, frames: 4,
      holds: [{ drawing: 'a', length: 1 }, { drawing: 'b', length: 2 }, { drawing: 'c', length: 1 }],
    });
  });

  it('extends a final hold to an explicit out point, bounded by the shot duration', () => {
    expect(draws({ ...layer, out: 10 }, 8)).toEqual(['a', 'a', 'b', 'b', 'c', 'c', 'c', 'c']);
    expect(draws(layer, 8)).toEqual(['a', 'a', 'b', 'b', 'c', 'c']);
  });

  it('honors speed, legacy loops, and held frames before the layer start', () => {
    expect(draws({ ...layer, loop: true, speed: 2 }, 7)).toEqual(['a', 'b', 'c', 'a', 'b', 'c', 'a']);
    expect(draws({ ...layer, play: 'pingpong', speed: 2 }, 7)).toEqual(['a', 'b', 'c', 'c', 'b', 'a', 'b']);
    expect(draws({ ...layer, play: 'single', single: 5, start: 3, in: 1 }, 4)).toEqual(['c', 'c', 'c']);
  });

  it('uses keyed remapping ahead of speed, including holds and reverse playback', () => {
    const linear = { interp: 'linear' } as const;
    const hold = { interp: 'hold' } as const;
    const timeRemap = { keys: [
      { f: 0, v: 5, in: linear, out: hold },
      { f: 2, v: 4, in: linear, out: linear },
      { f: 6, v: 0, in: linear, out: linear },
    ] };
    expect(draws({ ...layer, timeRemap, speed: 3, play: 'loop' }, 8)).toEqual(['c', 'c', 'c', 'b', 'b', 'a', 'a', 'a']);
  });

  it('uses a nested comp and its rate to determine the shot duration when unset', () => {
    const comps = {
      main: { fps: 24, layers: [layer, { id: 'bg', kind: 'comp', comp: 'bg', start: 2, speed: 0.5 }] },
      bg: { fps: 12, duration: 4, layers: [] },
    };
    expect(compFrames(comps, 'main')).toBe(18);
    expect(compFrames({ ...comps, main: { ...comps.main, duration: 5 } }, 'main')).toBe(5);
  });
});
