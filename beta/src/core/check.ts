/**
 * Check: is a carried fill believable? A part that suddenly grows or shrinks a lot usually means
 * the fill leaked through a gap or landed in the wrong place (a hand crossing the face).
 */

/** How much bigger or smaller a part may get from one drawing to the next before it is flagged. */
export const SIZE_TOLERANCE = 0.35;

/** A reason to look, or null when the change is small. */
export function sizeChange(name: string, before: number, after: number, tolerance = SIZE_TOLERANCE): string | null {
  if (before <= 0) return null;
  if (after <= 0) return `${name} was not found here`;
  const change = (after - before) / before;
  if (Math.abs(change) <= tolerance) return null;
  return `${name} ${change > 0 ? 'grew' : 'shrank'} by ${Math.round(Math.abs(change) * 100)}%`;
}

/** Pixels per swatch in a paint buffer. */
export function areas(paint: Uint8Array): Map<number, number> {
  const m = new Map<number, number>();
  for (let i = 0; i < paint.length; i++) {
    const s = paint[i]!;
    if (s) m.set(s, (m.get(s) ?? 0) + 1);
  }
  return m;
}

export interface FillIssue { swatch: number; reason: string }

/** Compare paint with a trusted drawing's part sizes, retaining the flagged part for review. */
export function comparePartAreas(
  before: ReadonlyMap<number, number>, after: ReadonlyMap<number, number>,
  name: (id: number) => string | null, tolerance = SIZE_TOLERANCE,
): FillIssue | null {
  for (const [id, n] of before) {
    if (n <= 0) continue;
    const part = name(id);
    if (part === null) continue;
    const reason = sizeChange(part, n, after.get(id) ?? 0, tolerance);
    if (reason) return { swatch: id, reason };
  }
  return null;
}
