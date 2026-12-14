/** Screen style and layout choices: device preferences only, never part of a shot. */
export type ScreenStyle = 'minimal' | 'simple' | 'studio' | 'classic';

export interface Prefs { style: ScreenStyle; panelLeft: boolean; labels: boolean; hints: boolean; tourDone: boolean; background: string; snapToLine: boolean }

const KEY = 'tiedown.prefs';
const DEFAULTS: Prefs = { style: 'simple', panelLeft: false, labels: true, hints: true, tourDone: false, background: 'white', snapToLine: true };

export function loadPrefs(): Prefs {
  try {
    const v = JSON.parse(localStorage.getItem(KEY) ?? '{}');
    return {
      style: ['minimal', 'simple', 'studio', 'classic'].includes(v.style) ? v.style : DEFAULTS.style,
      panelLeft: v.panelLeft === true, labels: v.labels !== false, hints: v.hints !== false, tourDone: v.tourDone === true,
      background: typeof v.background === 'string' ? v.background : DEFAULTS.background,
      snapToLine: v.snapToLine !== false,
    };
  } catch { return { ...DEFAULTS }; }
}

export function savePrefs(p: Prefs): void {
  try { localStorage.setItem(KEY, JSON.stringify(p)); } catch { /* private browsing: keep for this visit */ }
}

export const STYLE_INFO: Record<ScreenStyle, { label: string; help: string }> = {
  minimal: { label: 'Minimal', help: 'Canvas first: a short tool column, one mode button and a thin timeline.' },
  simple: { label: 'Simple', help: 'Mode tabs, labelled tools and one side panel. Best to start with.' },
  studio: { label: 'Studio', help: 'Every tool, with swatches and lights along the top.' },
  classic: { label: 'Classic', help: 'Docked panels, the layer stack, and a timeline row for every part.' },
};
