export interface PixelSpot { x: number; y: number; width: number; height: number }
export interface PixelReport { count: number; spots: PixelSpot[] }

const MAX_SPECK_PIXELS = 4;
const MAX_MARKERS = 32;
const SOLID_ALPHA = 240;

function colorDistance(paint: Uint8ClampedArray, a: number, b: number): number {
  return Math.max(Math.abs(paint[a]! - paint[b]!), Math.abs(paint[a + 1]! - paint[b + 1]!),
    Math.abs(paint[a + 2]! - paint[b + 2]!));
}

/** Find tiny gaps and off-colour islands enclosed by a continuous patch of paint. */
export function paintSpecks(image: ImageData, line: Uint8ClampedArray): PixelReport {
  const { data: paint, width, height } = image;
  const result: PixelReport = { count: 0, spots: [] };
  for (let y = 1; y < height - 1; y++) for (let x = 1; x < width - 1; x++) {
    const pixel = y * width + x, offset = pixel * 4;
    const left = offset - 4, above = offset - 4 * width;
    // A candidate starts at the top left of a patch inside solid, similarly coloured paint.
    if (paint[left + 3]! < SOLID_ALPHA || paint[above + 3]! < SOLID_ALPHA || line[offset + 3]! >= 64) continue;
    if (paint[offset + 3]! > 192 && colorDistance(paint, offset, left) < 40) continue;
    if (colorDistance(paint, left, above) > 24) continue;
    const spot = enclosedSpeck(paint, line, width, height, pixel, left);
    if (!spot) continue;
    result.count++;
    if (result.spots.length < MAX_MARKERS) result.spots.push(spot);
  }
  return result;
}

function enclosedSpeck(
  paint: Uint8ClampedArray, line: Uint8ClampedArray, width: number, height: number, start: number, colour: number,
): PixelSpot | null {
  const patch = [start];
  let x0 = width, y0 = height, x1 = 0, y1 = 0;
  for (let i = 0; i < patch.length; i++) {
    const pixel = patch[i]!, x = pixel % width, y = Math.floor(pixel / width);
    if (x === 0 || y === 0 || x === width - 1 || y === height - 1) return null;
    x0 = Math.min(x0, x); y0 = Math.min(y0, y); x1 = Math.max(x1, x); y1 = Math.max(y1, y);
    for (let yy = y - 1; yy <= y + 1; yy++) for (let xx = x - 1; xx <= x + 1; xx++) {
      const near = yy * width + xx, offset = near * 4;
      // Let intentional inked details and boundaries pass without marking them for retouching.
      if (line[offset + 3]! >= 64) return null;
      if (paint[offset + 3]! >= SOLID_ALPHA && colorDistance(paint, offset, colour) <= 24) continue;
      if (patch.includes(near)) continue;
      if (near < start || patch.length === MAX_SPECK_PIXELS) return null;
      patch.push(near);
    }
  }
  return { x: x0, y: y0, width: x1 - x0 + 1, height: y1 - y0 + 1 };
}

/** Find where the lit composite adds coverage, accounting for the line drawn over paint. */
export function lightingSpill(paint: ImageData, lit: Uint8ClampedArray, line: Uint8ClampedArray): PixelReport {
  const { width, data } = paint;
  const result: PixelReport = { count: 0, spots: [] };
  const tiles = new Map<number, PixelSpot>();
  const tileSize = 16, tilesAcross = Math.ceil(width / tileSize);
  for (let alpha = 3; alpha < data.length; alpha += 4) {
    const ink = line[alpha]!, flat = ink + Math.round(data[alpha]! * (255 - ink) / 255);
    // Canvas may round the same antialiased edge by one alpha level.
    if (lit[alpha]! <= flat + 1) continue;
    result.count++;
    const i = (alpha - 3) / 4, x = i % width, y = Math.floor(i / width);
    const tile = Math.floor(y / tileSize) * tilesAcross + Math.floor(x / tileSize);
    const spot = tiles.get(tile);
    if (spot) {
      const right = Math.max(x + 1, spot.x + spot.width), bottom = Math.max(y + 1, spot.y + spot.height);
      spot.x = Math.min(x, spot.x); spot.y = Math.min(y, spot.y);
      spot.width = right - spot.x; spot.height = bottom - spot.y;
    } else if (tiles.size < MAX_MARKERS) {
      const marker = { x, y, width: 1, height: 1 };
      tiles.set(tile, marker);
      result.spots.push(marker);
    }
  }
  return result;
}
