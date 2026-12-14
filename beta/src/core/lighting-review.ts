import type { LightChange } from './light-check';
import { pathBounds } from './lightpath';
import type { PixelSpot } from './pixel-check';
import { exposureStarts, lightOpacity, type Project, type Shape, totalFrames } from './project';
import { proposedLightPath, shadowSuggestionApplies } from './shadow-transfer';

export function lightingReviewWindow(p: Project, change: LightChange): { start: number; end: number; includeReturn: boolean } {
  const starts = exposureStarts(p), at = change.exposure;
  const boundary = starts[at]!, next = starts[at + 1];
  const context = Math.max(1, Math.round(p.fps / 4));
  const start = Math.max(starts[at - 1]!, boundary - context);
  // Give a short flicker its full hold and recovery. Keep long holds out of the review loop.
  const includeReturn = change.kind === 'flicker' && next !== undefined && next - boundary <= p.fps;
  const last = includeReturn ? Math.min(next + context - 1, (starts[at + 2] ?? totalFrames(p) + 1) - 1)
    : Math.min(boundary + context - 1, (next ?? totalFrames(p) + 1) - 1);
  return { start, end: last, includeReturn };
}

export function unionSpots(first: PixelSpot, second: PixelSpot): PixelSpot {
  const x = Math.min(first.x, second.x), y = Math.min(first.y, second.y);
  return { x, y, width: Math.max(first.x + first.width, second.x + second.width) - x,
    height: Math.max(first.y + first.height, second.y + second.height) - y };
}

function reviewPath(p: Project, shape: Shape, at: number) {
  return p.shadowSuggestions?.find((s) => s.at === at && s.accepted && shadowSuggestionApplies(p, s, shape)) ?? proposedLightPath(p, shape, at);
}

/** Keep the moved outline in view, including when the flagged key is no longer over its part. */
export function lightingKeySpot(p: Project, change: LightChange, shape: Shape): PixelSpot {
  const [x, y, right, bottom] = pathBounds(reviewPath(p, shape, change.exposure));
  return unionSpots(change.spot, { x, y, width: right - x, height: bottom - y });
}

/** Offer the lights that can affect this part, with changing poses ahead of steady ones. */
export function lightingReviewShapes(p: Project, change: LightChange): Shape[] {
  const active = new Set(p.lights.filter((light) => light.on && !light.covers && lightOpacity(p, light) > 0).map((light) => light.id));
  return p.shapes.filter((s) => active.has(s.light) && s.pts.length >= 3 && s.strength > 0 && (s.part === change.part || s.part === 0))
    .map((shape) => {
      const { points, tangents } = reviewPath(p, shape, change.exposure);
      const prior = reviewPath(p, shape, change.exposure - 1);
      const moving = JSON.stringify([points, tangents]) !== JSON.stringify([prior.points, prior.tangents]);
      const keyed = shape.keys.some((k) => k.at === change.exposure);
      return { shape, score: (moving ? 4 : 0) + (keyed ? 2 : 0) + (shape.part === change.part ? 1 : 0) };
    }).sort((a, b) => b.score - a.score).map((candidate) => candidate.shape);
}
