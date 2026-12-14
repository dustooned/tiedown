export type SceneMatrix = [number, number, number, number, number, number];

export interface SceneContext {
  width: number;
  height: number;
  placement(frame: number): SceneMatrix;
  draw(frame: number, line: HTMLCanvasElement, fill: HTMLCanvasElement, artRevision: number, limit: number, lookAhead: boolean): {
    canvas: HTMLCanvasElement;
    loading: boolean;
  };
  dispose(): void;
}

export function openTwoDopeScene(json: string, layerId: string, read: (key: string) => Promise<Uint8Array | null>,
  budget: number, invalidate: () => void, warn: (message: string) => void): SceneContext;
