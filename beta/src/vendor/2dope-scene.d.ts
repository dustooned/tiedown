export type SceneMatrix = [number, number, number, number, number, number];

export interface SceneArt { line: HTMLCanvasElement; fill: HTMLCanvasElement }

export interface SceneContext {
  width: number;
  height: number;
  placement(frame: number): SceneMatrix;
  /** `art` holds edited artwork by 2Dope layer ID. `artKey` changes whenever any of it does. */
  draw(frame: number, art: ReadonlyMap<string, SceneArt>, artKey: string, limit: number, lookAhead: boolean): {
    canvas: HTMLCanvasElement;
    loading: boolean;
  };
  dispose(): void;
}

export function openTwoDopeScene(json: string, layerId: string, otherIds: readonly string[], read: (key: string) => Promise<Uint8Array | null>,
  budget: number, invalidate: () => void, warn: (message: string) => void): SceneContext;
