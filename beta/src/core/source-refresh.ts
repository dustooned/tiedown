import { exposureAt, exposureStarts, nextSwatchId, ORIGINAL_PAINT, totalFrames, type Drawing, type Project } from './project';
import { samePixels } from './sequence';

const equalImage = (a?: ImageData, b?: ImageData) => a && b ?
  a.width === b.width && a.height === b.height && samePixels(a.data, b.data) : !a && !b;
const sameArtwork = (a: Drawing, b: Drawing) => equalImage(a.line, b.line) && equalImage(a.sourceFill?.image, b.sourceFill?.image);

function signature(d: Drawing): number {
  let hash = 2166136261;
  for (const image of [d.line, d.sourceFill?.image]) {
    if (!image) continue;
    for (let i = 0; i < image.data.length; i += 509) hash = Math.imul(hash ^ image.data[i]!, 16777619);
  }
  return hash;
}

/** Pair by stable drawing ID first, then by verified, unambiguous source pixels. */
function matchDrawings(old: Drawing[], next: Drawing[]): Map<number, number> {
  const matches = new Map<number, number>(), used = new Set<number>();
  const previous = new Map(old.map((drawing, i) => [drawing.id, i]));
  next.forEach((drawing, i) => {
    const prior = previous.get(drawing.id);
    if (prior !== undefined && sameArtwork(old[prior]!, drawing)) { matches.set(i, prior); used.add(prior); }
  });
  const buckets = new Map<number, number[]>();
  old.forEach((drawing, i) => {
    if (used.has(i)) return;
    const key = signature(drawing), bucket = buckets.get(key) ?? [];
    bucket.push(i); buckets.set(key, bucket);
  });
  const viable = new Map<number, number[]>(), claimCount = new Map<number, number>();
  next.forEach((drawing, i) => {
    if (matches.has(i)) return;
    const candidates = (buckets.get(signature(drawing)) ?? []).filter((prior) => sameArtwork(old[prior]!, drawing));
    viable.set(i, candidates);
    for (const prior of candidates) claimCount.set(prior, (claimCount.get(prior) ?? 0) + 1);
  });
  for (const [i, candidates] of viable) {
    if (candidates.length === 1 && claimCount.get(candidates[0]!) === 1) matches.set(i, candidates[0]!);
  }
  return matches;
}

function exposureMap(old: Project, next: Project, matches: ReadonlyMap<number, number>): Map<number, number> {
  const byDrawing = (p: Project) => {
    const groups = new Map<number, number[]>();
    p.exposures.forEach(({ drawing }, i) => {
      const positions = groups.get(drawing) ?? [];
      positions.push(i); groups.set(drawing, positions);
    });
    return groups;
  };
  const oldGroups = byDrawing(old), newGroups = byDrawing(next), mapped = new Map<number, number>();
  for (const [di, original] of matches) {
    const a = oldGroups.get(original) ?? [], b = newGroups.get(di) ?? [];
    // A reused cel can have different lighting on each occurrence. A changed count is ambiguous.
    if (a.length === b.length) a.forEach((i, j) => mapped.set(i, b[j]!));
  }
  return mapped;
}

export function refreshTwoDopeProject(old: Project, source: Project) {
  if (old.width !== source.width || old.height !== source.height) throw new Error('The revised shot uses a different page size. Open it as a new project to keep both sets of drawing coordinates.');
  const p: Project = { ...source, drawings: [...source.drawings], seeds: {}, flags: {}, approved: {} };
  const matches = matchDrawings(old.drawings, p.drawings);
  const oldToNew = new Map([...matches].map(([now, prior]) => [prior, now]));
  const keysAt = exposureMap(old, p, matches);
  p.name = `${old.name} · Revised`;
  p.swatches = structuredClone(old.swatches);
  const colors = new Map<number, number>();
  for (const imported of source.swatches) {
    if (imported.sourceRgb === undefined) continue;
    const existing = p.swatches.find((s) => s.sourceRgb === imported.sourceRgb);
    const id = existing?.id ?? nextSwatchId(p);
    colors.set(imported.id, id || ORIGINAL_PAINT);
    if (id && !existing) p.swatches.push({ ...imported, id });
  }
  const oldIds = new Set(old.drawings.map((d) => d.id));
  let flagged = 0;
  p.drawings.forEach((drawing, di) => {
    const prior = matches.get(di);
    if (prior === undefined) {
      const paint = drawing.paint.map((id) => id ? colors.get(id) ?? ORIGINAL_PAINT : 0);
      p.drawings[di] = { ...drawing, paint };
      p.flags[di] = oldIds.has(drawing.id) ? 'Source drawing changed. Review its fills and lighting.' : 'New or unmatched source drawing. Review its fills and lighting.';
      flagged++;
      return;
    }
    const retained = old.drawings[prior]!;
    p.drawings[di] = { ...retained, id: drawing.id, paint: retained.paint.slice(),
      paintOwners: retained.paintOwners?.slice(), ink: retained.ink?.slice(), paintLooks: structuredClone(retained.paintLooks),
      matteFeather: structuredClone(retained.matteFeather), rev: 0 };
    if (old.seeds[prior]) p.seeds[di] = structuredClone(old.seeds[prior]!);
    if (old.approved[prior]) p.approved[di] = true;
    if (old.flags[prior]) p.flags[di] = old.flags[prior]!;
    const review = old.fillReview?.[prior], reference = review && oldToNew.get(review.reference);
    if (review && reference !== undefined) (p.fillReview ??= {})[di] = { swatch: review.swatch, reference };
  });
  p.lights = structuredClone(old.lights);
  p.shadowSettings = structuredClone(old.shadowSettings);
  p.inkColors = structuredClone(old.inkColors);
  p.lineStyle = structuredClone(old.lineStyle);
  p.reference = old.reference;
  if (old.scene?.still) p.scene = { ...p.scene, still: old.scene.still };
  p.nextShape = old.nextShape;
  let skippedKeys = 0;
  p.shapes = old.shapes.flatMap(({ texture, ...previous }) => {
    const shape = structuredClone(previous);
    const keys = shape.keys.flatMap((key) => {
      const at = keysAt.get(key.at);
      if (at !== undefined) return [{ ...key, at }];
      const prior = old.exposures[key.at]?.drawing, di = prior === undefined ? undefined : oldToNew.get(prior);
      if (di !== undefined && !p.flags[di]) {
        p.flags[di] = 'This drawing is reused at different points in the shot. Review its lighting keys.';
        flagged++;
      }
      skippedKeys++;
      return [];
    }).sort((a, b) => a.at - b.at);
    const motion = Object.entries(shape.holdMotion ?? {}).flatMap(([oldAt, offset]) => {
      const at = keysAt.get(Number(oldAt));
      return at === undefined ? [] : [[at, offset]];
    });
    const first = texture && keysAt.get(texture.first);
    return keys.length || !shape.keys.length ? [{ ...shape, keys, holdMotion: motion.length ? Object.fromEntries(motion) : undefined,
      texture: texture ? { ...texture, first: first ?? keys[0]?.at ?? 0 } : undefined }] : [];
  });
  const shapes = new Set(p.shapes.map((shape) => shape.id));
  p.shadowSuggestions = structuredClone(old.shadowSuggestions)?.flatMap((s) => {
    const from = keysAt.get(s.from), at = keysAt.get(s.at);
    return from !== undefined && at !== undefined && at > from && shapes.has(s.shape) ? [{ ...s, from, at }] : [];
  });
  const oldStarts = exposureStarts(old), nextStarts = exposureStarts(p), total = totalFrames(p);
  const remapFrame = (f: number) => {
    const at = exposureAt(old, f), nextAt = keysAt.get(at);
    return nextAt === undefined ? Math.min(f, total) : nextStarts[nextAt]! + Math.min(f - oldStarts[at]!, p.exposures[nextAt]!.length - 1);
  };
  const start = remapFrame(old.range[0]), end = remapFrame(old.range[1]);
  p.range = start <= end ? [start, end] : [1, total];
  return { project: p, matched: matches.size, flagged, skippedKeys };
}
