/** The nearest visible ink pixel within the search radius, in drawing coordinates. */
export function nearestInk(
  line: Pick<ImageData, 'width' | 'height' | 'data'>, x: number, y: number, radius: number,
): [number, number] | null {
  const x0 = Math.max(0, Math.ceil(x - radius - 0.5)), x1 = Math.min(line.width - 1, Math.floor(x + radius - 0.5));
  const y0 = Math.max(0, Math.ceil(y - radius - 0.5)), y1 = Math.min(line.height - 1, Math.floor(y + radius - 0.5));
  let closest = radius * radius, opacity = 0, point: [number, number] | null = null;
  for (let py = y0; py <= y1; py++) {
    const dy = py + 0.5 - y;
    for (let px = x0; px <= x1; px++) {
      const alpha = line.data[(py * line.width + px) * 4 + 3]!;
      if (alpha < 48) continue; // Skip the faint pixel fringe.
      const dx = px + 0.5 - x, distance = dx * dx + dy * dy;
      if (distance > closest || (distance === closest && alpha <= opacity)) continue;
      point = [px + 0.5, py + 0.5];
      closest = distance;
      opacity = alpha;
    }
  }
  return point;
}
