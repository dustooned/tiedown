/** The manual page: fills each [data-art] and [data-icon] placeholder with TieDown's own pictures. */
import './style.css';
import './manual.css';
import { art, ART, type ArtName } from './ui/art';
import { icon, ICONS, type IconName } from './ui/icons';

for (const el of document.querySelectorAll<HTMLElement>('[data-art]')) {
  const k = el.dataset.art as ArtName;
  if (k in ART) el.replaceWith(art(k, `m-art ${el.className}`));
}
for (const el of document.querySelectorAll<HTMLElement>('[data-icon]')) {
  const k = el.dataset.icon as IconName;
  if (k in ICONS) el.replaceWith(icon(k, 'm-icon'));
}
