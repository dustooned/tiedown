import { lightingKeySpot, lightingReviewShapes, lightingReviewWindow, unionSpots } from '../core/lighting-review';
import type { PixelSpot } from '../core/pixel-check';
import { exposureAt, exposureStarts, holdProgress, swatchName } from '../core/project';
import { lightingReviewFrame, makeCanvas } from '../render/render';
import type { App, LightingFinding, PixelFinding } from './app';
import { ask } from './dialog';
import { h } from './dom';

export type LocateFinding = (finding: PixelFinding, region?: PixelSpot) => void;

export async function reviewLighting(app: App, finding: LightingFinding, locate: LocateFinding): Promise<void> {
  const p = app.project!;
  app.stop();
  const { start, end, includeReturn } = lightingReviewWindow(p, finding);
  const { frame, part } = finding, starts = exposureStarts(p);
  const region = unionSpots(finding.referenceSpot, finding.spot);
  const render = lightingReviewFrame(p, finding.returnSpot && includeReturn ? unionSpots(region, finding.returnSpot) : region, part);
  const imageAt = (f: number) => {
    const exposure = exposureAt(p, f);
    return render(exposure, holdProgress(p, exposure, f, starts[exposure]));
  };
  const beforeImage = imageAt(frame - 1), flaggedImage = imageAt(frame);
  const preview = () => makeCanvas(flaggedImage.art.width, flaggedImage.art.height);
  const before = preview(), flagged = preview(), player = preview();
  const outline = h('input', { type: 'checkbox', checked: true });
  const paint = (canvas: HTMLCanvasElement, image: typeof flaggedImage) => {
    const ctx = canvas.getContext('2d')!;
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    ctx.drawImage(image.art, 0, 0);
    if (outline.checked) ctx.drawImage(image.outline, 0, 0);
  };
  const figure = (canvas: HTMLCanvasElement, caption: string) => h('figure', {}, h('figcaption', {}, caption), canvas);
  const comparison = h('div', { class: 'check-compare' }, figure(before, `Frame ${frame - 1} · Before`), figure(flagged, `Frame ${frame} · Flagged`));
  const playback = h('div', { class: 'check-compare review-player', hidden: true }, figure(player, `Frames ${start}–${end}`));
  const loop = h('button', { type: 'button', class: 'btn', 'aria-pressed': 'false' }, 'Loop transition');
  let playing = 0, started = 0, current = beforeImage;
  const stop = () => {
    cancelAnimationFrame(playing);
    playing = 0;
    loop.textContent = 'Loop transition'; loop.setAttribute('aria-pressed', 'false');
    comparison.hidden = false; playback.hidden = true;
  };
  const tick = (now: number) => {
    const f = start + Math.floor(Math.max(0, now - started) * p.fps / 1000) % (end - start + 1);
    const image = imageAt(f);
    if (image !== current) { current = image; paint(player, image); }
    player.dataset.frame = String(f);
    playing = requestAnimationFrame(tick);
  };
  loop.onclick = () => {
    if (playing) { stop(); return; }
    loop.textContent = 'Stop loop'; loop.setAttribute('aria-pressed', 'true');
    comparison.hidden = true; playback.hidden = false;
    current = beforeImage; paint(player, current);
    started = performance.now(); playing = requestAnimationFrame(tick);
  };
  outline.onchange = () => { paint(before, beforeImage); paint(flagged, flaggedImage); if (playing) paint(player, current); };
  paint(before, beforeImage); paint(flagged, flaggedImage);

  const shapes = lightingReviewShapes(p, finding);
  const picker = h('select', { 'aria-label': 'Light shape to edit' }, ...shapes.map((shape) => {
    const light = p.lights.find((l) => l.id === shape.light)!;
    const number = p.shapes.filter((s) => s.light === shape.light).indexOf(shape) + 1;
    return h('option', { value: shape.id }, `${light.name} · Shape ${number}`);
  }));
  const dismissed = app.lightingDismissed(finding);
  const ratio = before.width / before.height;
  const body = h('div', { class: 'light-review', style: `--review-pair-width: min(${ratio * 2 * 60}vh, ${ratio * 2 * 560}px)` },
    h('p', { class: 'note' }, `${swatchName(p, part)} · Frame ${frame}`),
    h('div', { class: 'review-controls' }, loop, h('label', { class: 'toggle' }, outline, h('span', {}, 'Show part outline'))),
    comparison, playback,
    shapes.length > 1 ? h('label', { class: 'field' }, h('span', {}, 'Light shape to edit'), picker) : null);
  const title = `Possible ${finding.shadow ? 'shadow' : 'lighting'} ${finding.kind}`;
  let result: 'back' | 'edit' | 'dismiss';
  try {
    const decision = ask<'back' | 'edit' | 'dismiss'>(title, body, [
      { label: 'Back', value: 'back' },
      { label: dismissed ? 'Restore flag' : 'Dismiss as intentional', value: 'dismiss' },
      ...(shapes.length ? [{ label: 'Edit light key', value: 'edit' as const, primary: true }] : []),
    ], 'back', 'check-dialog');
    loop.focus();
    result = await decision;
  } finally { stop(); }
  if (app.project !== p || !app.pixelScan?.findings.includes(finding)) return;
  if (result === 'dismiss') app.dismissLighting(finding, !dismissed);
  if (result === 'edit') {
    const shape = shapes.find((s) => s.id === Number(picker.value));
    if (!shape) return;
    app.lightId = shape.light;
    app.shape = shape.id;
    app.part = shape.part;
    app.tool = 'edit';
    app.setMode('light');
    locate(finding, lightingKeySpot(p, finding, shape));
  }
}
