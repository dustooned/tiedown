import { frameContent, mul, viewMatrix, worldMatrix } from '@2dope/core/comp';
import { temporalEffect } from '@2dope/core/effects';
import { Project } from '@2dope/core/project';
import { Residency } from '@2dope/core/residency';
import { loadProjectFile } from '@2dope/io/projectio';
import { parseProjectFile } from '@2dope/io/schema';
import { drawComp, releaseScratch } from '@2dope/view/composite';
import { domPlaneOps } from '@2dope/view/planeops';
import { releaseVideos, setVideoHooks } from '@2dope/view/videoframes';

type ReadAsset = (key: string) => Promise<Uint8Array | null>;
interface SceneArt { line: HTMLCanvasElement; fill: HTMLCanvasElement }

/** A read-only native composition. The editor supplies artwork for the working layer and any other edited layers. */
export function openTwoDopeScene(json: string, layerId: string, otherIds: readonly string[], read: ReadAsset, budget: number,
  invalidate: () => void, warn: (message: string) => void) {
  const { project } = loadProjectFile(parseProjectFile(json));
  const comp = project.comp, original = comp.layers.find((layer) => layer.id === layerId);
  if (original?.kind !== 'drawings' || !original.exposures.length) throw new Error('The editable layer is missing from the scene.');
  // The artwork for each edited layer, by its private drawing ID.
  const edited = new Map<string, string>();
  // Some source layers share a cel. Give each edited layer a private ID so its replacement
  // never changes the same source cel used in another character, mask, or precomp.
  const replace = (layer: typeof original) => {
    let id = 'tiedown-scene-edit';
    while (project.drawings.has(id)) id += '-';
    project.adopt(id, 0, [], null, { rev: 0, line: null, fill: null }).parked = null;
    edited.set(id, layer.id);
    return { ...layer, tweenVectors: false, effects: layer.effects?.filter((effect) => !temporalEffect(effect.type)),
      exposures: layer.exposures.map((exposure) => ({ ...exposure, drawing: id })) };
  };
  const replacement = { ...replace(original), visible: true };
  const scene = { ...comp, layers: comp.layers.map((layer) => layer === original ? replacement :
    layer.kind === 'drawings' && otherIds.includes(layer.id) ? replace(layer) : layer) };
  project.comps.set(project.main, scene);

  let closed = false, revision = 0, queuedAt = -1, queuedAhead = false, loadedKey = '', warned = false;
  const changed = () => { if (!closed) { revision++; invalidate(); } };
  const releaseDrawing = (drawing: { line: HTMLCanvasElement; fill: HTMLCanvasElement | null }) => {
    drawing.line.width = drawing.line.height = 0;
    if (drawing.fill) drawing.fill.width = drawing.fill.height = 0;
    drawing.fill = null;
  };
  const residency = new Residency(domPlaneOps, read, budget);
  // Scene context has no thumbnails. Residency can keep only the drawings needed for playback.
  for (const drawing of project.drawings.values()) drawing.thumbRev = drawing.rev;
  residency.onReady = (drawing) => { if (closed) releaseDrawing(drawing); else changed(); };
  residency.onWarning = (message) => { if (!closed && !warned) { warned = true; warn(message); } };
  residency.setProject(project);
  setVideoHooks({ project: () => closed ? null : project, source: read, redraw: changed });

  const scratch = document.createElement('canvas');
  const pageBytes = project.width * project.height * 8;

  return {
    width: scene.width,
    height: scene.height,
    placement(frame: number) {
      return mul(viewMatrix(scene, frame, project.comps), worldMatrix(scene, replacement, frame));
    },
    draw(frame: number, art: ReadonlyMap<string, SceneArt>, artKey: string, limit: number, lookAhead: boolean) {
      const now = frameContent(project.comps, scene, frame);
      const loading = [...now.drawings].some((id) => project.drawings.get(id)?.parked);
      if (queuedAt !== frame || queuedAhead !== lookAhead) {
        const ids = new Set(now.drawings);
        if (lookAhead) for (let offset = 1; offset <= 6 && (ids.size + 1) * pageBytes <= budget; offset++) {
          const next = frameContent(project.comps, scene, frame + offset).drawings;
          if (new Set([...ids, ...next]).size * pageBytes <= budget) for (const id of next) ids.add(id);
        }
        residency.use([...ids].flatMap((id) => {
          const drawing = project.drawings.get(id);
          return drawing && !edited.has(id) ? [drawing] : [];
        }));
        queuedAt = frame;
        queuedAhead = lookAhead;
      }
      const scale = Math.min(1, limit / Math.max(scene.width, scene.height));
      const w = Math.max(1, Math.round(scene.width * scale)), h = Math.max(1, Math.round(scene.height * scale));
      const key = `${now.key}|${artKey}:${revision}:${w}:${h}`;
      if (key !== loadedKey) {
        if (scratch.width !== w || scratch.height !== h) { scratch.width = w; scratch.height = h; }
        const ctx = scratch.getContext('2d')!;
        ctx.resetTransform(); ctx.clearRect(0, 0, w, h);
        ctx.setTransform(w / scene.width, 0, 0, h / scene.height, 0, 0);
        drawComp(ctx, project, scene, frame, { source: (drawing) => art.get(edited.get(drawing.id) ?? '') ?? null });
        loadedKey = key;
      }
      return { canvas: scratch, loading };
    },
    dispose() {
      if (closed) return;
      closed = true;
      releaseVideos(); releaseScratch();
      residency.setProject(new Project(1, 1, false));
      for (const drawing of project.drawings.values()) releaseDrawing(drawing);
      scratch.width = scratch.height = 0;
    },
  };
}
