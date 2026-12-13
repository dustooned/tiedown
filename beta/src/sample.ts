/**
 * The sample shot: a short head turn drawn here in code (original line art), so the tour and
 * first-time students have something to fill and light before they bring their own work.
 */
import { newProject, type Project } from './core/project';

const W = 960, H = 540;

function drawFrame(t: number): ImageData {
  const c = document.createElement('canvas');
  c.width = W; c.height = H;
  const x = c.getContext('2d', { willReadFrequently: true })!;
  x.strokeStyle = '#2b2a2e';
  x.lineWidth = 5;
  x.lineCap = 'round';
  x.lineJoin = 'round';
  const turn = Math.sin(t * Math.PI * 2) * 34;   // head turn, side to side
  const bob = Math.cos(t * Math.PI * 4) * 6;      // a little bounce
  const cx = 480 + turn * 0.5, cy = 220 + bob;
  const path = (fn: () => void) => { x.beginPath(); fn(); x.stroke(); };
  // coat
  path(() => { x.moveTo(300, 540); x.quadraticCurveTo(310, 360, 480 + turn * 0.2, 345); x.quadraticCurveTo(650, 360, 660, 540); x.closePath(); });
  path(() => { x.moveTo(430 + turn * 0.2, 352); x.lineTo(480 + turn * 0.2, 450); x.lineTo(530 + turn * 0.2, 352); });
  // neck
  path(() => { x.moveTo(455 + turn * 0.3, 300 + bob); x.lineTo(452 + turn * 0.2, 350); x.moveTo(505 + turn * 0.3, 300 + bob); x.lineTo(508 + turn * 0.2, 350); });
  // head
  path(() => x.ellipse(cx, cy, 105, 118, 0, 0, Math.PI * 2));
  // hair: a cap with a fringe that follows the turn
  path(() => {
    x.moveTo(cx - 108, cy - 10);
    x.quadraticCurveTo(cx - 120, cy - 150, cx + 5, cy - 150);
    x.quadraticCurveTo(cx + 125, cy - 145, cx + 108, cy - 10);
    x.quadraticCurveTo(cx + 70 + turn * 0.6, cy - 85, cx + 10 + turn, cy - 70);
    x.quadraticCurveTo(cx - 50 + turn * 0.5, cy - 40, cx - 108, cy - 10);
  });
  // ear on the far side as the head turns
  path(() => x.ellipse(cx - 100 + turn * 0.4, cy + 10, 16, 26, 0, 0, Math.PI * 2));
  // eyes
  const ex = cx + turn * 0.9;
  for (const dx of [-38, 38]) path(() => x.ellipse(ex + dx, cy + 5, 17, 21, 0, 0, Math.PI * 2));
  x.fillStyle = '#2b2a2e';
  for (const dx of [-38, 38]) { x.beginPath(); x.arc(ex + dx + turn * 0.12, cy + 9, 7, 0, Math.PI * 2); x.fill(); }
  // nose and mouth
  path(() => { x.moveTo(ex + 4, cy + 20); x.quadraticCurveTo(ex + 22, cy + 48, ex + 2, cy + 55); });
  path(() => { x.moveTo(ex - 30, cy + 78); x.quadraticCurveTo(ex, cy + 92 + bob * 0.5, ex + 30, cy + 78); });
  return x.getImageData(0, 0, W, H);
}

/** 10 drawings, mostly on twos with one longer hold, 24 fps. */
export function sampleProject(): Project {
  const p = newProject('Sample head turn', W, H, 24);
  p.source = { kind: 'sample', name: 'Sample head turn' };
  const holds = [2, 2, 2, 3, 2, 2, 2, 4, 2, 3];
  const n = holds.length;
  holds.forEach((len, i) => {
    p.drawings.push({ id: `s${i + 1}`, line: drawFrame(i / n), paint: new Uint8Array(W * H), rev: 0 });
    p.exposures.push({ drawing: i, length: len });
  });
  p.range = [1, holds.reduce((a, b) => a + b, 0)];
  return p;
}
