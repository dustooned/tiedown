import { describe, expect, it } from 'vitest';
import { paintAlpha, preservesSourceFill } from './paint';
import { ORIGINAL_PAINT, newProject, nextSwatchId, type Drawing, type Swatch } from './project';

function originalDrawing(): Drawing {
  const image = {
    width: 3, height: 1, colorSpace: 'srgb',
    data: Uint8ClampedArray.of(20, 40, 60, 96, 90, 180, 200, 70, 0, 0, 0, 0),
  } satisfies ImageData;
  return { id: 'original', line: image, paint: Uint8Array.of(1, ORIGINAL_PAINT, 0), rev: 0, sourceFill: { image, png: new Blob() } };
}

const imported: Swatch = { id: 1, name: 'Imported', color: '#14283c', sourceRgb: 0x14283c, grad: null };

describe('preserved 2Dope paint', () => {
  it('can reuse original bytes after an unrelated palette edit or undo, and only while the paint matches', () => {
    const d = originalDrawing();
    const unused = { ...imported, id: 2, color: '#ca7800' };
    expect(preservesSourceFill(d, [imported, unused])).toBe(true);
    d.paint[1] = 0;
    expect(preservesSourceFill(d, [imported, unused])).toBe(false);
    d.paint[1] = ORIGINAL_PAINT;
    expect(preservesSourceFill(d, [imported, unused])).toBe(true);
    expect(preservesSourceFill(d, [{ ...imported, color: '#ca7800' }])).toBe(false);
  });

  it('retains soft coverage on original pigment and makes newly painted pixels solid', () => {
    const data = originalDrawing().sourceFill!.image.data;
    expect(paintAlpha(1, data, 0, imported.sourceRgb)).toBe(96);
    expect(paintAlpha(ORIGINAL_PAINT, data, 4)).toBe(70);
    expect(paintAlpha(1, data, 4, imported.sourceRgb)).toBe(255);
    expect(paintAlpha(0, data, 4)).toBe(0);
  });

  it('keeps the last swatch ID usable by projects from before original paint was saved', () => {
    const legacy = newProject('Legacy', 3, 1);
    legacy.swatches = Array.from({ length: 254 }, (_, i) => ({ ...imported, id: i + 1 }));
    expect(nextSwatchId(legacy)).toBe(255);
    expect(paintAlpha(255, undefined, 0)).toBe(255);
    legacy.drawings.push(originalDrawing());
    expect(nextSwatchId(legacy)).toBe(0);
  });
});
