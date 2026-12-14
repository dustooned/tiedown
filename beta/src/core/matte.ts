/** Inward distance to a different paint ID, capped at the largest feather radius. */
export function matteDistances(paint: Uint8Array, width: number, limit: number): Uint8Array {
  const distance = new Uint8Array(paint.length);
  const height = paint.length / width;
  for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) {
    const i = y * width + x, id = paint[i];
    const left = x > 0 && paint[i - 1] === id ? distance[i - 1]! + 1 : 1;
    const top = y > 0 && paint[i - width] === id ? distance[i - width]! + 1 : 1;
    distance[i] = Math.min(left, top, limit);
  }
  for (let y = height - 1; y >= 0; y--) for (let x = width - 1; x >= 0; x--) {
    const i = y * width + x, id = paint[i];
    const right = x + 1 < width && paint[i + 1] === id ? distance[i + 1]! + 1 : 1;
    const bottom = y + 1 < height && paint[i + width] === id ? distance[i + width]! + 1 : 1;
    distance[i] = Math.min(right, bottom, distance[i]!);
  }
  return distance;
}

export function matteEdits(paint: Uint8Array, width: number, part: number, grow: boolean): number[] {
  const changed: number[] = [];
  for (let i = 0; i < paint.length; i++) {
    if (paint[i] !== (grow ? 0 : part)) continue;
    const x = i % width;
    const neighbors = [x ? paint[i - 1] : 0, x + 1 < width ? paint[i + 1] : 0, paint[i - width] ?? 0, paint[i + width] ?? 0];
    if (grow ? neighbors.includes(part) : neighbors.some((id) => id !== part)) changed.push(i);
  }
  return changed;
}
