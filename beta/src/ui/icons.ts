/**
 * TieDown's own line icons: 24 × 24, 1.8 px round strokes in currentColor, drawn for this app in
 * the same style as Inkflo and 2Dope. Buttons keep a text label as their name; icons are decoration.
 */
import { svg } from './dom';

const P = (d: string) => `<path d="${d}"/>`;
const C = (cx: number, cy: number, r: number) => `<circle cx="${cx}" cy="${cy}" r="${r}"/>`;
const R = (x: number, y: number, w: number, h: number, rx = 1.5) => `<rect x="${x}" y="${y}" width="${w}" height="${h}" rx="${rx}"/>`;
const DOT = (cx: number, cy: number, r = 1.2) => `<circle cx="${cx}" cy="${cy}" r="${r}" fill="currentColor" stroke="none"/>`;
const FILLED = (d: string) => `<path d="${d}" fill="currentColor" stroke="none"/>`;

export const ICONS = {
  // the five modes
  open: P('M3.5 7.5V18a1.5 1.5 0 0 0 1.5 1.5h14a1.5 1.5 0 0 0 1.5-1.5V9.5A1.5 1.5 0 0 0 19 8h-7l-2-2.5H5A1.5 1.5 0 0 0 3.5 7z') + P('M12 11v5M9.8 13.2L12 11l2.2 2.2'),
  fill: P('M5 11l6-6 7.5 7.5-6 6a1.5 1.5 0 0 1-2.1 0L5 13.1a1.5 1.5 0 0 1 0-2.1z') + P('M8.5 7.5L6 5') + P('M19.5 15.5s1.8 2.3 1.8 3.4a1.8 1.8 0 0 1-3.6 0c0-1.1 1.8-3.4 1.8-3.4z'),
  check: R(4, 4, 16, 16, 3) + P('M8 12.4l2.8 2.8L16.2 9.6'),
  light: C(12, 12, 4) + P('M12 3v2M12 19v2M3 12h2M19 12h2M5.6 5.6L7 7M17 17l1.4 1.4M5.6 18.4L7 17M17 7l1.4-1.4'),
  send: P('M4 12l16-7-6.5 16-2.6-6.4z') + P('M11 14.6L20 5'),
  // tools
  lasso: P('M6 15c-2-1.5-2.5-3.6-1.4-5.6C6.2 6.6 10.5 5 14.5 5.6c3.8.6 5.9 3 5.1 5.6-.9 2.8-5 4.3-9 3.9') + C(8, 17, 2) + P('M8 19v2'),
  brush: P('M14.5 4.5l5 5-7.8 7.8-5-5z') + P('M6.7 12.3C4.5 13 4.3 16 3.5 19.5c3.5-.8 6.5-1 7.2-3.2'),
  eraser: P('M8.5 19.5L4 15a1.5 1.5 0 0 1 0-2.1l8.9-8.9a1.5 1.5 0 0 1 2.1 0l5 5a1.5 1.5 0 0 1 0 2.1l-8.3 8.4z') + P('M8 9l7 7M8.5 19.5H20'),
  picker: P('M15 4.5l4.5 4.5-2.2 2.2-4.5-4.5z') + P('M13.2 8.3L5 16.5V19h2.5l8.2-8.2'),
  edit: P('M6 4l11.5 6.5-5 1.5 3 5.5-2 1-3-5.5L7 16z'),
  corners: P('M5 18l3-13 11 3-1 11z') + DOT(5, 18, 1.7) + DOT(8, 5, 1.7) + DOT(19, 8, 1.7) + DOT(18, 19, 1.7),
  pen: P('M4 20l2-6L16 4l4 4-10 10z') + P('M13.5 6.5l4 4') + DOT(4.5, 19.5),
  circle: C(12, 12, 7.5),
  square: R(5, 5, 14, 14, 1.5),
  // view
  play: FILLED('M8 5.5v13l10.5-6.5z'),
  pause: FILLED('M7 5h3.5v14H7zM13.5 5H17v14h-3.5z'),
  prev: P('M14 6l-6 6 6 6'),
  next: P('M10 6l6 6-6 6'),
  first: P('M6 5v14M17 6l-6 6 6 6'),
  key: P('M12 4.5l7.5 7.5-7.5 7.5L4.5 12z'),
  flag: P('M5.5 20.5v-16M5.5 5h11l-2.5 4 2.5 4h-11'),
  onion: C(9.5, 12, 5.5) + `<circle cx="14.5" cy="12" r="5.5" stroke-dasharray="2.2 2.2"/>`,
  compare: R(3.5, 4.5, 17, 15, 2) + P('M12 4.5v15') + FILLED('M12 4.5h6.5A2 2 0 0 1 20.5 6.5v11a2 2 0 0 1-2 2H12z').replace('fill="currentColor"', 'fill="currentColor" opacity=".35"'),
  part: R(3, 3, 18, 18, 3) + FILLED('M9 7c3 0 6 2 6 5s-2.5 5-6 5c-1.6 0-2.5-1-2.5-2.5S8 12 8 10.5 7 7 9 7z'),
  grey: C(12, 12, 8) + FILLED('M12 4a8 8 0 0 1 0 16z'),
  fit: R(6, 6, 12, 12, 1) + P('M3 8V3h5M21 8V3h-5M3 16v5h5M21 16v5h-5'),
  zoomIn: C(10.5, 10.5, 6.5) + P('M15.5 15.5L20 20M10.5 8v5M8 10.5h5'),
  // chrome
  folder: P('M3.5 7a1.5 1.5 0 0 1 1.5-1.5h4.5L12 8h7a1.5 1.5 0 0 1 1.5 1.5V18a1.5 1.5 0 0 1-1.5 1.5H5A1.5 1.5 0 0 1 3.5 18z'),
  home: P('M4 11l8-6.5 8 6.5') + P('M6 9.5v10h12v-10') + P('M10 19.5v-5h4v5'),
  undo: P('M9 7L4 12l5 5') + P('M4 12h10.5a4.5 4.5 0 0 1 0 9H12'),
  redo: P('M15 7l5 5-5 5') + P('M20 12H9.5a4.5 4.5 0 0 0 0 9H12'),
  save: P('M5 4h11l3 3v13H5z') + P('M8 4v5h7V4M8 20v-6h8v6'),
  help: C(12, 12, 8.5) + P('M9.6 9.5a2.5 2.5 0 1 1 3.4 2.3c-.7.3-1 .8-1 1.5v.7') + DOT(12, 16.6, 1.1),
  book: P('M5 4.5h11.5a1.5 1.5 0 0 1 1.5 1.5v14H6.5A1.5 1.5 0 0 1 5 18.5z') + P('M5 18.5A1.5 1.5 0 0 1 6.5 17H18M9 8.5h5'),
  tour: C(12, 12, 8.5) + P('M15.5 8.5l-2 5-5 2 2-5z'),
  styles: R(3.5, 5, 17, 14, 2.5) + R(6.5, 8, 4.5, 8, 1.5) + R(13, 8, 4.5, 8, 1.5),
  customize: P('M5 7h9M18 7h1M5 17h3M12 17h7') + C(16, 7, 2) + C(10, 17, 2),
  plus: P('M12 5v14M5 12h14'),
  minus: P('M5 12h14'),
  close: P('M6 6l12 12M18 6L6 18'),
  copy: R(8, 8, 12, 12, 2) + P('M16 5a1 1 0 0 0-1-1H6a2 2 0 0 0-2 2v9a1 1 0 0 0 1 1'),
  trash: P('M5 7h14M10 7V5h4v2M7 7l1 13h8l1-13'),
  image: R(3.5, 5, 17, 14, 2) + C(9, 10, 1.8) + P('M5 17l4.5-4.5 3 3 2.5-2.5 4 4'),
  zip: P('M6 3.5h8l4 4v13H6z') + P('M14 3.5v4h4') + P('M10 6h1M10 8h1M10 10h1M10 12h1') + R(9, 13.5, 3, 3.5, 0.8),
  warn: P('M12 4L2.8 19.5h18.4z') + P('M12 10v4.5') + DOT(12, 17, 1.1),
  ok: C(12, 12, 8.5) + P('M8 12.5l2.7 2.7L16 9.8'),
  eye: P('M2.5 12S6 6 12 6s9.5 6 9.5 6-3.5 6-9.5 6-9.5-6-9.5-6z') + C(12, 12, 2.6),
  more: DOT(6, 12) + DOT(12, 12) + DOT(18, 12),
  gradient: R(4, 4, 16, 16, 2) + P('M4 16L16 4M8 20L20 8M4 10l6-6M14 20l6-6'),
  wand: P('M4 20l11-11M15 4v2.5M19.5 8.5H17M18.2 5.8l-1.7 1.7M12.5 5.5l1 1M18.5 11.5l-1-1'),
  sparkle: P('M12 3.5l1.8 5.2 5.2 1.8-5.2 1.8L12 17.5l-1.8-5.2L5 10.5l5.2-1.8z'),
  track: C(12, 12, 3) + P('M12 3v3M12 18v3M3 12h3M18 12h3') + C(12, 12, 7.5),
  // panels and export formats
  layers: P('M12 4l8.5 4.5L12 13 3.5 8.5z') + P('M3.5 12.5L12 17l8.5-4.5') + P('M3.5 16.5L12 21l8.5-4.5'),
  film: R(3.5, 5, 17, 14, 2) + P('M7.5 5v14M16.5 5v14M3.5 9.5h4M3.5 14.5h4M16.5 9.5h4M16.5 14.5h4'),
  alpha: R(4, 4, 16, 16, 2) + FILLED('M4 4h4v4H4zM12 4h4v4h-4zM8 8h4v4H8zM16 8h4v4h-4zM4 12h4v4H4zM12 12h4v4h-4zM8 16h4v4H8zM16 16h4v4h-4z').replace('fill="currentColor"', 'fill="currentColor" opacity=".45"'),
  gif: R(3.5, 6, 17, 12, 2.5) + P('M10 10.2H8.2a1.2 1.2 0 0 0-1.2 1.2v1.2a1.2 1.2 0 0 0 1.2 1.2H10v-1.8H9M12.5 10.2v3.6M15.5 13.8v-3.6H17.5M15.5 12h1.6'),
  link: P('M10 14a4 4 0 0 0 5.7 0l3-3a4 4 0 0 0-5.7-5.7l-1 1') + P('M14 10a4 4 0 0 0-5.7 0l-3 3a4 4 0 0 0 5.7 5.7l1-1'),
  palette: P('M12 3.5a8.5 8.5 0 1 0 0 17c1.2 0 1.8-.9 1.4-1.9-.5-1.2.3-2.4 1.6-2.4H17a3.5 3.5 0 0 0 3.5-3.5c0-5.1-3.8-9.2-8.5-9.2z') + DOT(8, 11, 1.3) + DOT(10.5, 7.5, 1.3) + DOT(15, 8, 1.3),
  clock: C(12, 12, 8.5) + P('M12 7.5V12l3 2'),
  shadow: C(12, 12, 8) + FILLED('M12 4a8 8 0 0 0 0 16 5.5 8 0 0 1 0-16z'),
  scene: R(3.5, 5, 17, 14, 2) + P('M3.5 15.5l5-4.5 4 3.5 3-2.5 5 4') + C(16, 9, 1.5),
  restart: P('M5 12a7 7 0 1 0 2.1-5') + P('M5 4.5V8h3.5'),
  list: P('M9 7h11M9 12h11M9 17h11') + DOT(5, 7) + DOT(5, 12) + DOT(5, 17),
  tools: P('M14.5 6.5a3.5 3.5 0 0 0 4.6 4.6l-8.2 8.2a2 2 0 0 1-2.8-2.8l8.2-8.2a3.5 3.5 0 0 1-1.8-1.8z'),
  frames: R(3, 6, 5, 12, 1) + R(9.5, 6, 5, 12, 1) + R(16, 6, 5, 12, 1),
  matte: R(4, 4, 16, 16, 3) + `<path d="M8 15c0-4 2-7 5-7s3 3 3 7" stroke-dasharray="2 2"/>`,
} as const;

export type IconName = keyof typeof ICONS;

export function icon(name: IconName, cls = 'icon'): SVGSVGElement {
  const s = svg(ICONS[name], '0 0 24 24', cls);
  s.setAttribute('fill', 'none');
  s.setAttribute('stroke', 'currentColor');
  s.setAttribute('stroke-width', '1.8');
  s.setAttribute('stroke-linecap', 'round');
  s.setAttribute('stroke-linejoin', 'round');
  return s;
}
