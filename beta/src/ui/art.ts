/**
 * Card pictures for TieDown: small flat drawings (240 × 130) on graphite, matching 2Dope's
 * working screen, with TieDown's amber accent. Original vector studies drawn here; no image files.
 * The same pictures appear on the home cards, in the tour and in the manual.
 */
import { h, svg } from './dom';

export const PAPER = '#ececf2', INK = '#16161a', RED = '#ff7a59', TEAL = '#5b8cff', GOLD = '#f2a541', SOFT = '#6c6c7a', SKIN = '#f2c3ae', PLUM = '#4a3f9e';

/** A little character head: line only, coloured, or coloured and lit. */
function head(x: number, y: number, s: number, o: { fill?: boolean; shadow?: boolean; rim?: boolean; flag?: boolean } = {}): string {
  const id = `h${Math.round(x)}${Math.round(y)}${o.shadow ? 's' : ''}`;
  const face = `<ellipse cx="0" cy="0" rx="22" ry="25"/>`;
  const hair = `<path d="M-23 -3Q-25 -32 1 -32Q26 -31 23 -3Q15 -18 3 -15Q-10 -9 -23 -3Z"/>`;
  const coat = `<path d="M-40 52Q-38 30 0 27Q38 30 40 52Z"/>`;
  let out = `<g transform="translate(${x} ${y}) scale(${s})"><defs><clipPath id="${id}">${face}</clipPath></defs>`;
  if (o.fill) out += `<g fill="${PLUM}" opacity=".95">${coat}</g><g fill="${SKIN}">${face}</g>`;
  else out += `<g fill="${PAPER}">${coat}${face}</g>`;
  if (o.shadow) out += `<g clip-path="url(#${id})"><path d="M4 -30Q-8 0 6 28H30V-30Z" fill="${PLUM}" opacity=".45"/></g>`;
  if (o.fill) out += `<g fill="${GOLD}">${hair}</g>`;
  if (o.rim) out += `<path d="M-21 -8Q-25 10 -12 22" fill="none" stroke="#fff6dd" stroke-width="2.5" stroke-linecap="round" opacity=".95"/>`;
  out += `<g fill="none" stroke="${INK}" stroke-width="1.8" stroke-linejoin="round">${coat}${face}${hair}<path d="M-6 28L0 40L6 28"/></g>`;
  out += `<circle cx="-8" cy="2" r="2.4" fill="${INK}"/><circle cx="9" cy="2" r="2.4" fill="${INK}"/><path d="M-6 13Q1 17 8 13" fill="none" stroke="${INK}" stroke-width="1.6" stroke-linecap="round"/>`;
  if (o.flag) out += `<circle cx="0" cy="0" r="34" fill="none" stroke="${GOLD}" stroke-width="2.5" stroke-dasharray="5 4"/>`;
  return out + '</g>';
}

const badge = (x: number, y: number, color: string, inner: string) => `<g transform="translate(${x} ${y})"><circle r="15" fill="${color}" stroke="${PAPER}" stroke-width="2"/>${inner}</g>`;
const plus = (x: number, y: number) => badge(x, y, GOLD, `<path d="M-7 0h14M0 -7v14" stroke="${INK}" stroke-width="3" stroke-linecap="round"/>`);
const tick = `<path d="M-7 0l5 5 9-10" fill="none" stroke="${PAPER}" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"/>`;
const file = (x: number, y: number, label: string, color: string) => `<g transform="translate(${x} ${y})"><path d="M0 0h34l12 12v50H0Z" fill="${PAPER}" stroke="${INK}" stroke-width="1.5"/><path d="M34 0v12h12" fill="#e1d9ca" stroke="${INK}" stroke-width="1.5"/><rect x="-6" y="38" width="44" height="16" rx="3" fill="${color}"/><text x="16" y="50" text-anchor="middle" font-family="sans-serif" font-size="10" font-weight="700" fill="${PAPER}">${label}</text></g>`;
const frames = (x: number, y: number, n: number, color = PAPER) => Array.from({ length: n }, (_, i) => `<rect x="${x + i * 6}" y="${y - i * 6}" width="58" height="42" rx="2" fill="${color}" stroke="${INK}" stroke-width="1.2"/>`).join('');

export const ART = {
  // home cards
  open: ['#26262d', file(42, 28, '.2dope', TEAL) + frames(118, 50, 3) + `<path d="M120 30h38" stroke="${SOFT}" stroke-width="2" stroke-dasharray="3 3"/>` + file(176, 40, 'ZIP', RED).replace('scale', 'scale') ],
  sample: ['#26262d', head(120, 58, 1.05, { fill: true, shadow: true, rim: true }) + badge(190, 100, TEAL, `<path d="M-5 -7v14l11-7z" fill="${PAPER}"/>`)],
  tour: ['#26262d', `<g fill="none" stroke="${SOFT}" stroke-width="2" stroke-dasharray="4 4"><path d="M44 96Q80 30 120 70T196 40"/></g>`
    + [[44, 96, TEAL], [92, 52, GOLD], [134, 74, RED], [196, 40, PAPER]].map(([x, y, c]) => `<circle cx="${x}" cy="${y}" r="9" fill="${c}" stroke="${INK}" stroke-width="1.5"/>`).join('')
    + `<text x="44" y="100" text-anchor="middle" font-family="sans-serif" font-size="10" font-weight="700" fill="${PAPER}">1</text>`],
  manual: ['#26262d', `<path d="M120 26C100 16 70 16 50 22v80c20-6 50-6 70 4ZM120 26c20-10 50-10 70-4v80c-20-6-50-6-70 4Z" fill="${PAPER}" stroke="${INK}" stroke-width="1.5"/>`
    + `<g stroke="${SOFT}" stroke-width="3" stroke-linecap="round"><path d="M62 40h44M62 52h36M62 64h40M134 40h44M134 52h30"/></g>` + head(160, 78, 0.38, { fill: true, shadow: true })],
  // the five steps (tour and manual)
  welcome: ['#26262d', head(52, 60, 0.75) + `<path d="M84 60h14M94 55l5 5-5 5" stroke="${PAPER}" stroke-width="2.5" fill="none" stroke-linecap="round"/>` + head(124, 60, 0.75, { fill: true })
    + `<path d="M156 60h14M166 55l5 5-5 5" stroke="${PAPER}" stroke-width="2.5" fill="none" stroke-linecap="round"/>` + head(198, 60, 0.75, { fill: true, shadow: true, rim: true })],
  openStep: ['#26262d', file(36, 30, '.2dope', TEAL) + `<path d="M96 64h30M118 56l8 8-8 8" stroke="${GOLD}" stroke-width="3" fill="none" stroke-linecap="round" stroke-linejoin="round"/>` + frames(140, 70, 4)
    + `<text x="176" y="118" text-anchor="middle" font-family="sans-serif" font-size="10" fill="${PAPER}">48 frames · 24 fps</text>`],
  fillStep: ['#26262d', head(96, 56, 1, { fill: false }) + `<g transform="translate(96 56)"><clipPath id="fhalf"><rect x="-40" y="-40" width="40" height="100"/></clipPath><g clip-path="url(#fhalf)"><ellipse rx="22" ry="25" fill="${SKIN}"/></g><ellipse rx="22" ry="25" fill="none" stroke="${INK}" stroke-width="1.8"/></g>`
    + `<g transform="translate(168 50)"><path d="M-14 4l14-14 18 18-14 14a3 3 0 0 1-4 0L-14 8a3 3 0 0 1 0-4z" fill="${PAPER}" stroke="${INK}" stroke-width="1.6"/><path d="M22 18s5 6 5 9a5 5 0 0 1-10 0c0-3 5-9 5-9z" fill="${SKIN}" stroke="${INK}" stroke-width="1.4"/></g>`
    + [SKIN, GOLD, PLUM, PAPER].map((c, i) => `<rect x="${150 + i * 18}" y="98" width="14" height="14" rx="3" fill="${c}" stroke="${INK}" stroke-width="1"/>`).join('')],
  checkStep: ['#26262d', [0, 1, 2, 3].map((i) => `<g transform="translate(${30 + i * 50} 18)"><rect width="42" height="58" rx="2" fill="${PAPER}" stroke="${INK}" stroke-width="1.2"/></g>`).join('')
    + [0, 1, 2, 3].map((i) => head(51 + i * 50, 44, 0.42, { fill: i !== 2, flag: i === 2 })).join('') + [0, 1, 3].map((i) => badge(51 + i * 50, 102, TEAL, tick).replace('r="15"', 'r="11"')).join('')
    + badge(151, 102, GOLD, `<path d="M0 -6v7" stroke="${INK}" stroke-width="3" stroke-linecap="round"/><circle cy="6" r="1.8" fill="${INK}"/>`).replace('r="15"', 'r="11"')],
  lightStep: ['#26262d', head(110, 56, 1.05, { fill: true, shadow: true, rim: true })
    + `<g transform="translate(190 34)"><circle r="12" fill="${GOLD}"/><g stroke="${GOLD}" stroke-width="2.5" stroke-linecap="round"><path d="M0 -20v-5M0 20v5M-20 0h-5M20 0h5M-14 -14l-4 -4M14 14l4 4M-14 14l-4 4M14 -14l4 -4"/></g></g>`
    + `<path d="M176 46L140 70" stroke="${GOLD}" stroke-width="2" stroke-dasharray="4 4"/>`],
  sendStep: ['#26262d', [PLUM, SKIN, PAPER].map((c, i) => `<rect x="${40 + i * 16}" y="${26 + i * 12}" width="66" height="50" rx="3" fill="${c}" stroke="${INK}" stroke-width="1.4" opacity="${i === 2 ? 1 : 0.9}"/>`).join('')
    + head(105, 75, 0.42, { fill: true, shadow: true }) + `<path d="M132 64h26M150 56l8 8-8 8" stroke="${GOLD}" stroke-width="3" fill="none" stroke-linecap="round" stroke-linejoin="round"/>`
    + `<g transform="translate(166 40)"><rect width="52" height="48" rx="3" fill="${INK}" stroke="${PAPER}" stroke-width="1.4"/>${[0, 1, 2, 3, 4, 5].map((i) => `<rect x="${4 + (i % 3) * 16}" y="${i < 3 ? 4 : 38}" width="10" height="6" rx="1" fill="${PAPER}"/>`).join('')}<rect x="6" y="14" width="40" height="20" fill="${TEAL}"/></g>`],
  styles: ['#26262d', [0, 1, 2, 3].map((i) => `<g transform="translate(${22 + i * 52} 28)"><rect width="44" height="70" rx="4" fill="${PAPER}" stroke="${INK}" stroke-width="1.3"/>${i > 0 ? `<rect x="4" y="5" width="36" height="5" rx="1.5" fill="${SOFT}"/>` : ''}${i > 0 ? `<rect x="4" y="14" width="7" height="${30 + i * 4}" rx="1.5" fill="${TEAL}" opacity=".7"/>` : `<rect x="4" y="14" width="5" height="18" rx="1.5" fill="${TEAL}" opacity=".7"/>`}${i > 1 ? `<rect x="31" y="14" width="9" height="40" rx="1.5" fill="${GOLD}" opacity=".7"/>` : ''}<rect x="4" y="${i === 3 ? 52 : 60}" width="36" height="${i === 3 ? 13 : 5}" rx="1.5" fill="${RED}" opacity=".6"/></g>`).join('')],
  empty: ['#26262d', frames(80, 70, 3) + plus(170, 96)],
  // a saved project that has no thumbnail yet
  noPreview: ['#333038', frames(80, 70, 3) + head(120, 64, 0.5)],
} as const satisfies Record<string, readonly [string, string]>;

export type ArtName = keyof typeof ART;

/** The picture for a card: decorative, the card carries the name. */
export function art(kind: ArtName, cls = 'card-art'): HTMLElement {
  const [bg, body] = ART[kind];
  const wrap = h('span', { class: cls, 'aria-hidden': 'true', style: `background:${bg}` });
  wrap.append(svg(`<rect width="240" height="130" fill="${bg}"/>${body}`, '0 0 240 130'));
  return wrap;
}
