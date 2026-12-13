export const HAND_PAINT = 1;
export const REPEATED_PAINT = 2;

/** Two bits per pixel. Zero means original paint or an empty spot with no edit. */
export function paintOwners(pixels: number): Uint8Array {
  return new Uint8Array(Math.ceil(pixels / 4));
}

export function paintOwner(owners: Uint8Array | undefined, index: number): number {
  return ((owners?.[index >>> 2] ?? 0) >> ((index & 3) * 2)) & 3;
}

export function setPaintOwner(owners: Uint8Array, index: number, owner: number): void {
  const byte = index >>> 2;
  const shift = (index & 3) * 2;
  owners[byte] = (owners[byte]! & ~(3 << shift)) | (owner << shift);
}
