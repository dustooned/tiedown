/**
 * Picture sequences: sorting by the number in the name, spotting missing numbers, and turning
 * identical pictures in a row into one held drawing so it is coloured once.
 */

/** `frame2` sorts before `frame10`. */
export function naturalCompare(a: string, b: string): number {
  return a.localeCompare(b, undefined, { numeric: true, sensitivity: 'base' });
}

/** Name with its last number taken out, so `walk_0001.png` and `walk_0002.png` share `walk_#.png`. */
export function sequenceKey(name: string): string {
  const base = name.split('/').pop() ?? name;
  return base.replace(/(\d+)(?!.*\d)/, '#').toLowerCase();
}

export function frameNumber(name: string): number | null {
  const m = (name.split('/').pop() ?? name).match(/(\d+)(?!.*\d)/);
  return m ? Number(m[1]) : null;
}

/** Groups of names that make one sequence each, largest first. */
export function groupSequences(names: readonly string[]): string[][] {
  const groups = new Map<string, string[]>();
  for (const n of names) {
    const k = sequenceKey(n);
    const g = groups.get(k) ?? [];
    g.push(n);
    groups.set(k, g);
  }
  return [...groups.values()].map((g) => g.sort(naturalCompare)).sort((a, b) => b.length - a.length);
}

/** Missing numbers in a sorted sequence (numbering may start anywhere, such as 1001). */
export function missingNumbers(names: readonly string[]): number[] {
  const nums = names.map(frameNumber).filter((n): n is number => n !== null).sort((a, b) => a - b);
  const out: number[] = [];
  for (let i = 1; i < nums.length; i++) for (let n = nums[i - 1]! + 1; n < nums[i]! && out.length < 50; n++) out.push(n);
  return out;
}

/** Hold lengths for a run of frames: equal neighbours (by `same`) merge into one drawing. */
export function holds<T>(frames: readonly T[], same: (a: T, b: T) => boolean): { index: number; length: number }[] {
  const out: { index: number; length: number }[] = [];
  for (let i = 0; i < frames.length; i++) {
    const last = out[out.length - 1];
    if (last && same(frames[last.index]!, frames[i]!)) last.length++;
    else out.push({ index: i, length: 1 });
  }
  return out;
}

/** Are two pixel buffers the same? */
export function samePixels(a: Uint8ClampedArray | Uint8Array, b: Uint8ClampedArray | Uint8Array): boolean {
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) return false;
  return true;
}
