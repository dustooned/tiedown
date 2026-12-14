export function decodeGif(bytes: Uint8Array, pixelBudget?: number): {
  width: number; height: number; frames: { rgba: Uint8ClampedArray<ArrayBuffer>; delay: number }[];
};
export function gifHolds(delays: number[], fps: number): number[];
export function gifHeader(width: number, height: number, palette?: [number, number, number][]): Uint8Array<ArrayBuffer>;
export function gifFrame(rgba: Uint8ClampedArray, width: number, height: number, delay: number, transparent?: boolean,
  indices?: Uint8Array, clear?: number): Uint8Array<ArrayBuffer>;
export class ColourSample {
  px: number[];
  add(rgba: Uint8ClampedArray, step?: number): void;
}
export function medianCut(colours: number[], count: number): [number, number, number][];
export function mapToPalette(rgba: Uint8ClampedArray, width: number, height: number,
  palette: [number, number, number][], options: { dither: 'none'; ditherScale: number }, clear?: number): Uint8Array;
export function readPsd(bytes: Uint8Array): {
  width: number; height: number; layers: { name: string; left: number; top: number; width: number; height: number;
    rgba: Uint8ClampedArray<ArrayBuffer>; opacity: number; visible: boolean; blend: string; clip: boolean }[];
};
