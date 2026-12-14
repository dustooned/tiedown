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

/** A read-only native composition. The editor supplies just its current working drawing. */
export function openTwoDopeScene(json: string, layerId: string, read: ReadAsset, budget: number,
  invalidate: () => void, warn: (message: string) => void) {
  const { project } = loadProjectFile(parseProjectFile(json));
  const comp = project.comp, original = comp.layers.find((layer) => layer.id === layerId);
  if (original?.kind !== 'drawings' || !original.exposures.length) throw new Error('The editable layer is missing from the scene.');
  let id = 'tiedown-scene-edit';
  while (project.drawings.has(id)) id += '-';
  const editable = project.adopt(id, 0, [], null, { rev: 0, line: null, fill: null });
  editable.parked = null;
  // Some source layers share a cel. Give the editable layer a private ID so its replacement
  // never changes the same source cel used in another character, mask, or precomp.
  const replacement = { ...original, visible: true, tweenVectors: false,
    effects: original.effects?.filter((effect) => !temporalEffect(effect.type)),
    exposures: original.exposures.map((exposure) => ({ ...exposure, drawing: editable.id })) };
  const scene = { ...comp, layers: comp.layers.map((layer) => layer === original ? replacement : layer) };
  project.comps.set(project.main, scene);

  let closed = false, revision = 0, queuedAt = -1, queuedAhead = false, loadedKey = '', warned = false;
  const changed = () => { if (!closed) { revision++; invalidate(); } };
  const releaseDrawing = (drawing: typeof editable) => {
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
    draw(frame: number, line: HTMLCanvasElement, fill: HTMLCanvasElement, artRevision: number, limit: number, lookAhead: boolean) {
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
          return drawing && drawing !== editable ? [drawing] : [];
        }));
        queuedAt = frame;
        queuedAhead = lookAhead;
      }
      const scale = Math.min(1, limit / Math.max(scene.width, scene.height));
      const w = Math.max(1, Math.round(scene.width * scale)), h = Math.max(1, Math.round(scene.height * scale));
      const key = `${now.key}|${artRevision}:${revision}:${w}:${h}`;
      if (key !== loadedKey) {
        if (scratch.width !== w || scratch.height !== h) { scratch.width = w; scratch.height = h; }
        const ctx = scratch.getContext('2d')!;
        ctx.resetTransform(); ctx.clearRect(0, 0, w, h);
        ctx.setTransform(w / scene.width, 0, 0, h / scene.height, 0, 0);
        drawComp(ctx, project, scene, frame, { source: (drawing) => drawing.id === editable.id ? { line, fill } : null });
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
